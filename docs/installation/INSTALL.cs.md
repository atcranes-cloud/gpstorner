# GPSTorner – Instalační návod (čeština)

GPSTorner má tři vrstvy. Vyberte, co potřebujete:

| Vrstva | Co dělá | Instalace |
|---|---|---|
| **Webová aplikace** | Teleport, trasy, joystick, procházka, lety, plány – simulace **uvnitř GPSTorner** | Žádná – otevřete `/app/` |
| **Bridge** | Posílá simulaci do **vašeho vlastního** iPhonu, iOS Simulátoru, Android emulátoru nebo telefonu | Node.js 20+ a nástroje platformy níže |
| **Nativní aplikace** | Desktop (Tauri), iOS, Android | Sestavení ze zdrojového kódu (viz *Nativní aplikace*) |

## 1. Webová aplikace

Otevřete nasazený web a klikněte na **Otevřít GPSTorner**, nebo spusťte lokálně:

```bash
pnpm install
pnpm dev            # http://localhost:5173/app/
```

Podporované prohlížeče: aktuální Safari, Chrome, Edge a Firefox. Data se ukládají v prohlížeči (IndexedDB).
Na iPhonu: Safari → Sdílet → *Přidat na plochu* pro aplikaci přes celou obrazovku.

## 2. Bridge na Macu (iPhone, iOS Simulátor, Android)  {#bridge}

