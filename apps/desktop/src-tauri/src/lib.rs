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
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, AtomicU64},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};

const DEFAULT_WORKER_URL: &str = "https://poe2-nexus-worker.voltautonome.workers.dev";

pub struct AppState {
    pub db: Mutex<Connection>,
    pub http: Client,
    pub trade2_cache: Mutex<trade2::Trade2QueryCache>,
    pub trade2_budget: Mutex<trade2::Trade2RateBudget>,
    pub trade2_req_seqs: Mutex<HashMap<String, Arc<AtomicU64>>>,
    pub pob2_busy: Arc<AtomicBool>,
}

pub fn run_pob2_headless_worker(args: &[String]) -> i32 {
    pob2::run_pob2_headless_worker(args)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Initialize SQLite & HTTP client BEFORE Tauri creates any window so `AppState`
    // is 100% managed before the very first frontend IPC call can fire.
    let db_path = resolve_db_path();
    let conn = db::init_db(&db_path).expect("Unable to initialize SQLite database");

    let saved_settings = db::get_kv(&conn, "app_settings")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());

    let app_state = AppState {
        db: Mutex::new(conn),
        http: ggg::build_http_client(),
        trade2_cache: Mutex::new(trade2::Trade2QueryCache::new()),
        trade2_budget: Mutex::new(trade2::Trade2RateBudget::new()),
        trade2_req_seqs: Mutex::new(HashMap::new()),
        pob2_busy: Arc::new(AtomicBool::new(false)),
    };

    tauri::Builder::default()
        .manage(app_state)
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(move |app| {
            // Register global hotkeys (either persisted or defaults)
            let default_hk = overlay::HotkeyConfig {
                toggle_overlay: "Alt+Shift+N".to_string(),
                open_war_map: "Alt+W".to_string(),
                open_alva: "Alt+E".to_string(),
                toggle_hud: "Alt+H".to_string(),
                price_check: "Ctrl+E".to_string(),
            };
            let hk = saved_settings
                .as_ref()
                .and_then(|s| s.get("hotkeys"))
                .and_then(|v| serde_json::from_value::<overlay::HotkeyConfig>(v.clone()).ok())
                .unwrap_or(default_hk);
            let _ = overlay::register_hotkeys(app.handle(), &hk);

            if let Some(hud) = saved_settings.as_ref().and_then(|s| s.get("hud")) {
                let enabled = hud.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                let locked = hud.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
                let x = hud
                    .get("x")
                    .and_then(|v| v.as_i64())
                    .map(|v| v.clamp(-3840, 7680) as i32);
                let y = hud
                    .get("y")
                    .and_then(|v| v.as_i64())
                    .map(|v| v.clamp(-2160, 4320) as i32);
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
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_main" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "toggle_overlay" => overlay::toggle_overlay_window(app),
                    "toggle_hud" => overlay::toggle_hud_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            // Pre-warm BOTH EN and FR GGG Trade2 9,448-stat dictionaries + HTTP/2 TLS socket on startup
            // so Ctrl+E matches 100% of sub-stats regardless of whether PoE2 is played in EN or FR!
            let warm_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = warm_handle.state::<AppState>();
                let _ = tokio::join!(
                    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, "en", false),
                    trade2::load_or_fetch_trade2_stats(&state.http, &state.db, "fr", false)
                );
                trade2::prewarm_trade2_connection(&state.http).await;
            });

            // Spawn lightweight 5-minute background monitor for War Map snapshots & alert diffs
            let bg_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(300));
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
                        let _ = bg_handle.emit("nexus://castles-updated", &snapshot);
                        if !events.is_empty() {
                            let _ = bg_handle.emit("nexus://castle-events", &events);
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
            commands::audit_pob2_build_items,
            commands::equip_local_pob2_item,
            commands::undo_local_pob2_changes,
            commands::import_pob2_build,
        ])
        .run(tauri::generate_context!())
        .expect("error while running poe2-nexus");
}
