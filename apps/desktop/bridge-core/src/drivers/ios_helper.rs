//! iPhone support WITHOUT Xcode, through the GPSTorner iPhone helper: a small Python script
//! (helper/gpstorner_ios_helper.py) running on a private Python with the open-source
//! pymobiledevice3 library (GPL-3.0). Both are downloaded only when the user clicks
//! "Install iPhone helper" (see helper_install.rs) and run as a separate process, so GPSTorner
//! itself stays MIT-licensed. The helper uses Apple's own developer location-simulation service
//! (the one Xcode uses); the iPhone must trust this computer and have Developer Mode enabled.
use crate::device::{tool, Capabilities, Device, Driver};
use crate::helper_install;
use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

struct Proc { child: Child, stdin: ChildStdin, rx: Receiver<Value>, next: u64 }

/// What the background watcher last saw. The UI reads this instantly, so a plugged-in iPhone
/// shows up within ~2 s without any HTTP request waiting on the (slow) helper.
#[derive(Default, Clone)]
struct Seen { devices: Vec<Value>, error: Option<String>, note: Option<String>, at: Option<Instant>, polls: u64 }

#[derive(Default)]
struct Inner { proc: Mutex<Option<Proc>>, seen: Mutex<Seen>, watcher: OnceLock<()> }

pub struct IosHelper { inner: Arc<Inner> }

impl Default for IosHelper { fn default() -> Self { IosHelper { inner: Arc::new(Inner::default()) } } }

pub fn log_path() -> std::path::PathBuf { helper_install::base_dir().join("helper.log") }

/// Last `max` bytes of the helper's stderr log (shown in diagnostics).
pub fn log_tail(max: usize) -> String {
    let s = std::fs::read(log_path()).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    if s.len() <= max { return s; }
    let mut i = s.len() - max;
    while !s.is_char_boundary(i) { i += 1; }
    format!("…{}", &s[i..])
}

