#!/bin/sh
# Copies the panel kit into kit/ from a commit, or checks that the copy is what the commit named in kit/README.md holds.
#   sh tools/take-kit.sh ../jtx-panel-kit COMMIT        sh tools/take-kit.sh ../jtx-panel-kit --check
set -eu
from=$1; want=$2
here=$(cd "$(dirname "$0")/.." && pwd)
if [ "$want" = --check ]; then sha=$(sed -n 's/^Commit `\([0-9a-f]*\)`.*/\1/p' "$here/kit/README.md"); else sha=$(git -C "$from" rev-parse --verify "$want^{commit}"); fi
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
git -C "$from" archive -o "$tmp/kit.tar" "$sha" src LICENSE
mkdir "$tmp/kit"; tar xf "$tmp/kit.tar" -C "$tmp/kit"
if [ "$want" = --check ]; then
  diff -r "$tmp/kit/src" "$here/kit/src" && diff "$tmp/kit/LICENSE" "$here/kit/LICENSE" && echo "kit/ is $sha"
else
  rm -rf "$here/kit/src" "$here/kit/LICENSE"
  cp -R "$tmp/kit/src" "$tmp/kit/LICENSE" "$here/kit/"
  sed "s/^Commit \`[0-9a-f]*\`/Commit \`$sha\`/" "$here/kit/README.md" > "$tmp/r" && cp "$tmp/r" "$here/kit/README.md"
  echo "kit/ is now $sha"
fi
