-- Permission for faces and voices. When a job uses a picture, a video or a sound, the person
-- confirms that everybody in it agreed. Times are Unix milliseconds.

-- When they confirmed it. NULL when the job used no files, or is older than this rule.
ALTER TABLE jobs ADD COLUMN consent_at INTEGER;

-- "Make every missing still" is confirmed once, for the files it would use at that moment
-- (a JSON list of file ids). A file that joins a shot later is not covered.
ALTER TABLE cinema_batches ADD COLUMN consent_files TEXT NOT NULL DEFAULT '[]';
