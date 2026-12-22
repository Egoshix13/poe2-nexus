mod alva;
mod commands;
mod db;
mod ggg;
mod news;
mod oauth;
mod overlay;
mod pob2;
mod poe2_fs;
mod skilltree;
mod trade2;
mod updater;

use reqwest::Client;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

const DEFAULT_WORKER_URL: &str = "https://poe2-nexus-worker.voltautonome.workers.dev";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Poe2GameStatusSnapshot {
    pub running: bool,
    pub closed_at: Option<String>,
    pub changed_at: String,
    pub seq: u64,
}

pub struct Poe2GameState {
    pub running: bool,
    pub last_closed_at: Option<String>,
    pub changed_at: String,
    pub seq: u64,
}

impl Poe2GameState {
    pub fn new(initial_running: bool) -> Self {
        Self::new_at(initial_running, db::now_rfc3339_utc())
    }

    pub fn new_at(initial_running: bool, initial_iso: String) -> Self {
        Self {
            running: initial_running,
            last_closed_at: None,
            changed_at: initial_iso,
            seq: 1,
        }
    }

    /// Updates the tracked PoE2 window presence and returns `true` if `running` transitioned.
    pub fn apply_sample(&mut self, now_running: bool, now_iso: impl FnOnce() -> String) -> bool {
        if self.running == now_running {
            return false;
        }
        let ts = now_iso();
        self.running = now_running;
        self.seq = self.seq.saturating_add(1);
        self.changed_at = ts.clone();
        self.last_closed_at = if now_running { None } else { Some(ts) };
        true
    }

    pub fn snapshot(&self) -> Poe2GameStatusSnapshot {
        Poe2GameStatusSnapshot {
            running: self.running,
            closed_at: self.last_closed_at.clone(),
            changed_at: self.changed_at.clone(),
            seq: self.seq,
        }
    }
}

pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub http: Client,
    pub trade2_cache: Mutex<trade2::Trade2QueryCache>,
    pub trade2_budget: Mutex<trade2::Trade2RateBudget>,
    pub trade2_req_seqs: Mutex<HashMap<String, Arc<AtomicU64>>>,
    pub pob2_busy: Arc<AtomicBool>,
    pub poe2_game: Mutex<Poe2GameState>,
    pub hotkey_state: Mutex<(overlay::HotkeyConfig, bool)>,
    pub client_log_path: Mutex<String>,
    pub poe2_docs_path: Mutex<String>,
    pub main_visible: AtomicBool,
    pub client_log_drain_needed: AtomicBool,
}

/// Emits `nexus://overlay-visibility` (`{ label: "main", visible }`) strictly to `"main"`
/// on visibility transitions only (tray hide/show, minimize/restore) so normal resizes never spam.
pub fn set_main_visibility(app: &tauri::AppHandle, visible: bool) {
    if let Some(state) = app.try_state::<AppState>() {
        let prev = state.main_visible.swap(visible, Ordering::SeqCst);
        if prev != visible {
            let payload = serde_json::json!({ "label": "main", "visible": visible });
            let _ = app.emit_to("main", "nexus://overlay-visibility", &payload);
        }
    }
}

/// Samples PoE2 window presence INSIDE `state.poe2_game` mutex (eliminating TOCTOU/out-of-order
/// transitions between concurrent IPC reads and the 2.5s watcher!), emits Contract A
/// `{ running, closedAt, changedAt, seq }` via `emit_to(["main", "overlay", "hud"])` on change,
/// and dynamically syncs the `priceCheck` global hotkey when `priceCheckOnlyInGame` is enabled.
pub fn sync_poe2_game_status(
    app: &tauri::AppHandle,
    state: &AppState,
) -> Poe2GameStatusSnapshot {
    let (changed, snapshot) = {
        let mut guard = match state.poe2_game.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        let now_running = trade2::is_poe2_game_running();
        let transitioned = guard.apply_sample(now_running, db::now_rfc3339_utc);
        (transitioned, guard.snapshot())
    };

    if changed {
        if !snapshot.running {
            // Schedule ONE immediate final Client.txt delta drain before the watcher pauses
            state.client_log_drain_needed.store(true, Ordering::SeqCst);
        }
        overlay::sync_price_check_hotkey_for_game_state(app, snapshot.running);
        for label in ["main", "overlay", "hud"] {
            let _ = app.emit_to(label, "nexus://poe2-game-status", &snapshot);
        }
    }

    snapshot
}

