use crate::{db, ggg};
use chrono::Utc;
use reqwest::{header::HeaderMap, Client, Url};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

static CAPTURE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

const TRADE2_LEAGUES_URL: &str = "https://www.pathofexile.com/api/trade2/data/leagues";
const TRADE2_STATS_EN_URL: &str = "https://www.pathofexile.com/api/trade2/data/stats";
const TRADE2_STATS_FR_URL: &str = "https://fr.pathofexile.com/api/trade2/data/stats";
const TRADE2_STATS_DE_URL: &str = "https://de.pathofexile.com/api/trade2/data/stats";
const TRADE2_STATS_ES_URL: &str = "https://es.pathofexile.com/api/trade2/data/stats";
const TRADE2_STATS_RU_URL: &str = "https://ru.pathofexile.com/api/trade2/data/stats";
const TRADE2_STATS_PT_URL: &str = "https://br.pathofexile.com/api/trade2/data/stats";
const TRADE2_HOST_EN: &str = "https://www.pathofexile.com";
const TRADE2_HOST_FR: &str = "https://fr.pathofexile.com";
const TRADE2_HOST_DE: &str = "https://de.pathofexile.com";
const TRADE2_HOST_ES: &str = "https://es.pathofexile.com";
const TRADE2_HOST_RU: &str = "https://ru.pathofexile.com";
const TRADE2_HOST_PT: &str = "https://br.pathofexile.com";
const TRADE2_MAX_NEW_SEARCHES_PER_MIN_HALF: usize = 4;
const MAX_TRADE2_BYTES: usize = 2 * 1024 * 1024;
const MAX_STATS_BYTES: usize = 6 * 1024 * 1024;
const MAX_CLIPBOARD_BYTES: usize = 64 * 1024;
const CAPTURE_SENTINEL: &str = "__POE2NEXUS_CAPTURE__";
const TRADE2_CACHE_TTL_SECS: u64 = 45;
const TRADE2_CACHE_STALE_SECS: u64 = 600;
const TRADE2_CACHE_MAX_ENTRIES: usize = 96;
const TRADE2_SEARCH_MAX_RETRIES: u8 = 2;
const TRADE2_FETCH_MAX_RETRIES: u8 = 2;

/// True for transient GGG / Cloudflare gateway failures where automatic retry usually succeeds.
pub fn is_transient_gateway_status(status: u16) -> bool {
    matches!(
        status,
        500 | 502 | 503 | 504 | 520 | 521 | 522 | 523 | 524 | 525 | 526
    )
}

/// True when the Trade2 query has no localized `type` or `name` (uses only category & language-neutral stat IDs),
/// so search+fetch can safely fail over between `www.pathofexile.com` and `fr.pathofexile.com` during 502 spikes.
pub fn is_locale_agnostic_query(payload: &Value) -> bool {
    let Some(q) = payload.get("query").and_then(|v| v.as_object()) else {
        return false;
    };
    let has_type = q
        .get("type")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_name = q
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    !has_type && !has_name
}

/// Bounded TTL LRU cache for Trade2 price checks (< 1ms repeat / toggle-back queries + preserves GGG rate limits),
/// plus stale-while-error fallback up to 10 minutes when GGG Trade2 returns transient HTTP 502/503/504 spikes.
pub struct Trade2QueryCache {
    entries: HashMap<String, (Instant, Value)>,
    order: VecDeque<String>,
    ttl: Duration,
    stale_ttl: Duration,
    max_entries: usize,
}

impl Trade2QueryCache {
    pub fn new() -> Self {
        Self::with_limits(Duration::from_secs(TRADE2_CACHE_TTL_SECS), TRADE2_CACHE_MAX_ENTRIES)
    }

    pub fn with_limits(ttl: Duration, max_entries: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            ttl,
            stale_ttl: Duration::from_secs(TRADE2_CACHE_STALE_SECS).max(ttl),
            max_entries: max_entries.max(1),
        }
    }

    pub fn get(&mut self, key: &str) -> Option<Value> {
        let elapsed = match self.entries.get(key) {
            Some((ts, _)) => ts.elapsed(),
            None => return None,
        };
        if elapsed >= self.stale_ttl {
            self.entries.remove(key);
            self.order.retain(|k| k != key);
            return None;
        }
        if elapsed >= self.ttl {
            return None;
        }
        // True LRU promotion on cache hit
        self.order.retain(|k| k != key);
        self.order.push_back(key.to_string());
        self.entries.get(key).map(|(_, v)| v.clone())
    }

    pub fn get_stale(&mut self, key: &str) -> Option<Value> {
        let elapsed = match self.entries.get(key) {
            Some((ts, _)) => ts.elapsed(),
            None => return None,
        };
        if elapsed >= self.stale_ttl {
            self.entries.remove(key);
            self.order.retain(|k| k != key);
            return None;
        }
        self.entries.get(key).map(|(_, v)| v.clone())
    }

    pub fn insert(&mut self, key: String, value: Value) {
        self.order.retain(|k| k != &key);
        self.entries.insert(key.clone(), (Instant::now(), value));
        self.order.push_back(key);

        while self.entries.len() > self.max_entries {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            } else {
                break;
            }
        }
    }
}

/// Pre-warm the HTTP/2 TLS connection pool to `www.pathofexile.com` using a lightweight
/// static HEAD request (zero impact on GGG Trade2 search rate limits).
pub async fn prewarm_trade2_connection(client: &Client) {
    let _ = client
        .head(TRADE2_LEAGUES_URL)
        .timeout(Duration::from_secs(5))
        .send()
        .await;
}

/// Extract GGG's structured JSON error `{ "error": { "code": 2, "message": "..." } }`.
pub fn extract_ggg_error(bytes: &[u8]) -> Option<(i64, String)> {
    let val: Value = serde_json::from_slice(bytes).ok()?;
    let err = val.get("error")?;
    let code = err.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    let msg = err.get("message").and_then(|v| v.as_str())?.trim().to_string();
    if msg.is_empty() {
        None
    } else {
        Some((code, msg))
    }
}

/// Tracks GGG Trade2 IP rate-limit windows and reserves ≥ 50% of every limit
/// (plus a soft 4 new searches/min ceiling) so the player's own browser searches stay smooth.
pub struct Trade2RateBudget {
    recent_searches: VecDeque<Instant>,
    last_rules: Vec<(i64, i64, i64, Instant)>, // (max, window_sec, used_hits, observed_at)
    blocked_until: Option<Instant>,
}

impl Trade2RateBudget {
    pub fn new() -> Self {
        Self {
            recent_searches: VecDeque::new(),
            last_rules: Vec::new(),
            blocked_until: None,
        }
    }

    pub fn prune(&mut self) {
        let now = Instant::now();
        while let Some(front) = self.recent_searches.front() {
            if now.duration_since(*front) >= Duration::from_secs(60) {
                self.recent_searches.pop_front();
            } else {
                break;
            }
        }
        self.last_rules
            .retain(|(_, win, _, ts)| now.duration_since(*ts) < Duration::from_secs((*win).max(1) as u64));
        if self.blocked_until.map(|u| now >= u).unwrap_or(false) {
            self.blocked_until = None;
        }
    }

    /// Records a server-mandated cooldown (e.g. HTTP 429 Retry-After or state penalty seconds).
    pub fn record_block_secs(&mut self, secs: u64) {
        let clamped = secs.clamp(1, 3600);
        let until = Instant::now() + Duration::from_secs(clamped);
        self.blocked_until = Some(match self.blocked_until {
            Some(prev) if prev > until => prev,
            _ => until,
        });
    }

