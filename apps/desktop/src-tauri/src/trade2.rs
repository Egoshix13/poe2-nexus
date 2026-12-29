use crate::{db, ggg};
use chrono::Utc;
use reqwest::{header::HeaderMap, Client, Url};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex, OnceLock,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

static CAPTURE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static STATS_IN_FLIGHT: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
static STATS_NOTIFY: OnceLock<Notify> = OnceLock::new();
static STATS_MEM_CACHE: OnceLock<Mutex<HashMap<String, (i64, Value)>>> = OnceLock::new();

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
const MAX_TRADE2_BYTES: usize = 2 * 1024 * 1024;
const MAX_STATS_BYTES: usize = 6 * 1024 * 1024;
const MAX_CLIPBOARD_BYTES: usize = 64 * 1024;
const CAPTURE_SENTINEL: &str = "__POE2NEXUS_CAPTURE__";
const TRADE2_CACHE_TTL_SECS: u64 = 180;
const TRADE2_CACHE_STALE_SECS: u64 = 900;
const TRADE2_CACHE_MAX_ENTRIES: usize = 128;
const TRADE2_SEARCH_MAX_RETRIES: u8 = 1;
const TRADE2_FETCH_MAX_RETRIES: u8 = 1;
const TRADE2_MAX_AUTO_QUEUE_WAIT_MS: u64 = 12_000;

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

/// Distinct GGG Trade2 rate-limit policies (`trade-search-request-limit` vs `trade-fetch-request-limit`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RatePolicy {
    Search,
    Fetch,
}

