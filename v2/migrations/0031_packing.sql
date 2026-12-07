-- Equipaje del viaje: lo común (cadenas, botiquín… con quién lo lleva) y lo de cada uno (cada persona marca lo suyo).
CREATE TABLE packing_items (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('shared', 'personal')),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (trip_id, kind, name)
);
CREATE INDEX packing_items_trip ON packing_items(trip_id, kind, created_at);

-- Una marca por persona y cosa. En lo común basta la de cualquiera (ya está en la maleta del grupo).
CREATE TABLE packing_checks (
  item_id    TEXT NOT NULL REFERENCES packing_items(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, user_id)
);
