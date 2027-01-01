#!/usr/bin/env sh
# Install sweep skills, or with --bin the sweep command.
#   curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- better-typography oklch-skill
#   curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- --bin
#
# Options: --dir <path>  target skills directory (default: ~/.claude/skills; use .claude/skills for a project)
#          --group <g>   install a whole group: design, motion, review, engineering, decision
#          --force       overwrite skills that already exist
#          --list        list available skills and exit
#          --bin         install the command instead (default --dir: ~/.local/bin)
#          --version <v> with --bin, a version such as 0.1.0 (default: the latest release)
# Env:     SWEEP_ARCHIVE   tarball URL override for skills (default: GitHub main)
#          SWEEP_RELEASES  releases URL override for --bin

set -eu

ARCHIVE="${SWEEP_ARCHIVE:-https://codeload.github.com/mthdOS/sweep/tar.gz/refs/heads/main}"
RELEASES="${SWEEP_RELEASES:-https://github.com/mthdOS/sweep/releases}"
DIR=""
BIN=0
VERSION=""
FORCE=0
LIST=0
GROUPS_WANTED=""
NAMES=""

while [ $# -gt 0 ]; do
    case "$1" in
        --dir)   [ $# -ge 2 ] || { echo "sweep: --dir needs a path" >&2; exit 1; }; DIR="$2"; shift 2 ;;
        --group) [ $# -ge 2 ] || { echo "sweep: --group needs a name" >&2; exit 1; }; GROUPS_WANTED="$GROUPS_WANTED $2"; shift 2 ;;
        --bin)   BIN=1; shift ;;
        --version) [ $# -ge 2 ] || { echo "sweep: --version needs a version" >&2; exit 1; }; VERSION="${2#v}"; shift 2 ;;
        --force) FORCE=1; shift ;;
        --list)  LIST=1; shift ;;
        -*)      echo "sweep: unknown option: $1" >&2; exit 1 ;;
        *)       NAMES="$NAMES $1"; shift ;;
    esac
done

command -v curl >/dev/null 2>&1 || { echo "sweep: curl is required" >&2; exit 1; }
command -v tar >/dev/null 2>&1 || { echo "sweep: tar is required" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

install_bin() {
    case "$(uname -s)" in
        Linux)  os=linux ;;
        Darwin) os=darwin ;;
        *)      echo "sweep: no binary for $(uname -s)" >&2; exit 1 ;;
    esac
    case "$(uname -m)" in
        x86_64|amd64)  arch=x64 ;;
        arm64|aarch64) arch=arm64 ;;
        *)             echo "sweep: no binary for $(uname -m)" >&2; exit 1 ;;
    esac
    archive="sweep-$os-$arch.tar.gz"
    if [ -n "$VERSION" ]; then url="$RELEASES/download/v$VERSION"; else url="$RELEASES/latest/download"; fi

    curl -fsSL "$url/$archive" -o "$TMP/$archive" || { echo "sweep: couldn't download $url/$archive" >&2; exit 1; }
    curl -fsSL "$url/SHA256SUMS" -o "$TMP/SHA256SUMS" || { echo "sweep: couldn't download $url/SHA256SUMS" >&2; exit 1; }
    expected="$(awk -v name="$archive" '$2 == name { print $1 }' "$TMP/SHA256SUMS")"
    if command -v sha256sum >/dev/null 2>&1; then
        actual="$(sha256sum "$TMP/$archive" | cut -d ' ' -f 1)"
    else
        actual="$(shasum -a 256 "$TMP/$archive" | cut -d ' ' -f 1)"
    fi
    if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
        echo "sweep: $archive doesn't match its checksum" >&2
        exit 1
    fi

    # Runs it before it replaces a version that works.
    tar -xzf "$TMP/$archive" -C "$TMP" sweep
    version="$("$TMP/sweep" --version)" || { echo "sweep: the binary doesn't run on this machine" >&2; exit 1; }
    mkdir -p "$DIR"
    cp "$TMP/sweep" "$DIR/.sweep.$$"
    mv -f "$DIR/.sweep.$$" "$DIR/sweep"
    echo "sweep: installed $version -> $DIR/sweep"
    case ":$PATH:" in
        *":$DIR:"*) ;;
        *) echo "sweep: $DIR is not on your PATH" ;;
    esac
}

if [ "$BIN" -eq 1 ]; then
    DIR="${DIR:-$HOME/.local/bin}"
    install_bin
    exit 0
fi
DIR="${DIR:-$HOME/.claude/skills}"

curl -fsSL "$ARCHIVE" -o "$TMP/sweep.tar.gz"
tar -xzf "$TMP/sweep.tar.gz" -C "$TMP"
SRC="$(find "$TMP" -mindepth 2 -maxdepth 2 -type d -name skills | head -n 1)"
[ -n "$SRC" ] || { echo "sweep: no skills/ directory in archive" >&2; exit 1; }

if [ "$LIST" -eq 1 ]; then
    for g in "$SRC"/*/; do
        printf '%s: ' "$(basename "$g")"
        for s in "$g"*/; do printf '%s ' "$(basename "$s")"; done
        echo
    done
    exit 0
fi

mkdir -p "$DIR"
installed=0
skipped=0

install_one() {
    name="$(basename "$1")"
    if [ -e "$DIR/$name" ] && [ "$FORCE" -ne 1 ]; then
        echo "skip   $name (exists; use --force)"
        skipped=$((skipped + 1))
        return
    fi
    rm -rf "${DIR:?}/$name"
    cp -R "$1" "$DIR/$name"
    installed=$((installed + 1))
}

if [ -z "$NAMES" ] && [ -z "$GROUPS_WANTED" ]; then
    for d in "$SRC"/*/*/; do install_one "${d%/}"; done
else
    for g in $GROUPS_WANTED; do
        [ -d "$SRC/$g" ] || { echo "sweep: no such group: $g" >&2; exit 1; }
        for d in "$SRC/$g"/*/; do install_one "${d%/}"; done
    done
    for n in $NAMES; do
        d="$(find "$SRC" -mindepth 2 -maxdepth 2 -type d -name "$n" | head -n 1)"
        [ -n "$d" ] || { echo "sweep: no such skill: $n (see --list)" >&2; exit 1; }
        install_one "$d"
    done
fi

echo "sweep: installed $installed, skipped $skipped -> $DIR"
