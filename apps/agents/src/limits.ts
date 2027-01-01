import type { PullRequestTarget } from '@codewarden/github-tools';

const DAY = 24 * 60 * 60 * 1000;
const KEEP = 30 * DAY;
const MAX_REVIEWS_PER_DAY = 5;
/** For one commit. Tries that failed count too. */
export const MAX_CALLS = 12;
const MAX_NEURONS = 1_000;
/** For all reviews together. Cloudflare gives 10,000 a day, shared with other projects of the account. */
const MAX_NEURONS_PER_DAY = 3_000;

/** Cloudflare counts a day from 00:00 UTC. */
const startOfDay = (now: number) => now - (now % DAY);
const key = (t: PullRequestTarget) => [t.repositoryId, t.pullNumber, t.headSha];

/** Notes that this commit is being reviewed. Of several calls at the same time, only one gets "started". */
export async function startReview(
  db: D1Database,
  target: PullRequestTarget,
  now: number,
): Promise<'started' | 'known' | 'limit'> {
  const [added, known] = await db.batch([
    // Counting and adding happen in one statement, so calls at the same time cannot pass the limit.
    db
      .prepare(
        `INSERT INTO reviews (repository_id, pull_number, head_sha, started_at, state)
         SELECT ?1, ?2, ?3, ?4, 'running'
         WHERE (SELECT COUNT(*) FROM reviews
                WHERE repository_id = ?1 AND pull_number = ?2 AND started_at >= ?5) < ?6
         ON CONFLICT DO NOTHING`,
      )
      .bind(...key(target), now, startOfDay(now), MAX_REVIEWS_PER_DAY),
    db
      .prepare(`SELECT 1 FROM reviews WHERE repository_id = ? AND pull_number = ? AND head_sha = ?`)
      .bind(...key(target)),
  ]);
  if (added?.meta.changes) return 'started';
  return known?.results.length ? 'known' : 'limit';
}

/** Takes the note back, because the Workflow did not start. */
export async function cancelReview(db: D1Database, target: PullRequestTarget): Promise<void> {
  await db
    .prepare(`DELETE FROM reviews WHERE repository_id = ? AND pull_number = ? AND head_sha = ?`)
    .bind(...key(target))
    .run();
}

export async function saveReview(
  db: D1Database,
  target: PullRequestTarget,
  review: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE reviews SET review = ? WHERE repository_id = ? AND pull_number = ? AND head_sha = ?`,
    )
    .bind(review, ...key(target))
    .run();
}

export async function endReview(
  db: D1Database,
  target: PullRequestTarget,
  state: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE reviews SET state = ? WHERE repository_id = ? AND pull_number = ? AND head_sha = ?`,
    )
    .bind(state, ...key(target))
    .run();
}

/**
 * Reserves the most that a call can cost, before the call. Returns undefined when a limit would be passed.
 * Without `settle`, the whole amount stays reserved: a call that failed may still have cost something.
 */
export async function reserve(
  db: D1Database,
  target: PullRequestTarget,
  most: number,
  now: number,
): Promise<string | undefined> {
  const id = crypto.randomUUID();
  const ofCommit = `FROM calls WHERE repository_id = ?2 AND pull_number = ?3 AND head_sha = ?4`;
  const added = await db
    .prepare(
      `INSERT INTO calls (id, repository_id, pull_number, head_sha, called_at, neurons)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (SELECT COUNT(*) ${ofCommit}) < ?7
         AND (SELECT COALESCE(SUM(neurons), 0) ${ofCommit}) + ?6 <= ?8
         AND (SELECT COALESCE(SUM(neurons), 0) FROM calls WHERE called_at >= ?9) + ?6 <= ?10`,
    )
    .bind(
      id,
      ...key(target),
      now,
      most,
      MAX_CALLS,
      MAX_NEURONS,
      startOfDay(now),
      MAX_NEURONS_PER_DAY,
    )
    .run();
  return added.meta.changes > 0 ? id : undefined;
}

/** Replaces the reserved amount by what the call really cost. */
export async function settle(db: D1Database, id: string, neurons: number): Promise<void> {
  await db.prepare(`UPDATE calls SET neurons = ? WHERE id = ?`).bind(neurons, id).run();
}

export async function deleteOldNotes(db: D1Database, now: number): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM reviews WHERE started_at < ?`).bind(now - KEEP),
    db.prepare(`DELETE FROM calls WHERE called_at < ?`).bind(now - KEEP),
  ]);
}
