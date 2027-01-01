import { connect, pins, type PullRequestTarget } from '@codewarden/github-tools';
import type { ChangedFile } from '@codewarden/review';
import type { Env } from './env.ts';

/** The pull request changed, or something is not allowed. Trying again cannot help. */
export interface Refused {
  refused: string;
}

/** Problems that can be gone in a minute. Everything else is final. */
const TEMPORARY = /^(GitHub did not answer|GitHub has a problem|GitHub asks us|Unexpected answer)/;

async function use<T>(
  env: Env,
  access: 'read' | 'write',
  target: PullRequestTarget,
  tool: string,
  args: Record<string, unknown> = {},
): Promise<T | Refused> {
  const connection =
    access === 'read'
      ? await connect(env.READ, target, pins.read)
      : await connect(env.WRITE, target, pins.write);
  const answer = await connection.call(tool, args);
  // The form of the answer belongs to the fingerprint that we accepted.
  if (answer.ok) return answer.value as T;
  // The Workflow tries the step again after an error.
  if (answer.retryAfterSeconds !== undefined || TEMPORARY.test(answer.error)) {
    throw new Error(answer.error);
  }
  return { refused: answer.error };
}

export const isRefused = (value: object): value is Refused => 'refused' in value;

interface FileList {
  files: { path: string }[];
  totalFiles: number;
  testMerge: string | null;
}

export const listFiles = (env: Env, target: PullRequestTarget) =>
  use<FileList>(env, 'read', target, 'list_files');

interface Diff {
  files: ChangedFile[];
  omitted: (ChangedFile & { reason: string; unusualPath?: boolean })[];
  totalFiles: number;
}

export const getDiff = (env: Env, target: PullRequestTarget, path?: string) =>
  use<Diff>(env, 'read', target, 'get_diff', path === undefined ? {} : { path });

export const postReview = (
  env: Env,
  target: PullRequestTarget,
  review: { body: string; comments: object[] },
) => use<{ result: 'posted' | 'duplicate' }>(env, 'write', target, 'post_review', { ...review });
