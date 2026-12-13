//! Bridge HTTP server – same API and security model as apps/bridge (Node):
//! loopback bind only, Host-header check (DNS rebinding), pairing code on every API call with
//! lockout after 10 failures/minute, CORS only for allow-listed origins, device ids must match a
//! currently detected device, coordinates validated, commands run without a shell.
use crate::device::{Device, Driver, SimState};
use crate::drivers::{android::Android, ios::Ios, ios_helper::IosHelper};
use crate::token::{ct_eq, make_token};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// Same policy as the Netlify deployment (netlify.toml).
const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

pub struct Config {
    pub port: u16,
    pub token: String,
    pub allow_origins: Vec<String>,
    pub static_dir: Option<PathBuf>,
    pub drivers: Vec<Box<dyn Driver>>,
    /// Extra origins of an embedding shell (e.g. `tauri://localhost`).
    pub threads: usize,
}

impl Default for Config {
    fn default() -> Self {
        Config { port: 7420, token: make_token(8), allow_origins: vec![], static_dir: None, drivers: vec![Box::new(Ios), Box::new(IosHelper::default()), Box::new(Android)], threads: 4 }
    }
}

struct Shared {
    port: u16,
    token: String,
    origins: HashSet<String>,
    static_dir: Option<PathBuf>,
    drivers: Vec<Box<dyn Driver>>,
    sims: Mutex<HashMap<String, SimState>>,
    cache: Mutex<(Option<Instant>, Vec<Device>)>,
    failures: Mutex<(u32, Instant)>,
}

pub struct Bridge {
    server: Arc<Server>,
    shared: Arc<Shared>,
    workers: Vec<JoinHandle<()>>,
    pub port: u16,
    pub token: String,
}

fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

impl Bridge {
    pub fn start(cfg: Config) -> Result<Bridge, String> {
        crate::exec::ensure_tool_path();
        let server = Server::http(("127.0.0.1", cfg.port)).map_err(|e| format!("Cannot listen on 127.0.0.1:{}: {e}", cfg.port))?;
        let port = server.server_addr().to_ip().map(|a| a.port()).unwrap_or(cfg.port);
        let mut origins: HashSet<String> = [format!("http://127.0.0.1:{port}"), format!("http://localhost:{port}"), "http://localhost:5173".into(), "http://127.0.0.1:5173".into()].into_iter().collect();
        origins.extend(cfg.allow_origins);
        let shared = Arc::new(Shared {
            port, token: cfg.token.clone(), origins, static_dir: cfg.static_dir, drivers: cfg.drivers,
            sims: Mutex::new(HashMap::new()), cache: Mutex::new((None, vec![])), failures: Mutex::new((0, Instant::now())),
        });
        let server = Arc::new(server);
        let workers = (0..cfg.threads.max(1)).map(|_| {
            let (server, shared) = (server.clone(), shared.clone());
            thread::spawn(move || { for req in server.incoming_requests() { handle(&shared, req); } })
        }).collect();
        Ok(Bridge { server, shared, workers, port, token: cfg.token })
    }

    /// Clear every device this bridge put on a simulated location, then stop serving.
    /// Never leave a device stuck on a simulated location when the bridge stops.
    pub fn stop(self) -> Vec<(String, Result<(), String>)> {
        let report = stop_all(&self.shared);
        for d in &self.shared.drivers { d.shutdown(); }
        self.server.unblock();
        for _ in 0..self.workers.len() { self.server.unblock(); }
        for w in self.workers { let _ = w.join(); }
        report
    }

    pub fn active_count(&self) -> usize { self.shared.sims.lock().unwrap().len() }
    pub fn stop_all(&self) -> Vec<(String, Result<(), String>)> { stop_all(&self.shared) }
}

