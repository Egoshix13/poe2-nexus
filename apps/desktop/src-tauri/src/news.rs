use crate::{db, ggg};
use chrono::Utc;
use reqwest::Client;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use std::time::Duration;

const STEAM_POE2_NEWS_URL: &str = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=2694490&count=24&maxlength=0&feeds=steam_community_announcements&format=json";
const NEWS_CACHE_KEY: &str = "poe2_news_cache_v1";
const NEWS_CACHE_TTL_SECS: i64 = 1800; // 30 minutes
const MAX_NEWS_BYTES: usize = 2 * 1024 * 1024; // 2 MB

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Poe2NewsEntry {
    pub gid: String,
    pub title: String,
    pub author: String,
    pub url: String,
    pub date_ts: i64,
    pub contents: String,
    pub feed_label: String,
    pub category: String,
}

fn contains_semver_patch_tag(s: &str) -> bool {
    let bytes = s.as_bytes();
    for i in 0..bytes.len() {
        if !bytes[i].is_ascii_digit() {
            continue;
        }
        if i > 0 && bytes[i - 1].is_ascii_alphanumeric() {
            continue;
        }
        let mut j = i;
        let mut dots = 0;
        let mut seg_has_digit = false;
        while j < bytes.len() {
            let b = bytes[j];
            if b.is_ascii_digit() {
                seg_has_digit = true;
                j += 1;
            } else if b == b'.' && seg_has_digit && dots < 2 {
                dots += 1;
                seg_has_digit = false;
                j += 1;
            } else {
                break;
            }
        }
        if dots == 2 && seg_has_digit {
            return true;
        }
    }
    false
}

pub fn classify_news_category(title: &str, contents: &str) -> &'static str {
    let t = title.to_ascii_lowercase();
    if t.contains("patch note")
        || t.contains("hotfix")
        || t.contains("restart")
        || t.contains("maintenance")
        || contains_semver_patch_tag(&t)
    {
        return "patch";
    }
    if t.contains("what we are working on")
        || t.contains("dev update")
        || t.contains("developer")
        || t.contains("balance")
        || t.contains("changes coming")
    {
        return "dev";
    }
    if t.contains("conquerors")
        || t.contains("challenge rewards")
        || t.contains("full release is here")
        || t.contains("fully releases")
        || t.contains("expansion")
        || t.contains("cinematic")
        || t.contains("unique")
        || t.contains("ascendancy")
    {
        return "league";
    }
    if t.contains("twitch drops")
        || t.contains("mystery box")
        || t.contains("discord quest")
        || t.contains("refer a friend")
        || t.contains("supporter")
        || t.contains("giveaway")
    {
        return "event";
    }
    if contents.to_ascii_lowercase().contains("patch notes") {
        return "dev";
    }
    "news"
}

pub fn parse_steam_news_payload(bytes: &[u8]) -> Result<Vec<Poe2NewsEntry>, String> {
    let root: Value =
        serde_json::from_slice(bytes).map_err(|e| format!("Invalid Steam news JSON: {e}"))?;
    let items = root
        .get("appnews")
        .and_then(|v| v.get("newsitems"))
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Missing appnews.newsitems in Steam response".to_string())?;

    let mut out = Vec::new();
    for entry in items.iter().take(24) {
        let gid = entry
            .get("gid")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let title = entry
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if gid.is_empty() || !gid.chars().all(|c| c.is_ascii_digit()) || title.is_empty() {
            continue;
        }
        let author = entry
            .get("author")
            .and_then(|v| v.as_str())
            .unwrap_or("Grinding Gear Games")
            .trim()
            .to_string();
        let date_ts = entry.get("date").and_then(|v| v.as_i64()).unwrap_or(0);
        let contents = entry
            .get("contents")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .chars()
            .take(20_000)
            .collect::<String>();
        let feed_label = entry
            .get("feedlabel")
            .and_then(|v| v.as_str())
            .unwrap_or("Official Announcements")
            .to_string();
        let canonical_url = format!(
            "https://steamcommunity.com/games/2694490/announcements/detail/{gid}"
        );
        let category = classify_news_category(title, &contents).to_string();

        out.push(Poe2NewsEntry {
            gid: gid.to_string(),
            title: title.to_string(),
            author: if author.is_empty() {
                "Grinding Gear Games".to_string()
            } else {
                author
            },
            url: canonical_url,
            date_ts,
            contents,
            feed_label,
            category,
        });
    }
    Ok(out)
}