impl Inner {
    fn spawn() -> Result<Proc, String> {
        let (py, script) = (helper_install::python_path(), helper_install::script_path());
        // keep the installed script in step with this app version (updates fix older installs)
        if std::fs::read_to_string(&script).ok().as_deref() != Some(helper_install::HELPER_SCRIPT) {
            let _ = std::fs::write(&script, helper_install::HELPER_SCRIPT);
        }
        let mut cmd = Command::new(&py);
        cmd.arg(&script).arg("--debug").stdin(Stdio::piped()).stdout(Stdio::piped());
        cmd.env("PYTHONUNBUFFERED", "1").env("PYTHONIOENCODING", "utf-8");
        // stderr (tracebacks, library warnings) goes to a log file the diagnostics can show
        match std::fs::File::create(log_path()) { Ok(f) => { cmd.stderr(Stdio::from(f)); } Err(_) => { cmd.stderr(Stdio::null()); } }
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
        let mut child = cmd.spawn().map_err(|e| format!("Cannot start iPhone helper ({}): {e}", py.display()))?;
        let stdin = child.stdin.take().ok_or("no stdin")?;
        let stdout = child.stdout.take().ok_or("no stdout")?;
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if let Ok(v) = serde_json::from_str::<Value>(&line) { if tx.send(v).is_err() { break; } }
            }
        });
        // wait for the "ready" line (python + pymobiledevice3 import; slow on the very first start)
        match rx.recv_timeout(Duration::from_secs(120)) {
            Ok(v) if v.get("ready").is_some() => {
                if let Some(e) = v.get("importError").and_then(Value::as_str) { let _ = child.kill(); return Err(format!("iPhone helper is broken ({e}) – reinstall it")); }
                Ok(Proc { child, stdin, rx, next: 1 })
            }
            Ok(_) => { let _ = child.kill(); Err("iPhone helper did not start (unexpected output)".into()) }
            Err(RecvTimeoutError::Timeout) => { let _ = child.kill(); Err("iPhone helper did not start within 120 s".into()) }
            Err(RecvTimeoutError::Disconnected) => {
                let code = child.wait().ok().and_then(|s| s.code());
                Err(format!("iPhone helper exited at start (code {:?}): {}", code, log_tail(600).trim()))
            }
        }
    }

    fn request(&self, mut req: Value, timeout: Duration) -> Result<Value, String> {
        let mut guard = self.proc.lock().unwrap();
        if guard.as_mut().is_some_and(|p| p.child.try_wait().ok().flatten().is_some()) { *guard = None; }
        if guard.is_none() { *guard = Some(Self::spawn()?); }
        let p = guard.as_mut().unwrap();
        let id = p.next; p.next += 1;
        req["id"] = json!(id);
        if writeln!(p.stdin, "{req}").and_then(|_| p.stdin.flush()).is_err() { *guard = None; return Err("iPhone helper stopped – try again".into()); }
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match p.rx.recv_timeout(left) {
                Ok(v) if v.get("id") == Some(&json!(id)) => {
                    return if v["ok"] == true { Ok(v) } else { Err(v["error"].as_str().unwrap_or("iPhone helper error").to_string()) };
                }
                Ok(_) => continue,
                Err(RecvTimeoutError::Timeout) => {
                    // A slow device list must never kill the helper: that would drop the open
                    // simulation channels and leave the iPhone stuck on the simulated location.
                    if req["op"] == "list" { return Err("iPhone helper is busy – try again in a moment".into()); }
                    let _ = p.child.kill(); *guard = None;
                    return Err("iPhone did not answer in time (helper restarted) – check cable and unlock the iPhone".into());
                }
                Err(RecvTimeoutError::Disconnected) => { *guard = None; return Err(format!("iPhone helper stopped – try again. {}", log_tail(400).trim())); }
            }
        }
    }

    fn poll(&self) {
        let r = self.request(json!({ "op": "list" }), Duration::from_secs(45));
        let mut s = self.seen.lock().unwrap();
        s.polls += 1;
        s.at = Some(Instant::now());
        match r {
            Ok(v) => {
                s.devices = v["devices"].as_array().cloned().unwrap_or_default();
                s.note = v.get("note").and_then(Value::as_str).map(str::to_owned);
                s.error = None;
            }
            Err(e) => { s.error = Some(e); }
        }
    }
}

impl IosHelper {
    /// Use the helper when it is installed and Xcode's devicectl is not usable (or when forced).
    pub fn enabled(&self) -> bool {
        if !helper_install::installed() { return false; }
        match std::env::var("GPSTORNER_IOS_BACKEND").as_deref() {
            Ok("helper") => true,
            Ok("xcode") => false,
            _ => !cfg!(target_os = "macos") || !devicectl_available(),
        }
    }

    /// Start the background watcher once: it asks the helper for connected iPhones every 2 s.
    fn ensure_watcher(&self) {
        let inner = self.inner.clone();
        self.inner.watcher.get_or_init(move || {
            std::thread::spawn(move || loop {
                inner.poll();
                let failing = inner.seen.lock().unwrap().error.is_some();
                std::thread::sleep(Duration::from_secs(if failing { 5 } else { 2 }));
            });
        });
    }

    /// Send one request and wait for its answer. The first `set` on a device can take a while
    /// (tunnel + Developer Disk Image download/mount), hence the generous timeouts.
    pub fn request(&self, req: Value, timeout: Duration) -> Result<Value, String> { self.inner.request(req, timeout) }

    pub fn shutdown(&self) {
        // closing stdin makes the helper clear every active simulation and exit
        if let Some(mut p) = self.inner.proc.lock().unwrap().take() {
            drop(p.stdin);
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(15) { if p.child.try_wait().ok().flatten().is_some() { return; } std::thread::sleep(Duration::from_millis(100)); }
            let _ = p.child.kill();
        }
    }

    fn error_device(msg: &str) -> Device {
        Device {
            id: "ios-helper-status".into(), name: "iPhone helper".into(), model: "GPSTorner iPhone helper".into(),
            os: "iOS".into(), os_version: String::new(), kind: "ios-device".into(), connection: "usb".into(),
            state: "error".into(), detail: Some(msg.into()), capabilities: Capabilities::NONE,
            driver: "ios-helper".into(), simulated: None, last_sync: None,
        }
    }
}

