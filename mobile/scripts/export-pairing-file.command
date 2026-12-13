#!/bin/bash
# GPSTorner – vytvoří kopii párovacího záznamu iPhonu z tohoto Macu (pro funkci „Poloha iPhonu“).
# Spuštění: v Terminálu napište „bash “ a přetáhněte sem tento soubor (dvojklik macOS blokuje, skript nemá podpis Apple).
# Terminál potřebuje Plný přístup k disku (Nastavení systému › Soukromí a zabezpečení). Mac se zeptá na VAŠE heslo k Macu
# (ne Apple ID) – soubory párování jsou chráněné systémem. Nic se nikam neodesílá.
set -e
echo "GPSTorner – export párovacího souboru"
echo "--------------------------------------"
echo "1) iPhone musí být připojený kabelem, odemčený a musí tomuto Macu důvěřovat."
echo "2) Ve Finderu u iPhonu zaškrtněte „Zobrazovat iPhone při připojení k Wi-Fi“ a klikněte Použít."
echo
read -r -p "Hotovo? Stiskněte Enter…" _
if ! sudo ls /private/var/db/lockdown >/dev/null 2>&1; then
  echo
  echo "macOS nepustil Terminál do /private/var/db/lockdown (Operation not permitted)."
  echo "Povolte to: Nastavení systému › Soukromí a zabezpečení › Plný přístup k disku › zapněte Terminál."
  echo "Pak Terminál úplně zavřete (Cmd+Q), znovu otevřete a skript spusťte znovu. Potom můžete přístup zase vypnout."
  exit 1
fi
FILES=$(sudo find /private/var/db/lockdown -maxdepth 1 -name '*.plist' ! -name 'SystemConfiguration.plist' -print0 | xargs -0 ls -t 2>/dev/null || true)
if [ -z "$FILES" ]; then
  echo "Nenalezen žádný párovací záznam. Připojte iPhone, klepněte na iPhonu „Důvěřovat“ a zkuste to znovu."
  exit 1
fi
echo "Nalezené iPhony/iPady (nejnovější první):"
i=1; for f in $FILES; do echo "  $i) $(basename "$f" .plist)"; i=$((i+1)); done
read -r -p "Vyberte číslo [1]: " n; n=${n:-1}
SRC=$(echo "$FILES" | sed -n "${n}p")
DST="$HOME/Desktop/GPSTorner-parovani.mobiledevicepairing"
sudo cp "$SRC" "$DST"
sudo chown "$USER" "$DST"
chmod 600 "$DST"
echo
echo "Hotovo: $DST"
echo "Pošlete ho do iPhonu přes AirDrop (Uložit do Souborů) a v GPSTorner zvolte Nastavení › Poloha iPhonu › Načíst párovací soubor."
echo "Soubor je tajný klíč k vašemu iPhonu – po načtení ho z Plochy smažte a nikomu ho neposílejte."
open -R "$DST"
