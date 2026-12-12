//! Standalone headless bridge: `gpstorner-bridge [start|doctor|devices] [--port N] [--token CODE] [--allow-origin URL]... [--static DIR]`
use gpstorner_bridge::{token, Bridge, Config, VERSION};
use std::path::PathBuf;
use std::sync::mpsc;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let opt = |k: &str| args.iter().position(|a| a == &format!("--{k}")).and_then(|i| args.get(i + 1)).cloned();
    let multi = |k: &str| args.windows(2).filter(|w| w[0] == format!("--{k}")).map(|w| w[1].clone()).collect::<Vec<_>>();
    let cmd = args.first().filter(|a| !a.starts_with("--")).map(String::as_str).unwrap_or("start");
    if args.iter().any(|a| a == "--help" || a == "-h") {
        println!("GPSTorner Bridge {VERSION}\n\nUsage: gpstorner-bridge [start|doctor|devices] [options]\n  --port <n>            port on 127.0.0.1 (default 7420)\n  --token <code>        fixed pairing code (default: random each start)\n  --allow-origin <url>  allow a hosted web app origin (repeatable)\n  --static <dir>        serve the web app from this folder");
        return;
    }
    let cfg = Config::default();
    if cmd == "doctor" || cmd == "devices" {
        println!("GPSTorner Bridge {VERSION} on {} {}\n", std::env::consts::OS, std::env::consts::ARCH);
        if cmd == "doctor" {
            for d in &cfg.drivers { for (k, v) in d.tools() { let ok = v["available"] == true; println!("{} {k:<10} {}", if ok { "✓" } else { "✗" }, v.get("version").or(v.get("detail")).and_then(|x| x.as_str()).unwrap_or("")); } }
            println!();
        }
        let devices: Vec<_> = cfg.drivers.iter().flat_map(|d| d.list()).collect();
        if cmd == "devices" { println!("{}", serde_json::to_string_pretty(&devices).unwrap()); }
        else if devices.is_empty() { println!("No devices detected."); }
        else { for d in devices { println!("• {} – {} {} – {} – {}{}", d.name, d.os, d.os_version, d.kind, d.state, d.detail.map(|x| format!(" ({x})")).unwrap_or_default()); } }
        return;
    }
    let port: u16 = opt("port").map(|p| p.parse().unwrap_or_else(|_| { eprintln!("Invalid --port"); std::process::exit(1) })).unwrap_or(7420);
    let tok = opt("token").map(|t| t.to_uppercase()).unwrap_or_else(|| token::make_token(8));
    if !token::valid_token(&tok) { eprintln!("Token must be 6–32 letters/digits"); std::process::exit(1); }
    let static_dir = opt("static").map(PathBuf::from).or_else(|| {
        let exe = std::env::current_exe().ok()?;
        let p = exe.parent()?.join("web");
        p.join("index.html").exists().then_some(p)
    });
    let allow = multi("allow-origin");
    let bridge = match Bridge::start(Config { port, token: tok.clone(), allow_origins: allow.clone(), static_dir: static_dir.clone(), ..cfg }) {
        Ok(b) => b,
        Err(e) => { eprintln!("{e}"); std::process::exit(1); }
    };
    println!("\n  GPSTorner Bridge {VERSION}\n  ─────────────────────────────────────────────\n  App:           {}\n  Pairing code:  {}\n  Listening on:  127.0.0.1:{} (this computer only)\n  Allowed sites: {}\n\n  Open the App link above (pairs automatically), or: Devices → enter the pairing code → Connect.\n  Press Ctrl+C to stop. Active device simulations are cleared on exit.\n",
        if static_dir.is_some() { format!("http://127.0.0.1:{}/#pair={}", bridge.port, tok) } else { "(web app not bundled – use the hosted app)".into() },
        tok, bridge.port, std::iter::once("localhost".to_string()).chain(allow).collect::<Vec<_>>().join(", "));
    use std::io::Write;
    let _ = std::io::stdout().flush();
    let (tx, rx) = mpsc::channel();
    ctrlc::set_handler(move || { let _ = tx.send(()); }).expect("signal handler");
    let _ = rx.recv();
    println!("\nClearing simulated locations…");
    for (id, r) in bridge.stop() { println!("  {id}: {}", match r { Ok(()) => "cleared".into(), Err(e) => format!("FAILED – {e}") }); }
}

