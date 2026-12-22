use reqwest::{redirect::Policy, Client, Url};
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

static UPDATE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct UpdateFlightGuard;

impl Drop for UpdateFlightGuard {
    fn drop(&mut self) {
        UPDATE_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

const ALLOWED_DOWNLOAD_PREFIX: &str = "https://github.com/Egoshix13/poe2-nexus/releases/download/";
const MAX_INSTALLER_BYTES: u64 = 45 * 1024 * 1024; // 45 MB safety cap (real NSIS installer is ~5.3 MB)

pub fn is_valid_sha256_hex(hash: &str) -> bool {
    let trimmed = hash.trim();
    trimmed.len() == 64 && trimmed.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn extract_asset_sha256(raw_digest: Option<&str>) -> Option<String> {
    let raw = raw_digest?.trim();
    let hex = raw
        .strip_prefix("sha256:")
        .or_else(|| raw.strip_prefix("SHA256:"))
        .unwrap_or(raw)
        .trim();
    if is_valid_sha256_hex(hex) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

fn normalize_github_asset_name(name: &str) -> String {
    name.trim()
        .trim_start_matches('*')
        .trim()
        .replace(' ', ".")
        .to_ascii_lowercase()
}

pub fn parse_sha256sums_for_asset(sums_text: &str, asset_name: &str) -> Option<String> {
    let target = normalize_github_asset_name(asset_name);
    if target.is_empty() {
        return None;
    }
    for line in sums_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((hash, rest)) = trimmed.split_once(char::is_whitespace) else {
            continue;
        };
        if !is_valid_sha256_hex(hash) {
            continue;
        }
        let clean_name = normalize_github_asset_name(rest);
        if clean_name == target {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub fn validate_installer_download_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid installer URL".to_string())?;
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Installer URL must be credential-free HTTPS".to_string());
    }
    let normalized = parsed.to_string();
    if !normalized.starts_with(ALLOWED_DOWNLOAD_PREFIX) {
        return Err("Installer download must originate from Egoshix13/poe2-nexus GitHub Releases".to_string());
    }
    if !parsed.path().to_ascii_lowercase().ends_with("-setup.exe") {
        return Err("Only NSIS -setup.exe installers are supported for automatic update".to_string());
    }
    Ok(normalized)
}

fn build_github_download_client() -> Result<Client, String> {
    let redirect_policy = Policy::custom(|attempt| {
        if attempt.previous().len() >= 4 {
            return attempt.error("Too many redirects during update download");
        }
        let url = attempt.url();
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        let allowed_host = host == "github.com"
            || host == "objects.githubusercontent.com"
            || host == "release-assets.githubusercontent.com";
        if url.scheme() == "https" && allowed_host {
            attempt.follow()
        } else {
            attempt.error("Redirected to untrusted update host")
        }
    });

    Client::builder()
        .user_agent(concat!("poe2-nexus-updater/", env!("CARGO_PKG_VERSION")))
        .redirect(redirect_policy)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("Failed creating updater HTTP client: {e}"))
}

use std::path::{Path, PathBuf};

/// Returns true when the current executable lives inside a per-machine Windows MSI install path
/// (`Program Files` / `Program Files (x86)`), where running a per-user NSIS `/S` installer will
/// install the new version under `%LOCALAPPDATA%\PoE2 Nexus\poe2-nexus.exe` instead of overwriting
/// the per-machine binary.
pub fn is_per_machine_msi_install(exe_path: &Path) -> bool {
    let norm = exe_path
        .to_string_lossy()
        .replace('/', "\\")
        .to_ascii_lowercase();
    let stripped = norm.strip_prefix(r"\\?\").unwrap_or(&norm);
    let tail = if stripped.len() >= 2 && stripped.as_bytes()[1] == b':' {
        &stripped[2..]
    } else {
        stripped
    };
    tail.starts_with(r"\program files\") || tail.starts_with(r"\program files (x86)\")
}

/// Resolves the alternate per-user NSIS install executable when updating from an MSI per-machine install.
pub fn resolve_nsis_alt_relaunch_exe(
    current_exe: &Path,
    local_app_data: Option<&Path>,
) -> Option<PathBuf> {
    if !is_per_machine_msi_install(current_exe) {
        return None;
    }
    let local = local_app_data?;
    let exe_name = current_exe
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("poe2-nexus.exe");
    Some(local.join("PoE2 Nexus").join(exe_name))
}

fn sanitize_version_tag(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .take(24)
        .collect();
    if cleaned.is_empty() {
        "latest".to_string()
    } else {
        cleaned
    }
}

/// Downloads the official NSIS installer from GitHub Releases, verifies its exact SHA-256
/// digest before writing execution handoff, silently installs after the app exits, and relaunches.
pub async fn download_verify_and_launch_update(
    app: &AppHandle,
    download_url: &str,
    expected_sha256: &str,
    version: &str,
) -> Result<(), String> {
    if UPDATE_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("An update installation is already in progress".to_string());
    }
    let _flight = UpdateFlightGuard;

    if !crate::ggg::is_newer_semver(env!("CARGO_PKG_VERSION"), version) {
        return Err("Refusing to install an older or equal version".to_string());
    }

    let safe_url = validate_installer_download_url(download_url)?;
    let expected = expected_sha256.trim().to_ascii_lowercase();
    if !is_valid_sha256_hex(&expected) {
        return Err("Missing valid SHA-256 digest — refusing to execute unverified installer".to_string());
    }

    let safe_ver = sanitize_version_tag(version);
    let client = build_github_download_client()?;

    let mut resp = client
        .get(&safe_url)
        .send()
        .await
        .map_err(|e| format!("Update download failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Update download HTTP {}", resp.status().as_u16()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    if total_bytes > MAX_INSTALLER_BYTES {
        return Err("Installer exceeds 45 MB safety limit".to_string());
    }

    let mut nonce = [0u8; 12];
    getrandom::getrandom(&mut nonce).map_err(|e| format!("CSPRNG error: {e}"))?;
    let nonce_hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let update_dir = std::env::temp_dir()
        .join("poe2-nexus-update")
        .join(&nonce_hex);
    fs::create_dir_all(&update_dir)
        .map_err(|e| format!("Unable to create temp update dir: {e}"))?;
    let installer_path = update_dir.join(format!("PoE2-Nexus-{safe_ver}-setup.exe"));

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&installer_path)
        .map_err(|e| {
            let _ = fs::remove_dir_all(&update_dir);
            format!("Unable to create temp installer file: {e}")
        })?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_pct: u32 = 0;

    let _ = app.emit_to(
        "main",
        "nexus://update-progress",
        serde_json::json!({
            "stage": "downloading",
            "downloadedBytes": 0,
            "totalBytes": total_bytes,
            "pct": 0
        }),
    );

    loop {
        let chunk = match resp.chunk().await {
            Ok(Some(c)) => c,
            Ok(None) => break,
            Err(e) => {
                drop(file);
                let _ = fs::remove_dir_all(&update_dir);
                return Err(format!("Update stream error: {e}"));
            }
        };
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > MAX_INSTALLER_BYTES {
            drop(file);
            let _ = fs::remove_dir_all(&update_dir);
            return Err("Installer download exceeded 45 MB safety limit".to_string());
        }
        hasher.update(&chunk);
        if let Err(e) = file.write_all(&chunk) {
            drop(file);
            let _ = fs::remove_dir_all(&update_dir);
            return Err(format!("Failed writing installer chunk: {e}"));
        }

        if total_bytes > 0 {
            let pct = ((downloaded as f64 / total_bytes as f64) * 100.0).round() as u32;
            if pct >= last_pct + 2 || pct == 100 {
                last_pct = pct;
                let _ = app.emit_to(
                    "main",
                    "nexus://update-progress",
                    serde_json::json!({
                        "stage": "downloading",
                        "downloadedBytes": downloaded,
                        "totalBytes": total_bytes,
                        "pct": pct.min(100)
                    }),
                );
            }
        }
    }

    if let Err(e) = file.flush() {
        drop(file);
        let _ = fs::remove_dir_all(&update_dir);
        return Err(format!("Flush error: {e}"));
    }
    drop(file);

    let _ = app.emit_to(
        "main",
        "nexus://update-progress",
        serde_json::json!({
            "stage": "verifying",
            "downloadedBytes": downloaded,
            "totalBytes": total_bytes.max(downloaded),
            "pct": 100
        }),
    );

    let actual_hex = format!("{:x}", hasher.finalize());
    if actual_hex != expected {
        let _ = fs::remove_dir_all(&update_dir);
        return Err(
            "SHA-256 verification failed — downloaded installer was deleted for your security"
                .to_string(),
        );
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::path::PathBuf;
        use std::process::Command;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let current_exe = std::env::current_exe().map_err(|e| {
            let _ = fs::remove_dir_all(&update_dir);
            format!("Unable to locate current executable: {e}")
        })?;
        let local_app_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        let alt_relaunch =
            resolve_nsis_alt_relaunch_exe(&current_exe, local_app_data.as_deref());
        let pid = std::process::id();

        let sys_root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let ps_exe = sys_root
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");

        // Pure env-var handoff + TOCTOU-closing SHA-256 re-verification right before execution.
        // Handles per-machine MSI -> per-user NSIS transition cleanly so the newly installed exe launches
        // instead of looping back into the stale Program Files binary.
        let script = format!(
            "Wait-Process -Id {pid} -Timeout 25 -ErrorAction SilentlyContinue; \
             Start-Sleep -Milliseconds 350; \
             $instOk = $false; \
             if (Test-Path -LiteralPath $env:NX_UPDATER_EXE) {{ \
               $h = (Get-FileHash -LiteralPath $env:NX_UPDATER_EXE -Algorithm SHA256).Hash.ToLowerInvariant(); \
               if ($h -eq $env:NX_EXPECTED_SHA256) {{ \
                 $p = Start-Process -FilePath $env:NX_UPDATER_EXE -ArgumentList '/S' -Wait -PassThru; \
                 if ($p -and $p.ExitCode -eq 0) {{ $instOk = $true }} \
               }} \
             }} \
             Remove-Item -LiteralPath $env:NX_UPDATER_DIR -Recurse -Force -ErrorAction SilentlyContinue; \
             $relaunch = $env:NX_RELAUNCH_EXE; \
             if ($instOk -and $env:NX_ALT_RELAUNCH_EXE -and (Test-Path -LiteralPath $env:NX_ALT_RELAUNCH_EXE)) {{ \
               $relaunch = $env:NX_ALT_RELAUNCH_EXE \
             }} \
             if (Test-Path -LiteralPath $relaunch) {{ Start-Process -FilePath $relaunch }}"
        );

        let _ = app.emit_to(
            "main",
            "nexus://update-progress",
            serde_json::json!({
                "stage": "launching",
                "downloadedBytes": downloaded,
                "totalBytes": total_bytes.max(downloaded),
                "pct": 100
            }),
        );

        let mut cmd = Command::new(&ps_exe);
        cmd.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .env("NX_UPDATER_EXE", &installer_path)
            .env("NX_UPDATER_DIR", &update_dir)
            .env("NX_EXPECTED_SHA256", &expected)
            .env("NX_RELAUNCH_EXE", &current_exe)
            .creation_flags(CREATE_NO_WINDOW);
        if let Some(ref alt) = alt_relaunch {
            cmd.env("NX_ALT_RELAUNCH_EXE", alt);
        } else {
            cmd.env_remove("NX_ALT_RELAUNCH_EXE");
        }
        if let Err(e) = cmd.spawn() {
            let _ = fs::remove_dir_all(&update_dir);
            return Err(format!("Failed launching silent updater: {e}"));
        }

        // Keep UPDATE_IN_FLIGHT asserted through the 320ms grace period until exit(0) terminates the app
        std::mem::forget(_flight);

        let exit_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(320)).await;
            exit_handle.exit(0);
        });
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = fs::remove_dir_all(&update_dir);
        Err("Silent NSIS self-update is supported on Windows builds".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updater_validates_url_and_sha256_strictly() {
        assert!(validate_installer_download_url(
            "https://github.com/Egoshix13/poe2-nexus/releases/download/v1.2.0/PoE2.Nexus_1.2.0_x64-setup.exe"
        )
        .is_ok());

        for bad in [
            "http://github.com/Egoshix13/poe2-nexus/releases/download/v1.2.0/PoE2.Nexus_1.2.0_x64-setup.exe",
            "https://github.com/attacker/poe2-nexus/releases/download/v1.2.0/PoE2.Nexus_1.2.0_x64-setup.exe",
            "https://evil.example/setup.exe",
            "https://github.com/Egoshix13/poe2-nexus/releases/download/v1.2.0/not-an-installer.zip",
        ] {
            assert!(
                validate_installer_download_url(bad).is_err(),
                "Expected rejection: {bad}"
            );
        }

        let valid_hash = "584a3c9b82e1dda673fbb4cd11678db1b9800df519a5aa6130bd2f9541afe375";
        assert_eq!(
            extract_asset_sha256(Some(&format!("sha256:{valid_hash}"))),
            Some(valid_hash.to_string())
        );
        assert_eq!(extract_asset_sha256(Some("sha256:short")), None);

        let sums = format!("{valid_hash}  PoE2.Nexus_1.1.7_x64-setup.exe\n");
        assert_eq!(
            parse_sha256sums_for_asset(&sums, "PoE2.Nexus_1.1.7_x64-setup.exe"),
            Some(valid_hash.to_string())
        );
        assert_eq!(parse_sha256sums_for_asset(&sums, "other.exe"), None);

        let spaced_sums = "D38CD817475FD10E76D8250B676FDE75BFF0BB615D15D61816C93860B0DAB926  PoE2 Nexus_1.3.1_x64-setup.exe\n\
             E9885DA18460F93B2140D5DB73D1F3D1A6B08CF55140288FDFD959E2928BA84A *PoE2 Nexus_1.3.1_x64_en-US.msi\n";
        assert_eq!(
            parse_sha256sums_for_asset(spaced_sums, "PoE2.Nexus_1.3.1_x64-setup.exe"),
            Some("d38cd817475fd10e76d8250b676fde75bff0bb615d15d61816c93860b0dab926".to_string())
        );
        assert_eq!(
            parse_sha256sums_for_asset(spaced_sums, "PoE2.Nexus_1.3.1_x64_en-US.msi"),
            Some("e9885da18460f93b2140d5db73d1f3d1a6b08cf55140288fdfd959e2928ba84a".to_string())
        );
        assert_eq!(parse_sha256sums_for_asset(spaced_sums, "PoE2"), None);
        assert_eq!(parse_sha256sums_for_asset(spaced_sums, ""), None);
        assert_eq!(parse_sha256sums_for_asset(spaced_sums, "*"), None);
        assert_eq!(
            parse_sha256sums_for_asset(spaced_sums, "PoE2.Nexus_1.3.1_x64-setup.exe.sig"),
            None
        );

        // MSI per-machine vs NSIS per-user install detection
        let msi_exe = Path::new(r"C:\Program Files\PoE2 Nexus\poe2-nexus.exe");
        let nsis_exe = Path::new(r"C:\Users\Alice\AppData\Local\PoE2 Nexus\poe2-nexus.exe");
        let local_app = Path::new(r"C:\Users\Alice\AppData\Local");
        assert!(is_per_machine_msi_install(msi_exe));
        assert!(!is_per_machine_msi_install(nsis_exe));
        assert_eq!(
            resolve_nsis_alt_relaunch_exe(msi_exe, Some(local_app)),
            Some(local_app.join("PoE2 Nexus").join("poe2-nexus.exe"))
        );
        assert_eq!(resolve_nsis_alt_relaunch_exe(nsis_exe, Some(local_app)), None);
    }
}
