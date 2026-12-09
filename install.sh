#!/bin/sh
# Copy this kit, at its current tag, into an app:  ./install.sh <app's folder for it>
# Check that an app's copy is untouched:          ./install.sh --check <that folder>
# The copy is never edited in the app. Change the kit, tag it, and install again.
set -e
FILES="player.js player.d.ts player.css logic.js slideshow.js slideshow.d.ts slideshow.css photo.js photo.d.ts photo.css search.js search.d.ts search.css"
check=0
[ "$1" = "--check" ] && { check=1; shift; }
dest="$1"
[ -n "$dest" ] || { echo "usage: $0 [--check] <folder>" >&2; exit 2; }
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)   # resolved before moving to the kit's folder
cd "$(dirname "$0")"
if [ $check = 1 ]; then
  [ -f "$dest/MEDIA-KIT.txt" ] || { echo "no MEDIA-KIT.txt in $dest" >&2; exit 1; }
  cd "$dest" && grep '^[0-9a-f]\{64\}  ' MEDIA-KIT.txt | shasum -a 256 -c --quiet && echo "media-kit copy in $dest is untouched"
  exit
fi
version=$(git describe --tags --always --dirty 2>/dev/null || echo unknown)
case "$version" in *dirty*) echo "commit the kit before installing it ($version)" >&2; exit 1;; esac
present=""
for f in $FILES; do [ -f "$f" ] && { cp "$f" "$dest/$f"; present="$present $f"; }; done
{
  echo "media-kit $version, from https://github.com/mrkit/media-kit"
  echo "Do not edit these files here. Change the kit, tag it, then run its install.sh into this folder."
  echo
  (cd "$dest" && shasum -a 256 $present)
} > "$dest/MEDIA-KIT.txt"
echo "installed media-kit $version into $dest:$present"
