// The notes in the top right corner when a film or episode is added (the Android app's data/events/NewTitles.kt):
// Reelhouse words them (server/added.js), so every app says the same. One at a time, over whatever is on screen
// (ui/components/NewTitleNote.tsx). Off until switched on in Settings, kept on this TV.

import {Value} from '../livetv/value';
import {KeyValueStore} from '../store/profileStore';
import {LiveTimers} from './liveUpdates';

const KEY = 'reelhouse.newTitles';

/** "New film" · "Spring" · "2019", with its poster's address (null: none, as for "3 more films"). */
export interface NewTitle {
  heading: string;
  title: string;
  text: string;
  image: string | null;
}

/** How long each one shows. */
export const SHOW_MS = 3_000;
/** After a busy hour nobody reads them all: the latest. */
export const MOST_WAITING = 8;

/** Shown when they're switched on: what they look like. */
export const EXAMPLE: NewTitle = {
  heading: 'New films and episodes',
  title: 'They show up here',
  text: 'When they’re added to Reelhouse',
  image: null,
};

/** The notes of an 'added' event, or null when it can't be read. */
export function newTitlesFrom(data: string): NewTitle[] | null {
  try {
    const notes: unknown = JSON.parse(data).notes;
    if (!Array.isArray(notes)) return null;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    return notes.map(n => ({
      heading: text(n.heading),
      title: text(n.title),
      text: text(n.text),
      image: typeof n.image === 'string' ? n.image : null,
    }));
  } catch {
    return null;
  }
}

const REAL_TIMERS: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class NewTitles {
  /** Whether this TV shows them (Settings). */
  readonly on = new Value(false);
  /** The one on screen now; each an object of its own, so two with the same words are two. */
  readonly showing = new Value<NewTitle | null>(null);
  private waiting: NewTitle[] = [];
  private timer: unknown = null;

  constructor(
    private readonly storage: KeyValueStore,
    private readonly timers: LiveTimers = REAL_TIMERS,
  ) {}

  async load(): Promise<void> {
    try {
      this.on.set((await this.storage.getItem(KEY)) === 'on');
    } catch {
      // off
    }
  }

  /** On shows what they look like; off takes away what's there. */
  async set(on: boolean): Promise<void> {
    this.on.set(on);
    this.clear();
    if (on) this.show([EXAMPLE]);
    await this.storage.setItem(KEY, on ? 'on' : 'off').catch(() => {});
  }

  /** Reelhouse says these were added. */
  added(titles: NewTitle[]): void {
    if (this.on.get()) this.show(titles);
  }

  clear(): void {
    if (this.timer != null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    this.waiting = [];
    this.showing.set(null);
  }

  private show(titles: NewTitle[]): void {
    this.waiting = [...this.waiting, ...titles].slice(-MOST_WAITING);
    if (!this.showing.get()) this.next();
  }

  private next(): void {
    const title = this.waiting.shift();
    this.timer = null;
    this.showing.set(title ? {...title} : null);
    if (title) this.timer = this.timers.setTimeout(() => this.next(), SHOW_MS);
  }
}
