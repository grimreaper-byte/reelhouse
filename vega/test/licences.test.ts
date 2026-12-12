import {AMAZON_PACKAGES, mitLicence, OPEN_SOURCE, REELHOUSE} from '../src/about/licences';
import pkg from '../package.json';

test("every package the app runs on is listed, or is Amazon's", () => {
  const covered = new Set(OPEN_SOURCE.flatMap(p => p.covers));
  const missing = Object.keys(pkg.dependencies).filter(d => !d.startsWith(AMAZON_PACKAGES) && !covered.has(d));
  expect(missing).toEqual([]);
});

test("Reelhouse's own licence is the repository's", () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const repo = fs.readFileSync(path.join(__dirname, '..', '..', 'LICENSE'), 'utf8');
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  expect(flat(repo)).toBe(flat(`MIT License\n\n${mitLicence(REELHOUSE.copyright)}`));
});
