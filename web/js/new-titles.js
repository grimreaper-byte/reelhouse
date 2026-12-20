// "New film", "New episode": a note in the top right corner when something is added to a library this account can open
// (the server's 'added' live event, server/added.js, which words them), over whatever is on screen, a playing film too.
// Off until switched on here (Settings → Your account), kept per browser like the phone remote's switches. One note at
// a time, for 3 seconds, only there to be read: clicks go to what's under it. The Android and Vega apps do the same.
import { h, icon, imgUrl } from './dom.js';
import { getPrefs, setPrefs } from './state.js';

const SHOW_MS = 3000;
const LEAVE_MS = 250; // app.css .new-title.leaving
const MOST_WAITING = 8;

/** Whether this browser shows them. */
export const newTitlesOn = () => getPrefs().newTitles === true;

/** Switched on or off; on shows what they look like, off takes away what's there. */
export function setNewTitlesOn(on) {
  setPrefs({ newTitles: on });
  if (on) {
    show([{ heading: 'New films and episodes', title: 'They show up here', text: 'When they’re added to Reelhouse', image: null }]);
  } else {
    waiting = [];
    leave?.();
  }
}

/** The 'added' live event's notes: [{ heading, title, text, image }]. */
export function titlesAdded({ notes }) {
  if (newTitlesOn()) show(notes);
}

let host = null;
let waiting = [];
let leave = null; // takes the note that's showing away; null when there's none

function show(notes) {
  waiting.push(...notes);
  if (waiting.length > MOST_WAITING) waiting = waiting.slice(-MOST_WAITING); // the latest, after a busy hour
  if (!leave) next();
}

function next() {
  const note = waiting.shift();
  if (!note) return;
  if (!host) {
    host = h('div.new-titles', { role: 'status' });
    document.body.append(host);
  }
  const picture = note.image ? h('img', { src: imgUrl(note.image, 60), alt: '', onError: (e) => e.target.remove() }) : icon('film', 22);
  const card = h('div.new-title',
    h('span.new-title-pic', picture),
    h('span.new-title-text', h('small', note.heading), h('b', note.title), note.text && h('span', note.text)));
  host.append(card);
  const timer = setTimeout(() => leave(), SHOW_MS);
  leave = () => {
    clearTimeout(timer);
    if (card.classList.contains('leaving')) return;
    card.classList.add('leaving');
    setTimeout(() => {
      card.remove();
      leave = null;
      next();
    }, LEAVE_MS);
  };
}
