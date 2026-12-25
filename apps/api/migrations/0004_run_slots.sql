-- Agent runs started per UTC minute, across every visitor of the public demo.
CREATE TABLE run_slots (
  minute TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
