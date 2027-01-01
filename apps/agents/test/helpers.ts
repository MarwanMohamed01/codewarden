import { env } from 'cloudflare:workers';
import { FakeGitHub, target } from '../../mcp/test/fake-github.ts';
import type { Env } from '../src/env.ts';
import type { StepConfig, Steps } from '../src/review.ts';

export const MERGE = 'd'.repeat(40);

/** Plays the AI: finds one problem in each part and says that every warning is real. */
class FakeAI {
  requests: { messages: { content: string }[] }[] = [];
  /** Called first. An answer replaces the normal one. */
  trouble: (text: string) => unknown = () => undefined;
  title = 'Wrong check';

  run = async (_: string, request: object): Promise<unknown> => {
    const asked = request as { messages: { content: string }[] };
    this.requests.push(asked);
    const text = asked.messages[1]?.content ?? '';
    const other = await this.trouble(text);
    if (other !== undefined) return other;
    const common = { kind: 'logic', severity: 'high', title: this.title, reason: 'It fails.' };
    const ids = [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    const file = /^File to review: (.+)$/m.exec(text)?.[1];
    const value = file
      ? { problems: [{ ...common, file, startLine: 1, endLine: 1 }] }
      : { judgements: ids.map((id) => ({ ...common, id, kind: 'xss', verdict: 'real' })) };
    return answer(JSON.stringify(value));
  };
}

export const answer = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 1_000, completion_tokens: 100 },
});

/** Plays the Workflow engine: repeats failed steps, and gives saved results when the code runs again. */
export class FakeSteps implements Steps {
  saved = new Map<string, unknown>();
  ran: string[] = [];
  waits: number[] = [];
  /** What happens while the Workflow waits. Returning false means: nobody called in time. */
  onWait: () => Promise<boolean> | boolean = () => false;
  onRetry: () => Promise<unknown> = () => Promise.resolve();

  async do<T>(name: string, config: StepConfig, run: () => Promise<T>): Promise<T> {
    if (this.saved.has(name)) return structuredClone(this.saved.get(name)) as T;
    for (let tries = 0; ; tries++) {
      try {
        this.ran.push(name);
        const text = JSON.stringify((await run()) ?? null);
        // The limit of Cloudflare for the result of a step.
        if (text.length > 1024 * 1024) throw new Error('The result is too large');
        this.saved.set(name, JSON.parse(text));
        return JSON.parse(text) as T;
      } catch (error) {
        if (tries >= config.retries.limit) throw error;
        await this.onRetry();
      }
    }
  }

  async waitForEvent(name: string, options: { type: string; timeout: number }): Promise<unknown> {
    if (this.saved.has(name)) return undefined;
    this.waits.push(options.timeout);
    if (!(await this.onWait())) throw new Error('timeout');
    this.saved.set(name, true);
    return undefined;
  }
}

export async function setPullRequest(headSha = target.headSha, state = 'open', isDraft = 0) {
  await env.INBOX.prepare(
    `INSERT OR REPLACE INTO pull_requests (repository_id, number, state, is_draft, is_fork, author_id,
       head_sha, base_sha, updated_at) VALUES (?, ?, ?, ?, 0, 1, ?, ?, 1)`,
  )
    .bind(target.repositoryId, target.pullNumber, state, isDraft, headSha, 'c'.repeat(40))
    .run();
}

export const finding = {
  tool: 'semgrep',
  ruleId: 'some-rule',
  level: 'error',
  message: 'MESSAGE OF THE SCANNER',
  file: 'src/app.ts',
  startLine: 1,
  endLine: 1,
};

export async function addFindings(findings: object[] = [finding], sha = MERGE, runId = 1) {
  await env.INBOX.prepare(
    `INSERT INTO scan_runs (repository_id, run_id, run_attempt, event, pr_number, sha, body_sha256,
       finding_count, findings, received_at) VALUES (?, ?, 1, 'pull_request', ?, ?, '', ?, ?, 1)`,
  )
    .bind(
      target.repositoryId,
      runId,
      target.pullNumber,
      sha,
      findings.length,
      JSON.stringify(findings),
    )
    .run();
}

export function createWorld() {
  const github = new FakeGitHub();
  const ai = new FakeAI();
  const settings: Partial<Env> = {};
  const use = (): Env => ({
    ...(env as unknown as Env),
    READ: github.server('read'),
    WRITE: github.server('write'),
    AI: ai,
    ...settings,
  });
  return { github, ai, settings, steps: new FakeSteps(), use };
}
