-- Service orders keep headings and web pages too (they were refused, and the whole order
-- with them).
CREATE TABLE schedule_item_new (
  id            INTEGER PRIMARY KEY,
  schedule_id   INTEGER NOT NULL REFERENCES schedule(id) ON DELETE CASCADE,
  idx           INTEGER NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('song','scripture','media','presentation','timer','blank','alert','header','web')),
  ref_id        INTEGER,
  ref_text      TEXT,
  override_json TEXT,
  notes         TEXT
);
INSERT INTO schedule_item_new SELECT id, schedule_id, idx, kind, ref_id, ref_text, override_json, notes FROM schedule_item;
DROP TABLE schedule_item;
ALTER TABLE schedule_item_new RENAME TO schedule_item;
CREATE INDEX schedule_item_order ON schedule_item(schedule_id, idx);
