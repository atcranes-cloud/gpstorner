# Test results

Generated 2026-12-12. All runs below were actually executed in the build container (Linux, Node 22, headless Google Chrome).

## Summary

| Suite | Result |
|---|---|
| Simulation engine (Vitest) | 67 / 67 passed |
| Routing clients (Vitest) | 4 / 4 passed |
| Bridge unit (node:test, fake xcrun/adb) | 8 / 8 passed |
| Web app E2E (Chrome, mocked map/search/routing providers) | 34 / 34 passed |
| Bridge integration, Node bridge (real process + web UI in Chrome + fake tools) | 9 / 9 passed |
| Bridge integration, Rust bridge (same scenario) | 9 / 9 passed |
| Bridge API suite against the Rust binary (BRIDGE_BIN) | 8 / 8 passed |
| Rust bridge-core unit tests (parsers, token, traversal, DNS rebinding) | 6 / 6 passed |
| Desktop app (Linux .deb build, launched under Xvfb): bridge up, window renders app, set location → devicectl, SIGTERM → clear | passed (manual script) |
| Android Kotlin sources compiled with kotlinc 2.2.21 against Android 16 framework classes (Robolectric android-all) | compiled, 0 errors |
| Website (landing + docs, 390 & 1440 px): console errors, broken internal links, horizontal overflow | 0 / 0 / 0 |
| TypeScript (all packages) | clean |

## Web app E2E cases

- PASS loads without page errors
- PASS all sidebar sections open and render a panel heading
- PASS teleport via coordinates updates simulated position + history
- PASS invalid coordinates are rejected with a message
- PASS click on map sets preview and distance
- PASS search suggestions (Photon mock) → preview
- PASS coordinate typed into search
- PASS Nominatim full search on Enter
- PASS route: two clicks → OSRM mock → start → moving
- PASS pause / resume / reverse / restart controls
- PASS Reset Location stops everything and clears position
- PASS joystick: W key moves north, D moves east
- PASS joystick: on-screen stick drag moves position
- PASS walk around: circle area, position stays inside
- PASS flight PRG → JFK: plan computed and started
- PASS save place + export JSON download
- PASS import GPX (2 places + 1 track)
- PASS schedule: create weekly schedule, calendar shows runs
- PASS history lists actions
- PASS devices: honest "not connected" error when Bridge is absent
- PASS language switch to Czech translates UI; persists after reload
- PASS data persisted in IndexedDB across reload
- PASS light theme + keyboard shortcuts (⌘B, ⌘., /)
- PASS wipe all local data
- PASS no console errors during desktop flows
- PASS 375×812: renders, no horizontal overflow, reset reachable
- PASS 390×844: renders, no horizontal overflow, reset reachable
- PASS 430×932: renders, no horizontal overflow, reset reachable
- PASS 768×1024: renders, no horizontal overflow, reset reachable
- PASS 1280×800: renders, no horizontal overflow, reset reachable
- PASS 1440×900: renders, no horizontal overflow, reset reachable
- PASS 1920×1080: renders, no horizontal overflow, reset reachable
- PASS 2560×1440: renders, no horizontal overflow, reset reachable
- PASS mobile long-press on map sets teleport target

## Bridge integration cases (Node and Rust bridge)

- PASS device list shows iPhone 16 Plus, simulator, emulator
- PASS iPad without Developer Mode shown as Permission Required
- PASS teleport → devicectl simulate location coordinate
- PASS top bar shows device environment
- PASS Reset Location → devicectl simulate location clear
- PASS teleport → simctl location set on booted simulator
- PASS emergency stop clears every active device
- PASS #pair link connects automatically and is removed from the address bar
- PASS stopping the bridge clears active simulations

## Not tested

- Real devices (iPhone, Android phone, Mac, Windows) – none available.
- Safari, Firefox, Edge.
- Live tile/search/routing providers (network-blocked in sandbox; mocked).
- macOS .dmg and Windows .exe (not built – need those OSes; CI workflow provided).
- Android APK (not built – Google Maven/dl.google.com blocked here) and the iOS app (needs Xcode).
