# Open-source licences / Použité licence  {#licenses}

GPSTorner itself is MIT-licensed. It bundles or uses:

| Component | Licence | Use |
|---|---|---|
| React, React DOM | MIT | web UI |
| Vite, Rolldown | MIT | build |
| Tailwind CSS | MIT | styling |
| Motion (motion.dev) | MIT | animations |
| Lucide icons (lucide-react) | ISC | icons |
| MapLibre GL JS | BSD-3-Clause | map rendering |
| Zustand | MIT | state |
| idb-keyval | Apache-2.0 | IndexedDB storage |
| Inter (via @fontsource-variable/inter) | SIL OFL 1.1 | font |
| marked | MIT | docs build only |
| Vitest, happy-dom, Playwright-core | MIT / Apache-2.0 | tests only |
| TypeScript | Apache-2.0 | build only |

Data and services:

| Data / service | Licence / terms |
|---|---|
| OpenStreetMap data | ODbL 1.0 – © OpenStreetMap contributors |
| OpenFreeMap tiles & styles (OpenMapTiles schema) | free, attribution required; styles BSD-3 / CC-BY |
| Sentinel-2 cloudless 2020 by EOX | CC BY-NC-SA 4.0 (contains modified Copernicus Sentinel data) |
| OurAirports airport data | Public domain |
| Photon (Komoot) | fair-use public API |
| Nominatim (OSMF) | usage policy: ≤1 req/s, no autocomplete, attribution |
| OSRM (FOSSGIS routing.openstreetmap.de) | fair-use; OSRM software BSD-2-Clause |

Not used: GhostlyGPS code, assets, texts or branding.

## Desktop app / Rust bridge (apps/desktop)
| Component | Licence |
|---|---|
| Tauri 2 (tauri, tauri-build, wry, tao) | MIT / Apache-2.0 |
| tiny_http | MIT / Apache-2.0 |
| serde, serde_json | MIT / Apache-2.0 |
| getrandom | MIT / Apache-2.0 |
| percent-encoding | MIT / Apache-2.0 |
| ctrlc | MIT / Apache-2.0 |
Full transitive list: `cd apps/desktop && cargo tree` (all permissive licences).

## Android app (apps/android)
Android framework only (Apache-2.0). No third-party libraries.

## iPhone app (apps/ios)
Apple SwiftUI, MapKit, CoreLocation (system frameworks). No third-party libraries.

## Optional iPhone helper (downloaded only when the user clicks "Install iPhone helper")
| Component | Licence | Source |
|---|---|---|
| pymobiledevice3 | GPL-3.0-or-later | PyPI |
| Python (python-build-standalone) | PSF License | github.com/astral-sh/python-build-standalone |
These are not bundled with GPSTorner. They are downloaded on request into GPSTorner's own folder and run as a
separate process that GPSTorner talks to over a pipe, so GPSTorner itself remains MIT-licensed. The helper script
`apps/desktop/bridge-core/helper/gpstorner_ios_helper.py` is part of GPSTorner (MIT).
