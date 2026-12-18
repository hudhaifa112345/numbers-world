#!/usr/bin/env bash
# Grades the four MotionSites background videos to the «أفق تقني» palette and encodes
# desktop (1920x1080) + mobile (720x1280 portrait crop) H.264 files and WebP posters.
# Usage: bash scripts/grade-videos.sh <raw-dir> <out-dir> [name ...]
set -euo pipefail
RAW="$1"; OUT="$2"; shift 2
mkdir -p "$OUT"

# Shared finish: deep blacks matched to the page colour (#030407), full-strength colour (no fading).
FIN="curves=r='0/0.012 1/0.98':g='0/0.016 1/0.97':b='0/0.026 1/0.98'"

grade() {
  case "$1" in
    02-earth)   echo "hue=s=1.08,curves=all='0/0 0.06/0.025 1/1',$FIN" ;;
    03-rings)   echo "hue=h=-6:s=1.0,curves=all='0/0 0.06/0.025 1/1',$FIN" ;;
    08-circuit) echo "hue=h=28:s=1.35,colorbalance=rm=-0.05:bm=0.07:rh=-0.03:bh=0.03,curves=all='0/0 0.06/0.02 1/1',$FIN" ;;
    72-fan)     echo "huesaturation=colors=r:hue=38:saturation=-0.18,huesaturation=colors=y:hue=8:saturation=-0.1,huesaturation=colors=m:saturation=-0.1,curves=all='0/0 0.12/0.03 1/1',$FIN" ;;
  esac
}

names=("$@"); [ ${#names[@]} -eq 0 ] && names=(02-earth 03-rings 08-circuit 72-fan)
for n in "${names[@]}"; do
  src="$RAW/$n.mp4"; g=$(grade "$n")
  # desktop
  ffmpeg -v error -y -i "$src" -an -vf "scale=1920:-2:flags=lanczos,$g,format=yuv420p" \
    -c:v libx264 -preset slow -crf 27 -r 24 -g 48 -profile:v high -movflags +faststart "$OUT/$n-1080.mp4"
  # mobile portrait
  ffmpeg -v error -y -i "$src" -an -vf "scale=-2:1280:flags=lanczos,crop=720:1280,$g,format=yuv420p" \
    -c:v libx264 -preset slow -crf 28 -r 24 -g 48 -profile:v high -movflags +faststart "$OUT/$n-720p.mp4"
  # posters = first frame (so the fade-in from poster to video is seamless)
  ffmpeg -v error -y -i "$OUT/$n-1080.mp4" -frames:v 1 -c:v libwebp -quality 72 "$OUT/$n-1080.webp"
  ffmpeg -v error -y -i "$OUT/$n-720p.mp4" -frames:v 1 -c:v libwebp -quality 70 "$OUT/$n-720p.webp"
  echo "$n: $(stat -c %s "$OUT/$n-1080.mp4") / $(stat -c %s "$OUT/$n-720p.mp4") bytes"
done
