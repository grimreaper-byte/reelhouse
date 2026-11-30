// Made-up episodes for trying Skip intro (test/markers-analysis.test.js, and by hand with the players): a show
// whose episodes share a 30 s intro tune, at a different time in each, and a 40 s end-credits tune, with different
// music in between. One episode has a scene after its credits; one names its intro in a chapter.
//
//   node scripts/skip-fixtures.mjs <folder> [--video] [--duration 400]
//
// makes <folder>/Made Up Show/Season 01/Made Up Show - S01E0N.mkv. With --video each has a test picture (with its
// time on it), so the players can be tried; without, sound only (quicker).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A melody: a note every 1/rate s, its pitch from the note's number. Different seeds give different music. */
const tune = (seed, rate, mult) =>
  `0.4*sin(2*PI*220*pow(2,mod(floor(t*${rate})*${mult}+${seed},24)/12)*t)`
  + `+0.2*sin(2*PI*330*pow(2,mod(floor(t*${rate}/2)*${mult + 2}+${seed * 3},19)/12)*t)`;

export const INTRO_SECONDS = 30;
export const CREDITS_SECONDS = 40;

/** The episodes made: where each one's intro and credits are (seconds), and what's special about it. */
export function plan(duration = 400) {
  return [
    { n: 1, introAt: 20 },
    { n: 2, introAt: 47.3, introChapter: [46, 78] }, // its chapters name an intro (a little wider than the tune)
    { n: 3, introAt: 5.05, after: 30 }, // a 30 s scene after the credits
    { n: 4, introAt: 60.5 },
  ].map((e) => ({ ...e, duration, creditsAt: duration - CREDITS_SECONDS - (e.after || 0) }));
}

function run(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop()))));
  });
}

async function makeEpisode(file, ep, { video }) {
  const parts = [
    { expr: tune(ep.n * 3 + 1, 3, 5 + ep.n), d: ep.introAt },
    { expr: tune(5, 4, 7), d: INTRO_SECONDS },
    { expr: tune(ep.n * 5 + 2, 5, 3 + ep.n), d: ep.creditsAt - ep.introAt - INTRO_SECONDS },
    { expr: tune(11, 3, 5), d: CREDITS_SECONDS },
    ...(ep.after ? [{ expr: tune(ep.n * 9 + 4, 4, 2 + ep.n), d: ep.after }] : []),
  ];
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const p of parts) args.push('-f', 'lavfi', '-i', `aevalsrc='${p.expr}':s=22050:d=${p.d}`);
  let inputs = parts.length;
  if (video) {
    args.push('-f', 'lavfi', '-i', `testsrc=s=640x360:r=24:d=${ep.duration}`);
    inputs++;
  }
  const meta = `${file}.chapters.txt`;
  if (ep.introChapter) {
    const [s, e] = ep.introChapter;
    const ch = (start, end, title) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(start * 1000)}\nEND=${Math.round(end * 1000)}\ntitle=${title}\n`;
    fs.writeFileSync(meta, `;FFMETADATA1\n${ch(0, s, 'Cold open')}${ch(s, e, 'Intro')}${ch(e, ep.duration, 'Story')}`);
    args.push('-f', 'ffmetadata', '-i', meta);
  }
  args.push('-filter_complex', `${parts.map((_, i) => `[${i}:a]`).join('')}concat=n=${parts.length}:v=0:a=1[a]`, '-map', '[a]');
  if (video) args.push('-map', `${parts.length}:v`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '32', '-pix_fmt', 'yuv420p');
  if (ep.introChapter) args.push('-map_chapters', String(inputs));
  args.push('-c:a', 'aac', '-b:a', '96k', file);
  try {
    await run(args);
  } finally {
    fs.rmSync(meta, { force: true });
  }
}

/** Makes the show in [folder]; resolves the episodes ({ ...plan, file }). */
export async function makeEpisodes(folder, { video = false, duration = 400 } = {}) {
  const season = path.join(folder, 'Made Up Show', 'Season 01');
  fs.mkdirSync(season, { recursive: true });
  const eps = plan(duration).map((ep) => ({ ...ep, file: path.join(season, `Made Up Show - S01E0${ep.n}.mkv`) }));
  await Promise.all(eps.map((ep) => makeEpisode(ep.file, ep, { video })));
  return eps;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: node scripts/skip-fixtures.mjs <folder> [--video] [--duration 400]');
    process.exit(1);
  }
  const d = process.argv.indexOf('--duration');
  const eps = await makeEpisodes(folder, { video: process.argv.includes('--video'), duration: d > 0 ? Number(process.argv[d + 1]) : 400 });
  for (const ep of eps) {
    console.log(`${path.basename(ep.file)}: intro ${ep.introAt}–${ep.introAt + INTRO_SECONDS} s, credits ${ep.creditsAt}–${ep.creditsAt + CREDITS_SECONDS} s`
      + `${ep.after ? `, then a scene to ${ep.duration} s` : ''}${ep.introChapter ? `; an "Intro" chapter ${ep.introChapter.join('–')} s` : ''}`);
  }
}
