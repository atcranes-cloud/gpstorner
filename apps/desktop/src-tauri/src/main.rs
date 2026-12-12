//! GPSTorner desktop: starts the native Rust bridge on 127.0.0.1 (serving the bundled web app),
//! then opens one window on `http://127.0.0.1:<port>/#pair=<code>` so the app pairs itself.
//! The window has no Tauri IPC permissions; device control only goes through the bridge API.
//! On quit (and from the tray "Emergency stop") every device this app put on a simulated
//! location is cleared via `devicectl … clear` / `simctl … clear` / the Android app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use gpstorner_bridge::{token, Bridge, Config};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

struct BridgeState(Mutex<Option<Bridge>>);

fn start_bridge(web: std::path::PathBuf) -> Result<Bridge, String> {
    // GPSTORNER_PAIRING_CODE lets automated tests (same user, same machine) know the code.
    let tok = std::env::var("GPSTORNER_PAIRING_CODE").ok().filter(|t| token::valid_token(t)).unwrap_or_else(|| token::make_token(10));
    // Prefer the documented port 7420 (so the hosted web app can pair too); fall back to any free port.
    Bridge::start(Config { port: 7420, token: tok.clone(), static_dir: Some(web.clone()), ..Config::default() })
        .or_else(|_| Bridge::start(Config { port: 0, token: tok, static_dir: Some(web), ..Config::default() }))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let web = app.path().resource_dir()?.join("web");
            let web = if web.join("index.html").exists() { web } else {
                // `tauri dev`: use the freshly built web app from the monorepo
                std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web-app/dist-local")
            };
            let bridge = start_bridge(web).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            let url = format!("http://127.0.0.1:{}/#pair={}", bridge.port, bridge.token);
            app.manage(BridgeState(Mutex::new(Some(bridge))));
            // SIGTERM/SIGINT (logout, shutdown, `kill`) → regular exit so devices get cleared.
            let handle = app.handle().clone();
            let _ = ctrlc::set_handler(move || handle.exit(0));

            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse()?))
                .title("GPSTorner")
                .inner_size(1440.0, 900.0)
                .min_inner_size(375.0, 600.0)
                .build()?;

            let stop = MenuItem::with_id(app, "stop", "Emergency stop – clear all devices", true, None::<&str>)?;
            let show = MenuItem::with_id(app, "show", "Show GPSTorner", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit (clears devices)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &stop, &PredefinedMenuItem::separator(app)?, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().expect("bundle icon"))
                .tooltip("GPSTorner")
                .menu(&menu)
                .on_menu_event(|app, ev| match ev.id().as_ref() {
                    "stop" => {
                        if let Some(b) = app.state::<BridgeState>().0.lock().unwrap().as_ref() { b.stop_all(); }
                    }
                    "show" => { if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.set_focus(); } }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building GPSTorner")
        .run(|app, ev| {
            if let RunEvent::Exit = ev {
                if let Some(b) = app.state::<BridgeState>().0.lock().unwrap().take() {
                    for (id, r) in b.stop() { if let Err(e) = r { eprintln!("[gpstorner] could not clear {id}: {e}"); } }
                }
            }
        });
}
