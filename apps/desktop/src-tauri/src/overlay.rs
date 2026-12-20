use crate::{db, trade2, AppState};
use serde::Deserialize;
use std::str::FromStr;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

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

#[derive(Debug, Clone, Deserialize)]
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

/// Validates that a global shortcut combo is well-formed and includes at least one
/// modifier key (Alt/Ctrl/Shift/Super) so bare gameplay keys cannot be hijacked.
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
    Shortcut::from_str(trimmed)
        .map(|_| ())
        .map_err(|_| format!("Unrecognized shortcut syntax: '{trimmed}'"))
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
    }
}

pub fn hide_overlay_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.hide();
    }
}

pub fn toggle_overlay_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

pub fn set_hud_state(app: &AppHandle, visible: bool, locked: bool, x: Option<i32>, y: Option<i32>) {
    if let Some(win) = app.get_webview_window("hud") {
        if let (Some(px), Some(py)) = (x, y) {
            let safe_x = px.clamp(-3840, 7680);
            let safe_y = py.clamp(-2160, 4320);
            let _ = win.set_position(PhysicalPosition::new(safe_x, safe_y));
        }
        let _ = win.set_ignore_cursor_events(locked);
        if visible {
            let _ = win.show();
        } else {
            let _ = win.hide();
        }
        let _ = app.emit_to(
            "hud",
            "nexus://hud-lock-changed",
            serde_json::json!({ "locked": locked, "visible": visible }),
        );
    }
}

pub fn emit_settings_updated(app: &AppHandle, settings: &serde_json::Value) {
    for label in ["main", "overlay", "hud", "pricecheck"] {
        let _ = app.emit_to(label, "nexus://settings-updated", settings);
    }
    let sound_enabled = settings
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
        if next_visible {
            let _ = win.show();
        } else {
            let _ = win.hide();
        }

        // Persist the toggled HUD visibility in SQLite and notify all windows so TopBar/Settings stay in sync
        if let Some(state) = app.try_state::<AppState>() {
            let mut updated_settings: Option<serde_json::Value> = None;
            let mut locked = false;
            if let Ok(conn) = state.db.lock() {
                let mut settings = db::get_kv(&conn, "app_settings")
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                    .filter(|v| v.is_object())
                    .unwrap_or_else(|| serde_json::json!({ "hud": {} }));
                if !settings.get("hud").map(|v| v.is_object()).unwrap_or(false) {
                    if let Some(obj) = settings.as_object_mut() {
                        obj.insert("hud".to_string(), serde_json::json!({}));
                    }
                }
                if let Some(hud) = settings.get_mut("hud").and_then(|v| v.as_object_mut()) {
                    hud.insert("enabled".to_string(), serde_json::Value::Bool(next_visible));
                    locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
                    if let Ok(serialized) = serde_json::to_string(&settings) {
                        let _ = db::set_kv(&conn, "app_settings", &serialized);
                    }
                    updated_settings = Some(settings);
                }
            }
            let _ = app.emit_to(
                "hud",
                "nexus://hud-lock-changed",
                serde_json::json!({ "locked": locked, "visible": next_visible }),
            );
            if let Some(settings) = updated_settings {
                emit_settings_updated(app, &settings);
            }
        }
    }
}

pub fn show_toast_notification(app: &AppHandle, notification: &serde_json::Value) {
    if let Some(win) = app.get_webview_window("toast") {
        if let Ok(Some(monitor)) = win.primary_monitor() {
            let size = monitor.size();
            let pos = monitor.position();
            let scale = monitor.scale_factor().max(1.0);
            let win_size = win.outer_size().ok().filter(|s| s.width > 0 && s.height > 0);
            let win_w = win_size
                .map(|s| s.width as i32)
                .unwrap_or_else(|| (392.0 * scale).round() as i32);
            let win_h = win_size
                .map(|s| s.height as i32)
                .unwrap_or_else(|| (300.0 * scale).round() as i32);
            let margin_x = (16.0 * scale).round() as i32;
            let margin_y = (48.0 * scale).round() as i32;
            let x = (pos.x + (size.width as i32) - win_w - margin_x).max(pos.x + 8);
            let y = (pos.y + (size.height as i32) - win_h - margin_y).max(pos.y + 8);
            let _ = win.set_position(PhysicalPosition::new(x, y));
        }
        let _ = win.set_ignore_cursor_events(true);
        let _ = win.show();
        let _ = app.emit_to("toast", "nexus://toast", notification);
    }
}

pub fn hide_pricecheck_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("pricecheck") {
        let _ = win.hide();
    }
}

/// Show compact 456x580 Quick Price Check popup right beside cursor, clamped inside active monitor (DPI-aware).
pub fn show_pricecheck_popup_at(app: &AppHandle, cursor: Option<(i32, i32)>, clip_text: String) {
    if let Some(win) = app.get_webview_window("pricecheck") {
        let (cx, cy) = cursor.unwrap_or((640, 360));

        // Locate the monitor containing the cursor (or fallback to primary monitor) so DPI offsets scale accurately
        let monitors = win.available_monitors().unwrap_or_default();
        let chosen = monitors
            .into_iter()
            .find(|m| {
                let p = m.position();
                let s = m.size();
                cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
            })
            .or_else(|| win.primary_monitor().ok().flatten());

        let scale = chosen
            .as_ref()
            .map(|m| m.scale_factor().max(1.0))
            .unwrap_or(1.0);
        let pop_size = win.outer_size().ok().filter(|s| s.width > 0 && s.height > 0);
        let pop_w = pop_size
            .map(|s| s.width as i32)
            .unwrap_or_else(|| (456.0 * scale).round() as i32);
        let pop_h = pop_size
            .map(|s| s.height as i32)
            .unwrap_or_else(|| (580.0 * scale).round() as i32);
        let off_x = (22.0 * scale).round() as i32;
        let off_y = (48.0 * scale).round() as i32;
        let margin = (12.0 * scale).round() as i32;
        let taskbar_margin = (48.0 * scale).round() as i32;

        let mut target_x = cx + off_x;
        let mut target_y = cy - off_y;

        if let Some(mon) = chosen {
            let p = mon.position();
            let s = mon.size();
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
        let nonce = chrono::Utc::now().timestamp_millis();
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

/// Registers all configured global hotkeys and returns any validation/OS conflict warnings.
pub fn register_hotkeys(app: &AppHandle, cfg: &HotkeyConfig) -> Vec<String> {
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
    if let Err(e) = bind_one(app, &cfg.price_check, |handle| {
        let h = handle.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(Some(clip)) = trade2::capture_poe2_item_clipboard().await {
                let cursor = trade2::get_cursor_screen_pos();
                show_pricecheck_popup_at(&h, cursor, clip.clone());
                let _ = h.emit_to("main", "nexus://price-check-clipboard", &clip);
                let _ = h.emit_to("overlay", "nexus://price-check-clipboard", clip);
            }
        });
    }) {
        warnings.push(format!("priceCheck: {e}"));
    }

    warnings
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

        for bad in ["W", "Escape", "Space", "F1", "A+B", "Alt+"] {
            assert!(
                validate_hotkey_combo(bad).is_err(),
                "Expected hotkey to be rejected: {bad}"
            );
        }
    }
}
