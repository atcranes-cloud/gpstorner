# GPSTorner – Installation guide (English)

GPSTorner has three layers. Pick what you need:

| Layer | What it does | Install |
|---|---|---|
| **Web app** | Teleport, routes, joystick, walk-around, flights, schedules – simulated **inside GPSTorner** | Nothing – open `/app/` |
| **Bridge** | Sends the simulation to **your own** iPhone, iOS Simulator, Android emulator or Android phone | Node.js 20+ and the platform tools below |
| **Native apps** | Desktop shell (Tauri), iOS app, Android app | Build from source (see *Native apps*) |

## 1. Web app

Open the deployed site and click **Open GPSTorner**, or run locally:

```bash
pnpm install
pnpm dev            # http://localhost:5173/app/
```

Supported browsers: current Safari, Chrome, Edge and Firefox. Data is stored in the browser (IndexedDB).
On iPhone: Safari → Share → *Add to Home Screen* for a full-screen app.

## 2. Bridge on a Mac (iPhone, iOS Simulator, Android)  {#bridge}

1. Install **Node.js 20 or newer** (https://nodejs.org or `brew install node`).
2. For iPhone / iOS Simulator: install **Xcode** (Mac App Store, free), open it once, accept the licence, then
   `sudo xcode-select -s /Applications/Xcode.app`.
3. For Android: install **Android SDK Platform-Tools** (`brew install --cask android-platform-tools`).
4. Download `GPSTorner-Bridge.zip` from the website, unzip it and run:

```bash
cd GPSTorner
node app/src/cli.mjs doctor     # checks Xcode / adb and lists devices
node app/src/cli.mjs            # starts the Bridge
```

Easier: double-click **Spustit GPSTorner (Mac).command** (Windows: **Spustit GPSTorner (Windows).bat**) – it opens the browser already paired. Step-by-step guide (Czech) in `NAVOD.txt` inside the ZIP.


5. The terminal prints the **App URL** (`http://127.0.0.1:7420`) and a **pairing code**.
   Open the App URL (recommended – works in Safari without mixed-content issues), go to **Devices**,
   enter the pairing code and click **Connect**.
6. To use the hosted site (https) instead, start the Bridge with
   `node app/src/cli.mjs --allow-origin https://YOUR-SITE.netlify.app` – Chrome and Edge allow this; Safari
   blocks https→http://127.0.0.1 requests, so use the App URL in Safari.

### Your iPhone (e.g. iPhone 16 Plus with iOS 27)

1. Connect the iPhone by USB, unlock it and tap **Trust This Computer**.
2. Open Xcode once with the device connected (Window → Devices and Simulators) so it prepares developer services.
3. On the iPhone: **Settings → Privacy & Security → Developer Mode → On**, restart, confirm.
4. `node app/src/cli.mjs doctor` must list the device as *connected*.
5. In GPSTorner → **Devices** → *Send simulation* on your iPhone. Teleports and movement are now sent with
   `xcrun devicectl device simulate location coordinate`.
6. **Reset Location** runs `xcrun devicectl device simulate location clear`. Stopping the Bridge (Ctrl+C) also clears.

> The simulated location persists on the device until it is cleared. If the Mac is unavailable, reconnect it and
> press Reset Location, or run `xcrun devicectl device simulate location clear -d <device-id>`.
> Restarting the iPhone is expected to end developer simulation, but we have not verified this on hardware.

### iOS Simulator

Boot a simulator in Xcode. It appears in **Devices** as “… (Simulator)” and is driven with `xcrun simctl location`.
For route replay inside Xcode itself, use **Routes → Export GPX for Xcode** and pick the file in the scheme’s
*Run → Options → Default Location* or the debug bar’s location menu.

### Android emulator

Start an emulator from Android Studio. The Bridge uses `adb emu geo fix <lng> <lat>`.

### Android phone

Requires the GPSTorner Android app (source in `apps/android`, build instructions in its README):
enable *Developer options*, *USB debugging*, then **Developer options → Select mock location app → GPSTorner**.

## 3. Bridge on Windows

Install Node.js 20+ and Android Platform-Tools; run `node app\src\cli.mjs`. Android emulators/phones work.
**iPhone control is not possible from Windows** because Apple’s `devicectl` only exists on macOS.

## 4. Native apps  {#native}

### Desktop app (macOS, Windows, Linux) – recommended
One window with the full GPSTorner app **plus** the built-in device bridge (Rust, no Node.js needed). It pairs itself,
and on quit (or tray → *Emergency stop*) it clears every device it put on a simulated location.

- **Linux:** `GPSTorner_0.2.0_amd64.deb` (download page) → `sudo apt install ./GPSTorner_0.2.0_amd64.deb`.
- **macOS / Windows:** no pre-built installer is published yet. Build it yourself:
  1. Install Node.js 22, pnpm (`corepack enable`), Rust (rustup.rs). macOS: Xcode command line tools.
     Windows: Microsoft C++ Build Tools + WebView2 (preinstalled on Windows 11).
  2. In the source folder: `pnpm install && pnpm --filter @gpstorner/desktop build`
  3. Result: `apps/desktop/target/release/bundle/dmg/GPSTorner_0.2.0_*.dmg` (macOS) or
     `…/bundle/nsis/GPSTorner_0.2.0_x64-setup.exe` (Windows).
  Or push the source to GitHub: `.github/workflows/build.yml` builds .dmg, .exe, .deb, the Android APK and the iOS app on GitHub's runners.
- An unsigned macOS app is blocked by Gatekeeper on first launch: right-click → *Open*, or System Settings → Privacy & Security → *Open Anyway*.
- Headless alternative without Node.js: `cargo build --release -p gpstorner-bridge-core` → `gpstorner-bridge` (same options as the Node bridge).

### Android app
Required only for **physical Android phones** (emulators work without it). Source: `apps/android`.
Build with Android Studio or `./gradlew assembleDebug`, install with `adb install -r app-debug.apk`, then
Developer options → *Select mock location app* → GPSTorner. Details: `apps/android/README.md`.

### iPhone app (location checker)
iOS does not allow any app to change the location – the desktop app on a Mac does that through `devicectl`.
The iPhone app (`apps/ios`, SwiftUI) shows the location iOS reports to apps with a *Simulated / Real GPS* badge,
so you can verify it worked. Open `GPSTorner.xcodeproj` in Xcode, choose your own team (signed in in Xcode – GPSTorner
never asks for an Apple ID) and press Run.

## 5. Uninstall / delete data

- Web app: **Settings → Delete all local data** (or clear site data in the browser).
- Bridge: stop it with Ctrl+C and delete the folder. It stores nothing on disk.
