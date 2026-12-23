// Home's "Watched by Others" row: what other people on the server have been watching.
import { listStreams } from './activity.js';
import { all, placeholders } from './db.js';
import { serializeMany } from './items.js';
import { ratingSql } from './ratings.js';
import { stateItemId } from './versions.js';

const OTHERS_DAYS = 60;
const OTHERS_LIMIT = 24;

/**
 * When what's playing now was started, by "user:item" as in user_state (a film's copy: the film). Not when its place
 * was last saved: that's every 10 seconds, by each player in turn.
 */
function playingSince() {
  const streams = listStreams().filter((s) => s.userId != null && s.itemId != null);
  const ids = [...new Set(streams.map((s) => s.itemId))];
  const films = new Map(ids.length
    ? all(`SELECT id, version_of FROM items WHERE id IN (${placeholders(ids)})`, ...ids).map((r) => [r.id, stateItemId(r)])
    : []);
  return new Map(streams.map((s) => [`${s.userId}:${films.get(s.itemId)}`, s.startedAt]));
}

/**
 * What other people on the server have watched lately (finished, or at least 30 s in), most recent first: one card
 * per movie or show, with who and when (`watchedAt`). What's being watched now comes first, the one started last at the
 * front, so two people watching don't keep swapping places. Who, in the same order: `watchedByUsers` ({ id, username,
 * avatar }, for their pictures under the cover, as on Requests) and `watchedBy` (the names alone, for Kodi and apps
 * before 0.17.3). Only titles in the viewer's libraries; people who keep their viewing to themselves
 * (share_watching = 0) are left out.
 */
export function watchedByOthers(user, libIds) {
  if (!libIds.length) return [];
  const rows = all(
    `SELECT us.item_id, us.updated_at, u.id AS user_id, u.username, u.avatar_at, i.type, i.show_id
       FROM user_state us JOIN users u ON u.id = us.user_id JOIN items i ON i.id = us.item_id
      WHERE us.user_id != ? AND u.share_watching = 1 AND (us.watched = 1 OR us.position >= 30)
        AND i.type IN ('movie', 'episode') AND i.library_id IN (${placeholders(libIds)}) AND us.updated_at > ?
        AND ${ratingSql(user)}
      ORDER BY us.updated_at DESC LIMIT 3000`,
    user.id,
    ...libIds,
    Date.now() - OTHERS_DAYS * 24 * 3600 * 1000,
  );
  const playing = playingSince();
  const since = (r) => {
    const at = playing.get(`${r.user_id}:${r.item_id}`) ?? 0;
    return r.updated_at >= at ? at : 0; // started again, but not 30 s in yet: still where it was
  };
  if (playing.size) rows.sort((a, b) => since(b) - since(a)); // the rest stay as they came
  const cards = new Map(); // movie or show id → { at, people }
  for (const r of rows) {
    const id = r.type === 'episode' ? r.show_id : r.item_id;
    if (!id) continue;
    let card = cards.get(id);
    if (!card) {
      if (cards.size >= OTHERS_LIMIT) continue;
      card = { at: r.updated_at, people: [] };
      cards.set(id, card);
    }
    card.at = Math.max(card.at, r.updated_at);
    if (!card.people.some((p) => p.id === r.user_id)) {
      card.people.push({ id: r.user_id, username: r.username, avatar: r.avatar_at ? `/api/users/${r.user_id}/avatar?v=${r.avatar_at}` : null });
    }
  }
  if (!cards.size) return [];
  const ids = [...cards.keys()];
  const byId = new Map(all(`SELECT * FROM items WHERE id IN (${placeholders(ids)})`, ...ids).map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const out = serializeMany(user.id, ordered);
  ordered.forEach((r, i) => {
    const { people, at } = cards.get(r.id);
    out[i].watchedByUsers = people;
    out[i].watchedBy = people.map((p) => p.username);
    out[i].watchedAt = at;
  });
  return out;
}