fn devicectl_available() -> bool {
    static AVAIL: OnceLock<bool> = OnceLock::new();
    *AVAIL.get_or_init(|| crate::exec::run("xcrun", &["--find", "devicectl"], Duration::from_secs(10)).code == 0)
}

/// Map one helper device entry to the shared device shape.
pub fn to_device(v: &Value) -> Option<Device> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_owned);
    let udid = s("udid")?;
    let state = s("state").unwrap_or_else(|| "connected".into());
    Some(Device {
        id: udid,
        name: s("name").unwrap_or_else(|| "iPhone".into()),
        model: s("model").filter(|m| !m.is_empty()).unwrap_or_else(|| "iPhone".into()),
        os: "iOS".into(),
        os_version: s("version").unwrap_or_default(),
        kind: "ios-device".into(),
        connection: s("connection").unwrap_or_else(|| "usb".into()),
        state,
        detail: s("detail"),
        capabilities: Capabilities::FULL,
        driver: "ios-helper".into(),
        simulated: None,
        last_sync: None,
    })
}

impl Driver for IosHelper {
    fn name(&self) -> &'static str { "ios-helper" }

    fn tools(&self) -> Map<String, Value> {
        let mut m = Map::new();
        let st = helper_install::status();
        let v = if st.installed {
            let mut t = tool(true, Some(format!("pymobiledevice3 {}", st.version.unwrap_or_default())), None);
            if let Some(e) = self.inner.seen.lock().unwrap().error.clone() { t["detail"] = json!(e); }
            t
        } else {
            tool(false, None, Some("Not installed – needed for iPhone without Xcode"))
        };
        m.insert("ios-helper".into(), v);
        m
    }

    fn list(&self) -> Vec<Device> {
        if !self.enabled() { return vec![]; }
        self.ensure_watcher();
        // first call after start: give the helper a moment so the first answer is not empty
        let start = Instant::now();
        while self.inner.seen.lock().unwrap().polls == 0 && start.elapsed() < Duration::from_secs(8) { std::thread::sleep(Duration::from_millis(100)); }
        let s = self.inner.seen.lock().unwrap().clone();
        let mut out: Vec<Device> = s.devices.iter().filter_map(to_device).collect();
        // never hide a failure: show it as a status row so the user (and we) can see what is wrong
        if out.is_empty() { if let Some(e) = s.error.as_deref().or(s.note.as_deref()) { out.push(Self::error_device(e)); } }
        out
    }

    fn diagnostics(&self) -> Option<Value> {
        if !helper_install::installed() { return None; }
        let s = self.inner.seen.lock().unwrap().clone();
        let probe = self.request(json!({ "op": "diag" }), Duration::from_secs(60)).unwrap_or_else(|e| json!({ "error": e }));
        Some(json!({
            "enabled": self.enabled(),
            "watcherPolls": s.polls,
            "lastListAgoMs": s.at.map(|a| a.elapsed().as_millis() as u64),
            "lastDevices": s.devices,
            "lastError": s.error,
            "lastNote": s.note,
            "probe": probe,
            "log": log_tail(4000),
        }))
    }

    fn set_location(&self, dev: &Device, lat: f64, lng: f64) -> Result<(), String> {
        self.request(json!({ "op": "set", "udid": dev.id, "lat": lat, "lng": lng }), Duration::from_secs(180)).map(|_| ())
    }

    fn clear_location(&self, dev: &Device) -> Result<(), String> {
        self.request(json!({ "op": "clear", "udid": dev.id }), Duration::from_secs(90)).map(|_| ())
    }

    fn shutdown(&self) { IosHelper::shutdown(self); }

    fn reveal_developer_mode(&self, dev: &Device) -> Result<(), String> {
        self.request(json!({ "op": "reveal", "udid": dev.id }), Duration::from_secs(40)).map(|_| ())
    }
}
