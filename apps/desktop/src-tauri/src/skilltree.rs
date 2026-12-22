use crate::{db, ggg};
use reqwest::Client;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex, OnceLock,
};
use tokio::sync::Notify;

static SKILLTREE_MEM_CACHE: OnceLock<Mutex<Option<(i64, Value)>>> = OnceLock::new();
static SKILLTREE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static SKILLTREE_NOTIFY: OnceLock<Notify> = OnceLock::new();

struct SkilltreeFlightGuard;

impl Drop for SkilltreeFlightGuard {
    fn drop(&mut self) {
        SKILLTREE_IN_FLIGHT.store(false, Ordering::SeqCst);
        SKILLTREE_NOTIFY.get_or_init(Notify::new).notify_waiters();
    }
}

fn is_cache_fresh(fetched_ts: i64) -> bool {
    let age = chrono::Utc::now().timestamp() - fetched_ts;
    (0..SKILLTREE_CACHE_TTL_SECS).contains(&age)
}

const SKILLTREE_DATA_URL: &str =
    "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/data.json";
const SKILLTREE_CACHE_KEY: &str = "poe2_skilltree_compact_v1";
const SKILLTREE_CACHE_TTL_SECS: i64 = 7 * 86400; // 7-day TTL so GGG skill tree patches propagate automatically
const MAX_SKILLTREE_BYTES: usize = 14 * 1024 * 1024; // 14 MB cap

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactTreeAscendancy {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flavour_text: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactTreeClass {
    pub index: usize,
    pub name: String,
    pub base_str: i64,
    pub base_dex: i64,
    pub base_int: i64,
    pub ascendancies: Vec<CompactTreeAscendancy>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactTreeNode {
    pub skill: String,
    pub id: String,
    pub name: String,
    pub kind: &'static str,
    pub x: i32,
    pub y: i32,
    pub stats: Vec<String>,
    pub out: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ascendancy_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub class_start_indices: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub str: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dex: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub int: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactTreeBounds {
    pub min_x: i32,
    pub min_y: i32,
    pub max_x: i32,
    pub max_y: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactSkillTree {
    pub version: String,
    pub bounds: CompactTreeBounds,
    pub classes: Vec<CompactTreeClass>,
    pub nodes: Vec<CompactTreeNode>,
}

pub fn compact_raw_skilltree(raw_bytes: &[u8]) -> Result<CompactSkillTree, String> {
    let root: Value =
        serde_json::from_slice(raw_bytes).map_err(|e| format!("Invalid skilltree JSON: {e}"))?;

    let min_x = root.get("min_x").and_then(|v| v.as_f64()).unwrap_or(-22000.0) as i32;
    let min_y = root.get("min_y").and_then(|v| v.as_f64()).unwrap_or(-18000.0) as i32;
    let max_x = root.get("max_x").and_then(|v| v.as_f64()).unwrap_or(22000.0) as i32;
    let max_y = root.get("max_y").and_then(|v| v.as_f64()).unwrap_or(20000.0) as i32;

    let mut classes = Vec::new();
    if let Some(arr) = root.get("classes").and_then(|v| v.as_array()) {
        for (idx, c) in arr.iter().enumerate() {
            let Some(name) = c.get("name").and_then(|v| v.as_str()) else { continue };
            let mut ascendancies = Vec::new();
            if let Some(asc_arr) = c.get("ascendancies").and_then(|v| v.as_array()) {
                for a in asc_arr {
                    let Some(aname) = a.get("name").and_then(|v| v.as_str()) else { continue };
                    let aid = a
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or(aname)
                        .to_string();
                    let flavour = a
                        .get("flavourText")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    ascendancies.push(CompactTreeAscendancy {
                        id: aid,
                        name: aname.to_string(),
                        flavour_text: flavour,
                    });
                }
            }
            classes.push(CompactTreeClass {
                index: idx,
                name: name.to_string(),
                base_str: c.get("base_str").and_then(|v| v.as_i64()).unwrap_or(7),
                base_dex: c.get("base_dex").and_then(|v| v.as_i64()).unwrap_or(7),
                base_int: c.get("base_int").and_then(|v| v.as_i64()).unwrap_or(7),
                ascendancies,
            });
        }
    }

    let mut nodes = Vec::new();
    if let Some(map) = root.get("nodes").and_then(|v| v.as_object()) {
        nodes.reserve(map.len());
        for (skill_key, n) in map {
            let Some(x) = n.get("x").and_then(|v| v.as_f64()) else { continue };
            let Some(y) = n.get("y").and_then(|v| v.as_f64()) else { continue };

            let id = n
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or(skill_key)
                .to_string();
            let name = n
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or(&id)
                .to_string();

            let class_start_indices = n
                .get("classStartIndex")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_u64().map(|u| u as usize))
                        .collect::<Vec<_>>()
                })
                .filter(|v| !v.is_empty());

            let kind = if class_start_indices.is_some() {
                "classStart"
            } else if n.get("isAscendancyStart").and_then(|v| v.as_bool()).unwrap_or(false) {
                "ascStart"
            } else if n.get("isKeystone").and_then(|v| v.as_bool()).unwrap_or(false) {
                "keystone"
            } else if n.get("isNotable").and_then(|v| v.as_bool()).unwrap_or(false) {
                "notable"
            } else if n.get("isJewelSocket").and_then(|v| v.as_bool()).unwrap_or(false) {
                "jewel"
            } else {
                "normal"
            };

            let stats = n
                .get("stats")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|s| s.as_str().map(|t| t.to_string()))
                        .collect()
                })
                .unwrap_or_default();

            let hide_conn = n.get("hideConnection").and_then(|v| v.as_bool()).unwrap_or(false);
            let out = if hide_conn {
                Vec::new()
            } else {
                n.get("out")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|s| {
                                s.as_str()
                                    .map(|t| t.to_string())
                                    .or_else(|| s.as_i64().map(|k| k.to_string()))
                            })
                            .collect()
                    })
                    .unwrap_or_default()
            };

            let ascendancy_id = n
                .get("ascendancyId")
                .and_then(|v| v.as_str())
                .or_else(|| {
                    n.get("unlockConstraint")
                        .and_then(|u| u.get("ascendancy"))
                        .and_then(|v| v.as_str())
                })
                .map(|s| s.to_string());

            let str_val = n.get("grantedStrength").and_then(|v| v.as_i64()).filter(|&v| v != 0);
            let dex_val = n.get("grantedDexterity").and_then(|v| v.as_i64()).filter(|&v| v != 0);
            let int_val = n.get("grantedIntelligence").and_then(|v| v.as_i64()).filter(|&v| v != 0);

            nodes.push(CompactTreeNode {
                skill: skill_key.clone(),
                id,
                name,
                kind,
                x: x.round() as i32,
                y: y.round() as i32,
                stats,
                out,
                ascendancy_id,
                class_start_indices,
                str: str_val,
                dex: dex_val,
                int: int_val,
            });
        }
    }

    Ok(CompactSkillTree {
        version: "poe2-1.0".to_string(),
        bounds: CompactTreeBounds {
            min_x,
            min_y,
            max_x,
            max_y,
        },
        classes,
        nodes,
    })
}

