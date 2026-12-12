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
