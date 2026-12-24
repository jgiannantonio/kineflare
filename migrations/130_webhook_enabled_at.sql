-- When an endpoint was last switched on. Generations that finished before that are not sent to it,
-- so switching an endpoint back on does not replay what happened while it was off.
ALTER TABLE dev_webhooks ADD COLUMN enabled_at INTEGER NOT NULL DEFAULT 0;
UPDATE dev_webhooks SET enabled_at = created_at;
