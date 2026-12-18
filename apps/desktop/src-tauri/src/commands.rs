use crate::{db, ggg, oauth, overlay, poe2_fs, skilltree, trade2, AppState};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_SETTINGS_BYTES: usize = 16 * 1024;
const MAX_RECORD_BYTES: usize = 8 * 1024;
const MAX_ID_LEN: usize = 160;

fn validate_record_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > MAX_ID_LEN {
        return Err("Invalid record id length".to_string());
    }
    if id.chars().any(|c| c.is_control()) {
        return Err("Invalid control characters in id".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn get_castles_latest(
    state: State<'_, AppState>,
    app: AppHandle,
    league: String,
    worker_url: String,
) -> Result<Value, String> {
    let (snapshot, new_events) =
        ggg::fetch_castles_latest(&state.http, &state.db, &league, &worker_url).await?;

    let _ = app.emit("nexus://castles-updated", &snapshot);
    if !new_events.is_empty() {
        let _ = app.emit("nexus://castle-events", &new_events);
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn get_castles_history(
    state: State<'_, AppState>,
    league: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    ggg::fetch_castles_history(&state.http, &state.db, &league, hours, &worker_url).await
}

#[tauri::command]
pub async fn get_alva_data(
    state: State<'_, AppState>,
    league: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    ggg::fetch_alva_data(&state.http, &state.db, &league, hours, &worker_url).await
}

#[tauri::command]
pub async fn get_alva_worker_history(
    state: State<'_, AppState>,
    league: String,
    item_id: String,
    hours: i64,
    worker_url: String,
) -> Result<Value, String> {
    ggg::fetch_alva_item_history(&state.http, &state.db, &league, &item_id, hours, &worker_url).await
}

#[tauri::command]
pub async fn test_worker_connection(
    state: State<'_, AppState>,
    worker_url: String,
) -> Result<Value, String> {
    ggg::test_worker_health(&state.http, &worker_url).await
}

#[tauri::command]
pub async fn check_latest_release(state: State<'_, AppState>) -> Result<Value, String> {
    ggg::check_latest_release(&state.http).await
}

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> Result<Option<Value>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    match db::get_kv(&conn, "app_settings")? {
        Some(raw) => serde_json::from_str(&raw).map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    app: AppHandle,
    settings: Value,
) -> Result<Vec<String>, String> {
    if !settings.is_object() {
        return Err("Settings payload must be a JSON object".to_string());
    }
    if let Some(url) = settings.get("workerUrl").and_then(|v| v.as_str()) {
        ggg::validate_worker_url(url)?;
    }

    let raw = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    if raw.len() > MAX_SETTINGS_BYTES {
        return Err("Settings payload exceeds size limit".to_string());
    }

    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_kv(&conn, "app_settings", &raw)?;
    }

    let mut warnings = Vec::new();
    if let Some(hk) = settings.get("hotkeys") {
        if let Ok(cfg) = serde_json::from_value::<overlay::HotkeyConfig>(hk.clone()) {
            warnings = overlay::register_hotkeys(&app, &cfg);
        }
    }

    if let Some(hud) = settings.get("hud") {
        let enabled = hud.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
        let locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
        let x = hud.get("x").and_then(|v| v.as_i64()).map(|v| v as i32);
        let y = hud.get("y").and_then(|v| v.as_i64()).map(|v| v as i32);
        overlay::set_hud_state(&app, enabled, locked, x, y);
    }

    let _ = app.emit("nexus://settings-updated", &settings);
    Ok(warnings)
}

#[tauri::command]
pub fn list_watched_castles(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "watched_castles")
}

#[tauri::command]
pub fn save_watched_castle(
    state: State<'_, AppState>,
    app: AppHandle,
    watch: Value,
) -> Result<(), String> {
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
    let _ = app.emit("nexus://watches-updated", ());
    Ok(())
}

#[tauri::command]
pub fn remove_watched_castle(
    state: State<'_, AppState>,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    validate_record_id(&id)?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_watched_castle(&conn, &id)?;
    }
    let _ = app.emit("nexus://watches-updated", ());
    Ok(())
}

#[tauri::command]
pub fn list_price_alerts(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "price_alerts")
}

#[tauri::command]
pub fn save_price_alert(
    state: State<'_, AppState>,
    app: AppHandle,
    alert: Value,
) -> Result<(), String> {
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
    let _ = app.emit("nexus://price-alerts-updated", ());
    Ok(())
}

#[tauri::command]
pub fn remove_price_alert(
    state: State<'_, AppState>,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    validate_record_id(&id)?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_price_alert(&conn, &id)?;
    }
    let _ = app.emit("nexus://price-alerts-updated", ());
    Ok(())
}

#[tauri::command]
pub fn list_alert_feed(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_json_table(&conn, "alert_feed")
}

