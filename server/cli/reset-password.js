#!/usr/bin/env node
// reset-password: sets a new password for a Reelhouse account, from the server itself. For a forgotten admin password
// (an admin can set anyone else's in Settings → Users). Run it where Reelhouse runs:
//
//   Docker:    docker exec -it reelhouse reset-password      (Portainer: the container's Console, then reset-password)
//   Node:      npm run reset-password                         (in the Reelhouse folder, with its REELHOUSE_DATA if set)
//
// It lists the accounts, asks which one, and asks for the new password twice, hidden while it's typed. The password is
// never taken from the command line, where other programs on the machine could see it. Then it asks whether to sign
// the account out on every device too (for a password that may have leaked); --sign-out or --keep-signed-in answer
// that beforehand. Being run on the server is what keeps it safe: nothing about it can be reached over the network.
//
// Usage: reset-password [username] [--sign-out | --keep-signed-in]
// Exit codes: 0 changed, 1 nothing changed (no such account, the passwords didn't match, too short, cancelled),
// 2 it couldn't run (no database there, a wrong argument).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const USAGE = 'Usage: reset-password [username] [--sign-out | --keep-signed-in]\n'
  + 'The new password is asked for, hidden while typed: it is never given on the command line.';

class Stop extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const out = { username: null, signOut: null };
  for (const arg of argv) {
    if (arg === '--sign-out') out.signOut = true;
    else if (arg === '--keep-signed-in') out.signOut = false;
    else if (arg === '-h' || arg === '--help') throw new Stop(USAGE, 0);
    else if (arg.startsWith('-')) throw new Stop(`Unknown option ${arg}.\n${USAGE}`, 2);
    else if (out.username == null) out.username = arg;
    else throw new Stop(`Only the username goes on the command line; the password is asked for (hidden).\n${USAGE}`, 2);
  }
  return out;
}

// ---------- reading answers ----------

/** One line typed at a terminal, shown as it's typed or [hidden]. Ctrl+C or Ctrl+D (on an empty line) cancel. */
function terminalLine(prompt, hidden) {
  const { stdin, stdout } = process;
  stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let text = '';
    const finish = (fn) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      fn();
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return finish(() => resolve(text));
        if (ch === '\u0003' || (ch === '\u0004' && !text)) return finish(() => reject(new Stop('Cancelled: nothing changed.')));
        if (ch === '\u007f' || ch === '\b') {
          if (text) {
            text = [...text].slice(0, -1).join('');
            if (!hidden) stdout.write('\b \b');
          }
        } else if (ch >= ' ') {
          text += ch;
          if (!hidden) stdout.write(ch);
        }
      }
      return undefined;
    };
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
  });
}

/** Answers from a terminal, or line by line from whatever is piped in (scripts, tests). */
function answers() {
  if (process.stdin.isTTY) return { ask: terminalLine, close: () => {} };
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  return {
    async ask(prompt) {
      process.stdout.write(prompt);
      const { value, done } = await lines.next();
      process.stdout.write('\n');
      if (done) throw new Stop('No answer given: nothing changed.');
      return value;
    },
    close: () => rl.close(),
  };
}

// ---------- the command ----------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { DATA_DIR } = await import('../lib/paths.js');
  const dbFile = path.join(DATA_DIR, 'reelhouse.db');
  if (!fs.existsSync(dbFile)) {
    throw new Stop(`There's no Reelhouse database at ${dbFile}. Run this where Reelhouse runs (in Docker: docker exec -it `
      + '<container> reset-password), or set REELHOUSE_DATA to its data folder.', 2);
  }
  // Run as the database's owner, as the server does in Docker (server/lib/privileges.js), so nothing here leaves files
  // the server can't write.
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    const st = fs.statSync(dbFile);
    process.env.PUID = String(st.uid);
    process.env.PGID = String(st.gid);
  }
  await import('../lib/privileges.js');
  const { openDb, closeDb, all, get } = await import('../db.js');
  const { setPassword, validatePassword } = await import('../auth.js');
  openDb(dbFile);
  const io = answers();
  try {
    const users = all('SELECT id, username, is_admin FROM users ORDER BY is_admin DESC, username COLLATE NOCASE');
    if (!users.length) throw new Stop('There are no accounts yet: open Reelhouse in a browser to create the admin account.');
    console.log(`Accounts on this Reelhouse: ${users.map((u) => `${u.username}${u.is_admin ? ' (admin)' : ''}`).join(', ')}`);

    const name = (args.username ?? await io.ask('Account to set a new password for: ')).trim();
    const user = get('SELECT id, username, is_admin FROM users WHERE username = ?', name);
    if (!user) throw new Stop(`There's no account called "${name}": nothing changed.`);

    const password = await io.ask(`New password for ${user.username} (8 characters or more; hidden): `, true);
    const problem = validatePassword(password);
    if (problem) throw new Stop(`${problem} Nothing changed.`);
    if (await io.ask('The same again: ', true) !== password) throw new Stop("The passwords don't match: nothing changed.");

    let signOut = args.signOut;
    if (signOut == null) {
      const sessions = get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user.id).n;
      if (sessions) {
        const reply = await io.ask(`Also sign ${user.username} out on every device (${sessions} signed in: each will need `
          + 'signing in again)? Do this if the password may have leaked. [y/N] ');
        signOut = /^y(es)?$/i.test(reply.trim());
      } else {
        signOut = false;
      }
    }

    const ended = await setPassword(user.id, password, { signOut });
    console.log(`The password for ${user.username}${user.is_admin ? ' (admin)' : ''} has been changed: sign in with it now.`);
    if (signOut) console.log(`Signed out on ${ended} device${ended === 1 ? '' : 's'}.`);
    console.log("If the sign-in page says there have been too many attempts, wait 15 minutes or restart Reelhouse.");
  } finally {
    io.close();
    closeDb();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    if (err instanceof Stop) {
      (err.code === 0 ? console.log : console.error)(err.message);
      process.exit(err.code);
    }
    console.error(`reset-password failed: ${err?.message || err}`);
    process.exit(2);
  },
);
