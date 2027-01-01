import { sha256 } from '@codewarden/http';
import type { Env } from './env.ts';
import { ToolError } from './errors.ts';
import {
  addLabelToPullRequest,
  checkLabelExists,
  checkPullRequest,
  createReview,
  createReviewComment,
  findOwnComment,
  findOwnReview,
  type PullRequest,
  type Review,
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

/** The longest text that GitHub stores. Making a text harmless can make it longer. */
const MAX_TEXT = 60_000;

function safeText(body: string): string {
  const text = makeCommentSafe(body);
  if (text === undefined || text.trim() === '' || text.length > MAX_TEXT) {
    throw new ToolError('"body" is not valid');
  }
  return text;
}

/** Posts something at most once, also when a call is repeated or the answer of GitHub gets lost. */
async function postOnce(
  { env, target }: Context,
  place: unknown[],
  post: (mark: string) => Promise<number>,
  find: (mark: string, since: number) => Promise<number | undefined>,
): Promise<{ result: 'posted' | 'duplicate'; id: number }> {
  const id = await sha256(new TextEncoder().encode(JSON.stringify(place)));
  const mark = `<!-- codewarden:${id} -->`;

  const claimed = await claim(env.NOTES, target, id, Date.now());
  switch (claimed.result) {
    case 'posted':
      return { result: 'duplicate', id: claimed.commentId };
    case 'busy':
      throw new ToolError('The same comment is being posted right now', { retryAfterSeconds: 60 });
    case 'limit':
      throw new ToolError('The limit of comments for this pull request is reached');
    case 'unclear': {
      // Our clock and the clock of GitHub can differ a little.
      const found = await find(mark, claimed.since - 5 * MINUTE);
      if (found !== undefined) {
        await markPosted(env.NOTES, id, found);
        return { result: 'duplicate', id: found };
      }
      break;
    }
    case 'claimed':
  }

  let posted: number;
  try {
    posted = await post(mark);
  } catch (error) {
    // Only when GitHub clearly said no. Otherwise the note stays, and the next try looks on GitHub first.
    if (error instanceof ToolError && !error.uncertain) await release(env.NOTES, id);
    throw error;
  }
  await markPosted(env.NOTES, id, posted);
  return { result: 'posted', id: posted };
}

const placeOf = ({ target }: Context) => [target.repositoryId, target.pullNumber, target.headSha];

export async function postReviewComment(context: Context, args: ReviewComment) {
  const { env, http, token, target } = context;
  const text = safeText(args.body);
  if (!isSafePath(args.path)) throw new ToolError('"path" is not valid');
  await checkWritable(context);
  const { result, id } = await postOnce(
    context,
    [...placeOf(context), args.path, args.side, args.line],
    (mark) => createReviewComment(http, token, target, { ...args, body: `${text}\n\n${mark}` }),
    (mark, since) => findOwnComment(http, token, target, env, mark, since),
  );
  return { result, commentId: id };
}

export async function postReview(context: Context, args: Review) {
  const { env, http, token, target } = context;
  const text = safeText(args.body);
  const comments = args.comments.map((c) => ({ ...c, body: safeText(c.body) }));
  const lines = new Set(comments.map(({ path, line }) => JSON.stringify([path, line])));
  if (lines.size < comments.length || !comments.every(({ path }) => isSafePath(path))) {
    throw new ToolError('"comments" is not valid');
  }
  await checkWritable(context);
  // The text is not part of the place: a commit gets one review, whatever a model writes next time.
  const { result, id } = await postOnce(
    context,
    ['review', ...placeOf(context)],
    (mark) => createReview(http, token, target, { body: `${text}\n\n${mark}`, comments }),
    (mark) => findOwnReview(http, token, target, env, mark),
  );
  return { result, reviewId: id };
}

export async function addLabel(context: Context, args: { label: string }) {
  const { http, token, target } = context;
  const pr = await checkWritable(context);
  if (pr.labels.includes(args.label)) return { result: 'duplicate' };
  await checkLabelExists(http, token, target, args.label);
  await addLabelToPullRequest(http, token, target, args.label);
  return { result: 'added' };
}
