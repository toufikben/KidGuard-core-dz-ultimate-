#!/usr/bin/env bash
# Drive KidGuard on the CI emulator and record a Play Console demo video.
#
# Same reasoning as tools/store_shots.sh: the android-emulator-runner executes
# EACH LINE of its `script:` input in a separate `sh -c`, so all state-bearing
# logic lives here and the workflow invokes this file as a single line.
set -euo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${2:-store-assets/video/kidguard-demo.mp4}"
PKG="com.kidguard.app"

adb wait-for-device
sleep 10

# The CI runner renders through swiftshader, so it is CPU-bound. Turning every
# scale animation off is what keeps the launcher from throwing its own
# "isn't responding" dialog on top of the app mid-recording -- that dialog
# covers the very disclosure screens the video has to show.
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put system window_animation_scale 0
adb shell settings put system transition_animation_scale 0
adb shell settings put system animator_duration_scale 0
# On a shared runner the emulator's launcher can miss a frame budget and throw
# its "isn't responding" dialog *above* the app, hiding the very disclosure
# screens the clip exists to show. This suppresses those system dialogs.
adb shell settings put global hide_error_dialogs 1

adb install -r "$APK"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_COARSE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_BACKGROUND_LOCATION || true
# Give the emulator an actual GPS fix so the map scene shows a real child
# position instead of "waiting for location" (lng first, then lat).
adb emu geo fix 3.0588 36.7538 || true
adb shell appops set "$PKG" GET_USAGE_STATS allow || true
# Pre-grant VPN consent so the system dialog never wedges the recording.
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

adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
python3 -m pip install --quiet websockets
python3 tools/store_video.py "$OUT"

adb shell am force-stop "$PKG" || true
