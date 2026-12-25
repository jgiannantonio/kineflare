-- What a deleted account had spent in its last 24 hours. Its jobs go with it, and without this
-- line the server's daily budget would forget the money. No link to the person is kept.
CREATE TABLE spend_kept (
  at  INTEGER NOT NULL,
  usd REAL NOT NULL
);
