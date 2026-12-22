use crate::{alva, db};
use reqwest::{redirect::Policy, Client, Url};
use rusqlite::Connection;
use serde_json::Value;
use std::net::IpAddr;
use std::sync::Mutex;

const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const GITHUB_RELEASES_LATEST_URL: &str =
    "https://api.github.com/repos/Egoshix13/poe2-nexus/releases/latest";
const GITHUB_RELEASES_PREFIX: &str = "https://github.com/Egoshix13/poe2-nexus/releases/";
const USER_AGENT: &str = concat!(
    "poe2-nexus/",
    env!("CARGO_PKG_VERSION"),
    " (contact: egoshix30@gmail.com; https://github.com/Egoshix13/poe2-nexus)"
);
const CASTLES_BASE: &str = "https://web.poecdn.com/api/endgame-castles";
const ALVA_BASE: &str = "https://web.poecdn.com/api/currency-exchange/poe2";

const MAX_CASTLES_BYTES: usize = 2 * 1024 * 1024; // 2 MB
const MAX_ALVA_HOUR_BYTES: usize = 12 * 1024 * 1024; // 12 MB
const MAX_WORKER_JSON_BYTES: usize = 4 * 1024 * 1024; // 4 MB

pub const ALLOWED_COW_LEAGUES: &[&str] = &[
    "Conquerors of Wraeclast",
    "HC Conquerors of Wraeclast",
    "SSF Conquerors of Wraeclast",
    "HC SSF Conquerors of Wraeclast",
];

pub const ALLOWED_ALVA_LEAGUES: &[&str] = &[
    "Conquerors of Wraeclast",
    "HC Conquerors of Wraeclast",
    "Standard",
    "Hardcore",
];

/// Validates a Trade2 / OAuth Stash league name using strict URL-path-segment syntax checks
/// (max 64 chars, rejects traversal/URL injection/control characters) so seasonal, event, and
/// private PoE2 leagues work automatically on day 1 without requiring a binary update.
pub fn validate_trade2_league(league: &str) -> Result<String, String> {
    let trimmed = league.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("Invalid PoE2 league name length".to_string());
    }
    if trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('%')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err(format!("Unsafe characters in PoE2 league name: {trimmed}"));
    }
    if !trimmed.chars().all(|c| {
        c.is_alphanumeric() || matches!(c, ' ' | '-' | '\'' | '(' | ')' | ':' | '.')
    }) {
        return Err(format!("Unsupported characters in PoE2 league name: {trimmed}"));
    }
    Ok(trimmed.to_string())
}

pub fn build_http_client() -> Client {
    Client::builder()
        .user_agent(USER_AGENT)
        .redirect(Policy::none())
        .tcp_nodelay(true)
        .pool_idle_timeout(std::time::Duration::from_secs(60))
        .pool_max_idle_per_host(8)
        .http2_adaptive_window(true)
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(22))
        .build()
        .expect("Failed to initialize reqwest HTTP client")
}

pub fn validate_cow_league(league: &str) -> Result<&'static str, String> {
    ALLOWED_COW_LEAGUES
        .iter()
        .copied()
        .find(|&l| l == league)
        .ok_or_else(|| format!("Unsupported Conquerors league: {league}"))
}

pub fn validate_alva_league(league: &str) -> Result<&'static str, String> {
    ALLOWED_ALVA_LEAGUES
        .iter()
        .copied()
        .find(|&l| l == league)
        .ok_or_else(|| format!("Unsupported Alva league: {league}"))
}

pub fn validate_item_id(item_id: &str) -> Result<(), String> {
    if item_id.is_empty() || item_id.len() > 160 {
        return Err("Invalid itemId length".to_string());
    }
    if !item_id.starts_with("Metadata/Items/") || item_id.contains("..") {
        return Err("Invalid itemId prefix".to_string());
    }
    if !item_id
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '/' | '_' | '-'))
    {
        return Err("Invalid characters in itemId".to_string());
    }
    Ok(())
}