fn list_devices(sh: &Shared, force: bool) -> Vec<Device> {
    {
        let c = sh.cache.lock().unwrap();
        if !force { if let Some(at) = c.0 { if at.elapsed() < Duration::from_secs(2) { return c.1.clone(); } } }
    }
    let mut devices: Vec<Device> = thread::scope(|s| {
        let hs: Vec<_> = sh.drivers.iter().map(|d| s.spawn(move || d.list())).collect();
        hs.into_iter().flat_map(|h| h.join().unwrap_or_default()).collect()
    });
    let sims = sh.sims.lock().unwrap();
    for d in &mut devices { d.simulated = sims.get(&d.id).cloned(); d.last_sync = d.simulated.as_ref().map(|s| s.at); }
    drop(sims);
    *sh.cache.lock().unwrap() = (Some(Instant::now()), devices.clone());
    devices
}

fn driver_of<'a>(sh: &'a Shared, d: &Device) -> Option<&'a dyn Driver> { sh.drivers.iter().find(|x| x.name() == d.driver).map(|b| b.as_ref()) }

fn stop_all(sh: &Shared) -> Vec<(String, Result<(), String>)> {
    let ids: Vec<String> = sh.sims.lock().unwrap().keys().cloned().collect();
    if ids.is_empty() { return vec![]; }
    let devices = list_devices(sh, true);
    ids.into_iter().map(|id| {
        let r = match devices.iter().find(|d| d.id == id) {
            None => Err("Device not connected".to_string()),
            Some(dev) => match driver_of(sh, dev) { Some(drv) => drv.clear_location(dev), None => Err("No driver".into()) },
        };
        if r.is_ok() { sh.sims.lock().unwrap().remove(&id); }
        (id, r)
    }).collect()
}

fn header(req: &Request, name: &str) -> Option<String> {
    req.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.as_str().to_string())
}

fn h(k: &str, v: &str) -> Header { Header::from_bytes(k.as_bytes(), v.as_bytes()).expect("valid header") }

fn respond_json(req: Request, status: u16, body: Value, cors: &[Header]) {
    let mut r = Response::from_string(body.to_string()).with_status_code(StatusCode(status))
        .with_header(h("Content-Type", "application/json")).with_header(h("Cache-Control", "no-store"));
    for c in cors { r.add_header(c.clone()); }
    let _ = req.respond(r);
}

fn respond_text(req: Request, status: u16, text: &str) { let _ = req.respond(Response::from_string(text).with_status_code(StatusCode(status))); }

fn valid_host(host: &str, port: u16) -> bool {
    [format!("127.0.0.1:{port}"), format!("localhost:{port}"), format!("[::1]:{port}")].iter().any(|h| h == host)
}

