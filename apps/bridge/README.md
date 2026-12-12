# GPSTorner Bridge

Local helper that forwards GPSTorner simulations to **your own** test devices using official developer tools only.

```bash
node app/src/cli.mjs doctor          # check Xcode / adb, list devices
node app/src/cli.mjs                 # start: prints App URL + pairing code
node app/src/cli.mjs --allow-origin https://your-site.netlify.app
```

| Device | Command used |
|---|---|
| iPhone/iPad (macOS + Xcode 15+, Developer Mode) | `xcrun devicectl device simulate location coordinate -d <id> --latitude <lat> --longitude <lng>` / `… clear -d <id>` |
| iOS Simulator | `xcrun simctl location <udid> set <lat>,<lng>` / `clear` |
| Android emulator | `adb -s <serial> emu geo fix <lng> <lat>` |
| Android phone | broadcast to the GPSTorner Android app (mock location provider) |

Security: listens on 127.0.0.1 only, Host-header check, pairing code on every request (10 failures → 1 min lockout),
CORS allow-list, no shell execution, device ids validated against detected devices. Active simulations are cleared
when the Bridge exits (Ctrl+C). Requires Node.js 20+. No dependencies.

Tests: `node --test test/*.test.mjs` (uses fake `xcrun`/`adb` in `test/fakebin`).
