-- Titles (lower thirds with names): a design whose words change, and the list of names to
-- show with it. Switched on and off in Live, over everything else.
CREATE TABLE title (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  json  TEXT NOT NULL
);
