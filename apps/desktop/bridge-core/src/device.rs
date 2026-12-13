use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities { pub set_location: bool, pub clear_location: bool, pub gpx_replay: bool }

impl Capabilities {
    pub const FULL: Capabilities = Capabilities { set_location: true, clear_location: true, gpx_replay: false };
    pub const NONE: Capabilities = Capabilities { set_location: false, clear_location: false, gpx_replay: false };
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SimState { pub lat: f64, pub lng: f64, pub at: u64 }

/// Same JSON shape as `BridgeDevice` in packages/shared-types.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    pub model: String,
    pub os: String,
    pub os_version: String,
    /// ios-device | ios-simulator | android-device | android-emulator
    pub kind: String,
    /// usb | network | local | unknown
    pub connection: String,
    /// connected | disconnected | permission-required | unsupported | error | simulation-active
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub capabilities: Capabilities,
    pub driver: String,
    pub simulated: Option<SimState>,
    pub last_sync: Option<u64>,
}

pub trait Driver: Send + Sync {
    fn name(&self) -> &'static str;
    /// Tool availability report for /api/info.
    fn tools(&self) -> Map<String, Value>;
    fn list(&self) -> Vec<Device>;
    fn set_location(&self, dev: &Device, lat: f64, lng: f64) -> Result<(), String>;
    fn clear_location(&self, dev: &Device) -> Result<(), String>;
    /// Make the hidden "Developer Mode" switch appear in the iPhone's Settings (helper only).
    fn reveal_developer_mode(&self, _dev: &Device) -> Result<(), String> { Err("Not supported for this device".into()) }
    /// Called when the bridge stops (after clearing devices).
    fn shutdown(&self) {}
    /// Extra driver-specific diagnostics (e.g. raw helper output).
    fn diagnostics(&self) -> Option<Value> { None }
}

pub fn tool(available: bool, version: Option<String>, detail: Option<&str>) -> Value {
    let mut m = Map::new();
    m.insert("available".into(), Value::Bool(available));
    if let Some(v) = version.filter(|v| !v.is_empty()) { m.insert("version".into(), Value::String(v)); }
    if !available { if let Some(d) = detail { m.insert("detail".into(), Value::String(d.into())); } }
    Value::Object(m)
}
