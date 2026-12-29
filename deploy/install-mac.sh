#!/bin/bash
# Installs the sampler as a background service on a Mac. Re-run it to update the code.
# Needs DATA/.env with BUNGIE_API_KEY and a first run already done (DATA is below).
# Moves an older ~/juliet-data and ~/juliet-server into the runtime folder.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="$HOME/Developer/destiny-juliet"
APP="$HOME_DIR/server"
DATA="$HOME_DIR/data"
OLD_APP="$HOME/juliet-server"
OLD_DATA="$HOME/juliet-data"
LABEL=com.hazmatic.juliet-sampler
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$(command -v node)"
[ -f "$DATA/.env" ] || [ -f "$OLD_DATA/.env" ] || { echo "Missing $DATA/.env"; exit 1; }

# Stop first, so nothing is writing while files move. Unloading can take a while.
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
for _ in $(seq 60); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then echo "The service did not stop. Run this again in a few minutes."; exit 1; fi

if [ -d "$OLD_DATA" ]; then
  mkdir -p "$HOME_DIR"
  if [ -e "$DATA" ]; then rmdir "$DATA" || { echo "Both $OLD_DATA and $DATA have files. Nothing was moved."; exit 1; }; fi
  mv "$OLD_DATA" "$DATA"
  echo "Moved $OLD_DATA to $DATA"
fi

# A local copy, so the service never depends on iCloud having the files downloaded.
mkdir -p "$APP" "$HOME/Library/LaunchAgents"
rm -rf "$APP/src"
cp -R "$SRC/src" "$SRC/package.json" "$APP/"

cat > "$PLIST" <<PLIST_END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/caffeinate</string><string>-i</string>
    <string>$NODE</string><string>$APP/src/sampler.js</string><string>run</string>
    <string>--publish</string><string>$SRC/exports/popularity-summary.json</string>
    <string>--mirror</string><string>$SRC/backups</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>$DATA/sampler.log</string>
  <key>StandardErrorPath</key><string>$DATA/sampler.log</string>
</dict></plist>
PLIST_END

launchctl bootstrap "gui/$(id -u)" "$PLIST"
# The old server folder only ever held a copy of the code.
if [ -d "$OLD_APP" ]; then rm -rf "$OLD_APP/src" "$OLD_APP/package.json"; rmdir "$OLD_APP" 2>/dev/null || echo "Left other files in $OLD_APP"; fi
echo "Installed. Log: $DATA/sampler.log"
