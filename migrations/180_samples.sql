-- True for a file the demo (mock) mode handed out: ready-made, not made from the prompt.
-- Kept on the file, so it stays marked if the server later makes real generations.
ALTER TABLE assets ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0;

UPDATE assets SET is_sample = 1 WHERE job_id IN (SELECT id FROM jobs WHERE treg_call_id = 'mock');
-- Generated files without a job are Cinema cuts. The seeded community has none either, but its
-- pictures were made from the prompts they show, so they are left out.
UPDATE assets SET is_sample = 1
 WHERE source = 'generated' AND job_id IS NULL
   AND user_id NOT IN (SELECT id FROM users WHERE is_sample = 1)
   AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.user_id = assets.user_id AND j.treg_call_id IS NOT NULL AND j.treg_call_id != 'mock');
