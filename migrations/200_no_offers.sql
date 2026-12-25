-- There are no offers any more, and no box to type a code into. The three sample codes are
-- switched off. The tables stay, so credits people already received stay explained.
UPDATE account_promo_codes SET active = 0 WHERE code IN ('HELLO-KINEFLARE', 'STUDIO-100', 'LAUNCH-WEEK');
