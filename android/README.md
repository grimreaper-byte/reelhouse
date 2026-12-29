# Reelhouse for Android

The Reelhouse app for Android phones, tablets and TV boxes such as a Fire TV, from Android 7.1. It reaches Reelhouse
at home directly and, away from home, through the **app tunnel**: WireGuard built into the app, so there's no
WireGuard app, no VPN slot, and nothing else on the device goes through it. The app talks only to your Reelhouse
server: see its [privacy policy](../PRIVACY.md).

You can:
- pair the app (QR code, link, typed code or password); sign a TV in at home with a code approved on a phone, and pair
  one away from home by QR code from a phone;
- browse Home, libraries (sort, filter, genre), movie, show, season and episode pages, and search;
- get around with a sidebar, as in the web app: a strip of icons on a tablet or a phone held sideways (☰ or a mouse
  slides it out, the pin keeps it open), a drawer from Home's ☰ on a phone held upright; each library shows the icon
  picked for it in the web app's Settings → Libraries; Search is the button in Home's top bar; Downloads is in the
  sidebar when Reelhouse allows downloads or something's already downloaded;
- on a phone held sideways, each page's top bar (Home, libraries, film pages, Search, the Live TV guide, Settings…)
  sits up in the status bar's row, between the clock and the status icons, so the page below gets the room;
- see a film's or show's artwork fill its page and stay still while the page scrolls over it, with the poster and
  title right under the top bar;
- open Settings from your picture at the top of Home, next to Search;
- skip between a film's chapters with the player's « and » (shown for films whose file has chapters), see them as
  marks on the seek bar and read the name of the one playing beside the times;
- go to the previous or next episode with the player's ⏮ and ⏭, at the ends of the same row (offline, the nearest one
  that's downloaded);
- set a **Sound delay** and a **Subtitle delay** for a film under the player's ⚙, in a panel over the film; they're
  kept for that film and track, and so is the sound track picked, for the last 300 films. **Show time remaining**
  there counts down what's left; on a phone, a tap on the time does the same;
- even out the sound with **Volume normalisation** (quiet speech louder, loud scenes quieter) and make it all louder
  with **Volume amplification** (up to 30 dB), under ⚙ in the player, Live TV's and radio's too; both are kept for
  everything played on this device;
- set the player's own **Volume** there too, with arrows on the screen or a TV remote's Up and Down, and find the next
  film or channel as loud as you left it;
- see the poster of what's playing in the left corner of the player's controls, as in the web app (a download's own
  when offline; left out where the screen is too narrow for it);
- play, pause and skip with a headset's buttons, and on a TV box with a remote's media keys or the assistant, while
  the player is on screen: next and previous go to the episode beside this one, or between chapters when there's none,
  and between channels in Live TV;
- play any copy of a film that has more than one (SD and HD, say) from **⋮ → Play version…** on its page, which shows
  a quality badge per copy (Play plays the best copy);
- tap anyone in a cast for their page: who they are, their titles on the server and their other movies;
- choose a picture for your account in Settings: checked on the phone, shown as it will look, then sent; HEIC photos
  are converted on the phone;
- mark things watched;
- play, with resume, audio, subtitle and quality choices, and the next episode; the sound track and subtitles start as
  the server's **Settings → Languages** says (a preferred audio language, played from the file as it is, and subtitles
  off, forced only, in a preferred language when the sound is in another, or always; forced ones only where their flag
  can be believed, as the main README says; with Off, Android's caption setting doesn't turn them on either), and the
  next episode keeps the ones you chose, Off included;
- Skip intro while an episode's intro plays, and Up next (with **Watch credits**) as soon as its end credits start, or
  **Skip credits** after a show's last episode, as the server's **Settings → Intros & credits** says (on a TV box, OK
  presses the button while it shows, the arrows still wind on and back, and Back puts it away); the seek bar shows the
  intro and end credits as lighter bands, and the times say **Intro** or **Credits** while the position is in one, as
  in the web app;
- keep a film, an episode or a TV channel playing in a small window over other apps with the picture-in-picture button
  at the top right of the player's controls (on phones and tablets; the window's buttons go back 10 seconds, pause and
  forward 30 seconds, and the next episode plays on in it). Leaving the app any other way still pauses the film or
  stops the channel;
