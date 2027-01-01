import type { Finding } from '@codewarden/findings';
import type { PullRequestTarget } from '@codewarden/github-tools';
import {
  addProblems,
  type ChangedFile,
  groupFindings,
  judgePackage,
  type Judgement,
  mergeJudgements,
  type Model,
  mostNeurons,
  neurons,
  planReview,
  planTriage,
  type Problem,
  type Question,
  readResponse,
  readReview,
  readTriage,
  type Skipped,
  toRequest,
  writeReview,
} from '@codewarden/review';
import type { Env } from './env.ts';
import { getDiff, isRefused, listFiles, postReview } from './github.ts';
import { isCurrent, loadFindings } from './inbox.ts';
import { endReview, MAX_CALLS, reserve, saveReview, settle } from './limits.ts';

const MODEL: Model = '@cf/google/gemma-4-26b-a4b-it';
const SECOND = 1000;
const MAX_WAIT = 15 * 60 * SECOND;
/** GitHub needs a few seconds to compute the test merge. With conflicts there is none, and also no scan. */
const SHORT_WAIT = 20 * SECOND;
const MAX_LOOKS = 8;
/** The rest of the calls is for the reviewer. */
const MAX_TRIAGE_CALLS = 5;
/** Large files are read one by one. */
const MAX_EXTRA_FILES = 6;
const MAX_CODE = 200_000;
/** After this many failed questions the AI is probably down, or the free allowance is used up. */
const MAX_FAILURES = 2;

export interface StepConfig {
  retries: { limit: number; delay: number; backoff?: 'constant' | 'exponential' };
  timeout: number;
}

/**
 * The part of a Workflow that we use. The result of a finished step is saved. After a pause or a crash the
 * code runs again from the top and gets the saved results, so everything slow or changing is inside a step.
 */
export interface Steps {
  do<T>(name: string, config: StepConfig, run: () => Promise<T>): Promise<T>;
  /** Throws when nothing came in time. */
  waitForEvent(name: string, options: { type: string; timeout: number }): Promise<unknown>;
}

const NORMAL: StepConfig = {
  retries: { limit: 4, delay: 10 * SECOND, backoff: 'exponential' },
  timeout: 60 * SECOND,
};
const ASK: StepConfig = { retries: { limit: 1, delay: 15 * SECOND }, timeout: 120 * SECOND };
/** The MCP server keeps the place of an unclear try for a minute and then looks on GitHub. */
const POST: StepConfig = {
  retries: { limit: 4, delay: 70 * SECOND, backoff: 'constant' },
  timeout: 60 * SECOND,
};

/** Something outside ended this review. Nothing is posted. */
class Ended extends Error {}

/** Reviews one commit of one pull request, and returns how it ended. */
export async function runReview(
  step: Steps,
  env: Env,
  target: PullRequestTarget,
  startedAt: number,
): Promise<string> {
  let state: string;
  try {
    state = await review(step, env, target, startedAt);
  } catch (error) {
    state = error instanceof Ended ? error.message : 'failed';
    console.warn({
      agents: 'ended',
      pr: target.pullNumber,
      state,
      error: String(error).slice(0, 300),
    });
  }
  await step.do('note the end', NORMAL, () => endReview(env.DB, target, state));
  return state;
}

async function review(
  step: Steps,
  env: Env,
  target: PullRequestTarget,
  startedAt: number,
): Promise<string> {
  const { files, skipped, unlisted } = await readFiles(step, env, target);
  const findings = await waitForFindings(step, env, target, startedAt);

  const triage = await step.do('sort the warnings', NORMAL, () =>
    Promise.resolve(planWarnings(files, findings ?? [])),
  );
  const reading = await step.do('cut the code', NORMAL, () => {
    const { parts, skipped } = planReview(files, MAX_CALLS - triage.batches.length);
    // Without the code of the files: it is long, and we still have it.
    const short = parts.map((p) => ({ question: p.question, paths: p.files.map((f) => f.path) }));
    return Promise.resolve({ parts: short, skipped });
  });

  const model = new Asker(step, env, target);
  const judgements: Judgement[] = [...triage.packages];
  let { unjudged } = triage;
  for (const batch of triage.batches) {
    const answer = await model.ask(batch.question, (value) => readTriage(batch, value));
    judgements.push(...(answer?.judgements ?? []));
    unjudged += answer ? answer.missing.length : batch.groups.length;
  }

  const found: Problem[] = [];
  skipped.push(...reading.skipped);
  let partsRead = 0;
  for (const { question, paths } of reading.parts) {
    const own = files.filter((f) => paths.includes(f.path));
    const answer = await model.ask(question, (value) => readReview({ files: own }, value));
    if (answer) {
      partsRead++;
      found.push(...answer);
    } else {
      const reason = model.isOut ? 'no budget' : 'no answer';
      skipped.push(...paths.map((path) => ({ path, reason }) as const));
    }
  }

  const result = await step.do('write the review', NORMAL, async () => {
    const input = {
      files,
      problems: addProblems(mergeJudgements(judgements), found),
      skipped,
      unlisted,
      hasFindings: findings !== undefined,
      unjudged,
      outside: triage.outside,
      isRead: partsRead > 0,
    };
    const text = writeReview(input);
    await saveReview(env.DB, target, JSON.stringify(text));
    // The second one has every reason in the summary, in case GitHub refuses a line.
    return [text, writeReview(input, 0)] as const;
  });
  return post(step, env, target, ...result);
}

