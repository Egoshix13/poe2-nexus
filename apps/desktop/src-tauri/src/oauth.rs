use crate::{db, ggg, trade2};
use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine as _};
use chrono::{Duration, Utc};
use reqwest::Client;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex, OnceLock,
};
use std::time::{Duration as StdDuration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;

static OAUTH_REFRESH_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static OAUTH_REFRESH_NOTIFY: OnceLock<Notify> = OnceLock::new();
static OAUTH_LOGIN_GEN: AtomicU64 = AtomicU64::new(0);
static OAUTH_ACTIVE_PORT: Mutex<Option<u16>> = Mutex::new(None);
static LAST_STASH_TABS_CALL: Mutex<Option<Instant>> = Mutex::new(None);
static LAST_STASH_ITEMS_CALL: Mutex<Option<Instant>> = Mutex::new(None);
static STASH_RATE_BLOCKED_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);
const STASH_API_MIN_INTERVAL_MS: u64 = 1800;

struct OAuthRefreshGuard;

impl Drop for OAuthRefreshGuard {
    fn drop(&mut self) {
        OAUTH_REFRESH_IN_FLIGHT.store(false, Ordering::SeqCst);
        OAUTH_REFRESH_NOTIFY.get_or_init(Notify::new).notify_waiters();
    }
}

const OAUTH_AUTHORIZE_URL: &str = "https://www.pathofexile.com/oauth/authorize";
const OAUTH_TOKEN_URL: &str = "https://www.pathofexile.com/oauth/token";
const GGG_API_BASE: &str = "https://api.pathofexile.com";
const OAUTH_VAULT_KEY: &str = "ggg_oauth_vault_v1";
const OAUTH_SCOPES: &str =
    "account:profile account:characters account:item_filter account:leagues account:stashes";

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
            let raw_val = kv.next().unwrap_or("");
            let plus_decoded = raw_val.replace('+', " ");
            return urlencoding::decode(&plus_decoded)
                .ok()
                .map(|s| s.into_owned());
        }
    }
    None
}

async fn read_http_request_head(socket: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 1024];
    let read_deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
    loop {
        let now = tokio::time::Instant::now();
        if now >= read_deadline || buf.len() >= 8192 {
            break;
        }
        let rem = read_deadline.saturating_duration_since(now);
        match tokio::time::timeout(rem, socket.read(&mut tmp)).await {
            Ok(Ok(0)) => break,
            Ok(Ok(n)) => {
                let take = n.min(8192 - buf.len());
                buf.extend_from_slice(&tmp[..take]);
                if buf.windows(2).any(|w| w == b"\r\n") || buf.contains(&b'\n') {
                    break;
                }
            }
            _ => return None,
        }
    }
    if buf.is_empty() {
        None
    } else {
        Some(String::from_utf8_lossy(&buf).into_owned())
    }
}

