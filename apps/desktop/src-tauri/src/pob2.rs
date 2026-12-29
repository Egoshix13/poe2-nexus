use crate::{db, ggg};
use base64::{
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD},
    Engine as _,
};
use flate2::read::ZlibDecoder;
use reqwest::Url;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::{
    atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
    mpsc, Mutex, OnceLock,
};
use std::time::{Duration, Instant};

const POB2_HEADLESS_LUA: &str = include_str!("../lua/pob2_headless.lua");
const DAEMON_FRAME_PREFIX: &str = "__NX_POB2_FRAME__";
const POB2_DAEMON_IDLE_TIMEOUT_SECS: u64 = 300; // Reap idle warm daemon after 5 minutes
const POB2_DAEMON_BOOT_TIMEOUT_SECS: u64 = 18;
const MAX_POB2_XML_BYTES: u64 = 2 * 1024 * 1024;
const MAX_POBBIN_CODE_BYTES: usize = 512 * 1024;
const MAX_POB2_RESP_BYTES: u64 = 4 * 1024 * 1024;
const MAX_POB2_PLAYER_STATS: usize = 512;
const MAX_POB2_ITEMS: usize = 2048;
const MAX_POB2_EQUIPPED_SLOTS: usize = 64;
const MAX_POB2_PASSIVES: usize = 512;
const MAX_POB2_SKILL_GROUPS: usize = 24;
const MAX_POB2_GEMS_PER_GROUP: usize = 12;
const MAX_POB2_CLONED_ITEM_BYTES: usize = 2 * 1024 * 1024;
const MAX_POB2_LOCAL_CHANGES: usize = 32;
const POB2_WORKER_TIMEOUT_SECS: u64 = 20;
const KV_ACTIVE_BUILD: &str = "pob2_active_build_path";
const KV_LOCAL_CHANGES: &str = "pob2_local_changes_v1";
const KV_STAT_WEIGHTS: &str = "pob2_stat_weights_v1";

