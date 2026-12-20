-- Leading timestamp indexes so hourly pruneOldRecords() avoids full table scans
CREATE INDEX IF NOT EXISTS idx_castle_snapshots_captured_at ON castle_snapshots(captured_at);
CREATE INDEX IF NOT EXISTS idx_castle_events_timestamp ON castle_events(timestamp);