impl RatePolicy {
    fn as_str(self) -> &'static str {
        match self {
            RatePolicy::Search => "search",
            RatePolicy::Fetch => "fetch",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ParsedRateRule {
    pub rule_name: String,
    pub max_hits: u32,
    pub window_secs: u64,
    pub used_hits: u32,
    pub active_penalty_secs: u64,
}

#[derive(Debug, Clone)]
struct SlidingWindowRule {
    rule_name: String,
    max_hits: u32,
    window_secs: u64,
    own_hits: VecDeque<Instant>,
    external_hits: u32,
    observed_at: Option<Instant>,
}

impl SlidingWindowRule {
    fn new(rule_name: &str, max_hits: u32, window_secs: u64) -> Self {
        Self {
            rule_name: rule_name.to_string(),
            max_hits: max_hits.max(1),
            window_secs: window_secs.max(1),
            own_hits: VecDeque::new(),
            external_hits: 0,
            observed_at: None,
        }
    }

    fn window_duration(&self) -> Duration {
        Duration::from_secs(self.window_secs).saturating_add(Duration::from_millis(500))
    }

    fn prune(&mut self, now: Instant) {
        let win = self.window_duration();
        while let Some(front) = self.own_hits.front() {
            if now.saturating_duration_since(*front) >= win {
                self.own_hits.pop_front();
            } else {
                break;
            }
        }
        if let Some(obs) = self.observed_at {
            if now.saturating_duration_since(obs) >= win {
                self.external_hits = 0;
                self.observed_at = None;
            }
        }
    }

    /// Compute the effective cap for this GGG rule window.
    /// - Never triggers a crippling 5-minute or 6-hour lockout on long windows (`30:300`, `600:21600`).
    /// - When `reserve_headroom` is enabled, reserves smart browser headroom (~20-25% on short/medium
    ///   windows, and 2-5 slots on long windows) while keeping PoE2 Nexus responsive like EE2/Sidekick.
    /// - When `reserve_headroom` is disabled, still keeps 1 safety slot below GGG's hard ban threshold
    ///   so we prevent triggering 60s..1800s HTTP 429 bans.
    fn effective_cap(&self, reserve_headroom: bool) -> u32 {
        if !reserve_headroom {
            return if self.max_hits >= 3 {
                self.max_hits - 1
            } else {
                self.max_hits.max(1)
            };
        }
        let reserve = if self.window_secs <= 15 {
            // Burst window (e.g. 5:10 search -> 4/10s; 12:4 fetch -> 9/4s)
            (self.max_hits / 4).max(1)
        } else if self.window_secs <= 120 {
            // Per-minute window (e.g. 15:60 search -> 12/60s, keeping 3/min free for browser)
            (self.max_hits / 4).max(2)
        } else {
            // Long sliding windows (e.g. 30:300 -> 27/5m; 600:21600 -> 595/6h)
            (self.max_hits / 10).clamp(2, 5)
        };
        self.max_hits.saturating_sub(reserve).max(1)
    }

    /// Returns required wait in milliseconds before sending another request under this window.
    fn required_wait_ms(&mut self, now: Instant, reserve_headroom: bool) -> u64 {
        self.prune(now);
        let cap = self.effective_cap(reserve_headroom) as usize;
        let own = self.own_hits.len();
        let ext = self.external_hits as usize;
        let total = own + ext;
        if total < cap {
            return 0;
        }

        // Must match `prune()` window duration exactly so a waking queued request never lands
        // in a dead zone between wait-expiry and prune-eviction and falls through to `observed_at`.
        let win_with_pad = self.window_duration();

        // 1) If our own sliding timestamps alone fill the cap, wait precisely until the needed oldest hit expires
        if own >= cap {
            let expire_idx = own - cap;
            if let Some(ts) = self.own_hits.get(expire_idx) {
                let elapsed = now.saturating_duration_since(*ts);
                let wait = win_with_pad.saturating_sub(elapsed).as_millis() as u64;
                if wait > 0 {
                    return wait;
                }
            }
            if ext == 0 {
                // `prune()` already kept this hit by sub-millisecond rounding; yield a tiny retry
                // instead of falling through to the `observed_at` external-hit fallback.
                return 50;
            }
        }

        // 2) Otherwise external hits (e.g. player's browser tab) pushed total >= cap.
        // For short/medium windows, wait for the earliest of own oldest hit or observed window expiry.
        // For long windows (> 60s), we don't know the exact age of browser hits, so use a gentle
        // short backoff instead of falsely locking out the user for 5 minutes or 6 hours!
        let mut candidate_ms = if let Some(obs) = self.observed_at {
            let elapsed = now.saturating_duration_since(obs);
            win_with_pad.saturating_sub(elapsed).as_millis() as u64
        } else {
            1500
        };
        if let Some(first_own) = self.own_hits.front() {
            let own_wait = win_with_pad
                .saturating_sub(now.saturating_duration_since(*first_own))
                .as_millis() as u64;
            if own_wait > 0 {
                candidate_ms = candidate_ms.min(own_wait);
            }
        }

        if self.window_secs > 60 {
            let hard_cap = self.max_hits.saturating_sub(1).max(1) as usize;
            let cap_ms = if total >= hard_cap { 10_000 } else { 4_000 };
            candidate_ms = candidate_ms.min(cap_ms);
        }

        candidate_ms.max(250)
    }
}

struct PolicyBucket {
    rules: Vec<SlidingWindowRule>,
    blocked_until: Option<Instant>,
    in_flight: u32,
}

impl PolicyBucket {
    fn new(defaults: &[(u32, u64)]) -> Self {
        Self {
            rules: defaults
                .iter()
                .map(|&(max_h, win_s)| SlidingWindowRule::new("ip", max_h, win_s))
                .collect(),
            blocked_until: None,
            in_flight: 0,
        }
    }

    fn prune(&mut self, now: Instant) {
        for r in &mut self.rules {
            r.prune(now);
        }
        if self.blocked_until.map(|u| now >= u).unwrap_or(false) {
            self.blocked_until = None;
        }
    }

    fn record_block_secs(&mut self, secs: u64) {
        let clamped = secs.clamp(1, 3600);
        let until = Instant::now() + Duration::from_secs(clamped);
        self.blocked_until = Some(match self.blocked_until {
            Some(prev) if prev > until => prev,
            _ => until,
        });
    }

    /// Returns `Ok(())` if a request can be sent right now, or `Err((wait_ms, hard_server_block))`.
    fn check_wait_ms(&mut self, reserve_headroom: bool) -> Result<(), (u64, bool)> {
        let now = Instant::now();
        self.prune(now);
        if let Some(until) = self.blocked_until {
            if until > now {
                let wait_ms = until.saturating_duration_since(now).as_millis() as u64;
                return Err((wait_ms.max(250), true));
            }
        }
        let mut max_wait_ms = 0u64;
        for r in &mut self.rules {
            let w = r.required_wait_ms(now, reserve_headroom);
            if w > max_wait_ms {
                max_wait_ms = w;
            }
        }
        if max_wait_ms > 0 {
            Err((max_wait_ms, false))
        } else {
            Ok(())
        }
    }

    fn record_sent(&mut self) {
        let now = Instant::now();
        self.prune(now);
        for r in &mut self.rules {
            r.own_hits.push_back(now);
        }
        self.in_flight = self.in_flight.saturating_add(1);
    }

    fn finish_in_flight(&mut self) {
        self.in_flight = self.in_flight.saturating_sub(1);
    }

    fn update_from_parsed(&mut self, parsed: &[ParsedRateRule]) {
        if parsed.is_empty() {
            return;
        }
        let now = Instant::now();
        self.prune(now);

        // Preserve any tracked own_hits when syncing live GGG server rules
        let fallback_own: VecDeque<Instant> = self
            .rules
            .iter()
            .max_by_key(|r| r.own_hits.len())
            .map(|r| r.own_hits.clone())
            .unwrap_or_default();

        // Keep reservations for other concurrent in-flight requests whose responses haven't arrived yet!
        let other_in_flight = self.in_flight.saturating_sub(1) as usize;

        let mut next_rules = Vec::with_capacity(parsed.len());
        for p in parsed {
            if p.active_penalty_secs > 0 {
                self.record_block_secs(p.active_penalty_secs);
            }
            let mut existing_own = self
                .rules
                .iter()
                .find(|r| r.rule_name == p.rule_name && r.window_secs == p.window_secs)
                .map(|r| r.own_hits.clone())
                .unwrap_or_else(|| fallback_own.clone());

            let win = Duration::from_secs(p.window_secs.max(1))
                .saturating_add(Duration::from_millis(500));
            while let Some(front) = existing_own.front() {
                if now.saturating_duration_since(*front) >= win {
                    existing_own.pop_front();
                } else {
                    break;
                }
            }
            // Only trim oldest local hits above `server_used + other_in_flight` so an older
            // response never erases a concurrent request's fresh slot reservation.
            let min_expected_own = (p.used_hits as usize).saturating_add(other_in_flight);
            while existing_own.len() > min_expected_own {
                existing_own.pop_front();
            }
            let external_hits = p.used_hits.saturating_sub(existing_own.len() as u32);
            next_rules.push(SlidingWindowRule {
                rule_name: p.rule_name.clone(),
                max_hits: p.max_hits.max(1),
                window_secs: p.window_secs.max(1),
                own_hits: existing_own,
                external_hits,
                observed_at: Some(now),
            });
        }
        self.rules = next_rules;
    }
}

/// Dual-policy sliding-window rate limiter matching GGG's independent
/// `trade-search-request-limit` and `trade-fetch-request-limit` policies.
/// Tracks exact per-request timestamps so short waits queue smoothly in seconds
/// instead of falsely locking out the player for 5 minutes or 6 hours.
pub struct Trade2RateBudget {
    search: PolicyBucket,
    fetch: PolicyBucket,
}

impl Trade2RateBudget {
    pub fn new() -> Self {
        Self {
            // Conservative cold-start defaults overwritten immediately by GGG's live headers
            search: PolicyBucket::new(&[(5, 10), (15, 60)]),
            fetch: PolicyBucket::new(&[(12, 4), (16, 12)]),
        }
    }

    fn bucket_mut(&mut self, policy: RatePolicy) -> &mut PolicyBucket {
        match policy {
            RatePolicy::Search => &mut self.search,
            RatePolicy::Fetch => &mut self.fetch,
        }
    }

    /// Records a server-mandated cooldown (e.g. HTTP 429 Retry-After or state penalty seconds).
    pub fn record_policy_block_secs(&mut self, policy: RatePolicy, secs: u64) {
        self.bucket_mut(policy).record_block_secs(secs);
    }

    /// Checks whether a request under `policy` can proceed immediately, returning `Err((wait_ms, hard_block))` otherwise.
    pub fn check_policy_wait_ms(
        &mut self,
        policy: RatePolicy,
        reserve_headroom: bool,
    ) -> Result<(), (u64, bool)> {
        self.bucket_mut(policy).check_wait_ms(reserve_headroom)
    }

    /// Atomically checks AND reserves a request slot under `policy` if immediately available.
    pub fn try_reserve_slot(
        &mut self,
        policy: RatePolicy,
        reserve_headroom: bool,
    ) -> Result<(), (u64, bool)> {
        let bucket = self.bucket_mut(policy);
        bucket.check_wait_ms(reserve_headroom)?;
        bucket.record_sent();
        Ok(())
    }

    pub fn finish_in_flight(&mut self, policy: RatePolicy) {
        self.bucket_mut(policy).finish_in_flight();
    }

    pub fn update_from_headers(&mut self, policy: RatePolicy, headers: &HeaderMap) {
        let rules = parse_all_rate_limit_rules(headers);
        if !rules.is_empty() {
            self.bucket_mut(policy).update_from_parsed(&rules);
        }
    }

    #[cfg(test)]
    pub fn check_budget(&mut self, respect_half: bool) -> Result<(), u64> {
        self.check_policy_wait_ms(RatePolicy::Search, respect_half)
            .map_err(|(ms, _)| ms.div_ceil(1000).max(1))
    }

    #[cfg(test)]
    pub fn update_from_snapshot(&mut self, snap: &RateLimitSnapshot) {
        let mut parsed = Vec::new();
        for (r_part, s_part) in snap.rule.split(',').zip(snap.state.split(',')) {
            let r_nums: Vec<i64> = r_part
                .split(':')
                .filter_map(|x| x.trim().parse().ok())
                .collect();
            let s_nums: Vec<i64> = s_part
                .split(':')
                .filter_map(|x| x.trim().parse().ok())
                .collect();
            if r_nums.len() >= 2 && !s_nums.is_empty() {
                parsed.push(ParsedRateRule {
                    rule_name: "ip".to_string(),
                    max_hits: r_nums[0].max(1) as u32,
                    window_secs: r_nums[1].max(1) as u64,
                    used_hits: s_nums[0].max(0) as u32,
                    active_penalty_secs: s_nums.get(2).copied().unwrap_or(0).max(0) as u64,
                });
            }
        }
        self.search.update_from_parsed(&parsed);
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

#[derive(Debug, Default, PartialEq)]
struct ListingMods {
    implicit: Vec<String>,
    explicit: Vec<String>,
    enchant: Vec<String>,
    fractured: Vec<String>,
    desecrated: Vec<String>,
    veiled: Vec<String>,
    rune: Vec<String>,
    forgemarked: bool,
    #[cfg_attr(not(test), allow(dead_code))]
    breach: bool,
}

fn mod_entry_has_flag(entry: &Value, flag_names: &[&str]) -> bool {
    match entry.get("flags") {
        Some(Value::Object(map)) => map.iter().any(|(k, v)| {
            v.as_bool() == Some(true)
                && flag_names.iter().any(|name| k.eq_ignore_ascii_case(name))
        }),
        Some(Value::Array(arr)) => arr.iter().filter_map(|v| v.as_str()).any(|s| {
            let trimmed = s.trim();
            flag_names
                .iter()
                .any(|name| trimmed.eq_ignore_ascii_case(name))
        }),
        _ => false,
    }
}

fn parse_frame_type_value(v: &Value) -> Option<u64> {
    if let Some(n) = v.as_u64() {
        return Some(n);
    }
    if let Some(s) = v.as_str() {
        let trimmed = s.trim();
        if let Ok(n) = trimmed.parse::<u64>() {
            return Some(n);
        }
        return match trimmed.to_ascii_lowercase().as_str() {
            "normal" => Some(0),
            "magic" => Some(1),
            "rare" => Some(2),
            "unique" => Some(3),
            "gem" => Some(4),
            "currency" => Some(5),
            "divination" | "divinationcard" | "divination_card" => Some(6),
            "quest" => Some(7),
            "prophecy" | "omen" => Some(8),
            "foil" | "relic" => Some(9),
            "necropolis" => Some(10),
            _ => None,
        };
    }
    None
}

/// Reads PoE2 1.0.0 `frameTypeId` with fallback to deprecated `frameType`.
fn item_frame_type_id(item: Option<&Value>) -> Option<u64> {
    let it = item?;
    it.get("frameTypeId")
        .and_then(parse_frame_type_value)
        .or_else(|| it.get("frameType").and_then(parse_frame_type_value))
}

fn item_rarity_from_frame_type(item: Option<&Value>) -> &'static str {
    match item_frame_type_id(item) {
        Some(0) => "Normal",
        Some(1) => "Magic",
        Some(2) => "Rare",
        Some(3 | 9 | 10) => "Unique",
        _ => "Rare",
    }
}

/// Reads the mod lines of a Trade2 item. Each mod is an object holding its text in `description`,
/// its kind in `domain`, and optional PoE2 1.0.0 metadata in `flags`: fractured, desecrated, and
/// veiled mods may appear in dedicated arrays or inside `explicitMods`. Plain strings in one array
/// per kind (legacy format) are still accepted.
fn collect_listing_mods(item: Option<&Value>) -> ListingMods {
    let mut out = ListingMods::default();
    if let Some(it) = item {
        if it.get("forgemarked").and_then(|v| v.as_bool()).unwrap_or(false)
            || it.get("forgemark").and_then(|v| v.as_bool()).unwrap_or(false)
        {
            out.forgemarked = true;
        }
        if it.get("breach").and_then(|v| v.as_bool()).unwrap_or(false) {
            out.breach = true;
        }
    }
    for (field, field_domain) in [
        ("implicitMods", "implicit"),
        ("explicitMods", "explicit"),
        ("enchantMods", "enchant"),
        ("fracturedMods", "fractured"),
        ("desecratedMods", "desecrated"),
        ("veiledMods", "veiled"),
        ("runeMods", "rune"),
    ] {
        let Some(entries) = item.and_then(|i| i.get(field)).and_then(|v| v.as_array()) else {
            continue;
        };
        for entry in entries.iter().take(16) {
            let domain = entry
                .get("domain")
                .and_then(|d| d.as_str())
                .map(|s| s.trim().to_ascii_lowercase());
            if mod_entry_has_flag(entry, &["forgemark", "forgemarked"])
                || matches!(domain.as_deref(), Some("forgemark" | "forgemarked"))
            {
                out.forgemarked = true;
            }
            if mod_entry_has_flag(entry, &["breach"])
                || matches!(domain.as_deref(), Some("breach"))
            {
                out.breach = true;
            }
            let text = entry
                .as_str()
                .or_else(|| entry.get("description").and_then(|d| d.as_str()));
            let Some(text) = text.map(str::trim).filter(|t| !t.is_empty()) else {
                continue;
            };
            let bucket = if matches!(domain.as_deref(), Some("fractured"))
                || mod_entry_has_flag(entry, &["fractured"])
            {
                "fractured"
            } else if matches!(domain.as_deref(), Some("desecrated"))
                || mod_entry_has_flag(entry, &["desecrated"])
            {
                "desecrated"
            } else if matches!(domain.as_deref(), Some("veiled"))
                || mod_entry_has_flag(entry, &["veiled"])
            {
                "veiled"
            } else {
                field_domain
            };
            let list = match bucket {
                "implicit" => &mut out.implicit,
                "enchant" => &mut out.enchant,
                "fractured" => &mut out.fractured,
                "desecrated" => &mut out.desecrated,
                "veiled" => &mut out.veiled,
                "rune" => &mut out.rune,
                _ => &mut out.explicit,
            };
            list.push(text.to_string());
        }
    }
    out
}

fn normalize_trade2_listing_entry(entry: &Value) -> Option<Value> {
    let listing = entry.get("listing")?;
    let price = listing.get("price")?;
    let amount = price.get("amount")?.as_f64()?;
    if !amount.is_finite() || amount <= 0.0 {
        return None;
    }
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
    let online_val = account_obj.and_then(|a| a.get("online"));
    let is_online_obj = online_val.map(|o| !o.is_null()).unwrap_or(false);
    let online_status = online_val
        .and_then(|o| o.get("status"))
        .and_then(|s| s.as_str())
        .unwrap_or("");
    let seller_status = if is_instant {
        "securable"
    } else if !is_online_obj {
        "offline"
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
    let base_type = item
        .and_then(|i| i.get("baseType"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(type_line);
    let item_name = if !name.is_empty() && !type_line.is_empty() {
        format!("{name} {type_line}")
    } else if !type_line.is_empty() {
        type_line.to_string()
    } else {
        name.to_string()
    };
    let rarity = item_rarity_from_frame_type(item);
    let mods = collect_listing_mods(item);
    let sockets_count = item
        .and_then(|i| i.get("sockets"))
        .and_then(|v| v.as_array())
        .map(|a| a.len() as u64)
        .filter(|&n| n > 0);
    let granted_skills: Vec<String> = item
        .and_then(|i| i.get("grantedSkills"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(4)
                .filter_map(|gs| {
                    let val = gs
                        .get("values")
                        .and_then(|v| v.as_array())
                        .and_then(|va| va.first())
                        .and_then(|pair| pair.as_array())
                        .and_then(|pa| pa.first())
                        .and_then(|s| s.as_str())?;
                    let clean = strip_poe_brackets(val);
                    if clean.is_empty() {
                        None
                    } else {
                        Some(format!("Grants Skill: {clean}"))
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let properties: Vec<Value> = item
        .and_then(|i| i.get("properties"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| {
                    let raw_name = p.get("name")?.as_str()?.trim();
                    let canonical_name = canonicalize_trade2_property_name(raw_name)?;
                    let vals: Vec<String> = p
                        .get("values")
                        .and_then(|v| v.as_array())
                        .map(|va| {
                            va.iter()
                                .filter_map(|pair| {
                                    pair.as_array()
                                        .and_then(|pa| pa.first())
                                        .and_then(|s| s.as_str())
                                        .map(|s| s.trim().to_string())
                                })
                                .filter(|s| !s.is_empty())
                                .collect()
                        })
                        .unwrap_or_default();
                    if vals.is_empty() {
                        return None;
                    }
                    Some(serde_json::json!({
                        "name": canonical_name,
                        "value": vals.join(", "),
                    }))
                })
                .take(14)
                .collect()
        })
        .unwrap_or_default();

    let mut obj = serde_json::json!({
        "id": entry.get("id").and_then(|v| v.as_str()).unwrap_or(""),
        "amount": amount,
        "currency": currency,
        "account": account,
        "indexedAt": indexed_at,
        "itemName": item_name,
        "baseType": base_type,
        "rarity": rarity,
        "itemLevel": item.and_then(|i| i.get("ilvl")).and_then(|v| v.as_u64()),
        "corrupted": item.and_then(|i| i.get("corrupted")).and_then(|v| v.as_bool()).unwrap_or(false),
        "isInstantBuyout": is_instant,
        "fee": fee,
        "whisper": whisper,
        "sellerStatus": seller_status,
    });
    if let Some(m) = obj.as_object_mut() {
        if mods.forgemarked {
            m.insert("forgemarked".to_string(), Value::Bool(true));
        }
        if let Some(sc) = sockets_count {
            m.insert("sockets".to_string(), Value::from(sc));
        }
        if !granted_skills.is_empty() {
            m.insert("grantedSkills".to_string(), serde_json::json!(granted_skills));
        }
        if !properties.is_empty() {
            m.insert("properties".to_string(), Value::Array(properties));
        }
        if !mods.implicit.is_empty() {
            m.insert("implicitMods".to_string(), serde_json::json!(mods.implicit));
        }
        if !mods.explicit.is_empty() {
            m.insert("explicitMods".to_string(), serde_json::json!(mods.explicit));
        }
        if !mods.enchant.is_empty() {
            m.insert("enchantMods".to_string(), serde_json::json!(mods.enchant));
        }
        if !mods.fractured.is_empty() {
            m.insert("fracturedMods".to_string(), serde_json::json!(mods.fractured));
        }
        if !mods.desecrated.is_empty() {
            m.insert("desecratedMods".to_string(), serde_json::json!(mods.desecrated));
        }
        if !mods.veiled.is_empty() {
            m.insert("veiledMods".to_string(), serde_json::json!(mods.veiled));
        }
        if !mods.rune.is_empty() {
            m.insert("runeMods".to_string(), serde_json::json!(mods.rune));
        }
    }
    Some(obj)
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

pub fn is_poe2_running_window_class(class_name: &str) -> bool {
    class_name.eq_ignore_ascii_case("poewindowclass")
}

/// Strictly matches a genuine Path of Exile 2 client window:
/// - Requires Win32 class `POEWindowClass` (immune to Chrome/Firefox/Explorer tabs mentioning "Path of Exile 2"!)
/// - Explicitly excludes Path of Exile 1 (which shares `POEWindowClass` with exact title `"Path of Exile"`).
pub fn matches_poe_window_title_or_class(title: &str, class_name: &str) -> bool {
    if !is_poe2_running_window_class(class_name) {
        return false;
    }
    let tl = title.trim().to_ascii_lowercase();
    tl != "path of exile"
}

#[cfg(target_os = "windows")]
const POE_WINDOW_CLASS_W: [u16; 15] = [
    b'P' as u16,
    b'O' as u16,
    b'E' as u16,
    b'W' as u16,
    b'i' as u16,
    b'n' as u16,
    b'd' as u16,
    b'o' as u16,
    b'w' as u16,
    b'C' as u16,
    b'l' as u16,
    b'a' as u16,
    b's' as u16,
    b's' as u16,
    0,
];

/// Finds the active Path of Exile 2 top-level HWND by enumerating all `POEWindowClass` windows
/// via `FindWindowExW` and excluding Path of Exile 1 (`"Path of Exile"`).
#[cfg(target_os = "windows")]
fn find_poe2_window_hwnd() -> windows_sys::Win32::Foundation::HWND {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetWindowTextW};
    unsafe {
        let mut prev = std::ptr::null_mut();
        for _ in 0..32 {
            let hwnd = FindWindowExW(
                std::ptr::null_mut(),
                prev,
                POE_WINDOW_CLASS_W.as_ptr(),
                std::ptr::null(),
            );
            if hwnd.is_null() {
                break;
            }
            let mut title_buf = [0u16; 128];
            let tlen = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            let title = if tlen > 0 {
                String::from_utf16_lossy(&title_buf[..tlen as usize])
            } else {
                String::new()
            };
            if matches_poe_window_title_or_class(&title, "POEWindowClass") {
                return hwnd;
            }
            prev = hwnd;
        }
    }
    std::ptr::null_mut()
}

/// Returns true if a Path of Exile 2 client window currently exists on Windows (excluding PoE1 and browsers).
/// Read-only Win32 `FindWindowExW` lookup (< 50 µs): zero process/memory inspection, zero AV heuristics.
pub fn is_poe2_game_running() -> bool {
    #[cfg(target_os = "windows")]
    {
        !find_poe2_window_hwnd().is_null()
    }
    #[cfg(not(target_os = "windows"))]
    {
        true
    }
}

/// Returns the screen bounding rectangle `(left, top, right, bottom)` of the PoE2 window if running,
/// so Toast notifications can appear on the exact monitor where the user is playing PoE2.
pub fn get_poe2_window_rect() -> Option<(i32, i32, i32, i32)> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let hwnd = find_poe2_window_hwnd();
        if hwnd.is_null() {
            return None;
        }
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let ok = unsafe { GetWindowRect(hwnd, &mut rect) };
        if ok != 0 && rect.right > rect.left && rect.bottom > rect.top {
            Some((rect.left, rect.top, rect.right, rect.bottom))
        } else {
            None
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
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
            CountClipboardFormats, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        };
        use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

        const CF_UNICODETEXT: u32 = 13;

        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                // Distinguish truly empty clipboard from non-text (screenshots, files) so Ctrl+E never wipes images!
                if CountClipboardFormats() > 0 {
                    return Err("Clipboard contains non-text data".to_string());
                }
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
            if raw_size == 0 {
                return Ok(String::new());
            }
            if raw_size > MAX_CLIPBOARD_BYTES * 2 {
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClipboardCaptureOutcome {
    Captured(String),
    NonTextSkipped,
    EmptyOrNotItem,
}

/// Parses the non-modifier trigger key VK code(s) from a configured shortcut (e.g. `"Ctrl+Q"` -> `0x51`)
/// so `send_item_copy_keystroke` dynamically releases the actual user hotkey instead of hardcoded `E`/`D`.
pub fn parse_hotkey_trigger_vk(hotkey: &str) -> Option<u16> {
    let key = hotkey
        .split('+')
        .next_back()?
        .trim()
        .to_ascii_uppercase();
    if key.len() == 1 {
        let b = key.as_bytes()[0];
        if b.is_ascii_alphanumeric() {
            return Some(b as u16);
        }
    }
    if let Some(num) = key.strip_prefix('F') {
        if let Ok(n) = num.parse::<u16>() {
            if (1..=24).contains(&n) {
                return Some(0x6F + n); // VK_F1 = 0x70
            }
        }
    }
    match key.as_str() {
        "SPACE" => Some(0x20),
        "TAB" => Some(0x09),
        "BACKQUOTE" | "`" => Some(0xC0),
        _ => None,
    }
}

/// Send a single read-only `Ctrl+Alt+C` keystroke to PoE2 via Win32 SendInput.
/// Dynamically releases the actual configured trigger key so custom hotkeys work cleanly without stuck keys.
#[cfg(target_os = "windows")]
fn send_item_copy_keystroke(trigger_vk: Option<u16>) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_C, VK_CONTROL,
        VK_D, VK_E, VK_LMENU, VK_LSHIFT, VK_MENU, VK_RMENU, VK_RSHIFT, VK_SHIFT,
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

    // 1) Release the actual trigger key (plus Alt/Shift variants) so PoE2 receives clean keystroke
    let mut release_triggers = Vec::with_capacity(8);
    if let Some(vk) = trigger_vk {
        release_triggers.push(kb_input(vk, true));
    } else {
        release_triggers.push(kb_input(VK_E, true));
        release_triggers.push(kb_input(VK_D, true));
    }
    release_triggers.push(kb_input(VK_LMENU, true));
    release_triggers.push(kb_input(VK_RMENU, true));
    release_triggers.push(kb_input(VK_MENU, true));
    release_triggers.push(kb_input(VK_LSHIFT, true));
    release_triggers.push(kb_input(VK_RSHIFT, true));
    release_triggers.push(kb_input(VK_SHIFT, true));
    unsafe {
        SendInput(
            release_triggers.len() as u32,
            release_triggers.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        );
    }

    std::thread::sleep(std::time::Duration::from_millis(5));

    // 2) Tap Ctrl+Alt+C (advanced mod tiers + roll ranges)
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
}

#[cfg(not(target_os = "windows"))]
fn send_item_copy_keystroke(_trigger_vk: Option<u16>) {}

#[cfg(target_os = "windows")]
fn clipboard_seq_num() -> u32 {
    unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() }
}

#[cfg(not(target_os = "windows"))]
fn clipboard_seq_num() -> u32 {
    0
}

struct CaptureInFlightGuard;

impl Drop for CaptureInFlightGuard {
    fn drop(&mut self) {
        CAPTURE_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

/// Lock-free PoE2 item capture:
/// - Single-flight protected so rapid hotkey repeats never collide on Windows clipboard.
/// - Polls lock-free `GetClipboardSequenceNumber()` instead of hammering `OpenClipboard()` while PoE2 writes!
/// - Dynamically releases the actual configured hotkey trigger key.
/// - Explicitly reports `NonTextSkipped` when clipboard holds a screenshot/image so UI can inform the user.
pub async fn capture_poe2_item_clipboard_for_hotkey(
    hotkey: &str,
) -> Result<ClipboardCaptureOutcome, String> {
    if CAPTURE_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(ClipboardCaptureOutcome::EmptyOrNotItem);
    }
    let in_flight = CaptureInFlightGuard;
    let trigger_vk = parse_hotkey_trigger_vk(hotkey);

    tokio::task::spawn_blocking(move || {
        // Keep guard inside spawn_blocking so async cancellation never releases CAPTURE_IN_FLIGHT early
        let _in_flight = in_flight;
        let in_game = is_poe2_foreground();
        let prev_res = read_clipboard_text();
        let prev = prev_res.as_ref().ok().cloned();

        if !in_game {
            if let Some(ref p) = prev {
                if is_poe2_item_text(p) {
                    return Ok(ClipboardCaptureOutcome::Captured(p.clone()));
                }
            }
            return Ok(ClipboardCaptureOutcome::EmptyOrNotItem);
        }
        // Refuse to overwrite non-text (screenshots/images) or >64KB clipboard contents that cannot be restored safely
        if prev_res.is_err() {
            return Ok(ClipboardCaptureOutcome::NonTextSkipped);
        }
        let prev_str = prev.unwrap_or_default();

        let _ = write_clipboard_text(CAPTURE_SENTINEL);
        let mut last_seq = clipboard_seq_num();
        // GGG allows one in-game action per key press: send exactly one copy and never retry with
        // a second keystroke. Ctrl+Alt+C captures full Prefix/Suffix + Tiers + Roll ranges.
        send_item_copy_keystroke(trigger_vk);

        let mut captured: Option<String> = None;
        for _ in 0..56 {
            std::thread::sleep(std::time::Duration::from_millis(6));
            let cur_seq = clipboard_seq_num();
            if cur_seq != last_seq {
                last_seq = cur_seq;
                if let Ok(cur) = read_clipboard_text() {
                    if cur != CAPTURE_SENTINEL && is_poe2_item_text(&cur) {
                        captured = Some(cur);
                        break;
                    }
                }
            }
        }

        // Restore user's previous clipboard synchronously before releasing single-flight guard
        if prev_str != CAPTURE_SENTINEL && (!is_poe2_item_text(&prev_str) || captured.is_none()) {
            let _ = write_clipboard_text(&prev_str);
        } else if captured.is_none() {
            let _ = write_clipboard_text("");
        }

        Ok(match captured {
            Some(c) => ClipboardCaptureOutcome::Captured(c),
            None => ClipboardCaptureOutcome::EmptyOrNotItem,
        })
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

struct StatsInFlightGuard(String);

impl Drop for StatsInFlightGuard {
    fn drop(&mut self) {
        let map = STATS_IN_FLIGHT.get_or_init(|| Mutex::new(HashSet::new()));
        let mut set = map.lock().unwrap_or_else(|e| e.into_inner());
        set.remove(&self.0);
        drop(set);
        STATS_NOTIFY.get_or_init(Notify::new).notify_waiters();
    }
}

fn is_stats_cache_fresh(fetched_ts: i64) -> bool {
    let age = Utc::now().timestamp() - fetched_ts;
    (0..86400).contains(&age)
}

async fn read_cached_trade2_stats_async(
    db_mutex: &Mutex<Connection>,
    cache_key: &str,
) -> (Option<Value>, bool) {
    // 1) Fast <1ms in-memory cache (avoids holding SQLite mutex or re-parsing 1.5 MB JSON across windows!)
    let mem = STATS_MEM_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = mem.lock() {
        if let Some((fetched_ts, val)) = guard.get(cache_key) {
            return (Some(val.clone()), is_stats_cache_fresh(*fetched_ts));
        }
    }

    // 2) Read raw string from SQLite and immediately drop DB lock BEFORE offloading multi-MB JSON parse
    let raw_opt = if let Ok(conn) = db_mutex.lock() {
        db::get_kv(&conn, cache_key).ok().flatten()
    } else {
        None
    };

    if let Some(cached) = raw_opt {
        if let Ok(Ok(val)) =
            tokio::task::spawn_blocking(move || serde_json::from_str::<Value>(&cached)).await
        {
            let has_entries = val
                .get("entries")
                .and_then(|v| v.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if has_entries {
                let fetched_ts = val
                    .get("fetchedAtTs")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let fresh = is_stats_cache_fresh(fetched_ts);
                if let Ok(mut guard) = mem.lock() {
                    guard.insert(cache_key.to_string(), (fetched_ts, val.clone()));
                }
                return (Some(val), fresh);
            }
        }
    }
    (None, false)
}

pub async fn load_or_fetch_trade2_stats(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    locale: &str,
    force_refresh: bool,
) -> Result<Value, String> {
    let (raw_lang, _) = trade2_host_for_locale(Some(locale));
    // `ko` routes to the EN Trade2 stats host (`www.pathofexile.com`); alias to `en` so we never
    // download or store a duplicate 1.5 MB dictionary under `trade2_stats_ko_v1`.
    let lang = if raw_lang == "ko" { "en" } else { raw_lang };
    let cache_key = format!("trade2_stats_{lang}_v1");

    let (mut stale_cached_val, is_fresh) = read_cached_trade2_stats_async(db_mutex, &cache_key).await;
    if !force_refresh && is_fresh {
        if let Some(val) = stale_cached_val {
            return Ok(val);
        }
    }

    // Event-driven single-flight deduplication per locale with bounded wait deadline
    let in_flight_set = STATS_IN_FLIGHT.get_or_init(|| Mutex::new(HashSet::new()));
    let notify = STATS_NOTIFY.get_or_init(Notify::new);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    let mut waited = false;
    let guard = loop {
        let notified = notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        let acquired = {
            let mut set = in_flight_set.lock().unwrap_or_else(|e| e.into_inner());
            set.insert(lang.to_string())
        };
        if acquired {
            break StatsInFlightGuard(lang.to_string());
        }
        if !force_refresh {
            let (peer_val, peer_fresh) = read_cached_trade2_stats_async(db_mutex, &cache_key).await;
            if peer_fresh {
                if let Some(val) = peer_val {
                    return Ok(val);
                }
            }
        }
        let now = tokio::time::Instant::now();
        if now >= deadline {
            if let Some(stale) = stale_cached_val {
                return Ok(stale);
            }
            return Err(format!("Timed out waiting for Trade2 stats ({lang}) download"));
        }
        waited = true;
        let _ = tokio::time::timeout(deadline.saturating_duration_since(now), notified).await;
    };
    if waited && !force_refresh {
        let (peer_val, peer_fresh) = read_cached_trade2_stats_async(db_mutex, &cache_key).await;
        if peer_fresh {
            if let Some(val) = peer_val {
                drop(guard);
                return Ok(val);
            }
        }
        if peer_val.is_some() {
            stale_cached_val = peer_val;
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
            Ok(resp) => {
                let code = resp.status().as_u16();
                if resp.status().is_success() {
                    match ggg::read_bounded_bytes(resp, MAX_STATS_BYTES).await {
                        Ok(buf) if !buf.is_empty() => {
                            bytes_opt = Some(buf);
                            break;
                        }
                        Ok(_) => {
                            last_err = format!("Trade2 stats ({lang}) returned empty body");
                        }
                        Err(e) => {
                            last_err = format!("Failed reading Trade2 stats ({lang}): {e}");
                        }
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

    let fetched_ts = Utc::now().timestamp();
    let payload = serde_json::json!({
        "locale": lang,
        "fetchedAtTs": fetched_ts,
        "count": compacted.len(),
        "entries": compacted
    });

    let mem = STATS_MEM_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = mem.lock() {
        guard.insert(cache_key.clone(), (fetched_ts, payload.clone()));
    }

    let payload_for_ser = payload.clone();
    if let Ok(Ok(raw)) = tokio::task::spawn_blocking(move || serde_json::to_string(&payload_for_ser)).await {
        if let Ok(conn) = db_mutex.lock() {
            let _ = db::set_kv(&conn, &cache_key, &raw);
        }
    }

    Ok(payload)
}

// ============================================================
// GGG Trade2 Rate Limit Header Parser + Live Search/Fetch
// ============================================================

/// Parse all active GGG rate-limit rule buckets listed in `X-Rate-Limit-Rules` (defaulting to `Ip`).
/// Supports `Ip`, `Account`, `Client`, etc., returning each `(max_hits, window_secs, penalty_secs, used_hits, active_penalty)`.
pub fn parse_all_rate_limit_rules(headers: &HeaderMap) -> Vec<ParsedRateRule> {
    let rule_names: Vec<String> = headers
        .get("x-rate-limit-rules")
        .and_then(|v| v.to_str().ok())
        .map(|s| {
            s.split(',')
                .map(|p| p.trim().to_ascii_lowercase())
                .filter(|p| !p.is_empty())
                .collect::<Vec<_>>()
        })
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| vec!["ip".to_string()]);

    let mut out = Vec::new();
    for rule_name in rule_names {
        let limit_hdr = format!("x-rate-limit-{rule_name}");
        let state_hdr = format!("x-rate-limit-{rule_name}-state");
        let Some(rule_str) = headers.get(&limit_hdr).and_then(|v| v.to_str().ok()) else {
            continue;
        };
        let Some(state_str) = headers.get(&state_hdr).and_then(|v| v.to_str().ok()) else {
            continue;
        };
        for (r_part, s_part) in rule_str.split(',').zip(state_str.split(',')) {
            let r_nums: Vec<i64> = r_part
                .split(':')
                .filter_map(|x| x.trim().parse().ok())
                .collect();
            let s_nums: Vec<i64> = s_part
                .split(':')
                .filter_map(|x| x.trim().parse().ok())
                .collect();
            if r_nums.len() >= 2 && !s_nums.is_empty() {
                out.push(ParsedRateRule {
                    rule_name: rule_name.clone(),
                    max_hits: r_nums[0].max(1) as u32,
                    window_secs: r_nums[1].max(1) as u64,
                    used_hits: s_nums[0].max(0) as u32,
                    active_penalty_secs: s_nums.get(2).copied().unwrap_or(0).max(0) as u64,
                });
            }
        }
    }
    out
}

/// Parse GGG `X-Rate-Limit-Ip: 5:10:60,15:60:300` & `X-Rate-Limit-Ip-State: 1:10:0,2:60:0`
/// (and any additional rules listed in `X-Rate-Limit-Rules`) into the tightest remaining snapshot.
pub fn parse_rate_limit_headers(headers: &HeaderMap) -> Option<RateLimitSnapshot> {
    let parsed = parse_all_rate_limit_rules(headers);
    if parsed.is_empty() {
        return None;
    }

    let mut min_remaining = i64::MAX;
    let mut active_max = 0i64;
    let mut active_window = 0i64;
    let mut active_rule_name = String::from("ip");

    for r in &parsed {
        let rem = (r.max_hits as i64).saturating_sub(r.used_hits as i64).max(0);
        if rem < min_remaining {
            min_remaining = rem;
            active_max = r.max_hits as i64;
            active_window = r.window_secs as i64;
            active_rule_name = r.rule_name.clone();
        }
    }

    let rule = headers
        .get(format!("x-rate-limit-{active_rule_name}"))
        .or_else(|| headers.get("x-rate-limit-ip"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let state = headers
        .get(format!("x-rate-limit-{active_rule_name}-state"))
        .or_else(|| headers.get("x-rate-limit-ip-state"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    Some(RateLimitSnapshot {
        rule,
        state,
        remaining: min_remaining,
        max: active_max,
        window_sec: active_window,
    })
}

pub async fn fetch_trade2_leagues(
    client: &Client,
    worker_url: &str,
) -> Result<Value, String> {
    if let Ok(Some(base)) = ggg::validate_worker_url(worker_url) {
        let url = format!("{base}/api/leagues");
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                if let Ok(bytes) = ggg::read_bounded_bytes(resp, MAX_TRADE2_BYTES).await {
                    if let Ok(val) = serde_json::from_slice::<Value>(&bytes) {
                        return Ok(val);
                    }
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
    let body_bytes = ggg::read_bounded_bytes(resp, MAX_TRADE2_BYTES).await?;
    let body: Value = serde_json::from_slice(&body_bytes)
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
    let payload = serde_json::json!({
        "leagues": leagues
    });
    Ok(payload)
}

struct InFlightPolicyGuard<'a> {
    rate_budget: &'a Mutex<Trade2RateBudget>,
    policy: RatePolicy,
    active: bool,
}

impl<'a> InFlightPolicyGuard<'a> {
    fn new(rate_budget: &'a Mutex<Trade2RateBudget>, policy: RatePolicy) -> Self {
        Self {
            rate_budget,
            policy,
            active: true,
        }
    }

    fn release(mut self) {
        if self.active {
            self.active = false;
            let mut budget = self.rate_budget.lock().unwrap_or_else(|e| e.into_inner());
            budget.finish_in_flight(self.policy);
        }
    }
}

impl Drop for InFlightPolicyGuard<'_> {
    fn drop(&mut self) {
        if self.active {
            self.active = false;
            let mut budget = self.rate_budget.lock().unwrap_or_else(|e| e.into_inner());
            budget.finish_in_flight(self.policy);
        }
    }
}

async fn execute_trade2_search_post(
    client: &Client,
    search_url: &str,
    body_str: String,
    rate_budget: &Mutex<Trade2RateBudget>,
    in_flight_guard: InFlightPolicyGuard<'_>,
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
    {
        let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
        budget.update_from_headers(RatePolicy::Search, resp.headers());
    }
    in_flight_guard.release();
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let bytes = ggg::read_bounded_bytes(resp, MAX_TRADE2_BYTES)
        .await
        .map_err(|e| format!("Trade2 search read error: {e}"))?;

    Ok((status, rate_limit, retry_after, bytes))
}

/// Smoothly wait for a rate-limit slot (up to `TRADE2_MAX_AUTO_QUEUE_WAIT_MS` = 12s) with targeted
/// `"stage": "queued"` progress updates and instant cancellation whenever a newer request supersedes this one.
#[allow(clippy::too_many_arguments)]
async fn wait_for_policy_slot<'a>(
    app: &AppHandle,
    target_window: &str,
    rate_budget: &'a Mutex<Trade2RateBudget>,
    req_seq: &AtomicU64,
    my_seq: u64,
    req_id: Option<&str>,
    valid_league: &str,
    policy: RatePolicy,
    reserve_headroom: bool,
) -> Result<Option<InFlightPolicyGuard<'a>>, (u64, bool)> {
    let mut last_emitted_secs: Option<u64> = None;
    let queue_deadline = Instant::now() + Duration::from_millis(TRADE2_MAX_AUTO_QUEUE_WAIT_MS + 1500);

    loop {
        if req_seq.load(Ordering::SeqCst) != my_seq {
            return Ok(None);
        }

        let check = {
            let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
            budget.try_reserve_slot(policy, reserve_headroom)
        };

        match check {
            Ok(()) => return Ok(Some(InFlightPolicyGuard::new(rate_budget, policy))),
            Err((wait_ms, hard_block)) => {
                let wait_secs = wait_ms.div_ceil(1000).max(1);
                if wait_ms > TRADE2_MAX_AUTO_QUEUE_WAIT_MS || Instant::now() >= queue_deadline {
                    return Err((wait_secs, hard_block));
                }
                if last_emitted_secs != Some(wait_secs) {
                    last_emitted_secs = Some(wait_secs);
                    let _ = app.emit_to(
                        target_window,
                        "nexus://trade2-search-progress",
                        serde_json::json!({
                            "reqId": req_id,
                            "stage": "queued",
                            "league": valid_league,
                            "waitSecs": wait_secs,
                            "queuePolicy": policy.as_str(),
                        }),
                    );
                }
                let sleep_ms = wait_ms.clamp(40, 250);
                tokio::time::sleep(Duration::from_millis(sleep_ms)).await;
            }
        }
    }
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
async fn execute_trade2_search_with_retry<'a>(
    app: &AppHandle,
    target_window: &str,
    client: &Client,
    rate_budget: &'a Mutex<Trade2RateBudget>,
    req_seq: &AtomicU64,
    my_seq: u64,
    req_id: Option<&str>,
    valid_league: &str,
    primary_host: &'static str,
    allow_alt_host: bool,
    body_str: &str,
    reserve_headroom: bool,
    mut first_slot_guard: Option<InFlightPolicyGuard<'a>>,
) -> Result<ResilientSearchOutcome, String> {
    // Non-EN locale-agnostic queries fail over to `www.pathofexile.com` during regional 502 spikes,
    // while EN primary queries ALWAYS stay on `www.pathofexile.com` so EN users never receive French mods!
    let alt_host = TRADE2_HOST_EN;
    let backoff_ms: [u64; 1] = [750];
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

        // Account for every retry/fallback HTTP request through the sliding-window limiter so retries never trip 429!
        let slot_guard = if let Some(g) = first_slot_guard.take() {
            g
        } else {
            match wait_for_policy_slot(
                app,
                target_window,
                rate_budget,
                req_seq,
                my_seq,
                req_id,
                valid_league,
                RatePolicy::Search,
                reserve_headroom,
            )
            .await
            {
                Ok(Some(g)) => g,
                Ok(None) => {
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
                Err((wait_secs, _)) => {
                    return Err(format!(
                        "GGG Trade2 rate limit reached — retry after {wait_secs}s"
                    ));
                }
            }
        };

        let chosen_host = if attempt > 0 && allow_alt_host && primary_host != TRADE2_HOST_EN {
            alt_host
        } else {
            primary_host
        };
        let search_url = format!(
            "{chosen_host}/api/trade2/search/poe2/{}",
            urlencoding::encode(valid_league)
        );

        match execute_trade2_search_post(
            client,
            &search_url,
            body_str.to_string(),
            rate_budget,
            slot_guard,
        )
        .await
        {
            Ok((status, rate_limit, retry_after, bytes)) => {
                if is_transient_gateway_status(status) && attempt < TRADE2_SEARCH_MAX_RETRIES {
                    let next_attempt = attempt + 1;
                    let _ = app.emit_to(
                        target_window,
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
                    let _ = app.emit_to(
                        target_window,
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

fn strip_poe_brackets(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let after_open = &rest[open + 1..];
        if let Some(close) = after_open.find(']') {
            let inner = &after_open[..close];
            let display = inner.rsplit('|').next().unwrap_or(inner);
            out.push_str(display);
            rest = &after_open[close + 1..];
        } else {
            out.push('[');
            rest = after_open;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

/// Maps localized PoE2 Trade2 item property names (EN/FR/DE/ES/RU/PT) to canonical English names
/// so Upgrade Sniper & PoB2 listing evaluation preserve weapon DPS & armor defenses in every language!
pub fn canonicalize_trade2_property_name(raw_name: &str) -> Option<String> {
    let clean_name = strip_poe_brackets(raw_name.trim());
    let clean_low = clean_name
        .replace('’', "'")
        .trim_end_matches(':')
        .trim()
        .to_lowercase();

    if clean_low == "quality"
        || clean_low.starts_with("quality (")
        || clean_low == "qualité"
        || clean_low.starts_with("qualité (")
        || clean_low == "qualität"
        || clean_low.starts_with("qualität (")
        || clean_low == "calidad"
        || clean_low.starts_with("calidad (")
        || clean_low == "качество"
        || clean_low.starts_with("качество (")
        || clean_low == "qualidade"
        || clean_low.starts_with("qualidade (")
    {
        return Some(if let Some(paren_idx) = clean_name.find('(') {
            format!("Quality {}", &clean_name[paren_idx..])
        } else {
            "Quality".to_string()
        });
    }

    let mapped = match clean_low.as_str() {
        "armour" | "armure" | "rüstung" | "armadura" | "броня" => "Armour",
        "evasion rating"
        | "evasion"
        | "score d'évasion"
        | "évasion"
        | "ausweichwert"
        | "evasión"
        | "evasión de ataque"
        | "уклонение"
        | "evasão" => "Evasion Rating",
        "energy shield"
        | "bouclier d'énergie"
        | "energieschild"
        | "escudo de energía"
        | "энергетический щит"
        | "escudo de energia" => "Energy Shield",
        "block chance"
        | "chance to block"
        | "chances de blocage"
        | "blockchance"
        | "probabilidad de bloqueo"
        | "шанс блока"
        | "chance de bloqueio" => "Block chance",
        "physical damage"
        | "dégâts physiques"
        | "physischer schaden"
        | "daño físico"
        | "физический урон"
        | "dano físico" => "Physical Damage",
        "elemental damage"
        | "dégâts élémentaires"
        | "elementarschaden"
        | "daño elemental"
        | "урон от стихий"
        | "dano elemental" => "Elemental Damage",
        "fire damage"
        | "dégâts de feu"
        | "feuerschaden"
        | "daño de fuego"
        | "урон от огня"
        | "dano de fogo" => "Fire Damage",
        "cold damage"
        | "dégâts de froid"
        | "kälteschaden"
        | "daño de frío"
        | "урон от холода"
        | "dano de gelo" => "Cold Damage",
        "lightning damage"
        | "dégâts de foudre"
        | "blitzschaden"
        | "daño de rayo"
        | "урон от молнии"
        | "dano de raio" => "Lightning Damage",
        "chaos damage"
        | "dégâts du chaos"
        | "chaosschaden"
        | "daño de caos"
        | "урон хаосом"
        | "dano de caos" => "Chaos Damage",
        "critical hit chance"
        | "critical strike chance"
        | "chances de coup critique"
        | "kritische trefferchance"
        | "probabilidad de golpe crítico"
        | "шанс критического удара"
        | "chance de acerto crítico" => "Critical Hit Chance",
        "attacks per second"
        | "attaques par seconde"
        | "angriffe pro sekunde"
        | "ataques por segundo"
        | "атак в секунду" => "Attacks per Second",
        "spirit" | "esprit" | "wille" | "espíritu" | "дух" | "espírito" => "Spirit",
        "charm slots"
        | "emplacements de charme"
        | "talisman-plätze"
        | "ranuras de talismán"
        | "гнёзда оберегов"
        | "espaços de amuleto" => "Charm Slots",
        _ => return None,
    };
    Some(mapped.to_string())
}

#[allow(clippy::too_many_arguments)]
pub async fn query_trade2_price_check(
    app: &AppHandle,
    target_window: &str,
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
    let valid_league = ggg::validate_trade2_league(league)?;
    if !query_payload.is_object() {
        return Err("Trade2 query payload must be a JSON object".to_string());
    }
    let body_str = serde_json::to_string(&query_payload).map_err(|e| e.to_string())?;
    if body_str.len() > 24 * 1024 {
        return Err("Trade2 query payload exceeds 24 KB limit".to_string());
    }

    let (host_lang, host_base) = trade2_host_for_locale(search_locale);
    let cache_key = format!("{host_lang}::{valid_league}::{body_str}");

    // Increment sequence BEFORE cache lookup so a fast cached result immediately supersedes
    // any slower in-flight request from the same window (saving /fetch budget & stale UI updates!)
    let my_seq = req_seq.fetch_add(1, Ordering::SeqCst) + 1;

    // 1) Serve instant <1ms result from 180s TTL LRU cache (zero GGG rate-limit usage!)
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

    let t_start = Instant::now();

    // 1b) Acquire sliding-window /search slot (smoothly auto-queues waits <= 12s; falls back cleanly if > 12s!)
    let first_slot_guard = match wait_for_policy_slot(
        app,
        target_window,
        rate_budget,
        req_seq,
        my_seq,
        req_id,
        &valid_league,
        RatePolicy::Search,
        respect_half_rate_limit,
    )
    .await
    {
        Ok(Some(g)) => g,
        Ok(None) => {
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
                "retriesUsed": 0
            }));
        }
        Err((wait_secs, hard_block)) => {
            if let Ok(mut guard) = cache.lock() {
                if let Some(mut stale) = guard.get_stale(&cache_key) {
                    if let Some(obj) = stale.as_object_mut() {
                        obj.insert("cached".to_string(), Value::Bool(true));
                        obj.insert("staleFallback".to_string(), Value::Bool(true));
                        obj.insert("fallbackKind".to_string(), Value::String("rate_limit".to_string()));
                        obj.insert(
                            "fallbackNote".to_string(),
                            Value::String(format!(
                                "Trade2 rate-limit cooldown ({wait_secs}s) — showing recent cached prices"
                            )),
                        );
                    }
                    return Ok(stale);
                }
            }
            return if hard_block {
                Err(format!(
                    "GGG Trade2 rate limit active — retry in {wait_secs}s"
                ))
            } else {
                Err(format!(
                    "Trade2 browser rate headroom active — try again in {wait_secs}s"
                ))
            };
        }
    };

    let allow_alt_host = is_locale_agnostic_query(&query_payload);

    let outcome = match execute_trade2_search_with_retry(
        app,
        target_window,
        client,
        rate_budget,
        req_seq,
        my_seq,
        req_id,
        &valid_league,
        host_base,
        allow_alt_host,
        &body_str,
        respect_half_rate_limit,
        Some(first_slot_guard),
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
                        obj.insert("fallbackKind".to_string(), Value::String("gateway".to_string()));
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
    let mut fallback_kind: Option<&'static str> = None;

    // Auto-fallback ONLY when GGG specifically rejects an unknown item base type (not generic code 2 stat/query errors!)
    if status == 400 {
        if let Some((_code, msg)) = extract_ggg_error(&bytes) {
            let msg_low = msg.to_ascii_lowercase();
            let is_unknown_base_err = msg_low.contains("unknown item base type")
                || msg_low.contains("unknown base type")
                || msg_low.contains("invalid item type");
            if is_unknown_base_err {
                if let Some(broadened) = strip_unknown_base_type(&query_payload) {
                    if let Ok(broad_str) = serde_json::to_string(&broadened) {
                        if let Ok(res2) = execute_trade2_search_with_retry(
                            app,
                            target_window,
                            client,
                            rate_budget,
                            req_seq,
                            my_seq,
                            req_id,
                            &valid_league,
                            active_host,
                            is_locale_agnostic_query(&broadened),
                            &broad_str,
                            respect_half_rate_limit,
                            None,
                        )
                        .await
                        {
                            if res2.superseded {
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
                                    "retriesUsed": total_retries.saturating_add(res2.retries_used)
                                }));
                            }
                            status = res2.status;
                            rate_limit = res2.rate_limit.or(rate_limit);
                            retry_after = res2.retry_after;
                            bytes = res2.bytes;
                            active_host = res2.active_host;
                            total_retries = total_retries.saturating_add(res2.retries_used);
                            fallback_kind = Some("base_broadened");
                            fallback_note =
                                Some("Base type auto-broadened to item class".to_string());
                        }
                    }
                }
            }
        }
    }

    if status == 429 {
        let retry = retry_after.unwrap_or_else(|| "60".to_string());
        let secs = retry.trim().parse::<u64>().unwrap_or(60);
        {
            let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
            budget.record_policy_block_secs(RatePolicy::Search, secs);
        }
        if let Ok(mut guard) = cache.lock() {
            if let Some(mut stale) = guard.get_stale(&cache_key) {
                if let Some(obj) = stale.as_object_mut() {
                    obj.insert("cached".to_string(), Value::Bool(true));
                    obj.insert("staleFallback".to_string(), Value::Bool(true));
                    obj.insert("fallbackKind".to_string(), Value::String("rate_limit".to_string()));
                    obj.insert(
                        "fallbackNote".to_string(),
                        Value::String(format!(
                            "GGG Trade2 rate limit ({secs}s) — showing recent cached prices"
                        )),
                    );
                }
                return Ok(stale);
            }
        }
        return Err(format!("GGG Trade2 rate limit reached — retry after {secs}s"));
    }
    if !(200..300).contains(&status) {
        if is_transient_gateway_status(status) {
            if let Ok(mut guard) = cache.lock() {
                if let Some(mut stale) = guard.get_stale(&cache_key) {
                    if let Some(obj) = stale.as_object_mut() {
                        obj.insert("cached".to_string(), Value::Bool(true));
                        obj.insert("staleFallback".to_string(), Value::Bool(true));
                        obj.insert("fallbackKind".to_string(), Value::String("gateway".to_string()));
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
        urlencoding::encode(&valid_league),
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
            "fallbackKind": fallback_kind,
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
            "fallbackKind": fallback_kind,
            "fallbackNote": fallback_note,
            "retriesUsed": total_retries
        });
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, empty_res.clone());
        }
        return Ok(empty_res);
    }

    // 3) Emit progressive search milestone IMMEDIATELY (targeted to requesting window only!)
    let _ = app.emit_to(
        target_window,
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

    let fetch_backoff_ms: [u64; 1] = [650];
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
                "fallbackKind": fallback_kind,
                "fallbackNote": fallback_note,
                "retriesUsed": total_retries
            }));
        }

        // Track independent GGG `trade-fetch-request-limit` policy before calling /fetch
        let fetch_guard = match wait_for_policy_slot(
            app,
            target_window,
            rate_budget,
            req_seq,
            my_seq,
            req_id,
            &valid_league,
            RatePolicy::Fetch,
            respect_half_rate_limit,
        )
        .await
        {
            Ok(Some(g)) => g,
            Ok(None) => {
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
                    "fallbackKind": fallback_kind,
                    "fallbackNote": fallback_note,
                    "retriesUsed": total_retries
                }));
            }
            Err((wait_secs, _)) => {
                fetch_err_msg = Some(format!(
                    "GGG Trade2 /fetch rate limit active — retry after {wait_secs}s"
                ));
                break;
            }
        };

        match client
            .get(&fetch_url)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(resp) => {
                let f_status = resp.status().as_u16();
                {
                    let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
                    budget.update_from_headers(RatePolicy::Fetch, resp.headers());
                }
                fetch_guard.release();
                if f_status == 429 {
                    let retry = resp
                        .headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("30");
                    let secs = retry.trim().parse::<u64>().unwrap_or(30);
                    {
                        let mut budget = rate_budget.lock().unwrap_or_else(|e| e.into_inner());
                        budget.record_policy_block_secs(RatePolicy::Fetch, secs);
                    }
                    // Preserve already-succeeded search match count & Trade2 link instead of throwing away results!
                    fetch_err_msg = Some(format!(
                        "GGG Trade2 /fetch rate limit reached ({total} matches found) — retry after {secs}s"
                    ));
                    break;
                }
                if resp.status().is_success() {
                    match ggg::read_bounded_bytes(resp, MAX_TRADE2_BYTES).await {
                        Ok(f_bytes) => {
                            if let Ok(parsed_json) = serde_json::from_slice::<Value>(&f_bytes) {
                                fetch_json = Some(parsed_json);
                                fetch_err_msg = None;
                                break;
                            }
                            fetch_err_msg =
                                Some("GGG Trade2 /fetch returned invalid JSON".to_string());
                        }
                        Err(e) => {
                            fetch_err_msg = Some(format!("GGG Trade2 /fetch read error: {e}"));
                        }
                    }
                } else {
                    fetch_err_msg = Some(format!("GGG Trade2 /fetch HTTP {f_status}"));
                    if is_transient_gateway_status(f_status) && f_attempt < TRADE2_FETCH_MAX_RETRIES
                    {
                        total_retries = total_retries.saturating_add(1);
                        let _ = app.emit_to(
                            target_window,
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
                fetch_guard.release();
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
            "fallbackKind": fallback_kind,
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
                .filter_map(normalize_trade2_listing_entry)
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
        "fallbackKind": fallback_kind,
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
    fn reads_listing_mods_in_object_and_string_formats() {
        // Shapes returned by /api/trade2/fetch on 2026-12-22
        let item = serde_json::json!({
            "implicitMods": [{ "description": "Has 2 [Charm] Slots", "domain": "implicit", "hash": "stat.implicit.stat_1" }],
            "runeMods": [{ "description": "+18% to [Resistances|Fire Resistance]", "domain": "rune", "hash": "stat.rune.stat_2" }],
            "explicitMods": [
                { "description": "+44 to maximum Life", "domain": "explicit", "mods": [{ "tier": "P7" }] },
                { "description": "+3 to Level of all [Minion|Minion] Skills", "domain": "fractured", "flags": { "fractured": true } },
                { "description": "36% increased [Presence|Presence] Area of Effect", "domain": "desecrated" },
                { "domain": "explicit" }
            ]
        });
        assert_eq!(
            collect_listing_mods(Some(&item)),
            ListingMods {
                implicit: vec!["Has 2 [Charm] Slots".into()],
                explicit: vec!["+44 to maximum Life".into()],
                fractured: vec!["+3 to Level of all [Minion|Minion] Skills".into()],
                desecrated: vec!["36% increased [Presence|Presence] Area of Effect".into()],
                rune: vec!["+18% to [Resistances|Fire Resistance]".into()],
                ..Default::default()
            }
        );

        let old_format = serde_json::json!({
            "explicitMods": ["+44 to maximum Life"],
            "fracturedMods": ["+30% to Fire Resistance"]
        });
        let mods = collect_listing_mods(Some(&old_format));
        assert_eq!(mods.explicit, vec!["+44 to maximum Life"]);
        assert_eq!(mods.fractured, vec!["+30% to Fire Resistance"]);
        assert_eq!(collect_listing_mods(None), ListingMods::default());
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
    fn enforces_sliding_window_rate_limit_budget_and_multilocale_hosts() {
        // Default search burst window is 5:10 -> smart headroom reserves 1 slot (allows 4/10s),
        // while disabled headroom also keeps 1 safety slot below hard ban (4/10s) to avoid 60s 429s.
        let mut budget = Trade2RateBudget::new();
        for _ in 0..4 {
            assert!(budget.try_reserve_slot(RatePolicy::Search, true).is_ok());
        }
        // 5th rapid search inside 10s must queue instead of slamming GGG's 5:10:60 ban!
        let err = budget.check_policy_wait_ms(RatePolicy::Search, true).unwrap_err();
        assert!(!err.1, "soft sliding wait should not be flagged as hard server ban");
        assert!(err.0 <= 11_000, "10s burst wait should be <= 11s, got {}ms", err.0);

        // Fetch policy is completely independent from Search policy!
        assert!(budget.check_policy_wait_ms(RatePolicy::Fetch, true).is_ok());

        // Real GGG PoE2 1.0 headers: 5:10:60,15:60:300,30:300:1800,600:21600:3600
        // Previously, 15 hits in 5m or 300 hits in 6h locked out PoE2 Nexus for 300s or 21,600s!
        let mut live = Trade2RateBudget::new();
        live.update_from_snapshot(&RateLimitSnapshot {
            rule: "5:10:60,15:60:300,30:300:1800,600:21600:3600".to_string(),
            state: "1:10:0,5:60:0,16:300:0,320:21600:0".to_string(),
            remaining: 4,
            max: 5,
            window_sec: 10,
        });
        assert!(
            live.check_budget(true).is_ok(),
            "16/30 in 5m and 320/600 in 6h must NOT lock out searches!"
        );

        // Even when long 6h window hits near-cap via external browser traffic, never lock out for 6 hours!
        live.update_from_snapshot(&RateLimitSnapshot {
            rule: "5:10:60,15:60:300,30:300:1800,600:21600:3600".to_string(),
            state: "1:10:0,2:60:0,2:300:0,596:21600:0".to_string(),
            remaining: 4,
            max: 5,
            window_sec: 10,
        });
        let long_wait = live.check_policy_wait_ms(RatePolicy::Search, true).unwrap_err();
        assert!(
            long_wait.0 <= 10_000,
            "long-window external hits must use short backoff <= 10s, got {}ms",
            long_wait.0
        );

        // Explicit server 429 penalty is always enforced as a hard block even when reserve_headroom=false
        live.record_policy_block_secs(RatePolicy::Search, 45);
        let hard = live.check_policy_wait_ms(RatePolicy::Search, false).unwrap_err();
        assert!(hard.1);
        assert!(hard.0 >= 40_000);
        // Fetch policy stays unaffected by Search 429
        assert!(live.check_policy_wait_ms(RatePolicy::Fetch, true).is_ok());

        // Multi-rule header parsing (`X-Rate-Limit-Rules: Ip,Account`)
        let mut multi_hdrs = HeaderMap::new();
        multi_hdrs.insert("x-rate-limit-rules", HeaderValue::from_static("Ip,Account"));
        multi_hdrs.insert("x-rate-limit-ip", HeaderValue::from_static("5:10:60,15:60:300"));
        multi_hdrs.insert("x-rate-limit-ip-state", HeaderValue::from_static("2:10:0,4:60:0"));
        multi_hdrs.insert("x-rate-limit-account", HeaderValue::from_static("10:10:60"));
        multi_hdrs.insert("x-rate-limit-account-state", HeaderValue::from_static("9:10:0"));
        let snap = parse_rate_limit_headers(&multi_hdrs).expect("multi-rule should parse");
        assert_eq!(snap.remaining, 1);
        assert_eq!(snap.max, 10);

        assert_eq!(trade2_host_for_locale(Some("de")), ("de", "https://de.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("es")), ("es", "https://es.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("ru")), ("ru", "https://ru.pathofexile.com"));
        assert_eq!(trade2_host_for_locale(Some("pt")), ("pt", "https://br.pathofexile.com"));
        assert!(is_poe2_item_text("Gegenstandsklasse: Brustpanzer\nSeltenheit: Selten"));
        assert!(is_poe2_item_text("Класс предмета: Нательные доспехи\nРедкость: Редкий"));

        // Regression (HIGH-2): sliding window pad mismatch must never jump from ~0ms to full window_sec
        let now = Instant::now();
        let mut sw = SlidingWindowRule::new("Ip", 5, 10);
        // Simulate 4 own requests aged ~10.42s (inside old [10.35s, 10.50s) dead zone)
        let aged = now.checked_sub(Duration::from_millis(10_420)).unwrap_or(now);
        for _ in 0..4 {
            sw.own_hits.push_back(aged);
        }
        sw.observed_at = Some(now);
        sw.external_hits = 0;
        let wait = sw.required_wait_ms(now, true);
        assert!(
            wait <= 500,
            "sliding window expiry near boundary must wait <= 500ms, got {}ms",
            wait
        );
    }

    #[test]
    fn poe2_running_window_class_matches_strictly_without_browser_false_positives() {
        assert!(is_poe2_running_window_class("POEWindowClass"));
        assert!(is_poe2_running_window_class("poewindowclass"));
        assert!(!is_poe2_running_window_class("Chrome_WidgetWin_1"));
        assert!(!is_poe2_running_window_class("MozillaWindowClass"));
        assert!(!is_poe2_running_window_class("CabinetWClass"));
        assert!(!is_poe2_running_window_class(""));

        // PoE2 vs PoE1 vs Browser tab mentioning "Path of Exile 2"
        assert!(matches_poe_window_title_or_class("Path of Exile 2", "POEWindowClass"));
        assert!(!matches_poe_window_title_or_class("Path of Exile", "POEWindowClass"));
        assert!(!matches_poe_window_title_or_class("Path of Exile 2 Trade - Google Chrome", "Chrome_WidgetWin_1"));
        assert!(!matches_poe_window_title_or_class("Path of Exile 2 Wiki", "MozillaWindowClass"));
    }

    #[test]
    fn canonicalizes_localized_trade2_properties_and_preserves_in_flight_rate_budget() {
        // 6-locale property canonicalization
        assert_eq!(canonicalize_trade2_property_name("[Armour]"), Some("Armour".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Armure"), Some("Armour".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Rüstung"), Some("Armour".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Броня"), Some("Armour".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Bouclier d’énergie"), Some("Energy Shield".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Dégâts physiques"), Some("Physical Damage".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Attaques par seconde"), Some("Attacks per Second".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Angriffe pro Sekunde"), Some("Attacks per Second".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Атак в секунду"), Some("Attacks per Second".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Qualité (Modificateurs élémentaires)"), Some("Quality (Modificateurs élémentaires)".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Esprit"), Some("Spirit".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Wille"), Some("Spirit".to_string()));
        assert_eq!(canonicalize_trade2_property_name("Unknown Prop"), None);

        // Trigger key parser for custom hotkeys
        assert_eq!(parse_hotkey_trigger_vk("Ctrl+E"), Some(b'E' as u16));
        assert_eq!(parse_hotkey_trigger_vk("Alt+Shift+Q"), Some(b'Q' as u16));
        assert_eq!(parse_hotkey_trigger_vk("Alt+F5"), Some(0x74));

        // Concurrent in-flight search reservation must NOT be trimmed away by an older server header
        let mut budget = Trade2RateBudget::new();
        assert!(budget.try_reserve_slot(RatePolicy::Search, true).is_ok()); // Req A (in_flight=1)
        assert!(budget.try_reserve_slot(RatePolicy::Search, true).is_ok()); // Req B (in_flight=2)
        let mut hdrs = HeaderMap::new();
        hdrs.insert("x-rate-limit-ip", HeaderValue::from_static("5:10:60"));
        hdrs.insert("x-rate-limit-ip-state", HeaderValue::from_static("1:10:0"));
        budget.update_from_headers(RatePolicy::Search, &hdrs); // Req A returns used=1 while Req B is still in flight
        budget.finish_in_flight(RatePolicy::Search);
        assert_eq!(
            budget.search.rules[0].own_hits.len(),
            2,
            "Req B's in-flight reservation must be preserved when Req A's older response arrives"
        );
    }

    #[test]
    fn parses_ggg_1_0_veiled_mods_forgemarked_flags_and_frame_type_id() {
        // 1) GGG PoE2 1.0.0 object format: veiledMods, mod-level flags (forgemark/forgemarked/veiled/breach), item-level forgemarked
        let item_v10 = serde_json::json!({
            "forgemarked": false,
            "veiledMods": [
                { "description": "+25% to Fire and Chaos Resistance", "domain": "veiled", "flags": { "veiled": true } }
            ],
            "explicitMods": [
                { "description": "+95 to maximum Life", "domain": "explicit", "flags": { "forgemark": true } },
                { "description": "+15% to all Elemental Resistances", "domain": "explicit", "flags": { "breach": true } },
                { "description": "Veiled Suffix", "domain": "explicit", "flags": { "veiled": true } }
            ]
        });
        let mods_v10 = collect_listing_mods(Some(&item_v10));
        assert_eq!(
            mods_v10.veiled,
            vec!["Veiled Suffix", "+25% to Fire and Chaos Resistance"]
        );
        assert_eq!(
            mods_v10.explicit,
            vec!["+95 to maximum Life", "+15% to all Elemental Resistances"]
        );
        assert!(mods_v10.forgemarked, "mod-level forgemark flag must set forgemarked=true");
        assert!(mods_v10.breach, "mod-level breach flag must set breach=true");

        // 2) Legacy string array veiledMods + item-level forgemarked boolean + array flags
        let legacy_item = serde_json::json!({
            "forgemarked": true,
            "veiledMods": ["Veiled Prefix"],
            "explicitMods": [
                { "description": "+40 to Spirit", "domain": "explicit", "flags": ["forgemarked", "breach"] }
            ]
        });
        let legacy_mods = collect_listing_mods(Some(&legacy_item));
        assert_eq!(legacy_mods.veiled, vec!["Veiled Prefix"]);
        assert_eq!(legacy_mods.explicit, vec!["+40 to Spirit"]);
        assert!(legacy_mods.forgemarked);
        assert!(legacy_mods.breach);

        // 3) Normalized Trade2 listing exposes veiledMods (when non-empty), forgemarked (only when true), and prefers frameTypeId over frameType
        let listing_forgemarked_unique = serde_json::json!({
            "id": "abc-1",
            "listing": {
                "price": { "amount": 2.5, "currency": "divine" },
                "fee": 500,
                "indexed": "2026-12-28T12:00:00Z",
                "account": { "name": "ExileForge", "online": {} }
            },
            "item": {
                "name": "Conqueror's Crown",
                "typeLine": "Greathelm",
                "baseType": "Greathelm",
                "frameTypeId": 3,
                "frameType": 2,
                "ilvl": 82,
                "forgemarked": true,
                "veiledMods": [
                    { "description": "+1 to Level of all Minion Skills", "domain": "veiled", "flags": { "veiled": true } }
                ],
                "explicitMods": [
                    { "description": "+88 to maximum Life", "domain": "explicit" }
                ]
            }
        });
        let norm1 = normalize_trade2_listing_entry(&listing_forgemarked_unique)
            .expect("listing should normalize");
        assert_eq!(norm1["rarity"], "Unique", "frameTypeId=3 must override deprecated frameType=2");
        assert_eq!(norm1["forgemarked"], true);
        assert_eq!(
            norm1["veiledMods"],
            serde_json::json!(["+1 to Level of all Minion Skills"])
        );

        // 4) Non-forgemarked legacy listing (frameType only, no veiledMods) omits forgemarked & veiledMods
        let listing_legacy = serde_json::json!({
            "id": "abc-2",
            "listing": {
                "price": { "amount": 50, "currency": "exalted" },
                "indexed": "2026-12-28T12:00:00Z",
                "account": { "name": "ExileLegacy", "online": {} }
            },
            "item": {
                "name": "",
                "typeLine": "Sapphire Ring",
                "baseType": "Sapphire Ring",
                "frameType": 1,
                "explicitMods": ["+30% to Cold Resistance"]
            }
        });
        let norm2 = normalize_trade2_listing_entry(&listing_legacy)
            .expect("legacy listing should normalize");
        assert_eq!(norm2["rarity"], "Magic", "must fall back to frameType=1 when frameTypeId is absent");
        assert!(norm2.get("forgemarked").is_none(), "forgemarked must be omitted when false");
        assert!(norm2.get("veiledMods").is_none(), "veiledMods must be omitted when empty");
    }
}
