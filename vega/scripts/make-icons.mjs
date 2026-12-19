// Makes the app's icons from the web app's own (web/js/dom.js ICONS: 24x24 paths, 2-wide round lines, a few filled),
// so a library or a button looks the same as on the web. White PNGs, tinted in the app (Image tintColor).
// The player's controls use Material icons instead, as the Android app's player draws them (Media3's controls and
// Compose's Icons.Filled; Apache License 2.0, listed in Settings → Open-source licences): PLAYER below.
// Needs Inkscape. Run from vega/: node scripts/make-icons.mjs [path to inkscape] [--only name,name]

import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const vega = resolve(here, '..');
const out = join(vega, 'src', 'assets', 'icons');
const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? new Set(args.splice(onlyAt, 2)[1].split(',')) : null;
const inkscape = args[0] ?? (process.platform === 'win32' ? 'C:/Program Files/Inkscape/bin/inkscape.exe' : 'inkscape');

// The ones the app uses. tvRecord is tv with a red spot, drawn over it in the app (Icon's spot).
const WANTED = [
  'home', 'search', 'settings', 'play', 'check', 'chevronLeft', 'chevronRight', 'chevronDown', 'user', 'x', 'star',
  'film', 'tv', 'tvOld', 'tvFlat', 'tvPlay', 'clapperboard', 'movieCamera', 'trophy', 'heart', 'request', 'record',
  'radio', 'signOut', 'info', 'server', 'plus',
  // The player's.
  'pause', 'back10', 'fwd30', 'subtitles', 'volume', 'speed', 'chapterPrev', 'chapterNext', 'skipNext',
];
const SIZE = 48; // 24 dp at the 1080p screen's 2 pixels to the dp
/** Shown at 48 dp, in the player's middle row. */
const BIG = new Set(['chapterPrev', 'chapterNext']);

/**
 * The player's controls, as the Android app's (filled, on a 24x24 grid): [path, pixels, group transform]. The centre
 * row's are drawn bigger (Media3: 52 dp buttons, their pictures 48 dp), so they're made at twice that.
 */
