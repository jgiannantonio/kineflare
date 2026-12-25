-- Who may be shown to other people.

-- Demo accounts added by KINEFLARE_DEMO_SEED. They stay readable while publishing is closed,
-- and every screen marks them as samples.
ALTER TABLE users ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0;

-- Demo accounts from before this column: a full account that has neither an email nor a password.
-- Sign-up always sets both, so no member can match.
UPDATE users SET is_sample = 1 WHERE is_guest = 0 AND email IS NULL AND password_hash IS NULL;

-- Set by `node scripts/admin.mjs suspend`. A suspended member cannot sign in and is not shown.
ALTER TABLE users ADD COLUMN suspended_at INTEGER;
