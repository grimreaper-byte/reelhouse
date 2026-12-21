#!/bin/bash
# Builds and runs the Vega app on the Ubuntu build box (Amazon's Vega SDK runs only on Ubuntu), from this PC.
# The box is named in ../.claude/vega-box.json ({"host": "<ssh host>"}, an entry in ~/.ssh/config); nothing on the
# box needs sudo. Work isn't committed until UPDATE, so the source goes over as it is here (tar over SSH, without
# node_modules and builds); the box keeps its own node_modules (Linux), reinstalled when package-lock.json changes.
#
#   scripts/box.sh sync              copy vega/ to the box (~/reelhouse-vega)
#   scripts/box.sh tunnel            build the Go app tunnel (../tunnel/vega) there again; build does it when it changed
#   scripts/box.sh build             sync, then build the release VPKG
#   scripts/box.sh run               build, then install and start it on the device (clears the app's data)
#   scripts/box.sh install           build, then update it on the device and start it (keeps its data: the sign-in)
#   scripts/box.sh launch | stop     start or stop the installed app (keeps its data)
#   scripts/box.sh front             bring the app back to the front as it was (after KEY_HOMEPAGE)
#   scripts/box.sh emu               start the emulator on the box's screen
#   scripts/box.sh key KEY_DOWN ...  remote keys (KEY_UP/DOWN/LEFT/RIGHT, KEY_ENTER, KEY_BACK, KEY_HOMEPAGE ...)
#   scripts/box.sh text "abc"        type text into the focused text box
#   scripts/box.sh shot <name>       screenshot to vega/.tmp/<name>.png here
#   scripts/box.sh log [seconds]     the app's log lines for a while (default 15 s)
#   scripts/box.sh fetch <dir>       copy the built VPKG here, into <dir>
#   scripts/box.sh release <dir>     build, check each VPKG as the Appstore will (vpt validate), copy all three here
#
# The device is the emulator, or with "stick" first (scripts/box.sh stick install, stick key KEY_DOWN ...) the Vega
# stick named in the json ({"stick": "<address>:5555"}, in developer mode): its armv7 package, screenshots taken on
# the stick. "scripts/box.sh stick connect" connects the box to it again after either restarted.
#
# The app tunnel is Go (../tunnel/vega), built on the box with Go in ~/go-sdk and the SDK's clang (scripts/tunnel.sh)
# into ~/reelhouse-vega-tunnel/out; sync copies it into kepler/prebuilt/ for the app's build. Its dependencies are
# vendored here from this PC's Go module cache (Go needed here too), so the box downloads nothing.
set -euo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
config="$here/../.claude/vega-box.json"
[ -f "$config" ] || { echo "No $config (see the top of this script)"; exit 1; }
host=$(sed -n 's/.*"host"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config")
[ -n "$host" ] || { echo "No host in $config"; exit 1; }

# Which device: the emulator, or the stick. vda takes it from ANDROID_SERIAL, the vega CLI from -d.
if [ "${1:-}" = stick ]; then
  shift
  SERIAL=$(sed -n 's/.*"stick"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config")
  [ -n "$SERIAL" ] || { echo "No stick in $config"; exit 1; }
  ARCH=armv7
else
  SERIAL=emulator-5554
  ARCH=x86_64
fi

APP_ID=app.reelhouse.android.main
REMOTE_DIR=reelhouse-vega
TUNNEL_DIR=reelhouse-vega-tunnel
VPKG=build/$ARCH-release/reelhouse_$ARCH.vpkg
ENV=". ~/vega/env; . ~/.nvm/nvm.sh >/dev/null; export ANDROID_SERIAL=$SERIAL"

on_box() { ssh -o BatchMode=yes "$host" "$ENV; $*"; }

sync() {
  ssh -o BatchMode=yes "$host" "mkdir -p ~/$REMOTE_DIR"
  # Files deleted here are deleted there too: the box's copy is replaced except node_modules and builds.
  tar -C "$here" --exclude=./node_modules --exclude=./build --exclude=./.tmp -czf - . |
    ssh -o BatchMode=yes "$host" "cd ~/$REMOTE_DIR && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name build -exec rm -rf {} + && tar -xzf - && \
      if [ -d ~/$TUNNEL_DIR/out ]; then mkdir -p kepler/prebuilt && cp -r ~/$TUNNEL_DIR/out/. kepler/prebuilt/; fi"
  on_box "cd ~/$REMOTE_DIR && h=\$(sha256sum package-lock.json | cut -c1-16) && \
    if [ \"\$(cat node_modules/.lock-hash 2>/dev/null)\" != \"\$h\" ]; then npm ci --no-audit --no-fund && echo \$h > node_modules/.lock-hash; fi"
  echo "synced to $host:~/$REMOTE_DIR"
}

# A fingerprint of the tunnel's Go source and of scripts/tunnel.sh: the box builds it again only when it changes.
tunnel_hash() {
  (cd "$here/.." && find tunnel -path tunnel/bin -prune -o -type f \( -name '*.go' -o -name go.mod -o -name go.sum \) -print |
    LC_ALL=C sort | xargs sha256sum; sha256sum vega/scripts/tunnel.sh) | sha256sum | cut -c1-16
}

# Sends the tunnel's source with its dependencies vendored, and builds it there for the three architectures.
tunnel() {
  local tmp h
  h=$(tunnel_hash)
  command -v go >/dev/null || { echo "Go is needed here to vendor the tunnel's dependencies"; exit 1; }
  tmp=$(mktemp -d)
  tar -C "$here/.." --exclude=tunnel/bin --exclude='*.exe' -cf - tunnel | tar -C "$tmp" -xf -
  (cd "$tmp/tunnel/vega" && GOFLAGS=-mod=mod GOPROXY=off go mod vendor)
  cp "$here/scripts/tunnel.sh" "$tmp/"
  tar -C "$tmp" -czf - tunnel tunnel.sh |
    ssh -o BatchMode=yes "$host" "rm -rf ~/$TUNNEL_DIR && mkdir -p ~/$TUNNEL_DIR && cd ~/$TUNNEL_DIR && tar -xzf -"
  rm -rf "$tmp"
  on_box "sh ~/$TUNNEL_DIR/tunnel.sh ~/$TUNNEL_DIR && echo $h > ~/$TUNNEL_DIR/hash"
}

tunnel_if_changed() {
  local h
  h=$(tunnel_hash)
  [ "$(ssh -o BatchMode=yes "$host" "cat ~/$TUNNEL_DIR/hash 2>/dev/null" || true)" = "$h" ] || tunnel
}

build() {
  tunnel_if_changed
  sync
  on_box "cd ~/$REMOTE_DIR && npm run build:app 2>&1 | tail -5 && ls -la $VPKG"
}

case "${1:-}" in
  sync) sync ;;
  tunnel) tunnel ;;
  build) build ;;
  run)
    build
    on_box "cd ~/$REMOTE_DIR && vega run-app $VPKG -d $SERIAL 2>&1 | tail -3" ;;
  install)
    build
    on_box "cd ~/$REMOTE_DIR && vega device terminate-app -d $SERIAL --appName $APP_ID >/dev/null 2>&1; \
      vega device install-app -d $SERIAL --packagePath $VPKG 2>&1 | tail -1 && \
      vega device launch-app -d $SERIAL --appName $APP_ID 2>&1 | tail -1" ;;
  launch) on_box "vega device launch-app -d $SERIAL --appName $APP_ID 2>&1 | tail -2" ;;
  stop) on_box "vega device terminate-app -d $SERIAL --appName $APP_ID 2>&1 | tail -2" ;;
  connect) on_box "\$(vega which vda) connect $SERIAL 2>&1 | tail -1" ;;
  front) on_box "\$(vega which vda) shell 'vlcm launch-app pkg://$APP_ID' 2>&1 | tail -1" ;;
  emu)
    on_box "DISPLAY=:0 XAUTHORITY=/run/user/\$(id -u)/gdm/Xauthority vega virtual-device start -t 300 2>&1 | tail -3" ;;
  key|text)
    what=$1; shift
    args=$*; [ "$what" = text ] && args=$(printf '%q' "$*")
    # On the stick, keys go only to Reelhouse: pressed in Amazon's launcher they change the stick itself (they once
    # switched it to a Kids profile, which then refused to start the app).
    front_check=
    [ "$ARCH" = armv7 ] && front_check="\$(vega which vda) shell 'vlcm list' | grep -q '^$APP_ID .*VISIBLE' ||
      { echo 'Reelhouse is not in front on the stick: no keys sent'; exit 1; };"
    on_box "$front_check ~/vega-setup/vvd.sh $what $args" ;;
  shot)
    name=${2:-shot}
    mkdir -p "$here/.tmp"
    # An old picture of the same name must never pass for a new one: a failed shot on the stick (its TV off) once
    # copied the box's old file.
    rm -f "$here/.tmp/$name.png"
    on_box "rm -f ~/vega-shots/$name.png"
    if [ "$ARCH" = armv7 ]; then
      # On the stick its own tool (screenshooter hangs there; gwsi-tool-screenshooter2 doesn't), 1920x1080.
      on_box "V=\$(vega which vda); mkdir -p ~/vega-shots && timeout 20 \$V shell 'timeout 15 gwsi-tool-screenshooter2 /tmp/rh-shot.png' >/dev/null && \
        \$V pull /tmp/rh-shot.png ~/vega-shots/$name.png >/dev/null 2>&1 && \$V shell 'rm -f /tmp/rh-shot.png'" ||
        { echo "no picture taken: the stick's screenshot failed (is its TV on and on the stick's input?)" >&2; exit 1; }
    else
      on_box "~/vega-setup/vvd.sh shot $name" >/dev/null
    fi
    if ! scp -q "$host:vega-shots/$name.png" "$here/.tmp/$name.png" 2>/dev/null || [ ! -s "$here/.tmp/$name.png" ]; then
      rm -f "$here/.tmp/$name.png"
      echo "no picture taken (on the stick: is its TV on and on the stick's input?)" >&2; exit 1
    fi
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
  release)
    # For the Appstore: sticks are armv7 (the console takes build/armv7-release); aarch64 and x86_64 (the emulator)
    # are kept beside it. The version and build number come from manifest.toml (raise build-number for each upload).
    dest=${2:?release needs a folder}
    build
    on_box "cd ~/$REMOTE_DIR && for a in armv7 aarch64 x86_64; do \
      vega exec vpt validate build/\$a-release/reelhouse_\$a.vpkg > /tmp/rh-validate.txt 2>&1 || { cat /tmp/rh-validate.txt; exit 1; }; \
      echo \"\$a: vpt validate passed\"; done && vega exec vpt info build/armv7-release/reelhouse_armv7.vpkg --json"
    mkdir -p "$dest"
    for a in armv7 aarch64 x86_64; do scp -q "$host:$REMOTE_DIR/build/$a-release/reelhouse_$a.vpkg" "$dest/"; done
    (cd "$dest" && sha256sum reelhouse_*.vpkg) ;;
  *) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
