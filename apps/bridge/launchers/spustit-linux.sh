#!/bin/sh
# GPSTorner – start on Linux:  ./spustit-linux.sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
  echo "GPSTorner needs Node.js 20 or newer: https://nodejs.org/"; exit 1
fi
exec node app/src/cli.mjs --open