/// Start RFC 7636 PKCE OAuth 2.1 login against Path of Exile using a local loopback callback.
/// Automatically supersedes and releases any prior abandoned loopback listener on retry.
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

    let my_gen = OAUTH_LOGIN_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    // Wake and cancel any previous abandoned loopback listener so retrying immediately never hits EADDRINUSE
    let prev_port = {
        let guard = OAUTH_ACTIVE_PORT.lock().unwrap_or_else(|e| e.into_inner());
        *guard
    };
    if let Some(old_p) = prev_port {
        if let Ok(Ok(mut s)) = tokio::time::timeout(
            std::time::Duration::from_millis(250),
            TcpStream::connect(("127.0.0.1", old_p)),
        )
        .await
        {
            let _ = s
                .write_all(b"GET /__nexus_cancel HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                .await;
            let _ = s.shutdown().await;
        }
    }

    let verifier = generate_random_urlsafe(32)?;
    let challenge = compute_pkce_s256_challenge(&verifier);
    let state = generate_random_urlsafe(24)?;
    let redirect_uri = format!("http://127.0.0.1:{redirect_port}/oauth/callback");

    let mut listener_opt = None;
    let mut last_bind_err = String::new();
    for attempt in 0..10u8 {
        match TcpListener::bind(("127.0.0.1", redirect_port)).await {
            Ok(l) => {
                listener_opt = Some(l);
                break;
            }
            Err(e) => {
                last_bind_err = e.to_string();
                if attempt < 9 {
                    tokio::time::sleep(std::time::Duration::from_millis(35)).await;
                }
            }
        }
    }
    let listener = listener_opt.ok_or_else(|| {
        format!("Could not bind local OAuth callback port {redirect_port}: {last_bind_err}")
    })?;
    {
        let mut guard = OAUTH_ACTIVE_PORT.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(redirect_port);
    }

    struct ActivePortGuard(u64);
    impl Drop for ActivePortGuard {
        fn drop(&mut self) {
            if OAUTH_LOGIN_GEN.load(Ordering::SeqCst) == self.0 {
                let mut guard = OAUTH_ACTIVE_PORT.lock().unwrap_or_else(|e| e.into_inner());
                *guard = None;
            }
        }
    }
    let _port_guard = ActivePortGuard(my_gen);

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
        if OAUTH_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
            return Err("OAuth login superseded by a newer authorization attempt".to_string());
        }
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Err("OAuth authorization timed out after 180 seconds".to_string());
        }
        let remaining = deadline.saturating_duration_since(now);
        let (mut socket, _) = tokio::time::timeout(remaining, listener.accept())
            .await
            .map_err(|_| "OAuth authorization timed out after 180 seconds".to_string())?
            .map_err(|e| format!("OAuth callback accept error: {e}"))?;

        if OAUTH_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
            return Err("OAuth login superseded by a newer authorization attempt".to_string());
        }

        let Some(req_text) = read_http_request_head(&mut socket).await else {
            continue;
        };

        let first_line = req_text.lines().next().unwrap_or("");
        let req_path = first_line.split_whitespace().nth(1).unwrap_or("");
        let req_pathname = req_path.split('?').next().unwrap_or(req_path);
        if req_pathname == "/__nexus_cancel" && OAUTH_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
            return Err("OAuth login superseded by a newer authorization attempt".to_string());
        }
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
            let bad_html = "<!doctype html><html><body style=\"background:#0f1a1b;color:#ec6a55;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"background:#172526;border:1px solid #ec6a55;border-radius:8px;padding:24px 32px;text-align:center;\"><h2>Invalid OAuth State</h2><p style=\"color:#f0e8d6;\">Ignored request with invalid CSRF state token.</p></div></body></html>";
            let bad_resp = format!(
                "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                bad_html.len(),
                bad_html
            );
            let _ = socket.write_all(bad_resp.as_bytes()).await;
            continue;
        }

        let html_body = if returned_error.is_none() && returned_code.is_some() {
            "<!doctype html><html><body style=\"background:#0f1a1b;color:#f0e8d6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"background:#172526;border:1px solid #8bca6a;border-radius:8px;padding:24px 32px;text-align:center;\"><h2 style=\"color:#e6d8b8;\">PoE2 Nexus — Connected</h2><p style=\"color:#f0e8d6;\">Authorization received safely. You can close this browser tab.</p></div></body></html>"
        } else {
            "<!doctype html><html><body style=\"background:#0f1a1b;color:#ec6a55;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"background:#172526;border:1px solid #ec6a55;border-radius:8px;padding:24px 32px;text-align:center;\"><h2>PoE2 Nexus — Authorization Failed</h2><p style=\"color:#f0e8d6;\">Access was denied or authorization code missing.</p></div></body></html>"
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

enum AuthedFetchErr {
    Unauthorized,
    Other(String),
}

async fn fetch_authed_json_raw(
    client: &Client,
    token: &str,
    api_path: &str,
) -> Result<Value, AuthedFetchErr> {
    if !api_path.starts_with('/') {
        return Err(AuthedFetchErr::Other("Invalid GGG API path".to_string()));
    }
    let url = format!("{GGG_API_BASE}{api_path}");
    let resp = client
        .get(&url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| AuthedFetchErr::Other(format!("GGG API network error: {e}")))?;
    let code = resp.status().as_u16();
    if code == 401 {
        return Err(AuthedFetchErr::Unauthorized);
    }
    if code == 429 {
        let retry_secs = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(30)
            .clamp(5, 600);
        if api_path.starts_with("/stash/") {
            let mut blk = STASH_RATE_BLOCKED_UNTIL
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            *blk = Some(Instant::now() + StdDuration::from_secs(retry_secs));
        }
        return Err(AuthedFetchErr::Other(format!(
            "GGG API rate limit reached (HTTP 429) — retry in {retry_secs}s"
        )));
    }
    if !resp.status().is_success() {
        return Err(AuthedFetchErr::Other(format!("GGG API HTTP {code}")));
    }
    read_bounded_oauth_json(resp, 4 * 1024 * 1024)
        .await
        .map_err(AuthedFetchErr::Other)
}

async fn fetch_authed_json(client: &Client, token: &str, api_path: &str) -> Result<Value, String> {
    match fetch_authed_json_raw(client, token, api_path).await {
        Ok(v) => Ok(v),
        Err(AuthedFetchErr::Unauthorized) => {
            Err("OAuth token expired or revoked — please reconnect".to_string())
        }
        Err(AuthedFetchErr::Other(e)) => Err(e),
    }
}

/// Calls an authenticated GGG endpoint and performs ONE automatic refresh-token retry if GGG
/// returns HTTP 401 before the local `expires_at` timestamp.
async fn fetch_authed_json_with_retry(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    api_path: &str,
) -> Result<Value, String> {
    let token = get_valid_access_token(client, db_mutex, false).await?;
    match fetch_authed_json_raw(client, &token, api_path).await {
        Ok(v) => Ok(v),
        Err(AuthedFetchErr::Unauthorized) => {
            let refreshed = get_valid_access_token(client, db_mutex, true).await?;
            fetch_authed_json(client, &refreshed, api_path).await
        }
        Err(AuthedFetchErr::Other(e)) => Err(e),
    }
}

async fn get_valid_access_token(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    force_refresh: bool,
) -> Result<String, String> {
    let vault = load_vault(db_mutex)?
        .ok_or_else(|| "Not connected to Path of Exile OAuth".to_string())?;

    if !force_refresh && !is_vault_expired(&vault.expires_at, 60) {
        return Ok(vault.access_token);
    }

    // Event-driven single-flight serialization so OAuth 2.1 refresh-token rotation never collides
    // and waiting callers never spin calling Windows DPAPI / SQLite every 80ms.
    let stale_token = vault.access_token.clone();
    let notify = OAUTH_REFRESH_NOTIFY.get_or_init(Notify::new);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(15);
    let _refresh_guard = loop {
        let notified = notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if OAUTH_REFRESH_IN_FLIGHT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            break OAuthRefreshGuard;
        }
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Err("Timed out waiting for concurrent OAuth token refresh".to_string());
        }
        let _ = tokio::time::timeout(deadline.saturating_duration_since(now), notified).await;
        if let Some(fresh) = load_vault(db_mutex)? {
            if fresh.access_token != stale_token && !is_vault_expired(&fresh.expires_at, 60) {
                return Ok(fresh.access_token);
            }
        }
    };

    let mut vault = load_vault(db_mutex)?
        .ok_or_else(|| "Not connected to Path of Exile OAuth".to_string())?;
    if (!force_refresh || vault.access_token != stale_token)
        && !is_vault_expired(&vault.expires_at, 60)
    {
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
    fetch_authed_json_with_retry(client, db_mutex, "/character/poe2").await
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
    let path = format!("/character/poe2/{}", urlencoding::encode(trimmed));
    let mut detail = fetch_authed_json_with_retry(client, db_mutex, &path).await?;
    backfill_character_item_frame_types(&mut detail);
    Ok(detail)
}

