// Makes the app's icons from the web app's own (web/js/dom.js ICONS: 24x24 paths, 2-wide round lines, a few filled),
// so a library or a button looks the same as on the web. White PNGs, tinted in the app (Image tintColor).
// Needs Inkscape. Run from vega/: node scripts/make-icons.mjs [path to inkscape]

import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const vega = resolve(here, '..');
const out = join(vega, 'src', 'assets', 'icons');
const inkscape = process.argv[2] ?? (process.platform === 'win32' ? 'C:/Program Files/Inkscape/bin/inkscape.exe' : 'inkscape');

// The ones the app uses. tvRecord is tv with a red spot, drawn over it in the app (Icon's spot).
const WANTED = [
  'home', 'search', 'settings', 'play', 'check', 'chevronLeft', 'chevronRight', 'chevronDown', 'user', 'x', 'star',
  'film', 'tv', 'tvOld', 'tvFlat', 'tvPlay', 'clapperboard', 'movieCamera', 'trophy', 'heart', 'request', 'record',
  'radio', 'signOut', 'info', 'server',
  // The player's.
  'pause', 'back10', 'fwd30', 'subtitles', 'volume', 'speed', 'chapterPrev', 'chapterNext', 'skipNext',
];
const SIZE = 48; // 24 dp at the 1080p screen's 2 pixels to the dp

const dom = readFileSync(join(vega, '..', 'web', 'js', 'dom.js'), 'utf8');
const block = /const ICONS = \{([\s\S]*?)\n\};/.exec(dom)?.[1];
if (!block) throw new Error('ICONS not found in web/js/dom.js');
const icons = {};
for (const m of block.matchAll(/^\s+(\w+): '([^']+)',/gm)) icons[m[1]] = m[2];
const filled = new Set(/const FILLED = new Set\(\[([^\]]*)\]\)/.exec(dom)?.[1].match(/'(\w+)'/g)?.map(s => s.slice(1, -1)) ?? []);

const work = mkdtempSync(join(tmpdir(), 'rh-icons-'));
mkdirSync(out, {recursive: true});
try {
  for (const name of WANTED) {
    const d = icons[name];
    if (!d) throw new Error(`no icon ${name} in web/js/dom.js`);
    const paint = filled.has(name)
      ? 'fill="#ffffff" stroke="none"'
      : 'fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="${d}" ${paint}/></svg>`;
    const file = join(work, `${name}.svg`);
    writeFileSync(file, svg);
    execFileSync(inkscape, [
      '--export-type=png',
      `--export-width=${SIZE}`,
      `--export-height=${SIZE}`,
      `--export-filename=${join(out, `${name}.png`)}`,
      file,
    ]);
    process.stdout.write(`${name} `);
  }
  process.stdout.write('\n');
} finally {
  rmSync(work, {recursive: true, force: true});
}
