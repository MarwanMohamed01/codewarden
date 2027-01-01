const DAY = 24 * 60 * 60 * 1000;
export const KEEP_DAYS = 30;

export interface PullRequestEvent {
  bodySha256: string;
  deliveryId: string;
  repositoryId: number;
  number: number;
  state: 'open' | 'closed';
  isDraft: boolean;
  isFork: boolean;
  authorId: number;
  headSha: string;
  baseSha: string;
  updatedAt: number;
}

/**
 * Notes the message and updates the pull request. `batch` is all or nothing: a crash cannot leave a
 * message that is noted but not handled.
 * - "duplicate": the same message was handled before.
 * - "outdated": a newer message about this pull request came first.
 */
export async function savePullRequest(
  db: D1Database,
  event: PullRequestEvent,
): Promise<'stored' | 'duplicate' | 'outdated'> {
  const [noted, updated] = await db.batch([
    db
      .prepare(
        `INSERT INTO deliveries (body_sha256, delivery_id, received_at) VALUES (?, ?, ?)
         ON CONFLICT DO NOTHING`,
      )
      .bind(event.bodySha256, event.deliveryId, Date.now()),
    // Messages can arrive in the wrong order, so an old one never replaces a newer one.
    db
      .prepare(
        `INSERT INTO pull_requests (repository_id, number, state, is_draft, is_fork, author_id,
           head_sha, base_sha, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET state = excluded.state, is_draft = excluded.is_draft,
           is_fork = excluded.is_fork, author_id = excluded.author_id, head_sha = excluded.head_sha,
           base_sha = excluded.base_sha, updated_at = excluded.updated_at
         WHERE excluded.updated_at >= pull_requests.updated_at`,
      )
      .bind(
        event.repositoryId,
        event.number,
        event.state,
        Number(event.isDraft),
        Number(event.isFork),
        event.authorId,
        event.headSha,
        event.baseSha,
        event.updatedAt,
      ),
  ]);
  if (noted?.meta.changes === 0) return 'duplicate';
  return updated?.meta.changes === 0 ? 'outdated' : 'stored';
}

/** The newest known commit of a pull request. */
export function findHead(
  db: D1Database,
  repositoryId: number,
  number: number,
): Promise<string | null> {
  return db
    .prepare(`SELECT head_sha FROM pull_requests WHERE repository_id = ? AND number = ?`)
    .bind(repositoryId, number)
    .first<string>('head_sha');
}

export interface ScanRun {
  repositoryId: number;
  runId: number;
  runAttempt: number;
  event: string;
  prNumber: number | null;
  sha: string;
  bodySha256: string;
  findingCount: number;
  findings: string;
}

/** Stores the findings of one attempt of a workflow run. The first upload wins. */
export async function saveScanRun(
  db: D1Database,
  run: ScanRun,
): Promise<'stored' | 'duplicate' | 'conflict'> {
  const inserted = await db
    .prepare(
      `INSERT INTO scan_runs (repository_id, run_id, run_attempt, event, pr_number, sha, body_sha256,
         finding_count, findings, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      run.repositoryId,
      run.runId,
      run.runAttempt,
      run.event,
      run.prNumber,
      run.sha,
      run.bodySha256,
      run.findingCount,
      run.findings,
      Date.now(),
    )
    .run();
  if (inserted.meta.changes > 0) return 'stored';

  const first = await db
    .prepare(
      `SELECT body_sha256 FROM scan_runs WHERE repository_id = ? AND run_id = ? AND run_attempt = ?`,
    )
    .bind(run.repositoryId, run.runId, run.runAttempt)
    .first<string>('body_sha256');
  return first === run.bodySha256 ? 'duplicate' : 'conflict';
}

/** Deletes old messages and findings. Pull requests stay, so a very old message is still "outdated". */
export async function deleteOldRows(db: D1Database, now: number): Promise<void> {
  const limit = now - KEEP_DAYS * DAY;
  await db.batch([
    db.prepare(`DELETE FROM deliveries WHERE received_at < ?`).bind(limit),
    db.prepare(`DELETE FROM scan_runs WHERE received_at < ?`).bind(limit),
  ]);
}