    /// Returns `Err(cooldown_secs)` if sending another `/search` would exceed the 50% soft reserve.
    pub fn check_budget(&mut self, respect_half: bool) -> Result<(), u64> {
        self.prune();
        let now = Instant::now();
        // Always respect explicit server 429 / penalty cooldowns even if user disabled 50% reserve
        if let Some(until) = self.blocked_until {
            if until > now {
                return Err(until.saturating_duration_since(now).as_secs().max(1));
            }
        }
        if !respect_half {
            return Ok(());
        }
        if self.recent_searches.len() >= TRADE2_MAX_NEW_SEARCHES_PER_MIN_HALF {
            if let Some(oldest) = self.recent_searches.front() {
                let wait = Duration::from_secs(60)
                    .saturating_sub(now.duration_since(*oldest))
                    .as_secs()
                    .max(1);
                return Err(wait);
            }
        }
        for (max_hits, win_sec, used_hits, ts) in &self.last_rules {
            let half_cap = ((*max_hits) / 2).max(1);
            if *used_hits >= half_cap {
                let wait = Duration::from_secs((*win_sec).max(1) as u64)
                    .saturating_sub(now.duration_since(*ts))
                    .as_secs()
                    .max(1);
                return Err(wait);
            }
        }
        Ok(())
    }

    pub fn record_search_sent(&mut self) {
        self.prune();
        self.recent_searches.push_back(Instant::now());
        // Optimistically account for in-flight hit so concurrent calls respect burst window
        for (_, _, used_hits, _) in &mut self.last_rules {
            *used_hits = used_hits.saturating_add(1);
        }
    }

    pub fn update_from_snapshot(&mut self, snap: &RateLimitSnapshot) {
        let now = Instant::now();
        let mut parsed = Vec::new();
        for (r_part, s_part) in snap.rule.split(',').zip(snap.state.split(',')) {
            let r_nums: Vec<i64> = r_part.split(':').filter_map(|x| x.trim().parse().ok()).collect();
            let s_nums: Vec<i64> = s_part.split(':').filter_map(|x| x.trim().parse().ok()).collect();
            if r_nums.len() >= 2 && !s_nums.is_empty() {
                parsed.push((r_nums[0], r_nums[1], s_nums[0].max(0), now));
                if s_nums.len() >= 3 && s_nums[2] > 0 {
                    self.record_block_secs(s_nums[2] as u64);
                }
            }
        }
        if !parsed.is_empty() {
            self.last_rules = parsed;
        }
    }
}

/// Pick the matching GGG Trade2 host based on the PoE2 game client language of the copied item.
/// Regional base types / Unique names are natively indexed on GGG's matching locale host!
pub fn trade2_host_for_locale(search_locale: Option<&str>) -> (&'static str, &'static str) {
    let lower = search_locale.unwrap_or("").trim().to_ascii_lowercase();
    if lower.starts_with("fr") {
        ("fr", TRADE2_HOST_FR)
    } else if lower.starts_with("de") {
        ("de", TRADE2_HOST_DE)
    } else if lower.starts_with("es") {
        ("es", TRADE2_HOST_ES)
    } else if lower.starts_with("ru") {
        ("ru", TRADE2_HOST_RU)
    } else if lower.starts_with("pt") || lower.starts_with("br") {
        ("pt", TRADE2_HOST_PT)
    } else if lower.starts_with("ko") || lower.starts_with("kr") {
        // ko.pathofexile.com and poe.game.daum.net do not resolve globally
        ("ko", TRADE2_HOST_EN)
    } else {
        ("en", TRADE2_HOST_EN)
    }
}

fn trade2_stats_url_for_locale(lang: &str) -> &'static str {
    match lang {
        "fr" => TRADE2_STATS_FR_URL,
        "de" => TRADE2_STATS_DE_URL,
        "es" => TRADE2_STATS_ES_URL,
        "ru" => TRADE2_STATS_RU_URL,
        "pt" => TRADE2_STATS_PT_URL,
        _ => TRADE2_STATS_EN_URL,
    }
}

/// When GGG rejects an unknown/localized `query.type`, safely broaden the query by dropping
/// `query.type` if EITHER `query.filters.type_filters.filters.category` OR `query.name` (Uniques) is present.
pub fn strip_unknown_base_type(payload: &Value) -> Option<Value> {
    let q = payload.get("query")?.as_object()?;
    if !q.contains_key("type") {
        return None;
    }
    let has_name = q
        .get("name")
        .and_then(|n| n.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_category = q
        .get("filters")
        .and_then(|f| f.get("type_filters"))
        .and_then(|tf| tf.get("filters"))
        .and_then(|ff| ff.get("category"))
        .and_then(|c| c.get("option"))
        .and_then(|o| o.as_str())
        .map(|s| !s.is_empty())
        .unwrap_or(false);
    if !has_category && !has_name {
        return None;
    }
    let mut cloned = payload.clone();
    if let Some(obj) = cloned.get_mut("query").and_then(|v| v.as_object_mut()) {
        obj.remove("type");
    }
    Some(cloned)
}

const ALLOWED_EXTERNAL_HOSTS: &[&str] = &[
    "www.pathofexile.com",
    "fr.pathofexile.com",
    "de.pathofexile.com",
    "es.pathofexile.com",
    "ru.pathofexile.com",
    "br.pathofexile.com",
    "pathofexile2.com",
    "www.pathofexile2.com",
    "store.steampowered.com",
    "steamcommunity.com",
    "poe2db.tw",
    "www.poe2wiki.net",
    "poe2wiki.net",
    "www.craftofexile.com",
    "maxroll.gg",
    "mobalytics.gg",
    "poe-vault.com",
    "www.poe-vault.com",
    "poe.ninja",
    "github.com",
    "discord.gg",
    "ko-fi.com",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactTrade2Stat {
    pub id: String,
    pub text: String,
    pub group: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitSnapshot {
    pub rule: String,
    pub state: String,
    pub remaining: i64,
    pub max: i64,
    pub window_sec: i64,
}

/// Strict allowlist validator before invoking OS browser open — prevents command/protocol injection.
pub fn validate_poe_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("Invalid external URL length".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Malformed URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Only HTTPS URLs can be opened externally".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("External URL must not include credentials".to_string());
    }
    if parsed.port().is_some() {
        return Err("External URL must use the default HTTPS port".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Missing host".to_string())?
        .to_ascii_lowercase();
    if !ALLOWED_EXTERNAL_HOSTS.contains(&host.as_str()) {
        return Err(format!("External host '{host}' is not on the PoE allowlist"));
    }
    if host == "steamcommunity.com" && !parsed.path().starts_with("/games/2694490/announcements/detail/") {
        return Err("Only official PoE2 Steam announcement URLs are permitted".to_string());
    }
    if host == "github.com" {
        let p = parsed.path();
        let allowed_repo = p.starts_with("/grindinggear/")
            || p == "/Egoshix13/poe2-nexus"
            || p.starts_with("/Egoshix13/poe2-nexus/")
            || (p == "/sponsors/Egoshix13" && parsed.query().is_none() && parsed.fragment().is_none());
        if !allowed_repo {
            return Err(
                "Only official Grinding Gear Games or PoE2 Nexus GitHub URLs are permitted"
                    .to_string(),
            );
        }
    }
    if host == "discord.gg"
        && (parsed.path() != "/SF8yBt2559" || parsed.query().is_some() || parsed.fragment().is_some())
    {
        return Err("Only the official PoE2 Nexus Discord invite URL is permitted".to_string());
    }
    if host == "ko-fi.com"
        && (parsed.path() != "/egoshix" || parsed.query().is_some() || parsed.fragment().is_some())
    {
        return Err("Only the official PoE2 Nexus Ko-fi URL is permitted".to_string());
    }
    Ok(parsed.to_string())
}

/// Safely open an allowlisted HTTPS Path of Exile URL in the default browser via Win32 ShellExecuteW.
pub fn open_poe_url(raw: &str) -> Result<(), String> {
    let safe_url = validate_poe_external_url(raw)?;

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;

        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let url_w: Vec<u16> = OsStr::new(&safe_url).encode_wide().chain(Some(0)).collect();
        let rc = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                url_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if (rc as isize) <= 32 {
            return Err("OS rejected browser launch".to_string());
        }
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = safe_url;
        Err("External browser launch is supported on Windows builds".to_string())
    }
}

pub fn is_poe2_item_text(text: &str) -> bool {
    let normalized = text
        .trim_start_matches('\u{feff}')
        .replace(['\u{00A0}', '\u{202F}'], " ");
    let t = normalized.trim_start();
    let check_prefix = |label: &str| {
        t.strip_prefix(label)
            .map(|rest| rest.trim_start().starts_with(':'))
            .unwrap_or(false)
    };
    check_prefix("Item Class")
        || check_prefix("Rarity")
        || check_prefix("Classe d'objet")
        || check_prefix("Classe d’objet")
        || check_prefix("Rareté")
        || check_prefix("Gegenstandsklasse")
        || check_prefix("Seltenheit")
        || check_prefix("Clase de objeto")
        || check_prefix("Rareza")
        || check_prefix("Класс предмета")
        || check_prefix("Редкость")
        || check_prefix("Classe do Item")
        || check_prefix("Raridade")
        || check_prefix("아이템 종류")
        || check_prefix("아이템 희귀도")
}

pub fn matches_poe_window_title_or_class(title: &str, class_name: &str) -> bool {
    let tl = title.to_ascii_lowercase();
    let cl = class_name.to_ascii_lowercase();
    cl == "poewindowclass" || tl.contains("path of exile 2") || tl == "path of exile"
}

/// Returns true if the Path of Exile 2 game window is currently focused in Windows.
pub fn is_poe2_foreground() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetClassNameW, GetForegroundWindow, GetWindowTextW,
        };
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return false;
            }
            let mut title_buf = [0u16; 256];
            let tlen = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            let title = if tlen > 0 {
                String::from_utf16_lossy(&title_buf[..tlen as usize])
            } else {
                String::new()
            };

            let mut cls_buf = [0u16; 128];
            let clen = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
            let class_name = if clen > 0 {
                String::from_utf16_lossy(&cls_buf[..clen as usize])
            } else {
                String::new()
            };

            matches_poe_window_title_or_class(&title, &class_name)
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// Return current physical cursor position on screen (x, y).
pub fn get_cursor_screen_pos() -> Option<(i32, i32)> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut pt = POINT { x: 0, y: 0 };
        let ok = unsafe { GetCursorPos(&mut pt) };
        if ok != 0 {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

/// Truncate a UTF-8 string to at most `max_bytes` without ever slicing inside a multi-byte character.
pub fn truncate_utf8_to_bytes(text: &str, max_bytes: usize) -> &str {
    if text.len() <= max_bytes {
        return text;
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

#[cfg(target_os = "windows")]
struct ClipboardGuard;

#[cfg(target_os = "windows")]
impl Drop for ClipboardGuard {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::System::DataExchange::CloseClipboard();
        }
    }
}

/// Read current UTF-16 text from the Windows clipboard (read-only, user-initiated).
pub fn read_clipboard_text() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::System::DataExchange::{
            GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        };
        use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

        const CF_UNICODETEXT: u32 = 13;

        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return Ok(String::new());
            }
            let mut opened = false;
            for _ in 0..4 {
                if OpenClipboard(std::ptr::null_mut()) != 0 {
                    opened = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(8));
            }
            if !opened {
                return Err("Clipboard is currently locked by another process".to_string());
            }
            let _guard = ClipboardGuard;

            let handle = GetClipboardData(CF_UNICODETEXT);
            if handle.is_null() {
                return Ok(String::new());
            }
            let raw_size = GlobalSize(handle);
            if raw_size == 0 || raw_size > MAX_CLIPBOARD_BYTES * 2 {
                return Err("Clipboard text exceeds 64 KB safety limit".to_string());
            }
            let ptr = GlobalLock(handle) as *const u16;
            if ptr.is_null() {
                return Err("Failed locking clipboard memory".to_string());
            }
            let max_u16 = raw_size / 2;
            let slice = std::slice::from_raw_parts(ptr, max_u16);
            let nul_pos = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
            let text = String::from_utf16_lossy(&slice[..nul_pos]);
            GlobalUnlock(handle);
            Ok(truncate_utf8_to_bytes(&text, MAX_CLIPBOARD_BYTES).to_string())
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Native clipboard reading is supported on Windows".to_string())
    }
}

