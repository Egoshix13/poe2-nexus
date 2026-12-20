use chrono::{DateTime, Utc};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

static CACHED_CLIENT_LOG: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

const MAX_BUILD_BYTES: usize = 512 * 1024; // 512 KB
const MAX_FILTER_BYTES: usize = 4 * 1024 * 1024; // 4 MB
const CLIENT_TAIL_BYTES: u64 = 768 * 1024; // Read last 768 KB of Client.txt

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBuildSummary {
    pub file_name: String,
    pub name: String,
    pub author: Option<String>,
    pub ascendancy: Option<String>,
    pub passive_count: usize,
    pub skill_count: usize,
    pub slot_count: usize,
    pub modified_at: String,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFilterSummary {
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_at: String,
    pub version: Option<String>,
    pub strictness: Option<String>,
    pub author: Option<String>,
    pub rule_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientLogTailPayload {
    pub path: String,
    pub found: bool,
    pub changed: bool,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub tail_text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPoe2Paths {
    pub poe2_docs_dir: String,
    pub docs_exists: bool,
    pub build_planner_dir: String,
    pub client_log_path: Option<String>,
}

fn strip_win_drive_verbatim_fs(raw: &str) -> &str {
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

fn clean_canonical_path_fs(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    let stripped = strip_win_drive_verbatim_fs(&s);
    if stripped.len() != s.len() {
        PathBuf::from(stripped)
    } else {
        p
    }
}

/// Detects symbolic links and NTFS directory junctions without rejecting Windows 10/11
/// OneDrive Files On-Demand cloud placeholders (which set `FILE_ATTRIBUTE_REPARSE_POINT`
/// with a non-surrogate Cloud Filter reparse tag).
fn is_symlink_or_reparse_fs(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    meta.file_type().is_symlink()
}

fn is_disallowed_override_dir(path: &str) -> bool {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return true;
    }
    let raw_norm = trimmed.replace('/', "\\").to_ascii_lowercase();
    if raw_norm.starts_with(r"\\?\unc\") || raw_norm.starts_with(r"\\.\") {
        return true;
    }
    if raw_norm.starts_with(r"\\") && !raw_norm.starts_with(r"\\?\") {
        return true;
    }
    let stripped = raw_norm.strip_prefix(r"\\?\").unwrap_or(&raw_norm);
    let tail = if stripped.len() >= 2 && stripped.as_bytes()[1] == b':' {
        &stripped[2..]
    } else {
        stripped
    };
    tail == r"\windows"
        || tail.starts_with(r"\windows\")
        || tail.starts_with(r"\program files\windowsapps")
        || tail.starts_with(r"\system32")
        || tail.starts_with(r"\syswow64")
        || stripped.contains(r"\appdata\roaming\dev.poe2nexus.app")
}

fn write_atomic_new_file(target: &Path, dir: &Path, safe_name: &str, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut nonce = [0u8; 8];
    getrandom::getrandom(&mut nonce).map_err(|e| format!("CSPRNG error: {e}"))?;
    let hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let tmp = dir.join(format!(".{safe_name}.{hex}.tmp"));
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| format!("Failed creating temp file: {e}"))?;
    if let Err(e) = f.write_all(bytes).and_then(|_| f.flush()) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed writing temp file: {e}"));
    }
    drop(f);
    fs::rename(&tmp, target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed committing file: {e}")
    })
}

/// Resolve `%USERPROFILE%\Documents\My Games\Path of Exile 2` (or user override)
pub fn resolve_poe2_docs_dir(override_dir: &str) -> Result<PathBuf, String> {
    let trimmed = override_dir.trim();
    if !trimmed.is_empty() {
        if trimmed.contains("..")
            || trimmed.chars().any(|c| c.is_control())
            || is_disallowed_override_dir(trimmed)
        {
            return Err("Invalid PoE2 Documents path".to_string());
        }
        return Ok(PathBuf::from(trimmed));
    }

    if let Some(profile) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let docs = PathBuf::from(&profile)
            .join("Documents")
            .join("My Games")
            .join("Path of Exile 2");
        if docs.exists() {
            return Ok(docs);
        }
        // Check OneDrive Documents fallback on Windows
        let onedrive = PathBuf::from(&profile)
            .join("OneDrive")
            .join("Documents")
            .join("My Games")
            .join("Path of Exile 2");
        if onedrive.exists() {
            return Ok(onedrive);
        }
        return Ok(docs);
    }

    Err("Could not determine user Documents directory".to_string())
}

/// Strictly validate a single-segment filename with required extension (prevents path traversal).
/// Supports FilterBlade / Unicode filenames (e.g. `NeverSink's filter - 1-REGULAR.filter`, `Filtre_Élite.filter`)
/// while strictly rejecting traversal, invalid Windows characters, and reserved device names.
pub fn validate_safe_filename(file_name: &str, required_ext: &str) -> Result<String, String> {
    let trimmed = file_name.trim();
    let char_len = trimmed.chars().count();
    if char_len == 0 || char_len > 96 || trimmed.len() > 240 {
        return Err("Filename must be between 1 and 96 characters".to_string());
    }
    if trimmed.starts_with('.')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.contains(':')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("Filename contains forbidden path characters".to_string());
    }
    if !trimmed
        .to_ascii_lowercase()
        .ends_with(&required_ext.to_ascii_lowercase())
    {
        return Err(format!("Filename must end with '{required_ext}'"));
    }
    let stem = &trimmed[..trimmed.len() - required_ext.len()];
    let stem_trimmed = stem.trim();
    if stem_trimmed.is_empty() || stem_trimmed.ends_with('.') {
        return Err("Filename stem cannot be empty".to_string());
    }
    let stem_upper = stem_trimmed.split('.').next().unwrap_or("").to_ascii_uppercase();
    if matches!(
        stem_upper.as_str(),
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
    ) {
        return Err("Filename uses a reserved Windows device name".to_string());
    }
    if !trimmed.chars().all(|c| {
        c.is_alphanumeric()
            || matches!(
                c,
                ' ' | '_' | '-' | '.' | '(' | ')' | '\'' | '+' | '[' | ']' | ',' | '&'
            )
    }) {
        return Err("Filename contains unsupported characters".to_string());
    }
    Ok(trimmed.to_string())
}

