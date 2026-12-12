# Compatibility matrix / Přehled kompatibility

Legend: ✅ implemented and tested here · 🟡 implemented, **not yet tested on real hardware/OS** · 🔧 source only, needs build · ❌ not possible

| Target | Mechanism | Status | Evidence |
|---|---|---|---|
| Web app – Chrome (desktop + mobile emulation) | in-app simulation | ✅ | `tests/e2e/run.mjs` – 34/34 in headless Chrome, 8 viewports |
| Web app – Safari / Firefox / Edge | in-app simulation | 🟡 | standard web APIs only; not run in those browsers yet |
| iPhone (iOS 17+, incl. iPhone 16 Plus / iOS 27) via Mac | `xcrun devicectl device simulate location coordinate/clear` | 🟡 | command syntax taken from Xcode 27 user reports; bridge tested with recorded fake `xcrun` |
| iOS Simulator via Mac | `xcrun simctl location <udid> set/clear` | 🟡 | same – fake binary tests |
| Xcode scheme / GPX replay | timed `<wpt><time>` GPX export | ✅ (file format) | unit test `xcode gpx has timed waypoints` |
| Android emulator | `adb emu geo fix <lng> <lat>` | 🟡 | fake `adb` tests |
| Android phone | mock location provider app + adb broadcast | 🔧 | app source pending (phase 9) |
| macOS desktop app (Tauri) | wraps web app + bridge | 🔧 | phase 6 |
| Windows desktop app | wraps web app; Android only | 🔧 | phase 9 |
| iPhone without a computer | – | ❌ | iOS has no public API for apps to set the system location |
| iPhone from Windows | – | ❌ | `devicectl` is macOS-only |

GPSTorner never claims a system location change it cannot perform: in the browser the status always reads
“In GPSTorner only”; device states come from the platform tools.
