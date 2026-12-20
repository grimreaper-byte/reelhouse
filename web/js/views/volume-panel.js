// The volume settings as rows of a player's ⚙ panel, for films and live TV alike.
import { h, icon } from '../dom.js';
import { MAX_BOOST_DB, SHAPES_SOUND, saveVolumeSettings, volumeSettings } from '../volume-shaper.js';

const STEPS = [-5, -1, 1, 5];
const stepLabel = (db) => `${db > 0 ? '+' : '−'}${Math.abs(db)}`;

/** The rows; onChange gets the new settings ({ boostDb, normalise }), already kept for this browser. */
export function volumeRows(onChange) {
  let settings = volumeSettings();
  const tick = h('span.tick');
  const value = h('span.val');
  const toggle = h('button.pp-item', { 'data-k': 'volume-normalise', onClick: () => set({ normalise: !settings.normalise }) },
    tick, h('span', 'Volume normalisation', h('span.pp-sub', 'Quiet speech louder, loud scenes quieter')));
  const steps = STEPS.map((db) => h('button.pp-db', {
    'data-k': `volume-${db}`, 'aria-label': `Amplification ${stepLabel(db)} dB`, onClick: () => set({ boostDb: settings.boostDb + db }),
  }, stepLabel(db)));
  const reset = h('button.pp-reset', { 'data-k': 'volume-reset', onClick: () => set({ boostDb: 0 }) }, 'Reset');
  const show = () => {
    toggle.setAttribute('aria-pressed', String(settings.normalise));
    tick.replaceChildren(...(settings.normalise ? [icon('check', 18)] : []));
    value.textContent = settings.boostDb ? `+${settings.boostDb} dB` : 'Off';
    steps.forEach((b, i) => {
      b.disabled = STEPS[i] < 0 ? settings.boostDb === 0 : settings.boostDb === MAX_BOOST_DB;
    });
    reset.hidden = !settings.boostDb;
  };
  const set = (change) => {
    settings = { ...settings, ...change };
    settings.boostDb = Math.max(0, Math.min(MAX_BOOST_DB, settings.boostDb));
    saveVolumeSettings(settings);
    show();
    onChange(settings);
  };
  show();
  return [
    toggle,
    h('div.pp-boost',
      h('div.pp-boost-head', h('span', 'Volume amplification'), value),
      h('div.pp-sync-row', steps, reset)),
    !SHAPES_SOUND && h('div.pp-sub.pp-boost-note', 'Reelhouse converts the sound for these, so a change takes a moment.'),
  ];
}
