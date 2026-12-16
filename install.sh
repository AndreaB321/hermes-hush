#!/bin/sh
# Install (or update) Hush for Hermes Desktop on macOS or Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/AndreaB321/hermes-hush/main/install.sh | sh
#
# Options (after `sh -s --`):
#   --version 1.0.0   install that release instead of the latest
#   --uninstall       remove Hush
#
# Downloads plugin.js from the GitHub release, checks it against the release's
# plugin.js.sha256, keeps the previous copy as hush-plugin.js.bak and puts the
# new one in $HERMES_HOME/desktop-plugins/hush/ (default ~/.hermes).

set -eu

REPO="AndreaB321/hermes-hush"
DIR="${HERMES_HOME:-$HOME/.hermes}/desktop-plugins"
TAG=""
UNINSTALL=0

while [ $# -gt 0 ]; do
	case "$1" in
	--version)
		[ $# -ge 2 ] || { echo "hush: --version needs a value" >&2; exit 2; }
		TAG="v${2#v}"
		shift 2
		;;
	--uninstall) UNINSTALL=1; shift ;;
	*) echo "hush: unknown option $1" >&2; exit 2 ;;
	esac
done

if [ "$UNINSTALL" = 1 ]; then
	if [ -d "$DIR/hush" ]; then
		rm -f "$DIR/hush/plugin.js"
		rmdir "$DIR/hush" 2>/dev/null || echo "hush: left $DIR/hush (it holds other files)"
		echo "Hush removed. Restart Hermes Desktop (or Reload desktop plugins)."
	else
		echo "Hush is not installed in $DIR."
	fi
	exit 0
fi

if [ -n "$TAG" ]; then
	BASE="https://github.com/$REPO/releases/download/$TAG"
else
	BASE="https://github.com/$REPO/releases/latest/download"
fi

if command -v curl >/dev/null 2>&1; then
	fetch() { curl -fsSL -o "$2" "$1"; }
elif command -v wget >/dev/null 2>&1; then
	fetch() { wget -q -O "$2" "$1"; }
else
	echo "hush: needs curl or wget" >&2
	exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
	sha() { sha256sum "$1" | cut -d' ' -f1; }
elif command -v shasum >/dev/null 2>&1; then
	sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
else
	echo "hush: needs sha256sum or shasum to check the download" >&2
	exit 1
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/hush.XXXXXX")
trap 'rm -rf "$TMP"' EXIT INT TERM

fetch "$BASE/plugin.js" "$TMP/plugin.js" || { echo "hush: download failed: $BASE/plugin.js" >&2; exit 1; }
fetch "$BASE/plugin.js.sha256" "$TMP/plugin.js.sha256" || { echo "hush: download failed: $BASE/plugin.js.sha256" >&2; exit 1; }

WANT=$(cut -d' ' -f1 <"$TMP/plugin.js.sha256")
GOT=$(sha "$TMP/plugin.js")
if [ "$WANT" != "$GOT" ]; then
	echo "hush: checksum mismatch (expected $WANT, got $GOT). Nothing installed." >&2
	exit 1
fi

VERSION=$(sed -n 's/^const VERSION = "\(.*\)";$/\1/p' "$TMP/plugin.js" | head -n 1)

mkdir -p "$DIR/hush"
if [ -f "$DIR/hush/plugin.js" ]; then
	cp "$DIR/hush/plugin.js" "$DIR/hush-plugin.js.bak"
fi
cp "$TMP/plugin.js" "$DIR/hush/plugin.js.new"
mv "$DIR/hush/plugin.js.new" "$DIR/hush/plugin.js"

echo "Hush ${VERSION:-} installed in $DIR/hush/"
echo "Restart Hermes Desktop (or Reload desktop plugins), then open Settings > Plugins > Hush."
