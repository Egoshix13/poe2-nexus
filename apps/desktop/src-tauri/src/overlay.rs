use crate::{db, trade2, AppState};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static PRICECHECK_NONCE: AtomicU64 = AtomicU64::new(1);

const ALLOWED_OVERLAY_TABS: &[&str] = &[
    "war-map",
    "alva",
    "price-check",
    "session",
    "news",
    "tools",
    "build-planner",
    "loot-filters",
    "alerts",
    "oauth-profile",
    "settings",
];

fn default_price_check_hotkey() -> String {
    "Ctrl+E".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotkeyConfig {
    #[serde(rename = "toggleOverlay")]
    pub toggle_overlay: String,
    #[serde(rename = "openWarMap")]
    pub open_war_map: String,
    #[serde(rename = "openAlva")]
    pub open_alva: String,
    #[serde(rename = "toggleHud")]
    pub toggle_hud: String,
    #[serde(rename = "priceCheck", default = "default_price_check_hotkey")]
    pub price_check: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            toggle_overlay: "Alt+Shift+N".to_string(),
            open_war_map: "Alt+W".to_string(),
            open_alva: "Alt+E".to_string(),
            toggle_hud: "Alt+H".to_string(),
            price_check: default_price_check_hotkey(),
        }
    }
}

/// Returns the complete baseline AppSettings JSON object (1:1 parity with
/// `packages/shared/src/types.ts:DEFAULT_SETTINGS`) so every `nexus://settings-updated`
/// event (including early `Alt+H` or HUD drag on first launch) is always complete and never drifts.
pub fn default_app_settings_json() -> Value {
    serde_json::json!({
        "locale": "en",
        "defaultWarLeague": "Conquerors of Wraeclast",
        "defaultAlvaLeague": "Conquerors of Wraeclast",
        "defaultCurrencyRef": "divine",
        "workerUrl": crate::DEFAULT_WORKER_URL,
        "soundEnabled": true,
        "toastsEnabled": true,
        "autoCheckUpdates": true,
        "minimizeToTray": true,
        "priceCheckOnlyInGame": true,
        "poe2DocsPath": "",
        "clientLogPath": "",
        "pob2InstallDir": "",
        "pob2BuildsPath": "",
        "respectHalfRateLimit": true,
        "tradeStatsLocales": ["en", "fr"],
        "upgradeBudgetDivine": 2,
        "oauthClientId": "",
        "oauthRedirectPort": 48291,
        "hotkeys": {
            "toggleOverlay": "Alt+Shift+N",
            "openWarMap": "Alt+W",
            "openAlva": "Alt+E",
            "toggleHud": "Alt+H",
            "priceCheck": "Ctrl+E"
        },
        "hud": {
            "enabled": false,
            "locked": false,
            "opacity": 0.9,
            "x": 24,
            "y": 24,
            "showFactions": true,
            "showAlerts": true,
            "showWatchedCount": true,
            "showSessionTimer": true
        }
    })
}

/// Recursively merges a partial settings object onto `default_app_settings_json()` so every
/// persisted and emitted settings payload has all required nested keys (`hotkeys`, `hud`, etc.).
pub fn merge_with_default_settings(partial: Value) -> Value {
    fn merge_obj(base: &mut serde_json::Map<String, Value>, patch: serde_json::Map<String, Value>) {
        for (k, v) in patch {
            match (base.get_mut(&k), v) {
                (Some(Value::Object(base_map)), Value::Object(patch_map)) => {
                    merge_obj(base_map, patch_map);
                }
                (_, val) => {
                    base.insert(k, val);
                }
            }
        }
    }
    let mut full = default_app_settings_json();
    if let (Some(base_map), Value::Object(patch_map)) = (full.as_object_mut(), partial) {
        merge_obj(base_map, patch_map);
    }
    full
}

/// Applies Win32 `WS_EX_NOACTIVATE` so passive overlay windows (`hud`, `toast`) NEVER steal
/// keyboard focus from Path of Exile 2 when shown or updated mid-map.
pub fn apply_no_activate_style(win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, SetWindowLongW, GWL_EXSTYLE, WS_EX_NOACTIVATE,
        };
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let raw_hwnd = hwnd.0;
                let style = GetWindowLongW(raw_hwnd, GWL_EXSTYLE);
                if (style as u32 & WS_EX_NOACTIVATE) == 0 {
                    SetWindowLongW(raw_hwnd, GWL_EXSTYLE, (style as u32 | WS_EX_NOACTIVATE) as i32);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = win;
    }
}

