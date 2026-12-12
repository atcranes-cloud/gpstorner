# GPSTorner

Free, open-source GPS simulation platform. €0 – no accounts, no ads, no analytics, no paid tiers.

GPSTorner has three layers:

| Layer | What it does | Status |
|---|---|---|
| **Web app** (`apps/web-app`) | Teleport, routes, joystick, walk-around, flights, schedules, saved places, history, import/export. Simulates *inside GPSTorner* (map + engine). | Done, tested in headless Chrome |
| **Bridge** (`apps/bridge`) | Small local Node.js service that sends the simulated position to **your own** developer devices via official tools: `xcrun devicectl` (iPhone, Developer Mode), `xcrun simctl` (iOS Simulator), `adb emu geo fix` (Android emulator), GPSTorner Android app as mock-location provider. | Done, tested with fake tool binaries only |
| **Website** (`apps/website`) | Landing page + bilingual docs. | Done |
| **Desktop app** (`apps/desktop`) | Tauri 2 window with the web app + native Rust bridge built in; pairs itself, clears devices on quit, tray emergency stop. | Linux .deb built and launched here; macOS/Windows built via `.github/workflows/build.yml` |
| **Android app** (`apps/android`) | Mock-location provider for physical Android phones, driven by the bridge over adb. | Source complete; Kotlin compiled against Android 16 classes; APK not built here (Google Maven blocked) |
| **iPhone app** (`apps/ios`) | Location *checker*: shows what iOS reports, with a Simulated/Real badge. Does not change location (iOS forbids it). | Source + Xcode project; not compiled here (no Xcode on Linux) |

> The web app alone never changes your phone's system location. Only the Bridge (or a native app) does that, through Apple/Google developer mechanisms, on devices you own. GPSTorner makes no claim that simulation is undetectable or that every third-party app accepts it.

## Quick start

```bash
corepack enable            # Node.js 22+
pnpm install
pnpm dev                   # web app on http://localhost:5173/app/
pnpm bridge                # local bridge on http://127.0.0.1:7420 (prints pairing token)
pnpm test                  # unit tests
pnpm build                 # website + app + docs → dist/ and releases/GPSTorner-Netlify.zip
```

Deploy: drag `releases/GPSTorner-Netlify.zip` (unzipped `dist/`) into Netlify, or connect the repo – `netlify.toml` is included. Set `SITE_URL` for absolute sitemap/canonical URLs.

## Layout

```
apps/web-app        React 19 + Vite + Tailwind 4 + MapLibre GL
apps/website        landing page + docs (static, Vite)
apps/bridge         local device bridge (Node.js, zero runtime deps)
apps/desktop        Tauri 2 desktop app + bridge-core (Rust bridge, same API)
apps/android        Kotlin mock-location provider app
apps/ios            SwiftUI location checker + Xcode project
packages/simulation-engine   geo math, route player, joystick, walk-around, flight, scheduler, GPX/KML/GeoJSON/CSV
packages/routing    OSRM / Photon / Nominatim clients
packages/storage    IndexedDB key-value
packages/map-engine basemap definitions
packages/shared-types, packages/ui
docs/               install guides (CZ/EN), compatibility, limitations, privacy, architecture, test results
tests/e2e           Playwright (playwright-core + system Chrome) suites
```

Documentation: [docs/installation/INSTALL.en.md](docs/installation/INSTALL.en.md) · [INSTALL.cs.md](docs/installation/INSTALL.cs.md) · [ARCHITECTURE](docs/development/ARCHITECTURE.md) · [LIMITATIONS](docs/LIMITATIONS.md) · [COMPATIBILITY](docs/compatibility/COMPATIBILITY.md) · [TEST-RESULTS](docs/TEST-RESULTS.md) · [PROGRESS](PROGRESS.md)

Licence: MIT (see `LICENSE`, third-party licences in `THIRD_PARTY_LICENSES.md`).
