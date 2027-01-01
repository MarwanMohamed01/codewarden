import { type Access, definitions } from './definitions.ts';
import type { Env, Target } from './env.ts';
import { ToolError } from './errors.ts';
import type { Review, ReviewComment } from './github.ts';
import type { Http } from './http-client.ts';
import { getDiff, listFiles } from './read-tools.ts';
import { findProblem } from './schema.ts';
import { getToken } from './token.ts';
import { addLabel, checkWritesAllowed, postReview, postReviewComment } from './write-tools.ts';

/** Everything a tool needs. The token fits the entrance: read or write. */
export interface Context {
  env: Env;
  http: Http;
  token: string;
  target: Target;
}

type Run = (context: Context, args: never) => Promise<unknown>;

const runs = new Map<string, Run>([
  ['get_diff', getDiff],
  ['list_files', listFiles],
  ['post_review', postReview satisfies (c: Context, a: Review) => unknown],
  ['post_review_comment', postReviewComment satisfies (c: Context, a: ReviewComment) => unknown],
  ['add_label', addLabel],
]);

/** Returns undefined when this entrance has no such tool. */
export async function runTool(
  name: string,
  args: unknown,
  access: Access,
  target: Target,
  env: Env,
  http: Http,
): Promise<{ value: unknown } | undefined> {
  const definition = definitions.get(access)?.find((d) => d.name === name);
  const run = runs.get(name);
  if (!definition || !run) return undefined;

  const problem = findProblem(definition.inputSchema, args);
  if (problem !== undefined) throw new ToolError(problem);
  if (access === 'write') checkWritesAllowed(env);

  const token = await getToken(env, http, target, access);
  // `findProblem` has just checked that the arguments fit the schema of this tool.
  return { value: await run({ env, http, token, target }, args as never) };
}
