import { z } from 'zod';
import type { Env } from './env.ts';
import { HttpError, parseJson, readBody, sha256 } from '@codewarden/http';
import { isSignedByGitHub } from './signature.ts';
import { savePullRequest } from './store.ts';

/** GitHub sends up to 25 MB, but a pull request event is far smaller. */
const MAX_BYTES = 1024 * 1024;
const MIN_SECRET_LENGTH = 32;

/** The actions that change what must be reviewed. Others, such as "labeled", are ignored. */
const actions = new Set([
  'opened',
  'reopened',
  'synchronize',
  'closed',
  'ready_for_review',
  'converted_to_draft',
]);

const id = z.int().positive();
const sha = z.string().regex(/^[0-9a-f]{40}$/);

/** Only what we need. Everything else in the message, such as the title, is dropped here. */
const pullRequestEvent = z.object({
  action: z.string(),
  repository: z.object({ id }),
  pull_request: z.object({
    number: id,
    state: z.enum(['open', 'closed']),
    draft: z.boolean(),
    updated_at: z.iso.datetime({ offset: true }),
    user: z.object({ id }),
    // The repo is null when the fork was deleted.
    head: z.object({ sha, repo: z.object({ id }).nullable() }),
    base: z.object({ sha }),
  }),
});

export async function receiveWebhook(request: Request, env: Env): Promise<Response> {
  const secret = env.GITHUB_WEBHOOK_SECRET ?? '';
  // An empty secret would let everybody sign, so refuse to work without a real one.
  if (secret.length < MIN_SECRET_LENGTH) {
    console.error({ door: 'webhook', problem: 'GITHUB_WEBHOOK_SECRET is missing or too short' });
    throw new HttpError(503, 'Not configured');
  }

  const body = await readBody(request, MAX_BYTES);
  // Nothing in the message is used before this line.
  if (!(await isSignedByGitHub(body, request.headers.get('x-hub-signature-256'), secret))) {
    throw new HttpError(401, 'Bad signature');
  }

  // The two headers are not signed. A wrong event name can only make the check of the shape fail.
  if (request.headers.get('x-github-event') !== 'pull_request') {
    return Response.json({ result: 'ignored' });
  }
  const deliveryId = z.guid().safeParse(request.headers.get('x-github-delivery'));
  if (!deliveryId.success) throw new HttpError(400, 'Bad delivery id');

  const event = pullRequestEvent.safeParse(parseJson(body));
  if (!event.success) throw new HttpError(400, 'Unexpected message');
  const { action, repository, pull_request: pr } = event.data;
  if (!env.ALLOWED_REPOSITORY_IDS.includes(repository.id)) {
    throw new HttpError(403, 'Repository not allowed');
  }
  if (!actions.has(action)) return Response.json({ result: 'ignored' });

  const isFork = pr.head.repo?.id !== repository.id;
  const result = await savePullRequest(env.DB, {
    bodySha256: await sha256(body),
    deliveryId: deliveryId.data,
    repositoryId: repository.id,
    number: pr.number,
    state: pr.state,
    isDraft: pr.draft,
    isFork,
    authorId: pr.user.id,
    headSha: pr.head.sha,
    baseSha: pr.base.sha,
    updatedAt: Date.parse(pr.updated_at),
  });
  // Also for a duplicate: when the start fails, GitHub can send the message again. A commit starts only once.
  // Our tools refuse to write on a pull request from a fork, so a review would be a waste.
  const needsReview = pr.state === 'open' && !pr.draft && !isFork;
  if (needsReview && result !== 'outdated') {
    await env.AGENTS.start({
      repositoryId: repository.id,
      pullNumber: pr.number,
      headSha: pr.head.sha,
    });
  }
  console.log({ door: 'webhook', result, repository: repository.id, pr: pr.number, action });
  return Response.json({ result }, { status: result === 'stored' ? 202 : 200 });
}
