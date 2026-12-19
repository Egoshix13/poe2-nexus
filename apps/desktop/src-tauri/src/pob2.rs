use crate::db;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const POB2_HEADLESS_LUA: &str = include_str!("../lua/pob2_headless.lua");
const MAX_POB2_XML_BYTES: u64 = 2 * 1024 * 1024;
const MAX_POB2_LOCAL_CHANGES: usize = 32;
const POB2_WORKER_TIMEOUT_SECS: u64 = 15;
const KV_ACTIVE_BUILD: &str = "pob2_active_build_path";
const KV_LOCAL_CHANGES: &str = "pob2_local_changes_v1";

static POB2_MUTEX: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2InstallInfo {
    pub installed: bool,
    pub install_dir: Option<String>,
    pub has_lua51: bool,
    pub builds_dir: Option<String>,
    pub active_build_path: Option<String>,
    pub local_changes_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2BuildSummary {
    pub file_name: String,
    pub path: String,
    pub name: String,
    pub class_name: String,
    pub ascendancy: String,
    pub level: i64,
    pub main_socket_group: i64,
    pub modified_at: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2EquippedItem {
    pub slot: String,
    pub id: String,
    pub rarity: String,
    pub name: String,
    pub base_type: String,
    pub raw_text: String,
    pub item_level: Option<i64>,
    pub required_level: Option<i64>,
    pub weapon_set: Option<i64>,
    pub mods: Vec<String>,
    pub implicits: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2LocalEquipChange {
    pub id: String,
    pub slot: String,
    pub item_name: String,
    pub replaced_name: Option<String>,
    pub raw_item_text: String,
    pub weapon_set: Option<i64>,
    pub equipped_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2ParsedBuild {
    pub path: String,
    pub name: String,
    pub class_name: String,
    pub ascendancy: String,
    pub level: i64,
    pub main_socket_group: i64,
    pub active_weapon_set: i64,
    pub stats: HashMap<String, f64>,
    pub items: Vec<Pob2EquippedItem>,
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn is_disallowed_pob2_dir(p: &Path) -> bool {
    let lower = p.to_string_lossy().to_ascii_lowercase();
    lower.starts_with("c:\\windows")
        || lower.starts_with("c:\\program files\\windowsapps")
        || lower.contains("\\appdata\\roaming\\dev.poe2nexus.app")
}

pub fn validate_pob2_install_dir(dir: &Path) -> bool {
    if !dir.is_dir() || is_disallowed_pob2_dir(dir) {
        return false;
    }
    dir.join("Launch.lua").is_file()
        && dir.join("Modules").is_dir()
        && dir.join("lua51.dll").is_file()
}

pub fn auto_detect_pob2_install(override_dir: &str) -> Option<PathBuf> {
    let trimmed = override_dir.trim();
    if !trimmed.is_empty() && !trimmed.chars().any(|c| c.is_control()) {
        let p = PathBuf::from(trimmed);
        if validate_pob2_install_dir(&p) {
            return Some(p);
        }
        return None;
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        candidates.push(PathBuf::from(appdata).join("Path of Building Community (PoE2)"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let l = PathBuf::from(local);
        candidates.push(l.join("Programs").join("Path of Building Community (PoE2)"));
        candidates.push(l.join("Path of Building Community (PoE2)"));
    }
    if let Some(pf) = std::env::var_os("ProgramFiles") {
        candidates.push(PathBuf::from(pf).join("Path of Building Community (PoE2)"));
    }
    if let Some(pf86) = std::env::var_os("ProgramFiles(x86)") {
        candidates.push(PathBuf::from(pf86).join("Path of Building Community (PoE2)"));
    }

    candidates.into_iter().find(|p| validate_pob2_install_dir(p))
}

pub fn auto_detect_pob2_builds_dir(override_dir: &str) -> Option<PathBuf> {
    let trimmed = override_dir.trim();
    if !trimmed.is_empty() && !trimmed.chars().any(|c| c.is_control()) {
        let p = PathBuf::from(trimmed);
        if p.is_dir() && !is_disallowed_pob2_dir(&p) {
            return Some(p);
        }
        return None;
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    let docs = PathBuf::from(home).join("Documents").join("Path of Building (PoE2)");
    let builds = docs.join("Builds");
    if builds.is_dir() {
        Some(builds)
    } else if docs.is_dir() {
        Some(docs)
    } else {
        None
    }
}

fn validate_build_xml_path(raw_path: &str, builds_override: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid PoB2 build file path".to_string());
    }
    let base_dir = auto_detect_pob2_builds_dir(builds_override)
        .ok_or_else(|| "PoB2 Builds directory not found".to_string())?;
    let canon_base = std::fs::canonicalize(&base_dir)
        .map_err(|e| format!("Failed resolving PoB2 builds directory: {e}"))?;
    let candidate = PathBuf::from(trimmed);
    let canon_file = std::fs::canonicalize(&candidate)
        .map_err(|e| format!("Failed resolving PoB2 build XML: {e}"))?;
    if !canon_file.starts_with(&canon_base) {
        return Err("PoB2 build path must reside inside the PoB2 Builds directory".to_string());
    }
    if canon_file
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| !e.eq_ignore_ascii_case("xml"))
        .unwrap_or(true)
    {
        return Err("Only .xml PoB2 build files are permitted".to_string());
    }
    let meta = std::fs::metadata(&canon_file).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_POB2_XML_BYTES {
        return Err("PoB2 build XML exceeds 2 MB safety limit".to_string());
    }
    Ok(canon_file)
}

fn unescape_xml(raw: &str) -> String {
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn extract_xml_attr(tag: &str, attr: &str) -> Option<String> {
    let needle = format!("{attr}=\"");
    let start = tag.find(&needle)? + needle.len();
    let end = tag[start..].find('"')? + start;
    Some(unescape_xml(&tag[start..end]))
}

pub fn read_safe_pob2_xml(path: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_POB2_XML_BYTES {
        return Err("PoB2 XML exceeds 2 MB safety limit".to_string());
    }
    let xml = std::fs::read_to_string(path).map_err(|e| format!("Failed reading PoB2 XML: {e}"))?;
    let upper = xml.to_ascii_uppercase();
    if upper.contains("<!DOCTYPE") || upper.contains("<!ENTITY") {
        return Err("Rejected PoB2 XML containing DOCTYPE/ENTITY declarations".to_string());
    }
    if !xml.contains("<PathOfBuilding2") && !xml.contains("<PathOfBuilding") {
        return Err("File is not a valid Path of Building 2 XML".to_string());
    }
    Ok(xml)
}

fn parse_item_raw_block(raw_xml_body: &str) -> (String, String, String, Option<i64>, Option<i64>, Vec<String>, Vec<String>, String) {
    let mut clean_lines: Vec<String> = Vec::new();
    for line in raw_xml_body.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with("<ModRange") || t.starts_with("</") {
            continue;
        }
        clean_lines.push(unescape_xml(t));
    }

    let mut rarity = "Unknown".to_string();
    let mut item_level: Option<i64> = None;
    let mut req_level: Option<i64> = None;
    let mut title_lines: Vec<String> = Vec::new();

    if clean_lines.iter().any(|l| l == "--------") {
        // Ctrl+C / Ctrl+Alt+C PoE2 clipboard format
        let mut section_idx: usize = 0;
        let mut implicits: Vec<String> = Vec::new();
        let mut mods: Vec<String> = Vec::new();
        for line in &clean_lines {
            if line == "--------" {
                section_idx += 1;
                continue;
            }
            if let Some(rest) = line.strip_prefix("Rarity:") {
                rarity = rest.trim().to_string();
                continue;
            }
            if let Some(rest) = line.strip_prefix("Item Level:") {
                item_level = rest.trim().parse().ok();
                continue;
            }
            if let Some(rest) = line.strip_prefix("LevelReq:") {
                req_level = rest.trim().parse().ok();
                continue;
            }
            if line.starts_with("Level:") && req_level.is_none() {
                req_level = line.trim_start_matches("Level:").split_whitespace().next().and_then(|s| s.parse().ok());
                continue;
            }
            if section_idx == 0 {
                if !line.contains(':') && !line.starts_with('{') {
                    title_lines.push(line.clone());
                }
                continue;
            }
            if line.starts_with('{')
                || line.contains(':')
                || matches!(
                    line.as_str(),
                    "Corrupted" | "Unidentified" | "Mirrored" | "Requirements" | "Sockets"
                )
            {
                continue;
            }
            let lower = line.to_ascii_lowercase();
            if lower.contains("(implicit)") || lower.contains("(enchant)") || lower.contains("(rune)") {
                implicits.push(line.clone());
            } else {
                mods.push(line.clone());
            }
        }
        let name = title_lines.first().cloned().unwrap_or_else(|| "Unknown".to_string());
        let base_type = title_lines.get(1).cloned().unwrap_or_else(|| name.clone());
        return (rarity, name, base_type, item_level, req_level, implicits, mods, clean_lines.join("\n"));
    }

    // PoB2 XML item block format
    let mut implicits_count: usize = 0;
    let mut mod_lines: Vec<String> = Vec::new();
    let mut seen_implicits = false;

    for line in &clean_lines {
        if let Some(rest) = line.strip_prefix("Rarity:") {
            rarity = rest.trim().to_string();
            continue;
        }
        if let Some(rest) = line.strip_prefix("Item Level:") {
            item_level = rest.trim().parse().ok();
            continue;
        }
        if let Some(rest) = line.strip_prefix("LevelReq:") {
            req_level = rest.trim().parse().ok();
            continue;
        }
        if let Some(rest) = line.strip_prefix("Implicits:") {
            implicits_count = rest.trim().parse().unwrap_or(0);
            seen_implicits = true;
            continue;
        }
        if !seen_implicits {
            if !line.contains(':') && !line.starts_with('{') {
                title_lines.push(line.clone());
            }
        } else {
            mod_lines.push(line.clone());
        }
    }

    let name = title_lines.first().cloned().unwrap_or_else(|| "Unknown".to_string());
    let base_type = title_lines.get(1).cloned().unwrap_or_else(|| name.clone());
    let split_idx = implicits_count.min(mod_lines.len());
    let implicits = mod_lines[..split_idx].to_vec();
    let mods = mod_lines[split_idx..].to_vec();
    let raw_text = clean_lines.join("\n");
    (rarity, name, base_type, item_level, req_level, implicits, mods, raw_text)
}

pub fn parse_pob2_xml_summary(xml: &str, path: &Path) -> Result<Pob2ParsedBuild, String> {
    let mut class_name = "Unknown".to_string();
    let mut ascendancy = String::new();
    let mut level: i64 = 1;
    let mut main_socket_group: i64 = 1;
    let mut active_weapon_set: i64 = 1;
    let mut stats: HashMap<String, f64> = HashMap::new();

    if let Some(b_start) = xml.find("<Build ") {
        if let Some(b_end) = xml[b_start..].find('>') {
            let tag = &xml[b_start..b_start + b_end + 1];
            if let Some(v) = extract_xml_attr(tag, "className") {
                class_name = v;
            }
            if let Some(v) = extract_xml_attr(tag, "ascendClassName") {
                ascendancy = v;
            }
            if let Some(v) = extract_xml_attr(tag, "level").and_then(|s| s.parse().ok()) {
                level = v;
            }
            if let Some(v) = extract_xml_attr(tag, "mainSocketGroup").and_then(|s| s.parse().ok()) {
                main_socket_group = v;
            }
        }
    }

    let mut pos = 0;
    while let Some(rel) = xml[pos..].find("<PlayerStat ") {
        let abs = pos + rel;
        let Some(end_rel) = xml[abs..].find("/>").or_else(|| xml[abs..].find('>')) else {
            break;
        };
        let tag = &xml[abs..abs + end_rel + 2];
        if let (Some(stat), Some(val_str)) =
            (extract_xml_attr(tag, "stat"), extract_xml_attr(tag, "value"))
        {
            if let Ok(val) = val_str.parse::<f64>() {
                if val.is_finite() {
                    stats.insert(stat, val);
                }
            }
        }
        pos = abs + end_rel + 2;
    }

    if let Some(ms) = stats.get("EffectiveMovementSpeedMod").copied() {
        stats.entry("MovementSpeedMod".to_string()).or_insert(ms);
    }

    // Parse <Item id="..."> blocks
    let mut items_by_id: HashMap<String, Pob2EquippedItem> = HashMap::new();
    let mut ipos = 0;
    while let Some(rel) = xml[ipos..].find("<Item ") {
        let abs = ipos + rel;
        let Some(open_end) = xml[abs..].find('>') else { break };
        let open_tag = &xml[abs..abs + open_end + 1];
        let body_start = abs + open_end + 1;
        let Some(close_rel) = xml[body_start..].find("</Item>") else { break };
        let body = &xml[body_start..body_start + close_rel];
        if let Some(id) = extract_xml_attr(open_tag, "id") {
            let (rarity, name, base_type, item_level, required_level, implicits, mods, raw_text) =
                parse_item_raw_block(body);
            items_by_id.insert(
                id.clone(),
                Pob2EquippedItem {
                    slot: String::new(),
                    id,
                    rarity,
                    name,
                    base_type,
                    raw_text,
                    item_level,
                    required_level,
                    weapon_set: None,
                    mods,
                    implicits,
                },
            );
        }
        ipos = body_start + close_rel + 7;
    }

    // Parse active <ItemSet> slots
    let mut equipped: Vec<Pob2EquippedItem> = Vec::new();
    let set_block = if let Some(s_start) = xml.find("<ItemSet ") {
        let open_end = xml[s_start..].find('>').map(|e| s_start + e + 1).unwrap_or(s_start);
        let open_tag = &xml[s_start..open_end];
        if let Some(ws) = extract_xml_attr(open_tag, "weaponSet").and_then(|s| s.parse().ok()) {
            active_weapon_set = ws;
        }
        let s_end = xml[open_end..].find("</ItemSet>").map(|e| open_end + e).unwrap_or(xml.len());
        &xml[open_end..s_end]
    } else {
        xml
    };

    let mut spos = 0;
    while let Some(rel) = set_block[spos..].find("<Slot ") {
        let abs = spos + rel;
        let Some(end_rel) = set_block[abs..].find("/>").or_else(|| set_block[abs..].find('>')) else {
            break;
        };
        let tag = &set_block[abs..abs + end_rel + 2];
        if let (Some(slot_name), Some(item_id)) =
            (extract_xml_attr(tag, "name"), extract_xml_attr(tag, "itemId"))
        {
            if item_id != "0" && !item_id.is_empty() {
                if let Some(mut item) = items_by_id.get(&item_id).cloned() {
                    item.slot = slot_name.clone();
                    item.weapon_set = if slot_name.contains("Set 3") {
                        Some(3)
                    } else if slot_name.contains("Swap") {
                        Some(2)
                    } else if slot_name.starts_with("Weapon ") {
                        Some(1)
                    } else {
                        None
                    };
                    equipped.push(item);
                }
            }
        }
        spos = abs + end_rel + 2;
    }

    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("PoB2 Build")
        .to_string();

    Ok(Pob2ParsedBuild {
        path: path.to_string_lossy().to_string(),
        name,
        class_name,
        ascendancy,
        level,
        main_socket_group,
        active_weapon_set,
        stats,
        items: equipped,
    })
}

/// Strictly verifies every canonical number in `original` matches `translated` 1:1.
pub fn verify_translated_numbers(original: &str, translated: &str) -> Result<(), String> {
    fn extract_nums(s: &str) -> Vec<String> {
        let norm = s
            .replace(['\u{00A0}', '\u{202F}'], " ")
            .replace(['−', '–', '—'], "-");
        let mut cleaned = String::with_capacity(norm.len());
        let chars: Vec<char> = norm.chars().collect();
        for i in 0..chars.len() {
            if chars[i] == ','
                && i > 0
                && chars[i - 1].is_ascii_digit()
                && i + 3 < chars.len()
                && chars[i + 1].is_ascii_digit()
                && chars[i + 2].is_ascii_digit()
                && chars[i + 3].is_ascii_digit()
                && (i + 4 == chars.len() || !chars[i + 4].is_ascii_digit())
            {
                continue;
            }
            cleaned.push(chars[i]);
        }
        let mut out = Vec::new();
        let mut cur = String::new();
        let mut seen_dot = false;
        for ch in cleaned.chars() {
            if ch.is_ascii_digit() {
                cur.push(ch);
            } else if ch == '.' && !cur.is_empty() && !seen_dot {
                seen_dot = true;
                cur.push(ch);
            } else if !cur.is_empty() {
                let trimmed = cur.trim_end_matches('.');
                if let Ok(n) = trimmed.parse::<f64>() {
                    out.push(format!("{n}"));
                } else {
                    out.push(trimmed.to_string());
                }
                cur.clear();
                seen_dot = false;
            }
        }
        if !cur.is_empty() {
            let trimmed = cur.trim_end_matches('.');
            if let Ok(n) = trimmed.parse::<f64>() {
                out.push(format!("{n}"));
            } else {
                out.push(trimmed.to_string());
            }
        }
        out.sort();
        out
    }

    let orig = extract_nums(original);
    let trans = extract_nums(translated);
    if orig != trans {
        return Err(format!(
            "Translated item numbers mismatch (expected {orig:?}, got {trans:?})"
        ));
    }
    Ok(())
}

pub fn load_local_changes(conn: &Connection) -> Vec<Pob2LocalEquipChange> {
    db::get_kv(conn, KV_LOCAL_CHANGES)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Vec<Pob2LocalEquipChange>>(&s).ok())
        .unwrap_or_default()
}

pub fn save_local_changes(
    conn: &Connection,
    changes: &[Pob2LocalEquipChange],
) -> Result<(), String> {
    let json = serde_json::to_string(changes).map_err(|e| e.to_string())?;
    db::set_kv(conn, KV_LOCAL_CHANGES, &json)
}

pub fn detect_pob2_info(
    conn: &Connection,
    install_override: &str,
    builds_override: &str,
) -> Pob2InstallInfo {
    let install = auto_detect_pob2_install(install_override);
    let builds = auto_detect_pob2_builds_dir(builds_override);
    let active = db::get_kv(conn, KV_ACTIVE_BUILD).ok().flatten();
    let changes = load_local_changes(conn);
    Pob2InstallInfo {
        installed: install.is_some(),
        has_lua51: install.as_ref().map(|d| d.join("lua51.dll").is_file()).unwrap_or(false),
        install_dir: install.map(|d| d.to_string_lossy().to_string()),
        builds_dir: builds.map(|d| d.to_string_lossy().to_string()),
        active_build_path: active,
        local_changes_count: changes.len(),
    }
}

pub fn list_pob2_builds(builds_override: &str) -> Result<Vec<Pob2BuildSummary>, String> {
    let Some(base) = auto_detect_pob2_builds_dir(builds_override) else {
        return Ok(Vec::new());
    };
    let mut xml_paths: Vec<PathBuf> = Vec::new();
    if let Ok(rd) = std::fs::read_dir(&base) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("xml"))
                    .unwrap_or(false)
            {
                xml_paths.push(p);
            } else if p.is_dir() && xml_paths.len() < 200 {
                if let Ok(sub) = std::fs::read_dir(&p) {
                    for se in sub.flatten() {
                        let sp = se.path();
                        if sp.is_file()
                            && sp
                                .extension()
                                .and_then(|e| e.to_str())
                                .map(|e| e.eq_ignore_ascii_case("xml"))
                                .unwrap_or(false)
                        {
                            xml_paths.push(sp);
                        }
                    }
                }
            }
            if xml_paths.len() >= 200 {
                break;
            }
        }
    }

    let mut out = Vec::new();
    for p in xml_paths {
        let Ok(xml) = read_safe_pob2_xml(&p) else { continue };
        let Ok(parsed) = parse_pob2_xml_summary(&xml, &p) else { continue };
        let meta = std::fs::metadata(&p).ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_at = meta
            .and_then(|m| m.modified().ok())
            .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339())
            .unwrap_or_default();
        let file_name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("build.xml")
            .to_string();
        if file_name.eq_ignore_ascii_case("settings.xml") {
            continue;
        }
        out.push(Pob2BuildSummary {
            file_name,
            path: parsed.path,
            name: parsed.name,
            class_name: parsed.class_name,
            ascendancy: parsed.ascendancy,
            level: parsed.level,
            main_socket_group: parsed.main_socket_group,
            modified_at,
            size_bytes,
        });
    }
    out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(out)
}

pub fn set_active_pob2_build(
    conn: &Connection,
    build_path: &str,
    builds_override: &str,
) -> Result<Pob2ParsedBuild, String> {
    let valid_path = validate_build_xml_path(build_path, builds_override)?;
    let xml = read_safe_pob2_xml(&valid_path)?;
    let parsed = parse_pob2_xml_summary(&xml, &valid_path)?;
    db::set_kv(conn, KV_ACTIVE_BUILD, &valid_path.to_string_lossy())?;
    // Switching build resets pending local equip diffs from the previous character
    save_local_changes(conn, &[])?;
    Ok(parsed)
}

pub fn get_active_pob2_build(
    conn: &Connection,
    builds_override: &str,
) -> Result<Option<(Pob2ParsedBuild, Vec<Pob2LocalEquipChange>)>, String> {
    let Some(saved) = db::get_kv(conn, KV_ACTIVE_BUILD)? else {
        return Ok(None);
    };
    let valid_path = match validate_build_xml_path(&saved, builds_override) {
        Ok(p) => p,
        Err(_) => return Ok(None),
    };
    let xml = read_safe_pob2_xml(&valid_path)?;
    let mut parsed = parse_pob2_xml_summary(&xml, &valid_path)?;
    let changes = load_local_changes(conn);
    // Apply local equip overrides to summary item list so UI reflects Equipped changes immediately
    for ch in &changes {
        let (rarity, name, base_type, ilvl, rlvl, implicits, mods, raw_text) =
            parse_item_raw_block(&ch.raw_item_text);
        if let Some(existing) = parsed.items.iter_mut().find(|it| it.slot == ch.slot) {
            existing.rarity = rarity;
            existing.name = if ch.item_name.is_empty() { name } else { ch.item_name.clone() };
            existing.base_type = base_type;
            existing.item_level = ilvl;
            existing.required_level = rlvl;
            existing.implicits = implicits;
            existing.mods = mods;
            existing.raw_text = raw_text;
        } else {
            parsed.items.push(Pob2EquippedItem {
                slot: ch.slot.clone(),
                id: ch.id.clone(),
                rarity,
                name: if ch.item_name.is_empty() { name } else { ch.item_name.clone() },
                base_type,
                raw_text,
                item_level: ilvl,
                required_level: rlvl,
                weapon_set: ch.weapon_set,
                mods,
                implicits,
            });
        }
    }
    Ok(Some((parsed, changes)))
}

pub fn equip_local_item(
    conn: &Connection,
    builds_override: &str,
    slot: &str,
    item_name: &str,
    raw_item_text: &str,
    weapon_set: Option<i64>,
) -> Result<Vec<Pob2LocalEquipChange>, String> {
    let slot_trim = slot.trim();
    if slot_trim.is_empty() || slot_trim.len() > 64 || slot_trim.chars().any(|c| c.is_control()) {
        return Err("Invalid equipment slot name".to_string());
    }
    if raw_item_text.len() > 32 * 1024 {
        return Err("Item text exceeds 32 KB limit".to_string());
    }
    let active = get_active_pob2_build(conn, builds_override)?
        .ok_or_else(|| "Select an active PoB2 build first".to_string())?;
    let replaced_name = active
        .0
        .items
        .iter()
        .find(|i| i.slot == slot_trim)
        .map(|i| i.name.clone());

    let mut changes = active.1;
    changes.retain(|c| c.slot != slot_trim);
    if changes.len() >= MAX_POB2_LOCAL_CHANGES {
        changes.remove(0);
    }
    changes.push(Pob2LocalEquipChange {
        id: format!("local-{}", chrono::Utc::now().timestamp_millis()),
        slot: slot_trim.to_string(),
        item_name: item_name.trim().chars().take(120).collect(),
        replaced_name,
        raw_item_text: raw_item_text.to_string(),
        weapon_set,
        equipped_at: chrono::Utc::now().to_rfc3339(),
    });
    save_local_changes(conn, &changes)?;
    Ok(changes)
}

pub fn undo_local_changes(conn: &Connection, slot: Option<&str>) -> Result<Vec<Pob2LocalEquipChange>, String> {
    let mut changes = load_local_changes(conn);
    if let Some(s) = slot {
        changes.retain(|c| c.slot != s);
    } else {
        changes.clear();
    }
    save_local_changes(conn, &changes)?;
    Ok(changes)
}

fn make_temp_dir(prefix: &str) -> Result<TempDirGuard, String> {
    let mut nonce = [0u8; 8];
    getrandom::getrandom(&mut nonce).map_err(|e| format!("CSPRNG failed: {e}"))?;
    let hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let dir = std::env::temp_dir().join(format!("{prefix}_{hex}"));
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating temp dir: {e}"))?;
    Ok(TempDirGuard(dir))
}

/// Runs PoB2's own shipped x64 `lua51.dll` in an isolated child process (`poe2-nexus.exe --pob2-headless`).
pub fn execute_pob2_headless(
    install_dir: &Path,
    request_payload: &Value,
) -> Result<Value, String> {
    let _guard = POB2_MUTEX.lock().map_err(|_| "PoB2 mutex poisoned".to_string())?;
    let tmp = make_temp_dir("poe2_nexus_pob2")?;
    let req_path = tmp.0.join("req.json");
    let resp_path = tmp.0.join("resp.json");
    let user_dir = tmp.0.join("user");
    std::fs::create_dir_all(&user_dir).map_err(|e| e.to_string())?;

    let req_bytes = serde_json::to_vec(request_payload).map_err(|e| e.to_string())?;
    std::fs::write(&req_path, &req_bytes).map_err(|e| e.to_string())?;

    let exe = std::env::current_exe().map_err(|e| format!("Cannot resolve current exe: {e}"))?;
    let mut child = std::process::Command::new(exe)
        .arg("--pob2-headless")
        .arg(install_dir)
        .arg(&req_path)
        .arg(&resp_path)
        .arg(&user_dir)
        .current_dir(install_dir)
        .spawn()
        .map_err(|e| format!("Failed spawning PoB2 headless helper: {e}"))?;

    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !resp_path.is_file() {
                    return Err(format!(
                        "PoB2 headless helper exited with {status} without response"
                    ));
                }
                let raw = std::fs::read(&resp_path).map_err(|e| e.to_string())?;
                if raw.len() > 2 * 1024 * 1024 {
                    return Err("PoB2 headless response exceeded 2 MB limit".to_string());
                }
                return serde_json::from_slice(&raw)
                    .map_err(|e| format!("Invalid PoB2 headless JSON response: {e}"));
            }
            Ok(None) => {
                if start.elapsed() > Duration::from_secs(POB2_WORKER_TIMEOUT_SECS) {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("PoB2 headless calculation timed out (15s)".to_string());
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => {
                let _ = child.kill();
                return Err(format!("Failed polling PoB2 headless helper: {e}"));
            }
        }
    }
}

