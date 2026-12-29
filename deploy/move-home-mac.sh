#!/bin/bash
# One-time move of JULIET's user data from ~/Developer/destiny-juliet to the standard Mac folder. Safe to run again.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
OLD="$HOME/Developer/destiny-juliet"
NEW="$HOME/Library/Application Support/JULIET"
LABEL=com.hazmatic.juliet-sampler
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if pgrep -x Claude >/dev/null; then echo "Quit Claude with Cmd+Q, then run this again."; exit 1; fi

if [ -d "$OLD" ]; then
  if [ -e "$OLD/.git" ] || [ -e "$OLD/src" ]; then echo "$OLD holds code, not user data. Nothing was moved."; exit 1; fi
  if [ -d "$NEW" ] && [ -n "$(ls -A "$NEW")" ]; then echo "$NEW already has files. Nothing was moved."; exit 1; fi
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  for _ in $(seq 60); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
  if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then echo "The collector did not stop. Run this again in a few minutes."; exit 1; fi
  mkdir -p "$(dirname "$NEW")"
  [ ! -d "$NEW" ] || rmdir "$NEW"
  mv "$OLD" "$NEW"
  chmod 700 "$NEW"
  echo "Moved $OLD to $NEW"
elif [ ! -d "$NEW" ]; then
  echo "Nothing to move: $OLD does not exist."; exit 1
fi

node "$SRC/src/cli.js" register --home "$NEW"
# Only the machine that runs the collector has its service file.
if [ -f "$PLIST" ]; then bash "$SRC/deploy/install-mac.sh"; fi
echo "Done. Open Claude again."
