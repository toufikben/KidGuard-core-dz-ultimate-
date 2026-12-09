#!/usr/bin/env bash
# Bootstraps the CI emulator for the exhaustive QA drive (tools/qa_drive.py).
#
# Same reasoning as tools/store_video.sh: the android-emulator-runner executes
# EACH LINE of its `script:` input in a separate `sh -c`, so all state-bearing
# logic lives here and the workflow invokes this file as a single line.
set -uo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${2:-qa-artifacts}"
PKG="com.kidguard.app"
mkdir -p "$OUT"

adb wait-for-device
sleep 10

# swiftshader on a shared runner is CPU-bound: animations off + system error
# dialogs suppressed so ANR popups never cover the app mid-drive.
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put system window_animation_scale 0
adb shell settings put system transition_animation_scale 0
adb shell settings put system animator_duration_scale 0
adb shell settings put global hide_error_dialogs 1

# Clean logcat baseline: everything archived comes from this QA run only.
adb logcat -c || true

adb install -r "$APK"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_COARSE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_BACKGROUND_LOCATION || true
# Emulator GPS fix near the app's default fallback coordinates (Algiers).
adb emu geo fix 3.0588 36.7538 || true
adb shell appops set "$PKG" GET_USAGE_STATS allow || true
# Pre-grant VPN consent so the system dialog never wedges the drive.
adb shell appops set "$PKG" ACTIVATE_VPN allow || true

adb shell am start -n "$PKG/.MainActivity"

# Wait up to 2 minutes for the WebView devtools socket.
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
  adb logcat -d 2>/dev/null | grep -iE "kidguard|AndroidRuntime|FATAL|died|Process: com.kidguard" | tail -80 || true
  exit 1
fi

# Record the exact build under test next to the evidence.
adb shell dumpsys package "$PKG" 2>/dev/null | grep -E "versionCode|versionName|firstInstallTime|lastUpdateTime" > "$OUT/build-info.txt" || true

adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
python3 -m pip install --quiet websockets
python3 tools/qa_drive.py "$OUT" "$APK"
RC=$?

# Full-session evidence even when the drive exits early.
adb logcat -d > "$OUT/logcat.txt" 2>/dev/null || true
adb shell dumpsys notification --noredact > "$OUT/dumpsys-notification.txt" 2>/dev/null || true
adb shell dumpsys accessibility > "$OUT/dumpsys-accessibility.txt" 2>/dev/null || true

adb shell am force-stop "$PKG" || true
exit $RC