pub fn run_pob2_headless_worker(args: &[String]) -> i32 {
    pob2::run_pob2_headless_worker(args)
}

#[cfg(target_os = "windows")]
struct SingleInstanceGuard(windows_sys::Win32::Foundation::HANDLE);

#[cfg(target_os = "windows")]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(self.0);
            }
        }
    }
}

/// Acquires a per-session Win32 Named Mutex (`Local\PoE2Nexus_SingleInstance_v1`).
/// If another PoE2 Nexus instance is already running, restores & focuses its main window
/// and returns `None` so this duplicate launch exits cleanly without fighting over SQLite/hotkeys.
#[cfg(target_os = "windows")]
fn acquire_single_instance_or_focus_existing() -> Option<SingleInstanceGuard> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };

    let name: Vec<u16> = OsStr::new(r"Local\PoE2Nexus_SingleInstance_v1")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if handle.is_null() {
        // Fail open if OS refuses mutex creation rather than blocking startup
        return Some(SingleInstanceGuard(std::ptr::null_mut()));
    }
    let last_err = unsafe { GetLastError() };
    if last_err == ERROR_ALREADY_EXISTS {
        unsafe {
            CloseHandle(handle);
            let title: Vec<u16> = OsStr::new("PoE2 Nexus — Command Center")
                .encode_wide()
                .chain(Some(0))
                .collect();
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if !hwnd.is_null() {
                if IsIconic(hwnd) != 0 {
                    ShowWindow(hwnd, SW_RESTORE);
                } else {
                    ShowWindow(hwnd, SW_SHOW);
                }
                SetForegroundWindow(hwnd);
            }
        }
        return None;
    }
    Some(SingleInstanceGuard(handle))
}

#[cfg(not(target_os = "windows"))]
struct SingleInstanceGuard;

#[cfg(not(target_os = "windows"))]
fn acquire_single_instance_or_focus_existing() -> Option<SingleInstanceGuard> {
    Some(SingleInstanceGuard)
}

fn resolve_db_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata)
            .join("dev.poe2nexus.app")
            .join("poe2-nexus.sqlite");
    }

    #[cfg(not(target_os = "windows"))]
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        return PathBuf::from(xdg)
            .join("dev.poe2nexus.app")
            .join("poe2-nexus.sqlite");
    }

    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        return PathBuf::from(home)
            .join(".poe2nexus")
            .join("poe2-nexus.sqlite");
    }

    PathBuf::from("poe2-nexus.sqlite")
}

fn restore_main_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        set_main_visibility(app, true);
    }
}

