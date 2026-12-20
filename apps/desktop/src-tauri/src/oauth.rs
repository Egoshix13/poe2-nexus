use crate::{db, ggg, trade2};
use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine as _};
use chrono::{Duration, Utc};
use reqwest::Client;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

static OAUTH_REFRESH_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct OAuthRefreshGuard;

impl Drop for OAuthRefreshGuard {
    fn drop(&mut self) {
        OAUTH_REFRESH_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

const OAUTH_AUTHORIZE_URL: &str = "https://www.pathofexile.com/oauth/authorize";
const OAUTH_TOKEN_URL: &str = "https://www.pathofexile.com/oauth/token";
const GGG_API_BASE: &str = "https://api.pathofexile.com";
const OAUTH_VAULT_KEY: &str = "ggg_oauth_vault_v1";
const OAUTH_SCOPES: &str = "account:profile account:characters account:item_filter account:leagues";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredOAuthVault {
    client_id: String,
    access_token: String,
    refresh_token: Option<String>,
    expires_at: String,
    scopes: Vec<String>,
    account_name: Option<String>,
    realm: Option<String>,
    guild: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthStatusPayload {
    pub connected: bool,
    pub account_name: Option<String>,
    pub realm: Option<String>,
    pub guild: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at: Option<String>,
    pub encrypted_storage: &'static str,
}

pub fn generate_random_urlsafe(num_bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; num_bytes];
    getrandom::getrandom(&mut buf).map_err(|e| format!("OS CSPRNG error: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(&buf))
}

/// RFC 7636 PKCE S256 challenge = BASE64URL(SHA256(code_verifier))
pub fn compute_pkce_s256_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Encrypt sensitive OAuth vault bytes using Windows DPAPI (bound to current Windows user).
#[cfg(target_os = "windows")]
pub fn dpapi_encrypt(plain: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    let ok = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err("Windows DPAPI CryptProtectData failed".to_string());
    }
    let encrypted =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as *mut _);
    }
    Ok(encrypted)
}

#[cfg(target_os = "windows")]
pub fn dpapi_decrypt(cipher: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: cipher.len() as u32,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    let ok = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 || output.pbData.is_null() {
        return Err("Windows DPAPI CryptUnprotectData failed".to_string());
    }
    let plain =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as *mut _);
    }
    Ok(plain)
}

#[cfg(not(target_os = "windows"))]
pub fn dpapi_encrypt(plain: &[u8]) -> Result<Vec<u8>, String> {
    Ok(plain.to_vec())
}

#[cfg(not(target_os = "windows"))]
pub fn dpapi_decrypt(cipher: &[u8]) -> Result<Vec<u8>, String> {
    Ok(cipher.to_vec())
}

fn save_vault(db_mutex: &Mutex<Connection>, vault: &StoredOAuthVault) -> Result<(), String> {
    let raw = serde_json::to_vec(vault).map_err(|e| e.to_string())?;
    let encrypted = dpapi_encrypt(&raw)?;
    let encoded = STANDARD.encode(&encrypted);
    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_kv(&conn, OAUTH_VAULT_KEY, &encoded)
}

fn load_vault(db_mutex: &Mutex<Connection>) -> Result<Option<StoredOAuthVault>, String> {
    let encoded = {
        let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_kv(&conn, OAUTH_VAULT_KEY)?
    };
    let Some(b64) = encoded else {
        return Ok(None);
    };
    if b64.is_empty() {
        return Ok(None);
    }
    let cipher = STANDARD
        .decode(b64.as_bytes())
        .map_err(|_| "Corrupted encrypted OAuth vault".to_string())?;
    let plain = dpapi_decrypt(&cipher)?;
    let vault: StoredOAuthVault =
        serde_json::from_slice(&plain).map_err(|_| "Corrupted OAuth vault JSON".to_string())?;
    Ok(Some(vault))
}

fn is_vault_expired(expires_at: &str, leeway_secs: i64) -> bool {
    chrono::DateTime::parse_from_rfc3339(expires_at)
        .map(|dt| dt.with_timezone(&Utc) <= Utc::now() + Duration::seconds(leeway_secs))
        .unwrap_or(true)
}

async fn read_bounded_oauth_json(resp: reqwest::Response, max_bytes: usize) -> Result<Value, String> {
    let bytes = ggg::read_bounded_bytes(resp, max_bytes).await?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Invalid JSON response: {e}"))
}

