import type { Finding } from '@codewarden/findings';
import type { PullRequestTarget } from '@codewarden/github-tools';

/** False when the pull request has a newer commit, was closed or became a draft. */
export async function isCurrent(db: D1Database, target: PullRequestTarget): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM pull_requests WHERE repository_id = ? AND number = ? AND head_sha = ?
         AND state = 'open' AND is_draft = 0`,
    )
    .bind(target.repositoryId, target.pullNumber, target.headSha)
    .first();
  return row !== null;
}

/**
 * The newest findings for exactly this test merge. The public Worker checked their form. They are claims by
 * whoever controls the code of the pull request, not facts.
 */
export async function loadFindings(
  db: D1Database,
  target: PullRequestTarget,
  testMerge: string,
): Promise<Finding[] | undefined> {
  const text = await db
    .prepare(
      `SELECT findings FROM scan_runs WHERE repository_id = ? AND pr_number = ? AND sha = ?
         AND event = 'pull_request' ORDER BY run_id DESC, run_attempt DESC LIMIT 1`,
    )
    .bind(target.repositoryId, target.pullNumber, testMerge)
    .first<string>('findings');
  return text === null ? undefined : (JSON.parse(text) as Finding[]);
}
