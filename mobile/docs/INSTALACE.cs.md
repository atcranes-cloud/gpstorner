# GPSTorner Mobile – instalace na iPhone krok za krokem

Pro: **iPhone 16 Plus (iOS 27)** a **MacBook Air M4**. Čas: cca 45–60 minut poprvé (většinu zabere stahování Xcode).
Nic se neplatí. Žádný jailbreak. Vaše Apple ID heslo zadáváte **jen do Xcode / Apple**, GPSTorner ho nikdy nechce.

> **Na rovinu předem:** Apple nedovoluje žádné aplikaci (ani z App Store) měnit polohu celého iPhonu.
> GPSTorner proto umí dvě věci a vždy jasně ukazuje, která z nich právě běží:
> 1. **Simulace v aplikaci** – funguje hned, všude, bez počítače. Mění se jen mapa v GPSTorner.
> 2. **Poloha iPhonu (experimentální)** – po jednorázovém nastavení (krok 8) mění polohu, kterou vidí všechny aplikace,
>    přes oficiální vývojářskou službu Apple. Úspěch se ukáže zeleně **jen tehdy, když ho potvrdí iOS sám**.

---

## Co budete potřebovat
- MacBook (máte), iPhone (máte), **kabel USB-C ↔ USB-C**.
- Apple ID (to, kterým se přihlašujete do iCloudu, stačí – žádný placený účet).
- Soubor **GPSTorner-Mobile.zip** (z chatu nebo z GitHubu).

## Krok 1 – Nainstalujte Xcode (jen poprvé)
1. Na Macu otevřete **App Store**, vyhledejte **Xcode** a klikněte **Získat / Instalovat** (cca 10–15 GB).
2. Spusťte Xcode. Pokud se zeptá na doinstalování součástí („Platforms“), zaškrtněte **iOS** a potvrďte.
3. Musí to být Xcode, který podporuje **iOS 27** (nejnovější z App Store). Starší Xcode iPhone s iOS 27 nenainstaluje.

*Xcode je oficiální bezplatný nástroj Apple pro tvorbu aplikací. Potřebujete ho, protože aplikaci mimo App Store lze do iPhonu dostat jen takto.*

## Krok 2 – Přihlaste se v Xcode svým Apple ID
1. V horní liště: **Xcode › Settings… (Nastavení) › Accounts**.
2. Vlevo dole **+** › **Apple ID** › přihlaste se (včetně dvoufázového kódu – ten jde jen Apple).
3. Objeví se tým **„Vaše jméno (Personal Team)“**. Okno zavřete.

## Krok 3 – Otevřete projekt
1. Dvakrát klikněte na **GPSTorner-Mobile.zip** – vznikne složka **GPSTorner-Mobile**.
2. Ve složce dvakrát klikněte na **GPSTornerMobile.xcodeproj**. Otevře se Xcode.
3. Pokud se zeptá „Trust and Open?“ (důvěřovat), klikněte **Trust and Open**.

## Krok 4 – Nastavte podpis (2 místa)
1. Vlevo nahoře klikněte na modrou ikonu **GPSTornerMobile** (projekt).
2. Uprostřed v seznamu **TARGETS** vyberte **GPSTornerMobile** › záložka **Signing & Capabilities**.
3. **Team:** vyberte **Vaše jméno (Personal Team)**.
4. Totéž udělejte pro target **GPSTornerWidgets**.
5. Pokud se objeví chyba *„bundle identifier … is not available“*:
   záložka **Build Settings** › vpravo nahoře vyhledejte `GPSTORNER_BUNDLE_ID` › změňte `cz.gpstorner.mobile`
   na něco svého, např. `cz.torner.gpstorner` (jen malá písmena, tečky). Změna platí pro aplikaci i widget.
6. Pokud se objeví chyba u **App Groups**: u obou targetů klikněte na křížek u „App Groups“. Aplikace funguje dál,
   jen widget na ploše pak neukazuje živý stav (Live Activity a Dynamic Island fungují i tak).

