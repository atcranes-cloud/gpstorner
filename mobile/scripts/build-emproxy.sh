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
# On an Intel Mac the iOS Simulator runs x86_64 – add that slice there (Apple Silicon only needs arm64).
SIM_X86=""; if [ "$(uname -m)" = "x86_64" ]; then SIM_X86=1; rustup target add x86_64-apple-ios; fi

cd "$WORK"
export IPHONEOS_DEPLOYMENT_TARGET=18.0
cargo build --lib --release --target aarch64-apple-ios --target-dir "$TARGET_DIR"
cargo build --lib --release --target aarch64-apple-ios-sim --target-dir "$TARGET_DIR"
SIM_LIB="$TARGET_DIR/aarch64-apple-ios-sim/release/libem_proxy.a"
if [ -n "$SIM_X86" ]; then
  cargo build --lib --release --target x86_64-apple-ios --target-dir "$TARGET_DIR"
  mkdir -p "$WORK/sim-fat"; SIM_LIB="$WORK/sim-fat/libem_proxy.a"
  lipo -create "$TARGET_DIR/aarch64-apple-ios-sim/release/libem_proxy.a" "$TARGET_DIR/x86_64-apple-ios/release/libem_proxy.a" -output "$SIM_LIB"
fi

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
  -library "$SIM_LIB" -headers "$HDR" \
  -output "$OUT"
cp "$WORK/LICENSE" "$HERE/Vendor/EMPROXY-LICENSE.txt"
echo "$REV" > "$HERE/Vendor/EMPROXY-REVISION.txt"
du -sh "$OUT"
