#!/usr/bin/env bash
# Builds Vendor/IDevice.xcframework (static library + header + module map) from the open-source
# idevice library (MIT, https://github.com/jkcoxson/idevice) at a pinned, reviewed commit.
# Requires a Mac with Xcode and Rust (https://rustup.rs). The release ZIP already contains the result,
# so you only need this when updating idevice.
set -euo pipefail
REV="${IDEVICE_REV:-49e95846aede47a819177fcd51fcfbf92f1087a1}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${TMPDIR:-/tmp}/gpstorner-idevice"
OUT="$HERE/Vendor/IDevice.xcframework"
TARGET_DIR="${CARGO_TARGET_DIR:-$WORK/target}"

rm -rf "$WORK"
git clone --filter=blob:none https://github.com/jkcoxson/idevice.git "$WORK"
git -C "$WORK" checkout --quiet "$REV"
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
# On an Intel Mac the iOS Simulator runs x86_64 – add that slice there (Apple Silicon only needs arm64).
SIM_X86=""; if [ "$(uname -m)" = "x86_64" ]; then SIM_X86=1; rustup target add x86_64-apple-ios; fi

cd "$WORK/ffi"
FEATURES="full,ring"
export IPHONEOS_DEPLOYMENT_TARGET=18.0
BINDGEN_EXTRA_CLANG_ARGS="--sysroot=$(xcrun --sdk iphoneos --show-sdk-path)" \
  cargo build --release --target aarch64-apple-ios --no-default-features --features "$FEATURES"
BINDGEN_EXTRA_CLANG_ARGS="--sysroot=$(xcrun --sdk iphonesimulator --show-sdk-path)" \
  cargo build --release --target aarch64-apple-ios-sim --no-default-features --features "$FEATURES"
if [ -n "$SIM_X86" ]; then
  BINDGEN_EXTRA_CLANG_ARGS="--sysroot=$(xcrun --sdk iphonesimulator --show-sdk-path)" \
    cargo build --release --target x86_64-apple-ios --no-default-features --features "$FEATURES"
fi
SIM_LIB="$TARGET_DIR/aarch64-apple-ios-sim/release/libidevice_ffi.a"
if [ -n "$SIM_X86" ]; then
  mkdir -p "$WORK/sim-fat"; SIM_LIB="$WORK/sim-fat/libidevice_ffi.a"
  lipo -create "$TARGET_DIR/aarch64-apple-ios-sim/release/libidevice_ffi.a" "$TARGET_DIR/x86_64-apple-ios/release/libidevice_ffi.a" -output "$SIM_LIB"
fi

HDR="$WORK/gpstorner-headers"
rm -rf "$HDR" && mkdir -p "$HDR"
cp "$WORK/ffi/idevice.h" "$HDR/idevice.h"
cat > "$HDR/module.modulemap" <<'MAP'
module IDevice {
  header "idevice.h"
  link "idevice_ffi"
  export *
}
MAP

rm -rf "$OUT"
xcodebuild -create-xcframework \
  -library "$TARGET_DIR/aarch64-apple-ios/release/libidevice_ffi.a" -headers "$HDR" \
  -library "$SIM_LIB" -headers "$HDR" \
  -output "$OUT"
cp "$WORK/LICENSE.txt" "$HERE/Vendor/IDEVICE-LICENSE.txt"
echo "$REV" > "$HERE/Vendor/IDEVICE-REVISION.txt"
du -sh "$OUT"