pub async fn fetch_poe_cloud_filters(
    client: &Client,
    db_mutex: &Mutex<Connection>,
) -> Result<Value, String> {
    fetch_authed_json_with_retry(client, db_mutex, "/item-filter").await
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

    let payload = serde_json::json!({
        "filter_name": name,
        "realm": "poe2",
        "description": clean_desc,
        "version": "1.0.0",
        "type": "Normal",
        "public": false,
        "filter": filter_text
    });

    for attempt in 0..=1u8 {
        let token = get_valid_access_token(client, db_mutex, attempt > 0).await?;
        let resp = client
            .post(format!("{GGG_API_BASE}/item-filter?validate=true"))
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("GGG Cloud Filter sync error: {e}"))?;

        let code = resp.status().as_u16();
        if code == 401 && attempt == 0 {
            continue;
        }
        if code == 401 {
            return Err("OAuth token expired or revoked — please reconnect".to_string());
        }
        if code == 429 {
            let retry_secs = resp
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(30)
                .clamp(5, 600);
            return Err(format!(
                "GGG Cloud Filter rate limit reached (HTTP 429) — retry in {retry_secs}s"
            ));
        }
        if !resp.status().is_success() {
            return Err(format!("GGG Cloud Filter HTTP {code}"));
        }
        return read_bounded_oauth_json(resp, 256 * 1024).await;
    }
    Err("GGG Cloud Filter sync failed".to_string())
}

