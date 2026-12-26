-- The address a reset link was mailed to. Using the link proves that address and no other. Null on a
-- link the operator made, and on those from before: they set a password and prove nothing.
ALTER TABLE password_resets ADD COLUMN email TEXT;
