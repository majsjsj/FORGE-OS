#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-$HOME/Android/Sdk}"
TOOLS_VERSION="15859902"
TOOLS_SHA256="4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583"
TOOLS_DIR="$SDK_ROOT/cmdline-tools/latest"
mkdir -p "$SDK_ROOT/cmdline-tools"

if [ ! -x "$TOOLS_DIR/bin/sdkmanager" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "https://dl.google.com/android/repository/commandlinetools-linux-${TOOLS_VERSION}_latest.zip" -o "$tmp/android-tools.zip"
  echo "$TOOLS_SHA256  $tmp/android-tools.zip" | sha256sum -c -
  unzip -q "$tmp/android-tools.zip" -d "$tmp"
  rm -rf "$TOOLS_DIR"
  mkdir -p "$TOOLS_DIR"
  cp -a "$tmp/cmdline-tools/." "$TOOLS_DIR/"
fi

SDKMANAGER="$TOOLS_DIR/bin/sdkmanager"
echo "Android SDK location: $SDK_ROOT"
echo "The next command is interactive. Review and accept Google's Android SDK licenses yourself."
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --licenses
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --install \
  "platform-tools" \
  "platforms;android-35" \
  "build-tools;35.0.0"

PROFILE="$HOME/.bashrc"
grep -q 'ANDROID_HOME=.*Android/Sdk' "$PROFILE" 2>/dev/null || {
  printf '\nexport ANDROID_HOME="$HOME/Android/Sdk"\nexport ANDROID_SDK_ROOT="$ANDROID_HOME"\nexport PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"\n' >> "$PROFILE"
}
echo "Android SDK packages installed. Open a new terminal, then run: flutter doctor -v"
