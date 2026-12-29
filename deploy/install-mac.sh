#!/bin/bash
# Installs the sampler as a background service on a Mac. Re-run it to update the code.
# Needs ~/juliet-data/.env with BUNGIE_API_KEY and a first run already done.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP="$HOME/juliet-server"
DATA="$HOME/juliet-data"
LABEL=com.hazmatic.juliet-sampler
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$(command -v node)"
[ -f "$DATA/.env" ] || { echo "Missing $DATA/.env"; exit 1; }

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
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>$DATA/sampler.log</string>
  <key>StandardErrorPath</key><string>$DATA/sampler.log</string>
</dict></plist>
PLIST_END

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
# A stopping service can take a while to unload; bootstrap fails until it has.
for _ in $(seq 60); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. Log: $DATA/sampler.log"
