-- A handle made from an address told a stranger that the address has an account.
-- 1 on every account from before: its handle may come from its address. The server looks once, at
-- the first start where it sends mail, and gives those a random one (src/server/account/handles.ts).
ALTER TABLE users ADD COLUMN handle_from_address INTEGER NOT NULL DEFAULT 0;
UPDATE users SET handle_from_address = 1 WHERE is_guest = 0 AND COALESCE(email, pending_email) IS NOT NULL;

-- 1 while a call to the provider was sent and nobody knows what it cost. Such a job counts against
-- the daily caps at its price, also when it failed.
ALTER TABLE jobs ADD COLUMN cost_unknown INTEGER NOT NULL DEFAULT 0;