fn handle(sh: &Shared, mut req: Request) {
    let host = header(&req, "Host").unwrap_or_default();
    if !valid_host(&host, sh.port) { return respond_text(req, 421, "Misdirected request"); }
    let url = req.url().to_string();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    let path = path.to_string();
    let is_api = path.starts_with("/api/");
    let mut cors: Vec<Header> = vec![];
    if let Some(origin) = header(&req, "Origin") {
        if sh.origins.contains(&origin) {
            cors = vec![h("Access-Control-Allow-Origin", &origin), h("Vary", "Origin"), h("Access-Control-Allow-Headers", "Content-Type, X-GPSTorner-Token"),
                h("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS"), h("Access-Control-Max-Age", "600"), h("Access-Control-Allow-Private-Network", "true")];
        } else if is_api {
            return respond_json(req, 403, json!({ "error": format!("Origin {origin} not allowed. Start the Bridge with --allow-origin {origin}") }), &[]);
        }
    }
    if *req.method() == Method::Options {
        let mut r = Response::empty(StatusCode(204));
        for c in &cors { r.add_header(c.clone()); }
        let _ = req.respond(r);
        return;
    }
    if !is_api { return serve_static(sh, req, &path); }

    if path == "/api/ping" { return respond_json(req, 200, json!({ "name": "gpstorner-bridge", "version": VERSION }), &cors); }
    {
        let mut f = sh.failures.lock().unwrap();
        if f.1.elapsed() > Duration::from_secs(60) { *f = (0, Instant::now()); }
        if f.0 >= 10 { drop(f); return respond_json(req, 429, json!({ "error": "Too many invalid pairing codes – wait a minute" }), &cors); }
        let given = header(&req, "X-GPSTorner-Token").unwrap_or_default().to_uppercase();
        if !ct_eq(&given, &sh.token) { f.0 += 1; drop(f); return respond_json(req, 401, json!({ "error": "Invalid pairing code" }), &cors); }
    }
    let method = req.method().clone();

    if path == "/api/info" && method == Method::Get {
        let mut tools = Map::new();
        for d in &sh.drivers { tools.extend(d.tools()); }
        return respond_json(req, 200, json!({ "name": "gpstorner-bridge", "version": VERSION, "platform": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH), "tools": tools }), &cors);
    }
    if path == "/api/open" && method == Method::Post {
        // Opens one of a FIXED set of pages in the default browser / App Store (desktop webviews
        // cannot open external links themselves). No arbitrary URLs are accepted.
        let mut body = String::new();
        let _ = req.as_reader().take(1024).read_to_string(&mut body);
        let target = serde_json::from_str::<Value>(&body).ok().and_then(|v| v.get("target").and_then(Value::as_str).map(str::to_owned)).unwrap_or_default();
        let url = match target.as_str() {
            "xcode" => if cfg!(target_os = "macos") { "macappstore://apps.apple.com/app/id497799835" } else { "https://apps.apple.com/app/xcode/id497799835" },
            "platform-tools" => "https://developer.android.com/tools/releases/platform-tools",
            "docs" => "https://github.com/atcranes-cloud/gpstorner/blob/main/docs/installation/INSTALL.cs.md",
            _ => return respond_json(req, 400, json!({ "error": "Unknown target" }), &cors),
        };
        let r = if cfg!(target_os = "macos") { crate::exec::run("open", &[url], Duration::from_secs(10)) }
            else if cfg!(windows) { crate::exec::run("rundll32", &["url.dll,FileProtocolHandler", url], Duration::from_secs(10)) }
            else { crate::exec::run("xdg-open", &[url], Duration::from_secs(10)) };
        return respond_json(req, 200, json!({ "ok": r.code == 0, "url": url }), &cors);
    }
    if path == "/api/ios-helper" && method == Method::Get {
        return respond_json(req, 200, json!(crate::helper_install::status()), &cors);
    }
    if path == "/api/ios-helper/install" && method == Method::Post {
        let started = crate::helper_install::start_install();
        sh.cache.lock().unwrap().0 = None;
        return respond_json(req, 200, json!({ "started": started, "status": crate::helper_install::status() }), &cors);
    }
    if path == "/api/diagnostics" && method == Method::Get {
        return respond_json(req, 200, diagnostics(sh), &cors);
    }
    if path == "/api/devices" && method == Method::Get {
        let refresh = query.split('&').any(|p| p == "refresh" || p.starts_with("refresh="));
        return respond_json(req, 200, json!({ "devices": list_devices(sh, refresh) }), &cors);
    }
    if path == "/api/stop-all" && method == Method::Post {
        let results: Vec<Value> = stop_all(sh).into_iter().map(|(id, r)| match r { Ok(()) => json!({ "id": id, "ok": true }), Err(e) => json!({ "id": id, "ok": false, "error": e }) }).collect();
        let ok = results.iter().all(|r| r["ok"] == true);
        return respond_json(req, 200, json!({ "ok": ok, "results": results }), &cors);
    }
    if let Some(raw) = path.strip_prefix("/api/devices/").and_then(|p| p.strip_suffix("/reveal-developer-mode")) {
        if method != Method::Post || raw.is_empty() || raw.len() > 200 || raw.contains('/') { return respond_json(req, 404, json!({ "error": "Not found" }), &cors); }
        let id = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned();
        let Some(dev) = list_devices(sh, true).into_iter().find(|d| d.id == id) else { return respond_json(req, 404, json!({ "error": "Device not found or disconnected" }), &cors) };
        let Some(drv) = driver_of(sh, &dev) else { return respond_json(req, 500, json!({ "error": "No driver" }), &cors) };
        return match drv.reveal_developer_mode(&dev) {
            Ok(()) => respond_json(req, 200, json!({ "ok": true }), &cors),
            Err(e) => respond_json(req, 500, json!({ "error": e }), &cors),
        };
    }
    if let Some(raw) = path.strip_prefix("/api/devices/").and_then(|p| p.strip_suffix("/location")) {
        if raw.is_empty() || raw.len() > 200 || raw.contains('/') { return respond_json(req, 404, json!({ "error": "Not found" }), &cors); }
        let id = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned();
        let dev = list_devices(sh, false).into_iter().find(|d| d.id == id).or_else(|| list_devices(sh, true).into_iter().find(|d| d.id == id));
        let Some(dev) = dev else { return respond_json(req, 404, json!({ "error": "Device not found or disconnected" }), &cors) };
        let Some(drv) = driver_of(sh, &dev) else { return respond_json(req, 500, json!({ "error": "No driver" }), &cors) };
        if method == Method::Post {
            let mut body = String::new();
            if req.as_reader().take(16_385).read_to_string(&mut body).is_err() || body.len() > 16_384 {
                return respond_json(req, 413, json!({ "error": "Body too large or not UTF-8" }), &cors);
            }
            let v: Value = serde_json::from_str(if body.trim().is_empty() { "{}" } else { &body }).unwrap_or(Value::Null);
            let num = |k: &str| v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())));
            let (Some(lat), Some(lng)) = (num("lat"), num("lng")) else { return respond_json(req, 400, json!({ "error": "Invalid coordinates" }), &cors) };
            if !lat.is_finite() || !lng.is_finite() || lat.abs() > 90.0 || lng.abs() > 180.0 { return respond_json(req, 400, json!({ "error": "Invalid coordinates" }), &cors); }
            if dev.state != "connected" && dev.state != "simulation-active" {
                return respond_json(req, 409, json!({ "error": dev.detail.clone().unwrap_or_else(|| format!("Device state: {}", dev.state)) }), &cors);
            }
            return match drv.set_location(&dev, lat, lng) {
                Ok(()) => {
                    sh.sims.lock().unwrap().insert(id, SimState { lat, lng, at: now_ms() });
                    sh.cache.lock().unwrap().0 = None;
                    respond_json(req, 200, json!({ "ok": true, "verified": false, "note": "Command accepted by platform tool. iOS/Android expose no API to read back the simulated location." }), &cors)
                }
                Err(e) => respond_json(req, 500, json!({ "error": e }), &cors),
            };
        }
        if method == Method::Delete {
            return match drv.clear_location(&dev) {
                Ok(()) => { sh.sims.lock().unwrap().remove(&id); sh.cache.lock().unwrap().0 = None; respond_json(req, 200, json!({ "ok": true }), &cors) }
                Err(e) => respond_json(req, 500, json!({ "error": e }), &cors),
            };
        }
    }
    respond_json(req, 404, json!({ "error": "Not found" }), &cors)
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8", "js" | "mjs" => "text/javascript", "css" => "text/css", "json" => "application/json",
        "svg" => "image/svg+xml", "png" => "image/png", "woff2" => "font/woff2", "webmanifest" => "application/manifest+json", "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn serve_static(sh: &Shared, req: Request, path: &str) {
    let Some(root) = sh.static_dir.as_ref().and_then(|d| d.canonicalize().ok()) else { return respond_text(req, 404, "Not found") };
    if *req.method() != Method::Get && *req.method() != Method::Head { return respond_text(req, 404, "Not found"); }
    let rel = percent_encoding::percent_decode_str(path.trim_start_matches('/')).decode_utf8_lossy().into_owned();
    if rel.split(['/', '\\']).any(|seg| seg == "..") { return respond_text(req, 403, "Forbidden"); }
    let mut file = root.join(if rel.is_empty() { "index.html" } else { &rel });
    match file.canonicalize() {
        Ok(c) if c.starts_with(&root) && c.is_file() => file = c,
        Ok(c) if !c.starts_with(&root) => return respond_text(req, 403, "Forbidden"),
        _ => file = root.join("index.html"), // SPA fallback
    }
    let Ok(bytes) = std::fs::read(&file) else { return respond_text(req, 404, "Web app not bundled") };
    let immutable = file.components().any(|c| c.as_os_str() == "assets");
    let head = *req.method() == Method::Head;
    let mut r = Response::from_data(if head { vec![] } else { bytes })
        .with_header(h("Content-Type", mime(&file))).with_header(h("X-Content-Type-Options", "nosniff")).with_header(h("Referrer-Policy", "no-referrer"))
        .with_header(h("Cache-Control", if immutable { "public, max-age=31536000, immutable" } else { "no-cache" }));
    r.add_header(h("X-Frame-Options", "DENY"));
    if mime(&file).starts_with("text/html") { r.add_header(h("Content-Security-Policy", CSP)); }
    let _ = req.respond(r);
}

