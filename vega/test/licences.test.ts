import {AMAZON_PACKAGES, licenceText, mitLicence, OPEN_SOURCE, REELHOUSE} from '../src/about/licences';
import {APACHE_2, GO_BSD, GVISOR} from '../src/about/licenceTexts';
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

test("the other licences' texts are the Android app's", () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const android = (f: string) =>
    fs
      .readFileSync(path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'licences', f), 'utf8')
      .replace(/\r\n/g, '\n')
      .trimEnd();
  expect(APACHE_2).toBe(android('apache-2.0.txt'));
  expect(GVISOR).toBe(android('gvisor.txt'));
  expect(GO_BSD).toBe(android('go.txt'));
});

test("the app tunnel's Go libraries are listed, each with its licence's text", () => {
  const names = OPEN_SOURCE.map(p => p.name);
  expect(names).toEqual(expect.arrayContaining(['WireGuard (wireguard-go)', 'gVisor', 'Go', 'btree', 'rsc.io/qr']));
  for (const p of OPEN_SOURCE) {
    const text = licenceText(p);
    expect(text.length).toBeGreaterThan(500);
    if (p.licence !== 'BSD 3-Clause License') expect(text.startsWith(p.copyright)).toBe(true);
  }
  expect(licenceText(OPEN_SOURCE.find(p => p.name === 'Go')!)).toBe(GO_BSD);
  // The QR code's library has its own text (the older wording, "Google Inc.").
  const qr = licenceText(OPEN_SOURCE.find(p => p.name === 'rsc.io/qr')!);
  expect(qr.startsWith('Copyright (c) 2009 The Go Authors. All rights reserved.')).toBe(true);
  expect(qr).toContain('Neither the name of Google Inc. nor');
});
