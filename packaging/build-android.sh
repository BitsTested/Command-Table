#!/usr/bin/env bash
# Requires Android SDK build tools, platform jar, and a locally held signing key.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_BUILD_TOOLS:?Provide the Android SDK build-tools directory}"
: "${ANDROID_JAR:?Provide the Android platform android.jar}"
: "${CT_KEYSTORE:?Provide the signing keystore path}"
: "${CT_KEYSTORE_PASS:?Provide the keystore password}"
test -s dist/device/index.html
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{res/drawable-nodpi,assets,classes,dex} dist/apps
cp public/icons/icon-192.png "$tmp/res/drawable-nodpi/icon.png"
cp -R dist/device "$tmp/assets/web"
"$ANDROID_BUILD_TOOLS/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$ANDROID_BUILD_TOOLS/aapt2" link -o "$tmp/base.apk" -I "$ANDROID_JAR" --manifest packaging/android/AndroidManifest.xml -A "$tmp/assets" "$tmp/res.zip"
if [[ -n "${ECJ_JAR:-}" ]]; then
  java -jar "$ECJ_JAR" -8 -bootclasspath "$ANDROID_JAR" -d "$tmp/classes" packaging/android/TableActivity.java
else
  javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d "$tmp/classes" packaging/android/TableActivity.java
fi
(cd "$tmp/classes" && zip -qr "$tmp/classes.jar" .)
"$ANDROID_BUILD_TOOLS/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$tmp/dex" "$tmp/classes.jar"
(cd "$tmp/dex" && zip -q "$tmp/base.apk" classes.dex)
"$ANDROID_BUILD_TOOLS/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
out="dist/apps/Command-Table-Android-Quest.apk"
"$ANDROID_BUILD_TOOLS/apksigner" sign --ks "$CT_KEYSTORE" --ks-pass env:CT_KEYSTORE_PASS --out "$out" "$tmp/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" verify --verbose --print-certs "$out"