/// Shows a window without activating or stealing OS focus on Windows (`SW_SHOWNOACTIVATE`).
fn show_window_no_activate(win: &WebviewWindow) {
    apply_no_activate_style(win);
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                ShowWindow(hwnd.0, SW_SHOWNOACTIVATE);
            }
            return;
        }
    }
    let _ = win.show();
}

/// Emits Contract A `nexus://overlay-visibility` strictly to `["overlay", "hud"]`.
pub fn emit_overlay_visibility(app: &AppHandle, label: &str, visible: bool) {
    let payload = serde_json::json!({ "label": label, "visible": visible });
    for target in ["overlay", "hud"] {
        let _ = app.emit_to(target, "nexus://overlay-visibility", &payload);
    }
}

/// Validates that a global shortcut combo is well-formed, includes at least one modifier key,
/// and does NOT collide with essential OS/PoE2 clipboard or window shortcuts (preventing self-bricking).
pub fn validate_hotkey_combo(combo: &str) -> Result<(), String> {
    let trimmed = combo.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed.len() > 48 {
        return Err(format!("Shortcut too long: '{trimmed}'"));
    }
    let parts: Vec<String> = trimmed
        .split('+')
        .map(|p| p.trim().to_ascii_lowercase())
        .filter(|p| !p.is_empty())
        .collect();
    if parts.len() < 2 {
        return Err(format!(
            "Shortcut '{trimmed}' must include a modifier (Alt/Ctrl/Shift/Super) + key"
        ));
    }
    let has_modifier = parts[..parts.len() - 1].iter().any(|p| {
        matches!(
            p.as_str(),
            "alt" | "ctrl" | "control" | "shift" | "super" | "cmd" | "command" | "meta"
        )
    });
    if !has_modifier {
        return Err(format!(
            "Shortcut '{trimmed}' must include at least one modifier key"
        ));
    }

    // Block self-bricking / system-critical combos (`Ctrl+C`, `Ctrl+Alt+C`, `Ctrl+V`, `Alt+F4`, `Alt+Tab`)
    let mut mods: Vec<&str> = parts[..parts.len() - 1]
        .iter()
        .map(|m| match m.as_str() {
            "control" => "ctrl",
            "command" | "cmd" | "meta" => "super",
            other => other,
        })
        .collect();
    mods.sort_unstable();
    mods.dedup();
    let key = parts[parts.len() - 1].as_str();
    let is_reserved = matches!(
        (mods.as_slice(), key),
        (["ctrl"], "c" | "v" | "x" | "z" | "a")
            | (["alt", "ctrl"], "c" | "delete" | "del")
            | (["alt"], "f4" | "tab" | "escape" | "esc")
    );
    if is_reserved {
        return Err(format!(
            "Shortcut '{trimmed}' is reserved by Windows or PoE2 item copying"
        ));
    }

    Shortcut::from_str(trimmed)
        .map(|_| ())
        .map_err(|_| format!("Unrecognized shortcut syntax: '{trimmed}'"))
}

fn normalize_hotkey_signature(combo: &str) -> Option<String> {
    let trimmed = combo.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parts: Vec<String> = trimmed
        .split('+')
        .map(|p| p.trim().to_ascii_lowercase())
        .filter(|p| !p.is_empty())
        .collect();
    if parts.len() < 2 {
        return None;
    }
    let mut mods: Vec<&str> = parts[..parts.len() - 1]
        .iter()
        .map(|m| match m.as_str() {
            "control" => "ctrl",
            "command" | "cmd" | "meta" => "super",
            other => other,
        })
        .collect();
    mods.sort_unstable();
    mods.dedup();
    let key = match parts[parts.len() - 1].as_str() {
        "esc" => "escape",
        "del" => "delete",
        other => other,
    };
    Some(format!("{}+{key}", mods.join("+")))
}

