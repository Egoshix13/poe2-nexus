use crate::{db, ggg, oauth, overlay, pob2, poe2_fs, skilltree, trade2, AppState};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const MAX_SETTINGS_BYTES: usize = 16 * 1024;
const MAX_RECORD_BYTES: usize = 8 * 1024;
const MAX_ID_LEN: usize = 160;

fn require_window(window: &WebviewWindow, allowed: &[&str]) -> Result<(), String> {
    let label = window.label();
    if allowed.contains(&label) {
        Ok(())
    } else {
        Err(format!("Window '{label}' is not permitted to invoke this command"))
    }
}

fn validate_record_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > MAX_ID_LEN {
        return Err("Invalid record id length".to_string());
    }
    if id.chars().any(|c| c.is_control()) {
        return Err("Invalid control characters in id".to_string());
    }
    Ok(())
}

fn load_stored_worker_url(state: &State<'_, AppState>) -> String {
    let conn = match state.db.lock() {
        Ok(c) => c,
        Err(_) => return crate::DEFAULT_WORKER_URL.to_string(),
    };
    db::get_kv(&conn, "app_settings")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|s| s.get("workerUrl").and_then(|v| v.as_str()).map(|u| u.to_string()))
        .filter(|u| ggg::validate_worker_url(u).is_ok())
        .unwrap_or_else(|| crate::DEFAULT_WORKER_URL.to_string())
}

fn load_stored_log_override(state: &State<'_, AppState>) -> String {
    state
        .client_log_path
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

fn load_stored_docs_override(state: &State<'_, AppState>) -> String {
    state
        .poe2_docs_path
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

struct BusyGuard(std::sync::Arc<std::sync::atomic::AtomicBool>);
impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::Release);
    }
}

