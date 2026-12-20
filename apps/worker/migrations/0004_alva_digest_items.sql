-- Migration 0004: Store compact hourly item snapshots and top pairs directly in alva_hourly_digests.
-- Cuts D1 daily rowsWritten by ~97% (~95k -> ~3k/day) and rowsRead by ~99.7% (24-25 digest rows vs 133k+ item rows).
-- Keeps alva_item_hourly intact as a read-only fallback for unmigrated databases.

ALTER TABLE alva_hourly_digests ADD COLUMN items_json TEXT;
ALTER TABLE alva_hourly_digests ADD COLUMN top_pairs_json TEXT;