pub fn validate_hotkey_config(cfg: &HotkeyConfig) -> Result<(), String> {
    let mut seen: std::collections::HashMap<String, &'static str> = std::collections::HashMap::new();
    for (name, val) in [
        ("toggleOverlay", &cfg.toggle_overlay),
        ("openWarMap", &cfg.open_war_map),
        ("openAlva", &cfg.open_alva),
        ("toggleHud", &cfg.toggle_hud),
        ("priceCheck", &cfg.price_check),
    ] {
        validate_hotkey_combo(val).map_err(|e| format!("{name}: {e}"))?;
        if let Some(sig) = normalize_hotkey_signature(val) {
            if let Some(prev_name) = seen.insert(sig, name) {
                return Err(format!(
                    "Duplicate shortcut '{}' assigned to both {prev_name} and {name}",
                    val.trim()
                ));
            }
        }
    }
    Ok(())
}

/// Ensures saved HUD coordinates land inside a currently connected monitor (prevents stranding
/// the Mini-HUD off-screen when a user unplugs a secondary display!).
pub fn clamp_hud_position_to_monitors(win: &WebviewWindow, x: i32, y: i32) -> (i32, i32) {
    let monitors = win.available_monitors().unwrap_or_default();
    let hud_w = win
        .outer_size()
        .ok()
        .filter(|s| s.width > 0)
        .map(|s| s.width as i32)
        .unwrap_or(424);
    let hud_h = win
        .outer_size()
        .ok()
        .filter(|s| s.height > 0)
        .map(|s| s.height as i32)
        .unwrap_or(196);

    let on_any_monitor = monitors.iter().any(|m| {
        let p = m.position();
        let s = m.size();
        let mx2 = p.x + s.width as i32;
        let my2 = p.y + s.height as i32;
        // Require at least 80x40 visible inside the monitor bounds
        x + hud_w > p.x + 80 && x < mx2 - 80 && y + hud_h > p.y + 40 && y < my2 - 40
    });

    if on_any_monitor {
        return (x, y);
    }

    if let Some(primary) = win
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| monitors.into_iter().next())
    {
        let p = primary.position();
        let s = primary.size();
        let max_x = (p.x + s.width as i32 - hud_w - 16).max(p.x + 16);
        let max_y = (p.y + s.height as i32 - hud_h - 48).max(p.y + 16);
        return (
            x.clamp(p.x + 16, max_x),
            y.clamp(p.y + 16, max_y),
        );
    }

    (x.clamp(16, 1400), y.clamp(16, 800))
}

pub fn show_overlay_with_tab(app: &AppHandle, tab: Option<&str>) {
    if let Some(win) = app.get_webview_window("overlay") {
        if let Some(t) = tab {
            if ALLOWED_OVERLAY_TABS.contains(&t) {
                let _ = app.emit_to("overlay", "nexus://overlay-tab", t);
            }
        }
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        emit_overlay_visibility(app, "overlay", true);
    }
}

pub fn hide_overlay_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.hide();
        emit_overlay_visibility(app, "overlay", false);
    }
}

pub fn toggle_overlay_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
            emit_overlay_visibility(app, "overlay", false);
        } else {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
            emit_overlay_visibility(app, "overlay", true);
        }
    }
}

pub fn set_hud_state(app: &AppHandle, visible: bool, locked: bool, x: Option<i32>, y: Option<i32>) {
    if let Some(win) = app.get_webview_window("hud") {
        if let (Some(px), Some(py)) = (x, y) {
            let (safe_x, safe_y) = clamp_hud_position_to_monitors(&win, px, py);
            let _ = win.set_position(PhysicalPosition::new(safe_x, safe_y));
        }
        let _ = win.set_ignore_cursor_events(locked);
        if visible {
            show_window_no_activate(&win);
        } else {
            let _ = win.hide();
        }
        let _ = app.emit_to(
            "hud",
            "nexus://hud-lock-changed",
            serde_json::json!({ "locked": locked, "visible": visible }),
        );
        emit_overlay_visibility(app, "hud", visible);
    }
}

pub fn emit_settings_updated(app: &AppHandle, settings: &Value) {
    let full = merge_with_default_settings(settings.clone());
    for label in ["main", "overlay", "hud", "pricecheck"] {
        let _ = app.emit_to(label, "nexus://settings-updated", &full);
    }
    let sound_enabled = full
        .get("soundEnabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let _ = app.emit_to(
        "toast",
        "nexus://settings-updated",
        serde_json::json!({ "soundEnabled": sound_enabled }),
    );
}

