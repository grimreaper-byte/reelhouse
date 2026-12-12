// Finding Reelhouse on the home network, so a TV can sign in without anyone typing the address. A TV sends the
// question below to UDP port 8484 as a broadcast; Reelhouse answers that address alone with what's needed to reach it:
//   { "reelhouse": 1, "id": <server id>, "name": <server name>, "version": …, "port": <HTTP port> }
// The TV then uses http://<the address that answered>:<port>.
//
// Only questions from private addresses get an answer, and only so many a second, so it can't be used to bounce
// traffic at someone. Broadcasts don't cross into a container on Docker's own network: there (and on networks that
// block them) the TV asks for the address instead. The port stays 8484 whatever the HTTP port is, so TVs know where to
// ask.
import dgram from 'node:dgram';
import { getSetting, serverId } from '../settings.js';
import { isPrivateIp } from '../auth.js';
import { VERSION } from '../version.js';
import { logger } from '../lib/log.js';

const log = logger('discovery');

export const DISCOVERY_PORT = 8484;
export const QUESTION = 'reelhouse-discover';
const MAX_ANSWERS_PER_SECOND = 20;

let socket = null;
let second = 0;
let answered = 0;

/** The answer to a question from `address`, or null when it gets none. */
export function answerFor(message, address, now = Date.now()) {
  if (!isPrivateIp(address) || address.includes(':')) return null;
  if (!String(message).trim().startsWith(QUESTION)) return null;
  const s = Math.floor(now / 1000);
  if (s !== second) {
    second = s;
    answered = 0;
  }
  if (++answered > MAX_ANSWERS_PER_SECOND) return null;
  return Buffer.from(JSON.stringify({ reelhouse: 1, id: serverId(), name: getSetting('serverName'), version: VERSION, port: getSetting('port') }));
}

/** Starts answering; resolves once listening (or given up, with a warning in the log). */
export function startDiscovery(port = DISCOVERY_PORT) {
  if (socket) return Promise.resolve();
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket = s;
  s.on('message', (msg, rinfo) => {
    if (msg.length > 200) return;
    const answer = answerFor(msg.toString('utf8'), rinfo.address);
    if (answer) s.send(answer, rinfo.port, rinfo.address, () => {});
  });
  return new Promise((resolve) => {
    s.on('error', (err) => {
      log.warn(`TVs can't look for Reelhouse on the network (UDP port ${port}): ${err.message}`);
      s.close();
      if (socket === s) socket = null;
      resolve();
    });
    s.bind(port, resolve);
  });
}

export function stopDiscovery() {
  socket?.close();
  socket = null;
}

/** The port it's listening on (tests bind to 0). */
export function discoveryPort() {
  return socket?.address().port ?? null;
}
