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
const CLIENT_DELTA_MAX_BYTES: u64 = 256 * 1024; // Bounded delta read per incremental tick
const MAX_FILTER_BACKUPS: usize = 25;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientLogDeltaEvent {
    pub path: String,
    pub lines: Vec<String>,
    pub reset: bool,
    pub size_bytes: u64,
}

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
    // Retry transient Windows / OneDrive sharing violations (ERROR_ACCESS_DENIED=5, ERROR_SHARING_VIOLATION=32)
    let retry_delays_ms = [20u64, 45, 90, 150];
    let mut last_err = None;
    for attempt in 0..=retry_delays_ms.len() {
        match fs::rename(&tmp, target) {
            Ok(()) => return Ok(()),
            Err(e) => {
                let transient = e.kind() == std::io::ErrorKind::PermissionDenied
                    || matches!(e.raw_os_error(), Some(5 | 32));
                if transient && attempt < retry_delays_ms.len() {
                    std::thread::sleep(std::time::Duration::from_millis(retry_delays_ms[attempt]));
                    continue;
                }
                last_err = Some(e);
                break;
            }
        }
    }
    let _ = fs::remove_file(&tmp);
    Err(format!(
        "Failed committing file: {}",
        last_err
            .map(|e| e.to_string())
            .unwrap_or_else(|| "rename failed".to_string())
    ))
}

/// Validates a user-configured PoE2 Documents override before persisting settings.
pub fn validate_poe2_docs_override(override_dir: &str) -> Result<(), String> {
    let trimmed = override_dir.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed.len() > 512 {
        return Err("PoE2 Documents path is too long".to_string());
    }
    let resolved = resolve_poe2_docs_dir(trimmed)?;
    if !resolved.is_absolute() {
        return Err("PoE2 Documents path must be an absolute directory path".to_string());
    }
    if resolved.exists() && !resolved.is_dir() {
        return Err("PoE2 Documents path must point to a directory".to_string());
    }
    Ok(())
}

/// Validates a user-configured `Client.txt` override before persisting settings.
pub fn validate_client_log_override(override_path: &str) -> Result<(), String> {
    let trimmed = override_path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed.len() > 512
        || trimmed.contains("..")
        || trimmed.chars().any(|c| c.is_control())
        || is_disallowed_override_dir(trimmed)
    {
        return Err("Invalid Client.txt path".to_string());
    }
    let p = PathBuf::from(trimmed);
    let exact_name = p
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("client.txt"))
        .unwrap_or(false);
    if !exact_name {
        return Err("Client log path must point to a file named Client.txt".to_string());
    }
    if is_symlink_or_reparse_fs(&p) {
        return Err("Symlink Client.txt paths are not allowed".to_string());
    }
    if p.exists() {
        let canon = p
            .canonicalize()
            .map_err(|e| format!("Unable to resolve Client.txt path: {e}"))?;
        let clean = clean_canonical_path_fs(canon);
        if is_disallowed_override_dir(&clean.to_string_lossy()) || !clean.is_file() {
            return Err("Resolved Client.txt path is disallowed or not a file".to_string());
        }
    }
    Ok(())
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
        let p = PathBuf::from(trimmed);
        if p.exists() {
            if is_symlink_or_reparse_fs(&p) {
                return Err("Symlink PoE2 Documents directory is not allowed".to_string());
            }
            let canon = p
                .canonicalize()
                .map_err(|e| format!("Unable to resolve PoE2 Documents dir: {e}"))?;
            let clean = clean_canonical_path_fs(canon);
            if is_disallowed_override_dir(&clean.to_string_lossy()) {
                return Err("Resolved PoE2 Documents path is disallowed".to_string());
            }
            return Ok(clean);
        }
        return Ok(p);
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
    if target.symlink_metadata().is_ok() {
        if is_symlink_or_reparse_fs(&target) {
            return Err("Symlink target files are not allowed in PoE2 directory".to_string());
        }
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

/// Reads `HKCU\Software\Valve\Steam\SteamPath` on Windows so non-C: Steam installs are discovered.
#[cfg(target_os = "windows")]
fn read_steam_install_dir_from_registry() -> Option<PathBuf> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(
            hkey: isize,
            subkey: *const u16,
            options: u32,
            sam: u32,
            phk_result: *mut isize,
        ) -> i32;
        fn RegQueryValueExW(
            hkey: isize,
            value_name: *const u16,
            reserved: *mut u32,
            val_type: *mut u32,
            data: *mut u8,
            data_len: *mut u32,
        ) -> i32;
        fn RegCloseKey(hkey: isize) -> i32;
    }

    const HKEY_CURRENT_USER: isize = -2147483647isize; // 0x80000001
    const KEY_READ: u32 = 0x20019;
    const REG_SZ: u32 = 1;

    let subkey: Vec<u16> = OsStr::new(r"Software\Valve\Steam")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let val_name: Vec<u16> = OsStr::new("SteamPath")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut hkey: isize = 0;
    let rc = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) };
    if rc != 0 || hkey == 0 {
        return None;
    }
    let mut reg_type: u32 = 0;
    let mut buf = [0u16; 512];
    let mut byte_len = (buf.len() * 2) as u32;
    let qrc = unsafe {
        RegQueryValueExW(
            hkey,
            val_name.as_ptr(),
            std::ptr::null_mut(),
            &mut reg_type,
            buf.as_mut_ptr() as *mut u8,
            &mut byte_len,
        )
    };
    unsafe {
        RegCloseKey(hkey);
    }
    if qrc != 0 || reg_type != REG_SZ || byte_len < 2 {
        return None;
    }
    let u16_len = (byte_len as usize / 2).min(buf.len());
    let nul = buf[..u16_len].iter().position(|&c| c == 0).unwrap_or(u16_len);
    let raw = String::from_utf16_lossy(&buf[..nul]).trim().to_string();
    if raw.is_empty() {
        None
    } else {
        Some(PathBuf::from(raw.replace('/', "\\")))
    }
}