- see each page drawn behind the status and navigation bars, with light icons on them, and turn a tablet either way
  round: only phones keep the player sideways;
- download movies, episodes and whole seasons to watch offline, when Reelhouse allows downloads;
- install it from your Reelhouse, and update it from there too;
- watch Live TV and listen to Radio from Tvheadend, when Reelhouse has it and your account may: the guide as a
  now/next list upright and a grid on its side or on a tablet, programme details with Record / Cancel / Stop recording
  for accounts allowed to, and Record series / Cancel series recording for those allowed that (every episode of the
  show on that channel, an episode then offering Skip rather than Cancel), and a player with channel up/down, pause
  and Live, the quality, and the volume settings under ⚙;
- see the channels you've watched in Continue Watching, when Settings → Live TV on the server shows them;
- see the recordings you set in **Manage Recordings**: like a TV library, shows with their cover art, a show's series
  as covers, a series' episodes as pictures; the shows are under the headings Recording now, Recorded (newest first)
  and Scheduled (soonest first, with when the next episode records), each a grid like a library's; the button in a
  cover's corner deletes the show (under Recorded), the series or the recording (Delete deletes the file on Tvheadend,
  after asking), cancels (×) a scheduled episode or stops (■) one recording now; an episode opens its details, with
  who set it and their picture; admins can switch to everyone's, with who set each under its cover, their picture and
  name as in Requests; your series recordings have a section of their own, × cancelling one, and how full Tvheadend's
  recordings drive is stands on the line under the title;
- ask for movies and TV shows that aren't on the server in **Requests**, see everyone's requests with who asked and
  when, and remove your own (an admin can remove any, or all); also from the page of a film that isn't on the server,
  opened from an actor's page or from **Coming soon** at the end of Home (movies and new TV shows out in the next
  three months, when the server's **Settings → General** has it on);
- read Reelhouse's licence and those of the open-source projects it's built with in **Settings → About →
  Open-source licences**;
- see a note in the top right corner for 3 seconds when a film or episode is added to Reelhouse, over a playing film
  too, if you switch on **Settings → Show new films and episodes** (off as it comes). It's only there to be read, and
  doesn't show in the small picture-in-picture window;