pub fn toggle_hud_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("hud") {
        let was_visible = win.is_visible().unwrap_or(false);
        let next_visible = !was_visible;

        let mut updated_settings: Option<Value> = None;
        let mut locked = false;
        let mut saved_pos: Option<(i32, i32)> = None;

        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(conn) = state.db.lock() {
                let raw_val = db::get_kv(&conn, "app_settings")
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                    .filter(|v| v.is_object())
                    .unwrap_or_else(|| serde_json::json!({}));
                let mut settings = merge_with_default_settings(raw_val);
                if let Some(hud) = settings.get_mut("hud").and_then(|v| v.as_object_mut()) {
                    hud.insert("enabled".to_string(), Value::Bool(next_visible));
                    locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
                    if let (Some(hx), Some(hy)) = (
                        hud.get("x").and_then(|v| v.as_i64()),
                        hud.get("y").and_then(|v| v.as_i64()),
                    ) {
                        saved_pos = Some((hx as i32, hy as i32));
                    }
                    if let Ok(serialized) = serde_json::to_string(&settings) {
                        let _ = db::set_kv(&conn, "app_settings", &serialized);
                    }
                    updated_settings = Some(settings);
                }
            }
        }

        if let Some((px, py)) = saved_pos {
            let (safe_x, safe_y) = clamp_hud_position_to_monitors(&win, px, py);
            let _ = win.set_position(PhysicalPosition::new(safe_x, safe_y));
        }
        // Always reapply click-through state and show without stealing focus from PoE2!
        let _ = win.set_ignore_cursor_events(locked);
        if next_visible {
            show_window_no_activate(&win);
        } else {
            let _ = win.hide();
        }

        let _ = app.emit_to(
            "hud",
            "nexus://hud-lock-changed",
            serde_json::json!({ "locked": locked, "visible": next_visible }),
        );
        emit_overlay_visibility(app, "hud", next_visible);
        if let Some(settings) = updated_settings {
            emit_settings_updated(app, &settings);
        }
    }
}

pub fn show_toast_notification(app: &AppHandle, notification: &Value) {
    if let Some(win) = app.get_webview_window("toast") {
        // Position Toast on the exact monitor where PoE2 is running (falling back to primary monitor)
        let monitors = win.available_monitors().unwrap_or_default();
        let target_mon = trade2::get_poe2_window_rect()
            .and_then(|(l, t, r, b)| {
                let cx = (l + r) / 2;
                let cy = (t + b) / 2;
                monitors.into_iter().find(|m| {
                    let p = m.position();
                    let s = m.size();
                    cx >= p.x
                        && cx < p.x + s.width as i32
                        && cy >= p.y
                        && cy < p.y + s.height as i32
                })
            })
            .or_else(|| win.primary_monitor().ok().flatten());

        if let Some(monitor) = target_mon {
            let size = monitor.size();
            let pos = monitor.position();
            let scale = monitor.scale_factor().max(1.0);
            let win_w = (380.0 * scale).round() as i32;
            let win_h = (300.0 * scale).round() as i32;
            let margin_x = (16.0 * scale).round() as i32;
            let margin_y = (48.0 * scale).round() as i32;
            let x = (pos.x + (size.width as i32) - win_w - margin_x).max(pos.x + 8);
            let y = (pos.y + (size.height as i32) - win_h - margin_y).max(pos.y + 8);
            let _ = win.set_position(PhysicalPosition::new(x, y));
        }
        let _ = win.set_ignore_cursor_events(true);
        show_window_no_activate(&win);
        let _ = app.emit_to("toast", "nexus://toast", notification);
    }
    if app.get_webview_window("hud").is_some() {
        let _ = app.emit_to("hud", "nexus://toast", notification);
    }
}

pub fn hide_pricecheck_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("pricecheck") {
        let _ = win.hide();
    }
}

