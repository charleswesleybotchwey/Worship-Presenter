-- Squeeze backs (as TV stations do): the screen's picture shrinks into a box and a panel
-- (the offering, a notice, a sponsor) comes in around it. Each is a canvas with one view of
-- the kind "program", which is where the screen's own picture goes.
CREATE TABLE squeeze (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  json  TEXT NOT NULL
);
