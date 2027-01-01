import { sha256 } from '@codewarden/http';
import type { Env } from './env.ts';
import { ToolError } from './errors.ts';
import {
  addLabelToPullRequest,
  checkLabelExists,
  checkPullRequest,
  createReviewComment,
  findOwnComment,
  type PullRequest,
  type ReviewComment,
} from './github.ts';
import { claim, markPosted, release } from './notes.ts';
import { isSafePath, makeCommentSafe } from './text.ts';
import type { Context } from './tools.ts';

const MINUTE = 60_000;

/** The off switch. It is checked before we even ask for a token that can write. */
export function checkWritesAllowed(env: Env): void {
  if (env.WRITES_ENABLED !== 'true') throw new ToolError('Writing is switched off');
}

async function checkWritable({ http, token, target }: Context): Promise<PullRequest> {
  const pr = await checkPullRequest(http, token, target);
  if (pr.isFork) throw new ToolError('Writing on a pull request from a fork is not allowed');
  return pr;
}

export async function postReviewComment(context: Context, args: ReviewComment) {
  const { env, http, token, target } = context;
  const text = makeCommentSafe(args.body);
  if (text === undefined || text.trim() === '') throw new ToolError('"body" is not valid');
  if (!isSafePath(args.path)) throw new ToolError('"path" is not valid');
  await checkWritable(context);

  const place = [target.repositoryId, target.pullNumber, target.headSha, args.path, args.side];
  const id = await sha256(new TextEncoder().encode(JSON.stringify([...place, args.line])));
  const mark = `<!-- codewarden:${id} -->`;

  const claimed = await claim(env.NOTES, target, id, Date.now());
  switch (claimed.result) {
    case 'posted':
      return { result: 'duplicate', commentId: claimed.commentId };
    case 'busy':
      throw new ToolError('The same comment is being posted right now', { retryAfterSeconds: 60 });
    case 'limit':
      throw new ToolError('The limit of comments for this pull request is reached');
    case 'unclear': {
      // Our clock and the clock of GitHub can differ a little.
      const since = claimed.since - 5 * MINUTE;
      const found = await findOwnComment(http, token, target, env, mark, since);
      if (found !== undefined) {
        await markPosted(env.NOTES, id, found);
        return { result: 'duplicate', commentId: found };
      }
      break;
    }
    case 'claimed':
  }

  let commentId: number;
  try {
    commentId = await createReviewComment(http, token, target, {
      ...args,
      body: `${text}\n\n${mark}`,
    });
  } catch (error) {
    // Only when GitHub clearly said no. Otherwise the note stays, and the next try looks on GitHub first.
    if (error instanceof ToolError && !error.uncertain) await release(env.NOTES, id);
    throw error;
  }
  await markPosted(env.NOTES, id, commentId);
  return { result: 'posted', commentId };
}

export async function addLabel(context: Context, args: { label: string }) {
  const { http, token, target } = context;
  const pr = await checkWritable(context);
  if (pr.labels.includes(args.label)) return { result: 'duplicate' };
  await checkLabelExists(http, token, target, args.label);
  await addLabelToPullRequest(http, token, target, args.label);
  return { result: 'added' };
}