async fn acquire_pob2_slot(flag: &std::sync::Arc<std::sync::atomic::AtomicBool>) -> Result<BusyGuard, String> {
    use std::sync::atomic::Ordering;
    // Slightly exceeds the 20s worker timeout so queued requests wait cleanly instead of failing early
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(22);
    loop {
        if flag
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
        {
            return Ok(BusyGuard(flag.clone()));
        }
        if tokio::time::Instant::now() >= deadline {
            return Err("PoB2 calculation already running — retry in a moment".to_string());
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

fn emit_to_labels<S: serde::Serialize>(app: &AppHandle, labels: &[&str], event: &str, payload: &S) {
    for label in labels {
        let _ = app.emit_to(*label, event, payload);
    }
}

#[tauri::command]
pub async fn get_castles_latest(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    league: String,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    // Secondary windows cannot probe arbitrary worker URLs; always use persisted DB setting
    let effective_worker = if window.label() == "hud" {
        load_stored_worker_url(&state)
    } else {
        worker_url
    };
    let (snapshot, new_events) =
        ggg::fetch_castles_latest(&state.http, &state.db, &league, &effective_worker).await?;

    emit_to_labels(&app, &["main", "overlay", "hud"], "nexus://castles-updated", &snapshot);
    if !new_events.is_empty() {
        emit_to_labels(&app, &["main", "overlay", "hud"], "nexus://castle-events", &new_events);
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn get_castles_history(
    window: WebviewWindow,
    state: State<'_, AppState>,
    league: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    ggg::fetch_castles_history(&state.http, &state.db, &league, hours, &worker_url).await
}

#[tauri::command]
pub async fn get_alva_data(
    window: WebviewWindow,
    state: State<'_, AppState>,
    league: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "pricecheck", "hud"])?;
    let effective_worker = if window.label() == "pricecheck" || window.label() == "hud" {
        load_stored_worker_url(&state)
    } else {
        worker_url
    };
    ggg::fetch_alva_data(&state.http, &state.db, &league, hours, &effective_worker).await
}

#[tauri::command]
pub async fn get_alva_worker_history(
    window: WebviewWindow,
    state: State<'_, AppState>,
    league: String,
    item_id: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    ggg::fetch_alva_item_history(&state.http, &state.db, &league, &item_id, hours, &worker_url).await
}

#[tauri::command]
pub async fn test_worker_connection(
    window: WebviewWindow,
    state: State<'_, AppState>,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    ggg::test_worker_health(&state.http, &worker_url).await
}

#[tauri::command]
pub async fn check_latest_release(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    ggg::check_latest_release(&state.http).await
}

#[tauri::command]
pub fn load_settings(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    require_window(&window, &["main", "overlay", "hud", "toast", "pricecheck"])?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let parsed: Option<Value> = match db::get_kv(&conn, "app_settings")? {
        Some(raw) => serde_json::from_str::<Value>(&raw)
            .ok()
            .filter(|v| v.is_object())
            .map(overlay::merge_with_default_settings),
        None => None,
    };
    if window.label() == "toast" {
        let sound_enabled = parsed
            .as_ref()
            .and_then(|v| v.get("soundEnabled").and_then(|b| b.as_bool()))
            .unwrap_or(true);
        return Ok(Some(serde_json::json!({ "soundEnabled": sound_enabled })));
    }
    Ok(parsed)
}

#[tauri::command]
pub fn save_settings(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    settings: Value,
) -> Result<Vec<String>, String> {
    require_window(&window, &["main", "overlay"])?;
    if !settings.is_object() {
        return Err("Settings payload must be a JSON object".to_string());
    }
    let mut settings = overlay::merge_with_default_settings(settings);
    if let Some(obj) = settings.as_object_mut() {
        if let Some(url) = obj.get("workerUrl").and_then(|v| v.as_str()) {
            let trimmed = url.trim().to_string();
            ggg::validate_worker_url(&trimmed)?;
            obj.insert("workerUrl".to_string(), Value::String(trimmed));
        }
        for key in ["pob2InstallDir", "pob2BuildsPath", "poe2DocsPath", "clientLogPath"] {
            if let Some(val) = obj.get(key).and_then(|v| v.as_str()) {
                obj.insert(key.to_string(), Value::String(val.trim().to_string()));
            }
        }
    }

    // Load existing settings first so we can enforce main-window-only path override locks
    // and validate ALL changed paths & hotkeys BEFORE writing to SQLite.
    let existing = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_kv(&conn, "app_settings")?
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .unwrap_or_else(|| serde_json::json!({}))
    };

    if window.label() != "main" {
        for key in ["pob2InstallDir", "pob2BuildsPath", "poe2DocsPath", "clientLogPath"] {
            let prev = existing.get(key).and_then(|v| v.as_str()).unwrap_or("");
            let next = settings.get(key).and_then(|v| v.as_str()).unwrap_or("");
            if prev != next {
                return Err(format!("Path override '{key}' can only be changed from main window"));
            }
        }
    }

    if let Some(docs_dir) = settings.get("poe2DocsPath").and_then(|v| v.as_str()) {
        let prev = existing.get("poe2DocsPath").and_then(|v| v.as_str()).unwrap_or("");
        if !docs_dir.is_empty() && docs_dir != prev {
            poe2_fs::validate_poe2_docs_override(docs_dir)?;
        }
    }
    if let Some(log_path) = settings.get("clientLogPath").and_then(|v| v.as_str()) {
        let prev = existing.get("clientLogPath").and_then(|v| v.as_str()).unwrap_or("");
        if !log_path.is_empty() && log_path != prev {
            poe2_fs::validate_client_log_override(log_path)?;
        }
    }
    if let Some(pob_dir) = settings.get("pob2InstallDir").and_then(|v| v.as_str()) {
        let prev = existing.get("pob2InstallDir").and_then(|v| v.as_str()).unwrap_or("");
        if !pob_dir.is_empty() && pob_dir != prev {
            pob2::validate_pob2_dir_override(pob_dir, true)?;
        }
    }
    if let Some(builds_dir) = settings.get("pob2BuildsPath").and_then(|v| v.as_str()) {
        let prev = existing.get("pob2BuildsPath").and_then(|v| v.as_str()).unwrap_or("");
        if !builds_dir.is_empty() && builds_dir != prev {
            pob2::validate_pob2_dir_override(builds_dir, false)?;
        }
    }

    let parsed_hk: Option<overlay::HotkeyConfig> = match settings.get("hotkeys") {
        Some(hk) => {
            let cfg: overlay::HotkeyConfig = serde_json::from_value(hk.clone())
                .map_err(|_| "Invalid hotkeys configuration".to_string())?;
            overlay::validate_hotkey_config(&cfg)?;
            Some(cfg)
        }
        None => None,
    };

    let raw = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    if raw.len() > MAX_SETTINGS_BYTES {
        return Err("Settings payload exceeds size limit".to_string());
    }

    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_kv(&conn, "app_settings", &raw)?;
    }

    // Keep cached AppState path overrides in sync (eliminates 500ms SQLite/JSON reads in log watcher)
    {
        let next_log = settings
            .get("clientLogPath")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let next_docs = settings
            .get("poe2DocsPath")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        *state
            .client_log_path
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = next_log;
        *state
            .poe2_docs_path
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = next_docs;
    }

    let price_check_only_in_game = settings
        .get("priceCheckOnlyInGame")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let poe2_running = state
        .poe2_game
        .lock()
        .map(|g| g.running)
        .unwrap_or(true);

    let mut warnings = Vec::new();
    if let Some(cfg) = parsed_hk {
        {
            let mut hk_guard = state
                .hotkey_state
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            *hk_guard = (cfg.clone(), price_check_only_in_game);
        }
        warnings = overlay::register_hotkeys_with_game_state(
            &app,
            &cfg,
            price_check_only_in_game,
            poe2_running,
        );
    }

    if let Some(hud) = settings.get("hud") {
        let enabled = hud.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
        let locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
        let x = hud.get("x").and_then(|v| v.as_i64()).map(|v| v as i32);
        let y = hud.get("y").and_then(|v| v.as_i64()).map(|v| v as i32);
        overlay::set_hud_state(&app, enabled, locked, x, y);
    }

    overlay::emit_settings_updated(&app, &settings);
    Ok(warnings)
}

#[tauri::command]
pub fn list_watched_castles(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "watched_castles")
}

#[tauri::command]
pub fn save_watched_castle(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    watch: Value,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    let id = watch
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or("Missing watch id")?;
    validate_record_id(id)?;
    if let Some(league) = watch.get("league").and_then(|v| v.as_str()) {
        ggg::validate_cow_league(league)?;
    }
    let created_at = watch.get("createdAt").and_then(|v| v.as_str()).unwrap_or("");
    let raw = serde_json::to_string(&watch).map_err(|e| e.to_string())?;
    if raw.len() > MAX_RECORD_BYTES {
        return Err("Watch record exceeds size limit".to_string());
    }
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_watched_castle(&conn, id, &raw, created_at)?;
    }
    emit_to_labels(&app, &["main", "overlay", "hud"], "nexus://watches-updated", &());
    Ok(())
}

