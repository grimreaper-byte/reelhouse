#!/bin/bash
# Builds and runs the Vega app on the Ubuntu build box (Amazon's Vega SDK runs only on Ubuntu), from this PC.
# The box is named in ../.claude/vega-box.json ({"host": "<ssh host>"}, an entry in ~/.ssh/config); nothing on the
# box needs sudo. Work isn't committed until UPDATE, so the source goes over as it is here (tar over SSH, without
# node_modules and builds); the box keeps its own node_modules (Linux), reinstalled when package-lock.json changes.
#
#   scripts/box.sh sync              copy vega/ to the box (~/reelhouse-vega)
#   scripts/box.sh build             sync, then build the release VPKG
#   scripts/box.sh run               build, then install and start it on the emulator (clears the app's data)
#   scripts/box.sh install           build, then update it on the emulator and start it (keeps its data: the sign-in)
#   scripts/box.sh launch | stop     start or stop the installed app (keeps its data)
#   scripts/box.sh front             bring the app back to the front as it was (after KEY_HOMEPAGE)
#   scripts/box.sh emu               start the emulator on the box's screen
#   scripts/box.sh key KEY_DOWN ...  remote keys (KEY_UP/DOWN/LEFT/RIGHT, KEY_ENTER, KEY_BACK, KEY_HOMEPAGE ...)
#   scripts/box.sh text "abc"        type text into the focused text box
#   scripts/box.sh shot <name>       screenshot to vega/.tmp/<name>.png here
#   scripts/box.sh log [seconds]     the app's log lines for a while (default 15 s)
#   scripts/box.sh fetch <dir>       copy the built VPKG here, into <dir>
set -euo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
config="$here/../.claude/vega-box.json"
[ -f "$config" ] || { echo "No $config (see the top of this script)"; exit 1; }
host=$(sed -n 's/.*"host"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config")
[ -n "$host" ] || { echo "No host in $config"; exit 1; }

APP_ID=app.reelhouse.android.main
REMOTE_DIR=reelhouse-vega
VPKG=build/x86_64-release/reelhouse_x86_64.vpkg
ENV='. ~/vega/env; . ~/.nvm/nvm.sh >/dev/null'

on_box() { ssh -o BatchMode=yes "$host" "$ENV; $*"; }

sync() {
  ssh -o BatchMode=yes "$host" "mkdir -p ~/$REMOTE_DIR"
  # Files deleted here are deleted there too: the box's copy is replaced except node_modules and builds.
  tar -C "$here" --exclude=./node_modules --exclude=./build --exclude=./.tmp -czf - . |
    ssh -o BatchMode=yes "$host" "cd ~/$REMOTE_DIR && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name build -exec rm -rf {} + && tar -xzf -"
  on_box "cd ~/$REMOTE_DIR && h=\$(sha256sum package-lock.json | cut -c1-16) && \
    if [ \"\$(cat node_modules/.lock-hash 2>/dev/null)\" != \"\$h\" ]; then npm ci --no-audit --no-fund && echo \$h > node_modules/.lock-hash; fi"
  echo "synced to $host:~/$REMOTE_DIR"
}

build() {
  sync
  on_box "cd ~/$REMOTE_DIR && npm run build:app 2>&1 | tail -5 && ls -la $VPKG"
}

case "${1:-}" in
  sync) sync ;;
  build) build ;;
  run)
    build
    on_box "cd ~/$REMOTE_DIR && vega run-app $VPKG 2>&1 | tail -3" ;;
  install)
    build
    on_box "cd ~/$REMOTE_DIR && vega device terminate-app --appName $APP_ID >/dev/null 2>&1; \
      vega device install-app --packagePath $VPKG 2>&1 | tail -1 && vega device launch-app --appName $APP_ID 2>&1 | tail -1" ;;
  launch) on_box "vega device launch-app --appName $APP_ID 2>&1 | tail -2" ;;
  stop) on_box "vega device terminate-app --appName $APP_ID 2>&1 | tail -2" ;;
  front) on_box "\$(vega which vda) shell 'vlcm launch-app pkg://$APP_ID' 2>&1 | tail -1" ;;
  emu)
    on_box "DISPLAY=:0 XAUTHORITY=/run/user/\$(id -u)/gdm/Xauthority vega virtual-device start -t 300 2>&1 | tail -3" ;;
  key) shift; on_box "~/vega-setup/vvd.sh key $*" ;;
  text) shift; on_box "~/vega-setup/vvd.sh text $(printf '%q' "$*")" ;;
  shot)
    name=${2:-shot}
    mkdir -p "$here/.tmp"
    on_box "~/vega-setup/vvd.sh shot $name" >/dev/null
    scp -q "$host:vega-shots/$name.png" "$here/.tmp/$name.png"
    echo "$here/.tmp/$name.png" ;;
  log)
    secs=${2:-15}
    # Tokens in addresses (?token=) are cut out before anything is printed. The video sink's lines (several a
    # second while a video plays) are left out: they push everything else out of the log within seconds.
    on_box "V=\$(vega which vda); timeout $secs \$V shell 'loggingctl log -f' 2>/dev/null | grep -i -E 'reelhouse|$APP_ID|ReactNativeJS' | grep -v -E 'TIME_UPDATE|Late frame|Bitrate tag|render KeplerVideoSurfaceView' | sed -E 's/(token=)[^&\" ]+/\\1…/g'" || true ;;
  fetch)
    dest=${2:?fetch needs a folder}
    mkdir -p "$dest"
    scp -q "$host:$REMOTE_DIR/$VPKG" "$dest/"
    echo "$dest/$(basename "$VPKG")" ;;
  *) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
