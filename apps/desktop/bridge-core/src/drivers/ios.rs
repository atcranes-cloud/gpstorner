//! iOS support – only Apple's own developer tooling (Xcode command line tools):
//!  - Physical devices (Xcode 15+/CoreDevice): `xcrun devicectl list devices --json-output <file>`
//!      set:   `xcrun devicectl device simulate location coordinate -d <id> --latitude <lat> --longitude <lng>`
//!      clear: `xcrun devicectl device simulate location clear -d <id>`
//!    Requirements: device paired/trusted with this Mac, Developer Mode on.
//!  - Simulators: `xcrun simctl list devices booted -j`; `xcrun simctl location <udid> set <lat>,<lng> | clear`
use crate::device::{tool, Capabilities, Device, Driver};
use crate::exec::{fmt, run, tail, Output};
use serde_json::{Map, Value};
use std::time::Duration;

pub struct Ios;

fn enabled() -> bool { cfg!(target_os = "macos") || std::env::var_os("GPSTORNER_FORCE_IOS").is_some() }
const SHORT: Duration = Duration::from_secs(20);
const LONG: Duration = Duration::from_secs(30);

fn s(v: &Value, k: &str) -> Option<String> { v.get(k).and_then(Value::as_str).map(str::to_owned) }

/// Parse `devicectl list devices --json-output` content.
pub fn parse_devicectl(json: &str) -> Vec<Device> {
    let Ok(data) = serde_json::from_str::<Value>(json) else { return vec![] };
    let mut out = vec![];
    for d in data.pointer("/result/devices").and_then(Value::as_array).into_iter().flatten() {
        let props = d.get("deviceProperties").cloned().unwrap_or_default();
        let hw = d.get("hardwareProperties").cloned().unwrap_or_default();
        let conn = d.get("connectionProperties").cloned().unwrap_or_default();
        let platform = s(&hw, "platform");
        if let Some(p) = &platform { if !p.contains("iOS") && !p.contains("iPadOS") { continue; } }
        let paired = s(&conn, "pairingState").as_deref() == Some("paired");
        let dev_mode = s(&props, "developerModeStatus");
        let transport = s(&conn, "transportType");
        let reachable = s(&conn, "tunnelState").as_deref() != Some("unavailable") && transport.is_some();
        let (state, detail) = if !paired {
            ("permission-required", Some("Unlock the device and tap \"Trust This Computer\"."))
        } else if dev_mode.as_deref().is_some_and(|m| m != "enabled") {
            ("permission-required", Some("Enable Settings → Privacy & Security → Developer Mode, then restart the device."))
        } else if !reachable {
            ("disconnected", Some("Device is paired but not currently reachable (connect by USB or join the same network)."))
        } else { ("connected", None) };
        let Some(id) = d.get("identifier").and_then(|v| v.as_str().map(str::to_owned).or_else(|| Some(v.to_string()))) else { continue };
        out.push(Device {
            id,
            name: s(&props, "name").or_else(|| s(&hw, "marketingName")).unwrap_or_else(|| "iOS device".into()),
            model: s(&hw, "marketingName").or_else(|| s(&hw, "productType")).unwrap_or_else(|| "iPhone".into()),
            os: platform.unwrap_or_else(|| "iOS".into()),
            os_version: s(&props, "osVersionNumber").unwrap_or_default(),
            kind: "ios-device".into(),
            connection: match transport.as_deref() { Some("wired") => "usb", Some("localNetwork") => "network", _ => "unknown" }.into(),
            state: state.into(),
            detail: detail.map(Into::into),
            capabilities: Capabilities::FULL,
            driver: "ios".into(),
            simulated: None,
            last_sync: None,
        });
    }
    out
}

/// Parse `simctl list devices booted -j`.
pub fn parse_simctl(json: &str) -> Vec<Device> {
    let Ok(data) = serde_json::from_str::<Value>(json) else { return vec![] };
    let mut out = vec![];
    for (runtime, list) in data.get("devices").and_then(Value::as_object).into_iter().flatten() {
        let ver = runtime.rsplit_once("iOS-").map(|(_, v)| { let p: Vec<&str> = v.split('-').collect(); if p.len() >= 2 { format!("{}.{}", p[0], p[1]) } else { String::new() } }).unwrap_or_default();
        for d in list.as_array().into_iter().flatten() {
            if s(d, "state").as_deref() != Some("Booted") { continue; }
            let (Some(udid), Some(name)) = (s(d, "udid"), s(d, "name")) else { continue };
            out.push(Device {
                id: udid, name: format!("{name} (Simulator)"), model: name, os: "iOS Simulator".into(), os_version: ver.clone(),
                kind: "ios-simulator".into(), connection: "local".into(), state: "connected".into(), detail: None,
                capabilities: Capabilities::FULL, driver: "ios".into(), simulated: None, last_sync: None,
            });
        }
    }
    out
}