pub fn get_oauth_status(db_mutex: &Mutex<Connection>) -> Result<OAuthStatusPayload, String> {
    let vault = load_vault(db_mutex).ok().flatten();
    let storage_label = if cfg!(target_os = "windows") {
        "Windows DPAPI (CryptProtectData)"
    } else {
        "Local Vault"
    };
    match vault {
        Some(v) => {
            let expired_unrefreshable = is_vault_expired(&v.expires_at, 0) && v.refresh_token.is_none();
            if expired_unrefreshable {
                return Ok(OAuthStatusPayload {
                    connected: false,
                    account_name: v.account_name,
                    realm: v.realm,
                    guild: v.guild,
                    scopes: Vec::new(),
                    expires_at: Some(v.expires_at),
                    encrypted_storage: storage_label,
                });
            }
            Ok(OAuthStatusPayload {
                connected: true,
                account_name: v.account_name,
                realm: v.realm,
                guild: v.guild,
                scopes: v.scopes,
                expires_at: Some(v.expires_at),
                encrypted_storage: storage_label,
            })
        }
        None => Ok(OAuthStatusPayload {
            connected: false,
            account_name: None,
            realm: None,
            guild: None,
            scopes: Vec::new(),
            expires_at: None,
            encrypted_storage: storage_label,
        }),
    }
}

pub fn disconnect_oauth(db_mutex: &Mutex<Connection>) -> Result<(), String> {
    let conn = db_mutex.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_kv(&conn, OAUTH_VAULT_KEY, "")
}

fn parse_query_param(request_line: &str, key: &str) -> Option<String> {
    let path = request_line.split_whitespace().nth(1)?;
    let query = path.split('?').nth(1)?;
    for pair in query.split('&') {
        let mut kv = pair.splitn(2, '=');
        if kv.next() == Some(key) {
            let val = kv.next().unwrap_or("");
            return urlencoding::decode(val).ok().map(|s| s.into_owned());
        }
    }
    None
}