pub async fn load_or_fetch_poe2_news(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    force_refresh: bool,
) -> Result<Value, String> {
    let mut stale_cache: Option<Value> = None;

    let raw_cached = db_mutex
        .lock()
        .ok()
        .and_then(|conn| db::get_kv(&conn, NEWS_CACHE_KEY).ok().flatten());
    if let Some(raw) = raw_cached {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            let has_items = val
                .get("items")
                .and_then(|v| v.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if has_items {
                let fresh = val
                    .get("fetchedAtTs")
                    .and_then(|v| v.as_i64())
                    .map(|ts| {
                        let age = Utc::now().timestamp() - ts;
                        (0..NEWS_CACHE_TTL_SECS).contains(&age)
                    })
                    .unwrap_or(false);
                if !force_refresh && fresh {
                    let mut cached = val;
                    if let Some(obj) = cached.as_object_mut() {
                        obj.insert("source".to_string(), Value::String("cache".to_string()));
                        obj.insert("stale".to_string(), Value::Bool(false));
                    }
                    return Ok(cached);
                }
                stale_cache = Some(val);
            }
        }
    }

    let fetch_res = client
        .get(STEAM_POE2_NEWS_URL)
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(10))
        .send()
        .await;

    let resp = match fetch_res {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            if let Some(mut stale) = stale_cache {
                if let Some(obj) = stale.as_object_mut() {
                    obj.insert("source".to_string(), Value::String("cache".to_string()));
                    obj.insert("stale".to_string(), Value::Bool(true));
                }
                return Ok(stale);
            }
            return Err(format!("PoE2 news feed HTTP {}", r.status().as_u16()));
        }
        Err(e) => {
            if let Some(mut stale) = stale_cache {
                if let Some(obj) = stale.as_object_mut() {
                    obj.insert("source".to_string(), Value::String("cache".to_string()));
                    obj.insert("stale".to_string(), Value::Bool(true));
                }
                return Ok(stale);
            }
            return Err(format!("PoE2 news network error: {e}"));
        }
    };

    let bytes = match ggg::read_bounded_bytes(resp, MAX_NEWS_BYTES).await {
        Ok(b) => b,
        Err(err) => {
            if let Some(mut stale) = stale_cache {
                if let Some(obj) = stale.as_object_mut() {
                    obj.insert("source".to_string(), Value::String("cache".to_string()));
                    obj.insert("stale".to_string(), Value::Bool(true));
                }
                return Ok(stale);
            }
            return Err(format!("PoE2 news read error: {err}"));
        }
    };

    let items = match parse_steam_news_payload(&bytes) {
        Ok(list) => list,
        Err(err) => {
            if let Some(mut stale) = stale_cache {
                if let Some(obj) = stale.as_object_mut() {
                    obj.insert("source".to_string(), Value::String("cache".to_string()));
                    obj.insert("stale".to_string(), Value::Bool(true));
                }
                return Ok(stale);
            }
            return Err(err);
        }
    };
    if items.is_empty() {
        if let Some(mut stale) = stale_cache {
            if let Some(obj) = stale.as_object_mut() {
                obj.insert("source".to_string(), Value::String("cache".to_string()));
                obj.insert("stale".to_string(), Value::Bool(true));
            }
            return Ok(stale);
        }
        return Err("Official PoE2 news feed returned 0 entries".to_string());
    }

    let payload = serde_json::json!({
        "items": items,
        "fetchedAtTs": Utc::now().timestamp(),
        "source": "steam",
        "stale": false
    });

    if let Ok(serialized) = serde_json::to_string(&payload) {
        if let Ok(conn) = db_mutex.lock() {
            let _ = db::set_kv(&conn, NEWS_CACHE_KEY, &serialized);
        }
    }

    Ok(payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_official_steam_news_json_and_sanitizes_gid() {
        let sample = serde_json::json!({
            "appnews": {
                "newsitems": [
                    {
                        "gid": "1852363463733708",
                        "title": "Path of Exile 2 Full Release - What We Are Working On",
                        "author": "Natalia_GGG",
                        "date": 1797540480,
                        "contents": "[p]Halved gold costs.[/p]",
                        "feedlabel": "Community Announcements"
                    },
                    {
                        "gid": "bad-gid/../x",
                        "title": "Should be ignored",
                        "date": 1797540480
                    }
                ]
            }
        });
        let entries = parse_steam_news_payload(&serde_json::to_vec(&sample).unwrap()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].category, "dev");
        assert_eq!(entries[0].author, "Natalia_GGG");
        assert_eq!(
            entries[0].url,
            "https://steamcommunity.com/games/2694490/announcements/detail/1852363463733708"
        );
    }
}