fn ensure_confined_child(parent: &Path, safe_file_name: &str) -> Result<PathBuf, String> {
    let canonical_parent = parent
        .canonicalize()
        .map_err(|e| format!("Directory unavailable: {e}"))?;
    let clean_parent = clean_canonical_path_fs(canonical_parent.clone());
    if is_disallowed_override_dir(&clean_parent.to_string_lossy()) {
        return Err("Resolved directory path is disallowed".to_string());
    }
    let target = canonical_parent.join(safe_file_name);
    if target.exists() {
        let canonical_target = target
            .canonicalize()
            .map_err(|e| format!("Target path error: {e}"))?;
        if !canonical_target.starts_with(&canonical_parent) {
            return Err("Path escapes allowed PoE2 directory".to_string());
        }
        return Ok(clean_canonical_path_fs(canonical_target));
    }
    if target.parent() != Some(canonical_parent.as_path()) {
        return Err("Invalid nested target path".to_string());
    }
    Ok(clean_parent.join(safe_file_name))
}

fn system_time_iso(meta: &fs::Metadata) -> String {
    meta.modified()
        .ok()
        .map(|st| DateTime::<Utc>::from(st).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

/// Extract library roots from Steam `libraryfolders.vdf` so PoE2 on D:\, E:\, etc. is auto-detected.
pub fn parse_steam_library_paths(vdf_text: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for line in vdf_text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("\"path\"") {
            let parts: Vec<&str> = trimmed.split('"').collect();
            if parts.len() >= 4 {
                let raw = parts[3].replace("\\\\", "\\");
                if !raw.is_empty() {
                    out.push(PathBuf::from(raw));
                }
            }
        }
    }
    out
}

pub fn auto_detect_client_log(override_path: &str) -> Option<PathBuf> {
    let trimmed = override_path.trim();
    if !trimmed.is_empty() {
        if !trimmed.contains("..")
            && !trimmed.chars().any(|c| c.is_control())
            && !is_disallowed_override_dir(trimmed)
        {
            let p = PathBuf::from(trimmed);
            if !is_symlink_or_reparse_fs(&p) {
                let exact_name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("client.txt"))
                    .unwrap_or(false);
                if exact_name {
                    if let Ok(canon) = p.canonicalize() {
                        let clean = clean_canonical_path_fs(canon);
                        if !is_disallowed_override_dir(&clean.to_string_lossy()) && clean.is_file() {
                            return Some(clean);
                        }
                    }
                }
            }
        }
        return None;
    }

    // Fast-path cached auto-detected path (avoids re-reading Steam libraryfolders.vdf every 2s!)
    let cache = CACHED_CLIENT_LOG.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(ref cached_path) = *guard {
            if cached_path.is_file() {
                return Some(cached_path.clone());
            }
        }
    }

    let default_candidates: [PathBuf; 5] = [
        PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"C:\Program Files\Grinding Gear Games\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"D:\SteamLibrary\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"E:\SteamLibrary\steamapps\common\Path of Exile 2\logs\Client.txt"),
    ];

    let found = default_candidates.into_iter().find(|p| p.is_file()).or_else(|| {
        let vdf_path = PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf");
        let vdf = fs::read_to_string(&vdf_path).ok()?;
        parse_steam_library_paths(&vdf)
            .into_iter()
            .map(|lib| lib.join(r"steamapps\common\Path of Exile 2\logs\Client.txt"))
            .find(|p| p.is_file())
    });

    if let Some(ref path) = found {
        if let Ok(mut guard) = cache.lock() {
            *guard = Some(path.clone());
        }
    }
    found
}

