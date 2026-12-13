#!/usr/bin/env bash
# Builds Vendor/EMProxy.xcframework from em_proxy (MIT, https://github.com/jkcoxson/em_proxy) at a pinned commit.
# em_proxy is the tiny WireGuard "loopback" that SideStore used: the official WireGuard app sends its packets to
# 127.0.0.1:51820, em_proxy (running inside GPSTorner) reflects them back, so 10.7.0.1 reaches this iPhone's own
# lockdown service. This lets the free WireGuard app (available in every App Store region) replace LocalDevVPN.
set -euo pipefail
REV="${EMPROXY_REV:-f7104143278a907305103de848dadbb4189fa7ea}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${TMPDIR:-/tmp}/gpstorner-emproxy"
OUT="$HERE/Vendor/EMProxy.xcframework"
TARGET_DIR="${EMPROXY_TARGET_DIR:-$WORK/target}"

rm -rf "$WORK"
git clone --filter=blob:none https://github.com/jkcoxson/em_proxy.git "$WORK"
git -C "$WORK" checkout --quiet "$REV"
rustup target add aarch64-apple-ios aarch64-apple-ios-sim

cd "$WORK"
export IPHONEOS_DEPLOYMENT_TARGET=18.0
cargo build --lib --release --target aarch64-apple-ios --target-dir "$TARGET_DIR"
cargo build --lib --release --target aarch64-apple-ios-sim --target-dir "$TARGET_DIR"

HDR="$WORK/gpstorner-headers"
# Headers go into an EMProxy/ subfolder: Xcode copies every xcframework's headers into the same include/ dir,
# so a top-level module.modulemap would clash with IDevice's. Clang finds include/EMProxy/module.modulemap by name.
rm -rf "$HDR" && mkdir -p "$HDR/EMProxy"
# Hand-written header for the four functions GPSTorner uses (matches src/lib.rs at $REV).
cat > "$HDR/EMProxy/em_proxy.h" <<'H'
#pragma once
int set_server_privatekey(const char *privatekey);
int set_client_publickey(const char *publickey);
int start_emotional_damage(const char *bind_addr);
void stop_emotional_damage(void);
int test_emotional_damage(int timeout);
H
cat > "$HDR/EMProxy/module.modulemap" <<'MAP'
module EMProxy {
  header "em_proxy.h"
  link "em_proxy"
  export *
}
MAP

rm -rf "$OUT"
xcodebuild -create-xcframework \
  -library "$TARGET_DIR/aarch64-apple-ios/release/libem_proxy.a" -headers "$HDR" \
  -library "$TARGET_DIR/aarch64-apple-ios-sim/release/libem_proxy.a" -headers "$HDR" \
  -output "$OUT"
cp "$WORK/LICENSE" "$HERE/Vendor/EMPROXY-LICENSE.txt"
echo "$REV" > "$HERE/Vendor/EMPROXY-REVISION.txt"
du -sh "$OUT"
