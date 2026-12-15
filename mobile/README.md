# GPSTorner Mobile (iPhone)

Nativní aplikace pro iPhone: Swift, SwiftUI, MapKit, Core Location, SwiftData, Swift Concurrency, WidgetKit, ActivityKit.
Samostatná část repozitáře – desktopová aplikace (`apps/`, `packages/`) se nemění.

- **Instalace:** [docs/INSTALACE.cs.md](docs/INSTALACE.cs.md)
- **Kompatibilita / co funguje bez počítače:** [docs/KOMPATIBILITA.cs.md](docs/KOMPATIBILITA.cs.md)
- **Technická analýza:** [docs/ANALYZA.cs.md](docs/ANALYZA.cs.md)

## Struktura
```
GPSTornerCore/   simulační jádro (Swift package, testy: swift test)
App/             aplikace: UI (5 záložek), simulace, DeviceLink (systémová poloha přes idevice)
Widget/          widget + Live Activity / Dynamic Island
Shared/          data sdílená s widgetem
AppTests/        XCTest v simulátoru
Vendor/          IDevice.xcframework (generuje scripts/build-idevice.sh, je v ZIPu)
project.yml      XcodeGen → GPSTornerMobile.xcodeproj
```

## Sestavení
`brew install xcodegen && scripts/build-idevice.sh && xcodegen && open GPSTornerMobile.xcodeproj`
CI: `.github/workflows/mobile.yml` (testy jádra, testy aplikace v simulátoru, build pro zařízení, ZIP).
