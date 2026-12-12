#!/bin/bash
# GPSTorner – spuštění na Macu (dvojklik). Start GPSTorner on macOS (double-click).
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
  echo ""
  echo "  GPSTorner potřebuje Node.js 20 nebo novější (zdarma)."
  echo "  GPSTorner needs Node.js 20 or newer (free)."
  echo ""
  echo "  Otevírám https://nodejs.org – stáhněte verzi LTS, nainstalujte ji a spusťte GPSTorner znovu."
  open "https://nodejs.org/"
  read -n 1 -s -r -p "  Stiskněte libovolnou klávesu… / Press any key…"
  exit 1
fi
echo "  Pro ukončení zavřete toto okno nebo stiskněte Ctrl+C. / Close this window or press Ctrl+C to quit."
exec node app/src/cli.mjs --open
