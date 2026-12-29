#!/bin/bash
# One-time tidy for a Mac that had the code in iCloud Drive. Run it from the new local clone. Safe to run again.
# It copies data out of the old folder and never deletes the old folder.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
OLD="$ICLOUD/Developer/destiny-juliet"
SHARED="$ICLOUD/JULIET"
HOME_DIR="$HOME/Library/Application Support/JULIET"
CACHES="$HOME/Library/Caches/JULIET"
LOGS="$HOME/Library/Logs/JULIET"
LABEL=com.hazmatic.juliet-sampler
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

case "$SRC" in *"Mobile Documents"*) echo "Run this from the local clone in ~/Developer, not from iCloud."; exit 1;; esac
if pgrep -x Claude >/dev/null; then echo "Quit Claude with Cmd+Q, then run this again."; exit 1; fi

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
for _ in $(seq 60); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then echo "The collector did not stop. Run this again in a few minutes."; exit 1; fi

# Copies files that the destination does not have yet.
copy_new() {
  [ -d "$1" ] || return 0
  (cd "$1" && find . -type f ! -name .DS_Store) | while IFS= read -r f; do
    [ -e "$2/$f" ] && continue
    mkdir -p "$(dirname "$2/$f")"
    cp -p "$1/$f" "$2/$f"
  done
}
copy_new "$OLD/exports" "$SHARED/exports"
copy_new "$OLD/backups" "$SHARED/backups"
copy_new "$OLD/leaderboard-data" "$HOME_DIR/leaderboard-data"

mkdir -p "$CACHES" "$LOGS"
move_into() { if [ -e "$1" ] && [ ! -e "$2" ]; then mv "$1" "$2"; fi; }
move_into "$HOME_DIR/cache" "$CACHES/server"
move_into "$HOME_DIR/data/cache" "$CACHES/collector"
move_into "$HOME_DIR/data/sampler.log" "$LOGS/sampler.log"

node "$SRC/src/cli.js" register --home "$HOME_DIR"
if [ -f "$PLIST" ]; then bash "$SRC/deploy/install-mac.sh"; fi
echo "Done. Open Claude again."
