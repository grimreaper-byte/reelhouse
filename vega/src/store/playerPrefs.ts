// The player's choices that last (the Android app's Prefs): the quality picked at home and away, each kept apart, as
// a quality that suits the home network is too much over the internet.

import {KeyValueStore} from './profileStore';

const key = (atHome: boolean) => `reelhouse.quality.${atHome ? 'home' : 'away'}`;

export class PlayerPrefs {
  private memo = new Map<string, string | null>();

  constructor(private readonly storage: KeyValueStore) {}

  /** The quality picked in the player for this place, or null (then the place's default). */
  async quality(atHome: boolean): Promise<string | null> {
    const k = key(atHome);
    if (this.memo.has(k)) return this.memo.get(k) ?? null;
    let v: string | null = null;
    try {
      v = await this.storage.getItem(k);
    } catch {
      v = null;
    }
    this.memo.set(k, v);
    return v;
  }

  /** Picked in the player or in Settings; null: back to the place's default (Settings → Automatic). */
  async setQuality(atHome: boolean, id: string | null): Promise<void> {
    const k = key(atHome);
    this.memo.set(k, id);
    try {
      if (id == null) await this.storage.removeItem(k);
      else await this.storage.setItem(k, id);
    } catch {
      // kept for this run of the app at least
    }
  }
}
