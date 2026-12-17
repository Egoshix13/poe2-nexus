-- Initial D1 schema for poe2-nexus 24/7 collector
-- Stores Conquerors of Wraeclast castle snapshots, war events, and hourly Alva digests.

CREATE TABLE IF NOT EXISTS castle_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  league TEXT NOT NULL,
  last_update TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  ezomyte_count INTEGER NOT NULL,
  maraketh_count INTEGER NOT NULL,
  karui_count INTEGER NOT NULL,
  total_commanders INTEGER NOT NULL,
  castles_json TEXT NOT NULL,
  UNIQUE(league, last_update)
);

CREATE INDEX IF NOT EXISTS idx_castle_snapshots_league_time
  ON castle_snapshots(league, captured_at DESC);

CREATE TABLE IF NOT EXISTS castle_events (
  id TEXT PRIMARY KEY,
  league TEXT NOT NULL,
  castle_index INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  old_faction TEXT,
  new_faction TEXT,
  old_account TEXT,
  new_account TEXT,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_castle_events_league_time
  ON castle_events(league, timestamp DESC);

CREATE TABLE IF NOT EXISTS alva_hourly_digests (
  hour_ts INTEGER NOT NULL,
  league TEXT NOT NULL,
  exalted_per_divine REAL NOT NULL,
  chaos_per_divine REAL NOT NULL,
  exalted_per_chaos REAL NOT NULL,
  market_count INTEGER NOT NULL,
  spreads_json TEXT NOT NULL,
  triangular_json TEXT NOT NULL,
  ingested_at TEXT NOT NULL,
  PRIMARY KEY (hour_ts, league)
);

CREATE INDEX IF NOT EXISTS idx_alva_digests_league_hour
  ON alva_hourly_digests(league, hour_ts DESC);

CREATE TABLE IF NOT EXISTS alva_item_hourly (
  hour_ts INTEGER NOT NULL,
  league TEXT NOT NULL,
  item_id TEXT NOT NULL,
  price_divine REAL NOT NULL,
  price_exalted REAL NOT NULL,
  price_chaos REAL NOT NULL,
  volume_divine REAL NOT NULL,
  volume_units REAL NOT NULL,
  stock_high INTEGER NOT NULL,
  stock_low INTEGER NOT NULL,
  pair_count INTEGER NOT NULL,
  PRIMARY KEY (hour_ts, league, item_id)
);

CREATE INDEX IF NOT EXISTS idx_alva_item_league_item_hour
  ON alva_item_hourly(league, item_id, hour_ts DESC);

CREATE INDEX IF NOT EXISTS idx_alva_item_league_hour
  ON alva_item_hourly(league, hour_ts DESC);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
