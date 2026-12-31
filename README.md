# Reelhouse

A self-hosted media server for your **movies and TV shows**, with a polished web app.
Everything runs on your own computer: no cloud accounts, no subscriptions, no paywalled features.

![Home in the web app: rows of posters for Continue Watching and what's recently added](docs/screenshots/home.jpg)

<p>
  <img src="docs/screenshots/movie.jpg" alt="A film's page in the web app, with resume, cast and details" width="76%">
  <img src="docs/screenshots/android-home.jpg" alt="Home in the Android app" width="22%">
</p>

*The screenshots show made-up test films and shows.*

- Organizes movie and TV folders automatically (posters, descriptions, cast, seasons and episodes), and open pages
  update by themselves when new media arrives; a library can span several drives (a show split across drives is
  one show), and each can have its own icon in the sidebar
- Every movie and show page suggests related titles from your own library, plus more with its leading actors
- Click anyone in a cast for their page: a short biography, what of theirs is on your server, and the movies of
  theirs you don't have (from TMDB)
- Admins can pick each title's poster and background from TMDB's artwork or their own image files
- Streams to any modern browser on your phone, tablet, laptop or TV; there, Back shrinks the player into a bar at the
  bottom of the page, so a film, an episode, a TV channel or a radio station keeps playing while you browse
- Converts on the fly (with your GPU if you have one) when a device can't play a file as-is
- Multiple users, each with their own watch history, "Continue Watching" and library access, and a "Watched by
  Others" row on Home with what everyone else has been watching, showing who by their pictures and names as
  Requests does (anyone can keep theirs private), and a picture of their choosing for their account (checked before
  it's kept)
- Admins choose how many devices each person can play on at once (2 unless they choose otherwise, or no limit)
- **[Content ratings](#content-ratings)** for accounts, a child's say: an admin limits what someone sees and plays to
  a rating such as PG or 12A, everywhere (ratings come from TMDB, so check them)
- See what's being watched: a count in the top bar for admins, the details in Settings → Activity & logs, and a log
  of who started and stopped what, on which device
- Subtitles (embedded and `.srt`/`.ass`/`.vtt` files), multiple audio tracks, chapters (buttons to skip between them),
  and audio/subtitle sync adjustment in milliseconds (earlier or later)
- Remote access built in: **WireGuard VPN** with QR codes for phones, or **Dynamic DNS + port forwarding + free HTTPS
  certificates**, plus a WireGuard tunnel built into Reelhouse and its apps for Android, Fire TV (Fire OS and Vega OS)
  and Android TV: nothing to install, and only the app's own traffic goes through it
- A **Reelhouse app for Android** that plays at home or away, downloads for offline viewing, and installs and updates
  from your own Reelhouse, on phones, tablets and TV boxes such as a Fire TV (driven with its remote)
- A **Reelhouse app for the newer Fire TV sticks** that run Vega OS instead of Android, such as the Fire TV Stick 4K
  Select, at home or away
- A **Kodi add-on** that puts your movies and shows into Kodi's own library, with watched status and resume points
  kept in sync both ways
- **[Signing in a TV](#signing-in-a-tv)** without typing a password: the TV shows a code, and you approve it in the
  app on your phone or in a web browser
- **[The app as a remote](#phone-remote)**: play a film, an episode or a live channel from your phone on Reelhouse
  open in a browser, in Kodi, or on the app on a TV box on the same network, and pause, skip, stop it or change its
  sound, subtitles and volume from the phone; a shared living-room TV can be used by everyone at home
- **Live TV** from [Tvheadend](#live-tv-tvheadend): a TV guide, live channels and radio in the browser, the Reelhouse
  apps and Kodi, and recordings scheduled from the guide, one at a time or a whole series, for the accounts you allow,
  each person seeing their own on a Manage Recordings page, and, if you like, the channels they've watched in Continue
  Watching
- **[Requests](#requests)**: anyone can ask for a movie or TV show that isn't on the server, and see what everyone has
  asked for
- **[Coming soon](#coming-soon)** on Home, if you like: movies and new TV shows out in the next three months, each
  with its own page and a Request button
- **[New films and episodes](#new-films-and-episodes)** announced in the corner of the screen as they're added, if you
  like, over a film that's playing too
- **[Volume normalisation and amplification](#volume-normalisation-and-amplification)** in the players: quiet speech
  louder and loud scenes quieter, or everything louder, for each device on its own
- **[Skip intro](#skip-intro-and-credits)** in every player, and **Up next** as soon as an episode's end credits
  start: Reelhouse finds them by listening for the music a show's episodes share, at a time of night you choose, or
  from files whose chapters name them

## Installing

Reelhouse runs on **Windows**, **Linux** (including NAS boxes and Raspberry Pi 4/5) and in **Docker**. It needs
Node.js 22.13+ and ffmpeg 4.4+.
After starting it, open <http://localhost:8484> on the same computer, or `http://<server-ip>:8484` from another
device at home. The first visit creates the admin account (only possible from your home network), then lets you add
your Movies and TV folders.

### Windows

1. Install [Node.js](https://nodejs.org) 22.13 or newer (24 recommended) and ffmpeg: `winget install Gyan.FFmpeg`.
2. Double-click **start.bat** in the project folder. The first time (and after an update that changes them) it
   installs the packages Reelhouse uses, then starts it; the window shows the address to open. It says plainly if
   Node.js is missing or too old, or ffmpeg isn't found. Close the window, or press Ctrl+C, to stop Reelhouse.
   (`npm install` and `npm start` in a terminal do the same.)

Windows Firewall asks whether Node.js may accept connections the first time. Allow it for private networks.

### Linux

```bash
# Debian/Ubuntu: ffmpeg from the distro, Node.js 24 from NodeSource (or use nvm)
sudo apt install ffmpeg
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install nodejs
./start.sh
```

`./start.sh` (from any folder) checks Node.js and ffmpeg, installs the packages Reelhouse uses the first time (and
after an update that changes them), then starts it; Ctrl+C stops it. `npm install` and `npm start` do the same.

To run it as a service, see [deploy/reelhouse.service](deploy/reelhouse.service). It sets up a systemd unit that
runs as its own user and keeps data in `/var/lib/reelhouse`.

### Docker

The ready-made image, `ghcr.io/grimreaper-byte/reelhouse:latest`, is on GitHub's container registry for 64-bit
Intel/AMD servers (`x86_64`), 64-bit ARM (`arm64`: Raspberry Pi 4/5, most NAS boxes) and 32-bit ARM (`arm/v7`: older
NAS boxes, such as QNAP's ARM models). Docker picks the right one by itself. On 32-bit ARM it runs on Node.js 22, as
Node.js 24 has no 32-bit ARM builds. Copy [docker-compose.yml](docker-compose.yml) to your server, edit the media
paths in it, then start it:

```bash
docker compose up -d
```

A small ARM processor plays files as they are without trouble, but converting HD video (for a browser that can't play
a file as it is, or a lower quality away from home) may not keep up on one.

To build the image yourself instead (for your own changes, say), swap the compose file's `image:` line for the two
commented lines under it and run this in the project folder (on 32-bit ARM, build with
`--build-arg NODE_IMAGE=node:22-slim`):

```bash
docker compose up -d --build
```

- **Folders:** everything Reelhouse writes lives in `/config`: the database, artwork and subtitle caches,
  certificates, WireGuard files, the uploaded Android app and (unless moved) temporary conversion files. That's the
  one folder to keep and back up. Optionally mount a fast disk at `/transcode` and choose it in Settings →
  Transcoder → Temporary folder.
- Mount media read-only (`:ro`) anywhere under `/media` (e.g. `/media/movies`, `/media/tv`, or one mount at
  `/media`) and add those paths as libraries; Reelhouse never writes to your media. Libraries are stored with these
  container paths, so when changing mounts later, change only the host side.
- **Media on several drives** (e.g. `/media/drive1/Movies` and `/media/drive2/Movies`): add both folders to one
  library (Settings → Libraries → edit → **Add folder**) and they show up together. A show whose folder is on more
  than one drive (same folder name) is one show, with the seasons from each. Adding a second library with the same
  name and kind adds its folders to the first, and two that already exist can be merged on the Libraries page
  without losing watch history.
- `PUID`/`PGID` set the user that owns `./config` and can read your media (default 1000:1000).
- GPU transcoding: uncomment the `/dev/dri` device (Intel/AMD, VAAPI) or the NVIDIA section, which needs the
  [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/) on the host.
  The driver always lives on the host. See the **[GPU guide](docs/gpu.md)** for OpenMediaVault, TrueNAS, Proxmox and WSL.
- Keep the container port at 8484 and change the host side of the port mapping if you need another port.
- **Host networking** (`network_mode: host` instead of `ports:`, Linux hosts): the container uses the host's network
  directly. Reelhouse notices, so pairing codes carry the server's home address, the Remote access page shows the
  host's addresses, and nothing needs publishing (HTTPS and the app tunnel's UDP port included). Automatic router
  setup (UPnP) needs it; otherwise forward ports on your router manually. If the guess is ever wrong, set
  `REELHOUSE_HOST_NETWORK` to `1` or `0`. TVs [signing in with a code](#signing-in-a-tv) find Reelhouse on the
  network by themselves only with host networking; otherwise they type its address.
- Finish the first-run setup before exposing the port to the internet.

**In Portainer:** add a stack with the compose file above and your own full host paths, or use **Containers → Add
container**: image `ghcr.io/grimreaper-byte/reelhouse:latest`, network `host` (or publish port 8484), environment
`TZ`, `PUID`, `PGID`, bind volumes `/config` and `/media` (read-only), restart policy *Unless stopped*, and for a GPU
the `/dev/dri` device or the NVIDIA GPU option. To update, **Recreate** the container (or **Update the stack**) with
re-pulling turned on.

**From an image file** (a server without internet access, or your own build): build the image on another machine, save
it to a file, and load that on the server.

```bash
docker save -o reelhouse-image.tar reelhouse:latest
```

Building with `--build-arg REELHOUSE_COMMIT=$(git rev-parse --short HEAD)` (with `docker build` or
`docker compose build`) lets the server say which commit it was built from.

In Portainer: **Images → Import** the file (it arrives as `reelhouse:latest`), then set up the container as above with
image `reelhouse:latest` and **Always pull the image** off. To update, import the new image and **Recreate** the
container (or **Update the stack**) with re-pulling turned off.

**Docker on Windows through WSL 2** (Docker Engine installed inside Ubuntu, without Docker Desktop):
- WSL shuts Ubuntu down a few seconds after the last WSL window or command closes, and that stops Docker and the
  container. Keep an Ubuntu window open while using it, for example one running `docker logs -f reelhouse`.
- `localhost:8484` in Windows reaches the container through WSL's port forwarding, with or without host networking.
  Host networking there means WSL's own network, not your home network, so phones can't reach the container
  directly.
- Windows drives are under `/mnt/c`, `/mnt/d` and so on; mount media from there, e.g. `/mnt/d/Movies:/media/movies:ro`.
- Reading from Windows drives is slower than from the Linux file system, but fine for streaming.

## Organizing your media

Reelhouse understands the usual naming schemes. The most reliable layout is:

```
Movies/
  Heat (1995)/Heat (1995).mkv
  Heat (1995)/Heat (1995).en.srt          ← subtitles next to the video
TV/
  Breaking Bad (2008)/
    Season 01/Breaking Bad - S01E01 - Pilot.mkv
    Specials/Breaking Bad - S00E01 - ....mkv
```

Release-style names (`The.Matrix.1999.1080p.BluRay.x264.mkv`, `show.s02e05.720p.mkv`, `Show 1x05`) work too.

**Subtitle files** (`.srt`, `.ass`, `.ssa`, `.vtt`) go next to the video, or in a `Subs` or `Subtitles` folder there,
and start with the video's own name: `Heat (1995).srt`, or with the language, `Heat (1995).en.srt`; add `.forced` or
`.sdh` after it if it is. Ones added, corrected or deleted later are noticed on the next scan.

Add `{tmdb-949}` to a folder name to force a specific match. Kodi `.nfo` files and `poster.jpg` / `fanart.jpg` next to
your media are picked up automatically: `movie.nfo` or `<video name>.nfo` for movies, `tvshow.nfo` in a show's folder
and `<video name>.nfo` for episodes (as written by Kodi, tinyMediaManager or Jellyfin). Whatever an `.nfo` sets
(title, plot, cast and so on) wins over the online metadata, and adding, editing or deleting one later is noticed on
the next scan; there's no need to re-add the file. Actor photos are taken from the `.nfo`'s TMDB thumbnail links, or
from TMDB's cast when the names match. Image files added or renamed later are picked up on the next scan too, unless
you chose that picture yourself with the pencil button (see **Changing artwork** below); TMDB's picture gives way to
your file unless you turned off **Prefer local artwork** (Settings → Metadata).

Two copies of a film in one library (say `Heat (1995).avi` and `Heat (1995) 1080p.mkv`, in one folder or two) are one
film: they have the same online match, or the same title and year when there's no match. **Play** plays the best copy
(the sharpest picture). The film's page shows a badge for each copy's quality (e.g. 1080p and SD), and **⋯ → Play
version…** plays, resumes or downloads any of them; **Media info** has a tab for each. Watching either copy counts for
the film, and deleting one copy leaves the other, still where you left off. The Reelhouse apps have Play version… on
the film's page too; Kodi gets the film once and plays the best copy.

In the web app, a library sorted by Title has the letters down the right of the page: click one to jump to that part
of the list (the letters that have no titles are dimmed). Each library remembers its own sort, so one left on Date
added shows no letters until it's sorted by Title again. Going **Back** to a page (a library from a film, Home, a
film's page after the player) returns to where it was scrolled to, as in the Android app; a link or the sidebar still
opens a page at its top.

Pointing at a cover (on Home, in a library, in search results) shows a **✓** in its top-left corner: click it to mark
the film or episode watched without opening it, or a show or season with all its episodes. On something already
watched the ✓ is gold and marks it unwatched again. Touch screens leave it out, since they can't point; a title's own
page has the same button.

The order of your libraries in **Settings → Libraries** (move them with the arrows) is their order in the sidebar, on
Home and in the Reelhouse apps; it's saved straight away. Each library can also have its own icon: pick one when
adding a library or with its edit button — a film strip, a TV, a TV with a red recording dot, an old TV, a flat-screen
TV, a TV with a play button, a clapperboard, a movie camera, a trophy or a heart. A library starts with its type's
(the film strip for movies, the TV for shows), and the sidebar in the web app, the Reelhouse apps and Kodi's Reelhouse
screens shows the one you picked.

**☰** beside the search box shrinks the sidebar to its icons (point at them and the full sidebar slides out); click
it again for the full sidebar. The browser remembers which you chose.

New files appear within about a minute (folders are watched), and there's a full rescan every hour. Open pages update
by themselves when that happens: the new title shows up in the library and on Home, the sidebar counts change, and a
short "1 new movie in Movies" notice pops up (or [a note about each](#new-films-and-episodes), if you switch that on).
No need to reload. Posters fill in the same way once they've been downloaded. While new files are being read, the top
bar says which one, just after the search box, e.g. "Adding 4 of 12: Heat (1995).mkv", with a bar under it (on a
phone, just the count and the bar); scans that find nothing new don't show it.

Folder watching relies on the operating system's change notifications. On network shares (SMB/NFS) mounted from
another machine these often don't arrive, so new files there show up at the next hourly scan, or right away if you
press **Scan library files** in the library's ⋯ menu.

## Posters and descriptions (free TMDB key)

Metadata comes from [The Movie Database](https://www.themoviedb.org). Create a free account, request an API key
under *Settings → API*, and paste it into **Settings → Metadata**. Without a key, titles come from file names and
artwork from local files or frames of the video.

If something is matched wrong, open it and choose **⋯ → Fix match**. To use a different poster or background, use
the pencil button on the same page (admins only; see **Changing artwork** below).

## Content ratings

An admin can give an account a content rating limit: in **Settings → Users**, edit the person and choose a **Content
rating**. Films and shows rated above it are hidden from them everywhere (Home, the libraries, search, people's pages,
related titles) and can't be opened or played, in the web app, the Reelhouse apps and Kodi, whose library drops them
at its next sync. A show's seasons and episodes go by the show's rating. The choices are your metadata country's
ratings (en-GB: U, PG, 12A and 12, 15; en-US: G and TV-Y up to R and TV-MA; elsewhere ages). Behind each is an age, so
other countries' ratings compare too: PG-13 counts as 13, a UK 15 as 15, TV-MA as 17.

> [!WARNING]
> **Ratings come from TMDB, and some are missing or wrong.** Reelhouse uses the rating TMDB has for your metadata
> language's country (Settings → Metadata: en-GB gives the BBFC's), or the US one when there's none, unless an .nfo
> file next to the title gives its own (`<mpaa>`). TMDB's ratings are added by its users. Without a TMDB key only .nfo
> files give ratings. Look through what a limited account can see before relying on it; the Users page says this too.

- **Titles without a rating** (home videos, recordings, anything with no rating from TMDB or an .nfo file) are hidden
  from a limited account, unless **Also show titles without a rating** is ticked for it.
- **Requests**, **Coming soon**, and the films that aren't on the server on people's pages, are hidden from a limited
  account: they come from TMDB with no rating to check.
- **Live TV and recordings** have no ratings: use the account's Live TV switches on the same page.
- **Admins** are never limited.
- **A change takes effect straight away:** the person's open pages and apps reload, and Kodi syncs its library again.
  Downloads already on a phone stay there; delete them on the phone if need be.

## Remote access

Open **Settings → Remote access**. First make your home reachable, then pick a way in: the Reelhouse app tunnel,
WireGuard, or a web address (one, or more than one).

### Make your home reachable (needed by every way in)

1. **Dynamic DNS**: home connections usually get a new public IP now and then. Devices are given your home's address
   when you add them, so it should be a name that follows the IP:
   - Let Reelhouse keep a name updated: get a free one at [Duck DNS](https://www.duckdns.org) (or use Cloudflare,
     No-IP, Namecheap or any DynDNS2 provider) and enter it.
   - If your router (or another program) already updates a name, choose **Updated elsewhere** and enter the name.
     Reelhouse checks that it points at your home and uses it everywhere.
   - With a fixed (static) IP, choose **None**. Devices are then given the IP itself.

   Without a name, devices get the public IP of the day they were added, and the page warns about it. When it changes,
   WireGuard devices need adding again (or their address edited); paired apps pick up the new address once they're
   back on your home network. WireGuard devices added before you set up a name keep the address they were given.
2. **Port forwarding**: forward the ports of the ways in you use to this computer, or turn on UPnP. The page lists
   them. The web port is only needed for a web address (Option 3), so UPnP leaves it closed unless you tick
   **Also open the web port**. With only the app tunnel or WireGuard, Reelhouse stays hidden from the internet.

### Option 1: The Reelhouse app tunnel (if you only use the Reelhouse apps away from home)

The simplest way in when the devices you use away from home have a Reelhouse app: Android phones and tablets, Fire TVs
(with Fire OS, and the newer sticks with Vega OS) and Android TV boxes. **You don't need to install WireGuard**, on
the server or on the device: the tunnel is built into Reelhouse and into the apps. It uses the same encryption as
WireGuard, but there's no WireGuard program to install or set up. Nothing else on the device goes through it, other
VPNs keep working, devices are added without restarting anything, and only Reelhouse can be reached through it (not
the rest of the machine).

1. In **Settings → Remote access → Reelhouse app tunnel**, tick **Use the app tunnel** and save.
2. Forward **UDP 51821** to this computer on your router, or turn on UPnP. With Docker, also publish the port
   (`- "51821:51821/udp"`), unless the container uses host networking.
3. **Phones and tablets:** pair each one from **Your account → Apps and devices → Pair the Reelhouse app**: scan the
   QR code in the app, or type the code while at home (the app finds Reelhouse on the network, so the code is all you
   type). Each device gets its own key; signing it out removes it. An admin can also make the code for someone else,
   without their password: **Settings → Users**, the link button next to them. For a phone that isn't with you, **Copy
   a link to send** makes a link to email or message instead. Tapped on the phone, it opens the app through a page on
   Reelhouse's website (`reelhouseapp.com/pair/`), which never sees the code: that's after the `#`. It works once and
   lasts a day, even after the pairing window is closed, which lists the links not used yet so you can call them back.

   **TVs** (a Fire TV with Fire OS or Vega OS, or an Android TV box) have no camera and nothing to tap a link on. At
   home a TV signs in with a code ([Signing in a TV](#signing-in-a-tv)) and gets its own tunnel key then. Away from
   home, choose **Pair with your phone (away from home)** on the TV, then on a phone already signed in open **Settings
   → Sign in a TV → Away from home? Scan the TV's QR code** and scan the code the TV shows. The phone makes a pairing
   for its own account and sends it to the TV over the network they share, encrypted with a key only the TV's screen
   shows; the phone has to be on the same Wi-Fi as the TV.

The paired devices are listed under the tunnel's settings in order of person, each with when it last connected (a date
and time, or "connected now").

The Docker image includes the tunnel; on a Windows or Linux install, build it first
([tunnel/README.md](tunnel/README.md)). There are two apps with the tunnel built in: the [Android
app](android/README.md), for phones, tablets, Fire TVs with Fire OS and Android TV boxes, and the [Vega OS
app](vega/README.md), for the newer Fire TV sticks. Both browse, search, update live and play (directly or converted,
with resume and the next episode), at home and away; the Android app also downloads for offline viewing.

On phones and tablets, get the app from [Google
Play](https://play.google.com/store/apps/details?id=app.reelhouse.android), which also keeps it up to date. Or install
it from Reelhouse itself: download the APK from the [latest
release](https://github.com/grimreaper-byte/reelhouse/releases/latest) (or build it yourself), upload it in **Settings
→ Android app**, then open `http://<server>/android/` on the phone (the pairing dialog has a QR code for it).
Uploading a newer version lets every phone that installed it this way update itself from Settings in the app. It also
runs on a Fire TV with Fire OS or an Android TV box, from Android 7.1, with its remote ([how to install
it](android/README.md#on-a-fire-tv-or-android-tv-box)).

On a Fire TV, the easiest way is Amazon's [Appstore](https://www.amazon.co.uk/dp/B0HKL8BPPX): search for **Reelhouse**
on the TV. The newer sticks that run Vega OS (the Fire TV Stick 4K Select, and the 2026 Fire TV Stick HD and 4K) can't
run Android apps, so they get [an app of their own](vega/README.md) from the same page.

For a web browser, a laptop, an iPhone or Kodi away from home, use Option 2 as well.

### Option 2: WireGuard VPN (recommended)

The way in for any device, not just the Reelhouse apps: web browsers on laptops, iPhones and iPads, Kodi. This one
does need WireGuard installed, on the server and on each device. Your devices join an encrypted tunnel to your
computer. Reelhouse stays invisible to the internet, and only WireGuard's UDP port is open. WireGuard ignores anyone
without a key.

1. Install [WireGuard](https://www.wireguard.com/install/) on the media server computer. With Docker, install it on
   the Docker host, not in the container.
2. In Reelhouse, click **Generate server keys**. Then activate the tunnel:
   - **Windows:** click **Install tunnel on this PC** (Windows asks for admin permission), or import
     `reelhouse.conf` in the WireGuard app.
   - **Linux:** copy the generated `reelhouse.conf` to `/etc/wireguard/` and run
     `sudo systemctl enable --now wg-quick@reelhouse`.
   - **Docker:** do the same on the host. The file is in `config/wireguard/`.
3. On your router, forward **UDP 51820** to this computer, or turn on UPnP (step 2 above).
4. Click **Add device** for each phone or laptop. On a phone, scan the QR code with the WireGuard app. On a
   computer, import the downloaded `.conf`.
5. Re-install (Windows) or re-copy and restart (Linux) the tunnel after adding or removing devices.
6. With the tunnel on, open `http://10.77.0.1:8484` on the device.

### Option 3: Direct access with a web address (not recommended)

This puts Reelhouse's sign-in page on the internet, where anyone can find it, so use it only if Options 1 and 2
don't suit you. Needs a dynamic DNS name and the web port forwarded (both above: with UPnP, tick **Also open the
web port**). Then turn on **HTTPS**: choose *Let's Encrypt*, accept the subscriber agreement and click **Get
certificate**. With Duck DNS or Cloudflare no extra ports are needed (DNS verification). Otherwise port 80 must be
forwarded too. On Linux (non-root) or in Docker, set `REELHOUSE_ACME_PORT=8080` and forward router port 80 to it.
Certificates renew automatically.

Your server is then at `https://yourname.duckdns.org:8443`. Use strong passwords: the sign-in page is on the internet.
After 8 wrong tries, nobody can sign in from that address for 15 minutes.

**Your own reverse proxy** (Caddy, nginx, Cloudflare Tunnel and the like) in front of Reelhouse: turn on **Settings →
General → Behind a reverse proxy** and restart Reelhouse, so it sees each device's own address. Until then it sees
only the proxy's, so everyone coming through the proxy counts as away from home: a phone there isn't on the same
network as a TV for [Signing in a TV](#signing-in-a-tv) or the phone remote, the web player picks its away from home
quality, and the first account must be made at Reelhouse's home address. Settings → General says when it has seen
requests come through a proxy. The proxy has to be on the same computer, your home network or a VPN such as Tailscale:
what one at a public address says isn't believed, as anyone could say it. If yours is behind another one
(Cloudflare's, say), have it send on the visitor's own address and nothing else in `X-Forwarded-For`. Otherwise
Reelhouse sees the other proxy's address: everyone counts as away from home, and wrong passwords count for all of them
together.

**CGNAT**: some internet providers don't give you a public IP. Reelhouse warns you when it detects this. None of
the ways in work then. Ask your ISP for a public IPv4 address, or use a relay such as Tailscale or Cloudflare Tunnel.

**Windows Firewall**: connections arriving through WireGuard or from the internet may land on the *Public* firewall
profile. Use **Allow through Windows Firewall** on the Remote access page, or run this in an admin PowerShell:

```powershell
New-NetFirewallRule -DisplayName 'Reelhouse Media Server' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8484,8443 -Profile Any
```

## Playback and transcoding

Files the browser can play (for example MP4/H.264/AAC) are streamed as-is ("Direct Play"). Everything else is
converted to HLS on the fly. Seeking anywhere works, and conversion pauses when the player is far enough ahead.
GPU encoders are detected automatically and can be picked in **Settings → Transcoder**: NVIDIA NVENC, Intel Quick
Sync, AMD AMF on Windows, and VAAPI on Linux. If a GPU encoder fails mid-stream, that stream switches to the CPU.
Some VAAPI drivers (often Intel without its HuC firmware) can't limit the bitrate: Reelhouse notices and converts
at a constant quality per setting instead, still on the GPU.
The **Hardware acceleration** panel lists your processor (including whether it has integrated graphics), the GPUs it
can see, and what to fix when one isn't working. Setup guides are in [docs/gpu.md](docs/gpu.md).
HDR video is tone-mapped to SDR and interlaced video is deinterlaced when converted.

When only the sound (or the file type) needs converting, the picture is copied as it is and just the sound is
converted: for example a 4K MKV with Dolby Digital Plus (EAC3) sound in Firefox, which can show the picture but not
play that sound. That costs next to nothing, where converting a 4K picture can be slower than real time. It works for
MKV files, in browsers and in the app for Vega OS. Sound the player can take in such a stream is copied too, so
surround sound stays surround: AAC up to 5.1 in browsers, and Dolby Digital, Dolby Digital Plus and AAC on Fire TV
sticks with Vega OS, where the TV takes them. Other sound becomes stereo AAC. The player says which: "Original picture
and sound", or "Original picture, stereo sound" with the reason; so do **Activity** and the log. If the copied sound
doesn't play, it's converted; if the copied picture doesn't show, the player switches to converting it within a few
seconds. Choosing a lower quality converts both.

MKV files keep their frame times to the millisecond (a 23.976 fps film's frames come 41 or 42 ms apart instead of
41.7), which browsers would show as a slight judder; Reelhouse puts the copied frames back on their even times as it
hands each piece out. Each time copying resumes (it pauses when it's well ahead of the player), it starts one piece
early so that frames shown before a keyframe keep their place; many films (x265's "open GOP") have them, and starting
at the keyframe itself would bunch them into a hitch. Firefox plays MKV files itself but shows each frame at its
stamped time, so it judders (and drops frames) on those millisecond times: it gets such files copied this way even
when it could play them directly, whenever the frame rate doesn't fall on whole milliseconds (23.976, 24, 29.97, 30 or
60 fps; 25 and 50 fps play directly). A file without a keyframe index still plays directly. Chromium browsers play
MKVs directly as before. In about one film in twenty the picture starts a little after the sound (by up to half a
second); a copied stream then starts with the picture (the moment of sound before it is left out), so that every piece
lines up, and the player still shows film time and keeps subtitles in step.

Converting 4K is heavy: the GPU only encodes, so the original is decoded (and HDR tone-mapped) by the processor. A
4K 10-bit HEVC film may not convert to a lower quality smoothly on a small server, such as one with a 2-core laptop
processor; play it at **Original**, which copies the picture and plays smoothly.

If a browser accepts a file but then can't show it (sound with a black picture, or an error), the player switches
to converting by itself within a few seconds. One known case is handled up front: MKV files made around 2009–2012
often use "header compression", which Firefox can't read, so Firefox gets those converted while Chrome and Edge play
them directly.

In the player, the gear menu has Quality (useful away from home; it lists only the original and the qualities below
it) and Speed. Away from home, playing starts at **Settings → Transcoder → Default quality outside your home
network**: Original unless you change it, so nothing is converted that a device can play as it is. If your upload
can't keep up with your files, pick something lower there. The **Audio & subtitles** button lists every audio track
and subtitle. Image-based subtitles (PGS/VobSub) are burned into the picture.

**Languages:** admins choose in **Settings → Languages** the sound track and subtitles films and episodes start with,
for everyone, in the web app, the Reelhouse apps and Kodi alike:

- **Preferred audio language:** a film or episode with a sound track in that language plays it, the others their
  default track; the default is always the file's default track. Browsers and the Vega OS app can only play a file's
  default sound track, so for them a file whose default is in another language is converted, with the picture copied
  as it is where it can be (light work); the Android app and Kodi switch tracks themselves. Kodi remembers the track
  each file last played with, and keeps it when no language is preferred.
- **When a film or episode starts:** *Off, forced ones too* (turned on in the player when wanted); *Only a file's
  forced subtitles* (the default); *In the preferred language when the sound is in another language*; *Always in the
  preferred language*. A file's own default subtitle track never comes on by itself.
- **Preferred subtitle language** (the metadata language's unless set): used by the last two when a file has
  subtitles in it (a full track before one for the deaf and hard of hearing; in a browser, text ones only), and first
  when someone turns subtitles on with C in the web player.

Forced subtitles are those for the parts in another language, shown for the sound that's playing. A file's forced
flag counts only when the track's name says so (Forced, Foreign, Signs & Songs…) or a full track in the same language
sits beside it: some releases flag their only, full track as forced, which would otherwise come on for every episode.
Going on to the next or previous episode keeps the subtitles that were showing, and subtitles turned off stay off,
forced ones too, whatever the setting. Live TV channels play as they come and start without subtitles.

### Volume normalisation and amplification

For films whose speech is too quiet and whose action is too loud, and for anything too quiet altogether. Both are
under **⚙** in the player, in the web app and the Reelhouse apps:

- **Volume normalisation** brings quiet speech up and loud scenes down, so there's less need to reach for the volume.
  Off unless you switch it on.
- **Volume amplification** makes everything louder, by up to 30 dB in steps of 1 and 5, as Kodi's does. Sound that's
  already loud is held back at the top, so it can't distort.

They're kept on the device (or in the browser) they're set on, for everything played there: films, episodes, Live TV
and radio. A phone can have them on and the TV in the living room off.

The player's own volume is remembered in the same way, so the next film or channel starts as loud as the last one was
set. It's the slider in the web player, **⚙ → Volume** in the apps (on a TV, the remote's Up and Down move it there),
and the volume slider when your phone is the remote.

Browsers and the Android app change the sound themselves, so you hear it at once, the file still plays as it is, and
in the app it works for downloads played offline too. Vega's player can't, nor can an iPhone's or iPad's browser: for
those, the server converts the sound while a setting is on (an MKV's picture is copied as it is; other files are
converted whole), and the film or channel starts again where it was once you've stopped pressing. With a setting on,
sound that normally goes to a TV or receiver undecoded (Dolby, DTS) is decoded by the app instead, as it couldn't be
changed otherwise; where a device can't decode it, it plays as before. Browsers and the server make stereo of surround
sound for these. Kodi has both settings of its own, under its player's audio settings.

### Skip intro and credits

Episodes get a **Skip intro** button for as long as their intro plays, and when their end credits start, the **Up
next** card with its 10-second countdown to the next episode (**Watch credits** puts it away and lets them play). The
countdown waits while you drag the seek bar, and if the episode ends while it counts, the next one still follows.
After a show's last episode there's a **Skip credits** button instead, which ends it. Watching up to the end credits
counts as having watched the episode. It's the same in the web app (where `S` presses the button), the Android app (on
a TV, OK presses it while it shows), the Vega OS app and Kodi, and the phone remote shows the button of the device it
controls. Films have none.

The seek bar shows an episode's intro and end credits as lighter bands, and the time says **Intro** or **Credits**
while the position is in one: in the web app (on the seek bar's tooltip), and in the Android and Vega OS apps (beside
the times, while playing or moving along the bar). They show whatever **Settings → Intros & credits** says the players
do.

**How they're found:** a show's episodes share their intro and credits music, so Reelhouse listens to the start (the
first quarter, at most 10 minutes) and the end (the last few minutes) of each episode once, with ffmpeg's Chromaprint,
and compares them with a few others of the show: the same season first, so a new season's first episode finds its
intro through the last season's. What most of them share is the intro (a "Previously on" that only one other episode
shares isn't); a stretch of 12 seconds to 2½ minutes. Episodes whose credits play over different music each time get
no credits marker, and keep Up next at the very end. Files whose chapters are called Intro, Opening, OP, End Credits,
Ending or ED get theirs from the chapters at once, and those win. Recorded TV is listened to as well, though adverts
and padding can hide its credits.

**Settings → Intros & credits** (admins): what players do at an intro (*show a Skip intro button*, the default; *skip
it by itself*; or nothing) and when the credits start (*Up next*, the default, or nothing: Up next then shows when the
episode ends), and **when Reelhouse listens**: between two times you choose, 02:00 to 06:00 unless you change it
("from" later than "to" runs overnight; the same time twice, all day). It works through new episodes one at a time, a
few seconds each, at low priority, waits while anyone is watching, something is converted or a library is scanned, and
stops at the end of the time, carrying on next time; episodes on a drive or share that can't be reached then
(unplugged, or asleep) are passed over until the next run. **Also listen to new episodes as soon as they're added**
(on unless you switch it off) does new episodes, and files replaced, as soon as a library scan finds them, whatever
the time: only those, a second or two each, so they have Skip intro straight away; the rest wait for the time set.
Only episodes that turn up in folders your libraries already had count as new: a new library, or a folder (a drive)
newly added to one, waits for the time set or Analyse now, as does a new server's first scan. **Analyse now** starts
at once (the first run goes through the whole library) and **Stop** stops. The page shows the server's own clock: in
Docker, set `TZ` to your time zone (e.g. `Europe/London`), or the times are UTC. An ffmpeg built without Chromaprint
(some "essentials" builds) can't listen: then only chapter names are used, and the page says so. The Docker image's
ffmpeg has it.

**What's being watched:** admins see a TV in the top bar (next to the account button) with the number of streams
playing right now on its screen, from browsers, the Reelhouse apps and Kodi alike. It updates by itself, and clicking
it opens **Settings → Activity & logs**, which lists each stream in the order it started, with its cover (an episode's
is its season's, else its show's; an episode with its show, series and episode number): who, on which device, played
directly or converted (and why), and how far in. A live TV channel shows the programme on now and how far in that is,
as the guide says, with the programme's cover from TMDB (found by its name, with a TMDB key) or else the channel's
logo. The log records every stream that starts and stops, with the user and device, e.g. `User "admin" started "My
Movie" on Pixel 8 (192.168.0.20) (direct play)` and `User "admin" stopped "My Movie" … at 3:50 of 7:57`. A player that
goes quiet (a closed tab, a lost connection) counts as stopped after 2 minutes, or 15 while paused.

**Out of sync?** The same panel has **Sync** controls for the audio and the subtitles. Use the −/+ buttons (50 ms
steps) or type any number of milliseconds: positive values play it **later**, negative values **earlier**.
Reelhouse remembers the offset for that title and track. Subtitle timing changes instantly. Audio delay makes the
server convert the video while it's set, so the stream restarts once you stop adjusting; Reset returns to Direct
Play.

The Android and Vega OS apps have both under the player's **⚙ → Sound delay** and **Subtitle delay**: a small panel
over the film, so you can watch while you set it (10 and 50 ms steps for the sound, 50 ms and 1 s for the subtitles).
They're remembered for that title and track too, as is the sound track you picked, on each device. The Android app
moves the sound itself by up to a second, so the file still plays as it is; on Vega, and beyond a second, the server
converts it as for the web player.

The control bar shows the poster (an episode's is its series' or show's), what's playing and the time on the left, the
playback buttons in the middle (previous episode, previous chapter, back 10 s, play/pause, forward 30 s, next chapter,
next episode, stop) and the other tools on the right. On phones it becomes two rows. The ■ stop button goes back to
the title's page; your position is saved, so **Resume** carries on from there. Going back (⌄, `Esc`) keeps it playing
in a bar at the bottom of the page instead (see below). The Android and Vega OS players have the poster in the same
corner.

Films with chapters in the file (common in MKVs) show their chapters as marks on the seek bar, and two chapter
buttons: « goes back to the start of the chapter playing, or to the one before if it began under 3 seconds ago, and »
goes to the next. Each jump names the chapter for a moment ("Chapter 3 of 12 · The Heist"; the name only when the file
gives one), and pointing at the seek bar shows the chapter there. A keyboard's or headset's next/previous keys go
between chapters too, unless there's a next or previous episode. The Android and Vega OS apps have the same two
chapter buttons, the chapters' marks on the seek bar, the chapter's name beside the times, and buttons for the
previous and next episode too. Their **⚙ → Show time remaining** counts down what's left, as a click on the time does
in the web player. Kodi's own player shows a file's chapters itself. Volume is a vertical slider above the speaker
button: hover it with a mouse (click to mute), or tap it on a touch screen. iPhones and iPads only allow volume from
the side buttons, so there the speaker button just mutes.

Keyboard: `Space`/`K` play/pause · `X` stop · `←`/`→` 10s/30s · `↑`/`↓` volume · `F` fullscreen · `M` mute ·
`C` subtitles · `G`/`H` subtitles 50 ms earlier/later · `P`/`N` previous/next episode · `Page Up`/`Page Down`
previous/next chapter · `S` Skip intro (or Skip credits) while it shows · `Esc` minimise.

**Keep watching while you browse (web app):** the ⌄ in the player's top corner, `Esc` or the browser's Back button
shrinks the player into a bar at the bottom of the page, and it carries on playing while you look around Reelhouse.
The bar shows the picture, what's playing (a link to its page), how far in it is (click the line along its top to go
somewhere else), and play/pause, back 10 s, forward 30 s, the next episode and mute. ▲ or a click on the picture makes
it full screen again, just where it is, and ✕ stops it. Skip intro and Up next carry on in the bar: the next episode
plays there. Live TV and radio shrink the same way, with channel up and down in the bar. One thing plays at a time:
playing something else stops what's in the bar. While it's in the bar, the keys are the page's again (the arrows and
`Space` scroll); a keyboard's media keys still work.

Season pages can show episodes as a detailed list or as a grid of episode stills; use the toggle next to the season
tabs.

**Changing artwork (admins):** the pencil button on a movie, show, season or episode page opens the artwork editor.
Pick the poster or background (a season's poster, an episode's thumbnail) from every image TMDB has for it, or from
image files in the title's own folder. Your pick stays when metadata is refreshed or the folder is scanned again;
choose **Automatic** to let Reelhouse decide again. TMDB's images need a TMDB key (Settings → Metadata) and a matched
title.

**Downloads:** every signed-in user can save the original file with **⋯ → Download file** on a movie or episode, for
the libraries they have access to, and the Android app can download movies, episodes and seasons to watch offline.
It's one server-wide switch, **Allow downloads** in Settings → General: it's off until you turn it on. Turning it off
hides the option and blocks downloads for everyone straight away, including ones in progress. Files already downloaded
to a phone still play.

## Live TV (Tvheadend)

Reelhouse can show [Tvheadend](https://tvheadend.org)'s TV guide, play its channels and schedule its recordings.
Tvheadend does the TV side (tuners such as an HDHomeRun, the guide, recording); Reelhouse is where you watch.

1. In Tvheadend, give Reelhouse an account: **Configuration → Users → Access Entries**, tick **Web interface**, set
   **Streaming** to Basic and, if Reelhouse should schedule recordings, **Video recorder** to Basic; set its password
   under **Passwords**. (Tvheadend's Digest and Plain sign-in both work.)
2. In Reelhouse, **Settings → Live TV**: turn it on, enter Tvheadend's address (e.g. `http://192.168.1.50:9981`) and
   that account, and press **Test connection**. It shows Tvheadend's version, how many channels it found, whether
   the account may watch and record, and (if it may record) how much space is left on Tvheadend's recordings drive.
   Pick the recording profile to use, and save.
3. **Settings → Users**: each account has **Can watch live TV** (on for new accounts), **Can schedule recordings**
   (off until you turn it on) and **Can set series recordings** (off until you turn it on, and it needs Can schedule
   recordings). Admins can always do all three.

**Live TV** then appears in the sidebar. The guide is a grid of channels and times (a now/next list on a phone),
tinted by genre in Kodi's colours (film orange, news green, sport red, children's teal…) when Tvheadend knows the
programmes' genres, as broadcast guides do, with the time now at the top right. The programme under the mouse is
described under the grid (with the minutes left, or its length); the arrow keys move around it as a remote does in
Kodi (←/→ along a channel, ↑/↓ between channels, Enter to open). A programme opens its details with **Watch** and
**Record**, **Cancel recording** or **Stop recording**, and **Record series** for the accounts allowed to. In the
player, the arrows (or Page Up / Page Down) change channel, pausing keeps up to five minutes, **Live** jumps back to
now, and the gear has the [volume settings](#volume-normalisation-and-amplification) and a lower quality for slow
connections (only those below the channel's own picture are offered). Channel logos come from Tvheadend (whatever it
shows in its own channel list) and are kept by Reelhouse, so they appear straight away; the playing channel's logo
sits in the corner of the control bar. SVG logos are drawn as PNGs, so the Reelhouse apps and Kodi can show them too;
that needs an ffmpeg with SVG support (librsvg), as the Docker image's has. Without it they stay SVG, which browsers
show but the apps and Kodi replace with the channel's first letters.

**Radio** has its own page in the sidebar: the same guide for radio stations. Listening shows the station's
logo and programme instead of a picture, and the arrows change between radio stations. Reelhouse knows a station is
radio from Tvheadend's channel tags (its "Radio channels" tag, made when it maps services with *Create type-based
tags*; any tag with "radio" in its name works); Settings → Live TV's test says how many it found.

**Channels in Continue Watching** (off until you turn it on in Settings → Live TV): a channel someone has watched for
at least 30 seconds appears on their Home among the films and episodes they're part-way through, the most recent
first. It's just the logo and name, with nothing about what's on and no timeline, and selecting it plays it. Each
person has their own, the newest 8 show, and radio stations don't appear. This works in the web app, the Reelhouse
apps and the Kodi screens.

The **Reelhouse apps** have Live TV and Radio in their sidebar too, for the same accounts: the grid on a TV, a tablet
or a phone on its side, a now/next list with the phone upright, the same programme details with **Watch** and
recording, and a player with channel up/down, pause and **Live**, the quality, and the volume settings under ⚙.
Leaving the app stops the stream (freeing the tuner) and coming back starts it again; nothing keeps playing in the
background.

**Series recording** (Tvheadend calls these autorecs): **Record series** in a programme's details records every
episode of that show on that channel from then on, as the guide lists them. It goes by the guide's series link when
there is one, else by the show's whole name, with or without "New: " in front, so "News" doesn't catch "Newsnight".
Repeats are left out when the guide can tell, by its programme ids, else its series and episode numbers, else the
subtitle and description; when it can't, they record too (a "New: " episode and a later repeat without it only count
as the same when the guide's programme ids match). A scheduled episode then offers **Skip this episode** rather than
Cancel recording, as Tvheadend would schedule a cancelled one again, and **Record** puts a skipped one back. **Cancel
series recording**, in a programme's details or under **Series recordings** on Manage Recordings, removes what it has
scheduled; what's recording now or already recorded stays. A show has one series recording on a channel: if someone
else has it you're told whose, and only they or an admin can change it. Turning someone's switch off stops them
setting new ones; those they have carry on until they or an admin cancel them, and deleting someone's account ends
theirs. A new series can come with a series link of its own, which the old one won't catch: **Record series** on one
of its programmes sets another.

**Manage Recordings** is in the sidebar of the web app, the Android app (on a Fire TV with Fire OS too) and Kodi's
Reelhouse screens, for the accounts that may record. It looks like a TV library: what you've set to record from the
guide, grouped by show, each with its cover art — a poster from TMDB found by the show's name (with a TMDB key, as for
posters; only a show or film with exactly that name that people have voted on, so a generic name like "News" gets none
rather than a wrong one), else the guide's own picture, else the channel's logo. The shows sit under headings, each a
grid like a library's: **Recording now** (a red REC mark), **Recorded** (newest first, the number of recorded episodes
in the corner) and **Scheduled** (soonest first, with when the next episode records); a show with episodes in more
than one is in each. Under them are your **Series recordings**, each with when its next episode records. Across from
the title is how full Tvheadend's recordings drive is, as in Settings → Live TV (in the app, on the line under the
title). A "New: " in front of a programme's name (how UK guides mark a new episode) is left off here, so new episodes
and repeats are one show. A show opens its series' covers (TMDB's poster for each series, else the show's; the guide's
series numbers), and a series its episodes' pictures (TMDB's still for each episode, else the guide's picture), each
with its day, time, length and size, and Scheduled, REC or Tvheadend's word when something went wrong ("Time missed");
a show without series numbers opens straight to its episodes. Pointing at a cover (always, on a phone) shows a button
in its top left corner: the bin deletes the show (under Recorded), the series or the recording (deletes its file from
Tvheadend's recordings drive, after asking; what's still to come keeps recording), × cancels a scheduled episode
(skips it, if a series recording set it) or a series recording, and ■ stops one recording now (what's recorded stays).
**Delete show** and **Delete series** at the top of their pages do the same; an episode opens its details, with who
set it and their picture. The pages keep themselves up to date. People see only their own; in the guide, a recording
someone else set shows as recorded but only they or an admin can cancel it. Admins can switch to **Everyone's** and
change any: under each cover is who set it, their picture and name as under a request's poster. Tvheadend records
everything under the one account Reelhouse uses, so Reelhouse keeps who set what itself: recordings scheduled in
Tvheadend itself, or in Kodi's own TV section, show only in Everyone's, as not set through Reelhouse (and only those
Tvheadend lets Reelhouse's account see: its own, or all of them if it has Tvheadend's right to manage every
recording).

If the guide, the channels or their logos look wrong or out of date, **Settings → Live TV → Delete cached guide data
and fetch again** throws away what Reelhouse kept from Tvheadend and fetches it all again, then says what came back
(nothing is deleted if Tvheadend doesn't answer). If the guide is wrong in Tvheadend too, have Tvheadend fetch it
first: **Configuration → Channel / EPG → EPG Grabber**, *Re-run Internal EPG Grabbers* or *Trigger OTA EPG Grabber*.

Broadcast TV is interlaced and its sound often MP2 or AC3, so Reelhouse converts every channel (with your GPU if you
have one). Each channel being watched holds one of Tvheadend's tuners until its player closes, and counts towards the
account's devices playing at once. On a channel change the channel being left plays on until the next one has started,
so one that can't play leaves it playing; with no tuner to spare, the one left lends its tuner to the next, and
carries on if that one can't play. To watch recordings, add Tvheadend's recordings folder as a library (**Settings →
Libraries**); its `.ts` files play like any other. A "New_ " or "New: " in front of a show's folder or file names (how
Tvheadend writes the UK guide's "New: " for a new episode) is left off there too, so new episodes and repeats are one
show with its TMDB poster, with a folder per show or the recordings all in one folder. In Docker, Reelhouse only needs
to reach Tvheadend's web port (9981).

## Requests

**Requests** in the sidebar (web app, Android app and Vega OS app) is where anyone can ask for a movie or TV show that
isn't on the server. Search for it (a year after the title narrows it down, e.g. "Heat 1995"): each one found on TMDB
either opens (it's already on the server), says who has already asked for it, or has a **Request** button. Below the
search is every request, newest first, with its poster, who asked and when; the sidebar shows how many there are.
Accounts with a [content rating](#content-ratings) limit don't have Requests.

You can also ask from an actor's page. Press someone in a film's cast, and under **Not on this server** are the other
movies they've been in; each opens a page like any film's, with its poster, description, rating and cast, and a
**Request** button where Play would be, or who has already asked for it. Once the film is on the server, its own page
opens instead. [Coming soon](#coming-soon) on Home opens the same pages, for movies and new TV shows.

You can remove your own requests; admins can remove anyone's, or all of them at once. A request also goes by itself
once its movie or show is in a library the person who asked can open (checked after each library scan, matched by its
TMDB entry). Requests needs a TMDB key (see [Posters and descriptions](#posters-and-descriptions-free-tmdb-key)): it
stays off until one is set up, as on a fresh install, with its box in Settings → General unticked and greyed out, and
turns on by itself once one is added.

Admins can turn Requests on or off in **Settings → General** (on once there's a key). Turned off, it's gone from
everyone's sidebar, an open Requests page says so, and nothing can be asked for or removed; the list is kept, and
comes back when it's turned on again. The Android app hides it the next time it's opened.

The same panel can limit how many requests each person has waiting at once (0 for no limit, which is where it starts).
Admins aren't limited, and a request stops counting once it arrives or it's removed. Someone at their limit sees how
many they have on the Requests page, with the Request buttons greyed out; the Android app says why if they try.

**Search button on each request**, in the same panel, gives admins a yellow search button on every request in the web
app: it looks the title up on a website in a new tab. Choose IMDb, TMDB, TheTVDB or Rotten Tomatoes, or **Another
website…** and enter its search address, up to where the words you search for go, e.g.
`https://www.example.com/search?q=`; the title is put on the end. **Search for** picks the title with its year or the
title alone, and **Try it** opens an example before you save. There's no button until a website is chosen, and only
admins ever see it.

### Coming soon

A row at the end of Home with what's out in the next three months: the 12 most popular movies and the 12 most popular
new TV shows on TMDB, the next one out first, each with its date. Turn it on in **Settings → General → Coming soon**.
It's off until you do, needs a TMDB key, and is for everyone's Home in the web app and the Reelhouse apps.

Pressing one opens its page, with its poster, description and cast, the day it's out, and a **Request** button (while
Requests is on). What's already on the server isn't in the row. Movies have the day they reach cinemas in your
metadata language's country (the UK with English (UK), say), and shows the day their first episode is on. Only titles
made in English or in your metadata language are in it; **Include titles in other languages** under the same setting
adds the rest of the world's, such as Korean dramas and anime. A title with no poster, or no description in your
metadata language, is left out, and so are news, talk shows, reality TV and soaps. Reelhouse asks TMDB for the list a
few times a day at most. Accounts with a [content rating](#content-ratings) limit don't get the row.

## Kodi

The Reelhouse add-on for Kodi 21 puts your movies and TV shows into Kodi's own Movies and TV Shows sections, with
artwork, cast and file details, and plays them straight from Reelhouse. Watched marks and resume points stay in sync
with the web app both ways, and new media appears in Kodi within seconds of Reelhouse finding it. Its **Open
Reelhouse** shows Reelhouse as the web app looks — sidebar, Home, libraries, film and show pages, search, the live TV
guide and Manage Recordings — driven with the remote, and it can open by itself when Kodi starts. Back never leaves
it: the sidebar's **Exit** returns to Kodi, and while something plays **Now playing** at the top of the sidebar
returns to the player. Films and episodes play in Kodi's own player, whose controls show an episode under its show as
"S1 · E3 — title", with its season's cover in the info panel. While a live channel plays, Reelhouse's own player
controls show it as Kodi shows its own TV channels (the programme's times and progress, when it ends, the channel's
logo), with channel changes, record, and pausing when Kodi has its InputStream FFmpeg Direct add-on, which the screens
offer to install. A Kodi where channels spin without starting through it can switch that off in the add-on's settings,
**Pause live TV (uses InputStream FFmpeg Direct)**: channels then play in Kodi's own player, without pause. When Kodi
starts, a notification says who it's signed in as.

Reelhouse serves the add-on at `http://<your server>:8484/kodi/`. In Kodi, turn on **Settings → System → Add-ons →
Unknown sources**, add that address under **Settings → File manager → Add source**, then use **Add-ons → Install from
zip file** and sign in from the add-on, with a password or with a code you approve on your phone ([Signing in a
TV](#signing-in-a-tv)). Signed-in Kodi devices are listed under **Settings → Your account → Apps and devices**, where
you can sign them out. Full guide: [kodi/README.md](kodi/README.md).

Admins find all of this in **Settings → Kodi add-on**: what it does, the install steps with this server's address
filled in, the signed-in Kodis, and the things to watch out for. Start with an empty Kodi library (a fresh install
or a new profile): the add-on writes your titles into it, so ones Kodi already has from its own sources would show
up twice. For the same reason, don't add your media folders to Kodi yourself.

## Signing in a TV

Typing a password with a TV remote is slow, so the Reelhouse app on a TV (a Fire TV with Fire OS or Vega OS, or an
Android TV box) and the Kodi add-on can sign in by showing a code that you approve on your phone:

1. On the TV choose **Sign in with your phone** (in Kodi: the add-on's **Sign in to Reelhouse…**, then **Sign in with
   your phone**). It looks for Reelhouse on the home network and shows a code such as `K7M-4QP`. If more than one
   answers, it asks which; if none does, type Reelhouse's address as you would in a web browser at home.
2. On a phone with the Reelhouse app, open **Settings → Sign in a TV**, or in a web browser **Settings → Your account
   → Sign in a TV**. TVs waiting on the same network are listed with their codes: approve the one whose code matches.
   A TV on another network isn't listed; type its code instead.
3. The TV signs in to your account within a few seconds, with your watch history, and appears under **Apps and
   devices**, where you can sign it out. With the app tunnel on, a Reelhouse app TV gets its own tunnel key too.

The other way round works too: make a code in **Your account → Apps and devices → Pair the Reelhouse app** and type it
on the TV (**Type the code (at home)**, or **Type a pairing code** on Vega OS). The TV finds Reelhouse the same way,
so only the code is typed. **Sign in with a password instead** finds it too, and asks for your username and password.

A code lasts 10 minutes and works once, and only the TV that asked for it can collect the sign-in. Wrongly typed
codes count as failed sign-ins: after 8 of them, that person can't approve typed codes for 15 minutes.

The TV finds Reelhouse by asking the home network on **UDP port 8484**. Reelhouse answers only addresses on a home
network, with its name, its id and its port. That works for a Windows or Linux install (on Windows, allowing Node.js
through the firewall when Reelhouse first starts covers it) and for Docker with host networking. In Docker's own
network the question doesn't reach the container, so type the address on the TV. Away from home, the Reelhouse app
on a TV pairs through the app tunnel instead
([Option 1](#option-1-the-reelhouse-app-tunnel-if-you-only-use-the-reelhouse-apps-away-from-home)).

## New films and episodes

The web app and the Reelhouse apps can show a note in the top right corner of the screen when a film or episode has
been added: its poster, its name, and "New film", "New show", or "New episode" and which one it is. It comes once the
poster and details are in, goes by itself after 3 seconds, and shows over a playing film or channel too. It's only
there to be read: clicks, taps and the remote go to what's under it.

It's off until you switch it on, on each device where you want it: **Settings → Show new films and episodes** in the
apps (**Settings → Your account → Notifications** in a browser). Switching it on shows an example. Only devices with
Reelhouse open on the screen show the notes.

Everyone hears only of what they may see: libraries they can open, within their [content rating](#content-ratings) if
they have one. Several new episodes of a show are one note, and when many titles arrive at once the last note counts
the rest. A new library's first scan isn't announced, nor is a better copy of something you had, a file that was
renamed, or another copy of the same film. Kodi has notifications of its own.

## Phone remote

The Reelhouse app on a phone or tablet can play films, episodes and live channels on your other devices and control
them, like casting. A **Cast** button appears at the top of the app's Home and film pages when one of them is about:
pick the device, and **Play** goes there; a bar along the bottom and a remote screen show what's playing, with pause,
skips, a seek bar, next and previous episode, and Stop. In the phone's own player, the Cast button carries on over
there from where you are, and the remote screen shows the film's cover behind it. (The coloured dot after the name in
the app's top bar shows how it's connected; Settings says it in words.)

<p align="center">
  <img src="docs/screenshots/android-play-on.jpg" alt="The app's Play on list on a phone: this phone, then a Fire TV playing a film, a browser, a tablet, Kodi and a TV, each with an icon for what it is" width="300">
</p>

While the device shows a [Skip intro or Skip credits button](#skip-intro-and-credits), or Up next at an episode's end
credits, the remote screen shows it too: **Skip intro**, **Play next episode** or **Skip credits**, pressed there as
if on the device.

- **Live TV and radio:** with a device picked, a channel tapped in the app's guide (which then says "Plays on …")
  plays there. The remote screen shows the channel and what's on, with channel up and down, pause (where the device
  can pause live TV) and Stop.
- **Sound, subtitles and volume:** **Audio & subtitles** on the remote screen lists the device's own sound tracks and
  subtitles to pick from, and a volume slider with mute sets its volume. While the remote screen is open, the phone's
  volume buttons turn the device up and down. The device remembers the volume for what it plays next.
- **A shared TV:** a device can be shared with anyone at home (off unless switched on there: the web app's **Settings
  → Your account → Phone remote → Let anyone at home play on this browser**, Kodi's **Let anyone at home use Kodi from
  their phone**, the app's **Settings → Let others at home use it**). Then everyone with an account here sees it on
  the same network, marked with whose it is. It plays as the device's own account (its watch history), and only what
  both of you may watch, so a [content rating](#content-ratings) limit still holds. Others see what it's playing only
  when their own account may see it; otherwise just that something is playing.

Each device in the list has an icon for what it is: a Fire TV, a tablet, another TV box or Kodi, or a browser. On a
tablet, the list's first entry is **This tablet**.

Each device is listed under its name in **Settings → Your account → Apps and devices**. Two devices of the same model
would sign in with the same name, so the second gets a number ("Amazon AFTMM (2)"). To tell them apart, rename them
there with the pencil button, or on the device itself in the app's **Settings → This device**. Each of your apps needs
a name of its own, and a new name shows on the phone at once.

What it can play on:

- **A browser** with Reelhouse open, while the page is showing (one per browser: the tab you used last). Browsers only
  start a video by themselves on a page you've already clicked in; otherwise the phone says to press Play there. To
  keep a browser out of it: **Settings → Your account → Phone remote**. A phone can't set the volume of a browser on
  an iPhone or iPad (iOS keeps it under the buttons).
- **Kodi** with the Reelhouse add-on, while Kodi is running. Off in the add-on's settings with **Let your phone
  control Kodi**.
- **The Reelhouse app on a Fire TV (Fire OS or Vega OS) or Android TV box**, while Reelhouse is open on it. On a
  tablet this is off until switched on in the app's **Settings → Let your phone control this device**; a phone is the
  remote, so it has no such switch.

Only your own devices and shared ones are listed, and only those on the **same network** as the phone: at home
together, or both at a friend's house through the app tunnel. Reelhouse checks this again for every command. The phone
tells Reelhouse, and Reelhouse passes it on to the device; nothing goes anywhere else.

## Forgotten password

Someone who forgets theirs can ask an admin: in **Settings → Users**, edit the person and type a new password (an
admin doesn't need the old one). For a forgotten admin password, set a new one from the server itself, where nothing
about it can be reached over the network:

- **Docker:** `docker exec -it reelhouse reset-password` (in Portainer: the container → **Console** → **Connect**,
  then `reset-password`).
- **Windows or Linux:** `npm run reset-password` in the Reelhouse folder. For the systemd service, which keeps its
  data in `/var/lib/reelhouse`: `sudo REELHOUSE_DATA=/var/lib/reelhouse npm run reset-password`.

It lists the accounts, asks which one, then the new password twice, hidden as you type it (it's never taken from the
command line, where other programs could see it), and whether to sign the account out on every device too, for a
password that may have leaked (`--sign-out` or `--keep-signed-in` answer that beforehand). Reelhouse can keep running
meanwhile. The sign-in page's **Forgot your password?** says the same.

## Updating

- **Docker, with the ready-made image:** `docker compose pull`, then `docker compose up -d`. The container is
  recreated from the new image; `./config` is kept. In Portainer, recreate the container with re-pulling turned on.
- **Docker, building it yourself:** replace the project files with the new version (or `git pull`), then
  `docker compose up -d --build`. With an image file instead (Portainer): import the new file, then recreate the
  container without re-pulling.
- **Reelhouse apps:** from Google Play or Amazon's Appstore, they update like any other app (a new version can take a
  few days to appear there). The Android app installed from Reelhouse: upload the newer APK from the [latest
  release](https://github.com/grimreaper-byte/reelhouse/releases/latest) in Settings → Android app; phones offer the
  update in Settings → About (a dot appears on your picture at the top of Home, and on Settings in the sidebar).
- **Windows / Linux:** replace the project files with the new version (or `git pull`), run `npm install`, then restart
  Reelhouse (or `sudo systemctl restart reelhouse`).
- **Kodi:** the add-on doesn't update itself. When `/kodi/` offers a newer zip, install it the same way as the first
  time (Add-ons → Install from zip file); its settings and sign-in are kept.

Settings → Activity shows the version that's running (and the commit it was built from, when known); so does the
first line of the log.

The database is upgraded automatically on the first start of a new version, so libraries, users, watch history and
your artwork choices carry over. Back up the data folder first if you want to be able to go back to an older version.

## Running at startup

- **Docker:** `restart: unless-stopped` in the compose file handles it.
- **Linux:** use the systemd unit in [deploy/reelhouse.service](deploy/reelhouse.service).
- **Windows:** run this in PowerShell from the project folder to start Reelhouse when you sign in:

  ```powershell
  $dir = (Get-Location).Path
  $action = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument '--disable-warning=ExperimentalWarning server\index.js' -WorkingDirectory $dir
  Register-ScheduledTask -TaskName 'Reelhouse' -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn) -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0)
  ```

## Configuration

Most settings live in the web UI. A few environment variables are also read:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | 8484 (or the saved setting) | Override the HTTP port for this run |
| `REELHOUSE_DATA` | `./data` (`/config` in Docker) | Where the database, caches, certificates and WireGuard files are kept |
| `REELHOUSE_SERVER_NAME` | the computer's name | Name shown on the sign-in page (handy in Docker) |
| `REELHOUSE_ACME_PORT` | 80 | Port for Let's Encrypt's HTTP check when port 80 isn't available |
| `REELHOUSE_DEBUG` | unset | Verbose logging, including ffmpeg command lines |
| `PUID` / `PGID` | 1000 | Docker only: user/group the server runs as |
| `REELHOUSE_HOST_NETWORK` | detected | Docker only: `1` or `0` says whether the container uses the host's network |

Back up the data folder to keep users, watch history and settings. Your media files are never modified.

If a library folder is temporarily missing or suddenly empty (an unplugged drive, an unmounted network share),
Reelhouse keeps its items instead of deleting them, and logs a warning.

## Development

```bash
npm run dev     # restarts the server when files in server/ change
npm test
npm run icons   # regenerates favicon.ico and the PNG app icons after editing web/favicon.svg
```

- `server/`: Express API, SQLite (`node:sqlite`), library scanner, TMDB client, HLS transcoder, remote-access helpers
- `web/`: the browser app, written in plain ES modules with no build step. The logo is `web/favicon.svg`; after
  editing it, run `npm run icons` to regenerate the `.ico` and PNG icons
- `android/`: the Android app (Kotlin), for phones, tablets, Fire TVs with Fire OS and Android TV boxes
  ([android/README.md](android/README.md))
- `vega/`: the app for Fire TV sticks with Vega OS (TypeScript; [vega/README.md](vega/README.md))
- `kodi/`: the Kodi add-on (Python) and its tests (`python3 -m unittest discover -s kodi/tests`)
- `tunnel/`: the app tunnel: Reelhouse's end of it, the part built into the Android and Vega OS apps, and the
  `tunnel-check` client (Go; see [tunnel/README.md](tunnel/README.md))
- `scripts/`: developer tools (the icon generator)
- `docker/`, `deploy/`: container entrypoint and the Linux systemd unit
- `docs/`: guides (GPU / hardware transcoding)
- `test/`: unit and integration tests (`npm test`)

## Licence

Reelhouse is released under the [MIT License](LICENSE); the Kodi add-on carries a copy as `LICENSE.txt`. The libraries
it uses keep their own (permissive) licences: the Android app lists them, with their licence texts, in **Settings →
About → Open-source licences**. The Docker image's FFmpeg is Debian's package, under the GPL: its source is at
[sources.debian.org](https://sources.debian.org/src/ffmpeg/), as is that of the image's other Debian packages
(`ffmpeg -version` in the container says which version it has). Posters, descriptions and cast come from TMDB: this
product uses the TMDB API but is not endorsed or certified by TMDB.