pub fn detect_poe2_paths(docs_override: &str, log_override: &str) -> Result<DetectedPoe2Paths, String> {
    let docs = resolve_poe2_docs_dir(docs_override)?;
    let bp = docs.join("BuildPlanner");
    let client_log = auto_detect_client_log(log_override).map(|p| p.to_string_lossy().to_string());
    Ok(DetectedPoe2Paths {
        poe2_docs_dir: docs.to_string_lossy().to_string(),
        docs_exists: docs.exists(),
        build_planner_dir: bp.to_string_lossy().to_string(),
        client_log_path: client_log,
    })
}

// ============================================================
// BuildPlanner (*.build) Operations
// ============================================================

pub fn list_local_builds(docs_override: &str) -> Result<Vec<LocalBuildSummary>, String> {
    let bp_dir = resolve_poe2_docs_dir(docs_override)?.join("BuildPlanner");
    if !bp_dir.exists() {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();
    let entries = fs::read_dir(&bp_dir).map_err(|e| format!("Failed to read BuildPlanner dir: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if is_symlink_or_reparse_fs(&path) || !path.is_file() {
            continue;
        }
        let Some(name_os) = path.file_name() else { continue };
        let file_name = name_os.to_string_lossy().to_string();
        if !file_name.to_ascii_lowercase().ends_with(".build") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if meta.len() as usize > MAX_BUILD_BYTES {
            continue;
        }
        let raw = fs::read_to_string(&path).unwrap_or_default();
        let cleaned = raw.trim_start_matches('\u{feff}');
        let parsed = serde_json::from_str::<serde_json::Value>(cleaned).ok();

        let fallback_name = &file_name[..file_name.len().saturating_sub(6)];
        let build_name = parsed
            .as_ref()
            .and_then(|v| v.get("name"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(fallback_name)
            .to_string();

        results.push(LocalBuildSummary {
            file_name,
            name: build_name,
            author: parsed
                .as_ref()
                .and_then(|v| v.get("author"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            ascendancy: parsed
                .as_ref()
                .and_then(|v| v.get("ascendancy"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            passive_count: parsed
                .as_ref()
                .and_then(|v| v.get("passives"))
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0),
            skill_count: parsed
                .as_ref()
                .and_then(|v| v.get("skills"))
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0),
            slot_count: parsed
                .as_ref()
                .and_then(|v| v.get("inventory_slots"))
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0),
            modified_at: system_time_iso(&meta),
            size_bytes: meta.len(),
        });
    }
    results.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(results)
}

pub fn read_local_build(docs_override: &str, file_name: &str) -> Result<String, String> {
    let safe = validate_safe_filename(file_name, ".build")?;
    let bp_dir = resolve_poe2_docs_dir(docs_override)?.join("BuildPlanner");
    let target = ensure_confined_child(&bp_dir, &safe)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Build file not found: {e}"))?;
    if meta.len() as usize > MAX_BUILD_BYTES {
        return Err("Build file exceeds 512 KB safety limit".to_string());
    }
    fs::read_to_string(&target).map_err(|e| format!("Unable to read .build file: {e}"))
}

pub fn save_local_build(docs_override: &str, file_name: &str, json_content: &str) -> Result<String, String> {
    let safe = validate_safe_filename(file_name, ".build")?;
    if json_content.len() > MAX_BUILD_BYTES {
        return Err("Build JSON exceeds 512 KB limit".to_string());
    }
    // Validate valid JSON object before writing to PoE2 directory
    let parsed: serde_json::Value =
        serde_json::from_str(json_content).map_err(|e| format!("Invalid .build JSON: {e}"))?;
    if !parsed.is_object() {
        return Err(".build root must be a JSON object".to_string());
    }

    let bp_dir = resolve_poe2_docs_dir(docs_override)?.join("BuildPlanner");
    fs::create_dir_all(&bp_dir).map_err(|e| format!("Unable to create BuildPlanner dir: {e}"))?;
    let target = ensure_confined_child(&bp_dir, &safe)?;

    // Atomic write without UTF-8 BOM (CSPRNG temp filename + create_new prevents symlink attacks)
    write_atomic_new_file(&target, &bp_dir, &safe, json_content.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}

pub fn delete_local_build(docs_override: &str, file_name: &str) -> Result<(), String> {
    let safe = validate_safe_filename(file_name, ".build")?;
    let bp_dir = resolve_poe2_docs_dir(docs_override)?.join("BuildPlanner");
    let target = ensure_confined_child(&bp_dir, &safe)?;
    fs::remove_file(&target).map_err(|e| format!("Unable to delete .build file: {e}"))
}

// ============================================================
// Loot Filters (*.filter + local audio) Operations
// ============================================================

pub fn list_local_filters(docs_override: &str) -> Result<Vec<LocalFilterSummary>, String> {
    let docs_dir = resolve_poe2_docs_dir(docs_override)?;
    if !docs_dir.exists() {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();
    let entries = fs::read_dir(&docs_dir).map_err(|e| format!("Failed to scan PoE2 dir: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if is_symlink_or_reparse_fs(&path) || !path.is_file() {
            continue;
        }
        let Some(name_os) = path.file_name() else { continue };
        let file_name = name_os.to_string_lossy().to_string();
        if !file_name.to_ascii_lowercase().ends_with(".filter") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if meta.len() as usize > MAX_FILTER_BYTES {
            continue;
        }
        let raw_content = fs::read_to_string(&path).unwrap_or_default();
        let content = raw_content.trim_start_matches('\u{feff}');
        let mut version = None;
        let mut strictness = None;
        let mut author = None;
        let mut rule_count = 0usize;

        for line in content.lines() {
            let t = line.trim();
            let is_rule = ["Show", "Hide", "Minimal"].iter().any(|kw| {
                t.strip_prefix(kw)
                    .map(|rest| {
                        rest.is_empty()
                            || rest.starts_with('#')
                            || rest.starts_with(char::is_whitespace)
                    })
                    .unwrap_or(false)
            });
            if is_rule {
                rule_count += 1;
            } else if (version.is_none() || strictness.is_none() || author.is_none())
                && t.starts_with('#')
            {
                let c = t[1..].trim_start();
                let upper = c.to_ascii_uppercase();
                if version.is_none() && upper.starts_with("VERSION:") {
                    version = Some(c["VERSION:".len()..].trim().to_string());
                }
                if strictness.is_none() && upper.starts_with("TYPE:") {
                    strictness = Some(c["TYPE:".len()..].trim().to_string());
                }
                if author.is_none() && upper.starts_with("AUTHOR:") {
                    author = Some(c["AUTHOR:".len()..].trim().to_string());
                }
            }
        }

        results.push(LocalFilterSummary {
            file_name,
            size_bytes: meta.len(),
            modified_at: system_time_iso(&meta),
            version,
            strictness,
            author,
            rule_count,
        });
    }
    results.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(results)
}

fn collect_sound_files_recursive(
    dir: &Path,
    rel_prefix: &str,
    depth: usize,
    out: &mut Vec<String>,
) {
    if depth > 3 || out.len() >= 1000 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let p = entry.path();
        if is_symlink_or_reparse_fs(&p) {
            continue;
        }
        let Some(name) = p.file_name().map(|n| n.to_string_lossy().to_string()) else {
            continue;
        };
        if p.is_dir() {
            if name.starts_with('.') || name.eq_ignore_ascii_case("BuildPlanner") {
                continue;
            }
            let next_prefix = if rel_prefix.is_empty() {
                name
            } else {
                format!("{rel_prefix}/{name}")
            };
            collect_sound_files_recursive(&p, &next_prefix, depth + 1, out);
        } else if p.is_file() {
            let lower = name.to_ascii_lowercase();
            if lower.ends_with(".mp3") || lower.ends_with(".wav") || lower.ends_with(".ogg") {
                let rel = if rel_prefix.is_empty() {
                    name
                } else {
                    format!("{rel_prefix}/{name}")
                };
                out.push(rel);
                if out.len() >= 1000 {
                    break;
                }
            }
        }
    }
}

pub fn list_local_filter_sounds(docs_override: &str) -> Result<Vec<String>, String> {
    let docs_dir = resolve_poe2_docs_dir(docs_override)?;
    if !docs_dir.exists() {
        return Ok(Vec::new());
    }
    let mut sounds = Vec::new();
    collect_sound_files_recursive(&docs_dir, "", 0, &mut sounds);
    sounds.sort();
    Ok(sounds)
}

pub fn read_local_filter(docs_override: &str, file_name: &str) -> Result<String, String> {
    let safe = validate_safe_filename(file_name, ".filter")?;
    let docs_dir = resolve_poe2_docs_dir(docs_override)?;
    let target = ensure_confined_child(&docs_dir, &safe)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Filter file not found: {e}"))?;
    if meta.len() as usize > MAX_FILTER_BYTES {
        return Err("Filter file exceeds 4 MB safety limit".to_string());
    }
    fs::read_to_string(&target).map_err(|e| format!("Unable to read .filter file: {e}"))
}

pub fn save_local_filter(
    docs_override: &str,
    file_name: &str,
    content: &str,
) -> Result<serde_json::Value, String> {
    let safe = validate_safe_filename(file_name, ".filter")?;
    if content.len() > MAX_FILTER_BYTES {
        return Err("Filter content exceeds 4 MB safety limit".to_string());
    }
    let docs_dir = resolve_poe2_docs_dir(docs_override)?;
    fs::create_dir_all(&docs_dir).map_err(|e| format!("Unable to access PoE2 docs dir: {e}"))?;
    let target = ensure_confined_child(&docs_dir, &safe)?;

    // Automatic timestamped backup before overwriting an existing filter (refuses symlinks, avoids 1s collisions)
    let mut backup_path: Option<String> = None;
    if target.exists() && !is_symlink_or_reparse_fs(&target) {
        let backup_dir = docs_dir.join(".nexus-backups");
        if !backup_dir.exists() {
            fs::create_dir(&backup_dir)
                .map_err(|e| format!("Unable to create .nexus-backups dir: {e}"))?;
        }
        if !is_symlink_or_reparse_fs(&backup_dir) && backup_dir.is_dir() {
            let stamp = Utc::now().format("%Y%m%d-%H%M%S-%3f");
            let bak = backup_dir.join(format!("{safe}.{stamp}.bak"));
            if let Ok(src) = fs::File::open(&target) {
                use std::io::Read;
                let mut buf = Vec::new();
                if src.take(4 * 1024 * 1024 + 1).read_to_end(&mut buf).is_ok()
                    && buf.len() <= 4 * 1024 * 1024
                {
                    if let Ok(mut dst) = fs::OpenOptions::new().write(true).create_new(true).open(&bak) {
                        use std::io::Write;
                        if dst.write_all(&buf).is_ok() {
                            backup_path = Some(bak.to_string_lossy().to_string());
                        }
                    }
                }
            }
        }
    }

    write_atomic_new_file(&target, &docs_dir, &safe, content.as_bytes())?;

    Ok(serde_json::json!({
        "savedPath": target.to_string_lossy().to_string(),
        "backupPath": backup_path,
        "bytes": content.len()
    }))
}

// ============================================================
// Client.txt Read-Only Tail
// ============================================================

/// Metadata-gated read-only tail reader: checks `fs::metadata()` first so 2s live polling
/// does zero disk reads when PoE2 hasn't appended new lines to `Client.txt`.
pub fn read_client_log_tail_if_changed(
    log_override: &str,
    known_size: Option<u64>,
    known_modified_at: Option<&str>,
) -> Result<ClientLogTailPayload, String> {
    let Some(path) = auto_detect_client_log(log_override) else {
        return Ok(ClientLogTailPayload {
            path: log_override.to_string(),
            found: false,
            changed: true,
            size_bytes: 0,
            modified_at: None,
            tail_text: String::new(),
        });
    };

    let meta = fs::metadata(&path).map_err(|e| format!("Unable to stat Client.txt: {e}"))?;
    let total_len = meta.len();
    let modified_iso = system_time_iso(&meta);

    if let Some(prev_size) = known_size {
        let same_mtime = known_modified_at
            .map(|m| m == modified_iso)
            .unwrap_or(false);
        if total_len == prev_size && same_mtime {
            return Ok(ClientLogTailPayload {
                path: path.to_string_lossy().to_string(),
                found: true,
                changed: false,
                size_bytes: total_len,
                modified_at: Some(modified_iso),
                tail_text: String::new(),
            });
        }
    }

    let mut file =
        File::open(&path).map_err(|e| format!("Unable to open Client.txt read-only: {e}"))?;

    let start_pos = total_len.saturating_sub(CLIENT_TAIL_BYTES);
    file.seek(SeekFrom::Start(start_pos))
        .map_err(|e| format!("Unable to seek Client.txt: {e}"))?;

    let mut buf = Vec::with_capacity((total_len - start_pos).min(CLIENT_TAIL_BYTES) as usize);
    file.read_to_end(&mut buf)
        .map_err(|e| format!("Unable to read Client.txt tail: {e}"))?;

    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if start_pos > 0 {
        if let Some(nl) = text.find('\n') {
            text = text[nl + 1..].to_string();
        }
    }

    Ok(ClientLogTailPayload {
        path: path.to_string_lossy().to_string(),
        found: true,
        changed: true,
        size_bytes: total_len,
        modified_at: Some(modified_iso),
        tail_text: text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filename_traversal_guard() {
        assert!(validate_safe_filename("My_Build (1).build", ".build").is_ok());
        assert!(validate_safe_filename("FilterBlade.filter", ".filter").is_ok());
        assert!(validate_safe_filename("NeverSink's filter - 1-REGULAR.filter", ".filter").is_ok());
        assert!(validate_safe_filename("Filtre_Élite [1.0]+Strict.filter", ".filter").is_ok());

        for bad in [
            "",
            ".hidden.build",
            "../escape.build",
            "sub/dir.build",
            "sub\\dir.build",
            "C:\\evil.build",
            "wrong.json",
            "evil\0.build",
            "bad;cmd.filter",
            "CON.build",
            "NUL.build",
            "COM1.build",
        ] {
            assert!(
                validate_safe_filename(bad, ".build").is_err(),
                "Expected rejection for: {bad}"
            );
        }
    }

    #[test]
    fn steam_vdf_parser_extracts_libraries() {
        let sample = r#"
"libraryfolders"
{
    "0"
    {
        "path"		"C:\\Program Files (x86)\\Steam"
    }
    "1"
    {
        "path"		"D:\\SteamLibrary"
    }
}
"#;
        let libs = parse_steam_library_paths(sample);
        assert_eq!(libs.len(), 2);
        assert_eq!(libs[1], PathBuf::from(r"D:\SteamLibrary"));
    }

    #[test]
    fn client_log_metadata_gate_skips_unchanged_reads() {
        let dir = std::env::temp_dir().join(format!(
            "poe2_nexus_log_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        let log_path = dir.join("Client.txt");
        let path_str = log_path.to_string_lossy().to_string();

        fs::write(&log_path, "2026/12/18 16:41:26 1 2caa [DEBUG Client 1] Generating level 79 area \"MapFrozenFalls\" with seed 99\n").unwrap();

        let first = read_client_log_tail_if_changed(&path_str, None, None).unwrap();
        assert!(first.found);
        assert!(first.changed);
        assert!(first.tail_text.contains("MapFrozenFalls"));

        let second = read_client_log_tail_if_changed(
            &path_str,
            Some(first.size_bytes),
            first.modified_at.as_deref(),
        )
        .unwrap();
        assert!(second.found);
        assert!(!second.changed);
        assert!(second.tail_text.is_empty());

        let mut updated = first.tail_text.clone();
        updated.push_str("2026/12/18 16:45:00 2 775a [INFO Client 1] [SCENE] Set Source [Frozen Falls]\n");
        fs::write(&log_path, updated).unwrap();

        let third = read_client_log_tail_if_changed(
            &path_str,
            Some(first.size_bytes),
            first.modified_at.as_deref(),
        )
        .unwrap();
        assert!(third.found);
        assert!(third.changed);
        assert!(third.tail_text.contains("Frozen Falls"));

        let _ = fs::remove_dir_all(&dir);
    }
}