const PLAYER = {
  // Compose's Icons.Filled (the Android player's top bar).
  arrowBack: ['M20,11H7.83l5.59,-5.59L12,4l-8,8 8,8 1.41,-1.41L7.83,13H20v-2z', 48],
  subtitlesBox: [
    'M20,4L4,4c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2L22,6c0,-1.1 -0.9,-2 -2,-2zM4,12h4v2L4,14v-2zM14,18L4,18v-2h10v2zM20,18h-4v-2h4v2zM20,14L10,14v-2h10v2z',
    48,
  ],
  musicNote: [
    'M12,3v9.28c-0.47,-0.17 -0.97,-0.28 -1.5,-0.28C8.01,12 6,14.01 6,16.5S8.01,21 10.5,21c2.31,0 4.2,-1.75 4.45,-4H15V6h4V3h-7z',
    48,
  ],
  highQuality: [
    'M19,4L5,4c-1.11,0 -2,0.9 -2,2v12c0,1.1 0.89,2 2,2h14c1.1,0 2,-0.9 2,-2L21,6c0,-1.1 -0.9,-2 -2,-2zM11,15L9.5,15v-2h-2v2L6,15L6,9h1.5v2.5h2L9.5,9L11,9v6zM18,14c0,0.55 -0.45,1 -1,1h-0.75v1.5h-1.5L14.75,15L14,15c-0.55,0 -1,-0.45 -1,-1v-4c0,-0.55 0.45,-1 1,-1h3c0.55,0 1,0.45 1,1v4zM14.5,13.5h2v-3h-2v3z',
    48,
  ],
  // Media3's (androidx.media3.ui 1.11: exo_ic_*).
  gear: [
    'M19.43,12.98c0.04,-0.32 0.07,-0.64 0.07,-0.98s-0.03,-0.66 -0.07,-0.98l2.11,-1.65c0.19,-0.15 0.24,-0.42 0.12,-0.64l-2,-3.46c-0.12,-0.22 -0.39,-0.3 -0.61,-0.22l-2.49,1c-0.52,-0.4 -1.08,-0.73 -1.69,-0.98l-0.38,-2.65C14.46,2.18 14.25,2 14,2h-4c-0.25,0 -0.46,0.18 -0.49,0.42l-0.38,2.65c-0.61,0.25 -1.17,0.59 -1.69,0.98l-2.49,-1c-0.23,-0.09 -0.49,0 -0.61,0.22l-2,3.46c-0.13,0.22 -0.07,0.49 0.12,0.64l2.11,1.65c-0.04,0.32 -0.07,0.65 -0.07,0.98s0.03,0.66 0.07,0.98l-2.11,1.65c-0.19,0.15 -0.24,0.42 -0.12,0.64l2,3.46c0.12,0.22 0.39,0.3 0.61,0.22l2.49,-1c0.52,0.4 1.08,0.73 1.69,0.98l0.38,2.65c0.03,0.24 0.24,0.42 0.49,0.42h4c0.25,0 0.46,-0.18 0.49,-0.42l0.38,-2.65c0.61,-0.25 1.17,-0.59 1.69,-0.98l2.49,1c0.23,0.09 0.49,0 0.61,-0.22l2,-3.46c0.12,-0.22 0.07,-0.49 -0.12,-0.64l-2.11,-1.65zM12,15.5c-1.93,0 -3.5,-1.57 -3.5,-3.5s1.57,-3.5 3.5,-3.5 3.5,1.57 3.5,3.5 -1.57,3.5 -3.5,3.5z',
    48,
  ],
  playCircle: ['M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM10,16.5v-9l6,4.5 -6,4.5z', 96],
  pauseCircle: [
    'M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM11,16L9,16L9,8h2v8zM15,16h-2L13,8h2v8z',
    96,
  ],
  skipPrevious: ['M6,6h2v12L6,18zM9.5,12l8.5,6L18,6z', 96],
  skipNextBar: ['M6,18l8.5,-6L6,6v12zM16,6v12h2V6h-2z', 96],
  // The back and on buttons' arrow (the seconds are written in it), at 70% of the grid, the forward one mirrored.
  rewindRing: [
    'M12,5V1L7,6l5,5V7c3.31,0 6,2.69 6,6s-2.69,6 -6,6 -6,-2.69 -6,-6H4c0,4.42 3.58,8 8,8s8,-3.58 8,-8 -3.58,-8 -8,-8z',
    104,
    'translate(12 12) scale(0.7 0.7) translate(-12 -12)',
  ],
  forwardRing: [
    'M12,5V1L7,6l5,5V7c3.31,0 6,2.69 6,6s-2.69,6 -6,6 -6,-2.69 -6,-6H4c0,4.42 3.58,8 8,8s8,-3.58 8,-8 -3.58,-8 -8,-8z',
    104,
    'translate(12 12) scale(-0.7 0.7) translate(-12 -12)',
  ],
};

const dom = readFileSync(join(vega, '..', 'web', 'js', 'dom.js'), 'utf8');
const block = /const ICONS = \{([\s\S]*?)\n\};/.exec(dom)?.[1];
if (!block) throw new Error('ICONS not found in web/js/dom.js');
const icons = {};
for (const m of block.matchAll(/^\s+(\w+): '([^']+)',/gm)) icons[m[1]] = m[2];
const filled = new Set(/const FILLED = new Set\(\[([^\]]*)\]\)/.exec(dom)?.[1].match(/'(\w+)'/g)?.map(s => s.slice(1, -1)) ?? []);

const work = mkdtempSync(join(tmpdir(), 'rh-icons-'));
mkdirSync(out, {recursive: true});
const render = (name, svg, px) => {
  const file = join(work, `${name}.svg`);
  writeFileSync(file, svg);
  execFileSync(inkscape, [
    '--export-type=png',
    `--export-width=${px}`,
    `--export-height=${px}`,
    `--export-filename=${join(out, `${name}.png`)}`,
    file,
  ]);
  process.stdout.write(`${name} `);
};
try {
  for (const [name, [d, px, transform]] of Object.entries(PLAYER)) {
    if (only && !only.has(name)) continue;
    const group = transform ? ` transform="${transform}"` : '';
    render(
      name,
      `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g${group}><path d="${d}" fill="#ffffff"/></g></svg>`,
      px,
    );
  }
  for (const name of WANTED) {
    if (only && !only.has(name)) continue;
    const d = icons[name];
    if (!d) throw new Error(`no icon ${name} in web/js/dom.js`);
    const paint = filled.has(name)
      ? 'fill="#ffffff" stroke="none"'
      : 'fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    render(
      name,
      `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="${d}" ${paint}/></svg>`,
      BIG.has(name) ? 2 * SIZE : SIZE,
    );
  }
  process.stdout.write('\n');
} finally {
  rmSync(work, {recursive: true, force: true});
}