#[tauri::command]
pub fn remove_watched_castle(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    validate_record_id(&id)?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_watched_castle(&conn, &id)?;
    }
    emit_to_labels(&app, &["main", "overlay", "hud"], "nexus://watches-updated", &());
    Ok(())
}

#[tauri::command]
pub fn list_price_alerts(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    require_window(&window, &["main", "overlay"])?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "price_alerts")
}

#[tauri::command]
pub fn save_price_alert(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    alert: Value,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    let id = alert
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or("Missing price alert id")?;
    validate_record_id(id)?;
    if let Some(item_id) = alert.get("itemId").and_then(|v| v.as_str()) {
        ggg::validate_item_id(item_id)?;
    }
    if let Some(threshold) = alert.get("threshold").and_then(|v| v.as_f64()) {
        if !threshold.is_finite() || threshold <= 0.0 {
            return Err("Alert threshold must be a positive finite number".to_string());
        }
    }
    let created_at = alert.get("createdAt").and_then(|v| v.as_str()).unwrap_or("");
    let raw = serde_json::to_string(&alert).map_err(|e| e.to_string())?;
    if raw.len() > MAX_RECORD_BYTES {
        return Err("Price alert record exceeds size limit".to_string());
    }
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_price_alert(&conn, id, &raw, created_at)?;
    }
    emit_to_labels(&app, &["main", "overlay"], "nexus://price-alerts-updated", &());
    Ok(())
}

#[tauri::command]
pub fn remove_price_alert(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    validate_record_id(&id)?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_price_alert(&conn, &id)?;
    }
    emit_to_labels(&app, &["main", "overlay"], "nexus://price-alerts-updated", &());
    Ok(())
}

#[tauri::command]
pub fn list_alert_feed(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    require_window(&window, &["main", "overlay"])?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "alert_feed")
}

#[tauri::command]
pub fn push_alert_notification(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    notification: Value,
    show_toast: bool,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    let id = notification
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or("Missing notification id")?;
    validate_record_id(id)?;
    let ts = notification
        .get("timestamp")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let raw = serde_json::to_string(&notification).map_err(|e| e.to_string())?;
    if raw.len() > MAX_RECORD_BYTES {
        return Err("Notification payload exceeds size limit".to_string());
    }
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::push_alert_feed(&conn, id, &raw, ts)?;
    }
    emit_to_labels(&app, &["main", "overlay"], "nexus://alert-feed-updated", &notification);
    if show_toast {
        overlay::show_toast_notification(&app, &notification);
    }
    Ok(())
}

#[tauri::command]
pub fn clear_alerts(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::clear_alert_feed(&conn)?;
    }
    emit_to_labels(&app, &["main", "overlay"], "nexus://alert-feed-updated", &Value::Null);
    Ok(())
}

#[tauri::command]
pub fn show_overlay(
    window: WebviewWindow,
    app: AppHandle,
    tab: Option<String>,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    overlay::show_overlay_with_tab(&app, tab.as_deref());
    Ok(())
}

#[tauri::command]
pub fn hide_overlay(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    overlay::hide_overlay_window(&app);
    Ok(())
}

#[tauri::command]
pub fn save_hud_position(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    x: i32,
    y: i32,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    let (safe_x, safe_y) = app
        .get_webview_window("hud")
        .map(|w| overlay::clamp_hud_position_to_monitors(&w, x, y))
        .unwrap_or_else(|| (x.clamp(-3840, 7680), y.clamp(-2160, 4320)));

    let updated_settings = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let raw_val: Value = db::get_kv(&conn, "app_settings")?
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .filter(|v| v.is_object())
            .unwrap_or_else(|| serde_json::json!({}));
        let mut settings = overlay::merge_with_default_settings(raw_val);
        if let Some(hud) = settings.get_mut("hud").and_then(|v| v.as_object_mut()) {
            hud.insert("x".to_string(), Value::from(safe_x));
            hud.insert("y".to_string(), Value::from(safe_y));
        }
        let serialized = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
        db::set_kv(&conn, "app_settings", &serialized)?;
        settings
    };

    overlay::emit_settings_updated(&app, &updated_settings);
    Ok(())
}

#[tauri::command]
pub fn hide_toast_window(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window(&window, &["toast"])?;
    if let Some(win) = app.get_webview_window("toast") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn focus_main_window(
    window: WebviewWindow,
    app: AppHandle,
    tab: Option<String>,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    if let Some(win) = app.get_webview_window("main") {
        if let Some(ref t) = tab {
            if matches!(
                t.as_str(),
                "war-map"
                    | "alva"
                    | "price-check"
                    | "session"
                    | "news"
                    | "tools"
                    | "build-planner"
                    | "loot-filters"
                    | "alerts"
                    | "oauth-profile"
                    | "settings"
            ) {
                let _ = app.emit_to("main", "nexus://main-tab", t);
            }
        }
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        crate::set_main_visibility(&app, true);
    }
    Ok(())
}

// ============================================================
// V2 Commands: Build Planner, Loot Filters, Price Check, Client.txt, OAuth 2.1
// ============================================================

#[tauri::command]
pub async fn detect_poe2_paths(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    log_override: String,
) -> Result<poe2_fs::DetectedPoe2Paths, String> {
    require_window(&window, &["main", "overlay"])?;
    // Enforce stored path overrides for non-main windows (consistent with save_settings lock)
    let (eff_docs, eff_log) = if window.label() == "main" {
        (docs_override, log_override)
    } else {
        (load_stored_docs_override(&state), load_stored_log_override(&state))
    };
    tokio::task::spawn_blocking(move || poe2_fs::detect_poe2_paths(&eff_docs, &eff_log))
        .await
        .map_err(|e| format!("Path detection task error: {e}"))?
}

#[tauri::command]
pub async fn list_local_builds(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
) -> Result<Vec<poe2_fs::LocalBuildSummary>, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::list_local_builds(&eff_docs))
        .await
        .map_err(|e| format!("List builds task error: {e}"))?
}

