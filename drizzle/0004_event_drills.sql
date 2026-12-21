CREATE TABLE IF NOT EXISTS event_drills(id INTEGER PRIMARY KEY, pair TEXT, term INTEGER, result TEXT, record TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS event_drill_recent ON event_drills(pair,term,id);
CREATE UNIQUE INDEX IF NOT EXISTS event_pair_drill ON event_drills(pair) WHERE result IS NULL;
