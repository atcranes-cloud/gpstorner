# Troubleshooting / Řešení potíží

| Symptom | Cause | Fix |
|---|---|---|
| “Map style could not be loaded” | No internet or tile host blocked | App switches to an offline background; check connection / ad-blocker. |
| Search shows “rate limit” | Public Nominatim/Photon fair-use limit | Wait a moment, or set your own servers in Settings → Data providers. |
| Route falls back to straight lines | OSRM unreachable or no road route | Message shows the reason; try another mode or self-host OSRM. |
| Bridge: “Bridge unreachable” | Bridge not running / wrong port | Start `node app/src/cli.mjs`, check the URL in Devices. |
| Bridge: “Invalid pairing code” | Code changes at each start | Copy the new code from the terminal or start with `--token`. |
| Bridge: “Origin … not allowed” | Hosted site not allow-listed | Start Bridge with `--allow-origin https://your-site`. |
| Safari can’t reach Bridge from https site | Mixed-content protection | Open the app from the Bridge URL `http://127.0.0.1:7420`. |
| iPhone “Permission Required” | Not trusted or Developer Mode off | Trust the computer; enable Developer Mode and restart. |
| devicectl error “device is locked” | Device locked | Unlock the iPhone and retry. |
| Android phone “Unsupported” | GPSTorner Android app not installed | Install the APK and select it as mock location app. |
| Schedules didn’t run | Tab was closed or suspended | Schedules only run while GPSTorner is open and visible. |
