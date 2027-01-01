-- One row for each place where we comment, written before the comment is posted.
-- "pending" means: we tried, but do not know yet if GitHub stored it.
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  repository_id INTEGER NOT NULL,
  pull_number INTEGER NOT NULL,
  commit_sha TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'posted')),
  claimed_at INTEGER NOT NULL,
  comment_id INTEGER
) STRICT, WITHOUT ROWID;

CREATE INDEX comments_by_pull_request ON comments (repository_id, pull_number, commit_sha);
