#!/usr/bin/env sh
# Install sweep skills.
#   curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- better-typography oklch-skill
#
# Options: --dir <path>  target skills directory (default: ~/.claude/skills; use .claude/skills for a project)
#          --group <g>   install a whole group: design, motion, review, engineering, decision
#          --force       overwrite skills that already exist
#          --list        list available skills and exit
# Env:     SWEEP_ARCHIVE  tarball URL override (default: GitHub main)

set -eu

ARCHIVE="${SWEEP_ARCHIVE:-https://codeload.github.com/mthdOS/sweep/tar.gz/refs/heads/main}"
DIR="$HOME/.claude/skills"
FORCE=0
LIST=0
GROUPS_WANTED=""
NAMES=""

while [ $# -gt 0 ]; do
    case "$1" in
        --dir)   [ $# -ge 2 ] || { echo "sweep: --dir needs a path" >&2; exit 1; }; DIR="$2"; shift 2 ;;
        --group) [ $# -ge 2 ] || { echo "sweep: --group needs a name" >&2; exit 1; }; GROUPS_WANTED="$GROUPS_WANTED $2"; shift 2 ;;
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