## Krok 5 – Připojte iPhone a zapněte Vývojářský režim
1. Připojte iPhone kabelem a odemkněte ho. Na iPhonu klepněte **Důvěřovat** a zadejte kód iPhonu.
2. V Xcode nahoře uprostřed klikněte na výběr zařízení a zvolte **váš iPhone**.
3. Na iPhonu: **Nastavení › Soukromí a zabezpečení › Vývojářský režim** › zapnout › **Restartovat** › po restartu **Zapnout**.
   *(Pokud volba chybí, nejdřív proveďte krok 6 – objeví se po prvním pokusu o instalaci.)*

## Krok 6 – Nainstalujte aplikaci
1. V Xcode klikněte na **▶ (Run)** vlevo nahoře, nebo stiskněte ⌘R. První sestavení trvá 1–3 minuty.
2. Pokud iPhone napíše **„Nedůvěryhodný vývojář“**: **Nastavení › Obecné › Správa VPN a zařízení** › vaše Apple ID › **Důvěřovat**.
3. Spusťte GPSTorner na iPhonu. Povolte polohu („Při používání“).

✅ Teď funguje vše „v aplikaci“: mapa, hledání, Move Here, všechny režimy, trasy, joystick, oblíbená místa, historie, GPX, widget, Dynamic Island.

## Krok 7 – (volitelné) Párovací soubor pro změnu polohy iPhonu
Párovací soubor je „klíč“, kterým se GPSTorner představí vlastnímu iPhonu jako důvěryhodný počítač. Vytvoří se jednou.
1. Ve **Finderu** klikněte vlevo na iPhone › zaškrtněte **„Zobrazovat tento iPhone při připojení k Wi-Fi“** › **Použít**.
2. **Nastavení systému › Soukromí a zabezpečení › Plný přístup k disku** › zapněte **Terminál** (pak Terminál zavřete Cmd+Q a otevřete znovu).
   V Terminálu napište `bash ` a přetáhněte do okna soubor **GPSTorner-Mobile › scripts › export-pairing-file.command**, Enter.
   (Dvojklik macOS zablokuje hláškou „Apple could not verify…“ – skript nemá podpis Apple.) Zadejte **heslo k Macu** (ne Apple ID).
3. Na Ploše vznikne **GPSTorner-parovani.mobiledevicepairing**. Pošlete ho přes **AirDrop** do iPhonu › **Uložit do Souborů**.
4. Soubor z Plochy Macu smažte. Je tajný – nikomu ho neposílejte.

## Krok 8 – (volitelné) Zapnutí „Poloha iPhonu“
1. Místní VPN – vyberte **jednu** možnost:
   - **WireGuard (doporučeno v Česku)** – LocalDevVPN v českém App Store není.
     1. Z App Store nainstalujte oficiální aplikaci **WireGuard** (WireGuard Development Team, zdarma).
     2. V GPSTorner: **Nastavení › Poloha iPhonu › 2. Místní VPN** › přepněte na **WireGuard** › **Uložit tunel pro WireGuard (.conf)** › v nabídce zvolte **WireGuard**
        (nebo soubor `GPSTorner-WireGuard.conf` ze ZIPu pošlete AirDropem a otevřete ve WireGuardu; případně ve WireGuardu **+ › Vytvořit ze souboru**).
     3. WireGuard se zeptá na přidání VPN › **Povolit**. Zapněte tunel **GPSTorner-WireGuard**.
     4. Tunel vede jen na `127.0.0.1` uvnitř iPhonu (rozsah 10.7.0.0/24). Internet jím **neprochází**, nic se neodesílá ven.
        Klíče v souboru jsou veřejně známé výchozí klíče em_proxy – nevadí to, protože druhá strana tunelu poslouchá jen uvnitř iPhonu.
     5. Most (em_proxy) běží **uvnitř GPSTorneru**: když GPSTorner neběží, tunel je zapnutý, ale nic nepřenáší.
   - **LocalDevVPN** (pokud je ve vašem App Store) – nainstalujte, zapněte, v GPSTorner nechte volbu **LocalDevVPN / StosVPN**.