/// Show compact Quick Price Check popup right beside cursor, clamped accurately inside the target
/// monitor even across mixed-DPI multi-monitor setups.
pub fn show_pricecheck_popup_at(app: &AppHandle, cursor: Option<(i32, i32)>, clip_text: String) {
    if let Some(win) = app.get_webview_window("pricecheck") {
        let (cx, cy) = cursor.unwrap_or((640, 360));

        // Locate the monitor containing the cursor (or fallback to primary monitor)
        let monitors = win.available_monitors().unwrap_or_default();
        let chosen = monitors
            .into_iter()
            .find(|m| {
                let p = m.position();
                let s = m.size();
                cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
            })
            .or_else(|| win.primary_monitor().ok().flatten());

        let target_scale = chosen
            .as_ref()
            .map(|m| m.scale_factor().max(1.0))
            .unwrap_or(1.0);
        // Convert existing physical window size to logical size on its *current* monitor,
        // then project to target monitor's DPI so moving 100% -> 150% never clips off-screen!
        let cur_scale = win.scale_factor().unwrap_or(target_scale).max(1.0);
        let (logical_w, logical_h) = win
            .outer_size()
            .ok()
            .filter(|s| s.width > 0 && s.height > 0)
            .map(|s| (s.width as f64 / cur_scale, s.height as f64 / cur_scale))
            .unwrap_or((480.0, 780.0));
        let pop_w = (logical_w * target_scale).round() as i32;
        let mut pop_h = (logical_h * target_scale).round() as i32;
        let off_x = (22.0 * target_scale).round() as i32;
        let off_y = (64.0 * target_scale).round() as i32;
        let margin = (12.0 * target_scale).round() as i32;
        let taskbar_margin = (48.0 * target_scale).round() as i32;

        let mut target_x = cx + off_x;
        let mut target_y = cy - off_y;

        if let Some(mon) = chosen {
            let p = mon.position();
            let s = mon.size();
            let avail_h = (s.height as i32 - taskbar_margin - margin).max(420);
            if pop_h > avail_h {
                pop_h = avail_h;
                let _ = win.set_size(tauri::PhysicalSize::new(pop_w.max(360) as u32, pop_h as u32));
            }
            let max_x = p.x + (s.width as i32) - pop_w - margin;
            let max_y = p.y + (s.height as i32) - pop_h - taskbar_margin;
            if target_x > max_x {
                // Flip to left side of cursor if near right screen edge
                target_x = (cx - pop_w - off_x).max(p.x + margin);
            }
            target_x = target_x.clamp(p.x + margin, max_x.max(p.x + margin));
            target_y = target_y.clamp(p.y + margin, max_y.max(p.y + margin));
        }

        // Emit payload BEFORE showing window so JS starts parsing & firing Trade2 IPC
        // in parallel with Windows DWM rendering the popup frame!
        let nonce = PRICECHECK_NONCE.fetch_add(1, Ordering::Relaxed);
        let _ = app.emit_to(
            "pricecheck",
            "nexus://quick-price-check",
            serde_json::json!({ "text": clip_text, "nonce": nonce }),
        );

        let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

/// Registers configured global hotkeys. When `price_check_only_in_game` is enabled and PoE2 is closed,
/// skips binding `priceCheck` (e.g. `Ctrl+E`) so browsers/IDEs keep their native `Ctrl+E` shortcut!
pub fn register_hotkeys_with_game_state(
    app: &AppHandle,
    cfg: &HotkeyConfig,
    price_check_only_in_game: bool,
    poe2_running: bool,
) -> Vec<String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut warnings = Vec::new();

    if let Err(e) = bind_one(app, &cfg.toggle_overlay, |handle| {
        toggle_overlay_window(handle);
    }) {
        warnings.push(format!("toggleOverlay: {e}"));
    }
    if let Err(e) = bind_one(app, &cfg.open_war_map, |handle| {
        show_overlay_with_tab(handle, Some("war-map"));
    }) {
        warnings.push(format!("openWarMap: {e}"));
    }
    if let Err(e) = bind_one(app, &cfg.open_alva, |handle| {
        show_overlay_with_tab(handle, Some("alva"));
    }) {
        warnings.push(format!("openAlva: {e}"));
    }
    if let Err(e) = bind_one(app, &cfg.toggle_hud, |handle| {
        toggle_hud_window(handle);
    }) {
        warnings.push(format!("toggleHud: {e}"));
    }

    if !price_check_only_in_game || poe2_running {
        let pc_combo = cfg.price_check.clone();
        if let Err(e) = bind_price_check_shortcut(app, &pc_combo) {
            warnings.push(format!("priceCheck: {e}"));
        }
    }

    warnings
}

fn bind_price_check_shortcut(app: &AppHandle, combo: &str) -> Result<(), String> {
    let hotkey_trimmed = combo.trim();
    let hotkey_owned = hotkey_trimmed.to_string();
    bind_one(app, hotkey_trimmed, move |handle| {
        let h = handle.clone();
        let hk = hotkey_owned.clone();
        tauri::async_runtime::spawn(async move {
            match trade2::capture_poe2_item_clipboard_for_hotkey(&hk).await {
                Ok(trade2::ClipboardCaptureOutcome::Captured(clip)) => {
                    let cursor = trade2::get_cursor_screen_pos();
                    show_pricecheck_popup_at(&h, cursor, clip.clone());
                    let _ = h.emit_to("main", "nexus://price-check-clipboard", &clip);
                    let _ = h.emit_to("overlay", "nexus://price-check-clipboard", clip);
                }
                Ok(trade2::ClipboardCaptureOutcome::NonTextSkipped) => {
                    show_toast_notification(
                        &h,
                        &serde_json::json!({
                            "id": format!("clip-skip-{}", PRICECHECK_NONCE.fetch_add(1, Ordering::Relaxed)),
                            "kind": "info",
                            "severity": "info",
                            "title": "Price Check paused to protect clipboard",
                            "message": "Your clipboard contains an image/file. Copy text or clear clipboard to use in-game Price Check.",
                            "timestamp": db::now_rfc3339_utc()
                        }),
                    );
                }
                _ => {}
            }
        });
    })
}

/// Dynamically registers or unregisters ONLY the `priceCheck` global shortcut when PoE2 launches
/// or closes while `priceCheckOnlyInGame` is enabled (never interrupts other hotkeys!).
pub fn sync_price_check_hotkey_for_game_state(app: &AppHandle, poe2_running: bool) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let (combo, only_in_game) = {
        let guard = state
            .hotkey_state
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        (guard.0.price_check.clone(), guard.1)
    };
    if !only_in_game || combo.trim().is_empty() {
        return;
    }
    let Ok(sc) = Shortcut::from_str(combo.trim()) else {
        return;
    };
    let gs = app.global_shortcut();
    if poe2_running {
        if !gs.is_registered(sc) {
            let _ = bind_price_check_shortcut(app, &combo);
        }
    } else if gs.is_registered(sc) {
        let _ = gs.unregister(sc);
    }
}