/// Write UTF-16 text into the Windows clipboard (used strictly to set sentinel & restore user clipboard).
pub fn write_clipboard_text(text: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::GlobalFree;
        use windows_sys::Win32::System::DataExchange::{
            EmptyClipboard, OpenClipboard, SetClipboardData,
        };
        use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

        const CF_UNICODETEXT: u32 = 13;

        let wide: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
        let byte_len = wide.len() * std::mem::size_of::<u16>();

        unsafe {
            let mut opened = false;
            for _ in 0..4 {
                if OpenClipboard(std::ptr::null_mut()) != 0 {
                    opened = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(8));
            }
            if !opened {
                return Err("Clipboard locked".to_string());
            }
            let _guard = ClipboardGuard;

            EmptyClipboard();
            let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len);
            if hmem.is_null() {
                return Err("GlobalAlloc failed".to_string());
            }
            let dst = GlobalLock(hmem) as *mut u16;
            if dst.is_null() {
                GlobalFree(hmem);
                return Err("GlobalLock failed".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
            GlobalUnlock(hmem);

            if SetClipboardData(CF_UNICODETEXT, hmem).is_null() {
                GlobalFree(hmem);
                return Err("SetClipboardData failed".to_string());
            }
            Ok(())
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = text;
        Ok(())
    }
}

/// Send a single read-only `Ctrl+Alt+C` (or `Ctrl+C` fallback) keystroke to PoE2 via Win32 SendInput.
/// `Ctrl+Alt+C` copies PoE2's full Advanced Mod Descriptions (Prefix/Suffix, Tier T1/T2, roll ranges)
/// — the exact compliant single-action read-only copy pattern used by Exiled Exchange 2.
#[cfg(target_os = "windows")]
fn send_item_copy_keystroke(include_alt: bool) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_C, VK_CONTROL,
        VK_D, VK_E, VK_MENU, VK_SHIFT,
    };

    fn kb_input(vk: u16, key_up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    // 1) Release any held trigger keys (Alt, Shift, E, D) so PoE2 receives clean keystroke
    let release_triggers = [
        kb_input(VK_E, true),
        kb_input(VK_D, true),
        kb_input(VK_MENU, true),
        kb_input(VK_SHIFT, true),
    ];
    unsafe {
        SendInput(
            release_triggers.len() as u32,
            release_triggers.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        );
    }

    std::thread::sleep(std::time::Duration::from_millis(5));

    // 2) Tap Ctrl+Alt+C (advanced mod tiers + roll ranges) or plain Ctrl+C
    if include_alt {
        let copy_adv = [
            kb_input(VK_CONTROL, false),
            kb_input(VK_MENU, false),
            kb_input(VK_C, false),
            kb_input(VK_C, true),
            kb_input(VK_MENU, true),
            kb_input(VK_CONTROL, true),
        ];
        unsafe {
            SendInput(
                copy_adv.len() as u32,
                copy_adv.as_ptr(),
                std::mem::size_of::<INPUT>() as i32,
            );
        }
    } else {
        let copy_seq = [
            kb_input(VK_CONTROL, false),
            kb_input(VK_C, false),
            kb_input(VK_C, true),
            kb_input(VK_CONTROL, true),
        ];
        unsafe {
            SendInput(
                copy_seq.len() as u32,
                copy_seq.as_ptr(),
                std::mem::size_of::<INPUT>() as i32,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn send_item_copy_keystroke(_include_alt: bool) {}

struct CaptureInFlightGuard;

impl Drop for CaptureInFlightGuard {
    fn drop(&mut self) {
        CAPTURE_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

/// Smart competitor-grade PoE2 item capture:
/// - Single-flight protected so rapid Ctrl+E repeats never collide on Windows clipboard.
/// - If PoE2 is foreground: saves clipboard -> sends single Ctrl+Alt+C -> polls up to 340ms -> restores user clipboard.
/// - If PoE2 is not foreground: reads existing clipboard if it contains a valid PoE2 item.
pub async fn capture_poe2_item_clipboard() -> Result<Option<String>, String> {
    if CAPTURE_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(None);
    }
    let _in_flight = CaptureInFlightGuard;

    tokio::task::spawn_blocking(|| {
        let in_game = is_poe2_foreground();
        let prev_res = read_clipboard_text();
        let prev = prev_res.as_ref().ok().cloned();

        if !in_game {
            if let Some(ref p) = prev {
                if is_poe2_item_text(p) {
                    return Ok(Some(p.clone()));
                }
            }
            return Ok(None);
        }
        // Refuse to overwrite non-text or >64KB clipboard contents that cannot be restored safely
        if prev_res.is_err() {
            return Ok(None);
        }
        let prev_str = prev.unwrap_or_default();

        let _ = write_clipboard_text(CAPTURE_SENTINEL);
        // Primary: Ctrl+Alt+C captures full Prefix/Suffix + Tiers + Roll ranges
        send_item_copy_keystroke(true);

        let mut captured: Option<String> = None;
        for tick in 0..42 {
            if tick == 20 {
                // Fallback to standard Ctrl+C if PoE2 ignored Alt in a special screen
                send_item_copy_keystroke(false);
            }
            std::thread::sleep(std::time::Duration::from_millis(8));
            if let Ok(cur) = read_clipboard_text() {
                if cur != CAPTURE_SENTINEL && is_poe2_item_text(&cur) {
                    captured = Some(cur);
                    break;
                }
            }
        }

        // Restore user's previous clipboard synchronously before releasing single-flight guard
        if prev_str != CAPTURE_SENTINEL && (!is_poe2_item_text(&prev_str) || captured.is_none()) {
            let _ = write_clipboard_text(&prev_str);
        } else if captured.is_none() {
            let _ = write_clipboard_text("");
        }

        Ok(captured)
    })
    .await
    .map_err(|e| format!("Clipboard capture task error: {e}"))?
}

// ============================================================
// Live GGG 9,447-Stat Dictionary Loader + SQLite 24h Cache
// ============================================================

pub fn compact_trade2_stats(raw_bytes: &[u8]) -> Result<Vec<CompactTrade2Stat>, String> {
    let root: Value =
        serde_json::from_slice(raw_bytes).map_err(|e| format!("Invalid Trade2 stats JSON: {e}"))?;
    let mut out = Vec::new();
    if let Some(groups) = root.get("result").and_then(|v| v.as_array()) {
        for g in groups {
            let group_id = g.get("id").and_then(|v| v.as_str()).unwrap_or("explicit");
            if let Some(entries) = g.get("entries").and_then(|v| v.as_array()) {
                for entry in entries {
                    let Some(id) = entry.get("id").and_then(|v| v.as_str()) else { continue };
                    let Some(text) = entry.get("text").and_then(|v| v.as_str()) else { continue };
                    out.push(CompactTrade2Stat {
                        id: id.to_string(),
                        text: text.to_string(),
                        group: group_id.to_string(),
                    });
                }
            }
        }
    }
    Ok(out)
}

pub async fn load_or_fetch_trade2_stats(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    locale: &str,
    force_refresh: bool,
) -> Result<Value, String> {
    let (lang, _) = trade2_host_for_locale(Some(locale));
    let cache_key = format!("trade2_stats_{lang}_v1");

    let mut stale_cached_val: Option<Value> = None;
    if let Ok(conn) = db_mutex.lock() {
        if let Ok(Some(cached)) = db::get_kv(&conn, &cache_key) {
            if let Ok(val) = serde_json::from_str::<Value>(&cached) {
                let has_entries = val
                    .get("entries")
                    .and_then(|v| v.as_array())
                    .map(|a| !a.is_empty())
                    .unwrap_or(false);
                if has_entries {
                    let fresh = val
                        .get("fetchedAtTs")
                        .and_then(|v| v.as_i64())
                        .map(|ts| Utc::now().timestamp() - ts < 86400)
                        .unwrap_or(false);
                    if !force_refresh && fresh {
                        return Ok(val);
                    }
                    stale_cached_val = Some(val);
                }
            }
        }
    }

    let url = trade2_stats_url_for_locale(lang);

    let mut last_err = String::new();
    let mut bytes_opt: Option<Vec<u8>> = None;

    for attempt in 0..=1u8 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(550)).await;
        }
        match client
            .get(url)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(mut resp) => {
                let code = resp.status().as_u16();
                if resp.status().is_success() {
                    let mut buf = Vec::new();
                    let mut read_ok = true;
                    loop {
                        match resp.chunk().await {
                            Ok(Some(chunk)) => {
                                if buf.len().saturating_add(chunk.len()) > MAX_STATS_BYTES {
                                    last_err = "Trade2 stats exceeded 6 MB limit".to_string();
                                    read_ok = false;
                                    break;
                                }
                                buf.extend_from_slice(&chunk);
                            }
                            Ok(None) => break,
                            Err(e) => {
                                last_err = format!("Failed reading Trade2 stats chunk ({lang}): {e}");
                                read_ok = false;
                                break;
                            }
                        }
                    }
                    if read_ok && !buf.is_empty() {
                        bytes_opt = Some(buf);
                        break;
                    } else if read_ok && buf.is_empty() {
                        last_err = format!("Trade2 stats ({lang}) returned empty body");
                    }
                } else {
                    last_err = format!("Trade2 stats HTTP {code}");
                    if !is_transient_gateway_status(code) {
                        break;
                    }
                }
            }
            Err(e) => {
                last_err = format!("Failed fetching Trade2 stats ({lang}): {e}");
            }
        }
    }

    let bytes = match bytes_opt {
        Some(b) => b,
        None => {
            if let Some(stale) = stale_cached_val {
                return Ok(stale);
            }
            return Err(last_err);
        }
    };

    let compacted = match tokio::task::spawn_blocking(move || compact_trade2_stats(&bytes)).await {
        Ok(Ok(entries)) => entries,
        Ok(Err(e)) => {
            if let Some(stale) = stale_cached_val {
                return Ok(stale);
            }
            return Err(e);
        }
        Err(e) => {
            if let Some(stale) = stale_cached_val {
                return Ok(stale);
            }
            return Err(format!("Stats parse task error: {e}"));
        }
    };

    if compacted.is_empty() {
        if let Some(stale) = stale_cached_val {
            return Ok(stale);
        }
        return Err(format!(
            "Trade2 stats ({lang}) returned 0 entries — refusing to cache empty dictionary"
        ));
    }

    let payload = serde_json::json!({
        "locale": lang,
        "fetchedAtTs": Utc::now().timestamp(),
        "count": compacted.len(),
        "entries": compacted
    });

    if let Ok(raw) = serde_json::to_string(&payload) {
        if let Ok(conn) = db_mutex.lock() {
            let _ = db::set_kv(&conn, &cache_key, &raw);
        }
    }

    Ok(payload)
}

// ============================================================
// GGG Trade2 Rate Limit Header Parser + Live Search/Fetch
// ============================================================

/// Parse GGG `X-Rate-Limit-Ip: 5:10:60,15:60:300` & `X-Rate-Limit-Ip-State: 1:10:0,2:60:0`
pub fn parse_rate_limit_headers(headers: &HeaderMap) -> Option<RateLimitSnapshot> {
    let rule = headers
        .get("x-rate-limit-ip")
        .and_then(|v| v.to_str().ok())?
        .to_string();
    let state = headers
        .get("x-rate-limit-ip-state")
        .and_then(|v| v.to_str().ok())?
        .to_string();

    let mut min_remaining = i64::MAX;
    let mut active_max = 0i64;
    let mut active_window = 0i64;

    for (r_part, s_part) in rule.split(',').zip(state.split(',')) {
        let r_nums: Vec<i64> = r_part.split(':').filter_map(|x| x.trim().parse().ok()).collect();
        let s_nums: Vec<i64> = s_part.split(':').filter_map(|x| x.trim().parse().ok()).collect();
        if r_nums.len() >= 2 && !s_nums.is_empty() {
            let max_hits = r_nums[0];
            let window = r_nums[1];
            let used_hits = s_nums[0];
            let rem = max_hits.saturating_sub(used_hits).max(0);
            if rem < min_remaining {
                min_remaining = rem;
                active_max = max_hits;
                active_window = window;
            }
        }
    }

    if min_remaining == i64::MAX {
        return None;
    }

    Some(RateLimitSnapshot {
        rule,
        state,
        remaining: min_remaining,
        max: active_max,
        window_sec: active_window,
    })
}

pub async fn fetch_trade2_leagues(client: &Client, worker_url: &str) -> Result<Value, String> {
    if let Ok(Some(base)) = ggg::validate_worker_url(worker_url) {
        let url = format!("{base}/api/leagues");
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<Value>().await {
                    return Ok(val);
                }
            }
        }
    }

    let resp = client
        .get(TRADE2_LEAGUES_URL)
        .send()
        .await
        .map_err(|e| format!("Trade2 leagues network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Trade2 leagues HTTP {}", resp.status().as_u16()));
    }
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid Trade2 leagues JSON: {e}"))?;
    let raw_list = body
        .get("result")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let poe2_only: Vec<Value> = raw_list
        .iter()
        .filter(|entry| {
            entry
                .get("realm")
                .and_then(|r| r.as_str())
                .map(|r| r.eq_ignore_ascii_case("poe2"))
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    let leagues = if poe2_only.is_empty() {
        raw_list
    } else {
        poe2_only
    };
    Ok(serde_json::json!({
        "leagues": leagues
    }))
}

async fn execute_trade2_search_post(
    client: &Client,
    search_url: &str,
    body_str: String,
) -> Result<(u16, Option<RateLimitSnapshot>, Option<String>, Vec<u8>), String> {
    let resp = client
        .post(search_url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body_str)
        .send()
        .await
        .map_err(|e| format!("Trade2 search network error: {e}"))?;

    let status = resp.status().as_u16();
    let rate_limit = parse_rate_limit_headers(resp.headers());
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Trade2 search read error: {e}"))?;
    if bytes.len() > MAX_TRADE2_BYTES {
        return Err("Trade2 search response exceeded safety limit".to_string());
    }

    Ok((status, rate_limit, retry_after, bytes.to_vec()))
}

struct ResilientSearchOutcome {
    status: u16,
    rate_limit: Option<RateLimitSnapshot>,
    retry_after: Option<String>,
    bytes: Vec<u8>,
    active_host: &'static str,
    retries_used: u8,
    superseded: bool,
}

#[allow(clippy::too_many_arguments)]
async fn execute_trade2_search_with_retry(
    app: &AppHandle,
    client: &Client,
    req_seq: &AtomicU64,
    my_seq: u64,
    req_id: Option<&str>,
    valid_league: &str,
    primary_host: &'static str,
    allow_alt_host: bool,
    body_str: &str,
) -> Result<ResilientSearchOutcome, String> {
    let alt_host = if primary_host == TRADE2_HOST_EN {
        TRADE2_HOST_FR
    } else {
        TRADE2_HOST_EN
    };
    let backoff_ms: [u64; 2] = [450, 1050];
    let mut last_net_err: Option<String> = None;

    for attempt in 0..=TRADE2_SEARCH_MAX_RETRIES {
        if req_seq.load(Ordering::SeqCst) != my_seq {
            return Ok(ResilientSearchOutcome {
                status: 0,
                rate_limit: None,
                retry_after: None,
                bytes: Vec::new(),
                active_host: primary_host,
                retries_used: attempt,
                superseded: true,
            });
        }

        // On final retry of a locale-agnostic query (no localized base/unique name), fail over to alternate regional host
        let chosen_host = if attempt == TRADE2_SEARCH_MAX_RETRIES && allow_alt_host {
            alt_host
        } else {
            primary_host
        };
        let search_url = format!(
            "{chosen_host}/api/trade2/search/poe2/{}",
            urlencoding::encode(valid_league)
        );

        match execute_trade2_search_post(client, &search_url, body_str.to_string()).await {
            Ok((status, rate_limit, retry_after, bytes)) => {
                if is_transient_gateway_status(status) && attempt < TRADE2_SEARCH_MAX_RETRIES {
                    let next_attempt = attempt + 1;
                    let _ = app.emit(
                        "nexus://trade2-search-progress",
                        serde_json::json!({
                            "reqId": req_id,
                            "stage": "retrying",
                            "league": valid_league,
                            "retryingAttempt": next_attempt,
                            "retryingMax": TRADE2_SEARCH_MAX_RETRIES,
                            "retryingStatus": status,
                        }),
                    );
                    tokio::time::sleep(Duration::from_millis(backoff_ms[attempt as usize])).await;
                    continue;
                }
                return Ok(ResilientSearchOutcome {
                    status,
                    rate_limit,
                    retry_after,
                    bytes,
                    active_host: chosen_host,
                    retries_used: attempt,
                    superseded: false,
                });
            }
            Err(err) => {
                last_net_err = Some(err);
                if attempt < TRADE2_SEARCH_MAX_RETRIES {
                    let next_attempt = attempt + 1;
                    let _ = app.emit(
                        "nexus://trade2-search-progress",
                        serde_json::json!({
                            "reqId": req_id,
                            "stage": "retrying",
                            "league": valid_league,
                            "retryingAttempt": next_attempt,
                            "retryingMax": TRADE2_SEARCH_MAX_RETRIES,
                            "retryingStatus": 502,
                        }),
                    );
                    tokio::time::sleep(Duration::from_millis(backoff_ms[attempt as usize])).await;
                    continue;
                }
            }
        }
    }

    Err(last_net_err.unwrap_or_else(|| "Trade2 search network error".to_string()))
}

#[allow(clippy::too_many_arguments)]
pub async fn query_trade2_price_check(
    app: &AppHandle,
    client: &Client,
    cache: &Mutex<Trade2QueryCache>,
    rate_budget: &Mutex<Trade2RateBudget>,
    req_seq: &AtomicU64,
    league: &str,
    query_payload: Value,
    req_id: Option<&str>,
    force_refresh: bool,
    search_locale: Option<&str>,
    respect_half_rate_limit: bool,
) -> Result<Value, String> {
    let valid_league = ggg::validate_alva_league(league)?;
    if !query_payload.is_object() {
        return Err("Trade2 query payload must be a JSON object".to_string());
    }
    let body_str = serde_json::to_string(&query_payload).map_err(|e| e.to_string())?;
    if body_str.len() > 24 * 1024 {
        return Err("Trade2 query payload exceeds 24 KB limit".to_string());
    }

    let (host_lang, host_base) = trade2_host_for_locale(search_locale);
    let cache_key = format!("{host_lang}::{valid_league}::{body_str}");

    // 1) Serve instant <1ms result from 45s TTL LRU cache (also protects GGG rate limit!)
    if !force_refresh {
        if let Ok(mut guard) = cache.lock() {
            if let Some(mut hit) = guard.get(&cache_key) {
                if let Some(obj) = hit.as_object_mut() {
                    obj.insert("cached".to_string(), Value::Bool(true));
                    obj.insert("elapsedMs".to_string(), Value::from(0u64));
                    obj.insert("superseded".to_string(), Value::Bool(false));
                }
                return Ok(hit);
            }
        }
    }

    // 1b) Enforce 50% soft GGG rate-limit reserve (fail-closed on lock poison via recovery)
    {
        let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
        if let Err(wait_secs) = budget.check_budget(respect_half_rate_limit) {
            if let Ok(mut guard) = cache.lock() {
                if let Some(mut stale) = guard.get_stale(&cache_key) {
                    if let Some(obj) = stale.as_object_mut() {
                        obj.insert("cached".to_string(), Value::Bool(true));
                        obj.insert("staleFallback".to_string(), Value::Bool(true));
                        obj.insert(
                            "fallbackNote".to_string(),
                            Value::String(format!(
                                "50% browser rate budget reached — showing recent cached prices (retry in {wait_secs}s)"
                            )),
                        );
                    }
                    return Ok(stale);
                }
            }
            return Err(format!(
                "Trade2 50% browser rate budget reserved — try again in {wait_secs}s"
            ));
        }
        budget.record_search_sent();
    }

    let my_seq = req_seq.fetch_add(1, Ordering::SeqCst) + 1;
    let t_start = Instant::now();
    let allow_alt_host = is_locale_agnostic_query(&query_payload);

    let outcome = match execute_trade2_search_with_retry(
        app,
        client,
        req_seq,
        my_seq,
        req_id,
        valid_league,
        host_base,
        allow_alt_host,
        &body_str,
    )
    .await
    {
        Ok(res) => res,
        Err(err) => {
            if let Ok(mut guard) = cache.lock() {
                if let Some(mut stale) = guard.get_stale(&cache_key) {
                    if let Some(obj) = stale.as_object_mut() {
                        obj.insert("cached".to_string(), Value::Bool(true));
                        obj.insert("staleFallback".to_string(), Value::Bool(true));
                        obj.insert(
                            "fallbackNote".to_string(),
                            Value::String(
                                "GGG Trade2 busy — showing recent cached listings".to_string(),
                            ),
                        );
                    }
                    return Ok(stale);
                }
            }
            return Err(err);
        }
    };

    if outcome.superseded {
        return Ok(serde_json::json!({
            "league": valid_league,
            "queryId": "",
            "tradeUrl": "",
            "total": 0,
            "listings": [],
            "searchMs": t_start.elapsed().as_millis() as u64,
            "fetchMs": 0,
            "elapsedMs": t_start.elapsed().as_millis() as u64,
            "cached": false,
            "superseded": true,
            "retriesUsed": outcome.retries_used
        }));
    }

    let mut status = outcome.status;
    let mut rate_limit = outcome.rate_limit;
    let mut retry_after = outcome.retry_after;
    let mut bytes = outcome.bytes;
    let mut active_host = outcome.active_host;
    let mut total_retries = outcome.retries_used;
    let mut fallback_note: Option<String> = None;

    if let Some(ref rl) = rate_limit {
        if let Ok(mut budget) = rate_budget.lock() {
            budget.update_from_snapshot(rl);
        }
    }

    // Auto-fallback when GGG returns code 2 ("Unknown item base type") and item class category is present
    if status == 400 {
        if let Some((code, msg)) = extract_ggg_error(&bytes) {
            if code == 2 || msg.to_ascii_lowercase().contains("unknown item base type") {
                if let Some(broadened) = strip_unknown_base_type(&query_payload) {
                    if let Ok(broad_str) = serde_json::to_string(&broadened) {
                        if let Ok(res2) = execute_trade2_search_with_retry(
                            app,
                            client,
                            req_seq,
                            my_seq,
                            req_id,
                            valid_league,
                            active_host,
                            is_locale_agnostic_query(&broadened),
                            &broad_str,
                        )
                        .await
                        {
                            if !res2.superseded {
                                status = res2.status;
                                if let Some(ref rl2) = res2.rate_limit {
                                    let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
                                    budget.update_from_snapshot(rl2);
                                }
                                rate_limit = res2.rate_limit.or(rate_limit);
                                retry_after = res2.retry_after;
                                bytes = res2.bytes;
                                active_host = res2.active_host;
                                total_retries = total_retries.saturating_add(res2.retries_used);
                                fallback_note =
                                    Some("Base type auto-broadened to item class".to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    if status == 429 {
        let retry = retry_after.unwrap_or_else(|| "60".to_string());
        if let Ok(secs) = retry.trim().parse::<u64>() {
            let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
            budget.record_block_secs(secs);
        }
        return Err(format!("GGG Trade2 rate limit reached — retry after {retry}s"));
    }
    if !(200..300).contains(&status) {
        if is_transient_gateway_status(status) {
            if let Ok(mut guard) = cache.lock() {
                if let Some(mut stale) = guard.get_stale(&cache_key) {
                    if let Some(obj) = stale.as_object_mut() {
                        obj.insert("cached".to_string(), Value::Bool(true));
                        obj.insert("staleFallback".to_string(), Value::Bool(true));
                        obj.insert(
                            "fallbackNote".to_string(),
                            Value::String(format!(
                                "GGG Trade2 overloaded (HTTP {status}) — showing recent cached prices"
                            )),
                        );
                    }
                    return Ok(stale);
                }
            }
            return Err(format!(
                "GGG Trade2 server overloaded (HTTP {status}) after {} attempts",
                total_retries + 1
            ));
        }
        if let Some((_code, msg)) = extract_ggg_error(&bytes) {
            return Err(format!("GGG Trade2 (HTTP {status}): {msg}"));
        }
        return Err(format!("Trade2 search HTTP {status}"));
    }

    let search_ms = t_start.elapsed().as_millis() as u64;
    let search_json: Value =
        serde_json::from_slice(&bytes).map_err(|e| format!("Invalid Trade2 JSON: {e}"))?;

    let query_id = search_json
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Trade2 search returned no query ID".to_string())?;
    let total = search_json
        .get("total")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let ids: Vec<String> = search_json
        .get("result")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(10)
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let trade_url = format!(
        "{active_host}/trade2/search/poe2/{}/{}",
        urlencoding::encode(valid_league),
        urlencoding::encode(query_id)
    );

    // 2) Short-circuit BEFORE /fetch if a newer search already superseded this request!
    if req_seq.load(Ordering::SeqCst) != my_seq {
        return Ok(serde_json::json!({
            "league": valid_league,
            "queryId": query_id,
            "tradeUrl": trade_url,
            "total": total,
            "listings": [],
            "rateLimit": rate_limit,
            "searchMs": search_ms,
            "fetchMs": 0,
            "elapsedMs": search_ms,
            "cached": false,
            "superseded": true,
            "fallbackNote": fallback_note,
            "retriesUsed": total_retries
        }));
    }

    if ids.is_empty() {
        let empty_res = serde_json::json!({
            "league": valid_league,
            "queryId": query_id,
            "tradeUrl": trade_url,
            "total": total,
            "listings": [],
            "rateLimit": rate_limit,
            "searchMs": search_ms,
            "fetchMs": 0,
            "elapsedMs": search_ms,
            "cached": false,
            "superseded": false,
            "fallbackNote": fallback_note,
            "retriesUsed": total_retries
        });
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, empty_res.clone());
        }
        return Ok(empty_res);
    }

    // 3) Emit progressive search milestone IMMEDIATELY so UI shows match count & Trade2 link while /fetch streams in!
    let _ = app.emit(
        "nexus://trade2-search-progress",
        serde_json::json!({
            "reqId": req_id,
            "stage": "fetching",
            "league": valid_league,
            "queryId": query_id,
            "tradeUrl": trade_url,
            "total": total,
            "searchMs": search_ms,
            "rateLimit": rate_limit,
            "fallbackNote": fallback_note
        }),
    );

    let t_fetch = Instant::now();
    let encoded_ids: Vec<String> = ids.iter().map(|id| urlencoding::encode(id).into_owned()).collect();
    let fetch_url = format!(
        "{active_host}/api/trade2/fetch/{}?query={}&realm=poe2",
        encoded_ids.join(","),
        urlencoding::encode(query_id)
    );

    let fetch_backoff_ms: [u64; 2] = [380, 900];
    let mut fetch_json: Option<Value> = None;
    let mut fetch_err_msg: Option<String> = None;

    for f_attempt in 0..=TRADE2_FETCH_MAX_RETRIES {
        if req_seq.load(Ordering::SeqCst) != my_seq {
            return Ok(serde_json::json!({
                "league": valid_league,
                "queryId": query_id,
                "tradeUrl": trade_url,
                "total": total,
                "listings": [],
                "rateLimit": rate_limit,
                "searchMs": search_ms,
                "fetchMs": t_fetch.elapsed().as_millis() as u64,
                "elapsedMs": t_start.elapsed().as_millis() as u64,
                "cached": false,
                "superseded": true,
                "fallbackNote": fallback_note,
                "retriesUsed": total_retries
            }));
        }

        match client
            .get(&fetch_url)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(resp) => {
                let f_status = resp.status().as_u16();
                if f_status == 429 {
                    let retry = resp
                        .headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("30");
                    return Err(format!(
                        "GGG Trade2 fetch rate limit reached ({total} matches found) — retry after {retry}s"
                    ));
                }
                if resp.status().is_success() {
                    if let Ok(parsed_json) = resp.json::<Value>().await {
                        fetch_json = Some(parsed_json);
                        fetch_err_msg = None;
                        break;
                    }
                    fetch_err_msg = Some("GGG Trade2 /fetch returned invalid JSON".to_string());
                } else {
                    fetch_err_msg = Some(format!("GGG Trade2 /fetch HTTP {f_status}"));
                    if is_transient_gateway_status(f_status) && f_attempt < TRADE2_FETCH_MAX_RETRIES
                    {
                        total_retries = total_retries.saturating_add(1);
                        let _ = app.emit(
                            "nexus://trade2-search-progress",
                            serde_json::json!({
                                "reqId": req_id,
                                "stage": "retrying",
                                "league": valid_league,
                                "queryId": query_id,
                                "tradeUrl": trade_url,
                                "total": total,
                                "searchMs": search_ms,
                                "retryingAttempt": f_attempt + 1,
                                "retryingMax": TRADE2_FETCH_MAX_RETRIES,
                                "retryingStatus": f_status,
                            }),
                        );
                        tokio::time::sleep(Duration::from_millis(
                            fetch_backoff_ms[f_attempt as usize],
                        ))
                        .await;
                        continue;
                    }
                    break;
                }
            }
            Err(e) => {
                fetch_err_msg = Some(format!("Trade2 fetch error: {e}"));
                if f_attempt < TRADE2_FETCH_MAX_RETRIES {
                    total_retries = total_retries.saturating_add(1);
                    tokio::time::sleep(Duration::from_millis(
                        fetch_backoff_ms[f_attempt as usize],
                    ))
                    .await;
                    continue;
                }
            }
        }
    }

    let fetch_ms = t_fetch.elapsed().as_millis() as u64;
    let elapsed_ms = t_start.elapsed().as_millis() as u64;

    let Some(fetch_json) = fetch_json else {
        return Ok(serde_json::json!({
            "league": valid_league,
            "queryId": query_id,
            "tradeUrl": trade_url,
            "total": total,
            "listings": [],
            "rateLimit": rate_limit,
            "searchMs": search_ms,
            "fetchMs": fetch_ms,
            "elapsedMs": elapsed_ms,
            "cached": false,
            "superseded": false,
            "fallbackNote": fallback_note,
            "fetchError": fetch_err_msg,
            "retriesUsed": total_retries
        }));
    };

    let listings: Vec<Value> = fetch_json
        .get("result")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|entry| {
                    let listing = entry.get("listing")?;
                    let price = listing.get("price")?;
                    let amount = price.get("amount")?.as_f64()?;
                    let currency = price.get("currency")?.as_str()?.to_string();
                    let fee = listing.get("fee").and_then(|v| v.as_u64());
                    let is_instant = fee.is_some();
                    let whisper = listing
                        .get("whisper")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let account_obj = listing.get("account");
                    let account = account_obj
                        .and_then(|a| a.get("name"))
                        .and_then(|n| n.as_str())
                        .unwrap_or("Unknown")
                        .to_string();
                    let online_status = account_obj
                        .and_then(|a| a.get("online"))
                        .and_then(|o| o.get("status"))
                        .and_then(|s| s.as_str())
                        .unwrap_or("");
                    let seller_status = if is_instant {
                        "securable"
                    } else if online_status.eq_ignore_ascii_case("afk") {
                        "afk"
                    } else {
                        "online"
                    };
                    let indexed_at = listing
                        .get("indexed")
                        .and_then(|i| i.as_str())
                        .unwrap_or("")
                        .to_string();
                    let item = entry.get("item");
                    let name = item
                        .and_then(|i| i.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let type_line = item
                        .and_then(|i| i.get("typeLine"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let item_name = if !name.is_empty() && !type_line.is_empty() {
                        format!("{name} {type_line}")
                    } else if !type_line.is_empty() {
                        type_line.to_string()
                    } else {
                        name.to_string()
                    };
                    Some(serde_json::json!({
                        "id": entry.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                        "amount": amount,
                        "currency": currency,
                        "account": account,
                        "indexedAt": indexed_at,
                        "itemName": item_name,
                        "itemLevel": item.and_then(|i| i.get("ilvl")).and_then(|v| v.as_u64()),
                        "corrupted": item.and_then(|i| i.get("corrupted")).and_then(|v| v.as_bool()).unwrap_or(false),
                        "isInstantBuyout": is_instant,
                        "fee": fee,
                        "whisper": whisper,
                        "sellerStatus": seller_status,
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    let result = serde_json::json!({
        "league": valid_league,
        "queryId": query_id,
        "tradeUrl": trade_url,
        "total": total,
        "listings": listings,
        "rateLimit": rate_limit,
        "searchMs": search_ms,
        "fetchMs": fetch_ms,
        "elapsedMs": elapsed_ms,
        "cached": false,
        "superseded": false,
        "fallbackNote": fallback_note,
        "retriesUsed": total_retries
    });

    if let Ok(mut guard) = cache.lock() {
        guard.insert(cache_key, result.clone());
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;

    #[test]
    fn external_url_allowlist_guard() {
        assert!(validate_poe_external_url("https://www.pathofexile.com/trade2/search/poe2/Conquerors").is_ok());
        assert!(validate_poe_external_url("https://www.pathofexile.com/developer/docs").is_ok());
        assert!(validate_poe_external_url("https://github.com/grindinggear/poe2-skilltree-export").is_ok());
        assert!(validate_poe_external_url("https://github.com/Egoshix13/poe2-nexus").is_ok());
        assert!(validate_poe_external_url("https://github.com/Egoshix13/poe2-nexus/releases/latest").is_ok());
        assert!(validate_poe_external_url("https://github.com/Egoshix13/poe2-nexus/issues/new?title=Bug").is_ok());
        assert!(validate_poe_external_url("https://poe2db.tw/us/Waxed_Jacket").is_ok());
        assert!(validate_poe_external_url("https://www.poe2wiki.net/wiki/Divine_Orb").is_ok());
        assert!(validate_poe_external_url("https://www.craftofexile.com/?game=poe2").is_ok());
        assert!(validate_poe_external_url("https://maxroll.gg/poe2/build-guides/lightning-arrow-deadeye").is_ok());
        assert!(validate_poe_external_url("https://mobalytics.gg/poe-2/builds").is_ok());
        assert!(validate_poe_external_url("https://www.poe-vault.com/poe2").is_ok());
        assert!(validate_poe_external_url("https://poe.ninja/poe2/builds/conquerorsofwraeclast").is_ok());
        assert!(validate_poe_external_url("https://steamcommunity.com/games/2694490/announcements/detail/1852363463733708").is_ok());
        assert!(validate_poe_external_url("https://store.steampowered.com/news/app/2694490").is_ok());
        assert!(validate_poe_external_url("https://discord.gg/SF8yBt2559").is_ok());
        assert!(validate_poe_external_url("https://ko-fi.com/egoshix").is_ok());
        assert!(validate_poe_external_url("https://github.com/sponsors/Egoshix13").is_ok());

        for bad in [
            "http://www.pathofexile.com/trade2",
            "https://evil.example/phish",
            "https://github.com/random/repo",
            "https://github.com/sponsors/otheruser",
            "https://github.com/sponsors/Egoshix13?x=1",
            "https://ko-fi.com/otheruser",
            "http://ko-fi.com/egoshix",
            "https://ko-fi.com/egoshix?phish=1",
            "https://discord.gg/other-invite",
            "http://discord.gg/SF8yBt2559",
            "https://discord.gg/SF8yBt2559?phish=1",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "https://user:pass@www.pathofexile.com/",
        ] {
            assert!(
                validate_poe_external_url(bad).is_err(),
                "Expected external URL to be rejected: {bad}"
            );
        }
    }

    #[test]
    fn parses_ggg_rate_limit_headers_and_poe2_window_matcher() {
        let mut hdrs = HeaderMap::new();
        hdrs.insert("x-rate-limit-ip", HeaderValue::from_static("5:10:60,15:60:300"));
        hdrs.insert("x-rate-limit-ip-state", HeaderValue::from_static("2:10:0,4:60:0"));
        let snap = parse_rate_limit_headers(&hdrs).expect("Rate limit snapshot should parse");
        assert_eq!(snap.remaining, 3);
        assert_eq!(snap.max, 5);
        assert_eq!(snap.window_sec, 10);

        assert!(matches_poe_window_title_or_class("Path of Exile 2", "POEWindowClass"));
        assert!(!matches_poe_window_title_or_class("Google Chrome", "Chrome_WidgetWin_1"));
        assert!(is_poe2_item_text("Classe d'objet: Armures de torse\nRareté: Rare"));
        assert!(is_poe2_item_text("Classe d'objet : Armures de torse\nRareté\u{00A0}: Rare"));
        assert!(is_poe2_item_text("Item Class: Stackable Currency\nRarity: Currency"));
        assert!(!is_poe2_item_text("just normal clipboard text"));
    }

    #[test]
    fn compacts_trade2_stats_response() {
        let raw = serde_json::json!({
            "result": [
                {
                    "id": "explicit",
                    "entries": [
                        { "id": "explicit.stat_3299347043", "text": "# to maximum Life" }
                    ]
                },
                {
                    "id": "pseudo",
                    "entries": [
                        { "id": "pseudo.pseudo_total_elemental_resistance", "text": "+#% total Elemental Resistance" }
                    ]
                }
            ]
        });
        let compacted = compact_trade2_stats(&serde_json::to_vec(&raw).unwrap()).unwrap();
        assert_eq!(compacted.len(), 2);
        assert_eq!(compacted[1].group, "pseudo");
    }

    #[test]
    fn trade2_cache_hit_eviction_and_expiry() {
        let mut cache = Trade2QueryCache::with_limits(Duration::from_millis(50), 2);
        cache.insert("k1".to_string(), serde_json::json!({ "total": 10 }));
        cache.insert("k2".to_string(), serde_json::json!({ "total": 20 }));
        assert_eq!(cache.get("k1").unwrap()["total"], 10);

        // True LRU: k1 was just accessed, so inserting k3 evicts least-recently-used (k2)
        cache.insert("k3".to_string(), serde_json::json!({ "total": 30 }));
        assert!(cache.get("k2").is_none());
        assert_eq!(cache.get("k1").unwrap()["total"], 10);
        assert_eq!(cache.get("k3").unwrap()["total"], 30);

        // TTL expiration hides fresh hits, while stale fallback still serves recent prices during GGG 502 spikes
        std::thread::sleep(Duration::from_millis(65));
        assert!(cache.get("k1").is_none());
        assert!(cache.get("k3").is_none());
        assert_eq!(cache.get_stale("k1").unwrap()["total"], 10);
        assert_eq!(cache.get_stale("k3").unwrap()["total"], 30);

        // Gateway status & locale-agnostic failover helpers
        assert!(is_transient_gateway_status(502));
        assert!(is_transient_gateway_status(503));
        assert!(is_transient_gateway_status(504));
        assert!(is_transient_gateway_status(524));
        assert!(!is_transient_gateway_status(400));
        assert!(!is_transient_gateway_status(429));
        assert!(is_locale_agnostic_query(&serde_json::json!({
            "query": { "filters": { "type_filters": { "filters": { "category": { "option": "armour.chest" } } } } }
        })));
        assert!(!is_locale_agnostic_query(&serde_json::json!({
            "query": { "type": "Waxed Jacket" }
        })));
        assert!(!is_locale_agnostic_query(&serde_json::json!({
            "query": { "name": "Headhunter" }
        })));

        // Multi-byte UTF-8 truncation never panics on accented French / emoji characters
        let fr = "Rareté : Épée à deux mains — 🔥";
        for max_b in 0..=fr.len() + 2 {
            let cut = truncate_utf8_to_bytes(fr, max_b);
            assert!(cut.len() <= max_b);
            assert!(fr.starts_with(cut));
        }
    }

    #[test]
    fn parses_ggg_error_and_strips_unknown_base_type() {
        let err_json = br#"{"error":{"code":2,"message":"Unknown item base type"}}"#;
        let (code, msg) = extract_ggg_error(err_json).expect("should extract GGG error");
        assert_eq!(code, 2);
        assert_eq!(msg, "Unknown item base type");

        // Has category -> safely strips unknown base type
        let with_cat = serde_json::json!({
            "query": {
                "type": "Broad Greatsword",
                "filters": {
                    "type_filters": {
                        "filters": { "category": { "option": "weapon.twosword" } }
                    }
                }
            }
        });
        let broadened = strip_unknown_base_type(&with_cat).expect("should broaden");
        assert!(broadened["query"].get("type").is_none());
        assert_eq!(
            broadened["query"]["filters"]["type_filters"]["filters"]["category"]["option"],
            "weapon.twosword"
        );

        // Unique with name (no category) -> safely strips unknown base type and keeps name
        let unique_q = serde_json::json!({
            "query": {
                "name": "Headhunter",
                "type": "Unknown Belt Base"
            }
        });
        let broadened_u = strip_unknown_base_type(&unique_q).expect("should broaden unique");
        assert!(broadened_u["query"].get("type").is_none());
        assert_eq!(broadened_u["query"]["name"], "Headhunter");

        // Locale host routing & BOM support
        assert_eq!(trade2_host_for_locale(Some("fr")), ("fr", "https://fr.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("en")), ("en", "https://www.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(None), ("en", "https://www.pathofexile.com"));
        assert!(is_poe2_item_text("\u{feff}Classe d'objet : Armures de torse\nRareté : Rare"));

        // No category -> refuses to create unbounded wildcard query
        let without_cat = serde_json::json!({ "query": { "type": "Broad Greatsword" } });
        assert!(strip_unknown_base_type(&without_cat).is_none());
    }

    #[test]
    fn enforces_half_rate_limit_budget_and_multilocale_hosts() {
        let mut budget = Trade2RateBudget::new();
        assert!(budget.check_budget(true).is_ok());
        for _ in 0..4 {
            budget.record_search_sent();
        }
        // 5th search within 60s must be blocked when respect_half=true, allowed when false
        assert!(budget.check_budget(true).is_err());
        assert!(budget.check_budget(false).is_ok());

        let mut b2 = Trade2RateBudget::new();
        b2.update_from_snapshot(&RateLimitSnapshot {
            rule: "10:10:60,20:60:300".to_string(),
            state: "5:10:0,2:60:0".to_string(),
            remaining: 5,
            max: 10,
            window_sec: 10,
        });
        assert!(b2.check_budget(true).is_err());

        assert_eq!(trade2_host_for_locale(Some("de")), ("de", "https://de.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("es")), ("es", "https://es.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("ru")), ("ru", "https://ru.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("pt")), ("pt", "https://br.pathofexile.com"));
        assert!(is_poe2_item_text("Gegenstandsklasse: Brustpanzer\nSeltenheit: Selten"));
        assert!(is_poe2_item_text("Класс предмета: Нательные доспехи\nРедкость: Редкий"));
    }
}