- use all of it with a remote on a TV box ([below](#on-a-fire-tv-or-android-tv-box)).

The app picks a route (at home, tunnel or web), and pages update live when something changes on the server.

## Installing it on a phone

The simplest way is [Google Play](https://play.google.com/store/apps/details?id=app.reelhouse.android), which also
updates it: install it, then pair it with your Reelhouse (step 3). To install it from your own Reelhouse instead:

1. Download the APK from the [latest release](https://github.com/grimreaper-byte/reelhouse/releases/latest), or build
   the release APK (below: it's then `app/build/outputs/apk/release/app-release.apk`). In Reelhouse open **Settings →
   Android app** and upload it. Reelhouse checks it's a signed release build of this app.
2. On the phone, open `http://<your Reelhouse>/android/` (at home), or scan the QR code under **Don't have the app
   yet?** in the pairing dialog (**Your account → Apps and devices → Pair the Reelhouse app**, or an admin's
   **Settings → Users** → the link button next to that person). Download it and
   allow your browser to install apps when the phone asks. Google Play Protect may offer to scan an app from outside
   the Play Store; either choice works.
3. Open Reelhouse on the phone and pair it (see **Trying it** below).

**Updating:** upload a newer version, from the latest release or your own build (raise `versionCode` and `versionName`
in `app/build.gradle.kts`). Phones notice the next time they connect: your picture at the top of Home gets a dot, and
**Settings → About → Download and install** updates the app in place, still paired and with its downloads. The first
time, Android asks to allow Reelhouse to install apps.

**Playing:**
- **Direct or converted:** the phone plays the file itself when its decoders can, and the server converts it when
  they can't. The player's top line says which, and why. XviD and DivX videos are always converted: phones' MPEG-4
  decoders only handle the simpler Simple Profile. AVI files are always converted too: the phone's player times their
  sound wrongly (about half a second ahead of the picture). A downloaded AVI plays converted while Reelhouse can be
  reached; offline it plays as it is, and may be out of step. If a file plays without a picture for 3 seconds, the
  app switches to converting it (a download played offline says so instead).
- **Quality:** at home the default is the original; away, the server's remote quality. A quality picked in the
  player is remembered for home and away separately. The menu lists only the original and the qualities below
  it, and a remembered quality higher than the file plays it as the original.
- **Picture and sound:** some phones show the picture a little after its sound. The app measures that from
  Android's reports of when each frame reaches the screen and makes up for it by itself, from the next video
  on as soon as it's known. **Settings → Playback → Picture and sound** shows what it measured, with a
  fine-tune if it still looks off (also in the player, under ⚙ → Picture and sound on this device, so you can watch
  while you change it). That one is for every film on this device; a film whose own sound is out has its Sound delay:
  up to a second either way the app does it itself, beyond that Reelhouse converts the film (so a download played
  offline stops at a second).
- **Volume normalisation and amplification:** the app changes the sound itself as it plays (`VolumeShaper`), so a
  change is heard at once, the file still plays as it is, and it works offline. Sound is made louder on this device
  after it's decoded, so with a setting on, Dolby and DTS are decoded here rather than passed to a TV or receiver,
  wherever this device has a decoder for them. So they are while the player's own volume is below 100 %, as sound
  passed on undecoded can't be turned down on its way. The server does the same to the sound for Vega and iPhone
  browsers, and the web player does it in the browser: all three to the same curve.
- **Subtitle delay:** it takes effect at once, without converting anything (burned-in subtitles are the server's, as
  on the web). After a jump, subtitles made *later* start that much after the new place, as the player reads the file
  from there.
- **Resume:**
  - starting something that was left part-way asks whether to resume or start over;
  - the episode or movie page has both buttons;
  - episodes that play on automatically after one ends always start from the beginning.

**Downloads:**
- **Only if Reelhouse allows them:** **Allow downloads** in Reelhouse's Settings → General (off until it's turned on).
  While it's on, movie and episode pages have **Download** and seasons have **Download season**. Turned off, those
  disappear at once, downloads in progress stop, and nothing new can download; what's already downloaded still plays.
- **Downloading:** the original file, in the background with a progress notification. Wi-Fi only unless you change
  it in Settings. An interrupted download carries on where it stopped.
- **Watching:** the **Downloads** screen (in the sidebar, or **Watch downloads** when Reelhouse can't be reached).
  Something downloaded always plays from the phone, with its subtitles and the next downloaded episode. What you watch
  offline reaches Reelhouse when the app can reach it again.
- **Removing:** from each download's menu, **Delete all downloads** in Settings, or by signing out.
- A download is the original file. If the phone can't play it as it is (some phones can't play 10-bit HEVC, for
  example), Reelhouse converts it while you're connected; offline, the player says so.

## The phone as a remote

The app can play on, and control, your other devices on the same network: Reelhouse open in a browser, Kodi with the
Reelhouse add-on, and the app on a TV box. The **Cast** button at the top of Home (and on film and episode pages)
appears when one is about; pick a device in **Play on**, and Play goes there. A bar along the bottom shows what's
playing; touch it for the remote (pause, back 10 s, forward 30 s, a seek bar, previous and next episode, Stop,
Disconnect), with the film's cover (an episode's show's) behind it. In the app's own player the Cast button hands
what's playing over at the current position. Downloads always play on the phone.

A channel tapped in the guide plays on the device picked (the guide says "Plays on …"), and the remote then has
channel up and down; **Audio & subtitles** picks the device's sound track and subtitles; a volume slider and mute set
its volume, which it remembers, and the phone's volume buttons do too while the remote is open. Other people's devices
they share with anyone at home are listed too ("Living room TV · sam's"): they play as that person's account, and
only what both of you may watch.

Each device in **Play on** has an icon for what it is. A Fire TV (a stick, a Cube or a TV with Fire TV built in) shows
a stick beside its remote, and a tablet shows a tablet; other TV boxes and Kodi show a TV, and browsers a computer. On
a tablet the list starts with **This tablet**.

While the device shows a Skip intro or Skip credits button, or Up next at the credits, the remote screen shows it too
(**Skip intro**, **Play next episode**, **Skip credits**).

On a TV box the app takes a phone's commands while it's open (**Settings → Phone remote**, on by default there). On a
tablet that switch is off until you turn it on. **Let others at home use it**, under it, lets other accounts' phones
on the same network use the device too (off until you turn it on). A phone is the remote, so it has neither switch (a
phone is a screen whose smallest side is under 600 dp). The top bar's connection status is a coloured dot after the
name (green at home, amber through the tunnel or the web address, red offline); Settings says it in words.

## On a Fire TV or Android TV box

The app runs on a box with Android 7.1 or newer (it's been tried on a Fire TV Stick 4K and a Fire TV of the 3rd
generation, both on Fire OS 6). It knows it's on one by the device being a TV or having no touch screen, and then:

- **Getting around:** the arrows move an accent ring, OK presses, Back goes back. Left from a page opens the sidebar,
  Right or Back returns to the page. Each screen starts on its main thing (a film's Play, a guide's programme on now),
  and coming back to a screen returns to what you left.
- **In the Live TV guide** Up and Down go straight to the next channel at the same time: from what's on now to what's
  on now there, or at the hour you've gone on to with Right. Up from the first channel goes to the day showing. On a
  channel's name, the details below are of what's on there now.
- **Text boxes** don't bring up the keyboard as you pass over them: press OK on one to type, and Back to finish. In a
  search box, Right goes to its ✕, which empties it.
- **The player:** Left and Right skip 10 seconds and put the focus on the seek bar, so pressing on keeps winding 10
  seconds a press; OK pauses, Up or Down brings up the controls, Back hides them first. They go by themselves after 3
  seconds. The subtitles move up above the seek bar while they show. The controls' back and forward buttons go 10 and
  30 seconds, as on the web and the Vega app (on phones and tablets too). Unplugging the TV (its HDMI cable) pauses
  what's playing, and it stays paused when the TV is back.
- **Live TV:** Up and Down change channel, with a banner saying what's on; OK, Left or Right bring up the buttons; the
  Play/Pause key pauses.
- **Not there, as there's no use for them:** Scan the QR code without a camera, pull to refresh.

**On the home screen:** Android TV and Google TV show the app's wide banner. Fire OS doesn't, for an app that isn't from
Amazon's Appstore: it puts the app's square icon between grey bars, so on a TV that icon has the logo and the name. Fire
OS also keeps its own copy of the picture, even through uninstalling: restart the Fire TV if an old one stays. After
an update the icon can be missing for a while: it comes back after scrolling through the apps, or a restart. An app
isn't always in the row at the top: find it under **Your Apps & Channels**, and press the menu key on it to move it.

**To install it:** on a Fire TV, search for **Reelhouse** in Amazon's Appstore, which also keeps it up to date (the
newer sticks that run Vega OS get [their own app](../vega/README.md) there). To install the APK yourself instead, turn
on **Settings → My Fire TV → Developer options → Apps from Unknown Sources** (wording varies by Fire OS version), then
open the APK with an app such as Downloader, from the [latest
release](https://github.com/grimreaper-byte/reelhouse/releases/latest) or `http://<your Reelhouse>/android/`. With ADB
debugging on, `adb connect <its address>` and `adb install` work too. **To pair it**, choose **Type the code (at
home)** and enter the code, with the box on the same network as Reelhouse: the app finds Reelhouse there, and asks for
its address only when nothing answers.

## Building

You need:
- **Android Studio** (or just the Android SDK) with SDK platform 37, and the **NDK** (`ndk/30.0.16248370`).
- **Go** 1.26 or newer, and **gomobile**:

  ```
  go install golang.org/x/mobile/cmd/gomobile@latest
  go install golang.org/x/mobile/cmd/gobind@latest
  gomobile init
  ```

The build compiles the Go tunnel library (`../tunnel/mobile`) into `app/libs/rhtunnel.aar` with gomobile first (the
`buildTunnelAar` task; it finds Go and gomobile in the usual places). Then:

```
cd android
gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk (shrunk and signed)
gradlew testDebugUnitTest      # unit tests (JVM)
```

**Release signing:** the release APK is signed with a key kept outside the repo. The build reads
`~/.reelhouse/android-signing.properties`:

```
storeFile=C:/Users/<you>/.reelhouse/reelhouse-release.jks
storePassword=...
keyAlias=reelhouse
keyPassword=...
```

Make the keystore once with the JDK's `keytool`, for example
`keytool -genkeypair -keystore reelhouse-release.jks -storetype PKCS12 -alias reelhouse -keyalg RSA -keysize 4096 -validity 36500`.
**Keep a backup of both files:** phones only install an update signed with the same key, so a lost key means
uninstalling and pairing every phone again. Without the properties file, `assembleRelease` makes an unsigned APK,
which Reelhouse won't accept for upload.

On Windows, set `JAVA_HOME` to Android Studio's JDK first, e.g. `C:\Program Files\Android\Android Studio\jbr`.
`local.properties` (not checked in) holds the SDK location; Android Studio writes it, or add
`sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk` yourself.

Install on a phone with USB or wireless debugging turned on: `adb install -r app/build/outputs/apk/debug/app-debug.apk`.

## Trying it

1. In Reelhouse: **Settings → Remote access → Reelhouse app tunnel**, turn it on (for use away from home).
2. In Reelhouse: **Your account → Apps and devices → Pair the Reelhouse app** (or, as an admin, for someone else:
   **Settings → Users** → the link button next to them).
3. In the app: **Scan the QR code**. At home, you can also type the code, or a username and password: the app looks
   for Reelhouse on the network as in step 4 (`PairViewModel.findFor`), and asks for the address too when none
   answers. Away from the server, **Copy a link to send** in the same window makes a link for email or a message:
   tapped on the phone, a page on Reelhouse's website hands it to the app as a `reelhouse://pair` link (the app asks
   first, then pairs).
4. On a TV (no camera), at home: **Sign in with your phone** broadcasts `reelhouse-discover v1` to UDP 8484 and
   waits 1.5 s for answers (`data/pairing/Discovery.kt`), takes the one Reelhouse that answers (or asks which, or
   for the address), and shows a code from `POST /api/auth/tv-code`, sent with the public half of a tunnel key it
   made. It asks `POST /api/auth/tv-code/poll` every 2 seconds. On a paired phone, **Settings → Sign in a TV** lists
   the TVs waiting on the same network (`GET /api/me/tv-codes`) and approves one, or a typed code
   (`POST /api/me/tv-codes/approve`); the TV's next poll brings its sign-in and tunnel settings
   (`Pairer.startTvCode`/`checkTvCode`). A code that runs out after 10 minutes is replaced by a new one.
5. On a TV, away from home: **Pair with your phone (away from home)** shows a QR code
   (`reelhouse://pair-tv?a=<address:port>&k=<key>&n=<name>`) and listens on the network for 10 minutes. On a paired
   phone, **Settings → Sign in a TV → Away from home? Scan the TV's QR code** scans it
   (or the camera app opens it), asks first, makes a pairing (`POST /api/me/pairings`) and posts its link to the TV
   sealed with the key (AES-256-GCM); the TV pairs as with a scanned code, and the phone follows the pairing until
   it's used. The phone only sends to addresses on a home network. Debug builds offer both ways on every device, for
   trying them on an emulator (`data/pairing/TvHandoff.kt`).

The app shows how it's connected (At home, Tunnel, Web) at the top. Settings shows the details. Debug builds
have **Always use the tunnel**, for testing the tunnel at home.

**This device** in Settings is the name Reelhouse lists the app under (`GET /api/me`'s `device`): a second device of
the same model is numbered ("Pixel 8 (2)"), and tapping it (OK on a remote) renames it (`PATCH /api/me/devices/:id`,
`ui/settings/RenameDevice.kt`). The phone remote's answers use the same name.

**On the emulator:** Reelhouse on the same PC is at `http://10.0.2.2:<port>`. For the tunnel, set Reelhouse's app
tunnel address to `10.0.2.2` before making the pairing code, since `127.0.0.1` inside the emulator is the emulator
itself. A pairing link can be opened without a camera (the app asks before it pairs, as for any link opened from
outside it):

```
adb shell "am start -a android.intent.action.VIEW -d 'reelhouse://pair?d=…'"
```

## How it's put together

| Part | Where |
|---|---|
| A remote | `ui/common/Remote.kt`: where the focus starts and returns to on each screen (`RemoteScreen`, `remoteFocus`, `startFocus`), rows and grids that keep it at their ends (`focusRow`, `endOfRow`), text boxes that don't trap it (`RemoteTextBox`), how pages scroll for it (`RemoteScroll`). `ui/theme/FocusRing.kt` and `ui/components/Buttons.kt` draw the ring. Nothing here does anything on a phone |
| Tunnel (Go, gomobile) | `../tunnel/mobile`: wireguard-go and gVisor netstack in the app's process, plus a local HTTP proxy at `http://127.0.0.1:<port>/<secret>` that forwards to Reelhouse inside the tunnel |
| Connection | `data/connection`: picks the route (home addresses, then the tunnel, then the web address) at start, on network changes and when a request fails; stops the tunnel a minute after the app leaves the screen |
| Pairing | `data/pairing`: reads `reelhouse://pair` links. At home it pairs with a key made on the phone, only where the code's server id answers; away, through the tunnel with the QR code's key |
| Storage | `data/store`: the sign-in and tunnel key, encrypted with an Android Keystore key (never backed up) |
| API | `data/api`: one OkHttp client for the API, images (Coil) and video (Media3). The token only goes to Reelhouse's current address |
| Live updates | `data/events`: `GET /api/events` while the app is on screen. Screens refresh on `library` and `state` events, and everything refreshes after a reconnect. `NewTitles.kt` holds the notes about what was added (the `added` event, worded by the server) until `ui/NewTitleNote.kt` has shown them, one at a time, over everything |
| Playback | `data/playback` (the phone's decoders in the server's terms, the playback API) and `ui/player` (Media3 ExoPlayer in a `PlayerView`, track and quality menus, progress reports, recovery from decoder errors and the 3-second picture check, and picture timing: `TimedVideoRenderer` + `SyncedAudioSink` + `PictureTiming`). What's added to Media3's controls: `SeekBarMarks`, `EpisodeButtons`, `CoverArt`, `RaisedSubtitles`; `DelayedTextRenderer` moves the subtitles, `MediaKeys` is the headset's and the assistant's way in, and `data/store/ItemPrefs` keeps what was chosen for each film |
| Downloads | `data/downloads`: the list and offline reports (JSON files next to the videos), a WorkManager worker that fetches with resumable range requests (`If-Range`, so a replaced file comes whole), and the rule that signing out or pairing with another Reelhouse removes them |
| Updates | `data/update`: downloads a newer APK from Reelhouse's `/android/` and hands it to Android's installer |
| UI | `ui/`: Jetpack Compose, Material 3, Navigation 3, in the web app's colours. `ui/Sidebar.kt` is the sidebar (strip, pop-out, pin, drawer) around the screens; `ui/BootScreen.kt` the boot screen over the app as it starts |
| Live TV | `ui/livetv`: the guide (`GuideScreen`: list, or a grid placed by `Timeline` with one shared horizontal scroll; `GuideLogic` holds the web app's rules; `GuideKeys` takes Up and Down on a remote, as Compose's own focus search drifts along the hours and measures the whole grid for each press), the live player (`LivePlayerViewModel`: `POST /api/livetv/play` with the channel left as `previousSession`, waits for the playlist's first seconds, 10-second heartbeats, `stopped` on leaving; `LiveLogic`). Shown when `GET /api/me` says `liveTv.available`, asked again on the `livetv` live event |
| Requests | `ui/requests`: the search (`GET /api/requests/search`), the list and asking/removing (`RequestsViewModel`), `RequestsLogic` for what a found film offers and when removing asks first. The sidebar's row and count come from `GET /api/me` (`requests`), kept up by the `requests` live event. The page of a film or show that isn't on the server (`GET /api/films/:tmdbId`, `/api/shows/:tmdbId`) is `ui/item/FilmScreen`, on the same layout as a film's (`DetailPage`, `Header`); a person's page links it when the server says it has such pages (`filmPages`), and so do Home's Coming soon cards (`soon=1` on `GET /api/hubs/home`; they have a `tmdbId` and no `id`) |
| Licences | `ui/settings/OpenSourceLibraries.kt`: every project built into the APK (AndroidX and the other Maven libraries, direct and indirect, and the tunnel's Go modules), with the licence texts in `assets/licences`. `OpenSourceLibrariesTest` fails when a library in `build.gradle.kts` or a module in `tunnel/mobile/go.mod` has no entry, and when `assets/licences/reelhouse.txt` differs from the repository's `LICENSE`. After changing dependencies, check the indirect ones with `./gradlew :app:dependencies --configuration releaseRuntimeClasspath` |

The app checks that it found the right Reelhouse by the server id in `GET /api/server` before sending its token
to a home address. Another server can answer at the same address on someone else's network. Watch progress made
offline goes to Reelhouse later with its age, and Reelhouse ignores it if the item changed since.
