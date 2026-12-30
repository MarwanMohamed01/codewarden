-- The notebook of webhook messages already handled.
-- The key is the fingerprint of the body, because GitHub signs the body but not the delivery id.
CREATE TABLE deliveries (
  body_sha256 TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL,
  received_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- The newest known state of each pull request. No titles or descriptions: they are hostile text.
CREATE TABLE pull_requests (
  repository_id INTEGER NOT NULL,
  number INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed')),
  is_draft INTEGER NOT NULL CHECK (is_draft IN (0, 1)),
  is_fork INTEGER NOT NULL CHECK (is_fork IN (0, 1)),
  author_id INTEGER NOT NULL,
  head_sha TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (repository_id, number)
) STRICT, WITHOUT ROWID;

-- One row for each upload of findings. The key allows one upload for each attempt of a workflow run.
-- The findings are claims by whoever controls the code of that run, not facts.
CREATE TABLE scan_runs (
  repository_id INTEGER NOT NULL,
  run_id INTEGER NOT NULL,
  run_attempt INTEGER NOT NULL,
  event TEXT NOT NULL,
  pr_number INTEGER,
  sha TEXT NOT NULL,
  body_sha256 TEXT NOT NULL,
  finding_count INTEGER NOT NULL,
  findings TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (repository_id, run_id, run_attempt)
) STRICT;
