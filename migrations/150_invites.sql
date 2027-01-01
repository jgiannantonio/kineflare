-- Invitations to a server that is not open to everyone (KINEFLARE_SIGNUP=invite).
-- Made by `node scripts/admin.mjs invite`. Only the hash of a code is stored.
CREATE TABLE invites (
  code_hash  TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  used_by    TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX invites_used_by ON invites(used_by);

-- What the operator did with scripts/admin.mjs. Never holds a code, a token or a password.
CREATE TABLE admin_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT
);
