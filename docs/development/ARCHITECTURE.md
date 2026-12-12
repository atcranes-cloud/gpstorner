# Architecture

```
┌──────────────── apps/web-app (React 19, Vite 8, Tailwind 4, MapLibre 6, Zustand, IndexedDB) ───────────────┐
│ UI panels ── store/app.ts (zustand + @gpstorner/storage) ── sim/engine.ts (rAF driver) ── bridge/client.ts │
└──────────────────────────────┬────────────────────────────────────────────┬─────────────────────────────────┘
                               │ uses                                       │ HTTP + pairing code (127.0.0.1)
             packages/simulation-engine (pure TS, no deps)          apps/bridge (Node ≥20, zero deps)
   geo · RoutePlayer · Joystick · WalkAround · FlightPlan ·         drivers/ios.mjs  → xcrun devicectl / simctl
   scheduler · formats (GPX/KML/GeoJSON/JSON/CSV) · engine          drivers/android.mjs → adb (emu geo fix / app)
             packages/routing  – OSRM, Photon, Nominatim clients
             packages/storage  – IndexedDB KV (memory fallback)
             packages/map-engine – basemaps + CSP host list
             packages/shared-types, packages/ui (design tokens)
```

## Simulation engine
- **Deterministic, time-stepped** (`tick(dt)`), independent of UI and clock → unit-testable, reusable in Tauri/Node.
- `RoutePlayer`: trapezoidal speed profile (accelerate to cruise, brake with `v = √(2·a·d)` before stops/end), dwell
  times, loop, round trip, reverse, restart, remaining distance, ETA, progress.
- `JoystickController`: 360° input, dead zone, sensitivity curve, direction lock, auto-move, smoothing.
- `WalkAround`: random waypoints whose connecting segment is checked to stay inside circle/polygon (concave-safe).
- `FlightPlan`: great-circle path; takeoff → climb → cruise → descent → landing; auto-lowers cruise for short hops.
- `SimulationEngine`: state machine + **sinks** (`LocationSink.push/clear`). The in-app map is not a sink; device
  sinks are `BridgeSink`s. Pushes are throttled (1 Hz) and dropped (not queued) for slow devices. `reset()` clears
  every sink with a timeout and returns a per-target report.

## Separation of environments
`In GPSTorner only` (no sinks) · `Developer environment` (GPX export, simulators/emulators via Bridge) ·
`Connected device` (BridgeSink → devicectl/adb). The UI always shows which is active.

## Security
CSP (`netlify.toml`), no `innerHTML` with user data (MapLibre markers use `textContent`/`title`), import limits
(20 MB, 200k points, XML entities rejected, coordinate validation, CSV formula-injection neutralised), Bridge on
loopback + Host-header check + pairing code (constant-time compare, lockout) + CORS allow-list + PNA header, device
ids must match detected devices, commands via `execFile` (no shell).
