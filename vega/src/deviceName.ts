// This device's name in Reelhouse's device list (Your account → Apps and devices), made as the Android app makes
// it (AppContainer.deviceName): the maker, then the model unless it already starts with the maker.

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
