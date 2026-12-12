use gpstorner_bridge::drivers::{android::parse_adb_devices, ios::{parse_devicectl, parse_simctl}};
use gpstorner_bridge::{exec, token, Bridge, Config};
use std::io::{Read, Write};
use std::net::TcpStream;

#[test]
fn token_alphabet_and_compare() {
    for _ in 0..200 { let t = token::make_token(8); assert!(token::valid_token(&t)); assert!(!t.contains('0') && !t.contains('O') && !t.contains('1') && !t.contains('I')); }
    assert!(token::ct_eq("ABCDEFGH", "ABCDEFGH"));
    assert!(!token::ct_eq("ABCDEFGH", "ABCDEFGX"));
    assert!(!token::ct_eq("ABCDEFGH", "ABCDEFG"));
    assert!(!token::ct_eq("", "ABCDEFGH"));
    assert!(!token::valid_token("abc"));
}

#[test]
fn fmt_matches_js_to_fixed() {
    assert_eq!(exec::fmt(-74.006).unwrap(), "-74.0060000");
    assert_eq!(exec::fmt(50.0875).unwrap(), "50.0875000");
    assert!(exec::fmt(f64::NAN).is_err());
}

#[test]
fn devicectl_states_are_honest() {
    let json = r#"{"result":{"devices":[
      {"identifier":"A","deviceProperties":{"name":"Phone","osVersionNumber":"27.1","developerModeStatus":"enabled"},"hardwareProperties":{"marketingName":"iPhone 16 Plus","platform":"iOS"},"connectionProperties":{"pairingState":"paired","transportType":"wired","tunnelState":"connected"}},
      {"identifier":"B","deviceProperties":{"developerModeStatus":"disabled"},"hardwareProperties":{"platform":"iOS"},"connectionProperties":{"pairingState":"paired","transportType":"wired"}},
      {"identifier":"C","deviceProperties":{},"hardwareProperties":{"platform":"iOS"},"connectionProperties":{"pairingState":"unpaired"}},
      {"identifier":"D","deviceProperties":{},"hardwareProperties":{"platform":"iOS"},"connectionProperties":{"pairingState":"paired","tunnelState":"unavailable"}},
      {"identifier":"W","hardwareProperties":{"platform":"watchOS"}}]}}"#;
    let d = parse_devicectl(json);
    let st: Vec<(&str, &str)> = d.iter().map(|x| (x.id.as_str(), x.state.as_str())).collect();
    assert_eq!(st, vec![("A", "connected"), ("B", "permission-required"), ("C", "permission-required"), ("D", "disconnected")]);
    assert_eq!(d[0].connection, "usb");
    assert!(parse_devicectl("not json").is_empty());
}

#[test]
fn simctl_only_booted() {
    let d = parse_simctl(r#"{"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-27-0":[{"udid":"S1","name":"iPhone 16","state":"Booted"},{"udid":"S2","name":"iPhone SE","state":"Shutdown"}]}}"#);
    assert_eq!(d.len(), 1);
    assert_eq!(d[0].os_version, "27.0");
    assert_eq!(d[0].name, "iPhone 16 (Simulator)");
}

#[test]
fn adb_devices_parsing_rejects_weird_serials() {
    let out = "List of devices attached\nemulator-5554  device product:sdk model:Pixel_9\n192.168.1.5:5555 device model:SM_S928B\nZX unauthorized usb:1\nbad;rm device\n\n";
    let p = parse_adb_devices(out);
    let s: Vec<&str> = p.iter().map(|x| x.0.as_str()).collect();
    assert_eq!(s, vec!["emulator-5554", "192.168.1.5:5555", "ZX"]);
    assert_eq!(p[2].1, "unauthorized");
}

fn raw(port: u16, req: &str) -> String {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.write_all(req.as_bytes()).unwrap();
    let mut out = String::new();
    let _ = s.read_to_string(&mut out);
    out
}

#[test]
fn static_serving_blocks_traversal_and_rebinding() {
    let dir = std::env::temp_dir().join(format!("gpst-static-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("assets")).unwrap();
    std::fs::write(dir.join("index.html"), "<h1>app</h1>").unwrap();
    std::fs::write(dir.join("assets/a.js"), "x").unwrap();
    std::fs::write(std::env::temp_dir().join("gpst-secret.txt"), "secret").unwrap();
    let b = Bridge::start(Config { port: 0, token: "TESTTOKEN".into(), static_dir: Some(dir.clone()), drivers: vec![], ..Config::default() }).unwrap();
    let p = b.port;
    let ok = raw(p, &format!("GET /assets/a.js HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\nConnection: close\r\n\r\n"));
    assert!(ok.starts_with("HTTP/1.1 200") && ok.contains("immutable"), "{ok}");
    let trav = raw(p, &format!("GET /../gpst-secret.txt HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\nConnection: close\r\n\r\n"));
    assert!(!trav.contains("secret"), "{trav}");
    let enc = raw(p, &format!("GET /%2e%2e/gpst-secret.txt HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\nConnection: close\r\n\r\n"));
    assert!(!enc.contains("secret"), "{enc}");
    let rebind = raw(p, &format!("GET /api/ping HTTP/1.1\r\nHost: evil.example:{p}\r\nConnection: close\r\n\r\n"));
    assert!(rebind.starts_with("HTTP/1.1 421"), "{rebind}");
    let spa = raw(p, &format!("GET /app/routes HTTP/1.1\r\nHost: localhost:{p}\r\nConnection: close\r\n\r\n"));
    assert!(spa.contains("<h1>app</h1>"));
    let noauth = raw(p, &format!("GET /api/devices HTTP/1.1\r\nHost: localhost:{p}\r\nConnection: close\r\n\r\n"));
    assert!(noauth.starts_with("HTTP/1.1 401"));
    b.stop();
}

#[test]
fn python_asset_selection() {
    let json = r#"{"assets":[
      {"name":"cpython-3.12.9+20250101-aarch64-apple-darwin-debug-full.tar.zst","browser_download_url":"https://x/debug"},
      {"name":"cpython-3.13.1+20250101-aarch64-apple-darwin-freethreaded-install_only.tar.gz","browser_download_url":"https://x/ft"},
      {"name":"cpython-3.12.9+20250101-aarch64-apple-darwin-install_only.tar.gz","browser_download_url":"https://x/ok"},
      {"name":"cpython-3.12.9+20250101-x86_64-apple-darwin-install_only.tar.gz","browser_download_url":"https://x/intel"}]}"#;
    assert_eq!(gpstorner_bridge::helper_install::pick_python_asset(json, "aarch64-apple-darwin").as_deref(), Some("https://x/ok"));
    assert_eq!(gpstorner_bridge::helper_install::pick_python_asset(json, "x86_64-apple-darwin").as_deref(), Some("https://x/intel"));
    assert!(gpstorner_bridge::helper_install::pick_python_asset("{}", "x86_64-apple-darwin").is_none());
}

#[test]
fn helper_device_mapping() {
    let v = serde_json::json!({"udid":"00008140-001A2B3C4D5E6F70","name":"Max iPhone","model":"iPhone 16 Plus","version":"27.1","connection":"usb","state":"permission-required","detail":"Turn on Developer Mode"});
    let d = gpstorner_bridge::drivers::ios_helper::to_device(&v).unwrap();
    assert_eq!((d.driver.as_str(), d.kind.as_str(), d.state.as_str()), ("ios-helper", "ios-device", "permission-required"));
    assert!(gpstorner_bridge::drivers::ios_helper::to_device(&serde_json::json!({"name":"x"})).is_none());
}
