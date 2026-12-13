# Technická analýza – GPSTorner → GPSTorner Mobile

## 1. Jak funguje současný GPSTorner (desktop)
- `packages/simulation-engine` (TypeScript): geometrie, `RoutePlayer` (lichoběžníkový profil rychlosti, zastávky, tam a zpět, smyčka),
  `JoystickController`, `WalkAround` (náhodná procházka v kruhu/polygonu), `FlightPlan` (vzlet–stoupání–let–klesání–přistání po ortodromě),
  plánovač, GPX/KML/GeoJSON import/export.
- Web aplikace (React + MapLibre) počítá pozici a posílá ji **lokálnímu mostu** (Rust, `apps/desktop/bridge-core`, jen 127.0.0.1).
- Most mění polohu skutečného iPhonu vývojářskými nástroji Apple: `xcrun devicectl device simulate location` (Xcode)
  nebo přibalený pomocník (pymobiledevice3) přes USB/Wi-Fi – tj. službu **DVT LocationSimulation** v iOS.
- Bez Macu/PC se systémová poloha iPhonu nemění – desktop je „vysílač“.

## 2. Co šlo přenést přímo
| Desktop (TS) | Mobile (Swift, `GPSTornerCore`) |
|---|---|
| geo.ts | `Geo`, `MeasuredPath`, `CoordinateParser`, `Format` |
| route-player.ts | `RoutePlayer` (1:1 algoritmus) |
| joystick.ts | `JoystickController` |
| walk-around.ts | `WalkAround` + `SeededRandom` (Mulberry32) |
| flight.ts | `FlightPlan`, `Airport` (+ stejná data OurAirports) |
| scheduler.ts | `RouteSchedule` (Calendar + časová pásma, DST) |
| formats (GPX) | `GPX` (bezpečný XMLParser, bez entit) |
| profiles.ts | `SimulationMode` (stejné rychlosti a zrychlení) |
| routing (OSRM) | Apple MapKit `MKDirections` (zdarma, bez klíče) |
| bridge (devicectl) | `DeviceLinkWorker` – stejná služba DVT LocationSimulation, ale volaná **z iPhonu samotného** |

## 3. Co říká iOS (stav k 12/2026)
- Žádné veřejné API nedovoluje aplikaci měnit systémovou polohu. `CLLocation.sourceInformation.isSimulatedBySoftware`
  (iOS 15+) naopak umožňuje simulaci **rozpoznat** – GPSTorner ji používá k ověření.
- Simulaci polohy poskytuje vývojářská služba (Developer Disk Image, Vývojářský režim, párování hostitele).
- Od iOS 17 vede k vývojářským službám tunel CoreDeviceProxy/RSD; knihovna **idevice** (MIT) ho umí otevřít i zevnitř
  iPhonu, pokud provoz projde místní VPN smyčkou (**LocalDevVPN** z App Store, nebo oficiální **WireGuard** + most em_proxy vestavěný v GPSTorneru) a aplikace má párovací záznam.
  Tento princip používají open-source projekty (StikDebug, Waypoint). iOS 27 navíc umí párování spustit z iPhonu
  (Vývojářský režim › párování s hostitelem) – zatím jen přes nástroje třetích stran, proto návod používá Mac.
- Bezplatný podpis (Personal Team) platí 7 dní, max. 3 aplikace, 10 identifikátorů / 7 dní.
- Na pozadí iOS aplikaci uspí, pokud nemá důvod běžet; GPSTorner používá deklarovaný režim „location“ (jen když je
  zapnutá systémová poloha) a Live Activity aktualizuje sám, bez serveru.

## 4. Odpověď: „Mac jen pro první instalaci?“
**Téměř.** Po instalaci a jednorázovém vytvoření párovacího souboru mění GPSTorner polohu iPhonu bez Macu, bez USB
a bez společné Wi-Fi (experimentálně, ověřováno v aplikaci). Mac je ale **nutný každých 7 dní** k obnově podpisu
(bezplatné Apple ID) – to je pravidlo Apple, které nelze legálně obejít. S placeným účtem 1× ročně.
Simulace systémové polohy navíc trvá jen dokud GPSTorner běží; restart iPhonu ji ukončí.

## 5. Bezpečnost
- Žádný server, žádná analytika, žádné reklamy. Historie a místa jen ve SwiftData v iPhonu.
- Apple ID se nikde nezadává (jen do Xcode). Párovací soubor: Application Support, ochrana souborů, mimo zálohy.
- Vývojářský obraz stažen z veřejného zrcadla; iPhone sám ověřuje jeho podpis u Apple (TSS) – nepodepsaný obraz odmítne.
- idevice zafixovaná na konkrétní revizi (`scripts/build-idevice.sh`), sestavuje se ze zdrojů na GitHub Actions.
