//! One-click installer for the iPhone helper (no Xcode needed):
//!   1. a private, standalone Python (python-build-standalone, PSF licence) from GitHub releases,
//!   2. pymobiledevice3 (GPL-3.0) from PyPI into that Python,
//!   3. the GPSTorner helper script.
//! Everything goes into GPSTorner's own folder; nothing system-wide is changed, no admin rights.
//! Tools used: `curl` and `tar` (built into macOS, Windows 10+ and Linux).
use crate::exec::run;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

/// Fallback Python build (python-build-standalone release tag + CPython version).
const PINNED_TAG: &str = "20241016";
const PINNED_PY: &str = "3.12.7";

pub const HELPER_SCRIPT: &str = include_str!("../helper/gpstorner_ios_helper.py");

pub fn base_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("GPSTORNER_HELPER_DIR") { return PathBuf::from(d); }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    if cfg!(target_os = "macos") { home.join("Library/Application Support/GPSTorner/ios-helper") }
    else if cfg!(windows) { std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or(home).join("GPSTorner\\ios-helper") }
    else { home.join(".local/share/GPSTorner/ios-helper") }
}

pub fn python_path() -> PathBuf {
    let d = base_dir().join("python");
    if cfg!(windows) { d.join("python.exe") } else { d.join("bin/python3") }
}
pub fn script_path() -> PathBuf { base_dir().join("gpstorner_ios_helper.py") }

fn marker() -> PathBuf { base_dir().join("installed.json") }

pub fn installed() -> bool { python_path().exists() && script_path().exists() && marker().exists() }

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub installed: bool,
    pub installing: bool,
    pub step: Option<String>,
    pub error: Option<String>,
    pub version: Option<String>,
    pub dir: String,
}

static STATE: Mutex<(bool, Option<String>, Option<String>)> = Mutex::new((false, None, None)); // installing, step, error

pub fn status() -> Status {
    let s = STATE.lock().unwrap().clone();
    let version = std::fs::read_to_string(marker()).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v["pymobiledevice3"].as_str().map(str::to_owned));
    Status { installed: installed(), installing: s.0, step: s.1, error: s.2, version, dir: base_dir().to_string_lossy().into() }
}

fn set_step(step: &str) { STATE.lock().unwrap().1 = Some(step.into()); }

fn triple() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some("aarch64-apple-darwin"),
        ("macos", "x86_64") => Some("x86_64-apple-darwin"),
        ("windows", "x86_64") => Some("x86_64-pc-windows-msvc"),
        ("windows", "aarch64") => Some("aarch64-pc-windows-msvc"),
        ("linux", "x86_64") => Some("x86_64-unknown-linux-gnu"),
        ("linux", "aarch64") => Some("aarch64-unknown-linux-gnu"),
        _ => None,
    }
}

/// Pick the newest CPython 3.12 "install_only" build for this machine from a releases JSON.
pub fn pick_python_asset(release_json: &str, triple: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(release_json).ok()?;
    let suffix = format!("-{triple}-install_only.tar.gz");
    v["assets"].as_array()?.iter()
        .filter_map(|a| Some((a["name"].as_str()?, a["browser_download_url"].as_str()?)))
        .filter(|(n, _)| (n.starts_with("cpython-3.12.") || n.starts_with("cpython-3.13.")) && n.ends_with(&suffix) && !n.contains("freethreaded"))
        .map(|(_, u)| u.to_string())
        .next()
}

fn fail(msg: String) -> Result<(), String> { Err(msg) }

fn install_inner() -> Result<(), String> {
    let dir = base_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let long = Duration::from_secs(900);
    if !python_path().exists() {
        set_step("Downloading Python (≈ 30 MB)…");
        let triple = triple().ok_or("This computer type is not supported by the iPhone helper")?;
        let rel = run("curl", &["-fsSL", "-H", "Accept: application/vnd.github+json", "https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest"], Duration::from_secs(60));
        // newest build via the GitHub API; a pinned, known release if the API is unavailable (rate limit)
        let url = (rel.code == 0).then(|| pick_python_asset(&rel.stdout, triple)).flatten()
            .unwrap_or_else(|| format!("https://github.com/astral-sh/python-build-standalone/releases/download/{PINNED_TAG}/cpython-{PINNED_PY}%2B{PINNED_TAG}-{triple}-install_only.tar.gz"));
        let archive = dir.join("python.tar.gz");
        let dl = run("curl", &["-fsSL", "-o", &archive.to_string_lossy(), &url], long);
        if dl.code != 0 { return fail(format!("Python download failed: {}", crate::exec::tail(&dl, 300))); }
        set_step("Unpacking Python…");
        let x = run("tar", &["-xzf", &archive.to_string_lossy(), "-C", &dir.to_string_lossy()], long);
        let _ = std::fs::remove_file(&archive);
        if x.code != 0 || !python_path().exists() { return fail(format!("Unpacking failed: {}", crate::exec::tail(&x, 300))); }
    }
    set_step("Installing pymobiledevice3 (open source, GPL-3.0)…");
    let py = python_path();
    // Ready-made packages only (no compiling): newer releases of some libraries (e.g. cryptography)
    // no longer ship builds for Intel Macs, so pip must pick the newest version that has one.
    let base = ["-m", "pip", "install", "--disable-pip-version-check", "--no-warn-script-location", "--upgrade"];
    let mut args: Vec<&str> = base.to_vec();
    args.extend(["--only-binary=:all:", "pymobiledevice3"]);
    let mut pip = run(&py.to_string_lossy(), &args, long);
    if pip.code != 0 {
        // fall back to letting pip build what it must (needs compilers; last resort)
        let mut args: Vec<&str> = base.to_vec();
        args.extend(["--prefer-binary", "pymobiledevice3"]);
        let second = run(&py.to_string_lossy(), &args, long);
        if second.code != 0 { pip.stderr = format!("{}\n--- retry ---\n{}", pip.stderr, second.stderr); } else { pip = second; }
    }
    if pip.code != 0 { return fail(format!("Installing pymobiledevice3 failed: {}", crate::exec::tail(&pip, 600))); }
    std::fs::write(script_path(), HELPER_SCRIPT).map_err(|e| e.to_string())?;
    set_step("Checking…");
    let check = run(&py.to_string_lossy(), &["-c", "import importlib.metadata as m, pymobiledevice3.services.dvt.instruments.location_simulation; print(m.version('pymobiledevice3'))"], Duration::from_secs(120));
    if check.code != 0 { return fail(format!("Helper check failed: {}", crate::exec::tail(&check, 400))); }
    let ver = check.stdout.trim().to_string();
    std::fs::write(marker(), serde_json::json!({ "pymobiledevice3": ver }).to_string()).map_err(|e| e.to_string())?;
    Ok(())
}

/// Start installing in the background. Returns false if an install is already running.
pub fn start_install() -> bool {
    {
        let mut s = STATE.lock().unwrap();
        if s.0 { return false; }
        *s = (true, Some("Starting…".into()), None);
    }
    std::thread::spawn(|| {
        let r = install_inner();
        let mut s = STATE.lock().unwrap();
        *s = (false, None, r.err());
    });
    true
}