fn bind_one<F>(app: &AppHandle, combo: &str, action: F) -> Result<(), String>
where
    F: Fn(&AppHandle) + Send + Sync + 'static,
{
    let trimmed = combo.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    validate_hotkey_combo(trimmed)?;
    let shortcut = Shortcut::from_str(trimmed)
        .map_err(|_| format!("Invalid shortcut syntax: '{trimmed}'"))?;
    let gs = app.global_shortcut();
    gs.on_shortcut(shortcut, move |handle, _sc, event| {
        if event.state() == ShortcutState::Pressed {
            action(handle);
        }
    })
    .map_err(|e| format!("Could not bind '{trimmed}' ({e})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hotkey_modifier_guard() {
        assert!(validate_hotkey_combo("").is_ok());
        assert!(validate_hotkey_combo("Alt+W").is_ok());
        assert!(validate_hotkey_combo("Alt+Shift+N").is_ok());
        assert!(validate_hotkey_combo("Ctrl+Alt+H").is_ok());
        assert!(validate_hotkey_combo("Ctrl+E").is_ok());

        for bad in [
            "W",
            "Escape",
            "Space",
            "F1",
            "A+B",
            "Alt+",
            "Ctrl+C",
            "Ctrl+Alt+C",
            "Alt+Ctrl+C",
            "Ctrl+V",
            "Ctrl+X",
            "Alt+F4",
            "Alt+Tab",
        ] {
            assert!(
                validate_hotkey_combo(bad).is_err(),
                "Expected hotkey to be rejected: {bad}"
            );
        }

        // Duplicate hotkey rejection across slots (including modifier order / alias normalization)
        assert!(validate_hotkey_config(&HotkeyConfig::default()).is_ok());
        let dup = HotkeyConfig {
            price_check: "alt+w".to_string(),
            ..Default::default()
        };
        let err = validate_hotkey_config(&dup).unwrap_err();
        assert!(err.contains("Duplicate shortcut"), "got: {err}");

        let alias_dup = HotkeyConfig {
            toggle_overlay: "Ctrl+Alt+H".to_string(),
            price_check: "alt+control+h".to_string(),
            ..Default::default()
        };
        assert!(validate_hotkey_config(&alias_dup).is_err());

        // Multiple empty (disabled) shortcuts are allowed and must not collide
        let disabled = HotkeyConfig {
            open_war_map: String::new(),
            open_alva: String::new(),
            ..Default::default()
        };
        assert!(validate_hotkey_config(&disabled).is_ok());
    }

    #[test]
    fn default_app_settings_matches_shared_schema_exactly() {
        let defaults = default_app_settings_json();
        let top = defaults.as_object().expect("top-level settings must be object");
        let mut top_keys: Vec<&str> = top.keys().map(String::as_str).collect();
        top_keys.sort_unstable();
        let mut expected_top = vec![
            "autoCheckUpdates",
            "clientLogPath",
            "defaultAlvaLeague",
            "defaultCurrencyRef",
            "defaultWarLeague",
            "hotkeys",
            "hud",
            "locale",
            "minimizeToTray",
            "oauthClientId",
            "oauthRedirectPort",
            "pob2BuildsPath",
            "pob2InstallDir",
            "poe2DocsPath",
            "priceCheckOnlyInGame",
            "respectHalfRateLimit",
            "soundEnabled",
            "toastsEnabled",
            "tradeStatsLocales",
            "upgradeBudgetDivine",
            "workerUrl",
        ];
        expected_top.sort_unstable();
        assert_eq!(top_keys, expected_top);

        let hk = defaults["hotkeys"].as_object().expect("hotkeys must be object");
        let mut hk_keys: Vec<&str> = hk.keys().map(String::as_str).collect();
        hk_keys.sort_unstable();
        assert_eq!(
            hk_keys,
            vec!["openAlva", "openWarMap", "priceCheck", "toggleHud", "toggleOverlay"]
        );

        let hud = defaults["hud"].as_object().expect("hud must be object");
        let mut hud_keys: Vec<&str> = hud.keys().map(String::as_str).collect();
        hud_keys.sort_unstable();
        assert_eq!(
            hud_keys,
            vec![
                "enabled",
                "locked",
                "opacity",
                "showAlerts",
                "showFactions",
                "showSessionTimer",
                "showWatchedCount",
                "x",
                "y",
            ]
        );

        assert_eq!(defaults["locale"], "en");
        assert_eq!(defaults["defaultCurrencyRef"], "divine");
        assert_eq!(defaults["tradeStatsLocales"], serde_json::json!(["en", "fr"]));
        assert_eq!(defaults["upgradeBudgetDivine"], 2);
        assert_eq!(defaults["oauthRedirectPort"], 48291);
        assert_eq!(defaults["hud"]["opacity"], 0.9);
        assert_eq!(defaults["hud"]["x"], 24);
        assert_eq!(defaults["hud"]["y"], 24);
    }

    #[test]
    fn merge_with_default_settings_preserves_partial_overrides_and_fills_required_keys() {
        let merged = merge_with_default_settings(serde_json::json!({
            "locale": "fr",
            "hud": { "enabled": true }
        }));
        assert_eq!(merged["locale"], "fr");
        assert_eq!(merged["hud"]["enabled"], true);
        assert_eq!(merged["hud"]["locked"], false);
        assert_eq!(merged["hud"]["opacity"], 0.9);
        assert_eq!(merged["hud"]["showAlerts"], true);
        assert_eq!(merged["hud"]["showWatchedCount"], true);
        assert_eq!(merged["hotkeys"]["priceCheck"], "Ctrl+E");
        assert_eq!(merged["minimizeToTray"], true);
        assert_eq!(merged["priceCheckOnlyInGame"], true);
        assert!(merged.get("language").is_none());
        assert!(merged["hud"].get("showDivRates").is_none());
    }
}
