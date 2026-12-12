# Phase 1 – Research & feasibility (verified 2026-12-12)

## Competitor (public information only)
GhostlyGPS describes itself as an iPhone location changer controlled from the phone, with a one-time setup from a
computer or directly on the phone with iOS 27+, without jailbreak. Its public page exposes no technical details.
GPSTorner shares no code, assets, texts or branding with it.

## iPhone (priority)
| Option | Feasible? | Notes |
|---|---|---|
| App sets system location by itself | **No** | No public iOS API. Core Location is read-only for apps. |
| Xcode scheme location / GPX | Yes | For apps you run from Xcode. GPSTorner exports timed GPX. |
| `xcrun simctl location` | Yes | iOS Simulator only. |
| `xcrun devicectl device simulate location coordinate/clear` | **Yes (developer)** | Physical device paired with a Mac, Developer Mode on. Simulation persists until cleared; affects other apps (e.g. Maps). Chosen for GPSTorner Bridge. |
| pymobiledevice3 / libimobiledevice | Yes, 3rd-party | GPL-3.0; not used to keep licences permissive and rely on Apple tooling. |
| On-device setup without Mac (as some products claim for iOS 27) | Not verified | We found no documented Apple mechanism; not implemented, not claimed. |

## Android
| Option | Feasible? |
|---|---|
| Mock location provider (`LocationManager.addTestProvider`, app selected in Developer options) | Yes |
| Emulator console `geo fix` via `adb emu` | Yes |

## Web
Browsers cannot override device location; in-app simulation only. MapLibre GL JS 6 + OpenFreeMap (keyless),
Photon (autocomplete allowed), Nominatim (submit-only, 1 req/s), OSRM (FOSSGIS instances; self-hostable).

## Decision
A shared TypeScript simulation engine; a web app (Netlify) as the primary UI; a local **Bridge** (Node, zero
dependencies) that translates engine output into Apple/Google developer-tool commands. Desktop/iOS/Android apps follow
in later phases and reuse the engine (desktop) or mirror it (Swift/Kotlin).

Sources: Apple Developer Forums thread 851897 (devicectl simulate location, Xcode 27); Qiita article
“devicectl で実機の位置を Mac から動かして…” (exact command lines, Xcode 27 / iOS 27.0.1); pymobiledevice3 docs;
OpenFreeMap quick start; Nominatim usage policy.
