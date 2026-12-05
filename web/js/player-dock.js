// The one player there is: a film or episode (views/player.js) or a channel (views/live-player.js), full screen or
// shrunk into the bar at the bottom of the page (mini) to carry on while browsing. Its element lives in the shell's
// dock (app.js), under the page in the main column: full screen it covers everything (position: fixed), and in the bar
// it takes its height from the page, so nothing is hidden behind it. The element never moves, so going between the two
// doesn't touch the video. A new player stops the one there before (two never play at once).
//
// The players' pages: leaving one shrinks its player into the bar (Back, Esc, the browser's Back), unless Stop was
// pressed or another player's page is taking its place (the next episode, a play from the phone): onLeave says which.

const PLAYER_PAGES = /^\/(play|livetv\/watch|radio\/listen)\//;

/** A player's page: a film or episode, a TV channel or a radio station. */
export const isPlayerPage = (path) => PLAYER_PAGES.test(path || '');

/** What a player does as its page is left for [nextPath]: 'stop' or 'minimise'. */
export function onLeave({ stopping = false } = {}, nextPath = '') {
  return stopping || isPlayerPage(nextPath) ? 'stop' : 'minimise';
}

let host = null;
let current = null;

/** The shell's dock (app.js); a new shell (signing in again) gets a new one. */
export function setDockHost(el) {
  host = el;
}

/** The player there is now (full screen or in the bar), or null. */
export const dockedPlayer = () => current;

/** A new player takes the dock: the one there before stops. */
export function adopt(player) {
  if (current && current !== player) current.destroy();
  current = player;
  host?.append(player.root);
  miniChanged();
}

/** A player stopped (its destroy()). */
export function released(player) {
  player.root.remove();
  if (current !== player) return;
  current = null;
  miniChanged();
}

/** Stops the player in the bar (the sign-in page; a play from the phone, which starts afresh). */
export function closeDocked() {
  current?.destroy();
}

/** The player went into the bar or out of it: the page makes room (toasts sit above the bar). */
export function miniChanged() {
  document.body.classList.toggle('has-mini', !!current?.mini);
}