/// Start RFC 7636 PKCE OAuth 2.1 login against Path of Exile using a local loopback callback.
pub async fn start_oauth_login(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    client_id: &str,
    redirect_port: u16,
) -> Result<OAuthStatusPayload, String> {
    let cid = client_id.trim();
    if cid.len() < 4 || cid.len() > 64 || !cid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-')) {
        return Err("Invalid GGG OAuth Client ID (4..64 alphanumeric/_/- chars)".to_string());
    }
    if redirect_port < 1024 {
        return Err("Loopback redirect port must be >= 1024".to_string());
    }

    let verifier = generate_random_urlsafe(32)?;
    let challenge = compute_pkce_s256_challenge(&verifier);
    let state = generate_random_urlsafe(24)?;
    let redirect_uri = format!("http://127.0.0.1:{redirect_port}/oauth/callback");

    let listener = TcpListener::bind(("127.0.0.1", redirect_port))
        .await
        .map_err(|e| format!("Could not bind local OAuth callback port {redirect_port}: {e}"))?;

    let auth_url = format!(
        "{OAUTH_AUTHORIZE_URL}?client_id={}&response_type=code&scope={}&state={}&redirect_uri={}&code_challenge={}&code_challenge_method=S256",
        urlencoding::encode(cid),
        urlencoding::encode(OAUTH_SCOPES),
        urlencoding::encode(&state),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(&challenge),
    );
    trade2::open_poe_url(&auth_url)?;

    // Loop under a single 180s deadline so browser speculative preconnects or /favicon.ico requests
    // never abort the OAuth loopback flow before the actual /oauth/callback arrives.
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(180);
    let (returned_error, returned_state, returned_code) = loop {
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Err("OAuth authorization timed out after 180 seconds".to_string());
        }
        let remaining = deadline.saturating_duration_since(now);
        let (mut socket, _) = tokio::time::timeout(remaining, listener.accept())
            .await
            .map_err(|_| "OAuth authorization timed out after 180 seconds".to_string())?
            .map_err(|e| format!("OAuth callback accept error: {e}"))?;

        let mut req_buf = vec![0u8; 4096];
        let read_res =
            tokio::time::timeout(std::time::Duration::from_secs(5), socket.read(&mut req_buf)).await;
        let n = match read_res {
            Ok(Ok(bytes)) if bytes > 0 => bytes,
            _ => continue,
        };

        let req_text = String::from_utf8_lossy(&req_buf[..n]);
        let first_line = req_text.lines().next().unwrap_or("");
        let req_path = first_line.split_whitespace().nth(1).unwrap_or("");
        let req_pathname = req_path.split('?').next().unwrap_or(req_path);
        if req_pathname != "/oauth/callback" {
            let _ = socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            continue;
        }

        let returned_error = parse_query_param(first_line, "error");
        let returned_state = parse_query_param(first_line, "state").unwrap_or_default();
        let returned_code = parse_query_param(first_line, "code");

        if !constant_time_eq(&returned_state, &state) {
            let bad_html = "<!doctype html><html><body style=\"background:#111315;color:#f87171;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"border:1px solid #d94c3d;padding:24px 32px;text-align:center;\"><h2>Invalid OAuth State</h2><p style=\"color:#d6d3d1;\">Ignored request with invalid CSRF state token.</p></div></body></html>";
            let bad_resp = format!(
                "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                bad_html.len(),
                bad_html
            );
            let _ = socket.write_all(bad_resp.as_bytes()).await;
            continue;
        }

        let html_body = if returned_error.is_none() && returned_code.is_some() {
            "<!doctype html><html><body style=\"background:#111315;color:#eceef0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"border:1px solid #c94a38;padding:24px 32px;text-align:center;\"><h2>PoE2 Nexus — Connected</h2><p style=\"color:#c8cdd3;\">Authorization received safely. You can close this browser tab.</p></div></body></html>"
        } else {
            "<!doctype html><html><body style=\"background:#111315;color:#f87171;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"border:1px solid #d94c3d;padding:24px 32px;text-align:center;\"><h2>PoE2 Nexus — Authorization Failed</h2><p style=\"color:#c8cdd3;\">Access was denied or authorization code missing.</p></div></body></html>"
        };

        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html_body.len(),
            html_body
        );
        let _ = socket.write_all(response.as_bytes()).await;
        let _ = socket.shutdown().await;
        drop(socket);
        break (returned_error, returned_state, returned_code);
    };
    drop(listener);

    if !constant_time_eq(&returned_state, &state) {
        return Err("OAuth state mismatch — potential CSRF rejected".to_string());
    }
    if let Some(err) = returned_error {
        return Err(format!("Path of Exile OAuth error: {err}"));
    }
    let code = returned_code.ok_or_else(|| "Missing authorization code".to_string())?;

    // Exchange authorization code for Bearer token using PKCE verifier
    let token_resp = client
        .post(OAUTH_TOKEN_URL)
        .form(&[
            ("client_id", cid),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Token exchange network error: {e}"))?;

    if !token_resp.status().is_success() {
        return Err(format!("GGG OAuth token HTTP {}", token_resp.status().as_u16()));
    }
    let token_json: Value = read_bounded_oauth_json(token_resp, 64 * 1024).await?;

    let access_token = token_json
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing access_token in GGG response".to_string())?
        .to_string();
    let refresh_token = token_json
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let expires_in = token_json
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(28800);
    let scopes: Vec<String> = token_json
        .get("scope")
        .and_then(|v| v.as_str())
        .unwrap_or(OAUTH_SCOPES)
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();

    // Fetch GGG profile immediately to identify account
    let profile = fetch_authed_json(client, &access_token, "/profile").await.ok();
    let account_name = profile
        .as_ref()
        .and_then(|p| p.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let realm = profile
        .as_ref()
        .and_then(|p| p.get("realm"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let guild = profile
        .as_ref()
        .and_then(|p| p.get("guild"))
        .and_then(|g| g.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let vault = StoredOAuthVault {
        client_id: cid.to_string(),
        access_token,
        refresh_token,
        expires_at: (Utc::now() + Duration::seconds(expires_in.clamp(0, 86_400 * 365))).to_rfc3339(),
        scopes,
        account_name,
        realm,
        guild,
    };
    save_vault(db_mutex, &vault)?;
    get_oauth_status(db_mutex)
}

async fn fetch_authed_json(client: &Client, token: &str, api_path: &str) -> Result<Value, String> {
    if !api_path.starts_with('/') {
        return Err("Invalid GGG API path".to_string());
    }
    let url = format!("{GGG_API_BASE}{api_path}");
    let resp = client
        .get(&url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("GGG API network error: {e}"))?;
    if resp.status().as_u16() == 401 {
        return Err("OAuth token expired or revoked — please reconnect".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("GGG API HTTP {}", resp.status().as_u16()));
    }
    read_bounded_oauth_json(resp, 4 * 1024 * 1024).await
}

async fn get_valid_access_token(
    client: &Client,
    db_mutex: &Mutex<Connection>,
) -> Result<String, String> {
    let vault = load_vault(db_mutex)?
        .ok_or_else(|| "Not connected to Path of Exile OAuth".to_string())?;

    if !is_vault_expired(&vault.expires_at, 60) {
        return Ok(vault.access_token);
    }

    // Serialize concurrent refresh attempts so OAuth 2.1 refresh-token rotation never collides
    let mut waited_ms = 0u64;
    let _refresh_guard = loop {
        if OAUTH_REFRESH_IN_FLIGHT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            break OAuthRefreshGuard;
        }
        if waited_ms >= 15_000 {
            return Err("Timed out waiting for concurrent OAuth token refresh".to_string());
        }
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        waited_ms += 80;
        if let Some(fresh) = load_vault(db_mutex)? {
            if !is_vault_expired(&fresh.expires_at, 60) {
                return Ok(fresh.access_token);
            }
        }
    };

    let mut vault = load_vault(db_mutex)?
        .ok_or_else(|| "Not connected to Path of Exile OAuth".to_string())?;
    if !is_vault_expired(&vault.expires_at, 60) {
        return Ok(vault.access_token);
    }

    let Some(refresh_tok) = vault.refresh_token.clone() else {
        return Err("OAuth token expired — please reconnect your Path of Exile account".to_string());
    };

    let resp = client
        .post(OAUTH_TOKEN_URL)
        .form(&[
            ("client_id", vault.client_id.as_str()),
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_tok.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("OAuth refresh network error: {e}"))?;

    if !resp.status().is_success() {
        return Err("OAuth session expired — please reconnect your Path of Exile account".to_string());
    }
    let json: Value = read_bounded_oauth_json(resp, 64 * 1024).await?;

    let new_access = json
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing access_token in refresh response".to_string())?
        .to_string();
    let new_refresh = json
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or(vault.refresh_token);
    let expires_in = json
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(28800);

    vault.access_token = new_access.clone();
    vault.refresh_token = new_refresh;
    vault.expires_at = (Utc::now() + Duration::seconds(expires_in.clamp(0, 86_400 * 365))).to_rfc3339();
    save_vault(db_mutex, &vault)?;
    Ok(new_access)
}

pub async fn fetch_poe_characters(
    client: &Client,
    db_mutex: &Mutex<Connection>,
) -> Result<Value, String> {
    let token = get_valid_access_token(client, db_mutex).await?;
    fetch_authed_json(client, &token, "/character/poe2").await
}

pub async fn fetch_poe_character_detail(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    character_name: &str,
) -> Result<Value, String> {
    let trimmed = character_name.trim();
    if trimmed.is_empty() || trimmed.len() > 64 || trimmed.contains('/') || trimmed.contains("..") {
        return Err("Invalid character name".to_string());
    }
    let token = get_valid_access_token(client, db_mutex).await?;
    let path = format!("/character/poe2/{}", urlencoding::encode(trimmed));
    fetch_authed_json(client, &token, &path).await
}

pub async fn fetch_poe_cloud_filters(
    client: &Client,
    db_mutex: &Mutex<Connection>,
) -> Result<Value, String> {
    let token = get_valid_access_token(client, db_mutex).await?;
    fetch_authed_json(client, &token, "/item-filter").await
}

pub async fn push_poe_cloud_filter(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    filter_name: &str,
    description: &str,
    filter_text: &str,
) -> Result<Value, String> {
    let name = filter_name.trim();
    if name.is_empty() || name.len() > 64 || name.chars().any(|c| c.is_control()) {
        return Err("Filter name must be 1..64 printable characters".to_string());
    }
    let clean_desc: String = description
        .trim()
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .take(2048)
        .collect();
    if filter_text.len() > 4 * 1024 * 1024 {
        return Err("Filter text exceeds 4 MB limit".to_string());
    }
    let token = get_valid_access_token(client, db_mutex).await?;

    let payload = serde_json::json!({
        "filter_name": name,
        "realm": "poe2",
        "description": clean_desc,
        "version": "1.0.0",
        "type": "Normal",
        "public": false,
        "filter": filter_text
    });

    let resp = client
        .post(format!("{GGG_API_BASE}/item-filter?validate=true"))
        .bearer_auth(&token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("GGG Cloud Filter sync error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GGG Cloud Filter HTTP {}", resp.status().as_u16()));
    }
    read_bounded_oauth_json(resp, 256 * 1024).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_matches_rfc7636_test_vector() {
        // RFC 7636 Appendix B official test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_s256_challenge(verifier), expected);
    }

    #[test]
    fn dpapi_encrypt_decrypt_round_trip() {
        let secret = b"poe2-nexus-oauth-vault-secret-payload";
        let enc = dpapi_encrypt(secret).expect("DPAPI encrypt should succeed");
        #[cfg(target_os = "windows")]
        assert_ne!(enc.as_slice(), secret, "Encrypted payload must not equal plaintext");
        let dec = dpapi_decrypt(&enc).expect("DPAPI decrypt should succeed");
        assert_eq!(dec.as_slice(), secret);
    }
}