#[tauri::command]
pub async fn read_local_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    file_name: String,
) -> Result<String, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::read_local_build(&eff_docs, &file_name))
        .await
        .map_err(|e| format!("Read build task error: {e}"))?
}

#[tauri::command]
pub async fn save_local_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    file_name: String,
    json_content: String,
) -> Result<String, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || {
        poe2_fs::save_local_build(&eff_docs, &file_name, &json_content)
    })
    .await
    .map_err(|e| format!("Save build task error: {e}"))?
}

#[tauri::command]
pub async fn delete_local_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    file_name: String,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::delete_local_build(&eff_docs, &file_name))
        .await
        .map_err(|e| format!("Delete build task error: {e}"))?
}

#[tauri::command]
pub async fn get_poe2_skilltree(
    window: WebviewWindow,
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    skilltree::load_or_fetch_skilltree(&state.http, &state.db, force_refresh).await
}

#[tauri::command]
pub async fn list_local_filters(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
) -> Result<Vec<poe2_fs::LocalFilterSummary>, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::list_local_filters(&eff_docs))
        .await
        .map_err(|e| format!("List filters task error: {e}"))?
}

#[tauri::command]
pub async fn list_local_filter_sounds(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
) -> Result<Vec<String>, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::list_local_filter_sounds(&eff_docs))
        .await
        .map_err(|e| format!("List filter sounds task error: {e}"))?
}

#[tauri::command]
pub async fn read_local_filter(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    file_name: String,
) -> Result<String, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || poe2_fs::read_local_filter(&eff_docs, &file_name))
        .await
        .map_err(|e| format!("Read filter task error: {e}"))?
}

#[tauri::command]
pub async fn save_local_filter(
    window: WebviewWindow,
    state: State<'_, AppState>,
    docs_override: String,
    file_name: String,
    content: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    let eff_docs = if window.label() == "main" {
        docs_override
    } else {
        load_stored_docs_override(&state)
    };
    tokio::task::spawn_blocking(move || {
        poe2_fs::save_local_filter(&eff_docs, &file_name, &content)
    })
    .await
    .map_err(|e| format!("Save filter task error: {e}"))?
}

#[tauri::command]
pub async fn read_client_log_tail_if_changed(
    window: WebviewWindow,
    state: State<'_, AppState>,
    log_override: String,
    known_size: Option<u64>,
    known_modified_at: Option<String>,
) -> Result<poe2_fs::ClientLogTailPayload, String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    let effective_log = if window.label() == "main" {
        log_override
    } else {
        load_stored_log_override(&state)
    };
    tokio::task::spawn_blocking(move || {
        poe2_fs::read_client_log_tail_if_changed(
            &effective_log,
            known_size,
            known_modified_at.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Client.txt tail task error: {e}"))?
}

#[tauri::command]
pub fn get_poe2_game_status(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    let snap = crate::sync_poe2_game_status(&app, &state);
    serde_json::to_value(snap).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_session_state(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let raw = db::get_kv(&conn, "session_tracker_state")?;
    match raw {
        Some(s) => Ok(serde_json::from_str(&s)
            .unwrap_or_else(|_| serde_json::json!({ "resetAtIso": null, "scope": "current" }))),
        None => Ok(serde_json::json!({ "resetAtIso": null, "scope": "current" })),
    }
}

#[tauri::command]
pub fn save_session_state(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    session_state: Value,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay", "hud"])?;
    if !session_state.is_object() {
        return Err("Session state payload must be a JSON object".to_string());
    }
    let serialized = serde_json::to_string(&session_state).map_err(|e| e.to_string())?;
    if serialized.len() > 4096 {
        return Err("Session state payload too large".to_string());
    }
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_kv(&conn, "session_tracker_state", &serialized)?;
    }
    emit_to_labels(
        &app,
        &["main", "overlay", "hud"],
        "nexus://session-state-updated",
        &session_state,
    );
    Ok(())
}

#[tauri::command]
pub fn read_clipboard_text(window: WebviewWindow) -> Result<String, String> {
    require_window(&window, &["main", "overlay"])?;
    trade2::read_clipboard_text()
}

#[tauri::command]
pub fn copy_clipboard_text(window: WebviewWindow, text: String) -> Result<(), String> {
    require_window(&window, &["main", "overlay", "pricecheck", "hud"])?;
    if text.len() > 4096 {
        return Err("Clipboard text exceeds 4 KB limit".to_string());
    }
    let clean = text.replace('\0', "");
    trade2::write_clipboard_text(&clean)
}

#[tauri::command]
pub fn open_poe_url(window: WebviewWindow, url: String) -> Result<(), String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    trade2::open_poe_url(&url)
}

#[tauri::command]
pub async fn fetch_trade2_leagues(
    window: WebviewWindow,
    state: State<'_, AppState>,
    worker_url: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    trade2::fetch_trade2_leagues(&state.http, &worker_url).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn query_trade2_price_check(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    league: String,
    query_payload: Value,
    req_id: Option<String>,
    force_refresh: Option<bool>,
    search_locale: Option<String>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    if let Some(ref rid) = req_id {
        if rid.len() > 128 || rid.chars().any(|c| c.is_control()) {
            return Err("Invalid Trade2 request id".to_string());
        }
    }
    let respect_half = state
        .db
        .lock()
        .ok()
        .and_then(|conn| db::get_kv(&conn, "app_settings").ok().flatten())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("respectHalfRateLimit").and_then(|b| b.as_bool()))
        .unwrap_or(true);
    // Isolate superseding sequence counters per window/channel so Sniper scans never abort Ctrl+E popups!
    let seq_channel = if req_id.as_deref().map(|r| r.starts_with("sniper-")).unwrap_or(false) {
        format!("{}:sniper", window.label())
    } else {
        window.label().to_string()
    };
    let req_seq = {
        let mut map = state
            .trade2_req_seqs
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.entry(seq_channel)
            .or_insert_with(|| std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0)))
            .clone()
    };
    trade2::query_trade2_price_check(
        &app,
        window.label(),
        &state.http,
        &state.trade2_cache,
        &state.trade2_budget,
        &req_seq,
        &league,
        query_payload,
        req_id.as_deref(),
        force_refresh.unwrap_or(false),
        search_locale.as_deref(),
        respect_half,
    )
    .await
}