static POB2_MUTEX: Mutex<()> = Mutex::new(());
static POB2_DAEMON: OnceLock<Mutex<Option<Pob2Daemon>>> = OnceLock::new();
static POB2_SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);
static ACTIVE_POB2_CHILD_PID: AtomicU32 = AtomicU32::new(0);
static LOCAL_EQUIP_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pob2BatchCompareItem {
    pub id: String,
    pub item_text: String,
    pub slot_hint: Option<String>,
}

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pob2SkillGem {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quality: Option<u32>,
    pub enabled: bool,
    pub is_support: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pob2SkillGroup {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main_active_skill: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_skill: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub support_gems: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gems: Vec<Pob2SkillGem>,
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub passives: Vec<u32>,
    #[serde(rename = "weaponSet1Passives", default, skip_serializing_if = "Vec::is_empty")]
    pub weapon_set_1_passives: Vec<u32>,
    #[serde(rename = "weaponSet2Passives", default, skip_serializing_if = "Vec::is_empty")]
    pub weapon_set_2_passives: Vec<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub skills: Vec<Pob2SkillGroup>,
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Strips Windows verbatim drive prefix (`\\?\C:\...` -> `C:\...`) while NEVER touching UNC
/// paths (`\\?\UNC\...`) or device paths (`\\.\...`), keeping network shares strictly blocked.
fn strip_win_drive_verbatim(raw: &str) -> &str {
    let bytes = raw.as_bytes();
    if bytes.len() >= 7
        && &bytes[0..4] == br"\\?\"
        && bytes[4].is_ascii_alphabetic()
        && bytes[5] == b':'
        && (bytes[6] == b'\\' || bytes[6] == b'/')
    {
        &raw[4..]
    } else {
        raw
    }
}

fn clean_canonical_path(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    let stripped = strip_win_drive_verbatim(&s);
    if stripped.len() != s.len() {
        PathBuf::from(stripped)
    } else {
        p
    }
}

fn has_unc_or_device_prefix(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.starts_with(r"\\")
        || trimmed.starts_with("//")
        || trimmed.starts_with(r"\\?\")
        || trimmed.starts_with(r"\\.\")
}

/// Detects symbolic links and NTFS directory junctions without rejecting Windows 10/11
/// OneDrive Files On-Demand cloud placeholders (non-surrogate `IO_REPARSE_TAG_CLOUD*`).
fn is_symlink_or_reparse(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return true;
    };
    meta.file_type().is_symlink()
}

fn normalize_dir_for_check(p: &Path) -> String {
    let mut s = p.to_string_lossy().replace('/', "\\").to_ascii_lowercase();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        s = rest.to_string();
    }
    while s.contains("\\\\") {
        s = s.replace("\\\\", "\\");
    }
    s
}

fn is_disallowed_pob2_dir(p: &Path) -> bool {
    let raw = p.to_string_lossy();
    if raw.trim().is_empty()
        || raw.chars().any(|c| c.is_control() || c == ';')
        || !p.is_absolute()
    {
        return true;
    }
    // Check raw string for UNC/device before stripping verbatim prefix on canonical paths
    let lower_raw = raw.replace('/', "\\").to_ascii_lowercase();
    if lower_raw.starts_with(r"\\?\unc\") || lower_raw.starts_with(r"\\.\") {
        return true;
    }
    if lower_raw.starts_with(r"\\") && !lower_raw.starts_with(r"\\?\") {
        return true;
    }
    let norm = normalize_dir_for_check(p);
    // Reject Windows/system/store/app-data/Downloads across any drive letter
    let tail = if norm.len() >= 2 && norm.as_bytes()[1] == b':' {
        &norm[2..]
    } else {
        &norm
    };
    tail == r"\windows"
        || tail.starts_with(r"\windows\")
        || tail.starts_with(r"\program files\windowsapps")
        || tail.starts_with(r"\system32")
        || tail.starts_with(r"\syswow64")
        || norm.contains(r"\appdata\roaming\dev.poe2nexus.app")
        || norm.contains(r"\windows\system32")
        || norm.contains(r"\windows\syswow64")
        || norm.ends_with(r"\downloads")
        || norm.contains(r"\downloads\")
}

/// Validates a user-provided PoB2 directory override before saving settings.
pub fn validate_pob2_dir_override(raw: &str, require_install_files: bool) -> Result<(), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed.len() > 512 {
        return Err("PoB2 directory path is too long".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c == ';') {
        return Err("PoB2 directory path contains invalid characters".to_string());
    }
    if has_unc_or_device_prefix(trimmed) {
        return Err("Network (UNC) and device paths are not allowed for PoB2".to_string());
    }
    let p = PathBuf::from(trimmed);
    if !p.is_absolute() || is_disallowed_pob2_dir(&p) {
        return Err("PoB2 directory path is disallowed".to_string());
    }
    if !p.exists() {
        return Err("PoB2 directory does not exist".to_string());
    }
    if is_symlink_or_reparse(&p) {
        return Err("Symlink or junction directories are not allowed for PoB2".to_string());
    }
    let canon = std::fs::canonicalize(&p)
        .map_err(|e| format!("Unable to resolve PoB2 directory: {e}"))?;
    let clean = clean_canonical_path(canon);
    if is_disallowed_pob2_dir(&clean) {
        return Err("Resolved PoB2 directory path is disallowed".to_string());
    }
    if !clean.is_dir() {
        return Err("PoB2 path must be a directory".to_string());
    }
    if require_install_files && validate_pob2_install_dir(&clean).is_none() {
        return Err("Directory must contain Launch.lua, Modules/, and lua51.dll".to_string());
    }
    Ok(())
}

pub fn validate_pob2_install_dir(dir: &Path) -> Option<PathBuf> {
    let raw = dir.to_string_lossy();
    if raw.trim().is_empty()
        || raw.chars().any(|c| c.is_control() || c == ';')
        || has_unc_or_device_prefix(raw.trim())
        || is_disallowed_pob2_dir(dir)
        || is_symlink_or_reparse(dir)
    {
        return None;
    }
    let canon = std::fs::canonicalize(dir).ok()?;
    if is_disallowed_pob2_dir(&canon) || !canon.is_dir() {
        return None;
    }
    let launch = canon.join("Launch.lua");
    let modules = canon.join("Modules");
    let dll = canon.join("lua51.dll");
    if is_symlink_or_reparse(&launch)
        || is_symlink_or_reparse(&modules)
        || is_symlink_or_reparse(&dll)
    {
        return None;
    }
    if launch.is_file() && modules.is_dir() && dll.is_file() {
        Some(clean_canonical_path(canon))
    } else {
        None
    }
}

pub fn auto_detect_pob2_install(override_dir: &str) -> Option<PathBuf> {
    let trimmed = override_dir.trim();
    if !trimmed.is_empty() {
        if trimmed.chars().any(|c| c.is_control() || c == ';')
            || has_unc_or_device_prefix(trimmed)
        {
            return None;
        }
        return validate_pob2_install_dir(Path::new(trimmed));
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

    candidates
        .into_iter()
        .find_map(|p| validate_pob2_install_dir(&p))
}

pub fn auto_detect_pob2_builds_dir(override_dir: &str) -> Option<PathBuf> {
    let trimmed = override_dir.trim();
    if !trimmed.is_empty() {
        if trimmed.chars().any(|c| c.is_control() || c == ';')
            || has_unc_or_device_prefix(trimmed)
        {
            return None;
        }
        let p = PathBuf::from(trimmed);
        if is_disallowed_pob2_dir(&p) || is_symlink_or_reparse(&p) {
            return None;
        }
        let canon = std::fs::canonicalize(&p).ok()?;
        if canon.is_dir() && !is_disallowed_pob2_dir(&canon) {
            return Some(clean_canonical_path(canon));
        }
        return None;
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    let home_path = PathBuf::from(home);
    let doc_roots = [
        home_path.join("Documents").join("Path of Building (PoE2)"),
        home_path
            .join("OneDrive")
            .join("Documents")
            .join("Path of Building (PoE2)"),
    ];
    for docs in doc_roots {
        let builds = docs.join("Builds");
        if builds.is_dir() && !is_symlink_or_reparse(&builds) {
            if let Ok(canon) = std::fs::canonicalize(&builds) {
                return Some(clean_canonical_path(canon));
            }
        }
        if docs.is_dir() && !is_symlink_or_reparse(&docs) {
            if let Ok(canon) = std::fs::canonicalize(&docs) {
                return Some(clean_canonical_path(canon));
            }
        }
    }
    None
}

/// App-managed directory for builds imported via `pobb.in` URL or PoB2 export code.
/// Never touches or modifies Path of Building 2's own `Builds/` folder.
pub fn app_pob2_imports_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return Some(
            PathBuf::from(appdata)
                .join("dev.poe2nexus.app")
                .join("pob2_imports"),
        );
    }

    #[cfg(not(target_os = "windows"))]
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        return Some(
            PathBuf::from(xdg)
                .join("dev.poe2nexus.app")
                .join("pob2_imports"),
        );
    }

    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|home| PathBuf::from(home).join(".poe2nexus").join("pob2_imports"))
}

fn runtime_imports_dir() -> Option<PathBuf> {
    if cfg!(test) {
        None
    } else {
        app_pob2_imports_dir()
    }
}

fn validate_build_xml_path_with_imports(
    raw_path: &str,
    builds_override: &str,
    imports_dir: Option<&Path>,
) -> Result<PathBuf, String> {
    let trimmed = strip_win_drive_verbatim(raw_path.trim());
    if trimmed.is_empty()
        || trimmed.chars().any(|c| c.is_control())
        || has_unc_or_device_prefix(trimmed)
    {
        return Err("Invalid PoB2 build file path".to_string());
    }

    let mut allowed_roots: Vec<PathBuf> = Vec::new();
    if let Some(base_dir) = auto_detect_pob2_builds_dir(builds_override) {
        if let Ok(canon_base) = std::fs::canonicalize(&base_dir) {
            allowed_roots.push(canon_base);
        }
    }
    if let Some(imp_dir) = imports_dir {
        if imp_dir.is_dir() && !is_symlink_or_reparse(imp_dir) {
            if let Ok(canon_imp) = std::fs::canonicalize(imp_dir) {
                allowed_roots.push(canon_imp);
            }
        }
    }
    if allowed_roots.is_empty() {
        return Err("PoB2 Builds directory not found".to_string());
    }

    let candidate = PathBuf::from(trimmed);
    if is_symlink_or_reparse(&candidate) {
        return Err("Symlink PoB2 build files are not allowed".to_string());
    }
    let canon_file = std::fs::canonicalize(&candidate)
        .map_err(|e| format!("Failed resolving PoB2 build XML: {e}"))?;
    if !allowed_roots.iter().any(|root| canon_file.starts_with(root)) {
        return Err(
            "PoB2 build path must reside inside the PoB2 Builds or Nexus Imports directory"
                .to_string(),
        );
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
    Ok(clean_canonical_path(canon_file))
}

fn validate_build_xml_path(raw_path: &str, builds_override: &str) -> Result<PathBuf, String> {
    let imp = runtime_imports_dir();
    validate_build_xml_path_with_imports(raw_path, builds_override, imp.as_deref())
}

fn unescape_xml(raw: &str) -> String {
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn extract_xml_attr(tag: &str, attr: &str) -> Option<String> {
    let bytes = tag.as_bytes();
    let abytes = attr.as_bytes();
    let mut i = 0;
    let mut in_quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = in_quote {
            if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            in_quote = Some(b);
            i += 1;
            continue;
        }
        if i > 0
            && bytes[i - 1].is_ascii_whitespace()
            && i + abytes.len() <= bytes.len()
            && &bytes[i..i + abytes.len()] == abytes
        {
            let mut j = i + abytes.len();
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'=' {
                j += 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && (bytes[j] == b'"' || bytes[j] == b'\'') {
                    let quote = bytes[j];
                    let val_start = j + 1;
                    if let Some(rel_end) = tag[val_start..].find(quote as char) {
                        return Some(unescape_xml(&tag[val_start..val_start + rel_end]));
                    }
                    return None;
                }
            }
        }
        i += 1;
    }
    None
}

fn find_open_tag(xml: &str, from: usize, tag_name: &str) -> Option<usize> {
    let mut pos = from;
    while let Some(rel) = xml[pos..].find(tag_name) {
        let abs = pos + rel;
        let after = abs + tag_name.len();
        if after < xml.len() {
            let b = xml.as_bytes()[after];
            if b.is_ascii_whitespace() || b == b'>' || b == b'/' {
                return Some(abs);
            }
        }
        pos = after;
    }
    None
}

pub fn validate_safe_pob2_xml_content(xml: &str) -> Result<(), String> {
    if (xml.len() as u64) > MAX_POB2_XML_BYTES {
        return Err("PoB2 XML exceeds 2 MB safety limit".to_string());
    }
    let upper = xml.to_ascii_uppercase();
    for forbidden in ["<!DOCTYPE", "<!ENTITY", "<!ATTLIST", "<!ELEMENT", "<!NOTATION", "<XI:INCLUDE"] {
        if upper.contains(forbidden) {
            return Err(format!("Rejected PoB2 XML containing forbidden declaration ({forbidden})"));
        }
    }
    if let Some(decl_end) = xml.find("?>") {
        let decl_upper = xml[..decl_end].to_ascii_uppercase();
        if decl_upper.contains("UTF-16") || decl_upper.contains("UTF-7") {
            return Err("Unsupported PoB2 XML encoding declaration".to_string());
        }
    }
    if !xml.contains("<PathOfBuilding2") && !xml.contains("<PathOfBuilding") {
        return Err("File is not a valid Path of Building 2 XML".to_string());
    }
    Ok(())
}

pub fn read_safe_pob2_xml(path: &Path) -> Result<String, String> {
    if is_symlink_or_reparse(path) {
        return Err("Refusing to read symlink or reparse PoB2 XML".to_string());
    }
    let file = std::fs::File::open(path).map_err(|e| format!("Failed opening PoB2 XML: {e}"))?;
    let meta = file.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_POB2_XML_BYTES {
        return Err("PoB2 XML exceeds 2 MB safety limit".to_string());
    }
    let mut raw = Vec::new();
    file.take(MAX_POB2_XML_BYTES + 1)
        .read_to_end(&mut raw)
        .map_err(|e| format!("Failed reading PoB2 XML: {e}"))?;
    if (raw.len() as u64) > MAX_POB2_XML_BYTES {
        return Err("PoB2 XML exceeds 2 MB safety limit".to_string());
    }
    let xml = String::from_utf8(raw).map_err(|_| "PoB2 XML must be valid UTF-8".to_string())?;
    validate_safe_pob2_xml_content(&xml)?;
    Ok(xml)
}

type ParsedItemRawBlock = (
    String,
    String,
    String,
    Option<i64>,
    Option<i64>,
    Vec<String>,
    Vec<String>,
    String,
);

fn is_item_status_flag_line(line: &str) -> bool {
    matches!(
        line.trim(),
        "Corrupted"
            | "Corrompu"
            | "Corrompue"
            | "Verderbt"
            | "Corrupto"
            | "Осквернено"
            | "Corrompido"
            | "Sanctified"
            | "Sanctifié"
            | "Sanctifiée"
            | "Geheiligt"
            | "Santificado"
            | "Освящено"
            | "Unidentified"
            | "Non identifié"
            | "Non identifiée"
            | "Nicht identifiziert"
            | "Sin identificar"
            | "Неопознано"
            | "Não identificado"
            | "Mirrored"
            | "Reflété"
            | "Reflétée"
            | "Gespiegelt"
            | "Reflejado"
            | "Отражено"
            | "Espelhado"
            | "Split"
            | "Requirements"
            | "Sockets"
    )
}

fn parse_item_raw_block(raw_xml_body: &str) -> ParsedItemRawBlock {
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
        // Ctrl+C / Ctrl+Alt+C PoE2 clipboard format (EN/FR/DE/ES/RU/PT)
        let mut section_idx: usize = 0;
        let mut implicits: Vec<String> = Vec::new();
        let mut mods: Vec<String> = Vec::new();
        for line in &clean_lines {
            if line == "--------" {
                section_idx += 1;
                continue;
            }
            if let Some(rest) = line
                .strip_prefix("Rarity:")
                .or_else(|| line.strip_prefix("Rareté:"))
                .or_else(|| line.strip_prefix("Rareté :"))
                .or_else(|| line.strip_prefix("Seltenheit:"))
                .or_else(|| line.strip_prefix("Rareza:"))
                .or_else(|| line.strip_prefix("Редкость:"))
                .or_else(|| line.strip_prefix("Raridade:"))
            {
                rarity = rest.trim().to_string();
                continue;
            }
            if let Some(rest) = line
                .strip_prefix("Item Level:")
                .or_else(|| line.strip_prefix("Niveau de l'objet:"))
                .or_else(|| line.strip_prefix("Niveau de l'objet :"))
                .or_else(|| line.strip_prefix("Niveau de l’objet:"))
                .or_else(|| line.strip_prefix("Niveau de l’objet :"))
                .or_else(|| line.strip_prefix("Gegenstandsstufe:"))
                .or_else(|| line.strip_prefix("Nivel de objeto:"))
                .or_else(|| line.strip_prefix("Уровень предмета:"))
                .or_else(|| line.strip_prefix("Nível do Item:"))
            {
                item_level = rest.trim().parse().ok();
                continue;
            }
            if let Some(rest) = line.strip_prefix("LevelReq:") {
                req_level = rest.trim().parse().ok();
                continue;
            }
            if let Some(rest) = line
                .strip_prefix("Level:")
                .or_else(|| line.strip_prefix("Niveau:"))
                .or_else(|| line.strip_prefix("Niveau :"))
                .or_else(|| line.strip_prefix("Stufe:"))
                .or_else(|| line.strip_prefix("Nivel:"))
                .or_else(|| line.strip_prefix("Уровень:"))
                .or_else(|| line.strip_prefix("Nível:"))
            {
                if req_level.is_none() {
                    req_level = rest.split_whitespace().next().and_then(|s| s.parse().ok());
                }
                continue;
            }
            if section_idx == 0 {
                if !line.contains(':') && !line.starts_with('{') {
                    title_lines.push(line.clone());
                }
                continue;
            }
            let lower = line.to_lowercase();
            let is_grants_or_bonded = lower.starts_with("grants skill:")
                || lower.starts_with("octroie l'aptitude")
                || lower.starts_with("confère l'aptitude")
                || lower.starts_with("gewährt fertigkeit:")
                || lower.starts_with("otorga la habilidad:")
                || lower.starts_with("дарует умение:")
                || lower.starts_with("concede a habilidade:")
                || lower.starts_with("bonded:")
                || lower.starts_with("lié :")
                || lower.starts_with("lié:");
            if line.starts_with('{')
                || (line.contains(':') && !is_grants_or_bonded)
                || is_item_status_flag_line(line)
            {
                continue;
            }
            if lower.contains("(implicit)")
                || lower.contains("(implicite)")
                || lower.contains("(implizit)")
                || lower.contains("(implícito)")
                || lower.contains("(собственное)")
                || lower.contains("(enchant)")
                || lower.contains("(enchantement)")
                || lower.contains("(verzauberung)")
                || lower.contains("(encantamiento)")
                || lower.contains("(зачарование)")
                || lower.contains("(encantamento)")
                || lower.contains("(rune)")
                || lower.contains("(augment)")
                || lower.contains("(augmenté)")
            {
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
            if !line.contains(':') && !line.starts_with('{') && !is_item_status_flag_line(line) {
                title_lines.push(line.clone());
            }
        } else if !is_item_status_flag_line(line)
            && !line.starts_with("Note:")
            && !line.starts_with("Radius:")
            && !line.starts_with("Limited to:")
        {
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

    if let Some(b_start) = find_open_tag(xml, 0, "<Build") {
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
    let mut stat_count: usize = 0;
    while stat_count < MAX_POB2_PLAYER_STATS {
        let Some(abs) = find_open_tag(xml, pos, "<PlayerStat") else {
            break;
        };
        let Some(gt_rel) = xml[abs..].find('>') else {
            break;
        };
        let end = abs + gt_rel + 1;
        let tag = &xml[abs..end];
        if let (Some(stat), Some(val_str)) =
            (extract_xml_attr(tag, "stat"), extract_xml_attr(tag, "value"))
        {
            if let Ok(val) = val_str.parse::<f64>() {
                if val.is_finite() {
                    stats.insert(stat, val);
                    stat_count += 1;
                }
            }
        }
        pos = end;
    }

    if let Some(ms) = stats.get("EffectiveMovementSpeedMod").copied() {
        stats.entry("MovementSpeedMod".to_string()).or_insert(ms);
    }

    // Parse <Item id="..."> blocks with hard count cap
    let mut items_by_id: HashMap<String, Pob2EquippedItem> = HashMap::new();
    let mut ipos = 0;
    while items_by_id.len() < MAX_POB2_ITEMS {
        let Some(abs) = find_open_tag(xml, ipos, "<Item") else {
            break;
        };
        let Some(open_end) = xml[abs..].find('>') else { break };
        let open_tag = &xml[abs..abs + open_end + 1];
        if open_tag.ends_with("/>") {
            ipos = abs + open_end + 1;
            continue;
        }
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

    // Respect <Items activeItemSet="..."> when choosing active <ItemSet>
    let target_item_set_id = find_open_tag(xml, 0, "<Items").and_then(|ist| {
        let end = xml[ist..].find('>')?;
        extract_xml_attr(&xml[ist..ist + end + 1], "activeItemSet")
    });

    let mut chosen_set_block: Option<&str> = None;
    let mut first_set_block: Option<(&str, Option<i64>)> = None;
    let mut set_pos = 0;
    let mut set_count = 0;
    while set_count < 32 {
        let Some(s_start) = find_open_tag(xml, set_pos, "<ItemSet") else {
            break;
        };
        let Some(gt_rel) = xml[s_start..].find('>') else {
            break;
        };
        let open_end = s_start + gt_rel + 1;
        let open_tag = &xml[s_start..open_end];
        let s_ws = extract_xml_attr(open_tag, "weaponSet")
            .and_then(|s| s.parse().ok())
            .or_else(|| {
                if extract_xml_attr(open_tag, "useSecondWeaponSet").as_deref() == Some("true") {
                    Some(2)
                } else {
                    None
                }
            });
        let s_id = extract_xml_attr(open_tag, "id");
        let is_self_closing = open_tag.trim_end().ends_with("/>");
        let (block, next_pos) = if is_self_closing {
            ("", open_end)
        } else {
            let s_end = xml[open_end..]
                .find("</ItemSet>")
                .map(|e| open_end + e)
                .unwrap_or(xml.len());
            (&xml[open_end..s_end], if s_end < xml.len() { s_end + 10 } else { xml.len() })
        };
        if first_set_block.is_none() {
            first_set_block = Some((block, s_ws));
        }
        if target_item_set_id.is_some() && s_id == target_item_set_id {
            if let Some(ws) = s_ws {
                active_weapon_set = ws;
            }
            chosen_set_block = Some(block);
            break;
        }
        set_pos = next_pos;
        set_count += 1;
    }

    let set_block = if let Some(b) = chosen_set_block {
        b
    } else if let Some((b, ws)) = first_set_block {
        if let Some(w) = ws {
            active_weapon_set = w;
        }
        b
    } else {
        xml
    };

    let mut equipped: Vec<Pob2EquippedItem> = Vec::new();
    let mut total_cloned_bytes: usize = 0;
    let mut spos = 0;
    while equipped.len() < MAX_POB2_EQUIPPED_SLOTS {
        let Some(abs) = find_open_tag(set_block, spos, "<Slot") else {
            break;
        };
        let Some(gt_rel) = set_block[abs..].find('>') else {
            break;
        };
        let end = abs + gt_rel + 1;
        let tag = &set_block[abs..end];
        if let (Some(slot_name), Some(item_id)) =
            (extract_xml_attr(tag, "name"), extract_xml_attr(tag, "itemId"))
        {
            if item_id != "0" && !item_id.is_empty() {
                if let Some(src_item) = items_by_id.get(&item_id) {
                    let est = src_item.raw_text.len()
                        + src_item.mods.iter().map(|m| m.len()).sum::<usize>();
                    if total_cloned_bytes.saturating_add(est) > MAX_POB2_CLONED_ITEM_BYTES {
                        break;
                    }
                    total_cloned_bytes = total_cloned_bytes.saturating_add(est);
                    let mut item = src_item.clone();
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
        spos = end;
    }

    let (passives, weapon_set_1_passives, weapon_set_2_passives) = parse_pob2_xml_passives(xml);
    let skills = parse_pob2_xml_skills(xml);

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
        passives,
        weapon_set_1_passives,
        weapon_set_2_passives,
        skills,
    })
}

/// Quote-aware end-of-open-tag locator so attribute values containing `>` (e.g. `title="Lv 80 -> 95"`)
/// never truncate tag extraction.
fn find_tag_end(xml: &str, start: usize) -> Option<usize> {
    let bytes = xml.as_bytes();
    let mut i = start;
    let mut in_quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = in_quote {
            if b == q {
                in_quote = None;
            }
        } else if b == b'"' || b == b'\'' {
            in_quote = Some(b);
        } else if b == b'>' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn parse_node_id_csv(raw: &str, out: &mut Vec<u32>, seen: &mut HashSet<u32>, cap: usize) {
    for tok in raw.split(|c: char| c == ',' || c.is_ascii_whitespace()) {
        if out.len() >= cap {
            break;
        }
        let t = tok.trim();
        if t.is_empty() {
            continue;
        }
        if let Ok(id) = t.parse::<u32>() {
            if seen.insert(id) {
                out.push(id);
            }
        }
    }
}

/// Bounded extraction of active `<Spec>` passive nodes + weapon-set node lists from `<Tree>`.
fn parse_pob2_xml_passives(xml: &str) -> (Vec<u32>, Vec<u32>, Vec<u32>) {
    let Some(tree_start) = find_open_tag(xml, 0, "<Tree") else {
        return (Vec::new(), Vec::new(), Vec::new());
    };
    let Some(tree_open_end) = find_tag_end(xml, tree_start) else {
        return (Vec::new(), Vec::new(), Vec::new());
    };
    let tree_open_tag = &xml[tree_start..tree_open_end];
    if tree_open_tag.trim_end().ends_with("/>") {
        return (Vec::new(), Vec::new(), Vec::new());
    }
    let tree_end = xml[tree_open_end..]
        .find("</Tree>")
        .map(|rel| tree_open_end + rel)
        .unwrap_or(xml.len());
    let tree_block = &xml[tree_open_end..tree_end];

    let active_spec_raw = extract_xml_attr(tree_open_tag, "activeSpec");
    let active_spec_idx = active_spec_raw
        .as_deref()
        .and_then(|s| s.trim().parse::<usize>().ok())
        .filter(|&n| n >= 1);

    let mut chosen_spec: Option<(&str, &str)> = None;
    let mut first_spec: Option<(&str, &str)> = None;
    let mut pos = 0usize;
    let mut spec_idx = 0usize;

    while spec_idx < 32 {
        let Some(s_start) = find_open_tag(tree_block, pos, "<Spec") else {
            break;
        };
        let Some(s_open_end) = find_tag_end(tree_block, s_start) else {
            break;
        };
        let open_tag = &tree_block[s_start..s_open_end];
        let is_self_closing = open_tag.trim_end().ends_with("/>");
        let (body, next_pos) = if is_self_closing {
            ("", s_open_end)
        } else {
            let s_end = tree_block[s_open_end..]
                .find("</Spec>")
                .map(|rel| s_open_end + rel)
                .unwrap_or(tree_block.len());
            (
                &tree_block[s_open_end..s_end],
                if s_end < tree_block.len() {
                    s_end + 7
                } else {
                    tree_block.len()
                },
            )
        };
        spec_idx += 1;
        if first_spec.is_none() {
            first_spec = Some((open_tag, body));
        }
        let id_match = active_spec_raw
            .as_deref()
            .zip(extract_xml_attr(open_tag, "id"))
            .map(|(want, got)| want.trim() == got.trim())
            .unwrap_or(false);
        if id_match || active_spec_idx == Some(spec_idx) {
            chosen_spec = Some((open_tag, body));
            break;
        }
        pos = next_pos;
    }

    let Some((spec_tag, spec_body)) = chosen_spec.or(first_spec) else {
        return (Vec::new(), Vec::new(), Vec::new());
    };

    let mut passives = Vec::new();
    let mut seen_main = HashSet::new();
    if let Some(nodes_csv) = extract_xml_attr(spec_tag, "nodes") {
        parse_node_id_csv(&nodes_csv, &mut passives, &mut seen_main, MAX_POB2_PASSIVES);
    }

    let mut ws1 = Vec::new();
    let mut seen_ws1 = HashSet::new();
    let mut ws2 = Vec::new();
    let mut seen_ws2 = HashSet::new();

    if let Some(csv) = extract_xml_attr(spec_tag, "weaponSet1Nodes") {
        parse_node_id_csv(&csv, &mut ws1, &mut seen_ws1, MAX_POB2_PASSIVES);
    }
    if let Some(csv) = extract_xml_attr(spec_tag, "weaponSet2Nodes")
        .or_else(|| extract_xml_attr(spec_tag, "secondaryNodes"))
    {
        parse_node_id_csv(&csv, &mut ws2, &mut seen_ws2, MAX_POB2_PASSIVES);
    }

    // PoB2 XML saves weapon set passives as child `<WeaponSet1 nodes="..."/>` / `<WeaponSet2 nodes="..."/>`
    for (tag_name, target, seen) in [
        ("<WeaponSet1", &mut ws1, &mut seen_ws1),
        ("<WeaponSet2", &mut ws2, &mut seen_ws2),
    ] {
        let mut wpos = 0usize;
        let mut guard = 0usize;
        while guard < 8 {
            let Some(ws_start) = find_open_tag(spec_body, wpos, tag_name) else {
                break;
            };
            let Some(ws_end) = find_tag_end(spec_body, ws_start) else {
                break;
            };
            if let Some(csv) = extract_xml_attr(&spec_body[ws_start..ws_end], "nodes") {
                parse_node_id_csv(&csv, target, seen, MAX_POB2_PASSIVES);
            }
            wpos = ws_end;
            guard += 1;
        }
    }

    // Also accept `<WeaponSet id="1" nodes="..."/>` / `<WeaponSet id="2" nodes="..."/>`
    let mut wpos = 0usize;
    let mut guard = 0usize;
    while guard < 8 {
        let Some(ws_start) = find_open_tag(spec_body, wpos, "<WeaponSet") else {
            break;
        };
        let Some(ws_end) = find_tag_end(spec_body, ws_start) else {
            break;
        };
        let wtag = &spec_body[ws_start..ws_end];
        if let Some(csv) = extract_xml_attr(wtag, "nodes") {
            match extract_xml_attr(wtag, "id").as_deref().map(str::trim) {
                Some("1") => parse_node_id_csv(&csv, &mut ws1, &mut seen_ws1, MAX_POB2_PASSIVES),
                Some("2") => parse_node_id_csv(&csv, &mut ws2, &mut seen_ws2, MAX_POB2_PASSIVES),
                _ => {}
            }
        }
        wpos = ws_end;
        guard += 1;
    }

    (passives, ws1, ws2)
}

/// Bounded extraction of active `<SkillSet>` socket groups and enabled `<Gem>` entries from `<Skills>`.
fn parse_pob2_xml_skills(xml: &str) -> Vec<Pob2SkillGroup> {
    let Some(skills_start) = find_open_tag(xml, 0, "<Skills") else {
        return Vec::new();
    };
    let Some(skills_open_end) = find_tag_end(xml, skills_start) else {
        return Vec::new();
    };
    let skills_open_tag = &xml[skills_start..skills_open_end];
    if skills_open_tag.trim_end().ends_with("/>") {
        return Vec::new();
    }
    let skills_end = xml[skills_open_end..]
        .find("</Skills>")
        .map(|rel| skills_open_end + rel)
        .unwrap_or(xml.len());
    let skills_block = &xml[skills_open_end..skills_end];

    let active_set_id = extract_xml_attr(skills_open_tag, "activeSkillSet");
    let mut chosen_set: Option<&str> = None;
    let mut first_set: Option<&str> = None;
    let mut pos = 0usize;
    let mut set_count = 0usize;

    while set_count < 32 {
        let Some(ss_start) = find_open_tag(skills_block, pos, "<SkillSet") else {
            break;
        };
        let Some(ss_open_end) = find_tag_end(skills_block, ss_start) else {
            break;
        };
        let open_tag = &skills_block[ss_start..ss_open_end];
        let is_self_closing = open_tag.trim_end().ends_with("/>");
        let (body, next_pos) = if is_self_closing {
            ("", ss_open_end)
        } else {
            let ss_end = skills_block[ss_open_end..]
                .find("</SkillSet>")
                .map(|rel| ss_open_end + rel)
                .unwrap_or(skills_block.len());
            (
                &skills_block[ss_open_end..ss_end],
                if ss_end < skills_block.len() {
                    ss_end + 11
                } else {
                    skills_block.len()
                },
            )
        };
        if first_set.is_none() {
            first_set = Some(body);
        }
        if active_set_id.is_some()
            && extract_xml_attr(open_tag, "id").as_deref().map(str::trim)
                == active_set_id.as_deref().map(str::trim)
        {
            chosen_set = Some(body);
            break;
        }
        pos = next_pos;
        set_count += 1;
    }

    let skill_container = chosen_set.or(first_set).unwrap_or(skills_block);

    let mut groups = Vec::new();
    let mut spos = 0usize;
    let mut scanned_groups = 0usize;

    while groups.len() < MAX_POB2_SKILL_GROUPS && scanned_groups < 128 {
        let Some(sk_start) = find_open_tag(skill_container, spos, "<Skill") else {
            break;
        };
        let Some(sk_open_end) = find_tag_end(skill_container, sk_start) else {
            break;
        };
        let open_tag = &skill_container[sk_start..sk_open_end];
        let is_self_closing = open_tag.trim_end().ends_with("/>");
        let (body, next_pos) = if is_self_closing {
            ("", sk_open_end)
        } else {
            let sk_end = skill_container[sk_open_end..]
                .find("</Skill>")
                .map(|rel| sk_open_end + rel)
                .unwrap_or(skill_container.len());
            (
                &skill_container[sk_open_end..sk_end],
                if sk_end < skill_container.len() {
                    sk_end + 8
                } else {
                    skill_container.len()
                },
            )
        };
        spos = next_pos;
        scanned_groups += 1;

        let enabled = extract_xml_attr(open_tag, "enabled")
            .map(|v| !v.trim().eq_ignore_ascii_case("false"))
            .unwrap_or(true);
        let removed = extract_xml_attr(open_tag, "removed")
            .map(|v| v.trim().eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        if !enabled || removed || body.is_empty() {
            continue;
        }

        let label = extract_xml_attr(open_tag, "label")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let slot = extract_xml_attr(open_tag, "slot")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let main_active_skill = extract_xml_attr(open_tag, "mainActiveSkill")
            .and_then(|s| s.trim().parse::<u32>().ok())
            .filter(|&n| n >= 1);

        let mut gems = Vec::new();
        let mut active_names: Vec<String> = Vec::new();
        let mut support_gems: Vec<String> = Vec::new();
        let mut seen_supports: HashSet<String> = HashSet::new();

        let mut gpos = 0usize;
        let mut scanned_gems = 0usize;
        while gems.len() < MAX_POB2_GEMS_PER_GROUP && scanned_gems < 64 {
            let Some(g_start) = find_open_tag(body, gpos, "<Gem") else {
                break;
            };
            let Some(g_open_end) = find_tag_end(body, g_start) else {
                break;
            };
            let g_tag = &body[g_start..g_open_end];
            gpos = g_open_end;
            scanned_gems += 1;

            let gem_enabled = extract_xml_attr(g_tag, "enabled")
                .map(|v| !v.trim().eq_ignore_ascii_case("false"))
                .unwrap_or(true);
            if !gem_enabled {
                continue;
            }

            let skill_id = extract_xml_attr(g_tag, "skillId")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let gem_id = extract_xml_attr(g_tag, "gemId")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let name_spec = extract_xml_attr(g_tag, "nameSpec")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let Some(name) = name_spec.or_else(|| skill_id.clone()) else {
                continue;
            };

            let is_support = gem_id
                .as_deref()
                .map(|s| s.to_ascii_lowercase().contains("support"))
                .unwrap_or(false)
                || skill_id
                    .as_deref()
                    .map(|s| s.to_ascii_lowercase().contains("support"))
                    .unwrap_or(false)
                || name.to_ascii_lowercase().contains("support");

            let level = extract_xml_attr(g_tag, "level")
                .and_then(|s| s.trim().parse::<u32>().ok())
                .filter(|&v| v > 0);
            let quality = extract_xml_attr(g_tag, "quality")
                .and_then(|s| s.trim().parse::<u32>().ok());

            if is_support {
                let low = name.to_ascii_lowercase();
                if seen_supports.insert(low) {
                    support_gems.push(name.clone());
                }
            } else {
                active_names.push(name.clone());
            }

            gems.push(Pob2SkillGem {
                name,
                level,
                quality,
                enabled: true,
                is_support,
            });
        }

        if active_names.is_empty() {
            continue;
        }

        let active_idx = main_active_skill
            .map(|n| (n as usize).saturating_sub(1))
            .filter(|&idx| idx < active_names.len())
            .unwrap_or(0);
        let active_skill = Some(active_names[active_idx].clone());

        groups.push(Pob2SkillGroup {
            label,
            slot,
            enabled: true,
            main_active_skill,
            active_skill,
            support_gems,
            gems,
        });
    }

    groups
}

/// Strictly verifies every canonical number (including sign polarity & locale formats)
/// in `original` matches `translated` 1:1 without float precision loss or `inf == inf`.
pub fn verify_translated_numbers(original: &str, translated: &str) -> Result<(), String> {
    fn map_unicode_digit(ch: char) -> Option<char> {
        if ch.is_ascii_digit() {
            return Some(ch);
        }
        let cp = ch as u32;
        if (0xFF10..=0xFF19).contains(&cp) {
            return char::from_u32(b'0' as u32 + (cp - 0xFF10));
        }
        if (0x0660..=0x0669).contains(&cp) {
            return char::from_u32(b'0' as u32 + (cp - 0x0660));
        }
        if (0x06F0..=0x06F9).contains(&cp) {
            return char::from_u32(b'0' as u32 + (cp - 0x06F0));
        }
        None
    }

    fn canonicalize_decimal_str(raw: &str, negative: bool) -> String {
        let mut s = raw.trim_end_matches('.');
        if s.starts_with('.') {
            let owned = format!("0{s}");
            return canonicalize_decimal_str(&owned, negative);
        }
        let (int_part, frac_part) = match s.split_once('.') {
            Some((i, f)) => (i, Some(f)),
            None => (s, None),
        };
        let int_trim = int_part.trim_start_matches('0');
        let norm_int = if int_trim.is_empty() { "0" } else { int_trim };
        let norm_frac = frac_part.map(|f| f.trim_end_matches('0')).filter(|f| !f.is_empty());
        let is_zero = norm_int == "0" && norm_frac.is_none();
        let sign = if negative && !is_zero { "-" } else { "" };
        s = match norm_frac {
            Some(f) => return format!("{sign}{norm_int}.{f}"),
            None => norm_int,
        };
        format!("{sign}{s}")
    }

    fn extract_nums_from_segment(s: &str, comma_3digit_is_decimal: bool) -> Result<Vec<String>, String> {
        // Preserve NBSP/NNBSP (`\u{00A0}`, `\u{202F}`) separately from regular ASCII spaces
        // so FR/RU thousands (`1\u{00A0}234`) collapse cleanly without ever fusing two distinct
        // space-separated numbers (e.g. `Level 70 100 Str`).
        const NBSP_MARKER: char = '\u{2007}';
        let norm: String = s
            .replace(['\u{00A0}', '\u{202F}'], &NBSP_MARKER.to_string())
            .replace(['−', '–', '—'], "-")
            .chars()
            .map(|c| map_unicode_digit(c).unwrap_or(c))
            .collect();
        // Reject scientific notation (e.g. 1e5) to prevent token splitting bypasses
        let bytes = norm.as_bytes();
        for i in 1..bytes.len() {
            if (bytes[i] == b'e' || bytes[i] == b'E') && bytes[i - 1].is_ascii_digit() {
                let mut j = i + 1;
                if j < bytes.len() && (bytes[j] == b'+' || bytes[j] == b'-') {
                    j += 1;
                }
                if j < bytes.len() && bytes[j].is_ascii_digit() {
                    return Err("Scientific notation is not allowed in translated items".to_string());
                }
            }
        }
        // Collapse repeated NBSP/dot/comma thousands groups safely
        let chars: Vec<char> = norm.chars().collect();
        let mut cleaned = String::with_capacity(norm.len());
        let mut i = 0;
        while i < chars.len() {
            let ch = chars[i];
            let is_sep = ch == ',' || ch == '.' || ch == NBSP_MARKER;
            if is_sep
                && i > 0
                && chars[i - 1].is_ascii_digit()
                && i + 3 < chars.len()
                && chars[i + 1].is_ascii_digit()
                && chars[i + 2].is_ascii_digit()
                && chars[i + 3].is_ascii_digit()
                && (i + 4 == chars.len() || !chars[i + 4].is_ascii_digit())
            {
                let prev_digits_start = chars[..i]
                    .iter()
                    .rposition(|c| !c.is_ascii_digit())
                    .map(|p| p + 1)
                    .unwrap_or(0);
                let prev_group = &chars[prev_digits_start..i];
                let starts_with_zero_group = prev_group.len() == 1 && prev_group[0] == '0';
                let next_is_sep =
                    i + 4 < chars.len() && matches!(chars[i + 4], ',' | '.' | NBSP_MARKER);
                let prev_is_sep = prev_digits_start > 0
                    && matches!(chars[prev_digits_start - 1], ',' | '.' | NBSP_MARKER);
                if ch == NBSP_MARKER && !starts_with_zero_group {
                    i += 1;
                    continue;
                }
                if ch == ','
                    && !starts_with_zero_group
                    && (!comma_3digit_is_decimal || prev_is_sep || next_is_sep)
                {
                    i += 1;
                    continue;
                }
                // Dot thousands: only collapse if preceded by <=3 non-zero digits and followed by another sep
                let prev_digits = prev_group.len();
                if ch == '.' && !starts_with_zero_group && prev_digits <= 3 && next_is_sep {
                    i += 1;
                    continue;
                }
            }
            // Convert EU decimal comma (not thousands) to dot; restore NBSP marker to space
            if ch == ','
                && i > 0
                && chars[i - 1].is_ascii_digit()
                && i + 1 < chars.len()
                && chars[i + 1].is_ascii_digit()
            {
                cleaned.push('.');
            } else if ch == NBSP_MARKER {
                cleaned.push(' ');
            } else {
                cleaned.push(ch);
            }
            i += 1;
        }

        let cbytes: Vec<char> = cleaned.chars().collect();
        let mut out = Vec::new();
        let mut idx = 0;
        while idx < cbytes.len() {
            let ch = cbytes[idx];
            let starts_leading_dot = ch == '.'
                && idx + 1 < cbytes.len()
                && cbytes[idx + 1].is_ascii_digit();
            if ch.is_ascii_digit() || starts_leading_dot {
                // Unary minus only when '-' is NOT preceded by a digit or letter (preserves range hyphens like 10-20)
                let neg = idx > 0
                    && cbytes[idx - 1] == '-'
                    && (idx < 2 || (!cbytes[idx - 2].is_ascii_digit() && !cbytes[idx - 2].is_alphabetic()));
                let mut cur = String::new();
                let mut seen_dot = false;
                if starts_leading_dot {
                    cur.push('0');
                    cur.push('.');
                    seen_dot = true;
                    idx += 1;
                }
                while idx < cbytes.len() {
                    let cc = cbytes[idx];
                    if cc.is_ascii_digit() {
                        cur.push(cc);
                        idx += 1;
                    } else if cc == '.' && !seen_dot && idx + 1 < cbytes.len() && cbytes[idx + 1].is_ascii_digit() {
                        seen_dot = true;
                        cur.push('.');
                        idx += 1;
                    } else {
                        break;
                    }
                }
                out.push(canonicalize_decimal_str(&cur, neg));
            } else {
                idx += 1;
            }
        }
        out.sort();
        Ok(out)
    }

    fn segments_match(orig: &str, trans: &str) -> Result<bool, String> {
        let on = extract_nums_from_segment(orig, false)?;
        let tn = extract_nums_from_segment(trans, false)?;
        if on == tn {
            return Ok(true);
        }
        // Fallback for EU 3-decimal numbers >= 1 (e.g. FR/DE "1,250 Attaques" -> EN "1.25 Attacks")
        if orig.contains(',') {
            let on_eu = extract_nums_from_segment(orig, true)?;
            if on_eu == tn {
                return Ok(true);
            }
        }
        Ok(false)
    }

    if original.trim().is_empty() || translated.trim().is_empty() {
        return Err("Original and translated text must be non-empty".to_string());
    }

    let orig_lines: Vec<&str> = original.lines().filter(|l| !l.trim().is_empty()).collect();
    let trans_lines: Vec<&str> = translated.lines().filter(|l| !l.trim().is_empty()).collect();

    if orig_lines.len() == trans_lines.len() {
        for (idx, (ol, tl)) in orig_lines.iter().zip(trans_lines.iter()).enumerate() {
            if !segments_match(ol, tl)? {
                let on = extract_nums_from_segment(ol, false)?;
                let tn = extract_nums_from_segment(tl, false)?;
                return Err(format!(
                    "Translated item numbers mismatch on line {} (expected {on:?}, got {tn:?})",
                    idx + 1
                ));
            }
        }
        return Ok(());
    }

    if !segments_match(original, translated)? {
        let orig = extract_nums_from_segment(original, false)?;
        let trans = extract_nums_from_segment(translated, false)?;
        return Err(format!(
            "Translated item numbers mismatch (expected {orig:?}, got {trans:?})"
        ));
    }
    Ok(())
}

fn try_load_local_changes(conn: &Connection) -> Result<Vec<Pob2LocalEquipChange>, String> {
    match db::get_kv(conn, KV_LOCAL_CHANGES)? {
        Some(s) => serde_json::from_str::<Vec<Pob2LocalEquipChange>>(&s)
            .map_err(|e| format!("Corrupted PoB2 local changes state: {e}")),
        None => Ok(Vec::new()),
    }
}

pub fn load_local_changes(conn: &Connection) -> Vec<Pob2LocalEquipChange> {
    try_load_local_changes(conn).unwrap_or_default()
}

pub fn save_local_changes(
    conn: &Connection,
    changes: &[Pob2LocalEquipChange],
) -> Result<(), String> {
    let json = serde_json::to_string(changes).map_err(|e| e.to_string())?;
    db::set_kv(conn, KV_LOCAL_CHANGES, &json)?;
    let _ = clear_cached_stat_weights(conn);
    Ok(())
}

pub fn clear_cached_stat_weights(conn: &Connection) -> Result<(), String> {
    db::set_kv(conn, KV_STAT_WEIGHTS, "")
}

fn build_xml_fingerprint(build_path: &str) -> String {
    let Ok(meta) = std::fs::metadata(build_path) else {
        return String::new();
    };
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{}:{}", meta.len(), mtime_ms)
}

/// Deterministic content hash of local equip overrides so replacing an item in an already-overridden
/// slot (same count, different content!) always invalidates cached PoB2 stat weights & daemon cache.
pub fn local_changes_fingerprint(changes: &[Pob2LocalEquipChange]) -> String {
    let mut hasher = Sha256::new();
    for ch in changes {
        hasher.update(ch.id.as_bytes());
        hasher.update(b"|");
        hasher.update(ch.slot.as_bytes());
        hasher.update(b"|");
        hasher.update(ch.raw_item_text.as_bytes());
        hasher.update(b"\n");
    }
    format!("{:x}", hasher.finalize())
}

/// Deterministic build cache key combining XML content + local equip overrides for warm daemon caching.
pub fn compute_build_cache_key(xml: &str, changes: &[Pob2LocalEquipChange]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(xml.as_bytes());
    hasher.update(b"\0");
    hasher.update(local_changes_fingerprint(changes).as_bytes());
    format!("{:x}", hasher.finalize())
}

fn save_cached_stat_weights_with_fp(
    conn: &Connection,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
    weights: &Value,
    fingerprint: &str,
) -> Result<(), String> {
    let changes_hash = local_changes_fingerprint(local_changes);
    let envelope = serde_json::json!({
        "buildPath": build_path,
        "localChangesCount": local_changes.len(),
        "localChangesHash": changes_hash,
        "xmlFingerprint": fingerprint,
        "weights": weights,
    });
    let raw = serde_json::to_string(&envelope).map_err(|e| e.to_string())?;
    if raw.len() > 128 * 1024 {
        return Err("Stat weights payload exceeds 128 KB safety cap".to_string());
    }
    db::set_kv(conn, KV_STAT_WEIGHTS, &raw)
}

#[cfg(test)]
pub fn save_cached_stat_weights(
    conn: &Connection,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
    weights: &Value,
) -> Result<(), String> {
    let fingerprint = build_xml_fingerprint(build_path);
    save_cached_stat_weights_with_fp(conn, build_path, local_changes, weights, &fingerprint)
}

/// Computes XML fingerprint outside the DB mutex before persisting stat weights to SQLite.
pub fn save_cached_stat_weights_unlocked(
    db_mutex: &Mutex<Connection>,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
    weights: &Value,
) -> Result<(), String> {
    let fingerprint = build_xml_fingerprint(build_path);
    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    save_cached_stat_weights_with_fp(&conn, build_path, local_changes, weights, &fingerprint)
}

fn parse_cached_stat_weights(
    raw: &str,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
    current_fp: &str,
) -> Option<Value> {
    if raw.trim().is_empty() {
        return None;
    }
    let env: Value = serde_json::from_str(raw).ok()?;
    let cached_path = env.get("buildPath").and_then(|v| v.as_str())?;
    let cached_count = env.get("localChangesCount").and_then(|v| v.as_u64())? as usize;
    if cached_path != build_path || cached_count != local_changes.len() {
        return None;
    }
    if let Some(cached_hash) = env.get("localChangesHash").and_then(|v| v.as_str()) {
        if !cached_hash.is_empty() && cached_hash != local_changes_fingerprint(local_changes) {
            return None;
        }
    }
    if !current_fp.is_empty() {
        let cached_fp = env.get("xmlFingerprint").and_then(|v| v.as_str()).unwrap_or("");
        if !cached_fp.is_empty() && cached_fp != current_fp {
            return None;
        }
    }
    env.get("weights").cloned().filter(|v| v.is_object())
}

#[cfg(test)]
pub fn load_cached_stat_weights(
    conn: &Connection,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
) -> Option<Value> {
    let raw = db::get_kv(conn, KV_STAT_WEIGHTS).ok().flatten()?;
    let current_fp = build_xml_fingerprint(build_path);
    parse_cached_stat_weights(&raw, build_path, local_changes, &current_fp)
}

/// Loads cached stat weights while performing filesystem fingerprinting & JSON parsing outside the DB mutex.
pub fn load_cached_stat_weights_unlocked(
    db_mutex: &Mutex<Connection>,
    build_path: &str,
    local_changes: &[Pob2LocalEquipChange],
) -> Option<Value> {
    let raw = {
        let conn = db_mutex.lock().ok()?;
        db::get_kv(&conn, KV_STAT_WEIGHTS).ok().flatten()?
    };
    let current_fp = build_xml_fingerprint(build_path);
    parse_cached_stat_weights(&raw, build_path, local_changes, &current_fp)
}

/// Lock-free active build loader: acquires `db_mutex` only for microsecond SQLite reads/writes
/// and performs all filesystem validation, directory scanning, and 2 MB XML reading/parsing
/// OUTSIDE the SQLite mutex so concurrent commands never stall.
/// If the saved build or `Settings.xml` points to a corrupt/invalid XML, gracefully falls back
/// to the next valid build in `Builds/` instead of aborting startup.
pub fn load_active_pob2_build_and_xml_unlocked(
    db_mutex: &Mutex<Connection>,
    builds_override: &str,
) -> Result<Option<(Pob2ParsedBuild, String, Vec<Pob2LocalEquipChange>)>, String> {
    let (saved_path_opt, changes) = {
        let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let saved = db::get_kv(&conn, KV_ACTIVE_BUILD)?;
        let ch = load_local_changes(&conn);
        (saved, ch)
    };

    let try_load = |p: PathBuf| -> Option<(PathBuf, String, Pob2ParsedBuild)> {
        let xml = read_safe_pob2_xml(&p).ok()?;
        let parsed = parse_pob2_xml_summary(&xml, &p).ok()?;
        Some((p, xml, parsed))
    };

    let mut auto_selected = false;
    let mut loaded = saved_path_opt
        .filter(|s| !s.trim().is_empty())
        .and_then(|saved| validate_build_xml_path(&saved, builds_override).ok())
        .and_then(try_load);

    if loaded.is_none() {
        auto_selected = true;
        loaded = try_last_opened_build_from_pob2_settings(builds_override).and_then(try_load);
        if loaded.is_none() {
            if let Ok(list) = list_pob2_builds(builds_override) {
                for cand in list {
                    if let Ok(valid_p) = validate_build_xml_path(&cand.path, builds_override) {
                        if let Some(hit) = try_load(valid_p) {
                            loaded = Some(hit);
                            break;
                        }
                    }
                }
            }
        }
    }

    let Some((path, xml, mut parsed)) = loaded else {
        return Ok(None);
    };

    let effective_changes = if auto_selected {
        if let Ok(conn) = db_mutex.lock() {
            let _ = db::set_kv(&conn, KV_ACTIVE_BUILD, &path.to_string_lossy());
            let _ = save_local_changes(&conn, &[]);
        }
        Vec::new()
    } else {
        changes
    };

    apply_local_changes_to_summary(&mut parsed, &effective_changes);
    Ok(Some((parsed, xml, effective_changes)))
}

fn apply_local_changes_to_summary(parsed: &mut Pob2ParsedBuild, changes: &[Pob2LocalEquipChange]) {
    for ch in changes {
        let (rarity, name, base_type, ilvl, rlvl, implicits, mods, raw_text) =
            parse_item_raw_block(&ch.raw_item_text);
        if let Some(existing) = parsed.items.iter_mut().find(|it| it.slot == ch.slot) {
            existing.rarity = rarity;
            existing.name = if ch.item_name.is_empty() {
                name
            } else {
                ch.item_name.clone()
            };
            existing.base_type = base_type;
            existing.item_level = ilvl;
            existing.required_level = rlvl;
            existing.weapon_set = ch.weapon_set;
            existing.implicits = implicits;
            existing.mods = mods;
            existing.raw_text = raw_text;
        } else {
            parsed.items.push(Pob2EquippedItem {
                slot: ch.slot.clone(),
                id: ch.id.clone(),
                rarity,
                name: if ch.item_name.is_empty() {
                    name
                } else {
                    ch.item_name.clone()
                },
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
}

fn collect_xml_paths_in_dir(
    base: &Path,
    source_tag: &'static str,
    allow_subdirs: bool,
    max_for_dir: usize,
    out: &mut Vec<(PathBuf, &'static str)>,
) {
    if is_symlink_or_reparse(base) || !base.is_dir() {
        return;
    }
    let mut added = 0usize;
    if let Ok(rd) = std::fs::read_dir(base) {
        for entry in rd.flatten() {
            if added >= max_for_dir {
                break;
            }
            let p = entry.path();
            if is_symlink_or_reparse(&p) {
                continue;
            }
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("xml"))
                    .unwrap_or(false)
            {
                out.push((p, source_tag));
                added += 1;
            } else if allow_subdirs && p.is_dir() && added < max_for_dir {
                if let Ok(sub) = std::fs::read_dir(&p) {
                    for se in sub.flatten() {
                        if added >= max_for_dir {
                            break;
                        }
                        let sp = se.path();
                        if is_symlink_or_reparse(&sp) {
                            continue;
                        }
                        if sp.is_file()
                            && sp
                                .extension()
                                .and_then(|e| e.to_str())
                                .map(|e| e.eq_ignore_ascii_case("xml"))
                                .unwrap_or(false)
                        {
                            out.push((sp, source_tag));
                            added += 1;
                        }
                    }
                }
            }
        }
    }
}

pub fn list_pob2_builds_with_imports(
    builds_override: &str,
    imports_dir: Option<&Path>,
) -> Result<Vec<Pob2BuildSummary>, String> {
    let mut xml_paths: Vec<(PathBuf, &'static str)> = Vec::new();
    if let Some(base) = auto_detect_pob2_builds_dir(builds_override) {
        collect_xml_paths_in_dir(&base, "local", true, 200, &mut xml_paths);
    }
    if let Some(imp) = imports_dir {
        collect_xml_paths_in_dir(imp, "imported", false, 100, &mut xml_paths);
    }

    let mut out = Vec::new();
    let mut seen_canon = HashSet::new();
    for (p, source_tag) in xml_paths {
        let file_name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("build.xml")
            .to_string();
        if file_name.eq_ignore_ascii_case("settings.xml") {
            continue;
        }
        let Ok(canon) = std::fs::canonicalize(&p) else { continue };
        let clean_path = clean_canonical_path(canon);
        let dedup_key = clean_path.to_string_lossy().to_ascii_lowercase();
        if !seen_canon.insert(dedup_key) {
            continue;
        }
        let Ok(xml) = read_safe_pob2_xml(&clean_path) else { continue };
        let Ok(parsed) = parse_pob2_xml_summary(&xml, &clean_path) else { continue };
        let meta = std::fs::metadata(&clean_path).ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_at = meta
            .and_then(|m| m.modified().ok())
            .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339())
            .unwrap_or_default();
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
            source: Some(source_tag.to_string()),
        });
    }
    out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(out)
}

pub fn list_pob2_builds(builds_override: &str) -> Result<Vec<Pob2BuildSummary>, String> {
    let imp = runtime_imports_dir();
    list_pob2_builds_with_imports(builds_override, imp.as_deref())
}

/// Strictly validates a `pobb.in` share URL (HTTPS only, host `pobb.in`, `/<id>` or `/u/<user>/<id>`)
/// and rewrites it to its canonical raw export endpoint (`https://pobb.in/.../raw`).
pub fn validate_pobbin_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 256 {
        return Err("Invalid pobb.in URL length".to_string());
    }
    let low = trimmed.to_ascii_lowercase();
    let with_scheme = if low.starts_with("pobb.in/") || low.starts_with("www.pobb.in/") {
        format!("https://{trimmed}")
    } else {
        trimmed.to_string()
    };
    let parsed = Url::parse(&with_scheme).map_err(|_| "Malformed pobb.in URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Only HTTPS pobb.in URLs are allowed".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.port().is_some() {
        return Err("pobb.in URL must not contain credentials or custom ports".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("pobb.in URL must not contain query parameters or fragments".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Missing host in pobb.in URL".to_string())?
        .to_ascii_lowercase();
    if host != "pobb.in" && host != "www.pobb.in" {
        return Err("Only pobb.in URLs are permitted for remote build import".to_string());
    }
    let segments: Vec<&str> = parsed
        .path_segments()
        .map(|it| it.filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let is_safe_seg = |s: &str, min_l: usize, max_l: usize| {
        s.len() >= min_l
            && s.len() <= max_l
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    match segments.as_slice() {
        [slug] | [slug, "raw"] => {
            if !is_safe_seg(slug, 4, 40) {
                return Err("Invalid pobb.in build identifier".to_string());
            }
            Ok(format!("https://pobb.in/{slug}/raw"))
        }
        ["u", user, slug] | ["u", user, slug, "raw"] => {
            if !is_safe_seg(user, 1, 48) || !is_safe_seg(slug, 2, 48) {
                return Err("Invalid pobb.in user build identifier".to_string());
            }
            Ok(format!("https://pobb.in/u/{user}/{slug}/raw"))
        }
        _ => Err("Expected pobb.in/<id> or pobb.in/u/<user>/<id> link format".to_string()),
    }
}

/// Safely decodes either a raw PoB2 XML or a Base64 + zlib PoB2 export code with a strict
/// 2 MB decompressed size cap (anti-zip-bomb) and full XXE/DOCTYPE rejection.
pub fn decode_pob2_export_code(raw_input: &str) -> Result<String, String> {
    let trimmed = raw_input.trim().trim_start_matches('\u{feff}');
    if trimmed.is_empty() {
        return Err("Paste a pobb.in link or PoB2 export code first".to_string());
    }
    if trimmed.starts_with('<') {
        validate_safe_pob2_xml_content(trimmed)?;
        return Ok(trimmed.to_string());
    }

    let compact: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    if compact.len() > MAX_POBBIN_CODE_BYTES {
        return Err("PoB2 export code exceeds 512 KB limit".to_string());
    }

    let compressed = URL_SAFE_NO_PAD
        .decode(&compact)
        .or_else(|_| URL_SAFE.decode(&compact))
        .or_else(|_| STANDARD_NO_PAD.decode(&compact))
        .or_else(|_| STANDARD.decode(&compact))
        .map_err(|_| "Invalid Base64 PoB2 export code".to_string())?;

    let mut decoder = ZlibDecoder::new(compressed.as_slice()).take(MAX_POB2_XML_BYTES + 1);
    let mut xml_bytes = Vec::new();
    decoder
        .read_to_end(&mut xml_bytes)
        .map_err(|e| format!("Failed decompressing PoB2 build code (zlib): {e}"))?;
    if (xml_bytes.len() as u64) > MAX_POB2_XML_BYTES {
        return Err("Decompressed PoB2 build XML exceeds 2 MB safety limit".to_string());
    }
    let xml = String::from_utf8(xml_bytes)
        .map_err(|_| "Decompressed PoB2 build XML is not valid UTF-8".to_string())?;
    validate_safe_pob2_xml_content(&xml)?;
    Ok(xml)
}

pub async fn fetch_pobbin_raw_code(client: &reqwest::Client, raw_url: &str) -> Result<String, String> {
    let safe_url = validate_pobbin_url(raw_url)?;
    // `client` is configured with `redirect::Policy::none()` in `ggg::build_http_client()`
    let resp = client
        .get(&safe_url)
        .timeout(Duration::from_secs(12))
        .header("Accept", "text/plain")
        .send()
        .await
        .map_err(|e| format!("Failed fetching pobb.in build: {e}"))?;

    if resp.status().is_redirection() {
        return Err("pobb.in returned an unexpected redirect — paste the raw PoB2 export code instead".to_string());
    }
    if resp.status().as_u16() == 404 {
        return Err("pobb.in build not found (HTTP 404)".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("pobb.in returned HTTP {}", resp.status().as_u16()));
    }
    let bytes = ggg::read_bounded_bytes(resp, MAX_POBBIN_CODE_BYTES).await?;
    String::from_utf8(bytes).map_err(|_| "pobb.in returned non-UTF-8 content".to_string())
}

fn is_windows_reserved_device_name(stem: &str) -> bool {
    let upper = stem.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn sanitize_imported_build_stem(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let squashed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("_")
        .trim_matches(|c| c == '_' || c == '-' || c == '.')
        .to_string();
    let capped: String = squashed.chars().take(48).collect();
    if capped.is_empty() || capped.eq_ignore_ascii_case("settings") {
        "Imported_PoB2_Build".to_string()
    } else if is_windows_reserved_device_name(&capped) {
        format!("Build_{capped}")
    } else {
        capped
    }
}

fn write_imported_pob2_xml_file(
    builds_override: &str,
    imports_dir: &Path,
    xml: &str,
    custom_name: Option<&str>,
) -> Result<Pob2ParsedBuild, String> {
    validate_safe_pob2_xml_content(xml)?;

    // Parse once to derive default descriptive filename (`Ascendancy_Lv90`) and full build summary
    let mut parsed = parse_pob2_xml_summary(xml, Path::new("Imported.xml"))?;
    let default_stem = {
        let who = if !parsed.ascendancy.trim().is_empty() && parsed.ascendancy != "None" {
            parsed.ascendancy.as_str()
        } else {
            parsed.class_name.as_str()
        };
        format!("{who}_Lv{}", parsed.level)
    };
    let stem = custom_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(sanitize_imported_build_stem)
        .unwrap_or_else(|| sanitize_imported_build_stem(&default_stem));

    if imports_dir.exists() && is_symlink_or_reparse(imports_dir) {
        return Err("Refusing to write into symlink imports directory".to_string());
    }
    std::fs::create_dir_all(imports_dir)
        .map_err(|e| format!("Failed creating PoB2 imports directory: {e}"))?;
    if is_symlink_or_reparse(imports_dir) {
        return Err("Refusing to write into symlink imports directory".to_string());
    }
    let canon_imp = std::fs::canonicalize(imports_dir)
        .map_err(|e| format!("Failed resolving PoB2 imports directory: {e}"))?;

    // Enforce bounded imported build count (100 max) to prevent unbounded disk growth
    let existing_count = std::fs::read_dir(&canon_imp)
        .map(|rd| {
            rd.flatten()
                .filter(|e| {
                    e.path()
                        .extension()
                        .and_then(|ex| ex.to_str())
                        .map(|ex| ex.eq_ignore_ascii_case("xml"))
                        .unwrap_or(false)
                })
                .count()
        })
        .unwrap_or(0);
    if existing_count >= 100 {
        return Err("Maximum of 100 imported PoB2 builds reached".to_string());
    }

    // Atomically create a non-clobbering filename inside `pob2_imports/` (retrying on AlreadyExists)
    let mut written_path: Option<PathBuf> = None;
    for suffix in 0..=99u32 {
        let fname = if suffix == 0 {
            format!("{stem}.xml")
        } else {
            format!("{stem}_{suffix}.xml")
        };
        let candidate = canon_imp.join(&fname);
        use std::io::Write;
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(mut f) => {
                f.write_all(xml.as_bytes())
                    .map_err(|e| format!("Failed writing imported PoB2 XML: {e}"))?;
                written_path = Some(candidate);
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Failed creating imported PoB2 XML: {e}")),
        }
    }
    let target_path = written_path
        .ok_or_else(|| "Too many imported builds with the same name — choose a custom name".to_string())?;

    let valid_path = validate_build_xml_path_with_imports(
        &target_path.to_string_lossy(),
        builds_override,
        Some(&canon_imp),
    )?;
    parsed.path = valid_path.to_string_lossy().to_string();
    parsed.name = valid_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("PoB2 Build")
        .to_string();
    Ok(parsed)
}

/// Validates, parses once, and writes the imported PoB2 XML OUTSIDE `db_mutex`, acquiring SQLite
/// only for microsecond KV persistence at the very end.
pub fn save_imported_pob2_xml_into_unlocked(
    db_mutex: &Mutex<Connection>,
    builds_override: &str,
    imports_dir: &Path,
    xml: &str,
    custom_name: Option<&str>,
) -> Result<Pob2ParsedBuild, String> {
    let parsed = write_imported_pob2_xml_file(builds_override, imports_dir, xml, custom_name)?;
    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_kv(&conn, KV_ACTIVE_BUILD, &parsed.path)?;
    save_local_changes(&conn, &[])?;
    Ok(parsed)
}

#[cfg(test)]
pub fn save_imported_pob2_xml_into(
    conn: &Connection,
    builds_override: &str,
    imports_dir: &Path,
    xml: &str,
    custom_name: Option<&str>,
) -> Result<Pob2ParsedBuild, String> {
    let parsed = write_imported_pob2_xml_file(builds_override, imports_dir, xml, custom_name)?;
    db::set_kv(conn, KV_ACTIVE_BUILD, &parsed.path)?;
    save_local_changes(conn, &[])?;
    Ok(parsed)
}

pub async fn import_pob2_build_from_input(
    client: &reqwest::Client,
    input: &str,
) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Paste a pobb.in link or PoB2 export code first".to_string());
    }
    let low = trimmed.to_ascii_lowercase();
    let looks_like_url = low.starts_with("http://")
        || low.starts_with("https://")
        || low.starts_with("pobb.in/")
        || low.starts_with("www.pobb.in/");
    let raw_code = if looks_like_url {
        fetch_pobbin_raw_code(client, trimmed).await?
    } else {
        trimmed.to_string()
    };
    tokio::task::spawn_blocking(move || decode_pob2_export_code(&raw_code))
        .await
        .map_err(|e| format!("PoB2 decode task error: {e}"))?
}

pub fn set_active_pob2_build_unlocked(
    db_mutex: &Mutex<Connection>,
    build_path: &str,
    builds_override: &str,
) -> Result<Pob2ParsedBuild, String> {
    let valid_path = validate_build_xml_path(build_path, builds_override)?;
    let xml = read_safe_pob2_xml(&valid_path)?;
    let parsed = parse_pob2_xml_summary(&xml, &valid_path)?;
    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_kv(&conn, KV_ACTIVE_BUILD, &valid_path.to_string_lossy())?;
    save_local_changes(&conn, &[])?;
    Ok(parsed)
}

/// Reads PoB2's sibling `Settings.xml` (read-only, <= 64 KB, anti-symlink) strictly for
/// `<Mode mode="BUILD"><Arg string="..."/></Mode>` so we can auto-pick the build the player last had open.
fn try_last_opened_build_from_pob2_settings(builds_override: &str) -> Option<PathBuf> {
    let builds_dir = auto_detect_pob2_builds_dir(builds_override)?;
    let settings_path = builds_dir.parent()?.join("Settings.xml");
    if !settings_path.is_file() || is_symlink_or_reparse(&settings_path) {
        return None;
    }
    let meta = std::fs::metadata(&settings_path).ok()?;
    if meta.len() > 64 * 1024 {
        return None;
    }
    let raw = std::fs::read_to_string(&settings_path).ok()?;
    let mode_idx = raw.find("<Mode ")?;
    let mode_slice = &raw[mode_idx..];
    let mode_end = mode_slice.find("</Mode>")?;
    let mode_block = &mode_slice[..mode_end];
    if !mode_block.contains("mode=\"BUILD\"") {
        return None;
    }
    let mut cursor = mode_block;
    while let Some(pos) = cursor.find("string=\"") {
        let rest = &cursor[pos + 8..];
        let Some(end_q) = rest.find('"') else { break };
        let val_owned = unescape_xml(rest[..end_q].trim());
        let val = val_owned.as_str();
        cursor = &rest[end_q + 1..];
        if val.is_empty() || val.eq_ignore_ascii_case("Imported build") {
            continue;
        }
        // Candidate can be an absolute .xml path or a relative path/name inside `builds_dir`
        if let Ok(valid) = validate_build_xml_path(val, builds_override) {
            return Some(valid);
        }
        let with_ext = if val.to_ascii_lowercase().ends_with(".xml") {
            val.to_string()
        } else {
            format!("{val}.xml")
        };
        let joined = builds_dir.join(&with_ext);
        if let Ok(valid) = validate_build_xml_path(&joined.to_string_lossy(), builds_override) {
            return Some(valid);
        }
    }
    None
}

fn is_valid_pob2_slot(slot: &str) -> bool {
    if slot.is_empty() || slot.len() > 64 || slot.chars().any(|c| c.is_control()) {
        return false;
    }
    matches!(
        slot,
        "Weapon 1"
            | "Weapon 2"
            | "Weapon 1 Swap"
            | "Weapon 2 Swap"
            | "Weapon 1 Set 3"
            | "Weapon 2 Set 3"
            | "Helmet"
            | "Body Armour"
            | "Gloves"
            | "Boots"
            | "Amulet"
            | "Ring 1"
            | "Ring 2"
            | "Ring 3"
            | "Belt"
    ) || slot.starts_with("Flask ")
        || slot.starts_with("Charm ")
        || slot.starts_with("Jewel ")
}

pub fn equip_local_item_unlocked(
    db_mutex: &Mutex<Connection>,
    builds_override: &str,
    slot: &str,
    item_name: &str,
    raw_item_text: &str,
    weapon_set: Option<i64>,
) -> Result<Vec<Pob2LocalEquipChange>, String> {
    let slot_trim = slot.trim();
    if !is_valid_pob2_slot(slot_trim) {
        return Err("Invalid equipment slot name".to_string());
    }
    if let Some(ws) = weapon_set {
        if !(1..=3).contains(&ws) {
            return Err("Invalid weapon set (expected 1..=3)".to_string());
        }
    }
    if raw_item_text.trim().is_empty() || raw_item_text.len() > 32 * 1024 {
        return Err("Item text must be non-empty and under 32 KB".to_string());
    }
    let clean_name: String = item_name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(120)
        .collect();
    let active = load_active_pob2_build_and_xml_unlocked(db_mutex, builds_override)?
        .ok_or_else(|| "Select an active PoB2 build first".to_string())?;
    let replaced_name = active
        .0
        .items
        .iter()
        .find(|i| i.slot == slot_trim)
        .map(|i| i.name.clone());

    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut changes = try_load_local_changes(&conn)?;
    changes.retain(|c| c.slot != slot_trim);
    if changes.len() >= MAX_POB2_LOCAL_CHANGES {
        changes.remove(0);
    }
    let seq = LOCAL_EQUIP_SEQ.fetch_add(1, Ordering::Relaxed);
    changes.push(Pob2LocalEquipChange {
        id: format!("local-{}-{seq}", chrono::Utc::now().timestamp_millis()),
        slot: slot_trim.to_string(),
        item_name: clean_name,
        replaced_name,
        raw_item_text: raw_item_text.to_string(),
        weapon_set,
        equipped_at: db::now_rfc3339_utc(),
    });
    save_local_changes(&conn, &changes)?;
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
    let mut nonce = [0u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|e| format!("CSPRNG failed: {e}"))?;
    let hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let dir = std::env::temp_dir().join(format!("{prefix}_{hex}"));
    // create_dir (not create_dir_all) refuses pre-existing dirs/symlinks
    std::fs::create_dir(&dir).map_err(|e| format!("Failed creating temp dir: {e}"))?;
    Ok(TempDirGuard(dir))
}

fn write_new_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| format!("Failed creating temp file: {e}"))?;
    f.write_all(bytes).map_err(|e| format!("Failed writing temp file: {e}"))
}

fn is_confined_pob2_temp_path(raw: &str, must_exist: bool) -> Option<PathBuf> {
    if raw.trim().is_empty()
        || raw.chars().any(|c| c.is_control() || c == ';')
        || has_unc_or_device_prefix(raw.trim())
    {
        return None;
    }
    let temp_root = std::fs::canonicalize(std::env::temp_dir()).ok()?;
    let candidate = PathBuf::from(raw);
    let parent = candidate.parent()?;
    if is_symlink_or_reparse(parent) {
        return None;
    }
    let canon_parent = std::fs::canonicalize(parent).ok()?;
    if !canon_parent.starts_with(&temp_root) {
        return None;
    }
    let parent_name = canon_parent.file_name()?.to_str()?;
    if !parent_name.starts_with("poe2_nexus_pob2_") {
        return None;
    }
    let file_name = candidate.file_name()?;
    let target = canon_parent.join(file_name);
    if must_exist {
        if is_symlink_or_reparse(&target) {
            return None;
        }
        let canon_target = std::fs::canonicalize(&target).ok()?;
        if !canon_target.starts_with(&canon_parent) {
            return None;
        }
        Some(canon_target)
    } else if target.exists() || target.symlink_metadata().is_ok() {
        None
    } else {
        Some(target)
    }
}

/// Converts a Windows filesystem path to a LuaJIT-safe ASCII path (using `GetShortPathNameW` 8.3
/// short names when non-ASCII characters like `É`/`ü`/`Я` are present in `%USERNAME%`), because
/// `lua51.dll`'s C `fopen()` interprets narrow strings in the Windows ACP instead of UTF-8!
#[cfg(target_os = "windows")]
pub fn to_lua_safe_path(path: &Path) -> String {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetShortPathNameW(
            lpsz_long_path: *const u16,
            lpsz_short_path: *mut u16,
            cch_buffer: u32,
        ) -> u32;
    }

    let raw = path.to_string_lossy();
    let stripped = strip_win_drive_verbatim(&raw);
    if stripped.is_ascii() {
        return stripped.replace('\\', "/");
    }

    let wide_in: Vec<u16> = OsStr::new(stripped).encode_wide().chain(Some(0)).collect();
    let mut wide_out = vec![0u16; 1024];
    let len = unsafe {
        GetShortPathNameW(
            wide_in.as_ptr(),
            wide_out.as_mut_ptr(),
            wide_out.len() as u32,
        )
    };
    if len > 0 && (len as usize) < wide_out.len() {
        let short = String::from_utf16_lossy(&wide_out[..len as usize]);
        if !short.is_empty() {
            return strip_win_drive_verbatim(&short).replace('\\', "/");
        }
    }
    stripped.replace('\\', "/")
}

#[cfg(not(target_os = "windows"))]
pub fn to_lua_safe_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn configure_pob2_child_cmd(cmd: &mut std::process::Command) {
    // Strip Lua environment variables so host LUA_PATH/LUA_CPATH/LUA_INIT never pollute PoB2's sandbox
    cmd.env_remove("LUA_PATH")
        .env_remove("LUA_PATH_5_2")
        .env_remove("LUA_CPATH")
        .env_remove("LUA_CPATH_5_2")
        .env_remove("LUA_INIT")
        .env_remove("LUA_INIT_5_2");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

#[cfg(target_os = "windows")]
struct Pob2JobObject(windows_sys::Win32::Foundation::HANDLE);

#[cfg(target_os = "windows")]
unsafe impl Send for Pob2JobObject {}

#[cfg(target_os = "windows")]
impl Pob2JobObject {
    /// Attaches a PoB2 headless child process to an anonymous Win32 Job Object configured with
    /// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` so even a hard parent crash leaves zero orphaned helpers.
    fn create_and_assign(child: &Child) -> Option<Self> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let set_ok = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if set_ok == 0 {
                CloseHandle(job);
                return None;
            }
            let proc_handle = child.as_raw_handle();
            if AssignProcessToJobObject(job, proc_handle) == 0 {
                CloseHandle(job);
                return None;
            }
            Some(Self(job))
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for Pob2JobObject {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(self.0);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
struct Pob2JobObject;

#[cfg(not(target_os = "windows"))]
impl Pob2JobObject {
    fn create_and_assign(_child: &Child) -> Option<Self> {
        None
    }
}

#[cfg(target_os = "windows")]
fn terminate_pid_nonblocking(pid: u32) {
    if pid == 0 {
        return;
    }
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
    unsafe {
        let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if !h.is_null() {
            let _ = TerminateProcess(h, 1);
            CloseHandle(h);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn terminate_pid_nonblocking(_pid: u32) {}

struct Pob2Daemon {
    install_dir: PathBuf,
    _temp_dir: TempDirGuard,
    _job: Option<Pob2JobObject>,
    child: Child,
    pid: u32,
    stdin: ChildStdin,
    rx: mpsc::Receiver<Result<String, String>>,
    last_used: Instant,
}

/// Opaque handle returned when reaping an idle daemon so the caller can perform graceful shutdown
/// and temp-dir cleanup off the Tokio async worker thread via `spawn_blocking`.
pub struct ExpiredPob2Daemon(Pob2Daemon);

impl ExpiredPob2Daemon {
    pub fn shutdown_graceful(mut self) {
        self.0.shutdown_graceful();
    }
}

/// Reads a single newline-delimited stdout line from the PoB2 daemon with a hard byte bound
/// (`max_bytes + 1`) BEFORE allocation grows, preventing OOM from malformed or adversarial output.
/// Returns `Ok(Some(json_payload))` for framed daemon messages, `Ok(None)` for stray non-frame
/// lines (e.g. C DLL debug prints), or `Err(...)` on EOF, I/O error, non-UTF8 frame, or oversize.
fn read_bounded_daemon_frame<R: BufRead>(
    reader: &mut R,
    buf: &mut Vec<u8>,
    max_bytes: u64,
) -> Result<Option<String>, String> {
    buf.clear();
    let n = reader
        .by_ref()
        .take(max_bytes.saturating_add(1))
        .read_until(b'\n', buf)
        .map_err(|e| format!("PoB2 daemon read error: {e}"))?;
    if n == 0 {
        return Err("PoB2 headless daemon closed stdout".to_string());
    }
    if n as u64 > max_bytes {
        return Err("PoB2 daemon response exceeded 4 MB limit".to_string());
    }
    while matches!(buf.last(), Some(b'\n' | b'\r')) {
        buf.pop();
    }
    if let Some(payload_bytes) = buf.strip_prefix(DAEMON_FRAME_PREFIX.as_bytes()) {
        let payload = std::str::from_utf8(payload_bytes)
            .map_err(|e| format!("PoB2 daemon non-UTF8 frame: {e}"))?;
        Ok(Some(payload.to_string()))
    } else {
        Ok(None)
    }
}

impl Pob2Daemon {
    fn spawn(canon_install: &Path) -> Result<Self, String> {
        if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
            return Err("PoB2 headless daemon shutting down".to_string());
        }
        let tmp = make_temp_dir("poe2_nexus_pob2")?;
        let user_dir = tmp.0.join("user");
        std::fs::create_dir(&user_dir).map_err(|e| e.to_string())?;

        let exe =
            std::env::current_exe().map_err(|e| format!("Cannot resolve current exe: {e}"))?;
        let mut cmd = std::process::Command::new(exe);
        cmd.arg("--pob2-headless")
            .arg("--daemon")
            .arg(canon_install)
            .arg(&user_dir)
            .current_dir(canon_install)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        configure_pob2_child_cmd(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed spawning PoB2 headless daemon: {e}"))?;
        let job = Pob2JobObject::create_and_assign(&child);
        let pid = child.id();
        ACTIVE_POB2_CHILD_PID.store(pid, Ordering::Release);
        if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = ACTIVE_POB2_CHILD_PID.compare_exchange(
                pid,
                0,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            return Err("PoB2 headless daemon shutting down".to_string());
        }

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "PoB2 daemon stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "PoB2 daemon stdout unavailable".to_string())?;

        let (tx, rx) = mpsc::channel::<Result<String, String>>();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut buf = Vec::new();
            loop {
                match read_bounded_daemon_frame(&mut reader, &mut buf, MAX_POB2_RESP_BYTES) {
                    Ok(Some(payload)) => {
                        if tx.send(Ok(payload)).is_err() {
                            break;
                        }
                    }
                    Ok(None) => {}
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        break;
                    }
                }
            }
        });

        let mut daemon = Self {
            install_dir: canon_install.to_path_buf(),
            _temp_dir: tmp,
            _job: job,
            child,
            pid,
            stdin,
            rx,
            last_used: Instant::now(),
        };

        // Wait for ready handshake frame from Launch.lua boot
        let ready_line = daemon
            .rx
            .recv_timeout(Duration::from_secs(POB2_DAEMON_BOOT_TIMEOUT_SECS))
            .map_err(|_| "PoB2 headless daemon timed out during boot".to_string())??;
        let ready_val: Value = serde_json::from_str(&ready_line)
            .map_err(|e| format!("Invalid PoB2 daemon boot frame: {e}"))?;
        if ready_val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let msg = ready_val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("PoB2 headless daemon boot failed");
            return Err(msg.to_string());
        }
        daemon.last_used = Instant::now();
        Ok(daemon)
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn send_request(&mut self, request_payload: &Value) -> Result<Value, String> {
        let mut line = serde_json::to_string(request_payload).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .and_then(|_| self.stdin.flush())
            .map_err(|e| format!("PoB2 daemon write error: {e}"))?;

        let resp_line = self
            .rx
            .recv_timeout(Duration::from_secs(POB2_WORKER_TIMEOUT_SECS))
            .map_err(|_| {
                format!("PoB2 headless calculation timed out ({POB2_WORKER_TIMEOUT_SECS}s)")
            })??;
        self.last_used = Instant::now();
        serde_json::from_str(&resp_line)
            .map_err(|e| format!("Invalid PoB2 headless JSON response: {e}"))
    }

    /// Sends graceful `{"action":"shutdown"}` to Lua daemon on idle reap before Drop kills fallback.
    fn shutdown_graceful(&mut self) {
        if self.is_alive() {
            let _ = self
                .stdin
                .write_all(b"{\"action\":\"shutdown\"}\n")
                .and_then(|_| self.stdin.flush());
            let _ = self.rx.recv_timeout(Duration::from_millis(300));
            for _ in 0..10 {
                if !self.is_alive() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(15));
            }
        }
    }
}

impl Drop for Pob2Daemon {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        let _ = ACTIVE_POB2_CHILD_PID.compare_exchange(
            self.pid,
            0,
            Ordering::AcqRel,
            Ordering::Acquire,
        );
    }
}

/// Removes an idle-expired warm PoB2 daemon from the slot without blocking so the caller can
/// run graceful shutdown + temp-dir cleanup off the Tokio async worker pool.
pub fn take_expired_pob2_daemon() -> Option<ExpiredPob2Daemon> {
    let slot = POB2_DAEMON.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = slot.try_lock() {
        let expired = guard
            .as_ref()
            .map(|d| d.last_used.elapsed() >= Duration::from_secs(POB2_DAEMON_IDLE_TIMEOUT_SECS))
            .unwrap_or(false);
        if expired {
            return guard.take().map(ExpiredPob2Daemon);
        }
    }
    None
}

/// Immediately shuts down any resident or actively-running PoB2 headless helper WITHOUT EVER
/// blocking the main GUI thread on `POB2_DAEMON.lock()` (safe on Quit and auto-update exit).
pub fn shutdown_pob2_daemon() {
    POB2_SHUTTING_DOWN.store(true, Ordering::SeqCst);
    let pid = ACTIVE_POB2_CHILD_PID.load(Ordering::Acquire);
    let slot = POB2_DAEMON.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = slot.try_lock() {
        if let Some(daemon) = guard.take() {
            drop(daemon);
            return;
        }
    }
    // Mutex is held by an active calculation (or oneshot helper is running): kill child PID directly
    // so the worker thread unblocks immediately while the main GUI thread exits cleanly.
    terminate_pid_nonblocking(pid);
}

/// Executes a request against the persistent warm sandboxed PoB2 headless daemon (~30–80ms when warm!),
/// auto-restarting cleanly on crash/install-dir change (never redundantly respawning on timeout),
/// and falling back to classic one-shot file mode if daemon boot fails.
pub fn execute_pob2_headless(
    install_dir: &Path,
    request_payload: &Value,
) -> Result<Value, String> {
    if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
        return Err("PoB2 headless daemon shutting down".to_string());
    }
    let canon_install = validate_pob2_install_dir(install_dir)
        .ok_or_else(|| "PoB2 installation directory failed security validation".to_string())?;
    let _guard = POB2_MUTEX.lock().map_err(|_| "PoB2 mutex poisoned".to_string())?;

    let daemon_slot = POB2_DAEMON.get_or_init(|| Mutex::new(None));
    let mut slot = daemon_slot.lock().unwrap_or_else(|e| e.into_inner());
    if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
        *slot = None;
        return Err("PoB2 headless daemon shutting down".to_string());
    }

    // Try warm daemon first (with one clean respawn retry ONLY if an existing reused daemon died mid-call)
    let needs_spawn = match slot.as_mut() {
        Some(d) => {
            d.install_dir != canon_install
                || d.last_used.elapsed() >= Duration::from_secs(POB2_DAEMON_IDLE_TIMEOUT_SECS)
                || !d.is_alive()
        }
        None => true,
    };
    let reused_existing = !needs_spawn;
    if needs_spawn {
        *slot = None;
        if let Ok(fresh) = Pob2Daemon::spawn(&canon_install) {
            *slot = Some(fresh);
        }
    }

    if let Some(daemon) = slot.as_mut() {
        match daemon.send_request(request_payload) {
            Ok(val) => return Ok(val),
            Err(first_err) => {
                // Kill failed/timed-out daemon immediately
                *slot = None;
                if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
                    return Err("PoB2 headless daemon shutting down".to_string());
                }
                // Never waste 38s respawning + retrying a request that already timed out
                if first_err.contains("timed out") {
                    return Err(first_err);
                }
                // Respawn once if we reused an older daemon that may have crashed/gone stale
                if reused_existing {
                    if let Ok(mut respawned) = Pob2Daemon::spawn(&canon_install) {
                        match respawned.send_request(request_payload) {
                            Ok(val) => {
                                *slot = Some(respawned);
                                return Ok(val);
                            }
                            Err(respawn_err) => {
                                drop(respawned);
                                if respawn_err.contains("timed out") {
                                    return Err(respawn_err);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    drop(slot);

    if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
        return Err("PoB2 headless daemon shutting down".to_string());
    }

    // Resilient fallback: classic isolated one-shot process (`--pob2-headless <install> <req> <resp> <user>`)
    execute_pob2_headless_oneshot(&canon_install, request_payload)
}

fn execute_pob2_headless_oneshot(
    canon_install: &Path,
    request_payload: &Value,
) -> Result<Value, String> {
    if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
        return Err("PoB2 headless daemon shutting down".to_string());
    }
    let tmp = make_temp_dir("poe2_nexus_pob2")?;
    let req_path = tmp.0.join("req.json");
    let resp_path = tmp.0.join("resp.json");
    let user_dir = tmp.0.join("user");
    std::fs::create_dir(&user_dir).map_err(|e| e.to_string())?;

    let req_bytes = serde_json::to_vec(request_payload).map_err(|e| e.to_string())?;
    write_new_file(&req_path, &req_bytes)?;

    let exe = std::env::current_exe().map_err(|e| format!("Cannot resolve current exe: {e}"))?;
    let mut cmd = std::process::Command::new(exe);
    cmd.arg("--pob2-headless")
        .arg(canon_install)
        .arg(&req_path)
        .arg(&resp_path)
        .arg(&user_dir)
        .current_dir(canon_install)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_pob2_child_cmd(&mut cmd);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning PoB2 headless helper: {e}"))?;
    let job = Pob2JobObject::create_and_assign(&child);
    let pid = child.id();
    ACTIVE_POB2_CHILD_PID.store(pid, Ordering::Release);

    struct KillChildOnDrop {
        child: Child,
        pid: u32,
        _job: Option<Pob2JobObject>,
    }
    impl Drop for KillChildOnDrop {
        fn drop(&mut self) {
            if matches!(self.child.try_wait(), Ok(None)) {
                let _ = self.child.kill();
                let _ = self.child.wait();
            }
            let _ = ACTIVE_POB2_CHILD_PID.compare_exchange(
                self.pid,
                0,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
        }
    }
    let mut child_guard = KillChildOnDrop {
        child,
        pid,
        _job: job,
    };
    if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
        return Err("PoB2 headless daemon shutting down".to_string());
    }

    let start = Instant::now();
    loop {
        match child_guard.child.try_wait() {
            Ok(Some(status)) => {
                if !resp_path.is_file() || is_symlink_or_reparse(&resp_path) {
                    return Err(format!(
                        "PoB2 headless helper exited with {status} without response"
                    ));
                }
                let file = std::fs::File::open(&resp_path).map_err(|e| e.to_string())?;
                let meta = file.metadata().map_err(|e| e.to_string())?;
                if meta.len() > MAX_POB2_RESP_BYTES {
                    return Err("PoB2 headless response exceeded 4 MB limit".to_string());
                }
                let mut raw = Vec::new();
                file.take(MAX_POB2_RESP_BYTES + 1)
                    .read_to_end(&mut raw)
                    .map_err(|e| e.to_string())?;
                if (raw.len() as u64) > MAX_POB2_RESP_BYTES {
                    return Err("PoB2 headless response exceeded 4 MB limit".to_string());
                }
                return serde_json::from_slice(&raw)
                    .map_err(|e| format!("Invalid PoB2 headless JSON response: {e}"));
            }
            Ok(None) => {
                if POB2_SHUTTING_DOWN.load(Ordering::Acquire) {
                    return Err("PoB2 headless daemon shutting down".to_string());
                }
                if start.elapsed() > Duration::from_secs(POB2_WORKER_TIMEOUT_SECS) {
                    let _ = child_guard.child.kill();
                    let _ = child_guard.child.wait();
                    return Err(format!(
                        "PoB2 headless calculation timed out ({POB2_WORKER_TIMEOUT_SECS}s)"
                    ));
                }
                std::thread::sleep(Duration::from_millis(30));
            }
            Err(e) => {
                let _ = child_guard.child.kill();
                let _ = child_guard.child.wait();
                return Err(format!("Failed polling PoB2 headless helper: {e}"));
            }
        }
    }
}

/// Entrypoint invoked by `main.rs` when spawned with:
/// - One-shot: `--pob2-headless <install_dir> <req> <resp> <user>`
/// - Daemon:   `--pob2-headless --daemon <install_dir> <user>`
#[cfg(target_os = "windows")]
pub fn run_pob2_headless_worker(args: &[String]) -> i32 {
    use std::ffi::{c_char, c_int, c_void, CString, OsStr};
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::FreeLibrary;
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryExW, SetDefaultDllDirectories,
        LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR,
        LOAD_LIBRARY_SEARCH_SYSTEM32,
    };

    let (daemon_mode, install_arg, req_path_opt, resp_path_opt, user_dir) =
        if args.first().map(|s| s.as_str()) == Some("--daemon") {
            if args.len() != 3 {
                return 2;
            }
            let Some(ud) = is_confined_pob2_temp_path(&args[2], true) else {
                return 3;
            };
            (true, PathBuf::from(&args[1]), None, None, ud)
        } else {
            if args.len() != 4 {
                return 2;
            }
            let Some(rp) = is_confined_pob2_temp_path(&args[1], true) else {
                return 3;
            };
            let Some(rsp) = is_confined_pob2_temp_path(&args[2], false) else {
                return 3;
            };
            let Some(ud) = is_confined_pob2_temp_path(&args[3], true) else {
                return 3;
            };
            (false, PathBuf::from(&args[0]), Some(rp), Some(rsp), ud)
        };

    if !user_dir.is_dir() {
        return 3;
    }

    let emit_fatal = |msg: &str| {
        let json = serde_json::json!({ "ok": false, "error": msg }).to_string();
        if daemon_mode {
            println!("{DAEMON_FRAME_PREFIX}{json}");
        } else if let Some(ref rsp) = resp_path_opt {
            let _ = write_new_file(rsp, json.as_bytes());
        }
    };

    let Some(install_dir) = validate_pob2_install_dir(&install_arg) else {
        emit_fatal("Invalid PoB2 install dir");
        return 3;
    };
    if std::env::set_current_dir(&install_dir).is_err() {
        emit_fatal("Cannot enter PoB2 install dir");
        return 3;
    }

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
        if SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_DEFAULT_DIRS) == 0 {
            emit_fatal("SetDefaultDllDirectories failed");
            return 4;
        }
        let hmod = LoadLibraryExW(
            wide_dll.as_ptr(),
            std::ptr::null_mut(),
            LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32,
        );
        if hmod.is_null() {
            emit_fatal("Failed loading PoB2 lua51.dll");
            return 4;
        }

        macro_rules! sym {
            ($name:literal, $ty:ty) => {{
                let cname = CString::new($name).unwrap();
                let ptr = GetProcAddress(hmod, cname.as_ptr() as *const u8);
                match ptr {
                    Some(p) => std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(p),
                    None => {
                        FreeLibrary(hmod);
                        emit_fatal(&format!("Missing symbol {} in lua51.dll", $name));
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
            emit_fatal("luaL_newstate returned null");
            return 6;
        }
        lua_openlibs(l);

        let set_global_str = |key: &str, val: &str| {
            let ck = CString::new(key).unwrap_or_else(|_| CString::new("ERR").unwrap());
            let cv = CString::new(val).unwrap_or_else(|_| CString::new("").unwrap());
            lua_pushstring(l, cv.as_ptr());
            lua_setfield(l, LUA_GLOBALSINDEX, ck.as_ptr());
        };

        // Use GetShortPathNameW-normalized ASCII paths so lua51.dll's C fopen() succeeds even when
        // Windows %USERNAME% contains accented / Cyrillic / CJK characters!
        let clean_install = to_lua_safe_path(&install_dir);
        let clean_user = to_lua_safe_path(&user_dir);
        let clean_req = req_path_opt
            .as_deref()
            .map(to_lua_safe_path)
            .unwrap_or_default();
        let clean_resp = resp_path_opt
            .as_deref()
            .map(|p| {
                // `resp.json` does not exist yet so resolve short name on its existing parent dir!
                if let (Some(parent), Some(fname)) = (p.parent(), p.file_name()) {
                    let short_parent = to_lua_safe_path(parent);
                    format!("{}/{}", short_parent.trim_end_matches('/'), fname.to_string_lossy())
                } else {
                    to_lua_safe_path(p)
                }
            })
            .unwrap_or_default();

        set_global_str("NEXUS_INSTALL_PATH", &clean_install);
        set_global_str("NEXUS_REQ_PATH", &clean_req);
        set_global_str("NEXUS_RESP_PATH", &clean_resp);
        set_global_str("NEXUS_USER_PATH", &clean_user);
        set_global_str("NEXUS_DAEMON_MODE", if daemon_mode { "1" } else { "0" });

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

        let missing_resp = daemon_mode
            || resp_path_opt
                .as_deref()
                .map(|p| !p.is_file())
                .unwrap_or(true);
        if rc != 0 && missing_resp {
            let mut len: usize = 0;
            let err_ptr = lua_tolstring(l, -1, &mut len);
            let err_msg = if !err_ptr.is_null() && len > 0 {
                let slice = std::slice::from_raw_parts(err_ptr as *const u8, len);
                String::from_utf8_lossy(slice).to_string()
            } else {
                "Unknown Lua error".to_string()
            };
            emit_fatal(&err_msg);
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

    #[test]
    fn blocks_unc_semicolon_and_system_pob2_dirs() {
        assert!(is_disallowed_pob2_dir(Path::new(r"\\attacker\share\PoB2")));
        assert!(is_disallowed_pob2_dir(Path::new(r"\\?\UNC\attacker\share\PoB2")));
        assert!(is_disallowed_pob2_dir(Path::new(r"C:\PoB2;\\evil\share")));
        assert!(is_disallowed_pob2_dir(Path::new("C:/Windows/System32")));
        assert!(is_disallowed_pob2_dir(Path::new(r"D:\Windows\Temp")));
        assert!(is_disallowed_pob2_dir(Path::new(r"C:\Users\foo\Downloads\PoB2")));
        assert!(validate_pob2_dir_override(r"\\attacker\share", false).is_err());
        assert!(is_confined_pob2_temp_path(r"C:\Windows\System32\evil.json", false).is_none());
    }

    #[test]
    fn verifies_translated_numbers_polarity_locale_and_scientific() {
        // Sign flip rejected
        assert!(verify_translated_numbers("-10% to Fire Resistance", "+10% to Fire Resistance").is_err());
        // Scientific notation rejected
        assert!(verify_translated_numbers("1e5 armour", "100000 armour").is_err());
        // Leading decimal .5 == 0.5, != 5
        assert!(verify_translated_numbers(".5% regen", "0.5% regen").is_ok());
        assert!(verify_translated_numbers(".5% regen", "5% regen").is_err());
        // Multi-group thousands & EU decimal comma
        assert!(verify_translated_numbers("1,234,567 DPS", "1234567 DPS").is_ok());
        assert!(verify_translated_numbers("1,5% speed", "1.5% speed").is_ok());
        // Range hyphen preserved (not treated as negative 20)
        assert!(verify_translated_numbers("Adds 10-20 Fire Damage", "Adds 10 to 20 Fire Damage").is_ok());
        // Swapped values across lines rejected
        assert!(verify_translated_numbers("+20 Life\n+80 Fire Res", "+80 Life\n+20 Fire Res").is_err());
    }

    #[test]
    fn parses_xml_tag_at_eof_and_respects_active_item_set() {
        let xml = r#"<PathOfBuilding2><Build className="Ranger" level="85"><PlayerStat stat="Life" value="2000">é"#;
        let parsed = parse_pob2_xml_summary(xml, Path::new("C:\\Builds\\eof.xml")).unwrap();
        assert_eq!(*parsed.stats.get("Life").unwrap(), 2000.0);

        let xml2 = r#"<PathOfBuilding2><Items activeItemSet="2">
<Item id="1">Rarity: RARE
Old Ring
Iron Ring
Implicits: 0
+10 to Life</Item>
<Item id="2">Rarity: RARE
New Ring
Topaz Ring
Implicits: 0
+80 to Life</Item>
<ItemSet id="1"><Slot name="Ring 1" itemId="1"/></ItemSet>
<ItemSet id="2" weaponSet="2"><Slot name="Ring 1" itemId="2"/></ItemSet>
</Items></PathOfBuilding2>"#;
        let p2 = parse_pob2_xml_summary(xml2, Path::new("C:\\Builds\\sets.xml")).unwrap();
        assert_eq!(p2.active_weapon_set, 2);
        assert_eq!(p2.items.len(), 1);
        assert_eq!(p2.items[0].name, "New Ring");
    }

    #[test]
    fn caches_and_invalidates_pob2_stat_weights() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .unwrap();

        let sample_weights = serde_json::json!({
            "source": "pob2_headless",
            "dpsStat": "CombinedDPS",
            "baseDps": 125000.0,
            "baseEhp": 22000.0,
            "probeSlot": "Ring 2",
            "probes": {
                "life": { "dpsPct": 0.0, "ehpPct": 0.032, "unit": 100 },
                "castSpeed": { "dpsPct": 0.65, "ehpPct": 0.0, "unit": 15 }
            }
        });

        save_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &[], &sample_weights).unwrap();
        // Exact match returns cached weights
        let loaded = load_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &[]);
        assert!(loaded.is_some());
        assert_eq!(loaded.unwrap()["dpsStat"], "CombinedDPS");

        // Different build path or different localChanges content misses cache
        let ch_a = vec![Pob2LocalEquipChange {
            id: "local-1".to_string(),
            slot: "Ring 1".to_string(),
            item_name: "Ring A".to_string(),
            replaced_name: None,
            raw_item_text: "+50 to maximum Life".to_string(),
            weapon_set: None,
            equipped_at: "2026-12-21T00:00:00Z".to_string(),
        }];
        let ch_b = vec![Pob2LocalEquipChange {
            id: "local-2".to_string(),
            slot: "Ring 1".to_string(),
            item_name: "Ring B".to_string(),
            replaced_name: None,
            raw_item_text: "+90 to maximum Life".to_string(),
            weapon_set: None,
            equipped_at: "2026-12-21T00:01:00Z".to_string(),
        }];
        assert!(load_cached_stat_weights(&conn, "C:\\Builds\\other.xml", &[]).is_none());
        assert!(load_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &ch_a).is_none());

        // Same localChanges.len() == 1 but DIFFERENT item content must MISS cache (anti-poisoning)!
        save_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &ch_a, &sample_weights).unwrap();
        assert!(load_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &ch_a).is_some());
        assert!(load_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &ch_b).is_none());

        // Saving local changes clears cached stat weights
        save_local_changes(&conn, &[]).unwrap();
        assert!(load_cached_stat_weights(&conn, "C:\\Builds\\spark.xml", &[]).is_none());
    }

    #[test]
    fn auto_selects_pob2_build_from_settings_or_most_recent_xml() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .unwrap();
        let db_mutex = Mutex::new(conn);

        let root = std::env::temp_dir().join(format!(
            "poe2_nexus_autosel_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let builds_dir = root.join("Builds");
        std::fs::create_dir_all(&builds_dir).unwrap();

        let xml_a = r#"<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Build className="Ranger" ascendClassName="Deadeye" level="84"/><Items><ItemSet id="1"/></Items></PathOfBuilding2>"#;
        let xml_b = r#"<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Build className="Duelist" ascendClassName="Master at Arms" level="88"/><Items><ItemSet id="1"/></Items></PathOfBuilding2>"#;

        let path_a = builds_dir.join("Alpha.xml");
        let path_b = builds_dir.join("Beta.xml");
        std::fs::write(&path_a, xml_a).unwrap();
        std::thread::sleep(Duration::from_millis(25));
        std::fs::write(&path_b, xml_b).unwrap();

        let ov = builds_dir.to_string_lossy().to_string();

        // 1. No Settings.xml and no saved build -> real prod loader auto-picks most recently modified build (Beta)
        let first = load_active_pob2_build_and_xml_unlocked(&db_mutex, &ov)
            .unwrap()
            .unwrap();
        assert_eq!(first.0.name, "Beta");
        assert_eq!(first.0.level, 88);

        // 2. Explicit user selection (Alpha) is always respected over auto-pick
        set_active_pob2_build_unlocked(&db_mutex, &path_a.to_string_lossy(), &ov).unwrap();
        let explicit = load_active_pob2_build_and_xml_unlocked(&db_mutex, &ov)
            .unwrap()
            .unwrap();
        assert_eq!(explicit.0.name, "Alpha");

        // 3. If saved build is cleared and Settings.xml names Alpha, auto-pick prefers Settings.xml
        {
            let guard = db_mutex.lock().unwrap();
            db::set_kv(&guard, KV_ACTIVE_BUILD, "").unwrap();
        }
        let settings_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Mode mode="BUILD"><Arg boolean="false"/><Arg string="{}"/></Mode></PathOfBuilding2>"#,
            path_a.to_string_lossy()
        );
        std::fs::write(root.join("Settings.xml"), settings_xml).unwrap();
        let from_settings = load_active_pob2_build_and_xml_unlocked(&db_mutex, &ov)
            .unwrap()
            .unwrap();
        assert_eq!(from_settings.0.name, "Alpha");
        assert!(!from_settings.0.path.starts_with(r"\\?\"));

        // 4. Regression: corrupt XML referenced by Settings.xml must NOT fail hard — falls back to valid build
        let corrupt_path = builds_dir.join("Corrupt.xml");
        std::fs::write(&corrupt_path, "<!DOCTYPE evil [<!ENTITY x \"y\">]><NotPoB/>").unwrap();
        {
            let guard = db_mutex.lock().unwrap();
            db::set_kv(&guard, KV_ACTIVE_BUILD, "").unwrap();
        }
        let bad_settings = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Mode mode="BUILD"><Arg string="{}"/></Mode></PathOfBuilding2>"#,
            corrupt_path.to_string_lossy()
        );
        std::fs::write(root.join("Settings.xml"), bad_settings).unwrap();
        let fallback = load_active_pob2_build_and_xml_unlocked(&db_mutex, &ov)
            .unwrap()
            .unwrap();
        assert!(
            fallback.0.name == "Alpha" || fallback.0.name == "Beta",
            "expected fallback to valid build, got {}",
            fallback.0.name
        );

        // 5. Real prod equip_local_item_unlocked persists and applies local override cleanly
        let changes = equip_local_item_unlocked(
            &db_mutex,
            &ov,
            "Ring 1",
            "Storm Loop",
            "Rarity: Rare\nStorm Loop\nTopaz Ring\n--------\n+90 to maximum Life",
            None,
        )
        .unwrap();
        assert_eq!(changes.len(), 1);
        let with_equip = load_active_pob2_build_and_xml_unlocked(&db_mutex, &ov)
            .unwrap()
            .unwrap();
        assert!(with_equip.0.items.iter().any(|i| i.slot == "Ring 1" && i.name == "Storm Loop"));

        // 6. Legacy Windows verbatim drive prefix (\\?\C:\...) recovers cleanly while UNC stays blocked
        let verbatim_b = format!(r"\\?\{}", path_b.to_string_lossy());
        assert!(validate_build_xml_path(&verbatim_b, &ov).is_ok());
        assert!(validate_build_xml_path(r"\\?\UNC\attacker\share\Beta.xml", &ov).is_err());

        // 7. Custom PoB2 install directory override succeeds on Windows (clean_canonical_path strips \\?\)
        let fake_pob2 = root.join("PoB2Install");
        std::fs::create_dir_all(fake_pob2.join("Modules")).unwrap();
        std::fs::write(fake_pob2.join("Launch.lua"), "-- launch").unwrap();
        std::fs::write(fake_pob2.join("lua51.dll"), b"MZ").unwrap();
        assert!(validate_pob2_dir_override(&fake_pob2.to_string_lossy(), true).is_ok());

        // 8. Ritualist 3rd ring slot is accepted and self-closing ItemSet parses cleanly
        assert!(is_valid_pob2_slot("Ring 3"));
        let summary = parse_pob2_xml_summary(xml_a, &path_a).unwrap();
        assert_eq!(summary.name, "Alpha");
        assert!(summary.items.is_empty());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn shutdown_pob2_daemon_never_blocks_when_daemon_mutex_is_contended() {
        let slot = POB2_DAEMON.get_or_init(|| Mutex::new(None));
        let _held = slot.lock().unwrap();
        let t0 = Instant::now();
        shutdown_pob2_daemon();
        let elapsed = t0.elapsed();
        POB2_SHUTTING_DOWN.store(false, Ordering::SeqCst);
        assert!(
            elapsed < Duration::from_millis(200),
            "shutdown_pob2_daemon must not block on contended POB2_DAEMON lock (took {:?})",
            elapsed
        );
    }

    #[test]
    fn v150_pobbin_url_zlib_import_reserved_names_and_eu_decimals() {
        use flate2::{write::ZlibEncoder, Compression};
        use std::io::Write;

        // 1. pobb.in URL validation (strict HTTPS allowlist, /id, /u/user/id, /raw, rejects foreign/http/query)
        assert_eq!(
            validate_pobbin_url("https://pobb.in/AbC123_-x").unwrap(),
            "https://pobb.in/AbC123_-x/raw"
        );
        assert_eq!(
            validate_pobbin_url("HTTPS://pobb.in/u/Egoshix/Build_99").unwrap(),
            "https://pobb.in/u/Egoshix/Build_99/raw"
        );
        assert_eq!(
            validate_pobbin_url("https://pobb.in/AbC123/raw").unwrap(),
            "https://pobb.in/AbC123/raw"
        );
        assert!(validate_pobbin_url("http://pobb.in/AbC123").is_err());
        assert!(validate_pobbin_url("https://evil.example/AbC123").is_err());
        assert!(validate_pobbin_url("https://pobb.in/AbC123?foo=bar").is_err());
        assert!(validate_pobbin_url("https://user@pobb.in/AbC123").is_err());

        // 2. PoB2 Base64 + zlib export code decode (valid roundtrip, XXE rejection, zip-bomb rejection)
        let encode_pob = |xml: &[u8]| -> String {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            enc.write_all(xml).unwrap();
            let compressed = enc.finish().unwrap();
            base64::engine::general_purpose::URL_SAFE.encode(compressed)
        };
        let sample_xml = r#"<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Build className="Shadow" ascendClassName="Infiltrator" level="91"/><Items><ItemSet id="1"/></Items></PathOfBuilding2>"#;
        let code = encode_pob(sample_xml.as_bytes());
        let decoded = decode_pob2_export_code(&code).unwrap();
        assert!(decoded.contains("Infiltrator"));

        let xxe_xml = r#"<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///C:/Windows/win.ini">]><PathOfBuilding2/>"#;
        assert!(decode_pob2_export_code(&encode_pob(xxe_xml.as_bytes())).is_err());

        let bomb_xml = format!("<PathOfBuilding2>{}</PathOfBuilding2>", "A".repeat(2_200_000));
        assert!(decode_pob2_export_code(&encode_pob(bomb_xml.as_bytes())).is_err());

        // 3. save_imported_pob2_xml_into sanitizes Windows reserved names & retries cleanly on collisions
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .unwrap();
        let imp_dir = std::env::temp_dir().join(format!(
            "poe2_nexus_imp_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let p1 = save_imported_pob2_xml_into(&conn, "", &imp_dir, sample_xml, Some("CON")).unwrap();
        let fn1 = Path::new(&p1.path).file_name().unwrap().to_string_lossy().to_string();
        assert!(!fn1.eq_ignore_ascii_case("CON.xml"));
        let p2 = save_imported_pob2_xml_into(&conn, "", &imp_dir, sample_xml, Some("CON")).unwrap();
        assert_ne!(p1.path, p2.path);
        let listed = list_pob2_builds_with_imports("", Some(&imp_dir)).unwrap();
        assert!(listed
            .iter()
            .any(|b| b.source.as_deref() == Some("imported") && b.level == 91));
        let _ = std::fs::remove_dir_all(&imp_dir);

        // 4. EU 3-decimal regression (0,125 == 0.125, != 125) + Bonded/Sanctified item parser
        assert!(verify_translated_numbers("0,125% regen", "0.125% regen").is_ok());
        assert!(verify_translated_numbers("0,125% regen", "125% regen").is_err());
        let bonded_clip = "Item Class: Gloves\nRarity: Rare\nStorm Grip\nSuede Bracers\n--------\nBonded: 20% chance to gain Charge (rune)\n--------\n+90 to maximum Life\nSanctified";
        let (_rar, _nm, _base, _ilvl, _rlvl, imps, mods, _raw) = parse_item_raw_block(bonded_clip);
        assert!(imps.iter().any(|m| m.contains("Bonded:")));
        assert!(mods.iter().any(|m| m.contains("maximum Life")));
        assert!(!mods.iter().any(|m| m.eq_ignore_ascii_case("Sanctified")));

        // 5. Phase 2 regressions: EU 3-decimal >= 1, space-separated numbers, XML Corrupted filter, quote-aware attr, Lua sandbox static check
        assert!(verify_translated_numbers("Attaques par seconde : 1,250", "Attacks per Second: 1.25").is_ok());
        assert!(verify_translated_numbers("1,250 Attaques", "999 Attacks").is_err());
        assert!(verify_translated_numbers("Level 70 100 Str", "Level 70 100 Str").is_ok());
        assert!(verify_translated_numbers("Level 70 100 Str", "Level 70100 Str").is_err());
        assert!(verify_translated_numbers("1\u{00A0}234 Armure", "1234 Armour").is_ok());

        // XML item block must not leak Corrupted / Mirrored / Sanctified into mods
        let xml_corrupt = "Rarity: RARE\nDoom Loop\nTopaz Ring\nImplicits: 0\n+80 to maximum Life\nCorrupted\nMirrored\nSanctified";
        let (_, _, _, _, _, _, xml_mods, _) = parse_item_raw_block(xml_corrupt);
        assert_eq!(xml_mods, vec!["+80 to maximum Life"]);

        // DE clipboard headers parsed cleanly
        let de_clip = "Gegenstandsklasse: Ringe\nSeltenheit: Selten\nSturmband\nTopasring\n--------\nGegenstandsstufe: 82\n--------\n+95 zu maximalem Leben\nVerderbt";
        let (de_rar, _, _, de_ilvl, _, _, de_mods, _) = parse_item_raw_block(de_clip);
        assert_eq!(de_rar, "Selten");
        assert_eq!(de_ilvl, Some(82));
        assert_eq!(de_mods, vec!["+95 zu maximalem Leben"]);

        // Quote-aware XML attribute extraction ignores attr names inside another attribute's value
        let tricky_tag = r#"<Slot note="fake name='Wrong'" name="Ring 1" itemId="7"/>"#;
        assert_eq!(extract_xml_attr(tricky_tag, "name").as_deref(), Some("Ring 1"));
        assert_eq!(extract_xml_attr(tricky_tag, "itemId").as_deref(), Some("7"));

        // Verify hardened Lua sandbox blocks debug module, stdio handles, io.input/output/lines/tmpfile, dofile, bytecode, and FFI preload
        assert!(POB2_HEADLESS_LUA.contains("[\"debug\"] = true"));
        assert!(POB2_HEADLESS_LUA.contains("io.stdin = nil"));
        assert!(POB2_HEADLESS_LUA.contains("io.stdout = nil"));
        assert!(POB2_HEADLESS_LUA.contains("io.stderr = nil"));
        assert!(POB2_HEADLESS_LUA.contains("io.write = function()"));
        assert!(POB2_HEADLESS_LUA.contains("io.input = function()"));
        assert!(POB2_HEADLESS_LUA.contains("io.output = function()"));
        assert!(POB2_HEADLESS_LUA.contains("io.lines = function()"));
        assert!(POB2_HEADLESS_LUA.contains("io.tmpfile = function()"));
        assert!(POB2_HEADLESS_LUA.contains("dofile = function("));
        assert!(POB2_HEADLESS_LUA.contains("package.preload[modName] = nil"));
        assert!(POB2_HEADLESS_LUA.contains("ALLOWED_C_MODULES"));
        assert!(POB2_HEADLESS_LUA.contains("batch_compare supports at most 12 items"));

        // Bounded daemon stdout frame reader rejects oversized lines without unbounded allocation
        let stream = format!("stray dll noise\r\n{DAEMON_FRAME_PREFIX}{{\"ok\":true}}\r\n");
        let mut cursor = std::io::Cursor::new(stream.into_bytes());
        let mut buf = Vec::new();
        assert_eq!(read_bounded_daemon_frame(&mut cursor, &mut buf, 128).unwrap(), None);
        assert_eq!(
            read_bounded_daemon_frame(&mut cursor, &mut buf, 128).unwrap().as_deref(),
            Some("{\"ok\":true}")
        );
        assert!(read_bounded_daemon_frame(&mut cursor, &mut buf, 128).is_err());

        let huge_no_newline = vec![b'A'; 4096];
        let mut huge_cursor = std::io::Cursor::new(huge_no_newline);
        let err = read_bounded_daemon_frame(&mut huge_cursor, &mut buf, 64).unwrap_err();
        assert!(err.contains("exceeded"));
        assert!(buf.len() <= 65);
    }

    #[test]
    fn parses_pob2_xml_active_tree_passives_weapon_sets_and_skill_groups() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build className="Ranger" ascendClassName="Deadeye" level="92" mainSocketGroup="1"/>
  <Tree activeSpec="2">
    <Spec title="Leveling" nodes="10,20,30"/>
    <Spec title="Endgame -> 92" nodes="100,200,300,200,400">
      <WeaponSet1 nodes="200,300"/>
      <WeaponSet2 nodes="400"/>
    </Spec>
  </Tree>
  <Skills activeSkillSet="2">
    <SkillSet id="1">
      <Skill enabled="true">
        <Gem nameSpec="Old Leveling Arrow" skillId="OldArrowPlayer" level="5" enabled="true"/>
      </Skill>
    </SkillSet>
    <SkillSet id="2">
      <Skill enabled="true" label="Main Clear" slot="Weapon 1" mainActiveSkill="1">
        <Gem nameSpec="Lightning Arrow" skillId="LightningArrowPlayer" gemId="Metadata/Items/Gems/SkillGemLightningArrow" level="20" quality="20" enabled="true">
          <StatSetIndex grantedEffect="LightningArrowPlayer" index="1"/>
        </Gem>
        <Gem nameSpec="Martial Tempo" skillId="SupportMartialTempoPlayer" gemId="Metadata/Items/Gems/SupportGemMartialTempo" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Primal Armament" skillId="SupportPrimalArmamentPlayer" level="20" quality="10" enabled="true"/>
        <Gem nameSpec="Disabled Support" skillId="SupportDisabledPlayer" enabled="false"/>
      </Skill>
      <Skill enabled="false" label="Bench">
        <Gem nameSpec="Ice Shot" skillId="IceShotPlayer" enabled="true"/>
      </Skill>
      <Skill enabled="true" removed="true" label="Removed">
        <Gem nameSpec="Gas Arrow" skillId="GasArrowPlayer" enabled="true"/>
      </Skill>
      <Skill enabled="true" label="Single Target">
        <Gem nameSpec="Lightning Rod" skillId="LightningRodPlayer" level="19" enabled="true"/>
        <Gem nameSpec="Scattershot Support" level="19" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>
  <Items><ItemSet id="1"/></Items>
</PathOfBuilding2>"#;

        let parsed = parse_pob2_xml_summary(xml, Path::new("C:\\Builds\\LA_Deadeye.xml")).unwrap();

        // Active Spec #2 selected (with `>` inside title attribute handled safely) + deduped nodes
        assert_eq!(parsed.passives, vec![100, 200, 300, 400]);
        assert_eq!(parsed.weapon_set_1_passives, vec![200, 300]);
        assert_eq!(parsed.weapon_set_2_passives, vec![400]);

        // Active SkillSet #2 selected; disabled & removed groups and disabled gems skipped
        assert_eq!(parsed.skills.len(), 2);
        assert_eq!(parsed.skills[0].label.as_deref(), Some("Main Clear"));
        assert_eq!(parsed.skills[0].slot.as_deref(), Some("Weapon 1"));
        assert_eq!(parsed.skills[0].active_skill.as_deref(), Some("Lightning Arrow"));
        assert_eq!(
            parsed.skills[0].support_gems,
            vec!["Martial Tempo", "Primal Armament"]
        );
        assert_eq!(parsed.skills[0].gems.len(), 3);
        assert!(!parsed.skills[0].gems[0].is_support);
        assert!(parsed.skills[0].gems[1].is_support);
        assert!(parsed.skills[0].gems[2].is_support);
        assert_eq!(parsed.skills[1].active_skill.as_deref(), Some("Lightning Rod"));
        assert_eq!(parsed.skills[1].support_gems, vec!["Scattershot Support"]);

        // Exact wire JSON camelCase contract matching TypeScript `Pob2BuildDetail`
        let wire = serde_json::to_value(&parsed).unwrap();
        assert_eq!(wire["passives"], serde_json::json!([100, 200, 300, 400]));
        assert_eq!(wire["weaponSet1Passives"], serde_json::json!([200, 300]));
        assert_eq!(wire["weaponSet2Passives"], serde_json::json!([400]));
        assert_eq!(wire["skills"][0]["activeSkill"], "Lightning Arrow");
        assert_eq!(
            wire["skills"][0]["supportGems"],
            serde_json::json!(["Martial Tempo", "Primal Armament"])
        );
        assert_eq!(wire["skills"][0]["gems"][1]["isSupport"], true);

        // Fallback when `<Skills>` contains `<Skill>` directly without `<SkillSet>` & self-closing `<Spec/>`
        let direct_xml = r#"<PathOfBuilding2>
            <Tree><Spec nodes="11,22"/></Tree>
            <Skills><Skill enabled="true"><Gem nameSpec="Cyclone" skillId="CyclonePlayer" enabled="true"/></Skill></Skills>
        </PathOfBuilding2>"#;
        let direct = parse_pob2_xml_summary(direct_xml, Path::new("C:\\Builds\\Direct.xml")).unwrap();
        assert_eq!(direct.passives, vec![11, 22]);
        assert!(direct.weapon_set_1_passives.is_empty());
        assert_eq!(direct.skills.len(), 1);
        assert_eq!(direct.skills[0].active_skill.as_deref(), Some("Cyclone"));
        let direct_wire = serde_json::to_value(&direct).unwrap();
        assert!(direct_wire.get("weaponSet1Passives").is_none());
        assert!(direct_wire.get("weaponSet2Passives").is_none());
    }
}
