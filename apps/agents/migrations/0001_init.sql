-- One row for each commit that is reviewed, written before the Workflow starts. So no commit is reviewed twice.
CREATE TABLE reviews (
  repository_id INTEGER NOT NULL,
  pull_number INTEGER NOT NULL,
  head_sha TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  -- "running", or how it ended
  state TEXT NOT NULL,
  -- The finished review as JSON, also when it was not posted.
  review TEXT,
  PRIMARY KEY (repository_id, pull_number, head_sha)
) STRICT, WITHOUT ROWID;

-- One row for each try to ask a model, written before the call with the most it can cost.
CREATE TABLE calls (
  id TEXT PRIMARY KEY,
  repository_id INTEGER NOT NULL,
  pull_number INTEGER NOT NULL,
  head_sha TEXT NOT NULL,
  called_at INTEGER NOT NULL,
  neurons REAL NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX calls_by_time ON calls (called_at);
CREATE INDEX calls_by_commit ON calls (repository_id, pull_number, head_sha);
