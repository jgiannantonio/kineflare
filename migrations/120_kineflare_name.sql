-- The product was renamed from Halation to Kineflare. Earlier migrations stay
-- untouched; this one carries the seeded names forward.
UPDATE account_promo_codes SET code = 'HELLO-KINEFLARE' WHERE code = 'HELLO-HALATION';
UPDATE account_promo_redemptions SET code = 'HELLO-KINEFLARE' WHERE code = 'HELLO-HALATION';
UPDATE community_contests SET rules = replace(rules, 'published on Halation.', 'published on Kineflare.');