#[tauri::command]
pub async fn get_trade2_stats(
    window: WebviewWindow,
    state: State<'_, AppState>,
    locale: String,
    force_refresh: bool,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, &locale, force_refresh).await
}

#[tauri::command]
pub fn hide_pricecheck_window(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window(&window, &["pricecheck"])?;
    overlay::hide_pricecheck_window(&app);
    Ok(())
}

#[tauri::command]
pub fn trigger_quick_pricecheck(
    window: WebviewWindow,
    app: AppHandle,
    item_text: String,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    if item_text.len() > 32 * 1024 {
        return Err("Item text exceeds 32 KB limit".to_string());
    }
    let cursor = trade2::get_cursor_screen_pos();
    overlay::show_pricecheck_popup_at(&app, cursor, item_text);
    Ok(())
}

#[tauri::command]
pub fn get_oauth_status(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<oauth::OAuthStatusPayload, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::get_oauth_status(&state.db)
}

#[tauri::command]
pub async fn start_oauth_login(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    client_id: String,
    redirect_port: u16,
) -> Result<oauth::OAuthStatusPayload, String> {
    require_window(&window, &["main", "overlay"])?;
    let status = oauth::start_oauth_login(&state.http, &state.db, &client_id, redirect_port).await?;
    for label in ["main", "overlay"] {
        let _ = app.emit_to(label, "nexus://oauth-status-updated", &status);
    }
    Ok(status)
}

