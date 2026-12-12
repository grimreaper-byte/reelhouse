// The phone remote's two switches in Settings (the Android app's remoteTargetOn and remoteSharedOn): whether a phone
// may control this TV (on unless switched off, as on the Android app's TV), and whether anyone at home may (off unless
// switched on). Read once at start; the stream is opened with them (remote.ts liveStreamQuery).

import {KeyValueStore} from './profileStore';

const TARGET = 'reelhouse.remote.target';
const SHARED = 'reelhouse.remote.shared';

export interface RemoteSwitches {
  target: boolean;
  shared: boolean;
}

export class RemotePrefs {
  private now: RemoteSwitches = {target: true, shared: false};
  private readonly listeners = new Set<(s: RemoteSwitches) => void>();

  constructor(private readonly storage: KeyValueStore) {}

  get current(): RemoteSwitches {
    return this.now;
  }

  async load(): Promise<RemoteSwitches> {
    try {
      const [t, s] = await Promise.all([this.storage.getItem(TARGET), this.storage.getItem(SHARED)]);
      this.now = {target: t !== 'off', shared: s === 'on'};
    } catch {
      // the defaults
    }
    this.tell();
    return this.now;
  }

  async setTarget(on: boolean): Promise<void> {
    if (on === this.now.target) return;
    this.now = {...this.now, target: on};
    this.tell();
    await this.storage.setItem(TARGET, on ? 'on' : 'off').catch(() => {});
  }

  async setShared(on: boolean): Promise<void> {
    if (on === this.now.shared) return;
    this.now = {...this.now, shared: on};
    this.tell();
    await this.storage.setItem(SHARED, on ? 'on' : 'off').catch(() => {});
  }

  subscribe(listener: (s: RemoteSwitches) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(): void {
    for (const l of [...this.listeners]) l(this.now);
  }
}
