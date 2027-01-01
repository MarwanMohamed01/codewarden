import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Finding } from '@codewarden/findings';
import {
  addProblems,
  type ChangedFile,
  groupFindings,
  judgePackage,
  mergeJudgements,
  type Judgement,
  type Model,
  modelNames,
  planReview,
  planTriage,
  readReview,
  readTriage,
  writeReview,
} from '@codewarden/review';
import type { AnswerKey, Judgements } from './measurement.ts';
import { ModelStore } from './model-store.ts';
import { type Opinions, scoreAgents, scoreScanners } from './review-measurement.ts';

/** Does both jobs. The larger model is too expensive, see docs/AGENT_MEASUREMENT.md. */
const AGENT_MODEL: Model = '@cf/google/gemma-4-26b-a4b-it';

export const sample = new URL('../benchmarks/sample/', import.meta.url);
export const answersFolder = fileURLToPath(new URL('answers/', sample));
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, sample), 'utf8'));

/**
 * What the agents get to see of the sample. Nothing else may be given to them: the answer key and the
 * judgements are only for the scoring.
 */
function readInput(): { files: ChangedFile[]; findings: Finding[] } {
  const { files } = read('diff.json') as { files: ChangedFile[] };
  const findings = (read('findings.json') as Finding[]).filter(({ tool }) => tool !== 'sonar');
  return { files, findings };
}

export async function triageSample(store: ModelStore, model: Model) {
  const { files, findings } = readInput();
  const { groups, outside } = groupFindings(files, findings);
  const judgements: Judgement[] = groups.flatMap((g) => judgePackage(g) ?? []);
  const batches = planTriage(
    files,
    groups.filter((g) => g.packageName === undefined),
  );
  const answers = await Promise.all(
    batches.map(async (b) => readTriage(b, await store.answer(model, b.question))),
  );
  judgements.push(...answers.flatMap((a) => a.judgements));
  return {
    groups,
    outside,
    problems: mergeJudgements(judgements),
    missing: answers.flatMap((a) => a.missing),
  };
}

/** All calls of one commit together may be 12, and the triager needs some of them. */
const MAX_PARTS = 9;

export async function reviewSample(store: ModelStore, model: Model) {
  const { parts, skipped } = planReview(readInput().files, MAX_PARTS);
  const answers = await Promise.all(
    parts.map(async (part) => readReview(part, await store.answer(model, part.question))),
  );
  return {
    problems: addProblems(
      [],
      answers.flatMap((a) => a ?? []),
    ),
    skipped,
    failed: answers.filter((a) => a === undefined).length,
  };
}

/** The review that the pull request would get, from saved answers only. */
export async function writeSampleReview() {
  const store = new ModelStore(answersFolder);
  const triage = await triageSample(store, AGENT_MODEL);
  const review = await reviewSample(store, AGENT_MODEL);
  return writeReview({
    files: readInput().files,
    problems: addProblems(triage.problems, review.problems),
    skipped: review.skipped,
    unlisted: 0,
    isRead: true,
    hasFindings: true,
    unjudged: triage.missing.length,
    outside: triage.outside.length,
  });
}

/** All systems of REVIEW_MEASUREMENT.md, from saved answers only. */
export async function scoreSystems() {
  const key = read('answer-key.json') as AnswerKey;
  const opinions = read('review-judgements.json') as Opinions;
  const scanners = scoreScanners(
    key,
    read('judgements.json') as Judgements,
    read('findings.json') as Finding[],
  );
  const triaged = await Promise.all(
    modelNames.map(async (model) => {
      const { problems } = await triageSample(new ModelStore(answersFolder), model);
      return {
        name: `triager, ${model.split('/').at(-1) ?? model}`,
        score: scoreAgents(key, opinions, problems),
      };
    }),
  );
  const store = new ModelStore(answersFolder);
  const { problems } = await triageSample(store, AGENT_MODEL);
  const review = await reviewSample(store, AGENT_MODEL);
  return [
    { name: 'scanners alone', score: scanners },
    ...triaged,
    { name: 'reviewer, gemma-4-26b-a4b-it', score: scoreAgents(key, opinions, review.problems) },
    {
      name: 'triager and reviewer, gemma-4-26b-a4b-it',
      score: scoreAgents(key, opinions, addProblems(problems, review.problems)),
    },
  ];
}

/** An example for people: the whole review in one file. */
export async function toExample(): Promise<string> {
  const { body, comments } = await writeSampleReview();
  const list = comments.map((c) => `#### ${c.path}, line ${String(c.line)}\n\n${c.body}`);
  return `<!-- Made by "npm run measure". Do not edit it by hand. -->\n\n${body}\n\n---\n\n## Comments in the code\n\n${list.join('\n\n')}\n`;
}