fn explain(r: &Output) -> String {
    if r.missing { return "xcrun not found – install Xcode command line tools".into(); }
    let msg = tail(r, 400);
    let low = msg.to_lowercase();
    if low.contains("developer mode") { return format!("Developer Mode required: {msg}"); }
    if low.contains("not paired") || low.contains("pairing") { return format!("Device not paired/trusted: {msg}"); }
    if low.contains("locked") { return format!("Unlock the device and retry: {msg}"); }
    if msg.is_empty() { format!("Command failed (exit {})", r.code) } else { msg }
}

impl Driver for Ios {
    fn name(&self) -> &'static str { "ios" }

    fn tools(&self) -> Map<String, Value> {
        let mut m = Map::new();
        if !cfg!(target_os = "macos") && std::env::var_os("GPSTORNER_FORCE_IOS").is_none() {
            m.insert("xcrun".into(), tool(false, None, Some("iOS device control requires macOS with Xcode")));
            return m;
        }
        let x = run("xcrun", &["--version"], SHORT);
        let xc = run("xcodebuild", &["-version"], SHORT);
        let dc = run("xcrun", &["devicectl", "--version"], SHORT);
        m.insert("xcrun".into(), tool(x.code == 0, Some(x.stdout.trim().into()), Some("Install Xcode command line tools")));
        m.insert("xcode".into(), tool(xc.code == 0, xc.stdout.lines().next().map(|l| l.trim().into()), Some("Install Xcode from the Mac App Store and run: sudo xcode-select -s /Applications/Xcode.app")));
        m.insert("devicectl".into(), tool(dc.code == 0, Some(dc.stdout.trim().into()), Some("devicectl not available (Xcode 15+ required)")));
        m
    }

    fn list(&self) -> Vec<Device> {
        if !enabled() { return vec![]; }
        let mut out = vec![];
        let dir = std::env::temp_dir().join(format!("gpst-{}-{}", std::process::id(), crate::token::make_token(8)));
        if std::fs::create_dir(&dir).is_ok() {
            let file = dir.join("devices.json");
            let path = file.to_string_lossy().to_string();
            let r = run("xcrun", &["devicectl", "list", "devices", "--json-output", &path, "--quiet"], LONG);
            if r.code != 0 && !file.exists() {
                // older/newer devicectl builds may reject the flag order – retry with the plain form
                let _ = run("xcrun", &["devicectl", "list", "devices", "--json-output", &path], LONG);
            }
            if file.exists() { if let Ok(txt) = std::fs::read_to_string(&file) { out.extend(parse_devicectl(&txt)); } }
            let _ = std::fs::remove_dir_all(&dir);
        }
        let sim = run("xcrun", &["simctl", "list", "devices", "booted", "-j"], SHORT);
        if sim.code == 0 { out.extend(parse_simctl(&sim.stdout)); }
        out
    }

    fn set_location(&self, dev: &Device, lat: f64, lng: f64) -> Result<(), String> {
        let (la, ln) = (fmt(lat)?, fmt(lng)?);
        let r = if dev.kind == "ios-simulator" {
            run("xcrun", &["simctl", "location", &dev.id, "set", &format!("{la},{ln}")], SHORT)
        } else {
            run("xcrun", &["devicectl", "device", "simulate", "location", "coordinate", "-d", &dev.id, "--latitude", &la, "--longitude", &ln], LONG)
        };
        if r.code != 0 { Err(explain(&r)) } else { Ok(()) }
    }

    fn clear_location(&self, dev: &Device) -> Result<(), String> {
        let r = if dev.kind == "ios-simulator" {
            run("xcrun", &["simctl", "location", &dev.id, "clear"], SHORT)
        } else {
            run("xcrun", &["devicectl", "device", "simulate", "location", "clear", "-d", &dev.id], LONG)
        };
        if r.code != 0 { Err(explain(&r)) } else { Ok(()) }
    }
}
