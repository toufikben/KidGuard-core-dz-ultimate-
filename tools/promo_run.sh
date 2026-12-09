#!/usr/bin/env bash
# Record per-feature promo clips on the CI emulator, then transcode them to
# 720x1280 (9:16 social format) with ffmpeg ON THE RUNNER (cloud), so this
# host never has to render video locally.
set -uo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${2:-promo-videos}"
PKG="com.kidguard.app"
mkdir -p "$OUT"

adb wait-for-device
sleep 10

adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put system window_animation_scale 0
adb shell settings put system transition_animation_scale 0
adb shell settings put system animator_duration_scale 0
adb shell settings put global hide_error_dialogs 1

adb install -r "$APK"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_COARSE_LOCATION || true
adb shell pm grant "$PKG" android.permission.ACCESS_BACKGROUND_LOCATION || true
adb emu geo fix 3.0588 36.7538 || true
adb shell appops set "$PKG" GET_USAGE_STATS allow || true
adb shell appops set "$PKG" ACTIVATE_VPN allow || true

adb shell am start -n "$PKG/.MainActivity"

PID=""
for _ in $(seq 1 60); do
  PID=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | tr -d ' ' || true)
  if [ -n "$PID" ] && adb shell "cat /proc/net/unix 2>/dev/null" | grep -q "webview_devtools_remote_" 2>/dev/null; then
    break
  fi
  sleep 2
done

if [ -z "$PID" ]; then
  echo "app did not stay alive"
  exit 1
fi

adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
python3 -m pip install --quiet websockets
python3 tools/promo_drive.py "$OUT"
RC=$?

# Cloud transcode: 9:16 pillarboxed 720x1280, H.264 CRF 28, faststart.
command -v ffmpeg >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg; }
transcode() {
  ffmpeg -y -v error -i "$1" -vf "scale=590:1280:force_original_aspect_ratio=increase,crop=590:1280,pad=720:1280:(ow-iw)/2:0:black,setsar=1" -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -movflags +faststart -an "$2"
}
for pair in "raw-a.mp4 promo-a-apps-blocking.mp4" "raw-b.mp4 promo-b-web-filtering.mp4" "raw-c.mp4 promo-c-safe-zones.mp4" "raw-d.mp4 promo-d-schedules-limits.mp4"; do
  set -- $pair
  if transcode "$OUT/$1" "$OUT/$2"; then
    rm -f "$OUT/$1"
  else
    echo "WARN transcode failed for $1 - keeping raw recording as $2"
    cp "$OUT/$1" "$OUT/$2" 2>/dev/null || true
    rm -f "$OUT/$1"
  fi
done

for f in "$OUT"/*.mp4; do
  echo "--- $f"
  ffprobe -v error -show_entries format=duration,size -of default=noprint_wrappers=1 "$f" || true
done

adb shell am force-stop "$PKG" || true
exit $RC