/// Entrypoint invoked by `main.rs` when spawned with `--pob2-headless <install_dir> <req> <resp> <user>`.
#[cfg(target_os = "windows")]
pub fn run_pob2_headless_worker(args: &[String]) -> i32 {
    use std::ffi::{c_char, c_int, c_void, CString, OsStr};
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::FreeLibrary;
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryW, SetDllDirectoryW,
    };

    if args.len() != 4 {
        return 2;
    }
    let install_dir = PathBuf::from(&args[0]);
    let req_path = &args[1];
    let resp_path = &args[2];
    let user_dir = &args[3];

    if !validate_pob2_install_dir(&install_dir) {
        let _ = std::fs::write(resp_path, r#"{"ok":false,"error":"Invalid PoB2 install dir"}"#);
        return 3;
    }
    let _ = std::env::set_current_dir(&install_dir);

    let wide_dir: Vec<u16> = OsStr::new(&install_dir).encode_wide().chain(Some(0)).collect();
    let dll_path = install_dir.join("lua51.dll");
    let wide_dll: Vec<u16> = OsStr::new(&dll_path).encode_wide().chain(Some(0)).collect();

    type LuaState = *mut c_void;
    type FnNewState = unsafe extern "C" fn() -> LuaState;
    type FnOpenLibs = unsafe extern "C" fn(LuaState);
    type FnClose = unsafe extern "C" fn(LuaState);
    type FnLoadBuffer = unsafe extern "C" fn(LuaState, *const c_char, usize, *const c_char) -> c_int;
    type FnPCall = unsafe extern "C" fn(LuaState, c_int, c_int, c_int) -> c_int;
    type FnPushString = unsafe extern "C" fn(LuaState, *const c_char);
    type FnSetField = unsafe extern "C" fn(LuaState, c_int, *const c_char);
    type FnToLString = unsafe extern "C" fn(LuaState, c_int, *mut usize) -> *const c_char;

    const LUA_GLOBALSINDEX: c_int = -10002;

    unsafe {
        SetDllDirectoryW(wide_dir.as_ptr());
        let hmod = LoadLibraryW(wide_dll.as_ptr());
        if hmod.is_null() {
            let _ = std::fs::write(resp_path, r#"{"ok":false,"error":"Failed loading PoB2 lua51.dll"}"#);
            return 4;
        }

        macro_rules! sym {
            ($name:literal, $ty:ty) => {{
                let cname = CString::new($name).unwrap();
                let ptr = GetProcAddress(hmod, cname.as_ptr() as *const u8);
                match ptr {
                    Some(p) => std::mem::transmute::<_, $ty>(p),
                    None => {
                        FreeLibrary(hmod);
                        let _ = std::fs::write(
                            resp_path,
                            format!(r#"{{"ok":false,"error":"Missing symbol {} in lua51.dll"}}"#, $name),
                        );
                        return 5;
                    }
                }
            }};
        }

        let lua_newstate: FnNewState = sym!("luaL_newstate", FnNewState);
        let lua_openlibs: FnOpenLibs = sym!("luaL_openlibs", FnOpenLibs);
        let lua_close: FnClose = sym!("lua_close", FnClose);
        let lua_loadbuffer: FnLoadBuffer = sym!("luaL_loadbuffer", FnLoadBuffer);
        let lua_pcall: FnPCall = sym!("lua_pcall", FnPCall);
        let lua_pushstring: FnPushString = sym!("lua_pushstring", FnPushString);
        let lua_setfield: FnSetField = sym!("lua_setfield", FnSetField);
        let lua_tolstring: FnToLString = sym!("lua_tolstring", FnToLString);

        let l = lua_newstate();
        if l.is_null() {
            FreeLibrary(hmod);
            let _ = std::fs::write(resp_path, r#"{"ok":false,"error":"luaL_newstate returned null"}"#);
            return 6;
        }
        lua_openlibs(l);

        let set_global_str = |key: &str, val: &str| {
            let ck = CString::new(key).unwrap_or_else(|_| CString::new("ERR").unwrap());
            let cv = CString::new(val).unwrap_or_else(|_| CString::new("").unwrap());
            lua_pushstring(l, cv.as_ptr());
            lua_setfield(l, LUA_GLOBALSINDEX, ck.as_ptr());
        };

        set_global_str("NEXUS_INSTALL_PATH", &install_dir.to_string_lossy().replace('\\', "/"));
        set_global_str("NEXUS_REQ_PATH", &req_path.replace('\\', "/"));
        set_global_str("NEXUS_RESP_PATH", &resp_path.replace('\\', "/"));
        set_global_str("NEXUS_USER_PATH", &user_dir.replace('\\', "/"));

        let chunk_name = CString::new("pob2_headless.lua").unwrap();
        let rc_load = lua_loadbuffer(
            l,
            POB2_HEADLESS_LUA.as_ptr() as *const c_char,
            POB2_HEADLESS_LUA.len(),
            chunk_name.as_ptr(),
        );
        let rc = if rc_load != 0 {
            rc_load
        } else {
            lua_pcall(l, 0, 0, 0)
        };

        if rc != 0 && !Path::new(resp_path).is_file() {
            let mut len: usize = 0;
            let err_ptr = lua_tolstring(l, -1, &mut len);
            let err_msg = if !err_ptr.is_null() && len > 0 {
                let slice = std::slice::from_raw_parts(err_ptr as *const u8, len);
                String::from_utf8_lossy(slice).to_string()
            } else {
                "Unknown Lua error".to_string()
            };
            let json = serde_json::json!({ "ok": false, "error": err_msg });
            let _ = std::fs::write(resp_path, json.to_string());
        }

        lua_close(l);
        FreeLibrary(hmod);
        if rc == 0 { 0 } else { 1 }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn run_pob2_headless_worker(_args: &[String]) -> i32 {
    1
}

/// High-level compare helper (retained for tests / CLI integration).
#[allow(dead_code)]
pub fn compare_item(
    conn: &Connection,
    install_override: &str,
    builds_override: &str,
    item_text: &str,
    translated_text: Option<&str>,
) -> Result<Value, String> {
    let effective_text = if let Some(tr) = translated_text.filter(|s| !s.trim().is_empty()) {
        verify_translated_numbers(item_text, tr)?;
        tr
    } else {
        item_text
    };

    let Some(install_dir) = auto_detect_pob2_install(install_override) else {
        return Ok(serde_json::json!({
            "ok": false,
            "source": "fallback_deterministic",
            "reason": "Path of Building 2 installation not detected on this PC."
        }));
    };
    let Some((build, changes)) = get_active_pob2_build(conn, builds_override)? else {
        return Ok(serde_json::json!({
            "ok": false,
            "source": "fallback_deterministic",
            "reason": "No active PoB2 build selected (Build Planner → PoB2 Audit)."
        }));
    };

    let xml = read_safe_pob2_xml(Path::new(&build.path))?;
    let req = serde_json::json!({
        "action": "compare",
        "xml": xml,
        "itemText": effective_text,
        "localChanges": changes,
    });
    let mut resp = execute_pob2_headless(&install_dir, &req)?;
    if resp.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        if let Some(obj) = resp.as_object_mut() {
            obj.insert("source".to_string(), Value::String("pob2_headless".to_string()));
            obj.insert("buildName".to_string(), Value::String(build.name));
            obj.insert("buildLevel".to_string(), Value::from(build.level));
        }
    }
    Ok(resp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_translated_numbers_strictly() {
        assert!(verify_translated_numbers(
            "+106 zu maximalem Leben\n+44% Feuerwiderstand\n1,234 Rüstung",
            "+106 to maximum Life\n+44% to Fire Resistance\n1234 Armour"
        )
        .is_ok());

        assert!(verify_translated_numbers(
            "+106 to maximum Life",
            "+109 to maximum Life"
        )
        .is_err());

        assert!(verify_translated_numbers(
            "+44% to Fire Resistance\n+38% to Cold Resistance",
            "+44% to Fire Resistance"
        )
        .is_err());
    }

    #[test]
    fn rejects_xxe_pob2_xml() {
        let tmp = std::env::temp_dir().join(format!(
            "poe2_nexus_xxe_{}.xml",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::write(&tmp, "<!DOCTYPE foo [<!ENTITY x \"y\">]><PathOfBuilding2/>").unwrap();
        assert!(read_safe_pob2_xml(&tmp).is_err());
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn parses_pob2_xml_summary_and_items() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build className="Duelist" ascendClassName="Master at Arms" level="73" mainSocketGroup="1">
    <PlayerStat stat="TotalEHP" value="3666.5"/>
    <PlayerStat stat="Life" value="1758"/>
    <PlayerStat stat="FireResist" value="31"/>
  </Build>
  <Items>
    <Item id="4">
      Rarity: RARE
Morbid Shroud
Vaal Cuirass
Item Level: 53
LevelReq: 37
Implicits: 1
{enchant}{rune}+18% to Fire Resistance
+116 to maximum Life
+28% to Fire Resistance
    </Item>
    <ItemSet id="1" weaponSet="2">
      <Slot itemId="4" name="Body Armour"/>
      <Slot itemId="0" name="Helmet"/>
    </ItemSet>
  </Items>
</PathOfBuilding2>"#;
        let parsed = parse_pob2_xml_summary(xml, Path::new("C:\\Builds\\test.xml")).unwrap();
        assert_eq!(parsed.level, 73);
        assert_eq!(parsed.class_name, "Duelist");
        assert_eq!(parsed.active_weapon_set, 2);
        assert_eq!(*parsed.stats.get("Life").unwrap(), 1758.0);
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].slot, "Body Armour");
        assert_eq!(parsed.items[0].implicits.len(), 1);
        assert_eq!(parsed.items[0].mods.len(), 2);
    }

    #[test]
    fn parses_clipboard_item_block_for_local_equip_override() {
        let clip = "Item Class: Rings\nRarity: Rare\nStorm Loop\nTopaz Ring\n--------\nItem Level: 72\n--------\n+28% to Lightning Resistance (implicit)\n--------\n{ Prefix Modifier \"Prime\" }\n+110 to maximum Life\n+40% to Fire Resistance\nCorrupted";
        let (rarity, name, base, ilvl, _rlvl, implicits, mods, _raw) = parse_item_raw_block(clip);
        assert_eq!(rarity, "Rare");
        assert_eq!(name, "Storm Loop");
        assert_eq!(base, "Topaz Ring");
        assert_eq!(ilvl, Some(72));
        assert_eq!(implicits, vec!["+28% to Lightning Resistance (implicit)"]);
        assert_eq!(mods, vec!["+110 to maximum Life", "+40% to Fire Resistance"]);
    }
}