2. V GPSTorner: **Nastavení › Poloha iPhonu (systémová)**:
   - potvrďte Vývojářský režim,
   - **Otestovat spojení** (musí být zeleně „WireGuard tunel funguje“ nebo „LocalDevVPN je připojená“),
   - **Načíst párovací soubor** › vyberte soubor ze Souborů,
   - zapněte **Měnit polohu iPhonu**. Poprvé se stáhne vývojářský obraz Apple (~20 MB).
3. Na mapě zvolte místo › **Přesunout sem**. Odznak nahoře ukáže:
   - 🟠 **Jen v aplikaci** – poloha iPhonu se nemění,
   - 🟡 **Odesláno do iOS – ověřuji**,
   - 🟢 **Poloha iPhonu změněna – ověřeno** (to hlásí přímo iOS; teprve teď to vidí i ostatní aplikace).
4. **Reset polohy** vrátí iPhonu skutečnou GPS okamžitě.

Mac pak už **nepotřebujete** – ani USB, ani stejnou Wi-Fi. Viz omezení níže.

## Krok 9 – Obnova podpisu (důležité)
- S **bezplatným** Apple ID platí podpis aplikace **7 dní**. Pak se GPSTorner nespustí (data zůstanou).
- Obnova: připojte iPhone k Macu, otevřete projekt v Xcode, klikněte **▶ Run**. Trvá cca 1 minutu.
- S placeným Apple Developer Programem (99 USD/rok) platí podpis 1 rok. Není nutný.
- Bezplatný účet: max. 3 vlastní aplikace v iPhonu najednou a max. 10 nových identifikátorů za 7 dní.

## Omezení, která nelze obejít (pravdivě)
| Situace | Simulace v aplikaci | Poloha iPhonu (experimentální) |
|---|---|---|
| Zamčený displej | běží (počítá se z času) | běží, pokud je zapnutý „Běh na pozadí“; iOS může aplikaci přesto uspat |
| Přepnutí do jiné aplikace | ✔ | ✔ dokud iOS GPSTorner neukončí |
| Mobilní data | ✔ | místní VPN (LocalDevVPN / WireGuard) funguje i bez Wi-Fi, ale závisí na iOS – ověřuje odznak |
| Bez internetu | ✔ (mapa jen z mezipaměti) | ✔ po prvním stažení vývojářského obrazu |
| Restart iPhonu | ✔ (stav se nezachová) | ✖ nutné otevřít GPSTorner a připojit znovu |
| Odpojený Mac | ✔ | ✔ (Mac je potřeba jen pro instalaci, podpis a párovací soubor) |
| Ukončení GPSTorner (odswipnutí) | ✖ | ✖ iOS vrátí skutečnou polohu |

## Řešení problémů
| Hláška | Co udělat |
|---|---|
| „Untrusted Developer“ | Nastavení › Obecné › Správa VPN a zařízení › Důvěřovat |
| „Developer Mode disabled“ | Krok 5.3 |
| „Unable to install … iOS 27“ | Aktualizujte Xcode z App Store |
| „The app could not be verified“ po týdnu | Krok 9 (obnova podpisu) |
| LocalDevVPN není připojená | Otevřete LocalDevVPN, zapněte, vraťte se do GPSTorner |
| WireGuard tunel nepřenáší data | Ve WireGuardu zapněte tunel GPSTorner-WireGuard, vraťte se do GPSTorner a klepněte Připojit znovu. Jiná VPN (např. firemní) nesmí běžet současně – iOS dovolí jen jednu |
| „párovací soubor neplatí“ | Po změně kódu iPhonu nebo resetu důvěry zopakujte krok 7 |
| Odznak zůstává žlutý | iOS polohu nepotvrdil – nic se nezměnilo. Zkuste Reset polohy a znovu připojit; pošlete mi Záznam z obrazovky Poloha iPhonu |

