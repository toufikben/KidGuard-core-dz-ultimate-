#!/usr/bin/env bash
# Record six story-style promo clips on the CI emulator and splice them with
# generated title/end cards (tools/make_cards.py) via ffmpeg ON THE RUNNER.
# Nothing renders on the local machine; finished mp4s are uploaded as the
# story-videos artifact for download.
set -uo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${2:-story-videos}"
PKG="com.kidguard.app"
mkdir -p "$OUT"

command -v ffmpeg >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg; }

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

# Arabic title cards (reshaped text + Noto Naskh when downloadable).
python3 -m pip install --quiet arabic-reshaper python-bidi pillow || true
mkdir -p /usr/share/fonts/truetype/noto 2>/dev/null || true
curl -fsSL -o /tmp/NotoNaskhArabic-Regular.ttf https://github.com/google/fonts/raw/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf 2>/dev/null || true
curl -fsSL -o /tmp/NotoNaskhArabic-Bold.ttf https://github.com/google/fonts/raw/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf 2>/dev/null || true
sudo mkdir -p /usr/share/fonts/truetype/noto 2>/dev/null || true
sudo cp /tmp/NotoNaskhArabic-*.ttf /usr/share/fonts/truetype/noto/ 2>/dev/null || true

adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
python3 -m pip install --quiet websockets
python3 tools/make_cards.py "$OUT" || true
python3 tools/story_drive.py "$OUT"
RC=$?

# Splice: [title card 2s][clip][end card 2.5s], pillarboxed to 720x1280.
splice() {
  local key="$1" name="$2"
  local raw="$OUT/raw-$key.mp4"
  local fin="$OUT/$name"
  if [ ! -s "$raw" ]; then echo "MISSING raw for $key"; return 1; fi
  if [ -s "$OUT/card-$key.png" ] && [ -s "$OUT/card-end.png" ]; then
    ffmpeg -y -v error -loop 1 -t 2 -i "$OUT/card-$key.png" -i "$raw" -loop 1 -t 2.5 -i "$OUT/card-end.png" \
      -filter_complex "[0:v]scale=720:1280,setsar=1,fps=30[v0];[1:v]scale=590:1280:force_original_aspect_ratio=increase,crop=590:1280,pad=720:1280:(ow-iw)/2:0:black,setsar=1,fps=30[v1];[2:v]scale=720:1280,setsar=1,fps=30[v2];[v0][v1][v2]concat=n=3:v=1:a=0[v]" \
      -map "[v]" -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -movflags +faststart "$fin"
  else
    ffmpeg -y -v error -i "$raw" -vf "scale=590:1280:force_original_aspect_ratio=increase,crop=590:1280,pad=720:1280:(ow-iw)/2:0:black,setsar=1" \
      -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -movflags +faststart "$fin"
  fi
}

for pair in "s1-first-phone story-s1-first-phone.mp4" "s2-bedtime story-s2-bedtime.mp4" "s3-extra-time story-s3-extra-time.mp4" "s4-safe-zone story-s4-safe-zone.mp4" "s5-safe-browsing story-s5-safe-browsing.mp4" "s6-parent-tour story-s6-parent-tour.mp4"; do
  set -- $pair
  if splice "$1" "$2"; then
    rm -f "$OUT/raw-$1.mp4"
  else
    echo "WARN splice failed for $1 - keeping raw recording"
    cp "$OUT/raw-$1.mp4" "$OUT/$2" 2>/dev/null || true
  fi
done
rm -f "$OUT"/card-*.png

for f in "$OUT"/*.mp4; do
  echo "--- $f"
  ffprobe -v error -show_entries format=duration,size -of default=noprint_wrappers=1 "$f" || true
done

adb shell am force-stop "$PKG" || true
if ls "$OUT"/story-*.mp4 >/dev/null 2>&1; then
  echo "story clips produced (drive RC=$RC tolerated)"
  exit 0
fi
exit $RC
