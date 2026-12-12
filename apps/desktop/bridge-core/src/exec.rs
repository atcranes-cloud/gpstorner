//! Run external developer tools WITHOUT a shell – arguments are passed as a vector, so no
//! shell injection is possible. Every call has a timeout and a bounded output buffer.
use std::io::Read;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Default)]
pub struct Output {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
    /// The binary was not found on PATH.
    pub missing: bool,
}

const MAX_OUTPUT: u64 = 8 * 1024 * 1024;

pub fn run(cmd: &str, args: &[&str], timeout: Duration) -> Output {
    let mut command = Command::new(cmd);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = match command.spawn() {
        Ok(c) => c,
        Err(e) => {
            return Output { code: -1, stdout: String::new(), stderr: e.to_string(), missing: e.kind() == std::io::ErrorKind::NotFound };
        }
    };
    let mut out = child.stdout.take().expect("stdout piped");
    let mut err = child.stderr.take().expect("stderr piped");
    let t_out = thread::spawn(move || { let mut s = Vec::new(); let _ = (&mut out).take(MAX_OUTPUT).read_to_end(&mut s); s });
    let t_err = thread::spawn(move || { let mut s = Vec::new(); let _ = (&mut err).take(MAX_OUTPUT).read_to_end(&mut s); s });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) if start.elapsed() >= timeout => { let _ = child.kill(); let _ = child.wait(); break None; }
            Ok(None) => thread::sleep(Duration::from_millis(15)),
            Err(_) => break None,
        }
    };
    let stdout = String::from_utf8_lossy(&t_out.join().unwrap_or_default()).into_owned();
    let mut stderr = String::from_utf8_lossy(&t_err.join().unwrap_or_default()).into_owned();
    let code = match status {
        Some(st) => st.code().unwrap_or(-1),
        None => { stderr.push_str(&format!("\ntimed out after {}s", timeout.as_secs())); -1 }
    };
    Output { code, stdout, stderr, missing: false }
}

/// Fixed 7-decimal formatting (~1 cm), identical to the Node bridge (`toFixed(7)`).
pub fn fmt(n: f64) -> Result<String, String> {
    if !n.is_finite() { return Err("Invalid number".into()); }
    Ok(format!("{:.7}", n))
}

/// Last few non-empty lines of a failed command, trimmed for display.
pub fn tail(o: &Output, max: usize) -> String {
    let src = if o.stderr.trim().is_empty() { &o.stdout } else { &o.stderr };
    let lines: Vec<&str> = src.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let s = lines[lines.len().saturating_sub(3)..].join(" ");
    s.chars().take(max).collect()
}

/// Apps started from Finder/Dock (macOS) or the Start menu get a minimal PATH, so developer tools
/// installed by Homebrew or Android Studio are not found. Add their standard install locations.
pub fn ensure_tool_path() {
    let mut extra: Vec<std::path::PathBuf> = vec![];
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(std::path::PathBuf::from);
    for var in ["ANDROID_HOME", "ANDROID_SDK_ROOT"] {
        if let Some(p) = std::env::var_os(var) { extra.push(std::path::PathBuf::from(p).join("platform-tools")); }
    }
    if cfg!(target_os = "macos") {
        for p in ["/usr/bin", "/opt/homebrew/bin", "/usr/local/bin"] { extra.push(p.into()); }
        // devicectl ships only with full Xcode. If the active developer dir is the Command Line Tools
        // but Xcode is installed, use Xcode (same effect as `sudo xcode-select -s`, for GPSTorner only).
        if std::env::var_os("DEVELOPER_DIR").is_none() {
            let active = run("xcode-select", &["-p"], Duration::from_secs(5)).stdout;
            if !active.contains(".app/") {
                let mut apps: Vec<_> = std::fs::read_dir("/Applications").into_iter().flatten().flatten()
                    .map(|e| e.path()).filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("Xcode") && n.ends_with(".app")))
                    .map(|p| p.join("Contents/Developer")).filter(|p| p.is_dir()).collect();
                apps.sort(); // "Xcode.app" sorts before "Xcode-beta.app"? prefer exact Xcode.app below
                let pick = apps.iter().find(|p| p.starts_with("/Applications/Xcode.app")).or(apps.first()).cloned();
                if let Some(dev) = pick { std::env::set_var("DEVELOPER_DIR", dev); }
            }
        }
        if let Some(h) = &home { extra.push(h.join("Library/Android/sdk/platform-tools")); }
    } else if cfg!(windows) {
        if let Some(l) = std::env::var_os("LOCALAPPDATA") { extra.push(std::path::PathBuf::from(l).join("Android\\Sdk\\platform-tools")); }
    } else if let Some(h) = &home {
        extra.push(h.join("Android/Sdk/platform-tools"));
        extra.push("/usr/local/bin".into());
    }
    let current: Vec<std::path::PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    let mut all = current.clone();
    for e in extra { if e.is_dir() && !all.contains(&e) { all.push(e); } }
    if all.len() != current.len() {
        if let Ok(joined) = std::env::join_paths(&all) { std::env::set_var("PATH", joined); }
    }
}
