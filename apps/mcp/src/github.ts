import type { Env, Target } from './env.ts';
import { ToolError } from './errors.ts';
import { askGitHub, type Http } from './http-client.ts';
import { isRecord } from './json.ts';

// This file is the complete list of what we ever ask GitHub about a pull request. The right "pull requests:
// write" would also allow approving, closing and editing, so there must be no general function here.

export const FILES_PER_PAGE = 100;
const COMMENTS_PER_PAGE = 100;
const MAX_COMMENT_PAGES = 3;

export interface ChangedFile {
  path: string;
  previousPath: string | undefined;
  status: string;
  additions: number;
  deletions: number;
  /** Missing for binary files, very large files and files that were only renamed. */
  patch: string | undefined;
}

export interface PullRequest {
  isFork: boolean;
  changedFiles: number;
  labels: string[];
  /** The commit that GitHub Actions tests. Undefined while GitHub still computes it, or with conflicts. */
  testMerge: string | undefined;
}

const pull = (t: Target) => `/repos/${t.repository}/pulls/${String(t.pullNumber)}`;
const unexpected = (uncertain = false) =>
  new ToolError('Unexpected answer from GitHub', { uncertain });

/** Reads the pull request and refuses when it is not the open one, in the right repo, that was reviewed. */
export async function checkPullRequest(
  http: Http,
  token: string,
  target: Target,
): Promise<PullRequest> {
  const pr = await askGitHub(http, token, 'GET', pull(target));
  if (
    !isRecord(pr) ||
    !isRecord(pr.head) ||
    !isRecord(pr.base) ||
    !isRecord(pr.base.repo) ||
    typeof pr.changed_files !== 'number' ||
    !Array.isArray(pr.labels)
  ) {
    throw unexpected();
  }
  // A name can be given to another repo. The id cannot.
  if (pr.base.repo.id !== target.repositoryId) throw new ToolError('Wrong repository');
  if (pr.state !== 'open') throw new ToolError('The pull request is not open');
  if (pr.head.sha !== target.headSha) {
    throw new ToolError('The pull request has a newer commit than the reviewed one');
  }
  return {
    // The repo is null when the fork was deleted.
    isFork: !isRecord(pr.head.repo) || pr.head.repo.id !== target.repositoryId,
    changedFiles: pr.changed_files,
    labels: pr.labels.flatMap((l: unknown) =>
      isRecord(l) && typeof l.name === 'string' ? [l.name] : [],
    ),
    // Only then the number is the test merge. Otherwise it can be an old one.
    testMerge:
      pr.mergeable === true &&
      typeof pr.merge_commit_sha === 'string' &&
      /^[0-9a-f]{40}$/.test(pr.merge_commit_sha)
        ? pr.merge_commit_sha
        : undefined,
  };
}

export async function listChangedFiles(
  http: Http,
  token: string,
  target: Target,
  page: number,
): Promise<ChangedFile[]> {
  const query = `per_page=${String(FILES_PER_PAGE)}&page=${String(page)}`;
  const files = await askGitHub(http, token, 'GET', `${pull(target)}/files?${query}`);
  if (!Array.isArray(files)) throw unexpected();
  return files.map((f: unknown) => {
    if (
      !isRecord(f) ||
      typeof f.filename !== 'string' ||
      typeof f.status !== 'string' ||
      typeof f.additions !== 'number' ||
      typeof f.deletions !== 'number'
    ) {
      throw unexpected();
    }
    return {
      path: f.filename,
      previousPath: typeof f.previous_filename === 'string' ? f.previous_filename : undefined,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: typeof f.patch === 'string' ? f.patch : undefined,
    };
  });
}

export interface ReviewComment {
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  body: string;
}

export async function createReviewComment(
  http: Http,
  token: string,
  target: Target,
  comment: ReviewComment,
): Promise<number> {
  const answer = await askGitHub(http, token, 'POST', `${pull(target)}/comments`, {
    body: comment.body,
    commit_id: target.headSha,
    path: comment.path,
    line: comment.line,
    side: comment.side,
  });
  if (!isRecord(answer) || typeof answer.id !== 'number') throw unexpected(true);
  return answer.id;
}

export interface Review {
  body: string;
  comments: { path: string; line: number; body: string }[];
}

export async function createReview(
  http: Http,
  token: string,
  target: Target,
  review: Review,
): Promise<number> {
  const answer = await askGitHub(http, token, 'POST', `${pull(target)}/reviews`, {
    commit_id: target.headSha,
    body: review.body,
    // Never from a caller. The same request could approve the pull request, or block it.
    event: 'COMMENT',
    comments: review.comments.map(({ path, line, body }) => ({ path, line, side: 'RIGHT', body })),
  });
  if (!isRecord(answer) || typeof answer.id !== 'number') throw unexpected(true);
  return answer.id;
}

export async function findOwnComment(
  http: Http,
  token: string,
  target: Target,
  env: Env,
  mark: string,
  since: number,
): Promise<number | undefined> {
  return findOwn(
    http,
    token,
    `${pull(target)}/comments?since=${new Date(since).toISOString()}&`,
    env,
    mark,
  );
}

export async function findOwnReview(
  http: Http,
  token: string,
  target: Target,
  env: Env,
  mark: string,
): Promise<number | undefined> {
  return findOwn(http, token, `${pull(target)}/reviews?`, env, mark);
}

/** Looks for a text of our own App that ends with the mark. Others could copy the mark. */
async function findOwn(
  http: Http,
  token: string,
  address: string,
  env: Env,
  mark: string,
): Promise<number | undefined> {
  for (let page = 1; page <= MAX_COMMENT_PAGES; page++) {
    const path = `${address}per_page=${String(COMMENTS_PER_PAGE)}&page=${String(page)}`;
    const comments = await askGitHub(http, token, 'GET', path);
    if (!Array.isArray(comments)) throw unexpected();
    for (const c of comments as unknown[]) {
      if (
        isRecord(c) &&
        isRecord(c.user) &&
        c.user.login === env.GITHUB_BOT_LOGIN &&
        typeof c.id === 'number' &&
        typeof c.body === 'string' &&
        c.body.endsWith(mark)
      ) {
        return c.id;
      }
    }
    if (comments.length < COMMENTS_PER_PAGE) return undefined;
  }
  // Not finding it would mean posting it again, so we must be sure.
  throw new ToolError('Too many comments to check for a duplicate');
}

/** Fails when the repo has no such label, so that a tool never creates one. */
export async function checkLabelExists(
  http: Http,
  token: string,
  target: Target,
  label: string,
): Promise<void> {
  await askGitHub(
    http,
    token,
    'GET',
    `/repos/${target.repository}/labels/${encodeURIComponent(label)}`,
  );
}

export async function addLabelToPullRequest(
  http: Http,
  token: string,
  target: Target,
  label: string,
): Promise<void> {
  const path = `/repos/${target.repository}/issues/${String(target.pullNumber)}/labels`;
  await askGitHub(http, token, 'POST', path, { labels: [label] });
}