/// Validates user-configured Worker base URL to prevent SSRF against internal/metadata hosts.
/// Allows HTTPS on public hosts or HTTP strictly on localhost / 127.0.0.1 / [::1] for local Wrangler dev.
pub fn validate_worker_url(raw: &str) -> Result<Option<String>, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > 256 {
        return Err("Worker URL exceeds maximum length (256)".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid Worker URL syntax".to_string())?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Worker URL must not contain credentials".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Worker URL must be a base origin without query or fragment".to_string());
    }
    if parsed.path() != "" && parsed.path() != "/" {
        return Err("Worker URL must be a base origin without a path".to_string());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "Worker URL missing host".to_string())?;
    let host_lower = host.to_ascii_lowercase();
    let is_loopback =
        host_lower == "localhost" || host_lower == "127.0.0.1" || host_lower == "[::1]";

    match parsed.scheme() {
        "https" => {}
        "http" if is_loopback => {}
        _ => {
            return Err(
                "Worker URL must use https:// (or http://localhost / http://127.0.0.1 for local dev)"
                    .to_string(),
            );
        }
    }

    // Block cloud metadata, link-local, loopback spoofs, CGNAT, special-use, and private IP targets
    let bare_host = host_lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare_host.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => {
                let o = v4.octets();
                let is_cgnat = o[0] == 100 && (o[1] & 0xc0) == 64; // 100.64.0.0/10
                let is_bench = o[0] == 198 && (o[1] == 18 || o[1] == 19); // 198.18.0.0/15
                let is_testnet = (o[0] == 192 && o[1] == 0 && o[2] == 2)
                    || (o[0] == 198 && o[1] == 51 && o[2] == 100)
                    || (o[0] == 203 && o[1] == 0 && o[2] == 113);
                let is_reserved = o[0] >= 240;
                if v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_multicast()
                    || v4.is_broadcast()
                    || is_cgnat
                    || is_bench
                    || is_testnet
                    || is_reserved
                {
                    return Err("Worker URL target IP is not allowed".to_string());
                }
                if !is_loopback && (v4.is_private() || v4.is_loopback()) {
                    return Err("Private or loopback IPs are not allowed for Worker URL".to_string());
                }
            }
            IpAddr::V6(v6) => {
                if v6.is_unspecified() || v6.is_multicast() {
                    return Err("Worker URL target IPv6 is not allowed".to_string());
                }
                if !is_loopback && v6.is_loopback() {
                    return Err("Loopback IPv6 is not allowed for Worker URL".to_string());
                }
                let v4_opt = v6.to_ipv4_mapped().or_else(|| v6.to_ipv4());
                if let Some(v4) = v4_opt {
                    let o = v4.octets();
                    let is_cgnat = o[0] == 100 && (o[1] & 0xc0) == 64;
                    let is_bench = o[0] == 198 && (o[1] == 18 || o[1] == 19);
                    let is_testnet = (o[0] == 192 && o[1] == 0 && o[2] == 2)
                        || (o[0] == 198 && o[1] == 51 && o[2] == 100)
                        || (o[0] == 203 && o[1] == 0 && o[2] == 113);
                    let is_reserved = o[0] >= 240;
                    if v4.is_loopback()
                        || v4.is_private()
                        || v4.is_link_local()
                        || v4.is_unspecified()
                        || v4.is_multicast()
                        || v4.is_broadcast()
                        || is_cgnat
                        || is_bench
                        || is_testnet
                        || is_reserved
                    {
                        return Err(
                            "IPv4-mapped/compatible IPv6 private/loopback/metadata target is not allowed"
                                .to_string(),
                        );
                    }
                }
                let segs = v6.segments();
                let seg0 = segs[0];
                // Block fe80::/10, fec0::/10, fc00::/7, 64:ff9b::/96 & 64:ff9b:1::/48, 2002::/16, 2001:0::/32, 2001:db8::/32
                let is_nat64 = segs[0] == 0x0064 && segs[1] == 0xff9b;
                let is_6to4 = seg0 == 0x2002;
                let is_teredo = seg0 == 0x2001 && segs[1] == 0x0000;
                let is_doc = seg0 == 0x2001 && segs[1] == 0x0db8;
                if (seg0 & 0xffc0) == 0xfe80
                    || (seg0 & 0xffc0) == 0xfec0
                    || (seg0 & 0xfe00) == 0xfc00
                    || is_nat64
                    || is_6to4
                    || is_teredo
                    || is_doc
                {
                    return Err("Link-local, transition, or private IPv6 is not allowed for Worker URL".to_string());
                }
            }
        }
    }

    Ok(Some(parsed.as_str().trim_end_matches('/').to_string()))
}