pub fn run() {
    let Some(_single_instance_guard) = acquire_single_instance_or_focus_existing() else {
        return;
    };

    // Initialize SQLite with automatic corrupt-DB backup+recovery BEFORE Tauri creates any window
    // so `AppState` is 100% managed before the very first frontend IPC call can fire.
    let db_path = resolve_db_path();
    let conn = db::init_db_with_recovery(&db_path).unwrap_or_else(|_| {
        // Ultimate last-resort fallback: in-memory DB with full schema & indexes
        db::init_in_memory_db().expect("SQLite in-memory fallback failed")
    });

    let saved_settings = db::get_kv(&conn, "app_settings")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .map(overlay::merge_with_default_settings);

    let initial_hk = saved_settings
        .as_ref()
        .and_then(|s| s.get("hotkeys"))
        .and_then(|v| serde_json::from_value::<overlay::HotkeyConfig>(v.clone()).ok())
        .unwrap_or_default();
    let initial_pc_only_in_game = saved_settings
        .as_ref()
        .and_then(|s| s.get("priceCheckOnlyInGame"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let initial_client_log_path = saved_settings
        .as_ref()
        .and_then(|s| s.get("clientLogPath"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let initial_poe2_docs_path = saved_settings
        .as_ref()
        .and_then(|s| s.get("poe2DocsPath"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let initial_poe2_running = trade2::is_poe2_game_running();

    let app_state = AppState {
        db: Arc::new(Mutex::new(conn)),
        http: ggg::build_http_client(),
        trade2_cache: Mutex::new(trade2::Trade2QueryCache::new()),
        trade2_budget: Mutex::new(trade2::Trade2RateBudget::new()),
        trade2_req_seqs: Mutex::new(HashMap::new()),
        pob2_busy: Arc::new(AtomicBool::new(false)),
        poe2_game: Mutex::new(Poe2GameState::new(initial_poe2_running)),
        hotkey_state: Mutex::new((initial_hk.clone(), initial_pc_only_in_game)),
        client_log_path: Mutex::new(initial_client_log_path),
        poe2_docs_path: Mutex::new(initial_poe2_docs_path),
        main_visible: AtomicBool::new(true),
        client_log_drain_needed: AtomicBool::new(false),
    };

    let app = tauri::Builder::default()
        .manage(app_state)
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|window, event| {
            let label = window.label();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if label == "main" {
                        let minimize_to_tray = window
                            .app_handle()
                            .try_state::<AppState>()
                            .and_then(|st| {
                                st.db
                                    .lock()
                                    .ok()
                                    .and_then(|conn| db::get_kv(&conn, "app_settings").ok().flatten())
                            })
                            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
                            .and_then(|v| v.get("minimizeToTray").and_then(|b| b.as_bool()))
                            .unwrap_or(true);
                        if minimize_to_tray {
                            api.prevent_close();
                            let _ = window.hide();
                            set_main_visibility(window.app_handle(), false);
                        } else {
                            pob2::shutdown_pob2_daemon();
                            window.app_handle().exit(0);
                        }
                    } else {
                        // Never destroy auxiliary overlay/hud/pricecheck/toast windows on Alt+F4 — always hide!
                        api.prevent_close();
                        let _ = window.hide();
                        if label == "overlay" || label == "hud" {
                            overlay::emit_overlay_visibility(window.app_handle(), label, false);
                        }
                    }
                }
                WindowEvent::Resized(_) | WindowEvent::Focused(_) if label == "main" => {
                    let is_vis = window.is_visible().unwrap_or(true)
                        && !window.is_minimized().unwrap_or(false);
                    set_main_visibility(window.app_handle(), is_vis);
                }
                _ => {}
            }
        })
        .setup(move |app| {
            // Ensure passive windows never steal keyboard focus from Path of Exile 2
            if let Some(hud_win) = app.get_webview_window("hud") {
                overlay::apply_no_activate_style(&hud_win);
            }
            if let Some(toast_win) = app.get_webview_window("toast") {
                overlay::apply_no_activate_style(&toast_win);
            }

            // Register global hotkeys (with game-aware Ctrl+E gating when priceCheckOnlyInGame=true)
            let _ = overlay::register_hotkeys_with_game_state(
                app.handle(),
                &initial_hk,
                initial_pc_only_in_game,
                initial_poe2_running,
            );

            if let Some(hud) = saved_settings.as_ref().and_then(|s| s.get("hud")) {
                let enabled = hud.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                let locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
                let x = hud.get("x").and_then(|v| v.as_i64()).map(|v| v as i32);
                let y = hud.get("y").and_then(|v| v.as_i64()).map(|v| v as i32);
                overlay::set_hud_state(app.handle(), enabled, locked, x, y);
            }

            // Build system tray for instant background access during PoE2 sessions
            let open_main =
                MenuItem::with_id(app, "open_main", "Open PoE2 Nexus", true, None::<&str>)?;
            let toggle_ov =
                MenuItem::with_id(app, "toggle_overlay", "Toggle Overlay", true, None::<&str>)?;
            let toggle_hud =
                MenuItem::with_id(app, "toggle_hud", "Toggle Mini-HUD", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_main, &toggle_ov, &toggle_hud, &quit])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("PoE2 Nexus — Command Center")
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => restore_main_window(tray.app_handle()),
                    _ => {}
                })
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_main" => restore_main_window(app),
                    "toggle_overlay" => overlay::toggle_overlay_window(app),
                    "toggle_hud" => overlay::toggle_hud_window(app),
                    "quit" => {
                        pob2::shutdown_pob2_daemon();
                        app.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            // 1) Pre-warm EN & FR GGG Trade2 stat dictionaries + HTTP/2 TLS socket on startup
            let warm_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = warm_handle.state::<AppState>();
                let _ = tokio::join!(
                    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, "en", false),
                    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, "fr", false)
                );
                trade2::prewarm_trade2_connection(&state.http).await;
            });

            // 2) Lightweight 2.5s Win32 PoE2 presence watcher + idle PoB2 daemon reaper
            let game_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_millis(2500));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                interval.tick().await;
                let mut ticks: u32 = 0;
                loop {
                    interval.tick().await;
                    let state = game_handle.state::<AppState>();
                    let _ = sync_poe2_game_status(&game_handle, &state);
                    ticks = ticks.wrapping_add(1);
                    // Check idle PoB2 daemon every ~30s and reap gracefully off the async runtime
                    if ticks.is_multiple_of(12) {
                        if let Some(expired) = pob2::take_expired_pob2_daemon() {
                            let _ = tokio::task::spawn_blocking(move || expired.shutdown_graceful()).await;
                        }
                    }
                }
            });

            // 3) Event-driven 500ms incremental Client.txt delta watcher (zero disk I/O while PoE2 is closed!)
            let log_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_millis(500));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                interval.tick().await;
                let watcher = Arc::new(Mutex::new(poe2_fs::ClientLogDeltaWatcher::new()));
                loop {
                    interval.tick().await;
                    let state = log_handle.state::<AppState>();
                    let game_running = state
                        .poe2_game
                        .lock()
                        .map(|g| g.running)
                        .unwrap_or(false);
                    let final_drain = state
                        .client_log_drain_needed
                        .swap(false, Ordering::SeqCst);
                    if !game_running && !final_drain {
                        continue;
                    }
                    let log_override = state
                        .client_log_path
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .clone();

                    let watcher_clone = watcher.clone();
                    let delta_opt = tokio::task::spawn_blocking(move || {
                        let mut w = watcher_clone.lock().unwrap_or_else(|e| e.into_inner());
                        w.poll_delta(&log_override)
                    })
                    .await
                    .ok()
                    .flatten();

                    if let Some(delta) = delta_opt {
                        for label in ["main", "overlay", "hud"] {
                            let _ = log_handle.emit_to(label, "nexus://client-log-lines", &delta);
                        }
                    }
                }
            });

            // 4) Lightweight 5-minute background monitor for War Map snapshots & alert diffs
            let bg_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(300));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                interval.tick().await;
                loop {
                    interval.tick().await;
                    let state = bg_handle.state::<AppState>();
                    let (league, worker_url) = {
                        let conn = match state.db.lock() {
                            Ok(c) => c,
                            Err(_) => continue,
                        };
                        let settings = db::get_kv(&conn, "app_settings")
                            .ok()
                            .flatten()
                            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
                        let league = settings
                            .as_ref()
                            .and_then(|s| s.get("defaultWarLeague"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("Conquerors of Wraeclast")
                            .to_string();
                        let worker = settings
                            .as_ref()
                            .and_then(|s| s.get("workerUrl"))
                            .and_then(|v| v.as_str())
                            .unwrap_or(DEFAULT_WORKER_URL)
                            .to_string();
                        (league, worker)
                    };

                    if let Ok((snapshot, events)) =
                        ggg::fetch_castles_latest(&state.http, &state.db, &league, &worker_url)
                            .await
                    {
                        for label in ["main", "overlay", "hud"] {
                            let _ = bg_handle.emit_to(label, "nexus://castles-updated", &snapshot);
                        }
                        if !events.is_empty() {
                            for label in ["main", "overlay", "hud"] {
                                let _ = bg_handle.emit_to(label, "nexus://castle-events", &events);
                            }
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_castles_latest,
            commands::get_castles_history,
            commands::get_alva_data,
            commands::get_alva_worker_history,
            commands::test_worker_connection,
            commands::check_latest_release,
            commands::load_settings,
            commands::save_settings,
            commands::list_watched_castles,
            commands::save_watched_castle,
            commands::remove_watched_castle,
            commands::list_price_alerts,
            commands::save_price_alert,
            commands::remove_price_alert,
            commands::list_alert_feed,
            commands::push_alert_notification,
            commands::clear_alerts,
            commands::show_overlay,
            commands::hide_overlay,
            commands::save_hud_position,
            commands::hide_toast_window,
            commands::focus_main_window,
            commands::detect_poe2_paths,
            commands::list_local_builds,
            commands::read_local_build,
            commands::save_local_build,
            commands::delete_local_build,
            commands::get_poe2_skilltree,
            commands::list_local_filters,
            commands::list_local_filter_sounds,
            commands::read_local_filter,
            commands::save_local_filter,
            commands::read_client_log_tail_if_changed,
            commands::get_poe2_game_status,
            commands::get_session_state,
            commands::save_session_state,
            commands::read_clipboard_text,
            commands::copy_clipboard_text,
            commands::open_poe_url,
            commands::fetch_trade2_leagues,
            commands::query_trade2_price_check,
            commands::get_trade2_stats,
            commands::hide_pricecheck_window,
            commands::trigger_quick_pricecheck,
            commands::get_oauth_status,
            commands::start_oauth_login,
            commands::disconnect_oauth,
            commands::fetch_poe_characters,
            commands::fetch_poe_character_detail,
            commands::fetch_poe_cloud_filters,
            commands::push_poe_cloud_filter,
            commands::fetch_poe_stash_tabs,
            commands::fetch_poe_stash_items,
            commands::get_poe2_news,
            commands::install_latest_update,
            commands::detect_pob2_info,
            commands::list_pob2_builds,
            commands::set_active_pob2_build,
            commands::get_active_pob2_build,
            commands::compare_item_with_pob2,
            commands::compare_items_batch_with_pob2,
            commands::audit_pob2_build_items,
            commands::equip_local_pob2_item,
            commands::undo_local_pob2_changes,
            commands::import_pob2_build,
        ])
        .build(tauri::generate_context!())
        .expect("error while building poe2-nexus");

    app.run(|_app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            pob2::shutdown_pob2_daemon();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::Poe2GameState;

    #[test]
    fn poe2_game_state_transitions_and_preserves_closed_timestamp() {
        // Launched while PoE2 is already closed -> last_closed_at stays None, seq starts at 1
        let mut st = Poe2GameState::new_at(false, "2026-12-21T09:59:00Z".to_string());
        assert!(!st.running);
        assert_eq!(st.seq, 1);
        assert!(st.last_closed_at.is_none());
        assert!(!st.apply_sample(false, || "2026-12-21T10:00:00Z".to_string()));
        assert!(st.last_closed_at.is_none());
        assert_eq!(st.seq, 1);

        // PoE2 launches -> transitions to true, closedAt stays None, seq increments
        assert!(st.apply_sample(true, || "2026-12-21T10:01:00Z".to_string()));
        assert!(st.running);
        assert_eq!(st.seq, 2);
        assert_eq!(st.changed_at, "2026-12-21T10:01:00Z");
        assert!(st.last_closed_at.is_none());
        assert!(!st.apply_sample(true, || "2026-12-21T10:02:00Z".to_string()));
        assert_eq!(st.seq, 2);

        // PoE2 closes -> records exact closedAt timestamp and preserves it across subsequent ticks
        assert!(st.apply_sample(false, || "2026-12-21T11:30:00Z".to_string()));
        assert!(!st.running);
        assert_eq!(st.seq, 3);
        assert_eq!(st.changed_at, "2026-12-21T11:30:00Z");
        assert_eq!(st.last_closed_at.as_deref(), Some("2026-12-21T11:30:00Z"));
        assert!(!st.apply_sample(false, || "2026-12-21T11:35:00Z".to_string()));
        assert_eq!(st.last_closed_at.as_deref(), Some("2026-12-21T11:30:00Z"));
        assert_eq!(st.seq, 3);

        // PoE2 relaunches -> clears closedAt, bumps seq
        assert!(st.apply_sample(true, || "2026-12-21T12:00:00Z".to_string()));
        assert!(st.running);
        assert_eq!(st.seq, 4);
        assert!(st.last_closed_at.is_none());
    }
}