pub fn validate_stash_league(league: &str) -> Result<String, String> {
    ggg::validate_trade2_league(league)
}

fn ensure_stash_scope(db_mutex: &Mutex<Connection>) -> Result<(), String> {
    let vault = load_vault(db_mutex)?
        .ok_or_else(|| "Not connected to Path of Exile OAuth".to_string())?;
    if !vault.scopes.iter().any(|s| s == "account:stashes") {
        return Err(
            "Missing GGG OAuth 'account:stashes' scope — reconnect your Path of Exile account in the Account tab."
                .to_string(),
        );
    }
    Ok(())
}

fn check_stash_rate_blocked() -> Result<(), String> {
    let blk = STASH_RATE_BLOCKED_UNTIL
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(until) = *blk {
        let now = Instant::now();
        if until > now {
            let rem = until.saturating_duration_since(now).as_secs().max(1);
            return Err(format!("GGG Stash API rate limit active — wait {rem}s"));
        }
    }
    Ok(())
}

/// Pure future-safe spacing allocator: ensures concurrent callers receive strictly spaced slots
/// (`prev + min_gap`, `prev + 2*min_gap`, ...) instead of colliding when `prev > now`.
pub fn reserve_rate_slot_at(
    prev: Option<Instant>,
    now: Instant,
    min_gap: StdDuration,
) -> (Instant, StdDuration) {
    let next_slot = match prev {
        Some(p) if p + min_gap > now => p + min_gap,
        _ => now,
    };
    let wait = next_slot.saturating_duration_since(now);
    (next_slot, wait)
}

/// Smoothly enforces a per-endpoint minimum spacing (`1.8s`) and honors any active GGG 429 block
/// both before and after sleeping so queued callers never slam into an active 429 cooldown.
async fn wait_stash_rate_slot(slot_lock: &Mutex<Option<Instant>>) -> Result<(), String> {
    check_stash_rate_blocked()?;
    let sleep_dur = {
        let mut guard = slot_lock.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        let min_gap = StdDuration::from_millis(STASH_API_MIN_INTERVAL_MS);
        let (next_slot, wait) = reserve_rate_slot_at(*guard, now, min_gap);
        *guard = Some(next_slot);
        wait
    };
    if !sleep_dur.is_zero() {
        tokio::time::sleep(sleep_dur).await;
        check_stash_rate_blocked()?;
    }
    Ok(())
}

pub fn validate_stash_id(raw: &str) -> Result<&str, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
    {
        return Err("Invalid GGG stash tab identifier".to_string());
    }
    Ok(trimmed)
}