#[tauri::command]
pub fn push_alert_notification(
    state: State<'_, AppState>,
    app: AppHandle,
    notification: Value,
    show_toast: bool,
) -> Result<(), String> {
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
    let _ = app.emit("nexus://alert-feed-updated", &notification);
    if show_toast {
        overlay::show_toast_notification(&app, &notification);
    }
    Ok(())
}

#[tauri::command]
pub fn clear_alerts(state: State<'_, AppState>, app: AppHandle) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::clear_alert_feed(&conn)?;
    }
    let _ = app.emit("nexus://alert-feed-updated", Value::Null);
    Ok(())
}

#[tauri::command]
pub fn show_overlay(app: AppHandle, tab: Option<String>) {
    overlay::show_overlay_with_tab(&app, tab.as_deref());
}

#[tauri::command]
pub fn hide_overlay(app: AppHandle) {
    overlay::hide_overlay_window(&app);
}

#[tauri::command]
pub fn toggle_overlay(app: AppHandle) {
    overlay::toggle_overlay_window(&app);
}

#[tauri::command]
pub fn set_hud_visible(app: AppHandle, visible: bool, locked: bool) {
    overlay::set_hud_state(&app, visible, locked, None, None);
}

#[tauri::command]
pub fn save_hud_position(
    state: State<'_, AppState>,
    app: AppHandle,
    x: i32,
    y: i32,
) -> Result<(), String> {
    let safe_x = x.clamp(-3840, 7680);
    let safe_y = y.clamp(-2160, 4320);

    let updated_settings = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let Some(raw) = db::get_kv(&conn, "app_settings")? else {
            return Ok(());
        };
        let mut settings: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        if let Some(hud) = settings.get_mut("hud").and_then(|v| v.as_object_mut()) {
            hud.insert("x".to_string(), Value::from(safe_x));
            hud.insert("y".to_string(), Value::from(safe_y));
        } else {
            return Ok(());
        }
        let serialized = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
        db::set_kv(&conn, "app_settings", &serialized)?;
        settings
    };

    let _ = app.emit("nexus://settings-updated", &updated_settings);
    Ok(())
}

#[tauri::command]
pub fn hide_toast_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("toast") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn focus_main_window(app: AppHandle, tab: Option<String>) {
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
    }
}

// ============================================================
// V2 Commands: Build Planner, Loot Filters, Price Check, Client.txt, OAuth 2.1
// ============================================================

#[tauri::command]
pub fn detect_poe2_paths(
    docs_override: String,
    log_override: String,
) -> Result<poe2_fs::DetectedPoe2Paths, String> {
    poe2_fs::detect_poe2_paths(&docs_override, &log_override)
}

#[tauri::command]
pub fn list_local_builds(docs_override: String) -> Result<Vec<poe2_fs::LocalBuildSummary>, String> {
    poe2_fs::list_local_builds(&docs_override)
}

#[tauri::command]
pub fn read_local_build(docs_override: String, file_name: String) -> Result<String, String> {
    poe2_fs::read_local_build(&docs_override, &file_name)
}

#[tauri::command]
pub fn save_local_build(
    docs_override: String,
    file_name: String,
    json_content: String,
) -> Result<String, String> {
    poe2_fs::save_local_build(&docs_override, &file_name, &json_content)
}

#[tauri::command]
pub fn delete_local_build(docs_override: String, file_name: String) -> Result<(), String> {
    poe2_fs::delete_local_build(&docs_override, &file_name)
}

#[tauri::command]
pub async fn get_poe2_skilltree(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Value, String> {
    skilltree::load_or_fetch_skilltree(&state.http, &state.db, force_refresh).await
}

#[tauri::command]
pub fn list_local_filters(
    docs_override: String,
) -> Result<Vec<poe2_fs::LocalFilterSummary>, String> {
    poe2_fs::list_local_filters(&docs_override)
}

#[tauri::command]
pub fn list_local_filter_sounds(docs_override: String) -> Result<Vec<String>, String> {
    poe2_fs::list_local_filter_sounds(&docs_override)
}

#[tauri::command]
pub fn read_local_filter(docs_override: String, file_name: String) -> Result<String, String> {
    poe2_fs::read_local_filter(&docs_override, &file_name)
}

#[tauri::command]
pub fn save_local_filter(
    docs_override: String,
    file_name: String,
    content: String,
) -> Result<Value, String> {
    poe2_fs::save_local_filter(&docs_override, &file_name, &content)
}

#[tauri::command]
pub fn read_client_log_tail(log_override: String) -> Result<poe2_fs::ClientLogTailPayload, String> {
    poe2_fs::read_client_log_tail(&log_override)
}

#[tauri::command]
pub fn read_client_log_tail_if_changed(
    log_override: String,
    known_size: Option<u64>,
    known_modified_at: Option<String>,
) -> Result<poe2_fs::ClientLogTailPayload, String> {
    poe2_fs::read_client_log_tail_if_changed(
        &log_override,
        known_size,
        known_modified_at.as_deref(),
    )
}

#[tauri::command]
pub fn get_session_state(state: State<'_, AppState>) -> Result<Value, String> {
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
    state: State<'_, AppState>,
    app: AppHandle,
    session_state: Value,
) -> Result<(), String> {
    let serialized = serde_json::to_string(&session_state).map_err(|e| e.to_string())?;
    if serialized.len() > 4096 {
        return Err("Session state payload too large".to_string());
    }
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_kv(&conn, "session_tracker_state", &serialized)?;
    }
    let _ = app.emit("nexus://session-state-updated", &session_state);
    Ok(())
}

