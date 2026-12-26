#!/bin/sh
# Test clips for the demo and the tests: generated test patterns, never real footage.
set -e
cd "$(dirname "$0")"
mkdir -p media
[ -f media/a.mp4 ] || ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=1280x720:rate=60:duration=12" -f lavfi -i "sine=frequency=440:duration=12" \
  -c:v libx264 -pix_fmt yuv420p -g 30 -c:a aac -shortest media/a.mp4
[ -f media/a2.mp4 ] || cp media/a.mp4 media/a2.mp4
[ -f media/b.mp4 ] || ffmpeg -loglevel error -y -f lavfi -i "smptebars=size=720x1280:rate=30:duration=8" -f lavfi -i "sine=frequency=660:duration=8" \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest media/b.mp4
[ -f media/c.webm ] || ffmpeg -loglevel error -y -f lavfi -i "mandelbrot=size=640x480:rate=24" -t 6 -c:v libvpx-vp9 -b:v 300k media/c.webm
[ -f media/p1.jpg ] || ffmpeg -loglevel error -y -f lavfi -i "testsrc=size=1600x1000" -frames:v 1 media/p1.jpg
[ -f media/p2.jpg ] || ffmpeg -loglevel error -y -f lavfi -i "rgbtestsrc=size=1000x1500" -frames:v 1 media/p2.jpg
# A scrub sprite for a.mp4: one 160x90 frame a second, 4 across, and its WebVTT track.
if [ ! -f media/a.vtt ]; then
  ffmpeg -loglevel error -y -i media/a.mp4 -vf "fps=1,scale=160:90,tile=4x3" -frames:v 1 media/a-sprite.jpg
  { echo WEBVTT; echo; i=0; while [ $i -lt 12 ]; do
      x=$(( (i % 4) * 160 )); y=$(( (i / 4) * 90 ))
      printf '00:00:%02d.000 --> 00:00:%02d.000\na-sprite.jpg#xywh=%d,%d,160,90\n\n' $i $((i+1)) $x $y
      i=$((i+1)); done; } > media/a.vtt
fi
ls -la media