/// Raw output of every tool the bridge relies on – shown in the app (Devices → Diagnostics) so a
/// user can see exactly why a device is missing. Local only, behind the pairing code.
fn diagnostics(sh: &Shared) -> Value {
    use crate::exec::run;
    let t = Duration::from_secs(30);
    let clip = |s: &str, n: usize| -> String { let s = s.trim(); if s.len() <= n { s.to_string() } else { format!("{}…", &s[..s.char_indices().take_while(|(i, _)| *i < n).last().map(|(i, c)| i + c.len_utf8()).unwrap_or(0)]) } };
    let mut checks: Vec<Value> = vec![];
    let mut add = |label: &str, cmd: &str, args: &[&str]| {
        let o = run(cmd, args, t);
        checks.push(json!({ "label": label, "command": format!("{} {}", cmd, args.join(" ")), "exit": o.code, "missing": o.missing, "stdout": clip(&o.stdout, 6000), "stderr": clip(&o.stderr, 2000) }));
    };
    if cfg!(target_os = "macos") || std::env::var_os("GPSTORNER_FORCE_IOS").is_some() {
        add("Xcode path", "xcode-select", &["-p"]);
        add("Xcode version", "xcodebuild", &["-version"]);
        add("devicectl", "xcrun", &["--find", "devicectl"]);
        add("iPhones/iPads (devicectl)", "xcrun", &["devicectl", "list", "devices"]);
        add("Booted simulators", "xcrun", &["simctl", "list", "devices", "booted"]);
    }
    let adb = std::env::var("ADB").unwrap_or_else(|_| "adb".into());
    add("Android (adb)", &adb, &["devices", "-l"]);
    if cfg!(target_os = "macos") {
            checks.push(json!({ "label": "DEVELOPER_DIR (set by GPSTorner)", "command": "", "exit": 0, "missing": false, "stdout": std::env::var("DEVELOPER_DIR").unwrap_or_else(|_| "(not set)".into()), "stderr": "" }));
    }
    let hs = crate::helper_install::status();
    checks.push(json!({ "label": "iPhone helper (no Xcode)", "command": "", "exit": if hs.installed { 0 } else { 1 }, "missing": false,
        "stdout": format!("installed: {} · version: {} · folder: {}", hs.installed, hs.version.unwrap_or_default(), hs.dir), "stderr": hs.error.unwrap_or_default() }));
    let devices = list_devices(sh, true);
    let mut drivers = Map::new();
    for d in &sh.drivers { if let Some(v) = d.diagnostics() { drivers.insert(d.name().into(), v); } }
    json!({
        "version": VERSION,
        "platform": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        "path": std::env::var("PATH").unwrap_or_default(),
        "devicesFound": devices.len(),
        "devices": devices.iter().map(|d| json!({ "name": d.name, "kind": d.kind, "state": d.state, "detail": d.detail })).collect::<Vec<_>>(),
        "checks": checks,
        "drivers": drivers,
    })
}