fn flatten_stash_tabs(raw: &Value, parent_name: Option<&str>, out: &mut Vec<Value>) {
    let Some(arr) = raw.as_array() else { return };
    for tab in arr {
        if out.len() >= 200 {
            break;
        }
        let id = tab.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let name = tab.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let kind = tab.get("type").and_then(|v| v.as_str()).unwrap_or("NormalStash");
        let index = tab.get("index").and_then(|v| v.as_i64()).unwrap_or(0);
        if kind == "Folder" {
            // Only recurse into Folder containers (MapStash/UniqueStash substashes require parent/child path)
            if let Some(children) = tab.get("children") {
                let folder_label = if name.is_empty() { parent_name } else { Some(name) };
                flatten_stash_tabs(children, folder_label, out);
            }
        } else if !id.is_empty() {
            out.push(serde_json::json!({
                "id": id,
                "name": name,
                "type": kind,
                "index": index,
                "parentName": parent_name,
            }));
        }
    }
}

fn strip_stash_bracket_markup(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let after_open = &rest[open + 1..];
        if let Some(close) = after_open.find(']') {
            let inner = &after_open[..close];
            out.push_str(inner.rsplit('|').next().unwrap_or(inner));
            rest = &after_open[close + 1..];
        } else {
            out.push('[');
            rest = after_open;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

pub async fn fetch_poe_stash_tabs(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
) -> Result<Value, String> {
    let valid_league = validate_stash_league(league)?;
    ensure_stash_scope(db_mutex)?;
    wait_stash_rate_slot(&LAST_STASH_TABS_CALL).await?;
    let path = format!("/stash/poe2/{}", urlencoding::encode(&valid_league));
    let raw = fetch_authed_json_with_retry(client, db_mutex, &path).await?;
    let mut tabs = Vec::new();
    if let Some(stashes) = raw.get("stashes") {
        flatten_stash_tabs(stashes, None, &mut tabs);
    }
    Ok(serde_json::json!({
        "league": valid_league,
        "stashes": tabs,
    }))
}

/// Reads PoE2 1.0.0 `frameTypeId` with fallback to deprecated `frameType`.
fn parse_oauth_item_frame_type(it: &Value) -> Option<u64> {
    fn parse_val(v: &Value) -> Option<u64> {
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

    it.get("frameTypeId")
        .and_then(parse_val)
        .or_else(|| it.get("frameType").and_then(parse_val))
}

fn backfill_item_array_frame_types(items: &mut [Value]) {
    for item in items.iter_mut() {
        if let Some(ft) = parse_oauth_item_frame_type(item) {
            if let Some(obj) = item.as_object_mut() {
                obj.insert("frameType".to_string(), Value::from(ft));
            }
        }
        if let Some(socketed) = item.get_mut("socketedItems").and_then(|v| v.as_array_mut()) {
            backfill_item_array_frame_types(socketed);
        }
    }
}

fn backfill_character_item_frame_types(detail: &mut Value) {
    fn visit_container(container: &mut Value) {
        for key in ["equipment", "inventory", "jewels", "items"] {
            if let Some(arr) = container.get_mut(key).and_then(|v| v.as_array_mut()) {
                backfill_item_array_frame_types(arr);
            }
        }
    }
    visit_container(detail);
    if let Some(character) = detail.get_mut("character") {
        visit_container(character);
    }
}

fn normalize_stash_item(it: &Value) -> Value {
    let gem_level = it
        .get("properties")
        .and_then(|p| p.as_array())
        .and_then(|props| {
            props.iter().find_map(|pr| {
                let nm = strip_stash_bracket_markup(
                    pr.get("name").and_then(|v| v.as_str())?,
                );
                if nm.eq_ignore_ascii_case("Level")
                    || nm.eq_ignore_ascii_case("Gem Level")
                    || nm.eq_ignore_ascii_case("Skill Level")
                {
                    pr.get("values")
                        .and_then(|vs| vs.as_array())
                        .and_then(|vs| vs.first())
                        .and_then(|pair| pair.as_array())
                        .and_then(|pair| pair.first())
                        .and_then(|s| s.as_str())
                        .and_then(|s| s.split_whitespace().next())
                        .and_then(|s| s.parse::<u32>().ok())
                } else {
                    None
                }
            })
        });
    serde_json::json!({
        "id": it.get("id").and_then(|v| v.as_str()).unwrap_or(""),
        "name": it.get("name").and_then(|v| v.as_str()).unwrap_or(""),
        "typeLine": it.get("typeLine").and_then(|v| v.as_str()).unwrap_or(""),
        "baseType": it.get("baseType").and_then(|v| v.as_str()).unwrap_or(""),
        "stackSize": it.get("stackSize").and_then(|v| v.as_u64()).unwrap_or(1),
        "frameType": parse_oauth_item_frame_type(it).unwrap_or(0),
        "ilvl": it.get("ilvl").and_then(|v| v.as_u64()),
        "gemLevel": gem_level,
    })
}

pub async fn fetch_poe_stash_items(
    client: &Client,
    db_mutex: &Mutex<Connection>,
    league: &str,
    stash_id: &str,
) -> Result<Value, String> {
    let valid_league = validate_stash_league(league)?;
    let valid_stash_id = validate_stash_id(stash_id)?;
    ensure_stash_scope(db_mutex)?;
    wait_stash_rate_slot(&LAST_STASH_ITEMS_CALL).await?;
    let path = format!(
        "/stash/poe2/{}/{}",
        urlencoding::encode(&valid_league),
        urlencoding::encode(valid_stash_id)
    );
    let raw = fetch_authed_json_with_retry(client, db_mutex, &path).await?;
    let stash = raw.get("stash").unwrap_or(&raw);
    let tab_name = stash
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Dump Tab");
    let raw_items_arr = stash.get("items").and_then(|v| v.as_array());
    let truncated = raw_items_arr.map(|a| a.len() > 600).unwrap_or(false);
    let items: Vec<Value> = raw_items_arr
        .map(|arr| arr.iter().take(600).map(normalize_stash_item).collect())
        .unwrap_or_default();

    Ok(serde_json::json!({
        "league": valid_league,
        "stashId": valid_stash_id,
        "name": tab_name,
        "capturedAt": Utc::now().to_rfc3339(),
        "truncated": truncated,
        "items": items,
    }))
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

    #[test]
    fn v150_stash_league_id_folder_flattening_and_bracket_strip() {
        assert_eq!(
            validate_stash_league("SSF Conquerors of Wraeclast").unwrap(),
            "SSF Conquerors of Wraeclast"
        );
        assert!(validate_stash_league("../Standard").is_err());

        assert_eq!(validate_stash_id("tab_123-abc").unwrap(), "tab_123-abc");
        assert!(validate_stash_id("tab/123").is_err());
        assert!(validate_stash_id("").is_err());

        // Folder children are flattened, whereas MapStash substashes are NOT flattened (avoids 404s)
        let raw_stashes = serde_json::json!([
            {
                "id": "folder_1",
                "name": "Farming",
                "type": "Folder",
                "index": 0,
                "children": [
                    { "id": "quad_1", "name": "Dump Quad", "type": "QuadStash", "index": 1 }
                ]
            },
            {
                "id": "map_parent",
                "name": "Waystones",
                "type": "MapStash",
                "index": 2,
                "children": [
                    { "id": "sub_t15", "name": "Tier 15", "type": "MapStash", "index": 0 }
                ]
            }
        ]);
        let mut flat = Vec::new();
        flatten_stash_tabs(&raw_stashes, None, &mut flat);
        assert_eq!(flat.len(), 2);
        assert_eq!(flat[0]["id"], "quad_1");
        assert_eq!(flat[0]["parentName"], "Farming");
        assert_eq!(flat[1]["id"], "map_parent");

        assert_eq!(strip_stash_bracket_markup("[GemLevel|Gem Level]"), "Gem Level");
        assert_eq!(strip_stash_bracket_markup("[Level]"), "Level");
    }

    #[test]
    fn stash_rate_slot_spaces_concurrent_callers_without_future_collision() {
        let t0 = Instant::now();
        let gap = StdDuration::from_millis(1800);

        let (slot1, wait1) = reserve_rate_slot_at(None, t0, gap);
        assert_eq!(wait1, StdDuration::ZERO);
        assert_eq!(slot1, t0);

        // Second concurrent caller at t0 + 1ms must wait ~1799ms -> slot1 + 1800ms
        let t1 = t0 + StdDuration::from_millis(1);
        let (slot2, wait2) = reserve_rate_slot_at(Some(slot1), t1, gap);
        assert_eq!(slot2, t0 + gap);
        assert_eq!(wait2, StdDuration::from_millis(1799));

        // Third concurrent caller at t0 + 2ms (while slot2 is IN THE FUTURE) must schedule at slot2 + 1800ms!
        let t2 = t0 + StdDuration::from_millis(2);
        let (slot3, wait3) = reserve_rate_slot_at(Some(slot2), t2, gap);
        assert_eq!(slot3, t0 + gap + gap);
        assert_eq!(wait3, StdDuration::from_millis(3598));
    }

    #[test]
    fn oauth_items_read_frame_type_id_with_legacy_frame_type_fallback() {
        // 1) GGG PoE2 1.0.0 stash item using frameTypeId only
        let stash_v10 = normalize_stash_item(&serde_json::json!({
            "id": "it-1",
            "typeLine": "Divine Orb",
            "baseType": "Divine Orb",
            "stackSize": 3,
            "frameTypeId": 5,
            "ilvl": 80
        }));
        assert_eq!(stash_v10["frameType"], 5);
        assert_eq!(stash_v10["stackSize"], 3);

        // 2) frameTypeId takes precedence over deprecated frameType
        let stash_both = normalize_stash_item(&serde_json::json!({
            "id": "it-2",
            "name": "Headhunter",
            "typeLine": "Heavy Belt",
            "baseType": "Heavy Belt",
            "frameTypeId": 3,
            "frameType": 2
        }));
        assert_eq!(stash_both["frameType"], 3);

        // 3) Legacy stash item with only deprecated frameType
        let stash_legacy = normalize_stash_item(&serde_json::json!({
            "id": "it-3",
            "typeLine": "Lightning Arrow",
            "baseType": "Lightning Arrow",
            "frameType": 4,
            "properties": [
                { "name": "[GemLevel|Gem Level]", "values": [["20 (Max)", 0]] }
            ]
        }));
        assert_eq!(stash_legacy["frameType"], 4);
        assert_eq!(stash_legacy["gemLevel"], 20);

        // 4) Character detail backfills frameType from frameTypeId across equipment, jewels, and socketedItems
        let mut char_detail = serde_json::json!({
            "character": {
                "name": "EGOsHIX",
                "equipment": [
                    {
                        "id": "eq-1",
                        "typeLine": "Broad Greatsword",
                        "frameTypeId": 2,
                        "socketedItems": [
                            { "id": "gem-1", "typeLine": "Cyclone", "frameTypeId": 4 }
                        ]
                    },
                    {
                        "id": "eq-2",
                        "typeLine": "Sapphire Ring",
                        "frameType": 1
                    }
                ],
                "jewels": [
                    { "id": "jw-1", "typeLine": "Emerald", "frameTypeId": 3 }
                ]
            }
        });
        backfill_character_item_frame_types(&mut char_detail);
        assert_eq!(char_detail["character"]["equipment"][0]["frameType"], 2);
        assert_eq!(
            char_detail["character"]["equipment"][0]["socketedItems"][0]["frameType"],
            4
        );
        assert_eq!(char_detail["character"]["equipment"][1]["frameType"], 1);
        assert_eq!(char_detail["character"]["jewels"][0]["frameType"], 3);
    }
}