pub async fn load_or_fetch_skilltree(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    force_refresh: bool,
) -> Result<Value, String> {
    let mut stale_cache: Option<Value> = None;

    // 1) Instant in-memory cache check
    let mem = SKILLTREE_MEM_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = mem.lock() {
        if let Some((fetched_ts, ref val)) = *guard {
            if !force_refresh && is_cache_fresh(fetched_ts) {
                return Ok(val.clone());
            }
            stale_cache = Some(val.clone());
        }
    }

    // 2) SQLite cache — release DB mutex immediately BEFORE multi-MB JSON parse
    if stale_cache.is_none() {
        let raw_opt = if let Ok(conn) = db_mutex.lock() {
            db::get_kv(&conn, SKILLTREE_CACHE_KEY).ok().flatten()
        } else {
            None
        };
        if let Some(cached) = raw_opt {
            if let Ok(Ok(val)) =
                tokio::task::spawn_blocking(move || serde_json::from_str::<Value>(&cached)).await
            {
                let has_nodes = val
                    .get("nodes")
                    .and_then(|v| v.as_array())
                    .map(|a| !a.is_empty())
                    .unwrap_or(false);
                if has_nodes {
                    let fetched_ts = val
                        .get("fetchedAtTs")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let fresh = is_cache_fresh(fetched_ts);
                    if let Ok(mut guard) = mem.lock() {
                        *guard = Some((fetched_ts, val.clone()));
                    }
                    if !force_refresh && fresh {
                        return Ok(val);
                    }
                    stale_cache = Some(val);
                }
            }
        }
    }

    // 3) Event-driven single-flight deduplication so main + overlay never trigger duplicate 10+ MB downloads on cold start
    let notify = SKILLTREE_NOTIFY.get_or_init(Notify::new);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(20);
    let mut waited = false;
    let _flight_guard = loop {
        let notified = notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if SKILLTREE_IN_FLIGHT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            break SkilltreeFlightGuard;
        }
        if !force_refresh {
            if let Ok(guard) = mem.lock() {
                if let Some((fetched_ts, ref val)) = *guard {
                    if is_cache_fresh(fetched_ts) {
                        return Ok(val.clone());
                    }
                }
            }
        }
        let now = tokio::time::Instant::now();
        if now >= deadline {
            if let Some(stale) = stale_cache {
                return Ok(stale);
            }
            return Err("Timed out waiting for skill tree download".to_string());
        }
        waited = true;
        let _ = tokio::time::timeout(deadline.saturating_duration_since(now), notified).await;
    };
    if waited && !force_refresh {
        if let Ok(guard) = mem.lock() {
            if let Some((fetched_ts, ref val)) = *guard {
                if is_cache_fresh(fetched_ts) {
                    return Ok(val.clone());
                }
                if stale_cache.is_none() {
                    stale_cache = Some(val.clone());
                }
            }
        }
    }

    let fetch_result: Result<Vec<u8>, String> = async {
        let resp = client
            .get(SKILLTREE_DATA_URL)
            .send()
            .await
            .map_err(|e| format!("Failed fetching official GGG skill tree: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GitHub skill tree HTTP {}", resp.status().as_u16()));
        }
        ggg::read_bounded_bytes(resp, MAX_SKILLTREE_BYTES).await
    }
    .await;

    let raw_bytes = match fetch_result {
        Ok(b) => b,
        Err(err) => {
            if let Some(stale) = stale_cache {
                return Ok(stale);
            }
            return Err(err);
        }
    };

    let compact = match tokio::task::spawn_blocking(move || compact_raw_skilltree(&raw_bytes)).await
    {
        Ok(Ok(c)) => c,
        Ok(Err(e)) => {
            if let Some(stale) = stale_cache {
                return Ok(stale);
            }
            return Err(e);
        }
        Err(e) => {
            if let Some(stale) = stale_cache {
                return Ok(stale);
            }
            return Err(format!("Skill tree parse task error: {e}"));
        }
    };

    if compact.nodes.is_empty() {
        if let Some(stale) = stale_cache {
            return Ok(stale);
        }
        return Err("Skill tree payload contained 0 nodes — refusing to cache".to_string());
    }

    let fetched_ts = chrono::Utc::now().timestamp();
    let mut val = serde_json::to_value(&compact).map_err(|e| e.to_string())?;
    if let Some(obj) = val.as_object_mut() {
        obj.insert("fetchedAtTs".to_string(), Value::from(fetched_ts));
    }

    if let Ok(mut guard) = mem.lock() {
        *guard = Some((fetched_ts, val.clone()));
    }

    let val_for_ser = val.clone();
    if let Ok(Ok(serialized)) =
        tokio::task::spawn_blocking(move || serde_json::to_string(&val_for_ser)).await
    {
        if let Ok(conn) = db_mutex.lock() {
            let _ = db::set_kv(&conn, SKILLTREE_CACHE_KEY, &serialized);
        }
    }

    Ok(val)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compacts_official_poe2_skilltree_nodes() {
        let raw = serde_json::json!({
            "min_x": -1000,
            "min_y": -1000,
            "max_x": 1000,
            "max_y": 1000,
            "classes": [
                { "name": "Duelist", "base_str": 11, "base_dex": 11, "base_int": 7, "ascendancies": [{ "id": "Duelist1", "name": "Master at Arms" }] }
            ],
            "nodes": {
                "52": {
                    "id": "passive_keystone_zealots_oath",
                    "name": "Zealot's Oath",
                    "isKeystone": true,
                    "stats": ["Excess Life Recovery applies to ES"],
                    "x": -500.4,
                    "y": 240.6,
                    "out": ["100"]
                },
                "100": {
                    "id": "strength1",
                    "name": "Strength",
                    "grantedStrength": 5,
                    "stats": ["+5 to Strength"],
                    "x": -400.0,
                    "y": 240.0,
                    "out": []
                }
            }
        });
        let bytes = serde_json::to_vec(&raw).unwrap();
        let tree = compact_raw_skilltree(&bytes).unwrap();
        assert_eq!(tree.classes.len(), 1);
        assert_eq!(tree.classes[0].ascendancies[0].name, "Master at Arms");
        assert_eq!(tree.nodes.len(), 2);
        let ks = tree.nodes.iter().find(|n| n.skill == "52").unwrap();
        assert_eq!(ks.kind, "keystone");
        assert_eq!(ks.x, -500);
        assert_eq!(ks.y, 241);
    }
}
