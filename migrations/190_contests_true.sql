-- The contests a new database starts with are samples: nobody judges them and nothing is paid out.
UPDATE community_contests SET prize = 'None. This is a sample contest.'
 WHERE id IN ('cst_quietcities', 'cst_tinyloops', 'cst_firstlight');