#[cfg(not(target_os = "windows"))]
fn read_steam_install_dir_from_registry() -> Option<PathBuf> {
    None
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

    // Fast-path cached auto-detected path (avoids re-reading Steam libraryfolders.vdf every tick!)
    let cache = CACHED_CLIENT_LOG.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(ref cached_path) = *guard {
            if cached_path.is_file() {
                return Some(cached_path.clone());
            }
        }
    }

    let default_candidates: [PathBuf; 9] = [
        PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"C:\Program Files\Grinding Gear Games\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"C:\Program Files\Epic Games\PathOfExile2\logs\Client.txt"),
        PathBuf::from(r"D:\SteamLibrary\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"E:\SteamLibrary\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"D:\Steam\steamapps\common\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"D:\Games\Path of Exile 2\logs\Client.txt"),
        PathBuf::from(r"E:\Games\Path of Exile 2\logs\Client.txt"),
    ];

    let found = default_candidates.into_iter().find(|p| p.is_file()).or_else(|| {
        let mut steam_roots = Vec::new();
        if let Some(reg_root) = read_steam_install_dir_from_registry() {
            steam_roots.push(reg_root);
        }
        for fallback in [
            r"C:\Program Files (x86)\Steam",
            r"C:\Steam",
            r"D:\Steam",
            r"E:\Steam",
            r"F:\Steam",
        ] {
            let p = PathBuf::from(fallback);
            if !steam_roots.contains(&p) {
                steam_roots.push(p);
            }
        }
        for root in steam_roots {
            let direct = root.join(r"steamapps\common\Path of Exile 2\logs\Client.txt");
            if direct.is_file() {
                return Some(direct);
            }
            let vdf_path = root.join(r"steamapps\libraryfolders.vdf");
            if let Ok(vdf) = fs::read_to_string(&vdf_path) {
                if let Some(hit) = parse_steam_library_paths(&vdf)
                    .into_iter()
                    .map(|lib| lib.join(r"steamapps\common\Path of Exile 2\logs\Client.txt"))
                    .find(|p| p.is_file())
                {
                    return Some(hit);
                }
            }
        }
        None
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
                            prune_old_filter_backups(&backup_dir, MAX_FILTER_BACKUPS);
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

fn prune_old_filter_backups(backup_dir: &Path, keep: usize) {
    let Ok(rd) = fs::read_dir(backup_dir) else {
        return;
    };
    let mut baks: Vec<(std::time::SystemTime, PathBuf)> = rd
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if is_symlink_or_reparse_fs(&p) || !p.is_file() {
                return None;
            }
            let is_bak = p
                .extension()
                .and_then(|ex| ex.to_str())
                .map(|ex| ex.eq_ignore_ascii_case("bak"))
                .unwrap_or(false);
            if !is_bak {
                return None;
            }
            let mtime = e
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
            Some((mtime, p))
        })
        .collect();
    if baks.len() <= keep {
        return;
    }
    baks.sort_by_key(|a| std::cmp::Reverse(a.0));
    for (_, old_path) in baks.into_iter().skip(keep) {
        let _ = fs::remove_file(old_path);
    }
}

// ============================================================
// Client.txt Read-Only Tail & Event-Driven Delta Watcher
// ============================================================

/// Handle-based metadata-gated read-only tail reader: opens `Client.txt` read-only and queries
/// `file.metadata()` (`GetFileInformationByHandle`, always live on Windows NTFS!) so polling never
/// suffers from directory-entry caching staleness, handles mid-read truncation, and caps read size.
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

    let mut file =
        File::open(&path).map_err(|e| format!("Unable to open Client.txt read-only: {e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("Unable to stat Client.txt handle: {e}"))?;
    let mut total_len = meta.len();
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

    let mut start_pos = total_len.saturating_sub(CLIENT_TAIL_BYTES);
    file.seek(SeekFrom::Start(start_pos))
        .map_err(|e| format!("Unable to seek Client.txt: {e}"))?;

    let read_cap = CLIENT_TAIL_BYTES + 64 * 1024;
    let mut buf = Vec::with_capacity((total_len - start_pos).min(CLIENT_TAIL_BYTES) as usize);
    (&file)
        .take(read_cap)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Unable to read Client.txt tail: {e}"))?;

    // Guard against log truncation/rotation between metadata() and seek() (seeking past EOF returns 0 bytes)
    if start_pos > 0 && buf.is_empty() {
        if let Ok(fresh_meta) = file.metadata() {
            total_len = fresh_meta.len();
            start_pos = total_len.saturating_sub(CLIENT_TAIL_BYTES);
            let _ = file.seek(SeekFrom::Start(start_pos));
            let _ = (&file).take(read_cap).read_to_end(&mut buf);
        }
    } else if buf.len() as u64 > total_len.saturating_sub(start_pos) {
        total_len = start_pos.saturating_add(buf.len() as u64);
    }

    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if start_pos > 0 {
        if let Some(nl) = text.find('\n') {
            text = text[nl + 1..].to_string();
        }
    } else if let Some(stripped) = text.strip_prefix('\u{feff}') {
        text = stripped.to_string();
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

/// Splits any incomplete trailing multi-byte UTF-8 sequence (1..=3 bytes) off the end of `buf`
/// so chunked 256 KB reads or mid-character writes never corrupt non-ASCII lines into U+FFFD.
fn split_trailing_incomplete_utf8(buf: &[u8]) -> (&[u8], &[u8]) {
    let tail_start = buf.len().saturating_sub(4);
    let mut i = buf.len();
    while i > tail_start {
        i -= 1;
        let b = buf[i];
        if (b & 0xC0) != 0x80 {
            let expected_len = if b < 0x80 {
                1
            } else if (b & 0xE0) == 0xC0 {
                2
            } else if (b & 0xF0) == 0xE0 {
                3
            } else if (b & 0xF8) == 0xF0 {
                4
            } else {
                return (buf, &[]);
            };
            let actual_len = buf.len() - i;
            if actual_len < expected_len && buf[i + 1..].iter().all(|&c| (c & 0xC0) == 0x80) {
                return (&buf[..i], &buf[i..]);
            }
            return (buf, &[]);
        }
    }
    (buf, &[])
}

/// Lightweight incremental byte-offset delta watcher for `Client.txt`.
/// Uses handle-based `file.metadata()` so appended lines (whispers, zone changes, boss kills)
/// are emitted in <500ms while reading only the newly appended delta bytes (instead of 768 KB).
#[derive(Default)]
pub struct ClientLogDeltaWatcher {
    tracked_path: Option<PathBuf>,
    last_offset: u64,
    partial_line: String,
    pending_utf8: Vec<u8>,
    initialized: bool,
}

impl ClientLogDeltaWatcher {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn poll_delta(&mut self, log_override: &str) -> Option<ClientLogDeltaEvent> {
        let path = auto_detect_client_log(log_override)?;
        let mut file = File::open(&path).ok()?;
        let meta = file.metadata().ok()?;
        let total_len = meta.len();

        let path_changed = self.tracked_path.as_ref() != Some(&path);
        if path_changed || !self.initialized {
            self.tracked_path = Some(path);
            self.last_offset = total_len;
            self.partial_line.clear();
            self.pending_utf8.clear();
            self.initialized = true;
            return None;
        }

        let mut reset = false;
        if total_len < self.last_offset {
            // File was truncated or rotated: rewind at most CLIENT_DELTA_MAX_BYTES so the reset tick
            // lands cleanly at EOF (`last_offset == total_len`) and never replays duplicate lines on tick 2
            // after the frontend reloads the full tail on `reset: true`.
            reset = true;
            self.last_offset = total_len.saturating_sub(CLIENT_DELTA_MAX_BYTES);
            self.partial_line.clear();
            self.pending_utf8.clear();
        }

        if total_len == self.last_offset && !reset {
            return None;
        }

        let to_read = total_len
            .saturating_sub(self.last_offset)
            .min(CLIENT_DELTA_MAX_BYTES);
        if to_read == 0 {
            if reset {
                return Some(ClientLogDeltaEvent {
                    path: path.to_string_lossy().to_string(),
                    lines: Vec::new(),
                    reset: true,
                    size_bytes: self.last_offset,
                });
            }
            return None;
        }

        let start_pos = self.last_offset;
        file.seek(SeekFrom::Start(start_pos)).ok()?;
        let mut raw_buf = Vec::with_capacity(self.pending_utf8.len() + to_read as usize);
        if !self.pending_utf8.is_empty() {
            raw_buf.extend_from_slice(&self.pending_utf8);
            self.pending_utf8.clear();
        }
        let read_start = raw_buf.len();
        (&file).take(to_read).read_to_end(&mut raw_buf).ok()?;
        let bytes_read = (raw_buf.len() - read_start) as u64;
        if bytes_read == 0 && !reset {
            return None;
        }
        self.last_offset = start_pos.saturating_add(bytes_read);

        let (valid_slice, trailing_incomplete) = split_trailing_incomplete_utf8(&raw_buf);
        if !trailing_incomplete.is_empty() {
            self.pending_utf8.extend_from_slice(trailing_incomplete);
        }

        let mut chunk = String::from_utf8_lossy(valid_slice).into_owned();
        if reset && start_pos > 0 {
            if let Some(nl) = chunk.find('\n') {
                chunk = chunk[nl + 1..].to_string();
            }
        }
        if start_pos == 0 {
            if let Some(stripped) = chunk.strip_prefix('\u{feff}') {
                chunk = stripped.to_string();
            }
        }

        let combined = if self.partial_line.is_empty() {
            chunk
        } else {
            let mut s = std::mem::take(&mut self.partial_line);
            s.push_str(&chunk);
            s
        };

        let mut lines = Vec::new();
        let mut cursor = combined.as_str();
        while let Some(nl) = cursor.find('\n') {
            let line = cursor[..nl].trim_end_matches('\r');
            if !line.is_empty() {
                lines.push(line.to_string());
            }
            cursor = &cursor[nl + 1..];
        }
        if !cursor.is_empty() && cursor.len() <= 16 * 1024 {
            self.partial_line = cursor.to_string();
        }

        if lines.is_empty() && !reset {
            return None;
        }

        Some(ClientLogDeltaEvent {
            path: path.to_string_lossy().to_string(),
            lines,
            reset,
            size_bytes: self.last_offset,
        })
    }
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

    #[test]
    fn client_log_delta_watcher_emits_appends_buffers_partials_and_detects_truncation() {
        let dir = std::env::temp_dir().join(format!(
            "poe2_nexus_delta_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        let log_path = dir.join("Client.txt");
        let path_str = log_path.to_string_lossy().to_string();

        fs::write(&log_path, "2026/12/21 10:00:00 1 a [INFO Client 1] Initial line\n").unwrap();
        let mut watcher = ClientLogDeltaWatcher::new();
        // First poll arms offset without flooding historical lines
        assert!(watcher.poll_delta(&path_str).is_none());
        // Unchanged -> None
        assert!(watcher.poll_delta(&path_str).is_none());

        // Append partial line without newline -> buffered, not emitted prematurely
        {
            use std::io::Write;
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b"2026/12/21 10:00:05 2 b [INFO Client 1] @From Buyer: Hi").unwrap();
        }
        assert!(watcher.poll_delta(&path_str).is_none());

        // Complete the line -> emitted cleanly
        {
            use std::io::Write;
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b", I would like to buy your item\n").unwrap();
        }
        let ev = watcher.poll_delta(&path_str).expect("expected completed line delta");
        assert!(!ev.reset);
        assert_eq!(ev.lines.len(), 1);
        assert!(ev.lines[0].contains("@From Buyer: Hi, I would like to buy your item"));

        // Truncate/rotate Client.txt -> emits reset=true with fresh content
        fs::write(&log_path, "2026/12/21 11:00:00 1 c [INFO Client 1] LOG FILE OPENING\n").unwrap();
        let ev2 = watcher.poll_delta(&path_str).expect("expected truncation reset delta");
        assert!(ev2.reset);
        assert_eq!(ev2.lines.len(), 1);
        assert!(ev2.lines[0].contains("LOG FILE OPENING"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn client_log_delta_watcher_handles_large_truncation_without_replay_and_utf8_splits() {
        use std::io::Write;

        let dir = std::env::temp_dir().join(format!(
            "poe2_nexus_delta_edge_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        let log_path = dir.join("Client.txt");
        let path_str = log_path.to_string_lossy().to_string();

        // 1. Seed a large >500 KB file so watcher arms past 500 KB
        let big_initial = "2026/12/22 10:00:00 1 a [INFO Client 1] Initial log line padding 0123456789\n"
            .repeat(8000);
        assert!(big_initial.len() > 500_000);
        fs::write(&log_path, &big_initial).unwrap();

        let mut watcher = ClientLogDeltaWatcher::new();
        assert!(watcher.poll_delta(&path_str).is_none());

        // 2. Rotate/truncate to ~320 KB (> CLIENT_DELTA_MAX_BYTES 256 KB, < initial 500 KB)
        let rotated = "2026/12/22 11:00:00 2 b [INFO Client 1] Rotated map line padding 0123456789\n"
            .repeat(4400);
        assert!(rotated.len() as u64 > CLIENT_DELTA_MAX_BYTES);
        assert!(rotated.len() < big_initial.len());
        fs::write(&log_path, &rotated).unwrap();

        let reset_ev = watcher
            .poll_delta(&path_str)
            .expect("expected reset delta on large truncation");
        assert!(reset_ev.reset);
        assert_eq!(reset_ev.size_bytes, rotated.len() as u64);
        // CRITICAL regression check: next poll must return None (zero duplicate replay of rotated lines!)
        assert!(
            watcher.poll_delta(&path_str).is_none(),
            "poll immediately after >256 KB truncation must not replay duplicate lines"
        );

        // 3. Split 2-byte ('é' = C3 A9), 3-byte ('Я' = D0 AF? actually '€' = E2 82 AC), and 4-byte ('🔥' = F0 9F 94 A5)
        //    UTF-8 sequences across consecutive writes — must reassemble cleanly with zero U+FFFD!
        {
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b"2026/12/22 11:05:00 3 c [INFO Client 1] @From \xC3").unwrap();
        }
        assert!(watcher.poll_delta(&path_str).is_none());
        {
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b"\xA9ric: Prix 10\xE2\x82").unwrap();
        }
        assert!(watcher.poll_delta(&path_str).is_none());
        {
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b"\xAC \xF0\x9F").unwrap();
        }
        assert!(watcher.poll_delta(&path_str).is_none());
        {
            let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
            f.write_all(b"\x94\xA5\n").unwrap();
        }
        let utf8_ev = watcher
            .poll_delta(&path_str)
            .expect("expected reassembled multi-byte UTF-8 line");
        assert!(!utf8_ev.reset);
        assert_eq!(utf8_ev.lines.len(), 1);
        assert!(utf8_ev.lines[0].contains("@From éric: Prix 10€ 🔥"));
        assert!(!utf8_ev.lines[0].contains('\u{FFFD}'));

        let _ = fs::remove_dir_all(&dir);
    }
}