#[tauri::command]
pub fn read_clipboard_text() -> Result<String, String> {
    trade2::read_clipboard_text()
}

#[tauri::command]
pub fn copy_clipboard_text(text: String) -> Result<(), String> {
    if text.len() > 4096 {
        return Err("Clipboard text exceeds 4 KB limit".to_string());
    }
    let clean = text.replace('\0', "");
    trade2::write_clipboard_text(&clean)
}

#[tauri::command]
pub fn open_poe_url(url: String) -> Result<(), String> {
    trade2::open_poe_url(&url)
}

#[tauri::command]
pub async fn fetch_trade2_leagues(
    state: State<'_, AppState>,
    worker_url: String,
) -> Result<Value, String> {
    trade2::fetch_trade2_leagues(&state.http, &worker_url).await
}

#[tauri::command]
pub async fn query_trade2_price_check(
    app: AppHandle,
    state: State<'_, AppState>,
    league: String,
    query_payload: Value,
    req_id: Option<String>,
    force_refresh: Option<bool>,
    search_locale: Option<String>,
) -> Result<Value, String> {
    trade2::query_trade2_price_check(
        &app,
        &state.http,
        &state.trade2_cache,
        &state.trade2_req_seq,
        &league,
        query_payload,
        req_id.as_deref(),
        force_refresh.unwrap_or(false),
        search_locale.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn get_trade2_stats(
    state: State<'_, AppState>,
    locale: String,
    force_refresh: bool,
) -> Result<Value, String> {
    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, &locale, force_refresh).await
}

#[tauri::command]
pub fn hide_pricecheck_window(app: AppHandle) {
    overlay::hide_pricecheck_window(&app);
}

#[tauri::command]
pub fn trigger_quick_pricecheck(app: AppHandle, item_text: String) {
    let cursor = trade2::get_cursor_screen_pos();
    overlay::show_pricecheck_popup_at(&app, cursor, item_text);
}

#[tauri::command]
pub fn get_oauth_status(state: State<'_, AppState>) -> Result<oauth::OAuthStatusPayload, String> {
    oauth::get_oauth_status(&state.db)
}

#[tauri::command]
pub async fn start_oauth_login(
    state: State<'_, AppState>,
    client_id: String,
    redirect_port: u16,
) -> Result<oauth::OAuthStatusPayload, String> {
    oauth::start_oauth_login(&state.http, &state.db, &client_id, redirect_port).await
}

#[tauri::command]
pub fn disconnect_oauth(state: State<'_, AppState>) -> Result<(), String> {
    oauth::disconnect_oauth(&state.db)
}

#[tauri::command]
pub async fn fetch_poe_characters(state: State<'_, AppState>) -> Result<Value, String> {
    oauth::fetch_poe_characters(&state.http, &state.db).await
}

#[tauri::command]
pub async fn fetch_poe_character_detail(
    state: State<'_, AppState>,
    character_name: String,
) -> Result<Value, String> {
    oauth::fetch_poe_character_detail(&state.http, &state.db, &character_name).await
}

#[tauri::command]
pub async fn fetch_poe_cloud_filters(state: State<'_, AppState>) -> Result<Value, String> {
    oauth::fetch_poe_cloud_filters(&state.http, &state.db).await
}

#[tauri::command]
pub async fn get_poe2_news(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Value, String> {
    crate::news::load_or_fetch_poe2_news(&state.http, &state.db, force_refresh).await
}

#[tauri::command]
pub async fn install_latest_update(
    app: AppHandle,
    download_url: String,
    expected_sha256: String,
    version: String,
) -> Result<(), String> {
    crate::updater::download_verify_and_launch_update(
        &app,
        &download_url,
        &expected_sha256,
        &version,
    )
    .await
}

#[tauri::command]
pub async fn push_poe_cloud_filter(
    state: State<'_, AppState>,
    filter_name: String,
    description: String,
    filter_text: String,
) -> Result<Value, String> {
    oauth::push_poe_cloud_filter(&state.http, &state.db, &filter_name, &description, &filter_text)
        .await
}
