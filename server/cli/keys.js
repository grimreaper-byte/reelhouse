// What keys typed at a terminal prompt do, for reset-password's prompts (cli/reset-password.js), which read the keys
// themselves to keep a password hidden.

// A key that sends an escape sequence: the arrows, Delete, Home, End, the F keys (ESC [ … or ESC O …), or Alt with a
// key (ESC and the key). These type nothing (audit of 5 December 2026: an arrow at the hidden prompt added "[D" to the
// password, unseen).
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|O.|.)?/gs;

/**
 * One chunk of keys (one key press, or a paste) at a prompt with [text] typed so far. Returns the text after it, what
 * to show if the prompt isn't hidden ([echo]: the characters, and "\b \b" for each one taken back), and [end]: 'enter'
 * (Enter or Return), 'cancel' (Ctrl+C, or Ctrl+D on an empty line) or null to carry on. Keys after an end are ignored.
 */
export function typeKeys(text, chunk) {
  let echo = '';
  for (const ch of chunk.replace(ESCAPES, '')) {
    if (ch === '\r' || ch === '\n') return { text, echo, end: 'enter' };
    if (ch === '\u0003' || (ch === '\u0004' && !text)) return { text, echo, end: 'cancel' };
    if (ch === '\u007f' || ch === '\b') {
      if (text) {
        text = [...text].slice(0, -1).join('');
        echo += '\b \b';
      }
    } else if (ch >= ' ') {
      text += ch;
      echo += ch;
    }
  }
  return { text, echo, end: null };
}
