DROP INDEX IF EXISTS event_single_open;
CREATE UNIQUE INDEX IF NOT EXISTS event_pair_open ON event_trials(pair) WHERE result IS NULL;
CREATE TABLE IF NOT EXISTS event_journal(id INTEGER PRIMARY KEY, pair TEXT, at INTEGER, kind TEXT, text TEXT NOT NULL, record TEXT NOT NULL);