---

# Varianta B – instalace BEZ Xcode (SideStore)

Bez Xcode, bez 15 GB stahování. Mac je potřeba jen jednou (kabel). Podpis pak **SideStore obnovuje sám v iPhonu**
každých 7 dní přes LocalDevVPN – počítač už nepotřebujete.

> **Upozornění:** iloader a SideStore jsou open-source nástroje třetích stran (ne Apple, ne GPSTorner). Apple ID do nich
> zadáváte vy; odesílají ho jen Apple kvůli podpisu. Doporučení: použijte Apple ID se zapnutým dvoufázovým ověřením,
> případně si pro podepisování založte samostatné bezplatné Apple ID. Stahujte jen z oficiálních stránek.

1. Stáhněte **GPSTorner-Mobile-unsigned.ipa** z GitHub Release `mobile-latest` a pošlete ho přes AirDrop do iPhonu (Uložit do Souborů).
2. Na Mac stáhněte **iloader** z oficiální stránky iloader.app (nebo github.com/nab138/iloader › Releases) a spusťte ho.
3. Připojte iPhone kabelem, odemkněte, klepněte **Důvěřovat**.
4. V iloaderu se přihlaste Apple ID a zvolte **Install SideStore**. iloader zároveň uloží párovací soubor do SideStore.
5. Na iPhonu: Nastavení › Obecné › Správa VPN a zařízení › vaše Apple ID › **Důvěřovat**. Zapněte **Vývojářský režim**
   (Nastavení › Soukromí a zabezpečení), pokud se objeví.
6. Z App Store nainstalujte **LocalDevVPN** a zapněte ji. (V Česku není – SideStore pak potřebuje vlastní VPN dle své
   dokumentace na docs.sidestore.io; tunel GPSTorner-WireGuard funguje jen, když běží GPSTorner, pro SideStore ho neověřuji.)
7. Otevřete **SideStore** › záložka My Apps › **+** › vyberte `GPSTorner-Mobile-unsigned.ipa` ze Souborů. SideStore ho podepíše vaším Apple ID a nainstaluje.
8. Každých 7 dní (nebo dřív) otevřete SideStore se zapnutou LocalDevVPN a klepněte **Refresh All**. Bez Macu.

Pro funkci „Poloha iPhonu“ dál platí kroky 7–8 z varianty A (párovací soubor pro GPSTorner + LocalDevVPN nebo WireGuard).
Limit bezplatného Apple ID: 3 aplikace (SideStore + GPSTorner se vejdou).

## Bez Wi-Fi, jen na mobilních datech (iOS 27)

Na iPhonu jsme ověřili, že když je zapnutý jen mobilní internet, iOS navázání spojení s vývojářskou službou odmítne. Na Wi-Fi spojení funguje. Postup pro mobilní data:

1. Mějte zapnutý tunel GPSTorner v aplikaci WireGuard a v GPSTorneru zapněte „Měnit polohu iPhonu“.
2. V Ovládacím centru na chvíli **vypněte Mobilní data**. GPSTorner se sám připojí k iPhonu.
3. Pokud je to první připojení od restartu iPhonu, aplikace napíše, že spojení je navázané a čeká na internet. **Zapněte Mobilní data** a vývojářský obraz se podepíše u Applu. Připojení se pak dokončí samo.
4. Data nechte zapnutá. Spojení by mělo běžet dál. Jestli iOS opravdu hlásí simulovanou polohu, ukáže sekce 6 „Ověření“.

Vývojářský obraz (17 MB) se stáhne sám, kdykoli je internet. Po první instalaci zůstane v iPhonu až do jeho restartu. Na mobilních datech jsme tento postup zatím neověřili.
