#!/usr/bin/env bash
# Drive KidGuard on the CI emulator and capture Play-ready screenshots.
#
# Why this is a file and not an inline `script:` block in the workflow:
# ReactiveCircus/android-emulator-runner runs EACH LINE of its `script` input
# in a SEPARATE `sh -c`. Shell state therefore does not survive from one line
# to the next -- a multi-line `for ...; do ... done` is parsed as three
# unrelated fragments and dies with "Syntax error: end of file unexpected
# (expecting done)", and a `PID=$(...)` on one line is invisible to the next.
# Putting the whole sequence in one file, invoked as a single line, sidesteps
# that entirely.
set -euo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUTDIR="${2:-store-assets/shots}"
PKG="com.kidguard.app"

adb wait-for-device
# Let the launcher settle so the installed-app list the app reads is populated.
sleep 10

adb install -r "$APK"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_COARSE_LOCATION || true
adb shell appops set "$PKG" GET_USAGE_STATS allow || true

adb shell am start -n "$PKG/.MainActivity"

# Wait up to 2 minutes for the WebView devtools socket. A cold emulator is
# slow, and the socket only appears once the WebView is actually rendering
# (which in turn proves FLAG_DEBUGGABLE was honoured).
PID=""
for _ in $(seq 1 60); do
  PID=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | tr -d ' ' || true)
  if [ -n "$PID" ] && adb shell "cat /proc/net/unix 2>/dev/null" | grep -q "webview_devtools_remote_" 2>/dev/null; then
    break
  fi
  sleep 2
done

echo "app pid: ${PID:-<none>}"
if [ -z "$PID" ]; then
  echo "=== app did not stay alive; logcat tail ==="
  adb logcat -d 2>/dev/null | grep -iE "kidguard|AndroidRuntime|FATAL|Force finishing|died|Process: com.kidguard" | tail -80 || true
  echo "=== foreground activity ==="
  adb shell dumpsys activity activities 2>/dev/null | grep -iE "topResumedActivity|mResumedActivity" | tail -5 || true
  exit 1
fi

adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
python3 -m pip install --quiet websockets pillow
python3 tools/store_shots.py "$OUTDIR"

# Leave the device clean; the runner is discarded anyway.
adb shell am force-stop "$PKG" || true