pub(crate) async fn read_bounded_bytes(mut resp: reqwest::Response, max_bytes: usize) -> Result<Vec<u8>, String> {
    if let Some(len) = resp.content_length() {
        if len > max_bytes as u64 {
            return Err(format!("Response exceeds limit ({max_bytes} bytes)"));
        }
    }
    let mut buf = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Network stream read error: {e}"))?
    {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err(format!("Response body exceeded maximum allowed size ({max_bytes} bytes)"));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

async fn fetch_bounded_json(
    client: &Client,
    url: &str,
    max_bytes: usize,
) -> Result<Value, String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    let bytes = read_bounded_bytes(resp, max_bytes).await?;
    serde_json::from_slice::<Value>(&bytes).map_err(|e| format!("Invalid JSON: {e}"))
}

pub async fn fetch_castles_latest(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
    worker_url: &str,
) -> Result<(Value, Vec<db::LocalCastleEvent>), String> {
    let valid_league = validate_cow_league(league)?;

    // 1) Try Cloudflare Worker first if configured and valid
    if let Ok(Some(base)) = validate_worker_url(worker_url) {
        let url = format!(
            "{base}/api/castles/latest?league={}",
            urlencoding::encode(valid_league)
        );
        if let Ok(mut val) = fetch_bounded_json(client, &url, MAX_CASTLES_BYTES).await {
            let events = persist_local_castles(db_mutex, valid_league, &val);
            if let Some(obj) = val.as_object_mut() {
                obj.insert("source".to_string(), Value::String("worker".to_string()));
            }
            return Ok((val, events));
        }
    }

    // 2) Resilient fallback directly to GGG CDN
    let direct_url = format!("{CASTLES_BASE}/{}", urlencoding::encode(valid_league));
    let raw = fetch_bounded_json(client, &direct_url, MAX_CASTLES_BYTES)
        .await
        .map_err(|e| format!("GGG Castles API error for {valid_league}: {e}"))?;

    let now_iso = db::now_rfc3339_utc();
    let snapshot = serde_json::json!({
        "league": valid_league,
        "data": raw.get("data").cloned().unwrap_or(Value::Array(vec![])),
        "meta": raw.get("meta").cloned().unwrap_or(serde_json::json!({ "last_update": now_iso })),
        "fetchedAt": now_iso,
        "source": "direct"
    });

    let events = persist_local_castles(db_mutex, valid_league, &snapshot);
    Ok((snapshot, events))
}

fn persist_local_castles(
    db_mutex: &Mutex<Connection>,
    league: &str,
    snapshot: &Value,
) -> Vec<db::LocalCastleEvent> {
    let last_update = snapshot
        .get("meta")
        .and_then(|m| m.get("last_update"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let castles = snapshot
        .get("data")
        .and_then(|d| d.as_array())
        .cloned()
        .unwrap_or_default();

    if last_update.is_empty() || castles.is_empty() {
        return Vec::new();
    }

    if let Ok(conn) = db_mutex.lock() {
        db::save_castle_snapshot_and_diff(&conn, league, last_update, &castles).unwrap_or_default()
    } else {
        Vec::new()
    }
}

pub async fn fetch_castles_history(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
    hours: i64,
    worker_url: &str,
) -> Result<Value, String> {
    let valid_league = validate_cow_league(league)?;

    if let Ok(Some(base)) = validate_worker_url(worker_url) {
        let url = format!(
            "{base}/api/castles/history?league={}&hours={}",
            urlencoding::encode(valid_league),
            hours.clamp(1, 720)
        );
        if let Ok(val) = fetch_bounded_json(client, &url, MAX_WORKER_JSON_BYTES).await {
            let has_frames = val
                .get("frames")
                .and_then(|f| f.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if has_frames {
                return Ok(val);
            }
        }
    }

    let conn = db_mutex
        .lock()
        .map_err(|_| "DB lock poisoned".to_string())?;
    db::load_local_castle_history(&conn, valid_league, hours)
}

async fn fetch_missing_alva_hours_to_db(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    clamped_hours: i64,
) -> Result<Vec<i64>, String> {
    let now_sec = chrono::Utc::now().timestamp() - 3900;
    let latest_hour = now_sec - (now_sec % 3600);

    let mut target_hours: Vec<i64> = Vec::with_capacity(clamped_hours as usize);
    for offset in (0..clamped_hours).rev() {
        target_hours.push(latest_hour - offset * 3600);
    }

    // Index-only presence check avoids decompressing up to 72 multi-MB gzip blobs under the DB lock!
    let cached_hours = {
        let conn = db_mutex
            .lock()
            .map_err(|_| "DB lock poisoned".to_string())?;
        db::has_cached_alva_hours(&conn, &target_hours)?
    };
    let missing: Vec<i64> = target_hours
        .iter()
        .copied()
        .filter(|h| !cached_hours.contains(h))
        .collect();

    // Fetch missing hours concurrently in waves of 4, compress off-lock on blocking pool, and persist immediately
    // (avoids holding 72 multi-MB raw JSON strings in RAM or running gzip while holding SQLite lock!).
    for chunk in missing.chunks(4) {
        let mut join_set = tokio::task::JoinSet::new();
        for &hour_ts in chunk {
            let c = client.clone();
            join_set.spawn(async move {
                let url = format!("{ALVA_BASE}/{hour_ts}");
                let resp = c.get(&url).send().await.ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let bytes = read_bounded_bytes(resp, MAX_ALVA_HOUR_BYTES).await.ok()?;
                let text = String::from_utf8(bytes).ok()?;
                if text.is_empty() {
                    return None;
                }
                let stored = tokio::task::spawn_blocking(move || {
                    db::compress_alva_json(&text).unwrap_or(text)
                })
                .await
                .ok()?;
                Some((hour_ts, stored))
            });
        }

        while let Some(res) = join_set.join_next().await {
            if let Ok(Some((hour_ts, stored))) = res {
                if let Ok(conn) = db_mutex.lock() {
                    let _ = db::save_cached_alva_hour_compressed(&conn, hour_ts, &stored);
                }
            }
        }
    }

    Ok(target_hours)
}

pub async fn fetch_alva_data(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
    hours: i64,
    worker_url: &str,
) -> Result<Value, String> {
    let valid_league = validate_alva_league(league)?;
    let clamped_hours = hours.clamp(1, 72);

    if let Ok(Some(base)) = validate_worker_url(worker_url) {
        let url = format!(
            "{base}/api/alva/overview?league={}&hours={clamped_hours}",
            urlencoding::encode(valid_league)
        );
        if let Ok(val) = fetch_bounded_json(client, &url, MAX_WORKER_JSON_BYTES).await {
            let has_items = val
                .get("items")
                .and_then(|i| i.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if has_items {
                return Ok(serde_json::json!({
                    "mode": "worker_overview",
                    "overview": val
                }));
            }
        }
    }

    let target_hours = fetch_missing_alva_hours_to_db(client, db_mutex, clamped_hours).await?;
    // Decompress & parse one cached hour at a time OFF the DB lock, discarding each raw JSON immediately.
    let mut parsed_hours: Vec<(i64, Vec<alva::RawMarket>)> = Vec::with_capacity(target_hours.len());
    for hour_ts in target_hours {
        let stored_opt = {
            let conn = db_mutex
                .lock()
                .map_err(|_| "DB lock poisoned".to_string())?;
            db::get_cached_alva_hour_raw(&conn, hour_ts)?
        };
        if let Some(stored) = stored_opt {
            let league_owned = valid_league.to_string();
            let filtered = tokio::task::spawn_blocking(move || {
                let Ok(raw_json) = db::decompress_alva_json(stored) else {
                    return Vec::new();
                };
                alva::parse_hour_markets_for_league(&league_owned, &raw_json)
            })
            .await
            .map_err(|e| format!("Alva hour parse task error: {e}"))?;
            if !filtered.is_empty() {
                parsed_hours.push((hour_ts, filtered));
            }
        }
    }

    let league_owned = valid_league.to_string();
    let overview = tokio::task::spawn_blocking(move || {
        alva::aggregate_overview_from_parsed(&league_owned, parsed_hours)
    })
    .await
    .map_err(|e| format!("Alva aggregation task error: {e}"))?;

    Ok(serde_json::json!({
        "mode": "native_overview",
        "overview": overview
    }))
}

pub async fn fetch_alva_item_history(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
    item_id: &str,
    hours: i64,
    worker_url: &str,
) -> Result<Value, String> {
    let valid_league = validate_alva_league(league)?;
    validate_item_id(item_id)?;

    if let Ok(Some(base)) = validate_worker_url(worker_url) {
        let url = format!(
            "{base}/api/alva/history?league={}&itemId={}&hours={}",
            urlencoding::encode(valid_league),
            urlencoding::encode(item_id),
            hours.clamp(1, 720)
        );
        if let Ok(val) = fetch_bounded_json(client, &url, MAX_WORKER_JSON_BYTES).await {
            let has_points = val
                .get("points")
                .and_then(|p| p.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if has_points {
                return Ok(val);
            }
        }
    }

    let target_hours = fetch_missing_alva_hours_to_db(client, db_mutex, hours.clamp(1, 72)).await?;
    let mut points = Vec::new();
    for hour_ts in target_hours {
        let stored_opt = {
            let conn = db_mutex
                .lock()
                .map_err(|_| "DB lock poisoned".to_string())?;
            db::get_cached_alva_hour_raw(&conn, hour_ts)?
        };
        if let Some(stored) = stored_opt {
            let league_owned = valid_league.to_string();
            let item_owned = item_id.to_string();
            if let Some(pt) = tokio::task::spawn_blocking(move || {
                let raw_json = db::decompress_alva_json(stored).ok()?;
                alva::extract_item_history_point(&league_owned, &item_owned, hour_ts, &raw_json)
            })
            .await
            .map_err(|e| format!("Alva history task error: {e}"))?
            {
                points.push(pt);
            }
        }
    }

    Ok(serde_json::json!({
        "league": valid_league,
        "itemId": item_id,
        "points": points
    }))
}

pub async fn test_worker_health(client: &Client, worker_url: &str) -> Result<Value, String> {
    let Some(base) = validate_worker_url(worker_url)? else {
        return Err("Worker URL is empty".to_string());
    };
    let url = format!("{base}/api/health");
    fetch_bounded_json(client, &url, 64 * 1024).await
}

pub fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .split(['-', '+'])
        .next()?;
    let mut parts = clean.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

pub fn is_newer_semver(current: &str, candidate: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

fn validate_github_release_url(raw: &str) -> Option<String> {
    let parsed = Url::parse(raw.trim()).ok()?;
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let s = parsed.to_string();
    if s.starts_with(GITHUB_RELEASES_PREFIX) {
        Some(s)
    } else {
        None
    }
}

/// Checks GitHub Releases for a newer PoE2 Nexus version without auto-executing anything.
/// Strictly allowlists release & download URLs to `https://github.com/Egoshix13/poe2-nexus/releases/`.
pub async fn check_latest_release(client: &Client) -> Result<Value, String> {
    let res = client
        .get(GITHUB_RELEASES_LATEST_URL)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| format!("Release check network error: {e}"))?;

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(serde_json::json!({
            "currentVersion": CURRENT_VERSION,
            "latestVersion": CURRENT_VERSION,
            "updateAvailable": false,
            "releaseUrl": format!("{GITHUB_RELEASES_PREFIX}latest"),
            "downloadUrl": null,
            "releaseName": null,
            "publishedAt": null,
            "notes": null,
            "unpublished": true
        }));
    }

    if !res.status().is_success() {
        return Err(format!("GitHub API HTTP {}", res.status()));
    }

    let bytes = read_bounded_bytes(res, 256 * 1024).await?;
    let body: Value =
        serde_json::from_slice(&bytes).map_err(|e| format!("Invalid GitHub JSON: {e}"))?;

    let is_draft_or_pre = body.get("draft").and_then(|v| v.as_bool()).unwrap_or(false)
        || body.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false);
    let tag = body
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(CURRENT_VERSION);
    let latest_clean = tag.trim().trim_start_matches(['v', 'V']);
    let update_available = !is_draft_or_pre && is_newer_semver(CURRENT_VERSION, tag);

    let release_url = body
        .get("html_url")
        .and_then(|v| v.as_str())
        .and_then(validate_github_release_url)
        .unwrap_or_else(|| format!("{GITHUB_RELEASES_PREFIX}latest"));

    let mut selected_url: Option<String> = None;
    let mut selected_name: Option<String> = None;
    let mut selected_sha256: Option<String> = None;
    let mut selected_size: u64 = 0;
    let mut sums_url: Option<String> = None;

    if let Some(assets) = body.get("assets").and_then(|a| a.as_array()) {
        for asset in assets {
            let Some(name) = asset.get("name").and_then(|n| n.as_str()) else { continue };
            let low = name.to_ascii_lowercase();
            let valid_url = asset
                .get("browser_download_url")
                .and_then(|u| u.as_str())
                .and_then(validate_github_release_url);

            if low == "sha256sums.txt" {
                sums_url = valid_url;
                continue;
            }
            if low.ends_with("-setup.exe") && valid_url.is_some() {
                selected_url = valid_url;
                selected_name = Some(name.to_string());
                selected_sha256 = crate::updater::extract_asset_sha256(
                    asset.get("digest").and_then(|d| d.as_str()),
                );
                selected_size = asset.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
            } else if selected_url.is_none() && low.ends_with(".msi") && valid_url.is_some() {
                selected_url = valid_url;
                selected_name = Some(name.to_string());
                selected_sha256 = crate::updater::extract_asset_sha256(
                    asset.get("digest").and_then(|d| d.as_str()),
                );
                selected_size = asset.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
            }
        }
    }

    // Fallback: if GitHub asset.digest wasn't populated, fetch SHA256SUMS.txt from the exact same release
    if selected_sha256.is_none() {
        if let (Some(ref target_name), Some(ref sums_href)) = (&selected_name, &sums_url) {
            let dl_client = Client::builder()
                .user_agent(USER_AGENT)
                .redirect(Policy::custom(|attempt| {
                    let host = attempt.url().host_str().unwrap_or("").to_ascii_lowercase();
                    if attempt.previous().len() < 4
                        && attempt.url().scheme() == "https"
                        && (host == "github.com"
                            || host == "objects.githubusercontent.com"
                            || host == "release-assets.githubusercontent.com")
                    {
                        attempt.follow()
                    } else {
                        attempt.stop()
                    }
                }))
                .timeout(std::time::Duration::from_secs(6))
                .build();
            if let Ok(dc) = dl_client {
                if let Ok(r) = dc.get(sums_href).send().await {
                    if r.status().is_success() {
                        if let Ok(bytes) = read_bounded_bytes(r, 64 * 1024).await {
                            if let Ok(text) = String::from_utf8(bytes) {
                                selected_sha256 =
                                    crate::updater::parse_sha256sums_for_asset(&text, target_name);
                            }
                        }
                    }
                }
            }
        }
    }

    let release_name = body
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(120).collect::<String>());
    let published_at = body
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let notes = body
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(1200).collect::<String>());

    Ok(serde_json::json!({
        "currentVersion": CURRENT_VERSION,
        "latestVersion": latest_clean,
        "updateAvailable": update_available,
        "releaseUrl": release_url,
        "downloadUrl": selected_url,
        "installerName": selected_name,
        "expectedSha256": selected_sha256,
        "fileSizeBytes": selected_size,
        "releaseName": release_name,
        "publishedAt": published_at,
        "notes": notes,
        "unpublished": false
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_url_ssrf_guard() {
        assert_eq!(validate_worker_url("").unwrap(), None);
        assert_eq!(
            validate_worker_url("https://poe2-nexus-worker.voltautonome.workers.dev/").unwrap(),
            Some("https://poe2-nexus-worker.voltautonome.workers.dev".to_string())
        );
        assert_eq!(
            validate_worker_url("http://127.0.0.1:8787").unwrap(),
            Some("http://127.0.0.1:8787".to_string())
        );
        assert_eq!(
            validate_worker_url("http://localhost:8787/").unwrap(),
            Some("http://localhost:8787".to_string())
        );

        // Must reject insecure remote HTTP, credentials, metadata IPs, private LAN, query/fragment
        for bad in [
            "http://example.com",
            "https://user:pass@example.com",
            "https://169.254.169.254",
            "https://10.0.0.1",
            "https://192.168.1.50",
            "https://0.0.0.0",
            "https://[fe80::1]",
            "https://[::ffff:169.254.169.254]",
            "https://[::ffff:127.0.0.1]",
            "https://[::ffff:10.0.0.1]",
            "https://127.0.0.2",
            "https://100.64.0.1",
            "https://198.18.0.1",
            "https://[64:ff9b::169.254.169.254]",
            "https://example.com/subpath",
            "https://example.com?foo=bar",
            "https://example.com#frag",
            "file:///C:/Windows/System32",
            "javascript:alert(1)",
        ] {
            assert!(
                validate_worker_url(bad).is_err(),
                "Expected worker URL to be rejected: {bad}"
            );
        }
    }

    #[test]
    fn league_and_item_id_allowlists() {
        assert!(validate_cow_league("Conquerors of Wraeclast").is_ok());
        assert!(validate_cow_league("HC SSF Conquerors of Wraeclast").is_ok());
        assert!(validate_cow_league("../Standard").is_err());
        assert!(validate_cow_league("Standard").is_err());

        assert!(validate_alva_league("Standard").is_ok());
        assert!(validate_alva_league("Conquerors of Wraeclast").is_ok());
        assert!(validate_alva_league("Unknown").is_err());

        // Dynamic Trade2 league validator accepts future/event leagues while rejecting traversal/injection
        assert!(validate_trade2_league("Conquerors of Wraeclast").is_ok());
        assert!(validate_trade2_league("Dawn of the Hunt").is_ok());
        assert!(validate_trade2_league("HC SSF Fate of the Vaal").is_ok());
        assert!(validate_trade2_league("../Standard").is_err());
        assert!(validate_trade2_league("Standard?foo=1").is_err());
        assert!(validate_trade2_league("Standard#frag").is_err());
        assert!(validate_trade2_league("").is_err());

        assert!(validate_item_id("Metadata/Items/Currency/CurrencyModValues").is_ok());
        assert!(validate_item_id("Metadata/Items/Currency/RuneOlrothsLegacyMjölner").is_ok());
        assert!(validate_item_id("Metadata/Items/../etc/passwd").is_err());
        assert!(validate_item_id("CurrencyModValues").is_err());
        assert!(validate_item_id("Metadata/Items/Bad Space").is_err());
    }

    #[test]
    fn semver_comparison_and_release_url_guard() {
        assert!(is_newer_semver("1.1.0", "v1.1.1"));
        assert!(is_newer_semver("1.1.0", "1.2.0"));
        assert!(is_newer_semver("1.1.0", "2.0.0"));
        assert!(!is_newer_semver("1.1.0", "v1.1.0"));
        assert!(!is_newer_semver("1.1.0", "1.0.9"));
        assert!(!is_newer_semver("1.1.0", "not-a-version"));

        assert!(validate_github_release_url(
            "https://github.com/Egoshix13/poe2-nexus/releases/tag/v1.2.0"
        )
        .is_some());
        assert!(validate_github_release_url(
            "https://github.com/attacker/poe2-nexus/releases/tag/v9.9.9"
        )
        .is_none());
        assert!(validate_github_release_url(
            "http://github.com/Egoshix13/poe2-nexus/releases/latest"
        )
        .is_none());
    }
}
