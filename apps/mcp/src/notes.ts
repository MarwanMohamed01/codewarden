import type { Target } from './env.ts';

const MAX_PER_COMMIT = 10;
const MAX_PER_PULL_REQUEST = 30;
/** After this time, a call that never finished is surely dead. */
const PENDING_MS = 60_000;

export type Claim =
  | { result: 'claimed' }
  | { result: 'posted'; commentId: number }
  | { result: 'busy' }
  | { result: 'limit' }
  /** An earlier try may have worked. We own the place now, but must look on GitHub first. */
  | { result: 'unclear'; since: number };

interface Row {
  state: 'pending' | 'posted';
  claimed_at: number;
  comment_id: number | null;
}

const read = (db: D1Database, id: string) =>
  db
    .prepare(`SELECT state, claimed_at, comment_id FROM comments WHERE id = ?`)
    .bind(id)
    .first<Row>();

/** Reserves the place of a comment. Of several calls at the same time, only one gets it. */
export async function claim(
  db: D1Database,
  target: Target,
  id: string,
  now: number,
): Promise<Claim> {
  let row = await read(db, id);
  if (!row) {
    // Counting and adding happen in one statement, so calls at the same time cannot pass the limit.
    const added = await db
      .prepare(
        `INSERT INTO comments (id, repository_id, pull_number, commit_sha, state, claimed_at)
         SELECT ?1, ?2, ?3, ?4, 'pending', ?5
         WHERE (SELECT COUNT(*) FROM comments
                WHERE repository_id = ?2 AND pull_number = ?3) < ?6
           AND (SELECT COUNT(*) FROM comments
                WHERE repository_id = ?2 AND pull_number = ?3 AND commit_sha = ?4) < ?7
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        id,
        target.repositoryId,
        target.pullNumber,
        target.headSha,
        now,
        MAX_PER_PULL_REQUEST,
        MAX_PER_COMMIT,
      )
      .run();
    if (added.meta.changes > 0) return { result: 'claimed' };
    row = await read(db, id);
    if (!row) return { result: 'limit' };
  }
  if (row.state === 'posted') return { result: 'posted', commentId: row.comment_id ?? 0 };
  if (now - row.claimed_at < PENDING_MS) return { result: 'busy' };
  const taken = await db
    .prepare(
      `UPDATE comments SET claimed_at = ? WHERE id = ? AND state = 'pending' AND claimed_at = ?`,
    )
    .bind(now, id, row.claimed_at)
    .run();
  return taken.meta.changes > 0 ? { result: 'unclear', since: row.claimed_at } : { result: 'busy' };
}

export async function markPosted(db: D1Database, id: string, commentId: number): Promise<void> {
  await db
    .prepare(`UPDATE comments SET state = 'posted', comment_id = ? WHERE id = ?`)
    .bind(commentId, id)
    .run();
}

/** Frees the place again, because GitHub clearly did not store the comment. */
export async function release(db: D1Database, id: string): Promise<void> {
  await db.prepare(`DELETE FROM comments WHERE id = ? AND state = 'pending'`).bind(id).run();
}