#[tauri::command]
pub fn disconnect_oauth(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::disconnect_oauth(&state.db)?;
    if let Ok(status) = oauth::get_oauth_status(&state.db) {
        for label in ["main", "overlay"] {
            let _ = app.emit_to(label, "nexus://oauth-status-updated", &status);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn fetch_poe_characters(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::fetch_poe_characters(&state.http, &state.db).await
}

#[tauri::command]
pub async fn fetch_poe_character_detail(
    window: WebviewWindow,
    state: State<'_, AppState>,
    character_name: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::fetch_poe_character_detail(&state.http, &state.db, &character_name).await
}

#[tauri::command]
pub async fn fetch_poe_cloud_filters(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::fetch_poe_cloud_filters(&state.http, &state.db).await
}

#[tauri::command]
pub async fn get_poe2_news(
    window: WebviewWindow,
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    crate::news::load_or_fetch_poe2_news(&state.http, &state.db, force_refresh).await
}

#[tauri::command]
pub async fn install_latest_update(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    download_url: String,
    expected_sha256: String,
    version: String,
) -> Result<(), String> {
    require_window(&window, &["main"])?;
    // Re-resolve the authoritative latest release server-side so caller IPC args cannot downgrade or spoof an asset
    let latest = ggg::check_latest_release(&state.http).await?;
    let has_update = latest
        .get("updateAvailable")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let auth_version = latest
        .get("latestVersion")
        .and_then(|v| v.as_str())
        .ok_or("Latest release metadata missing version")?;
    let auth_url = latest
        .get("downloadUrl")
        .and_then(|v| v.as_str())
        .ok_or("Latest release metadata missing downloadUrl")?;
    let auth_sha = latest
        .get("expectedSha256")
        .and_then(|v| v.as_str())
        .ok_or("Latest release metadata missing verified SHA-256 digest")?;
    if !has_update
        || !auth_version.eq_ignore_ascii_case(version.trim().trim_start_matches(['v', 'V']))
        || auth_url != download_url.trim()
        || !auth_sha.eq_ignore_ascii_case(expected_sha256.trim())
    {
        return Err("Update parameters do not match the latest verified GitHub Release".to_string());
    }
    crate::updater::download_verify_and_launch_update(&app, auth_url, auth_sha, auth_version).await
}

#[tauri::command]
pub async fn push_poe_cloud_filter(
    window: WebviewWindow,
    state: State<'_, AppState>,
    filter_name: String,
    description: String,
    filter_text: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::push_poe_cloud_filter(&state.http, &state.db, &filter_name, &description, &filter_text)
        .await
}

#[tauri::command]
pub async fn fetch_poe_stash_tabs(
    window: WebviewWindow,
    state: State<'_, AppState>,
    league: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::fetch_poe_stash_tabs(&state.http, &state.db, &league).await
}

#[tauri::command]
pub async fn fetch_poe_stash_items(
    window: WebviewWindow,
    state: State<'_, AppState>,
    league: String,
    stash_id: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    oauth::fetch_poe_stash_items(&state.http, &state.db, &league, &stash_id).await
}

// ============================================================
// PoB2 Headless Bridge & Local Equip Diff Commands
// ============================================================

fn load_pob2_overrides(state: &State<'_, AppState>) -> (String, String) {
    let conn = match state.db.lock() {
        Ok(c) => c,
        Err(_) => return (String::new(), String::new()),
    };
    let settings = db::get_kv(&conn, "app_settings")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let install_dir = settings
        .as_ref()
        .and_then(|s| s.get("pob2InstallDir"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let builds_dir = settings
        .as_ref()
        .and_then(|s| s.get("pob2BuildsPath"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    (install_dir, builds_dir)
}

#[tauri::command]
pub async fn detect_pob2_info(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<pob2::Pob2InstallInfo, String> {
    require_window(&window, &["main", "overlay"])?;
    let (install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let install = pob2::auto_detect_pob2_install(&install_ov);
        let builds = pob2::auto_detect_pob2_builds_dir(&builds_ov);
        let active_loaded = pob2::load_active_pob2_build_and_xml_unlocked(&db, &builds_ov)
            .ok()
            .flatten();
        let (active_build_path, local_changes_count) = match active_loaded {
            Some((b, _, changes)) => (Some(b.path), changes.len()),
            None => (None, 0),
        };
        Ok(pob2::Pob2InstallInfo {
            installed: install.is_some(),
            has_lua51: install
                .as_ref()
                .map(|d| d.join("lua51.dll").is_file())
                .unwrap_or(false),
            install_dir: install.map(|d| d.to_string_lossy().to_string()),
            builds_dir: builds.map(|d| d.to_string_lossy().to_string()),
            active_build_path,
            local_changes_count,
        })
    })
    .await
    .map_err(|e| format!("PoB2 detect task error: {e}"))?
}

#[tauri::command]
pub async fn list_pob2_builds(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Vec<pob2::Pob2BuildSummary>, String> {
    require_window(&window, &["main", "overlay"])?;
    let (_install_ov, builds_ov) = load_pob2_overrides(&state);
    tokio::task::spawn_blocking(move || pob2::list_pob2_builds(&builds_ov))
        .await
        .map_err(|e| format!("PoB2 list builds task error: {e}"))?
}

fn emit_pob2_build_updated(app: &AppHandle, kind: &str) {
    let payload = serde_json::json!({ "kind": kind });
    for label in ["main", "overlay", "pricecheck"] {
        let _ = app.emit_to(label, "nexus://pob2-build-updated", &payload);
    }
}

#[tauri::command]
pub async fn set_active_pob2_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    build_path: String,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    let (_install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    let parsed = tokio::task::spawn_blocking(move || {
        pob2::set_active_pob2_build_unlocked(&db, &build_path, &builds_ov)
    })
    .await
    .map_err(|e| format!("PoB2 select build task error: {e}"))??;
    emit_pob2_build_updated(&app, "build_changed");
    Ok(serde_json::json!({
        "build": parsed,
        "localChanges": []
    }))
}

#[tauri::command]
pub async fn get_active_pob2_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    let (_install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        match pob2::load_active_pob2_build_and_xml_unlocked(&db, &builds_ov)? {
            Some((build, _xml, changes)) => {
                let stat_weights =
                    pob2::load_cached_stat_weights_unlocked(&db, &build.path, &changes);
                Ok(serde_json::json!({
                    "build": build,
                    "localChanges": changes,
                    "statWeights": stat_weights
                }))
            }
            None => Ok(Value::Null),
        }
    })
    .await
    .map_err(|e| format!("PoB2 active build task error: {e}"))?
}

#[tauri::command]
pub async fn compare_item_with_pob2(
    window: WebviewWindow,
    state: State<'_, AppState>,
    item_text: String,
    translated_text: Option<String>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    if item_text.len() > 32 * 1024 {
        return Err("Item text exceeds 32 KB limit".to_string());
    }
    if translated_text.as_deref().map(|s| s.len() > 32 * 1024).unwrap_or(false) {
        return Err("Translated item text exceeds 32 KB limit".to_string());
    }
    if let Some(ref tr) = translated_text {
        if !tr.trim().is_empty() {
            pob2::verify_translated_numbers(&item_text, tr)?;
        }
    }
    let (install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    let prep = tokio::task::spawn_blocking(move || {
        let Some(install_dir) = pob2::auto_detect_pob2_install(&install_ov) else {
            return Ok(Err(serde_json::json!({
                "ok": false,
                "source": "fallback_deterministic",
                "reason": "Path of Building 2 installation not detected."
            })));
        };
        let Some((build, xml, changes)) =
            pob2::load_active_pob2_build_and_xml_unlocked(&db, &builds_ov)?
        else {
            return Ok(Err(serde_json::json!({
                "ok": false,
                "source": "fallback_deterministic",
                "reason": "No PoB2 XML build found (save a build in PoB2 or check Build Planner → PoB2 Audit)."
            })));
        };
        let build_key = pob2::compute_build_cache_key(&xml, &changes);
        Ok::<_, String>(Ok((install_dir, build.name, build.level, xml, changes, build_key)))
    })
    .await
    .map_err(|e| format!("PoB2 prep task error: {e}"))??;

    let (install_dir, build_name, build_level, xml, changes, build_key) = match prep {
        Ok(tuple) => tuple,
        Err(fallback_json) => return Ok(fallback_json),
    };
    let effective = translated_text
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(item_text);

    // Move BusyGuard INSIDE spawn_blocking so cancelling the async future never releases pob2_busy early!
    let pob2_guard = acquire_pob2_slot(&state.pob2_busy).await?;
    tokio::task::spawn_blocking(move || {
        let _guard = pob2_guard;
        let req = serde_json::json!({
            "action": "compare",
            "buildKey": build_key,
            "xml": xml,
            "itemText": effective,
            "localChanges": changes,
        });
        let mut resp = pob2::execute_pob2_headless(&install_dir, &req)?;
        if resp.get("ok").and_then(|v| v.as_bool()) == Some(true) {
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("source".to_string(), Value::String("pob2_headless".to_string()));
                obj.insert("buildName".to_string(), Value::String(build_name));
                obj.insert("buildLevel".to_string(), Value::from(build_level));
            }
        }
        Ok(resp)
    })
    .await
    .map_err(|e| format!("PoB2 task error: {e}"))?
}

/// Evaluates up to 12 candidate items (e.g. Upgrade Sniper Trade2 listings) in ONE single warm
/// PoB2 headless daemon round-trip (Contract A: `compare_items_batch_with_pob2`).
#[tauri::command]
pub async fn compare_items_batch_with_pob2(
    window: WebviewWindow,
    state: State<'_, AppState>,
    items: Vec<pob2::Pob2BatchCompareItem>,
) -> Result<Vec<Value>, String> {
    require_window(&window, &["main"])?;
    if items.is_empty() {
        return Ok(Vec::new());
    }
    if items.len() > 12 {
        return Err("Batch compare supports at most 12 items per request".to_string());
    }
    for it in &items {
        validate_record_id(&it.id)?;
        if it.item_text.len() > 32 * 1024 {
            return Err("Batch compare item text exceeds 32 KB limit".to_string());
        }
    }

    let (install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    let prep = tokio::task::spawn_blocking(move || {
        let Some(install_dir) = pob2::auto_detect_pob2_install(&install_ov) else {
            return Ok(Err("Path of Building 2 installation not detected."));
        };
        let Some((build, xml, changes)) =
            pob2::load_active_pob2_build_and_xml_unlocked(&db, &builds_ov)?
        else {
            return Ok(Err("No active PoB2 build selected."));
        };
        let build_key = pob2::compute_build_cache_key(&xml, &changes);
        Ok::<_, String>(Ok((install_dir, build.name, build.level, xml, changes, build_key)))
    })
    .await
    .map_err(|e| format!("PoB2 batch prep task error: {e}"))??;

    let (install_dir, build_name, build_level, xml, changes, build_key) = match prep {
        Ok(tuple) => tuple,
        Err(reason) => {
            return Ok(items
                .into_iter()
                .map(|it| {
                    serde_json::json!({
                        "id": it.id,
                        "ok": false,
                        "error": reason
                    })
                })
                .collect());
        }
    };

    let batch_payload: Vec<Value> = items
        .iter()
        .map(|it| {
            serde_json::json!({
                "id": it.id,
                "itemText": it.item_text,
                "slotHint": it.slot_hint,
            })
        })
        .collect();

    let pob2_guard = acquire_pob2_slot(&state.pob2_busy).await?;
    tokio::task::spawn_blocking(move || {
        let _guard = pob2_guard;
        let req = serde_json::json!({
            "action": "batch_compare",
            "buildKey": build_key,
            "xml": xml,
            "localChanges": changes,
            "items": batch_payload,
        });
        let resp = pob2::execute_pob2_headless(&install_dir, &req)?;
        if resp.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let err_msg = resp
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("PoB2 batch comparison failed");
            return Err(err_msg.to_string());
        }
        let mut results = resp
            .get("results")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for entry in &mut results {
            if entry.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                if let Some(res_obj) = entry.get_mut("result").and_then(|v| v.as_object_mut()) {
                    res_obj.insert("source".to_string(), Value::String("pob2_headless".to_string()));
                    res_obj.insert("buildName".to_string(), Value::String(build_name.clone()));
                    res_obj.insert("buildLevel".to_string(), Value::from(build_level));
                }
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("PoB2 batch task error: {e}"))?
}

#[tauri::command]
pub async fn audit_pob2_build_items(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    let (install_ov, builds_ov) = load_pob2_overrides(&state);
    let db_prep = state.db.clone();
    let builds_ov_prep = builds_ov.clone();
    let prep = tokio::task::spawn_blocking(move || {
        let Some(install_dir) = pob2::auto_detect_pob2_install(&install_ov) else {
            return Ok(Err(serde_json::json!({
                "ok": false,
                "reason": "PoB2 installation not detected — showing XML-based ratings."
            })));
        };
        let Some((build, xml, changes)) =
            pob2::load_active_pob2_build_and_xml_unlocked(&db_prep, &builds_ov_prep)?
        else {
            return Ok(Err(serde_json::json!({
                "ok": false,
                "reason": "No active PoB2 build selected."
            })));
        };
        let expected_changes_hash = pob2::local_changes_fingerprint(&changes);
        let build_key = pob2::compute_build_cache_key(&xml, &changes);
        Ok::<_, String>(Ok((install_dir, build.path, xml, changes, expected_changes_hash, build_key)))
    })
    .await
    .map_err(|e| format!("PoB2 audit prep task error: {e}"))??;

    let (install_dir, build_path_for_cache, xml, changes, expected_changes_hash, build_key) =
        match prep {
            Ok(tuple) => tuple,
            Err(fallback_json) => return Ok(fallback_json),
        };
    let changes_for_cache = changes.clone();

    let pob2_guard = acquire_pob2_slot(&state.pob2_busy).await?;
    let result = tokio::task::spawn_blocking(move || {
        let _guard = pob2_guard;
        let req = serde_json::json!({
            "action": "audit",
            "buildKey": build_key,
            "xml": xml,
            "localChanges": changes,
        });
        pob2::execute_pob2_headless(&install_dir, &req)
    })
    .await
    .map_err(|e| format!("PoB2 audit task error: {e}"))??;

    if result.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        if let Some(weights) = result.get("statWeights").filter(|v| v.is_object()).cloned() {
            let db_post = state.db.clone();
            let weights_for_save = weights.clone();
            let persisted = tokio::task::spawn_blocking(move || {
                let still_active = matches!(
                    pob2::load_active_pob2_build_and_xml_unlocked(&db_post, &builds_ov),
                    Ok(Some((ref cur_build, _, ref cur_changes)))
                        if cur_build.path == build_path_for_cache
                            && pob2::local_changes_fingerprint(cur_changes) == expected_changes_hash
                );
                if still_active {
                    let _ = pob2::save_cached_stat_weights_unlocked(
                        &db_post,
                        &build_path_for_cache,
                        &changes_for_cache,
                        &weights_for_save,
                    );
                }
                still_active
            })
            .await
            .unwrap_or(false);
            if persisted {
                for label in ["main", "overlay", "pricecheck"] {
                    let _ = app.emit_to(label, "nexus://pob2-weights-updated", &weights);
                }
            }
        }
    }
    Ok(result)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn equip_local_pob2_item(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    slot: String,
    item_name: String,
    raw_item_text: String,
    weapon_set: Option<i64>,
    translated_text: Option<String>,
) -> Result<Vec<pob2::Pob2LocalEquipChange>, String> {
    require_window(&window, &["main", "overlay", "pricecheck"])?;
    if raw_item_text.len() > 32 * 1024 {
        return Err("Item text exceeds 32 KB limit".to_string());
    }
    if let Some(ref tr) = translated_text {
        if tr.len() > 32 * 1024 {
            return Err("Translated item text exceeds 32 KB limit".to_string());
        }
        if !tr.trim().is_empty() {
            pob2::verify_translated_numbers(&raw_item_text, tr)?;
        }
    }
    let effective_text = translated_text
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(raw_item_text);
    let (_install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    let changes = tokio::task::spawn_blocking(move || {
        pob2::equip_local_item_unlocked(
            &db,
            &builds_ov,
            &slot,
            &item_name,
            &effective_text,
            weapon_set,
        )
    })
    .await
    .map_err(|e| format!("PoB2 equip task error: {e}"))??;
    emit_pob2_build_updated(&app, "local_changes");
    Ok(changes)
}

#[tauri::command]
pub fn undo_local_pob2_changes(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    slot: Option<String>,
) -> Result<Vec<pob2::Pob2LocalEquipChange>, String> {
    require_window(&window, &["main", "overlay"])?;
    let changes = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        pob2::undo_local_changes(&conn, slot.as_deref())?
    };
    emit_pob2_build_updated(&app, "local_changes");
    Ok(changes)
}

#[tauri::command]
pub async fn import_pob2_build(
    window: WebviewWindow,
    state: State<'_, AppState>,
    app: AppHandle,
    input: String,
    custom_name: Option<String>,
) -> Result<Value, String> {
    require_window(&window, &["main", "overlay"])?;
    if input.len() > 2 * 1024 * 1024 {
        return Err("PoB2 import input exceeds 2 MB limit".to_string());
    }
    let xml = pob2::import_pob2_build_from_input(&state.http, &input).await?;
    let imports_dir = pob2::app_pob2_imports_dir()
        .ok_or_else(|| "Unable to resolve PoE2 Nexus imports directory".to_string())?;
    let (_install_ov, builds_ov) = load_pob2_overrides(&state);
    let db = state.db.clone();
    let parsed = tokio::task::spawn_blocking(move || {
        pob2::save_imported_pob2_xml_into_unlocked(
            &db,
            &builds_ov,
            &imports_dir,
            &xml,
            custom_name.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("PoB2 import save task error: {e}"))??;
    emit_pob2_build_updated(&app, "build_imported");
    Ok(serde_json::json!({
        "build": parsed,
        "localChanges": []
    }))
}
