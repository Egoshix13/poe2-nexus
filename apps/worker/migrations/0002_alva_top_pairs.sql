-- Add optional top_pairs_json column to alva_item_hourly for desktop Top Pairs parity
ALTER TABLE alva_item_hourly ADD COLUMN top_pairs_json TEXT;
