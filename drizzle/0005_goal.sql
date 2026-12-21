CREATE TABLE IF NOT EXISTS event_goal (id INTEGER PRIMARY KEY, pair TEXT NOT NULL, term INTEGER NOT NULL, start INTEGER NOT NULL, expiry INTEGER NOT NULL, recorded INTEGER NOT NULL CHECK(recorded<start), stake INTEGER NOT NULL CHECK(stake>=0), decision TEXT NOT NULL, entry REAL, closing REAL, settled INTEGER, pnl INTEGER, UNIQUE(pair,start));
CREATE UNIQUE INDEX IF NOT EXISTS goal_one_open ON event_goal((1)) WHERE settled IS NULL AND stake>0;
CREATE INDEX IF NOT EXISTS goal_sample ON event_goal(pair,term,start);
CREATE INDEX IF NOT EXISTS goal_pending ON event_goal(expiry) WHERE settled IS NULL;
