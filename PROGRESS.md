# GPSTorner – progress

Last update: 2026-12-12 (stage 2)

| Phase | Scope | Status |
|---|---|---|
| 1 | Feasibility: iOS/Android/desktop mechanisms (docs/FEASIBILITY.md) | Done |
| 2 | Architecture, monorepo, design tokens, branding | Done |
| 3 | Simulation engine (teleport, routes, joystick, walk-around, flight, scheduler, formats) | Done – 67 unit tests |
| 4 | Web app (map UI, all modes, saved places, history, import/export, CZ/EN, light/dark, mobile layout) | Done – 34 e2e tests |
| 5 | Device manager + local Bridge (devicectl / simctl / adb / Android mock provider) | Done – 8 unit + 7 integration tests (fake tools) |
| 6 | Website + docs (CZ/EN) | Done – browser-checked at 390 and 1440 px |
| 7 | Security & privacy (CSP, local-only data, bridge token/host/CORS checks, safe imports) | Done |
| 8 | Netlify build (`releases/GPSTorner-Netlify.zip`) | Done |
| 9 | Desktop app (Tauri 2) + native Rust bridge | Done – Linux .deb built & launched; macOS/Windows via CI workflow (not run yet) |
| 10 | iOS location-checker app (SwiftUI, Xcode project) | Source done – not compiled (needs Xcode) |
| 11 | Android app (Kotlin, mock-location provider + bridge receiver) | Source done – Kotlin compiles; APK needs Android SDK |
| 12 | Cross-browser / real-device testing | Needs user hardware |
| 13 | Final audit & release bundle | Pending |

## Not verified yet (honest list)
- No real iPhone, Mac, Windows PC or Android phone was available – Bridge drivers were tested only against fake `xcrun`/`adb` binaries that mimic the documented CLI.
- Only Chromium was tested (headless Chrome). Safari, Firefox, Edge untested.
- Map tiles, Photon, Nominatim and OSRM are blocked in the build sandbox; tests mock them. Live providers untested from here.
- macOS .dmg, Windows .exe, Android .apk and the iOS app were NOT built here (no macOS/Windows machine, Google's Android repository is blocked in this sandbox). `.github/workflows/build.yml` builds them on GitHub runners; that workflow has not been run yet.
- The only native installer produced and launched is the Linux .deb (under Xvfb, with fake xcrun/adb).
