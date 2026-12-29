// Volume normalisation (quiet speech louder, loud scenes quieter) and amplification, kept on this device for everything
// played here, as in the web player and the Android app (ui/player/VolumeControls.kt). Those change the sound
// themselves; Vega's player can't, so Reelhouse converts the film's or channel's sound while one of them is on.

export interface VolumeSettings {
  /** How much louder everything is, in decibels: 0 to the server's limit. */
  boostDb: number;
  normalise: boolean;
}

export const VOLUME_OFF: VolumeSettings = {boostDb: 0, normalise: false};
/** The steps the buttons change the amplification by (dB). */
export const BOOST_STEPS = [-5, -1, 1, 5];
export const MAX_BOOST_DB = 30;

/** How far each press of the arrows moves the player's own volume: as the phone's volume buttons do. */
export const LEVEL_STEPS = [-5, 5];

/** "50%", "Muted" */
export function levelLabel(level: number, muted: boolean): string {
  return muted ? 'Muted' : `${level}%`;
}

/** "Off", "+10 dB" */
export function boostLabel(db: number): string {
  return db === 0 ? 'Off' : `+${db} dB`;
}

export function clampBoost(db: number, max: number = MAX_BOOST_DB): number {
  return Math.max(0, Math.min(max, Math.round(db) || 0));
}

export function sameVolume(a: VolumeSettings, b: VolumeSettings): boolean {
  return a.boostDb === b.boostDb && a.normalise === b.normalise;
}

/** What to ask the server for: null with both off, so the film plays as it is. */
export function volumeRequest(v: VolumeSettings): VolumeSettings | null {
  return v.normalise || v.boostDb > 0 ? v : null;
}
