-- Accounts that hold up: proven addresses, counted guesses, known browsers, file removals that finish.
-- Every code, token and key below is stored only as a hash.

-- The address waiting for its link to be used. `email` holds proven addresses only, so an
-- account with a pending address and no email has not confirmed yet.
ALTER TABLE users ADD COLUMN pending_email TEXT;
-- The friend's invite code a member signed up with, until both have their credits for it.
ALTER TABLE users ADD COLUMN pending_ref TEXT;
CREATE INDEX users_pending_email ON users(pending_email) WHERE pending_email IS NOT NULL;

-- One-time links: `confirm` proves `email`, `export` opens the member's own download.
CREATE TABLE account_links (
  code_hash  TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,                        -- confirm | export
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX account_links_user ON account_links(user_id, kind);

-- Wrong passwords and codes. In the database, so a restart or a second process forgets nothing.
CREATE TABLE auth_attempts (
  id  INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  at  INTEGER NOT NULL
);
CREATE INDEX auth_attempts_key ON auth_attempts(key, at);

-- Browsers that have logged in to an account before. A stranger's guesses never lock these out.
CREATE TABLE login_devices (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  seen_at     INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_hash)
);

-- Files to take off the disk. Written with the delete itself, and kept until the file is gone.
CREATE TABLE file_removals (
  path       TEXT PRIMARY KEY,
  tries      INTEGER NOT NULL DEFAULT 0,
  next_at    INTEGER NOT NULL,
  last_error TEXT
);
CREATE INDEX file_removals_next ON file_removals(next_at);
