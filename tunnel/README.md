# Reelhouse app tunnel

A WireGuard endpoint built into Reelhouse, for the Reelhouse apps: the [Android app](../android/README.md) (phones,
tablets, Fire TVs with Fire OS and Android TV boxes) and the [Vega OS app](../vega/README.md) (the newer Fire TV
sticks). Each carries its own WireGuard client, so only the app's traffic goes through the tunnel: no VPN app on the
device, no VPN slot taken, and other VPNs keep working. On the server, nothing is installed or reconfigured, devices
are added and removed live, and the only thing reachable through the tunnel is Reelhouse itself.

This folder holds two Go programs, both built on [wireguard-go](https://git.zx2c4.com/wireguard-go) in userspace
with gVisor's network stack, so neither touches the machine's network setup or needs admin rights:

| Program | |
| --- | --- |
| `reelhouse-tunnel` (`main.go`) | The endpoint. Reelhouse starts it, gives it its key and the device list, and stops it. Inside the tunnel it answers HTTP on ports 80 and Reelhouse's own port and passes requests to Reelhouse. |
| `tunnel-check` (`cmd/tunnel-check`) | A command-line client: pairs and calls Reelhouse through the tunnel the way the apps do. Used by the end-to-end tests. |

`mobile/` is the app's end of the tunnel, a library the Android app builds in with gomobile (see below). `vega/`
is the same library as a C archive for the Vega OS app (see below).

Turn the tunnel on in **Settings → Remote access → Reelhouse app tunnel**, forward its UDP port (51821) on the
router, then pair phones and tablets from **Your account → Apps and devices**. TVs get their tunnel key when they sign
in with a code at home, or pair through a phone away from home.

## Building

The Docker image builds the endpoint itself (a Go stage in the `Dockerfile`), so a Docker install needs nothing
extra. For a Windows or Linux install, build it with Go 1.23 or newer:

```bash
cd tunnel
go build -trimpath -ldflags="-s -w" -o bin/reelhouse-tunnel .            # Linux / macOS
go build -trimpath -ldflags="-s -w" -o bin/reelhouse-tunnel.exe .        # Windows
go build -trimpath -ldflags="-s -w" -o bin/tunnel-check ./cmd/tunnel-check
```

Without Go, the same works in a throwaway container (from the repository root):

```bash
docker run --rm -v "$PWD/tunnel:/src" -w /src golang:1.25 sh -c 'CGO_ENABLED=0 GOOS=windows go build -o bin/reelhouse-tunnel.exe . && CGO_ENABLED=0 go build -o bin/tunnel-check ./cmd/tunnel-check'
```

Reelhouse looks for the endpoint at `tunnel/bin/reelhouse-tunnel` (`.exe` on Windows), or wherever
`REELHOUSE_TUNNEL_BIN` points. `npm test` runs a full end-to-end test through the real tunnel when both programs
are in `tunnel/bin`, and skips it otherwise.

## The app's library (`mobile/`)

Package `rhtunnel` runs the device's end of the tunnel inside the Android app's process:
- `GenerateKeyPair()` makes the device's own key pair.
- `Start(configJSON)` brings the tunnel up from the device's tunnel settings plus its private key, and starts a
  local HTTP proxy at `ProxyURL()` = `http://127.0.0.1:<port>/<random secret>`. Requests under that address go to
  Reelhouse inside the tunnel, so the app's HTTP client, image loader and video player just use it as Reelhouse's
  address. Without the secret path the proxy answers 404, so other apps on the phone can't use the tunnel.
- `Status()`, `Rebind()` (after a network change), `SetEndpoint()` (after the home address changed) and `Stop()`
  manage it after that.

It's a Go module of its own, because gomobile needs a newer Go (1.26) than the server's endpoint does. It shares
the parent module's WireGuard helpers through a `replace`. `go test ./...` in `mobile/` does a real WireGuard
handshake against an in-process endpoint. The Android build (`android/`) runs `gomobile bind` itself.

## The Vega OS app's library (`vega/`)

Vega OS is Linux (glibc 2.35), not Android, so gomobile can't build for it. `vega/` wraps the same `rhtunnel`
package (through a `replace` to `../mobile`) in a small C interface, `RhGenerateKeyPair`, `RhPublicKeyOf`,
`RhStart`, `RhSetEndpoint`, `RhRebind`, `RhStatus`, `RhStop`, each answering JSON (`{"error": …}` on failure) that
the caller gives back with `RhFree`, and `RhStopAfter(ms)`, which stops the tunnel later unless called off (a
negative `ms`): Vega pauses an app's JavaScript in the background, timers included, so the app's "stop a minute
after leaving the screen" is timed here. One tunnel runs at a time. The app calls `RhStatus`, `RhStopAfter`,
`RhRebind` and `RhStop` on its JavaScript thread, so nothing slow happens under the lock they share: `RhSetEndpoint`
looks the endpoint's name up before taking it. The package's own tests (`rhtunnel_test.go`) need cgo, so they run on
a Linux machine with a C compiler (the Vega build machine: `go test .` in `tunnel/vega`, dependencies vendored).

Two more parts are there because Vega's JavaScript has no sockets of its own: `discover/` (`RhDiscover(waitMs)`)
broadcasts "reelhouse-discover v1" to UDP 8484 and answers the servers that replied, for every way of signing in at
home (with your phone, a typed pairing code, or a password); `handoff/` (`RhHandoffStart(name)`, `RhHandoffTake`,
`RhHandoffStop`) is the TV's side of **Pair with your phone (away from home)**, as the Android app's `TvHandoff.kt`:
it listens on the TV's home address for one `POST /pair-tv` sealed with AES-256-GCM under a key that only its QR code
carries, for 10 minutes at most, and makes that QR code (the `reelhouse://pair-tv?a=…&k=…&n=…` text, as rows of
modules, with `rsc.io/qr`).

It's built with cgo as a C archive for each Vega architecture, with the clang and sysroots from Amazon's Vega SDK,
on the Ubuntu machine that has the SDK. `vega/scripts/tunnel.sh` does all three (and `vega/scripts/box.sh` sends it
the source, its dependencies vendored, whenever it changes); by hand, for one:

```bash
cd tunnel/vega
CC="<sdk>/VodkaClangLinux/…/bin/clang --target=arm-linux-gnueabihf --sysroot=<sdk>/VodkaSysrootArmv7/…/sysroot-armv7" \
AR=<sdk>/VodkaClangLinux/…/bin/llvm-ar CGO_ENABLED=1 GOOS=linux GOARCH=arm GOARM=7 CGO_CFLAGS="-O2 -fPIC" \
  go build -trimpath -buildmode=c-archive -ldflags="-s -w" -o out/armv7/librhtunnel.a .
```

(`x86_64-unknown-linux-gnu` with `GOARCH=amd64` for the emulator, `aarch64-linux-gnu` with `GOARCH=arm64` for
64-bit sticks.) The Vega app's Turbo Module (`vega/kepler/turbo-modules/RhTunnel.cpp`) links the archive into its one
shared library, which then needs only libc and Vega's own libraries and passes the Appstore's ABI check
(`vpt validate`). The app uses the tunnel as the Android app does: home first, then the tunnel, then the web address
(see [vega/README.md](../vega/README.md)).

## How it fits together

- **Keys.** The endpoint's key is in Reelhouse's settings (`appTunnel`). Each paired device has its own key in
  the `tunnel_peers` table, tied to that device's sign-in: signing the device out, changing the password or
  deleting the user removes the key, and the endpoint stops answering it at once.
- **Pairing.** "Pair the Reelhouse app" makes a one-time code (10 minutes, single use) and a QR code holding
  `reelhouse://pair?d=<base64url JSON>`:

  ```json
  { "v": 1, "server": "…", "id": "<server id>", "code": "ABCD-2345", "expiresAt": 1792…,
    "urls": ["http://192.168.1.20:8484", "https://home.example.net:8443"],
    "tunnel": { "endpoint": "home.example.net:51821", "publicKey": "<endpoint key>", "privateKey": "<device key>",
                "presharedKey": "…", "address": "10.78.0.2", "url": "http://10.78.0.1" } }
  ```

  The app swaps the code for its own sign-in with `POST /api/auth/pair {code, device, publicKey?}`:
  - **At home**, it makes its own key pair and sends the public key, directly to one of `urls`, but only where
    `GET /api/server` answers with the code's `id` (away from home, a home address can be another device). Its
    private key never leaves the phone, and the one in the QR code stops working.
  - **Away**, it brings the tunnel up with the QR code's key and sends the code through the tunnel.

  The answer carries the sign-in token and the device's tunnel settings, minus the private key. Afterwards the
  app asks `GET /api/me/tunnel` whenever it reaches Reelhouse: the public address (or port) can change after
  pairing, e.g. when the home IP changes without dynamic DNS. Each user can have three pairings open at a time; a
  fourth cancels the oldest. `GET /api/server` includes a stable server `id`, which the app compares before it
  trusts a home address. Signing out (`POST /api/auth/logout`) ends the sign-in at once and removes the tunnel key
  1.5 s later, so the answer still gets back to an app signing out through its own tunnel.
- **Requests.** The endpoint passes each request to Reelhouse with `X-Reelhouse-Tunnel` (a secret that changes on
  every start) and `X-Reelhouse-Tunnel-Peer` (the device's tunnel address). Only requests from this machine that
  carry the secret count as tunnelled. The device's tunnel address is then the client's address, and the device
  counts as away from home (remote quality defaults apply).
- **Control.** Reelhouse talks to the endpoint over stdin/stdout, one JSON object per line: the configuration
  first, then `{"op":"peers","peers":[…]}` to replace the device list (unchanged devices keep their connection) or
  `{"op":"status"}`. The endpoint answers with `ready`, `status`, `log` and `error` events, and exits when its input
  closes, so it never outlives Reelhouse.
