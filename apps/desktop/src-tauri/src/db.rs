use base64::{engine::general_purpose::STANDARD, Engine as _};
use chrono::SecondsFormat;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;

const GZIP_KV_PREFIX: &str = "gz:";
const MAX_ALVA_DECOMPRESSED_BYTES: u64 = 16 * 1024 * 1024; // 16 MB safety cap

/// Canonical UTC RFC3339 timestamp with `Z` suffix (`YYYY-MM-DDTHH:MM:SSZ`) so SQLite TEXT
/// range comparisons (`>=`) and `ORDER BY` sort consistently alongside GGG's `Z` timestamps.
pub fn now_rfc3339_utc() -> String {
    chrono::Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn format_utc_z(dt: chrono::DateTime<chrono::Utc>) -> String {
    dt.to_rfc3339_opts(SecondsFormat::Secs, true)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalCastleFrame {
    #[serde(rename = "capturedAt")]
    pub captured_at: String,
    pub data: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalCastleEvent {
    pub id: String,
    pub league: String,
    #[serde(rename = "castleIndex")]
    pub castle_index: i64,
    #[serde(rename = "eventType")]
    pub event_type: String,
    #[serde(rename = "oldFaction")]
    pub old_faction: Option<String>,
    #[serde(rename = "newFaction")]
    pub new_faction: Option<String>,
    #[serde(rename = "oldAccount")]
    pub old_account: Option<String>,
    #[serde(rename = "newAccount")]
    pub new_account: Option<String>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalFactionPoint {
    pub timestamp: String,
    #[serde(rename = "Ezomyte")]
    pub ezomyte: i64,
    #[serde(rename = "Maraketh")]
    pub maraketh: i64,
    #[serde(rename = "Karui")]
    pub karui: i64,
    #[serde(rename = "totalCommanders")]
    pub total_commanders: i64,
}

const SCHEMA_DDL: &str = r#"
        CREATE TABLE IF NOT EXISTS kv_store (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS watched_castles (
            id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS price_alerts (
            id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alert_feed (
            id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_alert_feed_time
            ON alert_feed(timestamp DESC);

        CREATE TABLE IF NOT EXISTS local_castle_snapshots (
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
        CREATE INDEX IF NOT EXISTS idx_local_castles_league_time
            ON local_castle_snapshots(league, captured_at DESC);

        CREATE TABLE IF NOT EXISTS local_castle_events (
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
        CREATE INDEX IF NOT EXISTS idx_local_events_league_time
            ON local_castle_events(league, timestamp DESC);

        CREATE TABLE IF NOT EXISTS local_alva_hours (
            hour_ts INTEGER PRIMARY KEY,
            raw_json TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        );
"#;

pub fn init_db(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating db dir: {e}"))?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("Failed opening sqlite: {e}"))?;
    conn.execute_batch(
        r#"
        PRAGMA auto_vacuum = INCREMENTAL;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
        PRAGMA temp_store = MEMORY;
        "#,
    )
    .map_err(|e| format!("Failed configuring sqlite pragmas: {e}"))?;
    conn.execute_batch(SCHEMA_DDL)
        .map_err(|e| format!("Failed initializing schema: {e}"))?;
    Ok(conn)
}

/// Opens a last-resort in-memory SQLite database initialized with the exact same tables and
/// indexes as `init_db` so the app remains fully functional even if disk storage is unavailable.
pub fn init_in_memory_db() -> Result<Connection, String> {
    let conn =
        Connection::open_in_memory().map_err(|e| format!("Failed opening in-memory sqlite: {e}"))?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(|e| format!("Failed configuring in-memory sqlite: {e}"))?;
    conn.execute_batch(SCHEMA_DDL)
        .map_err(|e| format!("Failed initializing in-memory schema: {e}"))?;
    Ok(conn)
}

fn verify_db_integrity(conn: &Connection) -> bool {
    conn.query_row("PRAGMA quick_check(1)", [], |row| row.get::<_, String>(0))
        .map(|res| res.eq_ignore_ascii_case("ok"))
        .unwrap_or(false)
}

fn backup_corrupt_db_files(db_path: &Path) {
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
    let base_name = db_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "poe2-nexus.sqlite".to_string());
    if let Some(parent) = db_path.parent() {
        for suffix in ["", "-wal", "-shm"] {
            let src = if suffix.is_empty() {
                db_path.to_path_buf()
            } else {
                parent.join(format!("{base_name}{suffix}"))
            };
            if src.exists() {
                let dst = parent.join(format!("{base_name}.corrupt.{stamp}.bak{suffix}"));
                let _ = std::fs::rename(&src, &dst);
            }
        }
    }
}

/// Initializes SQLite and automatically recovers from on-disk corruption by backing up the
/// corrupt database file and creating a clean database instead of panicking on startup.
pub fn init_db_with_recovery(db_path: &Path) -> Result<Connection, String> {
    match init_db(db_path) {
        Ok(conn) if verify_db_integrity(&conn) => Ok(conn),
        Ok(conn) => {
            drop(conn);
            backup_corrupt_db_files(db_path);
            init_db(db_path)
        }
        Err(_first_err) => {
            if db_path.exists() {
                backup_corrupt_db_files(db_path);
                init_db(db_path)
            } else {
                Err(_first_err)
            }
        }
    }
}

pub fn get_kv(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM kv_store WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn set_kv(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    let now = now_rfc3339_utc();
    conn.execute(
        "INSERT OR REPLACE INTO kv_store (key, value, updated_at) VALUES (?1, ?2, ?3)",
        params![key, value, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_json_table(conn: &Connection, table: &str) -> Result<Vec<serde_json::Value>, String> {
    let sql = match table {
        "watched_castles" => "SELECT payload_json FROM watched_castles ORDER BY created_at DESC",
        "price_alerts" => "SELECT payload_json FROM price_alerts ORDER BY created_at DESC",
        "alert_feed" => "SELECT payload_json FROM alert_feed ORDER BY timestamp DESC LIMIT 120",
        _ => return Err(format!("Unknown table: {table}")),
    };
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        let s = r.map_err(|e| e.to_string())?;
        if let Ok(v) = serde_json::from_str(&s) {
            out.push(v);
        }
    }
    Ok(out)
}

pub fn upsert_watched_castle(
    conn: &Connection,
    id: &str,
    payload_json: &str,
    created_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO watched_castles (id, payload_json, created_at) VALUES (?1, ?2, ?3)",
        params![id, payload_json, created_at],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_watched_castle(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM watched_castles WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn upsert_price_alert(
    conn: &Connection,
    id: &str,
    payload_json: &str,
    created_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO price_alerts (id, payload_json, created_at) VALUES (?1, ?2, ?3)",
        params![id, payload_json, created_at],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_price_alert(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM price_alerts WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn push_alert_feed(
    conn: &Connection,
    id: &str,
    payload_json: &str,
    timestamp: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO alert_feed (id, payload_json, timestamp) VALUES (?1, ?2, ?3)",
        params![id, payload_json, timestamp],
    )
    .map_err(|e| e.to_string())?;
    // Keep alert feed bounded to 300 most recent entries
    let _ = conn.execute(
        "DELETE FROM alert_feed WHERE id NOT IN (SELECT id FROM alert_feed ORDER BY timestamp DESC LIMIT 300)",
        [],
    );
    Ok(())
}

pub fn clear_alert_feed(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM alert_feed", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn save_castle_snapshot_and_diff(
    conn: &Connection,
    league: &str,
    last_update: &str,
    castles: &[serde_json::Value],
) -> Result<Vec<LocalCastleEvent>, String> {
    let prev_json: Option<(String, String)> = conn
        .query_row(
            "SELECT last_update, castles_json FROM local_castle_snapshots WHERE league = ?1 ORDER BY captured_at DESC LIMIT 1",
            params![league],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some((prev_lu, _)) = &prev_json {
        if prev_lu == last_update {
            return Ok(Vec::new());
        }
        // Monotonic guard: ignore stale/out-of-order CDN edge snapshots so we never generate reversed capture events
        if let (Ok(prev_dt), Ok(next_dt)) = (
            chrono::DateTime::parse_from_rfc3339(prev_lu),
            chrono::DateTime::parse_from_rfc3339(last_update),
        ) {
            if next_dt <= prev_dt {
                return Ok(Vec::new());
            }
        }
    }

    let mut ezomyte = 0i64;
    let mut maraketh = 0i64;
    let mut karui = 0i64;
    let mut total_commanders = 0i64;

    for c in castles {
        match c.get("faction").and_then(|v| v.as_str()) {
            Some("Ezomyte") => ezomyte += 1,
            Some("Maraketh") => maraketh += 1,
            Some("Karui") => karui += 1,
            _ => {}
        }
        total_commanders += c.get("commanders").and_then(|v| v.as_i64()).unwrap_or(0);
    }

    let now_iso = now_rfc3339_utc();
    let serialized = serde_json::to_string(castles).map_err(|e| e.to_string())?;

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;

    let inserted = tx
        .execute(
            "INSERT OR IGNORE INTO local_castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                league,
                last_update,
                now_iso,
                ezomyte,
                maraketh,
                karui,
                total_commanders,
                serialized
            ],
        )
        .map_err(|e| e.to_string())?;

    if inserted == 0 {
        return Ok(Vec::new());
    }

    let mut new_events = Vec::new();
    if let Some((_, prev_str)) = prev_json {
        if let Ok(prev_list) = serde_json::from_str::<Vec<serde_json::Value>>(&prev_str) {
            let mut prev_map = std::collections::HashMap::new();
            for p in prev_list {
                if let Some(idx) = p.get("index").and_then(|v| v.as_i64()) {
                    prev_map.insert(idx, p);
                }
            }
            for next in castles {
                let Some(idx) = next.get("index").and_then(|v| v.as_i64()) else {
                    continue;
                };
                let Some(prev) = prev_map.get(&idx) else {
                    continue;
                };
                let old_faction = prev.get("faction").and_then(|v| v.as_str()).map(String::from);
                let new_faction = next.get("faction").and_then(|v| v.as_str()).map(String::from);
                let old_account = prev.get("account").and_then(|v| v.as_str()).map(String::from);
                let new_account = next.get("account").and_then(|v| v.as_str()).map(String::from);
                let old_cap = prev.get("captured").and_then(|v| v.as_str()).unwrap_or("");
                let new_cap = next.get("captured").and_then(|v| v.as_str()).unwrap_or("");

                if old_faction != new_faction || old_account != new_account || old_cap != new_cap {
                    let ts = if !new_cap.is_empty() {
                        new_cap.to_string()
                    } else {
                        now_iso.clone()
                    };
                    new_events.push(LocalCastleEvent {
                        id: format!("{league}:{idx}:captured:{ts}"),
                        league: league.to_string(),
                        castle_index: idx,
                        event_type: "captured".to_string(),
                        old_faction: old_faction.clone(),
                        new_faction: new_faction.clone(),
                        old_account: old_account.clone(),
                        new_account: new_account.clone(),
                        timestamp: ts,
                    });
                }

                let prev_bm = has_flag(prev, &["blood_moon", "bloodMoon", "BloodMoon"]);
                let next_bm = has_flag(next, &["blood_moon", "bloodMoon", "BloodMoon"]);
                if !prev_bm && next_bm {
                    new_events.push(LocalCastleEvent {
                        id: format!("{league}:{idx}:blood_moon_started:{now_iso}"),
                        league: league.to_string(),
                        castle_index: idx,
                        event_type: "blood_moon_started".to_string(),
                        old_faction: None,
                        new_faction: new_faction.clone(),
                        old_account: None,
                        new_account: new_account.clone(),
                        timestamp: now_iso.clone(),
                    });
                }

                let prev_atk = has_flag(prev, &["under_attack", "underAttack", "UnderAttack"]);
                let next_atk = has_flag(next, &["under_attack", "underAttack", "UnderAttack"]);
                if !prev_atk && next_atk {
                    new_events.push(LocalCastleEvent {
                        id: format!("{league}:{idx}:under_attack_started:{now_iso}"),
                        league: league.to_string(),
                        castle_index: idx,
                        event_type: "under_attack_started".to_string(),
                        old_faction: None,
                        new_faction: new_faction.clone(),
                        old_account: None,
                        new_account: new_account.clone(),
                        timestamp: now_iso.clone(),
                    });
                }
            }
        }
    }

    for ev in &new_events {
        let _ = tx.execute(
            "INSERT OR IGNORE INTO local_castle_events (id, league, castle_index, event_type, old_faction, new_faction, old_account, new_account, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                ev.id,
                ev.league,
                ev.castle_index,
                ev.event_type,
                ev.old_faction,
                ev.new_faction,
                ev.old_account,
                ev.new_account,
                ev.timestamp
            ],
        );
    }

    // Enforce bounded storage retention per league (~7 days of 5m snapshots + 2000 war events)
    let _ = tx.execute(
        "DELETE FROM local_castle_snapshots WHERE league = ?1 AND id NOT IN (SELECT id FROM local_castle_snapshots WHERE league = ?1 ORDER BY captured_at DESC LIMIT 2000)",
        params![league],
    );
    let _ = tx.execute(
        "DELETE FROM local_castle_events WHERE id NOT IN (SELECT id FROM local_castle_events ORDER BY timestamp DESC LIMIT 2000)",
        [],
    );

    tx.commit().map_err(|e| e.to_string())?;
    Ok(new_events)
}

fn has_flag(castle: &serde_json::Value, keys: &[&str]) -> bool {
    let Some(flags) = castle.get("flags").and_then(|v| v.as_object()) else {
        return false;
    };
    for k in keys {
        if flags.get(*k).and_then(|v| v.as_bool()).unwrap_or(false) {
            return true;
        }
    }
    false
}

pub fn load_local_castle_history(
    conn: &Connection,
    league: &str,
    hours: i64,
) -> Result<serde_json::Value, String> {
    let since = format_utc_z(chrono::Utc::now() - chrono::Duration::hours(hours.clamp(1, 720)));
    // Query newest 120 snapshots DESC then reverse so timelapse always shows the most recent frames chronologically
    let mut stmt = conn
        .prepare(
            "SELECT captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json
             FROM local_castle_snapshots
             WHERE league = ?1 AND captured_at >= ?2
             ORDER BY captured_at DESC
             LIMIT 120",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![league, since], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, String>(5)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut frames = Vec::new();
    let mut timeline = Vec::new();
    for r in rows {
        let (cap, ez, mk, kr, cmd, json_str) = r.map_err(|e| e.to_string())?;
        timeline.push(LocalFactionPoint {
            timestamp: cap.clone(),
            ezomyte: ez,
            maraketh: mk,
            karui: kr,
            total_commanders: cmd,
        });
        if let Ok(data) = serde_json::from_str::<serde_json::Value>(&json_str) {
            frames.push(LocalCastleFrame {
                captured_at: cap,
                data,
            });
        }
    }
    frames.reverse();
    timeline.reverse();

    let mut ev_stmt = conn
        .prepare(
            "SELECT id, league, castle_index, event_type, old_faction, new_faction, old_account, new_account, timestamp
             FROM local_castle_events
             WHERE league = ?1 AND timestamp >= ?2
             ORDER BY timestamp DESC
             LIMIT 200",
        )
        .map_err(|e| e.to_string())?;
    let ev_rows = ev_stmt
        .query_map(params![league, since], |row| {
            Ok(LocalCastleEvent {
                id: row.get(0)?,
                league: row.get(1)?,
                castle_index: row.get(2)?,
                event_type: row.get(3)?,
                old_faction: row.get(4)?,
                new_faction: row.get(5)?,
                old_account: row.get(6)?,
                new_account: row.get(7)?,
                timestamp: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut events = Vec::new();
    for er in ev_rows {
        events.push(er.map_err(|e| e.to_string())?);
    }

    Ok(serde_json::json!({
        "league": league,
        "frames": frames,
        "events": events,
        "factionTimeline": timeline
    }))
}

pub fn compress_alva_json(raw_json: &str) -> Result<String, String> {
    let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
    enc.write_all(raw_json.as_bytes())
        .map_err(|e| format!("Alva gzip write error: {e}"))?;
    let gz = enc
        .finish()
        .map_err(|e| format!("Alva gzip finish error: {e}"))?;
    Ok(format!("{GZIP_KV_PREFIX}{}", STANDARD.encode(gz)))
}

pub fn decompress_alva_json(stored: String) -> Result<String, String> {
    let Some(b64) = stored.strip_prefix(GZIP_KV_PREFIX) else {
        // Backwards-compatible read of legacy uncompressed JSON rows
        return Ok(stored);
    };
    let gz_bytes = STANDARD
        .decode(b64.as_bytes())
        .map_err(|e| format!("Corrupt cached Alva base64: {e}"))?;
    let mut dec = GzDecoder::new(gz_bytes.as_slice()).take(MAX_ALVA_DECOMPRESSED_BYTES + 1);
    let mut out = Vec::new();
    dec.read_to_end(&mut out)
        .map_err(|e| format!("Corrupt cached Alva gzip: {e}"))?;
    if (out.len() as u64) > MAX_ALVA_DECOMPRESSED_BYTES {
        return Err("Decompressed Alva hour exceeded 16 MB safety cap".to_string());
    }
    String::from_utf8(out).map_err(|_| "Decompressed Alva hour is invalid UTF-8".to_string())
}

/// Fast index-only lookup of which requested Alva hour timestamps are already present in SQLite,
/// avoiding reading or decompressing multi-MB blobs just to check cache presence.
pub fn has_cached_alva_hours(
    conn: &Connection,
    hours: &[i64],
) -> Result<std::collections::HashSet<i64>, String> {
    let mut out = std::collections::HashSet::new();
    let (Some(&min_ts), Some(&max_ts)) = (hours.iter().min(), hours.iter().max()) else {
        return Ok(out);
    };
    let mut stmt = conn
        .prepare("SELECT hour_ts FROM local_alva_hours WHERE hour_ts >= ?1 AND hour_ts <= ?2")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![min_ts, max_ts], |row| row.get::<_, i64>(0))
        .map_err(|e| e.to_string())?;
    for r in rows {
        out.insert(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

/// Reads the raw stored (usually `gz:` compressed) Alva blob without decompressing under the DB lock.
pub fn get_cached_alva_hour_raw(conn: &Connection, hour_ts: i64) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT raw_json FROM local_alva_hours WHERE hour_ts = ?1",
        params![hour_ts],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

#[cfg(test)]
pub fn get_cached_alva_hour(conn: &Connection, hour_ts: i64) -> Result<Option<String>, String> {
    match get_cached_alva_hour_raw(conn, hour_ts)? {
        Some(stored) => match decompress_alva_json(stored) {
            Ok(json) => Ok(Some(json)),
            Err(_) => Ok(None),
        },
        None => Ok(None),
    }
}

/// Persists an already-compressed (or plain fallback) Alva hour payload and prunes beyond 240 hours.
pub fn save_cached_alva_hour_compressed(
    conn: &Connection,
    hour_ts: i64,
    stored: &str,
) -> Result<(), String> {
    let now = now_rfc3339_utc();
    conn.execute(
        "INSERT OR REPLACE INTO local_alva_hours (hour_ts, raw_json, fetched_at) VALUES (?1, ?2, ?3)",
        params![hour_ts, stored, now],
    )
    .map_err(|e| e.to_string())?;

    // Retain up to 240 cached hourly digests (~10 days) locally and incrementally reclaim freed pages
    let deleted = conn
        .execute(
            "DELETE FROM local_alva_hours WHERE hour_ts NOT IN (SELECT hour_ts FROM local_alva_hours ORDER BY hour_ts DESC LIMIT 240)",
            [],
        )
        .unwrap_or(0);
    if deleted > 0 {
        let _ = conn.execute_batch("PRAGMA incremental_vacuum(32);");
    }
    Ok(())
}

#[cfg(test)]
pub fn save_cached_alva_hour(conn: &Connection, hour_ts: i64, raw_json: &str) -> Result<(), String> {
    let stored = compress_alva_json(raw_json).unwrap_or_else(|_| raw_json.to_string());
    save_cached_alva_hour_compressed(conn, hour_ts, &stored)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_crud_and_castle_diff_events() {
        let tmp = std::env::temp_dir().join(format!(
            "poe2_nexus_test_{}.sqlite",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let conn = init_db(&tmp).expect("init_db");

        set_kv(&conn, "test_key", "test_val").unwrap();
        assert_eq!(get_kv(&conn, "test_key").unwrap().as_deref(), Some("test_val"));

        let t0 = (chrono::Utc::now() - chrono::Duration::hours(3)).to_rfc3339();
        let t1 = (chrono::Utc::now() - chrono::Duration::hours(2)).to_rfc3339();
        let t2 = (chrono::Utc::now() - chrono::Duration::hours(1)).to_rfc3339();

        let snap1 = vec![serde_json::json!({
            "index": 1,
            "block_x": 0,
            "block_y": 1,
            "captured": t1,
            "faction": "Ezomyte",
            "account": "Alpha#1",
            "relative_strength": 0.9,
            "commanders": 10,
            "adjacent_castle_indices": [],
            "flags": {}
        })];
        let ev1 = save_castle_snapshot_and_diff(&conn, "Conquerors of Wraeclast", &t1, &snap1).unwrap();
        assert!(ev1.is_empty());

        let snap2 = vec![serde_json::json!({
            "index": 1,
            "block_x": 0,
            "block_y": 1,
            "captured": t2,
            "faction": "Karui",
            "account": "Beta#2",
            "relative_strength": 0.5,
            "commanders": 25,
            "adjacent_castle_indices": [],
            "flags": { "blood_moon": true, "under_attack": true }
        })];
        let ev2 = save_castle_snapshot_and_diff(&conn, "Conquerors of Wraeclast", &t2, &snap2).unwrap();
        let types: Vec<&str> = ev2.iter().map(|e| e.event_type.as_str()).collect();
        assert!(types.contains(&"captured"));
        assert!(types.contains(&"blood_moon_started"));
        assert!(types.contains(&"under_attack_started"));

        // Stale out-of-order CDN snapshot (older last_update) MUST be ignored without generating reversed events
        let stale_ev = save_castle_snapshot_and_diff(&conn, "Conquerors of Wraeclast", &t0, &snap1).unwrap();
        assert!(stale_ev.is_empty());

        let hist = load_local_castle_history(&conn, "Conquerors of Wraeclast", 24).unwrap();
        assert_eq!(hist["frames"].as_array().unwrap().len(), 2);
        assert_eq!(hist["events"].as_array().unwrap().len(), 3);

        drop(conn);
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn alva_hour_gzip_roundtrip_legacy_compat_and_corrupt_db_recovery() {
        let dir = std::env::temp_dir().join(format!(
            "poe2_nexus_db_v2_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("test.sqlite");

        // 1. Write garbage bytes to simulate BSOD-corrupted SQLite file -> auto-recovers cleanly
        std::fs::write(&db_path, b"NOT A VALID SQLITE DATABASE HEADER CORRUPTED!").unwrap();
        let conn = init_db_with_recovery(&db_path).expect("should recover corrupt sqlite db");

        // Verify corrupt backup was created
        let has_backup = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().contains(".corrupt."));
        assert!(has_backup, "expected corrupt db backup file");

        // 2. Gzip round-trip compression (stored with gz: prefix and much smaller than raw JSON)
        let big_json = format!(r#"{{"markets":[{}]}}"#, r#"{"league":"Standard","x":1},"#.repeat(200).trim_end_matches(','));
        save_cached_alva_hour(&conn, 1_797_501_600, &big_json).unwrap();
        let raw_stored: String = conn
            .query_row(
                "SELECT raw_json FROM local_alva_hours WHERE hour_ts = 1797501600",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(raw_stored.starts_with(GZIP_KV_PREFIX));
        assert!(raw_stored.len() < big_json.len() / 4);
        assert_eq!(
            get_cached_alva_hour(&conn, 1_797_501_600).unwrap().as_deref(),
            Some(big_json.as_str())
        );

        // 3. Backwards compatibility with legacy uncompressed plain JSON rows
        conn.execute(
            "INSERT INTO local_alva_hours (hour_ts, raw_json, fetched_at) VALUES (1797498000, '{\"markets\":[]}', '2026-12-20T00:00:00Z')",
            [],
        )
        .unwrap();
        assert_eq!(
            get_cached_alva_hour(&conn, 1_797_498_000).unwrap().as_deref(),
            Some("{\"markets\":[]}")
        );

        // 4. Uniform Z timestamp formatting
        let ts = now_rfc3339_utc();
        assert!(ts.ends_with('Z'));
        assert!(!ts.contains('+'));

        // 5. In-memory fallback DB includes the exact same indexes as on-disk DB
        let mem = init_in_memory_db().expect("in-memory db init failed");
        let mut stmt = mem
            .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
            .unwrap();
        let mut idx_names: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .unwrap()
            .filter_map(|r| r.ok())
            .collect();
        idx_names.sort();
        assert_eq!(
            idx_names,
            vec![
                "idx_alert_feed_time",
                "idx_local_castles_league_time",
                "idx_local_events_league_time",
            ]
        );

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn has_cached_alva_hours_checks_presence_without_blob_decompression() {
        let conn = init_in_memory_db().expect("in-memory db");
        assert!(has_cached_alva_hours(&conn, &[]).unwrap().is_empty());

        let h1 = 1_797_494_400;
        let h2 = 1_797_498_000;
        let h3 = 1_797_501_600;
        let c1 = compress_alva_json(r#"{"markets":[]}"#).unwrap();
        save_cached_alva_hour_compressed(&conn, h1, &c1).unwrap();
        save_cached_alva_hour_compressed(&conn, h3, &c1).unwrap();

        let present = has_cached_alva_hours(&conn, &[h1, h2, h3]).unwrap();
        assert!(present.contains(&h1));
        assert!(!present.contains(&h2));
        assert!(present.contains(&h3));

        let raw = get_cached_alva_hour_raw(&conn, h1).unwrap().unwrap();
        assert!(raw.starts_with(GZIP_KV_PREFIX));
        assert_eq!(decompress_alva_json(raw).unwrap(), r#"{"markets":[]}"#);
    }
}
