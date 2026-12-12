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
use std::sync::Mutex;
use std::time::{Duration, Instant};

struct Proc { child: Child, stdin: ChildStdin, rx: Receiver<Value>, next: u64 }

pub struct IosHelper { proc: Mutex<Option<Proc>> }

impl Default for IosHelper { fn default() -> Self { IosHelper { proc: Mutex::new(None) } } }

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

    fn spawn() -> Result<Proc, String> {
        let (py, script) = (helper_install::python_path(), helper_install::script_path());
        let mut cmd = Command::new(&py);
        cmd.arg(&script).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
        let mut child = cmd.spawn().map_err(|e| format!("Cannot start iPhone helper: {e}"))?;
        let stdin = child.stdin.take().ok_or("no stdin")?;
        let stdout = child.stdout.take().ok_or("no stdout")?;
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if let Ok(v) = serde_json::from_str::<Value>(&line) { if tx.send(v).is_err() { break; } }
            }
        });
        // wait for the "ready" line (python + pymobiledevice3 import)
        match rx.recv_timeout(Duration::from_secs(60)) {
            Ok(v) if v.get("ready").is_some() => {
                if let Some(e) = v.get("importError").and_then(Value::as_str) { let _ = child.kill(); return Err(format!("iPhone helper is broken ({e}) – reinstall it")); }
                Ok(Proc { child, stdin, rx, next: 1 })
            }
            _ => { let _ = child.kill(); Err("iPhone helper did not start".into()) }
        }
    }

    /// Send one request and wait for its answer. The first `set` on a device can take a while
    /// (tunnel + Developer Disk Image download/mount), hence the generous timeouts.
    pub fn request(&self, mut req: Value, timeout: Duration) -> Result<Value, String> {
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
                Err(RecvTimeoutError::Timeout) => { let _ = p.child.kill(); *guard = None; return Err("iPhone did not answer in time (helper restarted) – check cable and unlock the iPhone".into()); }
                Err(RecvTimeoutError::Disconnected) => { *guard = None; return Err("iPhone helper stopped – try again".into()); }
            }
        }
    }

    pub fn shutdown(&self) {
        // closing stdin makes the helper clear every active simulation and exit
        if let Some(mut p) = self.proc.lock().unwrap().take() {
            drop(p.stdin);
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(15) { if p.child.try_wait().ok().flatten().is_some() { return; } std::thread::sleep(Duration::from_millis(100)); }
            let _ = p.child.kill();
        }
    }
}

fn devicectl_available() -> bool { crate::exec::run("xcrun", &["--find", "devicectl"], Duration::from_secs(10)).code == 0 }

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
            tool(true, Some(format!("pymobiledevice3 {}", st.version.unwrap_or_default())), None)
        } else {
            tool(false, None, Some("Not installed – needed for iPhone without Xcode"))
        };
        m.insert("ios-helper".into(), v);
        m
    }

    fn list(&self) -> Vec<Device> {
        if !self.enabled() { return vec![]; }
        match self.request(json!({ "op": "list" }), Duration::from_secs(40)) {
            Ok(v) => v["devices"].as_array().into_iter().flatten().filter_map(to_device).collect(),
            Err(_) => vec![],
        }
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
