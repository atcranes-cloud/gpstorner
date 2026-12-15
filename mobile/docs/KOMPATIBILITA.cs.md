# GPSTorner Mobile – přehled kompatibility

Legenda: ✅ funguje · ⚠️ funguje s omezením · ❌ nejde (omezení iOS) · 🧪 experimentální, ověřuje se přímo v aplikaci

## Zařízení a systém
| | |
|---|---|
| iPhone | iOS 18.0 a novější (cílově iPhone 16 Plus, iOS 27) |
| Liquid Glass design | iOS 26+ (na iOS 18–25 průsvitné materiály) |
| Mac pro instalaci | macOS s Xcode podporujícím iOS 27 (MacBook Air M4 ✅) |
| Účet | bezplatné Apple ID (Personal Team) ✅ |

## Funkce dostupné **bez počítače** (po instalaci)
| Funkce | Stav |
|---|---|
| Mapa přes celý displej, 3D, tmavý/světlý režim | ✅ |
| Vyhledávání adres, míst a souřadnic (desetinné i °′″) | ✅ (potřebuje internet) |
| Výběr místa dlouhým podržením, Move Here (Přesunout sem), Reset polohy | ✅ |
| Teleport, Chůze, Běh, Kolo, Auto, Let, Joystick, Procházka v oblasti | ✅ v aplikaci |
| Plánování tras, trasy s více zastávkami a dobou zastávky, tam a zpět, dokola | ✅ |
| Vlastní rychlost, zrychlení času letu | ✅ |
| Uložená místa, oblíbené, historie (jen v iPhonu) | ✅ |
| GPX import (wpt/trk/rte) a export (s časy pro Xcode) | ✅ |
| Widget (plocha, zamčená obrazovka) | ✅ (živý stav vyžaduje App Group, viz návod krok 4.6) |
| Live Activity + Dynamic Island | ✅ (aktualizuje běžící aplikace, bez serveru) |
| Haptika, ovládání jednou rukou | ✅ |
| **Změna polohy celého iPhonu** (vidí ji ostatní aplikace) | 🧪 po jednorázovém nastavení: Vývojářský režim + místní VPN (LocalDevVPN, nebo WireGuard s mostem em_proxy v GPSTorneru) + párovací soubor |
| Ověření skutečné změny polohy přes Core Location | ✅ |
| Naplánované trasy | ⚠️ spustí se samy jen při otevřené aplikaci; jinak oznámení → klepnutí spustí |

## Funkce vyžadující **Mac**
| Co | Jak často |
|---|---|
| První instalace aplikace (Xcode) | jednou |
| Obnova podpisu – bezplatné Apple ID | každých 7 dní (1 min, kabel) |
| Obnova podpisu – placený Developer Program | 1× ročně |
| Vytvoření párovacího souboru | jednou (znovu po změně kódu iPhonu / resetu důvěry) |
| Aktualizace aplikace na novou verzi | při každé aktualizaci |

## Provoz „Poloha iPhonu“ v různých situacích
| Situace | Výsledek |
|---|---|
| Zamčený displej | ⚠️ běží, je-li zapnutý „Běh na pozadí“ (modrý indikátor, vyšší spotřeba); iOS může aplikaci uspat |
| Jiná aplikace v popředí | ✅ dokud iOS GPSTorner neukončí – to je celý smysl (ostatní aplikace vidí simulovanou polohu) |
| Mobilní data bez Wi-Fi | ⚠️ místní VPN (LocalDevVPN / WireGuard) je místní (žádná data ven); fungování závisí na iOS – stav ukáže odznak |
| Bez internetu | ✅ po prvním stažení vývojářského obrazu (mapové podklady jen z mezipaměti) |
| Restart iPhonu | ❌ simulace skončí; otevřít GPSTorner, zapnout LocalDevVPN nebo tunel ve WireGuardu, připojit znovu |
| Ukončení aplikace přepínačem | ❌ iOS vrátí skutečnou polohu |
| Odpojený / vypnutý Mac | ✅ Mac není potřeba |

## Co bylo skutečně otestováno
| Oblast | Jak |
|---|---|
| Jádro simulace (geometrie, trasy, zastávky, joystick, let, procházka, plán, GPX) | automatické testy `swift test` na macOS (GitHub Actions) |
| Aplikace (stav pravdivosti, trasy v čase, ukládání, letiště) | XCTest v iOS Simulátoru (GitHub Actions) |
| Sestavení pro skutečný iPhone (arm64) | xcodebuild bez podpisu (GitHub Actions) |
| Spojení s vývojářskou službou na **fyzickém iPhonu** | ❗ **neotestováno** – nemám přístup k vašemu iPhonu. Aplikace proto úspěch tvrdí jen po potvrzení Core Location. |

## WireGuard místo LocalDevVPN
| Vlastnost | LocalDevVPN | WireGuard + em_proxy |
|---|---|---|
| Dostupnost v českém App Store | ❌ | ✔ (oficiální aplikace WireGuard) |
| Musí běžet GPSTorner | ne (VPN běží sama) | **ano** – most em_proxy je uvnitř GPSTorneru |
| Data jdou ven z iPhonu | ne | ne (tunel končí na 127.0.0.1) |
| Stabilita | lepší | komunita SideStore uvádí, že je méně stabilní než StosVPN/LocalDevVPN |
| Ověřeno na skutečném iPhonu | ❌ zatím ne | ❌ zatím ne (otestováno jen na simulátoru: most se spustí a obsadí port 51820) |
