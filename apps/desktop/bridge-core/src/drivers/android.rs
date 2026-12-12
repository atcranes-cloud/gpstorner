//! Android support via the official Android SDK platform tools (adb):
//!  - Emulators: `adb -s emulator-NNNN emu geo fix <lng> <lat>` (console command, longitude first)
//!  - Physical devices: the GPSTorner Android app must be installed and selected in
//!    Developer options → "Select mock location app". The bridge sends explicit broadcasts that the
//!    app's mock provider applies via LocationManager test providers.
use crate::device::{tool, Capabilities, Device, Driver};
use crate::exec::{fmt, run, tail};
use serde_json::{Map, Value};
use std::time::Duration;

pub const ANDROID_PKG: &str = "cz.gpstorner.android";
const RECEIVER: &str = "cz.gpstorner.android/.bridge.BridgeCommandReceiver";
const T: Duration = Duration::from_secs(20);

pub struct Android;

fn adb() -> String { std::env::var("ADB").unwrap_or_else(|_| "adb".into()) }

fn valid_serial(s: &str) -> bool { !s.is_empty() && s.len() <= 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || "._:-".contains(c)) }

/// One parsed line of `adb devices -l`: (serial, status, rest)
pub fn parse_adb_devices(out: &str) -> Vec<(String, String, String)> {
    out.lines().skip(1).filter_map(|line| {
        let mut it = line.trim().splitn(3, char::is_whitespace);
        let serial = it.next()?.to_string();
        let rest = line.trim()[serial.len()..].trim_start();
        let status = rest.split_whitespace().next()?.to_string();
        if !["device", "unauthorized", "offline"].contains(&status.as_str()) || !valid_serial(&serial) { return None; }
        Some((serial, status.clone(), rest[status.len()..].trim().to_string()))
    }).collect()
}

impl Driver for Android {
    fn name(&self) -> &'static str { "android" }

    fn tools(&self) -> Map<String, Value> {
        let r = run(&adb(), &["version"], T);
        let mut m = Map::new();
        m.insert("adb".into(), tool(r.code == 0, r.stdout.lines().next().map(|l| l.trim().into()), Some("Install Android SDK Platform-Tools and add adb to PATH")));
        m
    }

    fn list(&self) -> Vec<Device> {
        let adb = adb();
        let r = run(&adb, &["devices", "-l"], T);
        if r.code != 0 { return vec![]; }
        let mut out = vec![];
        for (serial, status, rest) in parse_adb_devices(&r.stdout) {
            let emulator = serial.starts_with("emulator-");
            let model = rest.split_whitespace().find_map(|p| p.strip_prefix("model:")).map(|m| m.replace('_', " ")).unwrap_or_else(|| "Android device".into());
            let connection = if emulator { "local" } else if serial.rsplit_once(':').is_some_and(|(_, p)| p.chars().all(|c| c.is_ascii_digit())) { "network" } else { "usb" };
            let mut d = Device {
                id: serial.clone(), name: model.clone(), model, os: "Android".into(), os_version: String::new(),
                kind: if emulator { "android-emulator" } else { "android-device" }.into(), connection: connection.into(),
                state: "connected".into(), detail: None, capabilities: Capabilities::FULL, driver: "android".into(), simulated: None, last_sync: None,
            };
            if status == "unauthorized" { d.state = "permission-required".into(); d.detail = Some("Accept the \"Allow USB debugging\" prompt on the device.".into()); out.push(d); continue; }
            if status == "offline" { d.state = "disconnected".into(); d.detail = Some("Device offline – reconnect the cable.".into()); out.push(d); continue; }
            d.os_version = run(&adb, &["-s", &serial, "shell", "getprop", "ro.build.version.release"], T).stdout.trim().into();
            if emulator { out.push(d); continue; }
            let pkg = run(&adb, &["-s", &serial, "shell", "pm", "path", ANDROID_PKG], T);
            if !pkg.stdout.contains("package:") {
                d.state = "unsupported".into();
                d.detail = Some("Install the GPSTorner Android app to control this device.".into());
                d.capabilities = Capabilities::NONE;
                out.push(d); continue;
            }
            let op = run(&adb, &["-s", &serial, "shell", "appops", "get", ANDROID_PKG, "android:mock_location"], T);
            if !op.stdout.to_lowercase().contains("allow") {
                d.state = "permission-required".into();
                d.detail = Some("Developer options → Select mock location app → GPSTorner.".into());
            }
            out.push(d);
        }
        out
    }

    fn set_location(&self, dev: &Device, lat: f64, lng: f64) -> Result<(), String> {
        let (la, ln) = (fmt(lat)?, fmt(lng)?);
        let set_action = format!("{ANDROID_PKG}.SET_LOCATION");
        let r = if dev.kind == "android-emulator" {
            run(&adb(), &["-s", &dev.id, "emu", "geo", "fix", &ln, &la], T)
        } else {
            run(&adb(), &["-s", &dev.id, "shell", "am", "broadcast", "-n", RECEIVER, "-a", &set_action, "--es", "lat", &la, "--es", "lng", &ln], T)
        };
        let all = format!("{}{}", r.stdout, r.stderr);
        if r.code != 0 || all.contains("KO") || all.to_lowercase().contains("error") {
            let t = tail(&r, 300);
            return Err(if t.is_empty() { "adb command failed".into() } else { t });
        }
        Ok(())
    }

    fn clear_location(&self, dev: &Device) -> Result<(), String> {
        // The emulator keeps its last fix; there is no "real" GPS to restore.
        if dev.kind == "android-emulator" { return Ok(()); }
        let action = format!("{ANDROID_PKG}.CLEAR_LOCATION");
        let r = run(&adb(), &["-s", &dev.id, "shell", "am", "broadcast", "-n", RECEIVER, "-a", &action], T);
        if r.code != 0 { let t = tail(&r, 300); return Err(if t.is_empty() { "adb command failed".into() } else { t }); }
        Ok(())
    }
}
