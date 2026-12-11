# Reelhouse for Vega OS

The Reelhouse app for Amazon's newer Fire TV sticks, which run **Vega OS** (the Fire TV Stick 4K Select and the 2026
Fire TV Sticks) instead of Fire OS, so the [Android app](../android/README.md) can't run on them. It's a React Native
for Vega app (TypeScript), with the same package name as the Android app, so it can go on the same Amazon Appstore
listing as a Vega release.

**Status: in development, not in the Appstore yet.** Done so far:
- sign in with a pairing code (from the web app's **Settings → Pair a device**) or a username and password;
- a sidebar, Home's rows, libraries (sort, filter, genre), film, show, season and episode pages, people, and search;
- the player: films and episodes play as they are when the TV can (MP4, MKV, WebM, MPEG-TS) and are converted by
  the server when it can't; resume, progress reports, audio tracks (switched by the server), subtitles (drawn by the
  app, starting as the server's **Settings → Languages** says), quality, chapters, Skip intro and Up next. The
  remote's Left and Right skip 10 seconds, OK pauses, Up or Down brings up the controls, and Back hides them, then
  goes back to the page the film was started from. Leaving the app releases the player, and coming back plays on
  from the same place; unplugging the TV's HDMI pauses it (still to be tried on a real stick).

Still to come: Live TV and Radio, the TV side of the phone remote, Settings, and Amazon's own tests on a real stick.

Differences from the Android app on a Fire TV: there's no app tunnel (Vega apps can't run it), so the TV reaches
Reelhouse at home directly or away through its web (HTTPS) address; no pairing from a phone's QR code; no downloads.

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

The unit tests and the type check run anywhere with Node.js (Windows included): `npx jest` and `npx tsc --noEmit`.

`scripts/box.sh` does the Ubuntu steps from another computer over SSH: it copies this folder over, builds, installs
and starts the app on the emulator, presses remote keys and takes screenshots (the list is at the top of the script).
It reads the Ubuntu machine's SSH name from `../.claude/vega-box.json` (`{"host": "<ssh host>"}`). The emulator's
log is flooded by the video sink, so `scripts/box.sh log 60 > file &` while trying something keeps the app's lines.

## How it's put together

| Part | Where |
| --- | --- |
| Server API | `src/api` (`http.ts`: headers, time limits and errors; `reelhouse.ts`: the calls; `types.ts`) |
| Reaching Reelhouse | `src/connection` (home addresses first, then web ones; looks again while offline) |
| Sign-in | `src/pairing`, `src/store/profileStore.ts`, `src/ui/SignInScreen.tsx` |
| Focus and Back | `src/focus` (each screen remembers its focused item; `FocusGroup` holds the focus at a row's ends; `useBack` levels) |
| Screens | `src/nav` (a stack of screens, all kept mounted), `src/ui` |
| The player | `src/player`: `PlayerController.ts` (playback, recovery, Up next, Skip intro, menus), `logic.ts` (pure rules ported from the Android app's `PlayerLogic.kt`), `caps.ts` (what the TV plays, in the server's terms), `vtt.ts`; the screen is `src/ui/PlayerScreen.tsx` |

Vega facts learned along the way (the emulator, Vega SDK 2.0):
- Focus goes to whatever is nearest in the direction pressed, and `nextFocusLeft`/`nextFocusRight` do nothing, so
  the player's controls make only the seek bar or only the buttons focusable at a time.
- The video player in URL mode plays the server's HLS without a JavaScript HLS library. Its `audioTracks` list is
  empty, so the server switches the sound track. Its frame count and `videoWidth` stay 0 for some files that show
  fine (the `resize` event says a picture is coming), and when the server goes away it sends neither an error nor
  `waiting` (its HLS reader retries for ever), so the app watches for progress itself.
- OK's key press and release both reach the app: a button that takes the focus on the press gets the release as a
  press, so the player acts on OK's release when its controls are hidden.
