#!/bin/bash
# Installs the sampler as a background service on a Mac. Re-run it to update the code.
# Needs DATA/.env with BUNGIE_API_KEY and a first run already done (DATA is below).
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="$HOME/Library/Application Support/JULIET"
APP="$HOME_DIR/server"
DATA="$HOME_DIR/data"
LOGS="$HOME/Library/Logs/JULIET"
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
if [ -d "$ICLOUD" ]; then SHARED="$ICLOUD/JULIET"; else SHARED="$HOME_DIR"; fi
LABEL=com.hazmatic.juliet-sampler
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$(command -v node)"
if [ -d "$HOME/Developer/destiny-juliet/data" ]; then echo "Your data is in the old folder. Run: bash deploy/move-home-mac.sh"; exit 1; fi
[ -f "$DATA/.env" ] || { echo "Missing $DATA/.env"; exit 1; }

# Stop first, so nothing is writing while files move. Unloading can take a while.
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
for _ in $(seq 60); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then echo "The service did not stop. Run this again in a few minutes."; exit 1; fi

# A separate copy, so editing the code never changes the running service until you install.
mkdir -p "$APP" "$LOGS" "$SHARED" "$HOME/Library/LaunchAgents"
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
    <string>--publish</string><string>$SHARED/exports/popularity-summary.json</string>
    <string>--mirror</string><string>$SHARED/backups</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>$LOGS/sampler.log</string>
  <key>StandardErrorPath</key><string>$LOGS/sampler.log</string>
</dict></plist>
PLIST_END

launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. Log: $LOGS/sampler.log"
