-- Tools for the person who runs the server (scripts/admin.mjs).

-- One-time links to set a new password. Only the hash of a code is stored.
CREATE TABLE password_resets (
  code_hash  TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX password_resets_user ON password_resets(user_id);

-- Set by `takedown`. The owner keeps the file; nobody else is ever shown it again.
ALTER TABLE assets ADD COLUMN taken_down_at INTEGER;
