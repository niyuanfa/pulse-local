CREATE TABLE IF NOT EXISTS radar_state(id INTEGER PRIMARY KEY,slot INTEGER NOT NULL,snapshot TEXT,prices TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS radar_alerts(id INTEGER PRIMARY KEY, symbol TEXT, at INTEGER, item TEXT, outcome TEXT);
CREATE INDEX IF NOT EXISTS radar_recent ON radar_alerts(symbol,at);
