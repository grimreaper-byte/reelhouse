# Reelhouse for Vega OS

The Reelhouse app for Amazon's newer Fire TV sticks, which run **Vega OS** (the Fire TV Stick 4K Select and the 2026
Fire TV Sticks) instead of Fire OS, so the [Android app](../android/README.md) can't run on them. It's a React Native
for Vega app (TypeScript), with the same package name as the Android app, and it's on the same [Amazon Appstore
page](https://www.amazon.co.uk/dp/B0HKL8BPPX): Amazon gives each Fire TV the right one. To install it, search for
**Reelhouse** in the Appstore on the stick.

What it does:
- sign in with your phone: the TV finds Reelhouse on the home network (or asks for its address) and shows a code to
  approve in the Reelhouse app on a phone (**Settings → Sign in a TV**) or in a web browser (**Settings → Your
  account → Sign in a TV**); or with a pairing code (from the web app's **Your account → Apps and devices → Pair the
  Reelhouse app**) or a username and password, without the address when the TV finds Reelhouse on the network;
- pair with your phone (away from home): the TV shows a QR code, the Reelhouse app on a phone on the same Wi-Fi scans
  it (**Settings → Sign in a TV → Away from home? Scan the TV's QR code**) and sends the TV a pairing for its account,
  encrypted with a key only the QR code carries; the TV pairs through the app tunnel when Reelhouse isn't on its
  network (as in a hotel or at a friend's), with the tunnel key Reelhouse made for that pairing;
- a sidebar (its libraries scroll when there are more than fit), Home's rows, libraries (sort, filter, genre), film,
  show, season and episode pages, people, and search;
- Requests (while it's on there): **Requests** in the sidebar searches TMDB for movies and TV shows that aren't on the
  server, and shows what everyone has asked for under it. Any of them opens a page like the others, with **Request**
  (or **Remove request**) where Play would be; so do the films under "Not on this server" on a person's page, and the
  cards of Home's **Coming soon** row. Someone else's request says whose it is, and an admin can remove it, or all of
  them, after being asked. When the film arrives, its open page becomes the ordinary one, with Play;
- the player: films and episodes play as they are when the TV can (MP4, MKV, WebM, MPEG-TS) and are converted by the
  server when it can't (or when it shows no picture, doesn't start in 15 seconds, or can't jump to a point in the
  file). An MKV or WebM resumed, or jumped around in, comes as a stream with its picture copied as it is, as Vega's
  player can't jump in those. Its sound is copied too, surround and all, when it's AAC, or Dolby on a TV that takes
  Dolby; other sound becomes stereo. The line under the title says which ("Original picture and sound", or "Original
  picture, stereo sound"). DTS sound is always converted (the picture copied as it is); resume, progress reports,
  audio tracks (switched by the server), subtitles (drawn by the app, starting as the server's **Settings →
  Languages** says), quality, chapters, Skip intro and Up next. The
  remote's Left and Right skip 10 seconds, OK pauses, Up or Down brings up the controls, and Back hides them, then
  goes back to the page the film was started from. The controls are laid out as the Android app's on a Fire TV: ←, the
  title and the Subtitles, Audio and Quality buttons at the top; previous episode, previous chapter, back 10 s,
  play/pause, forward 30 s, next chapter and next episode in the middle of the screen; the seek bar, the times and ⚙
  at the bottom. The seek bar has a film's chapters as marks and an episode's intro and end credits as lighter bands,
  as in the web app; the times then say **Intro** or **Credits** while the position is in one, or the chapter's name.
  Up and Down move between those rows, Left and Right along them. Leaving the app releases the player, and coming back
  plays on from the same place (Up next's countdown waits meanwhile). Paused for a minute with nothing pressed, the
  player is released too and the film's picture shows instead, so the TV's screensaver can come (Vega keeps it away
  while an app has a player, even a paused one); Play, or Resume on the phone, carries on from the same second. Paused
  as the screensaver comes, it stays paused when Back brings the app back.
- The poster of what's playing (an episode's is its series' or show's) stands in the left corner of the player's
  controls, as in the web and Android apps.
- ⚙ in the player: **Sound delay** and **Subtitle delay**, set in a panel over the film and kept for that film and
  track (the sound track picked is kept too, for the last 300 films), and **Show time remaining**. The app moves the
  subtitles it draws itself; for the sound, and burned-in subtitles, Reelhouse converts the film while a delay is set,
  as for the web player, starting it again once the pressing stops.
- **Volume normalisation** (quiet speech louder, loud scenes quieter) and **Volume amplification** (up to 30 dB) are
  under ⚙ too, in the film player and the live one, and kept for everything played on this TV. Vega's player can't
  change its sound, so Reelhouse converts it while one is on: an MKV's picture is copied as it is, other films are
  converted whole, and the film or channel starts again where it was once the pressing stops.
- **Volume** is there too: the player's own, set with arrows on the screen or the remote's Up and Down, or from a phone.
  It's heard at once, without converting anything, and remembered for everything played on this TV.
- **Play version…** on the page of a film with more than one copy (SD and HD, say): plays or resumes any of them (Play
  plays the best).
- Live TV and Radio (when the server's Live TV is on), from the sidebar: a guide grid by channel and time, with a day
  picker and the focused programme's details underneath (on a channel's name, what's on there now). Up and Down go
  straight down the channels, at now or at the hour gone on to with Right. OK on a programme opens it, to watch or
  listen, record it, record or cancel the series.
  In the player, Up and Down (or the remote's channel buttons) change channel, OK or Left and Right bring up the
  buttons (previous and next channel, pause, Live, quality, ⚙); after pausing, Live shows how far behind it is and
  goes back to now. Radio shows the station, what's on and what's next. Leaving the app stops the channel (freeing the
  tuner) and coming back starts it again. Channels in Home's Continue Watching play too.
- The phone remote: the Reelhouse app on a phone lists the TV (as a Fire TV) and can play films, episodes and
  channels on it, pause, skip, seek or stop them, change the sound track, subtitles and volume, press its Skip
  button, and go to the next or previous episode or channel. The TV shows who started something. It's on unless
  switched off in Settings, and only while the app is open on the TV; **Let others at home use it** shares it with
  the other accounts on the same network.
- A note in the top right corner for 3 seconds when a film or episode is added to Reelhouse, over a playing film too,
  if it's switched on in Settings (off as it comes). It's only there to be read: it never takes the focus.
- Typing (signing in, a pairing code, search, the TV's name): OK on a box opens the TV's keyboard, titled with what
  the box is for; its Next goes on to the next box, and Done on the last one signs in.
- Settings: the account and this TV's name in Reelhouse (renamed with OK: a second stick of the same model signs in as
  "Amazon AFTCA002 (2)", and "Living room" tells them apart on the phone's remote), the connection (and checking it
  again), the quality at home and away (or Automatic), the notes about new films and episodes, the phone remote's two
  switches, the app's version, the open-source licences, and Sign out (asked first).
- The connection: the home address first, else the app tunnel, else the web address. When Reelhouse stops
  answering, the app looks for it again by itself: another way in, or offline (Home says so) until it's back,
  looking again every so often.
- The app tunnel, as in the Android app: away from home the TV reaches Reelhouse through Reelhouse's own WireGuard
  tunnel, built into the app, so Reelhouse needs no HTTPS address, no web port and no password sign-in from outside.
  It needs **Settings → Remote access → Reelhouse app tunnel** on. Signed in **at home** (with your phone or a code),
  the TV makes its own key, sends Reelhouse only the public half, and keeps its private key to itself; paired away
  from home (Pair with your phone (away from home)), it keeps the key Reelhouse made for that pairing. Settings shows
  whether it's set up and, while it's in use, its last handshake and how much has come through it. The tunnel stops a
  minute after the app leaves the screen (back sooner, it carries on), and when the TV is signed out (which also
  removes its key in Reelhouse).

Tried on a real stick (the Fire TV Stick 4K Select): signing in both ways, the QR way at home and away (through the
app tunnel), films as they are and converted, Skip intro, Up next, subtitles, sound tracks, Live TV and Radio, the
phone remote, Home pressed as a film starts, another app opened mid-film, a restart, Bluetooth speakers, and Alexa:
asked the time, the film pauses and goes on by itself; asked to open YouTube, the sound stops and the place is saved
(Vega may then close Reelhouse to make room: these sticks have 1 GB of memory). The HDMI cable unplugged while a film
plays: Vega closes every app on screen at once, the launcher too ("Killed processes in response to display
disconnection"), and the TV switched off does the same (the app had just time to save the place); plugged back in (or
on again), the stick wakes to its profile picker, and the film continues from Continue Watching, at most 10 seconds
back (the last progress report). The screensaver: a film paused, the player is released after a minute, the
screensaver comes five minutes after the last key, and Back on it returns to the film, still paused and silent,
playing on from the same second (Amazon's test). Requests were tried there too, with the on-screen keyboard in its
search box.

Differences from the Android app on a Fire TV: no downloads, and no Manage Recordings page yet (recordings are set and
cancelled in the guide).

## Building

Amazon's Vega SDK runs only on Ubuntu (22.04 or 24.04, with KVM for its emulator). On the Ubuntu machine, with
Node.js and the SDK installed:

```
npm ci
npm run build:release
vega virtual-device start
vega device install-app --packagePath build/x86_64-release/reelhouse_x86_64.vpkg
vega device launch-app --appName app.reelhouse.android.main
```

The app tunnel is Go (`../tunnel/vega`, the Android app's tunnel built as a C library), so the build needs it built
first, for the three architectures, into `kepler/prebuilt/<arch>/` (not in git):
`scripts/tunnel.sh <folder holding tunnel/>` does it on the Ubuntu machine with Go from go.dev (in `~/go-sdk/go`,
no sudo needed) and the Vega SDK's clang, into `<folder>/out/`; copy that `out/` to `kepler/prebuilt/`. Its Go
dependencies must be in `tunnel/vega/vendor` (`go mod vendor`), as the script downloads nothing.

The unit tests and the type check run anywhere with Node.js (Windows included): `npx jest` and `npx tsc --noEmit`.

`scripts/box.sh` does the Ubuntu steps from another computer over SSH: it copies this folder over, builds, installs
and starts the app on the emulator, presses remote keys and takes screenshots (the list is at the top of the script).
It reads the Ubuntu machine's SSH name from `../.claude/vega-box.json` (`{"host": "<ssh host>"}`). It also builds
the app tunnel there when its Go source has changed (`scripts/box.sh tunnel` does it on demand), vendoring the Go
dependencies on this computer first (Go needed here too), so the Ubuntu machine downloads nothing. The emulator's
log is flooded by the video sink, so `scripts/box.sh log 60 > file &` while trying something keeps the app's lines.

For the Appstore, `scripts/box.sh release <folder>` builds, runs Amazon's package check (`vega exec vpt validate`,
the strict ABI check) on each package and copies all three into the folder. Upload `reelhouse_armv7.vpkg` (the Vega
sticks are 32-bit); the aarch64 and x86_64 (emulator) ones are kept beside it. The version is `manifest.toml`'s
`version`, the same as `package.json`'s and `src/version.ts`'s (a test checks), and its `build-number` must go up
with every upload (it counts apart from the Android app's versionCode). `vega exec vpt info <vpkg> --json` shows
both. The splash Vega shows while the app starts is `assets/raw/SplashScreenImages.zip` (the reel where the boot
screen draws it), made by `python scripts/make-splash.py`.

## How it's put together

| Part | Where |
| --- | --- |
| Server API | `src/api` (`http.ts`: headers, time limits and errors; `reelhouse.ts`: the calls; `types.ts`) |
| Reaching Reelhouse | `src/connection` (home addresses first, then the app tunnel, then web ones; looks again while offline; runs the tunnel while it's the way in) |
| The app tunnel | `src/tunnel` (`tunnel.ts`: what's kept and what a running tunnel offers; `goTunnel.ts`: the Go library's answers), the native module `src/turbo-modules/RhTunnel.ts` → `kepler/turbo-modules/RhTunnel.cpp` (with `generated/` from Amazon's codegen), `kepler/AutoLinkInit.cpp`, `CMakeLists.txt`, `react-native.config.js`; the Go side is `../tunnel/vega` |
| Sign-in | `src/pairing` (`pairer.ts`: pairing codes, passwords, TV codes and whole pairing links; `tvSignIn.ts`: Sign in with your phone's steps; `serverSearch.ts`: a typed pairing code's or password's; `discovery.ts`: finding Reelhouse on the network through the Go library's `RhDiscover`; `qrPairing.ts`: Pair with your phone (away from home), with `handoff.ts` (the Go library's listener, `RhHandoff*`) and `pairingLink.ts` (reading `reelhouse://pair?d=…`)), `src/store/profileStore.ts`, `src/ui/SignInScreen.tsx`, `src/ui/components/QrCode.tsx` |
| Focus and Back | `src/focus` (each screen remembers its focused item; `FocusGroup` holds the focus at a row's ends; `useBack` levels) |
| Screens | `src/nav` (a stack of screens, all kept mounted), `src/ui` (text boxes: `components/TypeBox.tsx` and `typing.ts`); `src/ready.ts` tells Vega when the app can be used |
| The player | `src/player`: `PlayerController.ts` (playback, recovery, Up next, Skip intro, menus, delays), `logic.ts` (pure rules ported from the Android app's `PlayerLogic.kt`), `caps.ts` (what the TV plays, in the server's terms), `vtt.ts`; the screen is `src/ui/PlayerScreen.tsx`, with `components/DelayPanel.tsx`; what was chosen for each film is in `src/store/playerPrefs.ts` |
| Live TV and Radio | `src/livetv`: `guide.ts` and `live.ts` (pure rules from the Android app's `ui/livetv`), `GuideModel.ts` (the guide's data, days and recording), `LivePlayerController.ts` (the live stream, channel changes: one press starts at once, of a quick run only the first and the last; the 10 s reports, how far behind live); the screens are `src/ui/GuideScreen.tsx` and `src/ui/LivePlayerScreen.tsx` |
| Requests and Coming soon | `src/ui/requestsModel.ts` (pure rules: what the button says, the grid's lines, where the focus goes when a card has gone), `src/ui/RequestsScreen.tsx`, `src/ui/FilmScreen.tsx` (a title that isn't on the server; it shares `ItemScreen.tsx`'s header and sections), `src/ui/homeRows.ts` (Home's cards, what they open, and the focus when its rows change) |
| Live updates | `src/events`: `serverEvents.ts` (reads the server's event stream), `newTitles.ts` (the notes about what was added, shown by `src/ui/components/NewTitleNote.tsx`), `liveUpdates.ts` (keeps `/api/events` open while the app is on screen and connected, and opens it again after a drop or a minute of silence), `xhrStream.ts` (the streamed request) |
| The phone remote | `src/remote`: `remote.ts` (the commands, the volume, and the receiver that answers each command and tells Reelhouse what the phone may change), `dispatch.ts` (what a command does: open a player, stop, or go to the player on screen); the players' `remoteCommand` and `remoteControls`; `src/store/remotePrefs.ts` (the Settings switches) |
| Settings | `src/ui/SettingsScreen.tsx` (with `src/ui/components/RenameBox.tsx` and `src/deviceName.ts` for this TV's name), `src/ui/LicencesScreen.tsx` and `src/about/licences.ts` (a test checks every package the app depends on is listed there, or is Amazon's) |

Vega facts learned along the way (the emulator and a real stick, Vega SDK 2.0):
- Focus goes to whatever is nearest in the direction pressed, and `nextFocusLeft`/`nextFocusRight` do nothing, so
  the player's controls make one row at a time focusable (the top bar's buttons, the middle ones, the seek bar or ⚙).
  A menu over them drops the focus as it goes, so the controls put it back on the button that opened it.
- Focus is lost when the view that has it goes: a card that was removed, a row made anew, a dialog that closed. The
  screen puts it on the nearest thing left (`cardAfter`, `focusAfter`), and never while the sidebar has it.
- A scrolling list spends a press of Down on what's left to scroll, even two points of margin under its last row,
  before the focus moves on to what's below the list. Up is the same: a page's first row stops a few points short of
  the top, so focusing it scrolls the page to 0 (Home, Search, a library, a film's buttons).
- The video player in URL mode plays the server's HLS without a JavaScript HLS library. Its `audioTracks` list is
  empty, so the server switches the sound track. Its frame count and `videoWidth` stay 0 for some files that show
  fine (the `resize` event says a picture is coming), and when the server goes away it sends neither an error nor
  `waiting` (its HLS reader retries for ever), so the app watches for progress itself.
- OK's key press and release both reach the app: a button that takes the focus on the press gets the release as a
  press, so the player acts on OK's release when its controls are hidden.
- Focus does reach items that are off the screen or clipped by `overflow: hidden` (the guide's programmes), so the
  guide scrolls itself to show the focused one. Up and Down pick whatever is nearest on the screen, so each channel's
  row in the guide is a focus guide that sends them to the programme at the time kept to. While a button is held, the
  focus moves several times as often as the app is told of the key. When a dialog closes, the focus goes nowhere
  unless the app puts it back. A sidebar row far below the others (Live TV, Radio) needs the sidebar to hold Up and
  Down, or the page's nearer items take the focus.
- When the card that has the focus changes place in its row (Continue Watching after a film was played: it comes to
  the front), the focus loses its way there: Right goes nowhere and Up from the row below can't get back in. So a
  row whose cards changed is made anew and the focus put back on the same card (`src/ui/homeRows.ts`).
- On a real stick (the Fire TV Stick 4K Select, Vega OS 2.1, with an HD TV that takes only plain sound): Dolby and
  DTS sound go out to the TV as they are (passthrough), never decoded. Where the TV can't take them the player's
  parts don't join up (`Failed to link pads` in the log) and it waits for ever, with no error. `decodingInfo` with
  `audio/mp4; codecs="ac-3"` / `"ec-3"` answers that rightly (no), the bare `audio/ac3` / `audio/eac3` say yes
  whatever the TV, and `codecs="dtsc"` says yes wrongly. It says no to any 4K picture on an HD TV (the log's
  `Display resolution is 1920 x 1080`). With a TV that takes Dolby, Dolby Digital and Dolby Digital Plus 5.1 copied
  into MPEG-TS segments play and jump, as AAC 5.1 and 7.1 do. Screenshots there come from `gwsi-tool-screenshooter2` (`screenshooter`
  hangs); `scripts/box.sh stick …` drives the stick.
- The player can't jump in any MKV it plays as it is (`Seek failed … 50004` in the log; MP4 and MPEG-TS are fine): it
  says nothing the app hears and plays on from where it was. So from a point an MKV or WebM is asked for as a stream
  (`NO_JUMPS` in `PlayerController.ts`), and for any other file the app checks that a jump got there.
- Its `buffered` never has any ranges in URL mode (checked on the emulator for a stream and a file played as it is, and
  on the stick for a stream), so the seek bar has no buffered part, unlike the web and Android players'.
- After a jump it says `seeked` at once, and `currentTime` then goes back to the old place until the stream has come
  (`JumpWatch` in `logic.ts` keeps the place asked for meanwhile). In the server's streams `currentTime` runs 0.7 s
  ahead of the picture and sound (`STREAM_LEAD_S`).
- When two answers from the network arrive at the same moment, the app is handed one, and the other up to a second
  later unless something else happens on the network (`src/api/networkNudge.ts` sees to that).
- **The keyboard** opens only if the manifest asks for its service (`[[wants.service]]` with
  `com.amazon.inputmethod.service`); without it OK on a text box does nothing, with only `missing wants declaration
  for service` in the device's log. It opens as soon as a `TextInput` has the focus, so `TypeBox.tsx` puts one there
  only on OK. `auxOptions="title:…"` is its title, and its Next does nothing by itself (`onSubmitEditing` with
  `submitBehavior="submit"` opens the next box). Try it on a real stick for every release.
- The live stream's `currentTime` counts from where the player joined, so how far behind live it is comes from the
  wall clock against `currentTime` since it last caught up.
- `fetch` gives a response's body only at the end, but `XMLHttpRequest`'s progress events carry the text as it
  arrives, which is how the app reads the server's event stream.
- React and React Native come with Vega OS: the app's own bundle holds only its code and a few small libraries
  (Babel's runtime, base64-js, EventEmitter3), listed in Settings → Open-source licences with the two that come with
  the OS, and the app tunnel's Go libraries (WireGuard, gVisor, Go, btree). Amazon's Vega packages are under Amazon's
  own licence, not open source.
- An app may run its own native code: a Turbo Module, a C++ library the app carries (`libRhTunnel.so`), which can
  link a static C library such as Go's `-buildmode=c-archive`. Vega gives apps UDP sockets on the host's network,
  so WireGuard runs inside the app's own process, with gVisor's network stack in place of a TUN device and a local
  HTTP proxy (`http://127.0.0.1:<port>/<secret>`) as Reelhouse's address for the API, pictures and the player. The
  build exports only `autoLinkKeplerTurboModulesV1` from the library, and `vpt validate` (the ABI check) passes.
- The app's own Turbo Module goes in the app's `react-native.config.js` (`dependency.platforms.kepler.autolink`):
  Vega's build refuses an autolink section in `package.json`. The player needs the manifest's cleartext policy
  (`[network-traffic-policy.cleartext]`) for the tunnel's `http://127.0.0.1` address, as for a home address.
- In the background Vega pauses the app's JavaScript, timers included (the `background` and `active` events still
  arrive), while its native threads run on: the tunnel kept sending keepalives, but a one-minute `setTimeout` never
  fired. So the minute after leaving the screen is timed in Go (`stopAfter`), and the app checks on coming back
  whether the tunnel is still running.
- Vega's JavaScript has no UDP sockets, so finding Reelhouse on the network is done in Go
  (`../tunnel/vega/discover`, exported as `RhDiscover`): a broadcast to UDP 8484 and every answer within 1.5 s. The
  emulator's network doesn't pass broadcasts out, so there nothing answers and the TV asks for the address; the same
  broadcast from the Ubuntu machine itself reaches Reelhouse.
- Nor can it listen on TCP, but a Vega app's native code can, and others on the network can connect to it: so
  Pair with your phone (away from home) listens in Go (`../tunnel/vega/handoff`, exported as `RhHandoffStart`,
  `RhHandoffTake` and `RhHandoffStop`), on a port the system picks, for one pairing or 10 minutes, and draws its QR
  code there too (with `rsc.io/qr`); the app looks every second whether the pairing has come. On the emulator the
  TV is 10.0.2.16 behind the emulator's own network, so a test from outside needs the emulator console's `redir add
  tcp:<port>:<port>` on the Ubuntu machine, and the "phone" sends to 127.0.0.1 there.
- After changing `src/turbo-modules/RhTunnel.ts`, make the C++ spec again (it runs here on Windows too):
  `npx keplerscript-turbomodule-api codegen src/turbo-modules/RhTunnel.ts -o <empty folder> --new --namespace
  RhTunnelTurboModule`, then copy its `generated/` over `kepler/turbo-modules/generated/` (it also writes starting
  versions of `RhTunnel.h`/`.cpp`, which aren't wanted).
