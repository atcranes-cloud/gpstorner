# Technical limitations / Technická omezení

1. **Browsers cannot change a device’s system location.** The web app simulates inside GPSTorner only.
2. **iOS has no public API for third-party apps to set the system-wide location.** Device simulation on iPhone
   needs a Mac with Xcode (`devicectl`) – a developer testing mechanism. No jailbreak, no private APIs.
3. **devicectl is macOS-only** → iPhone control from Windows/Linux is impossible with official tools.
4. **No read-back:** neither iOS nor Android tools report the currently simulated coordinate, so GPSTorner shows
   “command accepted” rather than claiming verification. After Reset, device states are re-queried.
5. **devicectl syntax may change** between Xcode releases. Implemented per Xcode 27 reports:
   `device simulate location coordinate -d <id> --latitude <lat> --longitude <lng>` / `… clear -d <id>`.
   Not yet executed against real hardware by us.
6. **Background execution:** browsers throttle hidden tabs; schedules and long routes run only while GPSTorner is open.
   The engine keeps simulation time consistent with a 1 s timer when hidden, but browsers may suspend it entirely.
7. **Android phones** need the GPSTorner app selected as *mock location app*; apps can detect mock locations
   (`Location.isMock()`).
8. **Third-party apps** may detect or ignore simulated locations. GPSTorner makes no promise of undetectability.
9. **Public services** (OpenFreeMap, Photon, Nominatim, FOSSGIS OSRM) are fair-use: no bulk use, Nominatim max 1 req/s
   and no autocomplete (GPSTorner uses Photon for suggestions and Nominatim only on Enter).
10. **Satellite imagery** (Sentinel-2 cloudless 2020, EOX) is CC BY-NC-SA 4.0: fine for this free, non-commercial
    project; replace it for commercial forks. Max zoom ~15.
11. **Flight model** is a plausible kinematic model (phases, climb/descent rates), not a flight-dynamics simulator.
12. **Native installers** (.dmg, .exe, .apk) cannot be built or signed in the Linux CI used here; source projects and
    build scripts are provided instead. Apple notarisation needs a paid Apple Developer account if you distribute.
