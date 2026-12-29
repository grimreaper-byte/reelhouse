// The player's choices that last (the Android app's Prefs and ItemPrefs): the quality picked at home and away, each kept
// apart, as a quality that suits the home network is too much over the internet; whether the time counts down; the
// volume and the volume settings; and for each film or episode the sound track picked and its delays.

import {clampBoost, VOLUME_OFF, VolumeSettings, volumeRequest} from '../player/volume';
import {KeyValueStore} from './profileStore';

/**
 * What was chosen in the player for one film or episode, kept for the next time, as the web player does (itemPrefs in
 * web/js/views/player.js): the sound track (its stream in the file), and how much later the sound and the subtitles come
 * (ms, negative: earlier), each kept per track, as a dub can be out of step differently.
 */
export interface ItemChoices {
  audio?: number;
  audioDelay?: Record<string, number>;
  subDelay?: Record<string, number>;
}

type Kept = Record<string, ItemChoices & {t?: number}>;

/** How many films and episodes have their choices kept. */
export const ITEM_CHOICES_MAX = 300;

/** A copy of a delay per track with one set; 0 takes it out. */
export function withDelay(delays: Record<string, number> | undefined, track: string, ms: number): Record<string, number> {
  const next = {...delays};
  if (ms === 0) delete next[track];
  else next[track] = ms;
  return next;
}

/** [all] with [choices] for an item, as of [now]; the longest unchanged go once there are more than [max]. */
export function withChoices(all: Kept, id: number, choices: ItemChoices, now: number, max = ITEM_CHOICES_MAX): Kept {
  const next: Kept = {...all, [id]: {...choices, t: now}};
  const ids = Object.keys(next);
  if (ids.length > max) {
    ids.sort((a, b) => (next[a].t ?? 0) - (next[b].t ?? 0));
    for (const old of ids.slice(0, ids.length - max)) delete next[old];
  }
  return next;
}

const ITEMS = 'reelhouse.items';
const REMAINING = 'reelhouse.timeRemaining';
const VOLUME = 'reelhouse.volume';
const LEVEL = 'reelhouse.level';

const key = (atHome: boolean) => `reelhouse.quality.${atHome ? 'home' : 'away'}`;

export class PlayerPrefs {
  private memo = new Map<string, string | null>();
  private items: Kept | null = null;

  constructor(private readonly storage: KeyValueStore) {}

  /** The quality picked in the player for this place, or null (then the place's default). */
  async quality(atHome: boolean): Promise<string | null> {
    return this.read(key(atHome));
  }

  /** Picked in the player or in Settings; null: back to the place's default (Settings → Automatic). */
  async setQuality(atHome: boolean, id: string | null): Promise<void> {
    await this.write(key(atHome), id);
  }

  /** The time counts down what's left instead of up from the start (⚙ in the player). */
  async timeRemaining(): Promise<boolean> {
    return (await this.read(REMAINING)) === '1';
  }

  async setTimeRemaining(on: boolean): Promise<void> {
    await this.write(REMAINING, on ? '1' : null);
  }

  /** Volume normalisation and amplification, for everything played on this device (⚙ in the players). */
  async volume(): Promise<VolumeSettings> {
    try {
      const v = JSON.parse((await this.read(VOLUME)) ?? '{}') as Partial<VolumeSettings>;
      return {boostDb: clampBoost(Number(v.boostDb)), normalise: v.normalise === true};
    } catch {
      return VOLUME_OFF;
    }
  }

  async setVolume(v: VolumeSettings): Promise<void> {
    await this.write(VOLUME, volumeRequest(v) ? JSON.stringify(v) : null);
  }

  /** The players' own volume, 1–100, as the phone remote or ⚙ set it. */
  async level(): Promise<number> {
    const kept = parseInt((await this.read(LEVEL)) ?? '', 10);
    return Number.isNaN(kept) ? 100 : Math.max(1, Math.min(100, kept));
  }

  async setLevel(level: number): Promise<void> {
    await this.write(LEVEL, level === 100 ? null : String(level));
  }

  async itemChoices(id: number): Promise<ItemChoices> {
    return (await this.loadItems())[id] ?? {};
  }

  async setItemChoices(id: number, choices: ItemChoices): Promise<void> {
    this.items = withChoices(await this.loadItems(), id, choices, Date.now());
    await this.write(ITEMS, JSON.stringify(this.items));
  }

  /** Signed out: another Reelhouse numbers its own. */
  async forgetItems(): Promise<void> {
    this.items = {};
    await this.write(ITEMS, null);
  }

  private async loadItems(): Promise<Kept> {
    if (this.items) return this.items;
    let kept: Kept = {};
    try {
      const parsed: unknown = JSON.parse((await this.read(ITEMS)) ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) kept = parsed as Kept;
    } catch {
      // damaged: starts afresh
    }
    return (this.items ??= kept);
  }

  private async read(k: string): Promise<string | null> {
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

  private async write(k: string, v: string | null): Promise<void> {
    this.memo.set(k, v);
    try {
      if (v == null) await this.storage.removeItem(k);
      else await this.storage.setItem(k, v);
    } catch {
      // kept for this run of the app at least
    }
  }
}
