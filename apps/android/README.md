# GPSTorner for Android

Mock-location provider that lets the GPSTorner Bridge / desktop app move **your own** Android phone's
location through Android's official test-provider API. No internet permission, no analytics, no accounts.

## How it works
1. The phone is connected by USB debugging (or wireless debugging).
2. GPSTorner (desktop app or `gpstorner-bridge`) runs
   `adb shell am broadcast -n cz.gpstorner.android/.bridge.BridgeCommandReceiver -a cz.gpstorner.android.SET_LOCATION --es lat … --es lng …`
3. `BridgeCommandReceiver` applies it with `LocationManager.setTestProviderLocation` (GPS, network, fused providers)
   and answers `OK` or `KO: <reason>`, which GPSTorner shows to you.
4. A foreground service re-emits the position every second while a simulation is active (with a notification and a
   "Reset to real location" action). `CLEAR_LOCATION` removes all test providers → the real location returns.

The receiver is protected by `android.permission.DUMP`: adb shell holds it, ordinary apps cannot, so other apps
on the phone cannot move your location.

**Limits (honest):** Android marks these fixes as mock locations (`Location.isMock()`); apps may detect and reject
them. Apps that use Google Play Services' fused location usually follow the GPS provider, but this is not guaranteed.
Android emulators do not need this app – GPSTorner uses `adb emu geo fix` for them.

## Build
Requirements: JDK 17+, Android SDK (compileSdk 36, build-tools 36), internet access to Google Maven.

```bash
cd apps/android
./gradlew assembleDebug                 # → app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
Release build: `./gradlew assembleRelease`, then sign with your own key
(`apksigner sign --ks my.jks app/build/outputs/apk/release/app-release-unsigned.apk`).
Or open the folder in Android Studio.

## Phone setup
Settings → About phone → tap *Build number* 7× → Developer options → **USB debugging** on →
**Select mock location app → GPSTorner**. Then in GPSTorner → Devices the phone shows as *Connected*.
