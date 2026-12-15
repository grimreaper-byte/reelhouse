// This device's name in Reelhouse's device list (Your account → Apps and devices), made as the Android app makes
// it (AppContainer.deviceName): the maker, then the model unless it already starts with the maker.

import type {MeResponse} from './api/types';
import type {ServerProfile} from './store/profileStore';

/** The longest name Reelhouse keeps for an app (server/auth.js DEVICE_NAME_MAX). */
export const DEVICE_NAME_MAX = 80;

/** A typed name as Reelhouse will keep it: no line breaks or other control characters, single spaces, trimmed. */
export function cleanDeviceName(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What's wrong with a typed name before it's sent, or null. (A name another app has is Reelhouse's to say.) */
export function nameProblem(text: string): string | null {
  const name = cleanDeviceName(text);
  if (!name) return 'A name is required';
  if (name.length > DEVICE_NAME_MAX) return `A name can be up to ${DEVICE_NAME_MAX} characters`;
  return null;
}

/**
 * Keeps the stored name in step with what Reelhouse calls this TV (numbered as a second of its model, or renamed on
 * the phone or in the web app): Settings and the phone remote's answers use it. Stores only a change.
 */
export async function followServerName(
  store: {profile: ServerProfile | null; update(change: (p: ServerProfile) => ServerProfile): Promise<void>},
  me: Pick<MeResponse, 'device'>,
): Promise<void> {
  const name = me.device?.name;
  if (!name || !store.profile || store.profile.deviceName === name) return;
  await store.update(p => ({...p, deviceName: name}));
}

/** "Amazon" + "AFTCA002" → "Amazon AFTCA002"; no model → "Fire TV (Vega)" (a maker alone says too little). */
export function deviceNameFrom(brand: string | null | undefined, model: string | null | undefined): string {
  const maker = (brand ?? '').trim().replace(/^./, c => c.toUpperCase());
  const m = (model ?? '').trim();
  let name: string;
  if (!m) name = 'Fire TV (Vega)';
  else if (maker && m.toLowerCase().startsWith(maker.toLowerCase())) name = m;
  else name = maker ? `${maker} ${m}` : m;
  return name.slice(0, 60);
}