async function readFiles(step: Steps, env: Env, target: PullRequestTarget) {
  const diff = await step.do('read the diff', NORMAL, () => getDiff(env, target));
  if (isRefused(diff)) throw new Ended(diff.refused);

  const files = [...diff.files];
  const skipped: Skipped[] = [];
  let size = files.reduce((sum, f) => sum + (f.patch?.length ?? 0), 0);
  let extra = 0;
  for (const { reason, unusualPath, ...file } of diff.omitted) {
    if (unusualPath || !reason.startsWith('limit reached')) {
      files.push(file);
    } else if (extra >= MAX_EXTRA_FILES || size >= MAX_CODE) {
      skipped.push({ path: file.path, reason: 'no budget' });
    } else {
      extra++;
      const one = await step.do(`read large file ${String(extra)}`, NORMAL, () =>
        getDiff(env, target, file.path),
      );
      if (isRefused(one)) throw new Ended(one.refused);
      files.push(...(one.files.length > 0 ? one.files : [file]));
      size += one.files[0]?.patch?.length ?? 0;
    }
  }
  const unlisted = Math.max(0, diff.totalFiles - diff.files.length - diff.omitted.length);
  return { files, skipped, unlisted };
}

/** The event only says "look again". What counts is a result in the database for exactly this test merge. */
async function waitForFindings(
  step: Steps,
  env: Env,
  target: PullRequestTarget,
  startedAt: number,
): Promise<Finding[] | undefined> {
  for (let i = 1; i <= MAX_LOOKS; i++) {
    const look = await step.do(`look for findings ${String(i)}`, NORMAL, async () => {
      const list = await listFiles(env, target);
      if (isRefused(list)) return list;
      const { testMerge } = list;
      const findings = testMerge ? await loadFindings(env.INBOX, target, testMerge) : undefined;
      const left = startedAt + MAX_WAIT - Date.now();
      return { findings, wait: testMerge ? left : Math.min(left, SHORT_WAIT) };
    });
    if (isRefused(look)) throw new Ended(look.refused);
    if (look.findings) return look.findings;
    if (look.wait < SECOND) return undefined;
    try {
      await step.waitForEvent(`wait for findings ${String(i)}`, {
        type: 'findings',
        timeout: look.wait,
      });
    } catch {
      // Nobody called in time. Look a last time: a call can get lost.
    }
  }
  return undefined;
}

function planWarnings(files: ChangedFile[], findings: Finding[]) {
  const { groups, outside } = groupFindings(files, findings);
  const packages = groups.flatMap((g) => judgePackage(g) ?? []);
  const all = planTriage(
    files,
    groups.filter((g) => g.packageName === undefined),
  );
  const batches = all.slice(0, MAX_TRIAGE_CALLS);
  const unjudged = all.slice(MAX_TRIAGE_CALLS).reduce((sum, b) => sum + b.groups.length, 0);
  return { packages, batches, unjudged, outside: outside.length };
}

/** Asks the model, one question after the other, within the limits. */
class Asker {
  /** True when a limit is reached or the AI does not work. Then nothing more is asked. */
  isOut = false;
  #count = 0;
  #failures = 0;
  readonly #step: Steps;
  readonly #env: Env;
  readonly #target: PullRequestTarget;

  constructor(step: Steps, env: Env, target: PullRequestTarget) {
    this.#step = step;
    this.#env = env;
    this.#target = target;
  }

  /** `read` checks the answer inside the step, so the raw text of the model is never saved. */
  async ask<T>(question: Question, read: (value: unknown) => T): Promise<T | undefined> {
    if (this.isOut) return undefined;
    this.#count++;
    let result: { state: 'ok'; value: T } | { state: 'old' | 'off' | 'limit' };
    try {
      result = await this.#step.do(`ask ${String(this.#count)}`, ASK, () =>
        this.#askOnce(question, read),
      );
    } catch {
      this.#failures++;
      this.isOut = this.#failures >= MAX_FAILURES;
      return undefined;
    }
    switch (result.state) {
      case 'ok':
        return result.value;
      case 'old':
        throw new Ended('The pull request has changed');
      case 'off':
        throw new Ended('Reviews are switched off');
      case 'limit':
        this.isOut = true;
        return undefined;
    }
  }

  async #askOnce<T>(question: Question, read: (value: unknown) => T) {
    const { AI, DB, INBOX, REVIEWS_ENABLED } = this.#env;
    if (REVIEWS_ENABLED !== 'true') return { state: 'off' } as const;
    if (!(await isCurrent(INBOX, this.#target))) return { state: 'old' } as const;
    const id = await reserve(DB, this.#target, mostNeurons(MODEL, question), Date.now());
    if (id === undefined) return { state: 'limit' } as const;

    const answer = readResponse(await AI.run(MODEL, toRequest(MODEL, question)));
    // Without numbers we do not know the price, so the reserved amount stays.
    if (answer.inputTokens > 0) {
      await settle(DB, id, neurons(MODEL, answer.inputTokens, answer.outputTokens));
    }
    return { state: 'ok', value: read(answer.value) } as const;
  }
}

type Text = ReturnType<typeof writeReview>;

async function post(
  step: Steps,
  env: Env,
  target: PullRequestTarget,
  text: Text,
  onlySummary: Text,
): Promise<string> {
  let answer = await step.do('post the review', POST, () => postReview(env, target, text));
  // GitHub refuses everything when it does not like one line.
  if (isRefused(answer) && answer.refused.includes('(422)') && text.comments.length > 0) {
    answer = await step.do('post only the summary', POST, () =>
      postReview(env, target, onlySummary),
    );
  }
  return isRefused(answer) ? `not posted: ${answer.refused}` : answer.result;
}