1. Nainstalujte **Node.js 20 nebo novější** (https://nodejs.org nebo `brew install node`).
2. Pro iPhone / iOS Simulátor: nainstalujte **Xcode** (Mac App Store, zdarma), jednou jej otevřete, přijměte licenci a spusťte
   `sudo xcode-select -s /Applications/Xcode.app`.
3. Pro Android: nainstalujte **Android SDK Platform-Tools** (`brew install --cask android-platform-tools`).
4. Stáhněte z webu `GPSTorner-Bridge.zip`, rozbalte a spusťte:

```bash
cd GPSTorner
node app/src/cli.mjs doctor     # zkontroluje Xcode / adb a vypíše zařízení
node app/src/cli.mjs            # spustí Bridge
```

Jednodušeji: dvojklik na **Spustit GPSTorner (Mac).command** (Windows: **Spustit GPSTorner (Windows).bat**) – otevře prohlížeč už spárovaný. Podrobný návod je v souboru `NAVOD.txt` v ZIPu.


5. Terminál vypíše **adresu aplikace** (`http://127.0.0.1:7420`) a **párovací kód**.
   Otevřete adresu aplikace (doporučeno – v Safari funguje bez problémů se smíšeným obsahem), přejděte do **Zařízení**,
   zadejte párovací kód a klikněte na **Připojit**.
6. Chcete-li používat hostovaný web (https), spusťte Bridge s
   `node app/src/cli.mjs --allow-origin https://VAS-WEB.netlify.app` – Chrome a Edge to povolí; Safari
   blokuje požadavky https→http://127.0.0.1, proto v Safari použijte adresu aplikace z Bridge.

### Váš iPhone (např. iPhone 16 Plus s iOS 27)

1. Připojte iPhone kabelem, odemkněte ho a klepněte na **Důvěřovat tomuto počítači**.
2. S připojeným zařízením jednou otevřete Xcode (Window → Devices and Simulators), aby připravil vývojářské služby.
3. V iPhonu: **Nastavení → Soukromí a zabezpečení → Režim vývojáře → Zapnout**, restartujte a potvrďte.
4. `node app/src/cli.mjs doctor` musí zařízení vypsat jako *connected*.
5. V GPSTorner → **Zařízení** → *Posílat simulaci* u vašeho iPhonu. Teleporty a pohyb se odesílají příkazem
   `xcrun devicectl device simulate location coordinate`.
6. **Reset Location** spustí `xcrun devicectl device simulate location clear`. Ukončení Bridge (Ctrl+C) simulaci také zruší.

> Simulovaná poloha zůstává v zařízení, dokud ji nezrušíte. Pokud Mac není k dispozici, připojte ho znovu a stiskněte
> Reset Location, nebo spusťte `xcrun devicectl device simulate location clear -d <id-zařízení>`.
> Restart iPhonu by měl vývojářskou simulaci ukončit, na skutečném zařízení jsme to ale zatím neověřili.

### iOS Simulátor

Spusťte simulátor v Xcode. V sekci **Zařízení** se zobrazí jako „… (Simulator)“ a ovládá se příkazem `xcrun simctl location`.
Pro přehrávání trasy přímo v Xcode použijte **Trasy → Export GPX pro Xcode** a soubor vyberte ve schématu
*Run → Options → Default Location* nebo v nabídce polohy v ladicí liště.

### Android emulátor

Spusťte emulátor z Android Studia. Bridge používá `adb emu geo fix <lng> <lat>`.

### Android telefon

Vyžaduje aplikaci GPSTorner pro Android (zdrojový kód v `apps/android`, návod v jejím README):
zapněte *Možnosti pro vývojáře*, *Ladění USB* a pak **Možnosti pro vývojáře → Vybrat aplikaci pro simulaci polohy → GPSTorner**.

## 3. Bridge ve Windows

Nainstalujte Node.js 20+ a Android Platform-Tools; spusťte `node app\src\cli.mjs`. Android emulátory a telefony fungují.
**Ovládání iPhonu z Windows není možné**, protože nástroj `devicectl` od Applu existuje pouze pro macOS.

## 4. Nativní aplikace  {#native}

### Desktopová aplikace (macOS, Windows, Linux) – doporučeno
Jedno okno s celým GPSTornerem **a** vestavěným propojením se zařízeními (Rust, bez Node.js). Spáruje se samo
a při ukončení (nebo v liště → *Nouzové zastavení*) vrátí všem zařízením skutečnou polohu.

- **Linux:** `GPSTorner_0.2.0_amd64.deb` (stránka Stažení) → `sudo apt install ./GPSTorner_0.2.0_amd64.deb`.
- **macOS / Windows:** hotový instalátor zatím nevydáváme. Sestavení:
  1. Nainstalujte Node.js 22, pnpm (`corepack enable`), Rust (rustup.rs). macOS: Xcode command line tools.
     Windows: Microsoft C++ Build Tools + WebView2 (ve Windows 11 předinstalováno).
  2. Ve složce se zdrojovým kódem: `pnpm install && pnpm --filter @gpstorner/desktop build`
  3. Výsledek: `apps/desktop/target/release/bundle/dmg/GPSTorner_0.2.0_*.dmg` (macOS) nebo
     `…/bundle/nsis/GPSTorner_0.2.0_x64-setup.exe` (Windows).
  Nebo nahrajte zdrojový kód na GitHub: `.github/workflows/build.yml` sestaví .dmg, .exe, .deb, Android APK i iOS aplikaci na serverech GitHubu.
- Nepodepsanou aplikaci macOS při prvním spuštění zablokuje Gatekeeper: pravé tlačítko → *Otevřít*, nebo Nastavení systému → Soukromí a zabezpečení → *Přesto otevřít*.
- Varianta bez okna a bez Node.js: `cargo build --release -p gpstorner-bridge-core` → `gpstorner-bridge` (stejné volby jako Node bridge).

### Aplikace pro Android
Potřebná jen pro **fyzické telefony s Androidem** (emulátory fungují bez ní). Zdroj: `apps/android`.
Sestavte v Android Studiu nebo `./gradlew assembleDebug`, nainstalujte `adb install -r app-debug.apk`, potom
Možnosti pro vývojáře → *Vybrat aplikaci pro simulaci polohy* → GPSTorner. Podrobnosti: `apps/android/README.md`.

### Aplikace pro iPhone (kontrola polohy)
iOS nedovolí žádné aplikaci změnit polohu – to dělá desktopová aplikace na Macu přes `devicectl`.
Aplikace pro iPhone (`apps/ios`, SwiftUI) ukazuje polohu, kterou iOS hlásí aplikacím, se štítkem *Simulovaná / Skutečná GPS*,
takže si ověříte, že změna proběhla. Otevřete `GPSTorner.xcodeproj` v Xcode, zvolte svůj tým (přihlášený v Xcode – GPSTorner
nikdy nežádá Apple ID) a stiskněte Run.

## 5. Odinstalace / smazání dat

- Webová aplikace: **Nastavení → Smazat všechna lokální data** (nebo vymažte data webu v prohlížeči).
- Bridge: ukončete ho Ctrl+C a smažte složku. Na disk nic neukládá.
