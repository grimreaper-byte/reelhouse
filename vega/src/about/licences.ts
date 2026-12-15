// Settings → Open-source licences (the Android app's ui/settings/OpenSourceLibraries.kt): Reelhouse's own licence, then
// every open-source project built into the app. React and React Native come with Vega OS, which runs the app on its
// own copies, and are listed as the app is written on them; the app tunnel's Go libraries are built into the app's
// native part. test/licences.test.ts checks every package the app depends on is listed here or among Amazon's.

import {APACHE_2, GO_BSD, GVISOR, QR_BSD} from './licenceTexts';

export type LicenceName =
  | 'MIT License'
  | 'Apache License 2.0'
  | 'Apache License 2.0 (some files MIT)'
  | 'BSD 3-Clause License';

export interface OpenSourceProject {
  name: string;
  copyright: string;
  /** MIT's text is shown under the project's copyright line; the others as they are (licenceText). */
  licence: LicenceName;
  url: string;
  /** The npm packages it stands for. */
  covers: string[];
  note?: string;
  /** Its licence's whole text, where it isn't the usual one for its kind (licenceText). */
  text?: string;
}

/** Reelhouse's own licence (the repository's LICENSE). */
export const REELHOUSE: OpenSourceProject = {
  name: 'Reelhouse',
  copyright: 'Copyright (c) 2026 grimreaper-byte',
  licence: 'MIT License',
  url: 'https://github.com/grimreaper-byte/reelhouse',
  covers: [],
};

export const OPEN_SOURCE: OpenSourceProject[] = [
  {
    name: 'React',
    copyright: 'Copyright (c) Meta Platforms, Inc. and affiliates.',
    licence: 'MIT License',
    url: 'https://react.dev',
    covers: ['react'],
  },
  {
    name: 'React Native',
    copyright: 'Copyright (c) Meta Platforms, Inc. and affiliates.',
    licence: 'MIT License',
    url: 'https://reactnative.dev',
    covers: ['react-native', '@react-native/js-polyfills'],
    note: 'React Native and its JavaScript polyfills.',
  },
  {
    name: 'Babel runtime',
    copyright: 'Copyright (c) 2014-present Sebastian McKenzie and other contributors',
    licence: 'MIT License',
    url: 'https://babeljs.io',
    covers: ['@babel/runtime'],
  },
  {
    name: 'base64-js',
    copyright: 'Copyright (c) 2014 Jameson Little',
    licence: 'MIT License',
    url: 'https://github.com/beatgammit/base64-js',
    covers: ['base64-js'],
  },
  {
    name: 'EventEmitter3',
    copyright: 'Copyright (c) 2014 Arnout Kazemier',
    licence: 'MIT License',
    url: 'https://github.com/primus/eventemitter3',
    covers: ['eventemitter3'],
  },
  {
    name: 'React Native Async Storage',
    copyright: 'Copyright (c) 2015-present, Facebook, Inc.',
    licence: 'MIT License',
    url: 'https://github.com/react-native-async-storage/async-storage',
    covers: [],
    note: "Amazon's Vega version of it is built into the app.",
  },
  {
    name: 'React Native Device Info',
    copyright: 'Copyright (c) 2015 Rebecca Hughes',
    licence: 'MIT License',
    url: 'https://github.com/react-native-device-info/react-native-device-info',
    covers: [],
    note: "Amazon's Vega version of it is built into the app.",
  },
  // The app tunnel (tunnel/vega: tunnel/mobile, Go, built into the app's native part).
  {
    name: 'WireGuard (wireguard-go)',
    copyright: 'Copyright (C) 2017-2025 WireGuard LLC. All Rights Reserved.',
    licence: 'MIT License',
    url: 'https://git.zx2c4.com/wireguard-go',
    covers: [],
    note: 'Used for the app tunnel. "WireGuard" is a registered trademark of Jason A. Donenfeld.',
  },
  {
    name: 'gVisor',
    copyright: 'Copyright The gVisor Authors',
    licence: 'Apache License 2.0 (some files MIT)',
    url: 'https://gvisor.dev',
    covers: [],
    note: 'Its network stack, used by the app tunnel.',
  },
  {
    name: 'Go',
    copyright: 'Copyright 2009 The Go Authors',
    licence: 'BSD 3-Clause License',
    url: 'https://go.dev',
    covers: [],
    note: 'The Go runtime and standard library, and golang.org/x/crypto, net, sys and time, used by the app tunnel.',
  },
  {
    name: 'btree',
    copyright: 'Copyright 2014 Google Inc.',
    licence: 'Apache License 2.0',
    url: 'https://github.com/google/btree',
    covers: [],
    note: 'Used by gVisor.',
  },
  {
    name: 'rsc.io/qr',
    copyright: 'Copyright (c) 2009 The Go Authors',
    licence: 'BSD 3-Clause License',
    url: 'https://github.com/rsc/qr',
    covers: [],
    note: 'Makes the QR code a phone scans to pair this TV away from home.',
    text: QR_BSD,
  },
  // The player's control icons (scripts/make-icons.mjs), as the Android app's player draws them.
  {
    name: 'Material icons and Media3',
    copyright: 'Copyright Google LLC; Copyright (C) The Android Open Source Project',
    licence: 'Apache License 2.0',
    url: 'https://github.com/google/material-design-icons',
    covers: [],
    note: "The player's control icons, from Material Design and Android Jetpack Media3 (androidx/media).",
  },
];

/** Amazon's own packages for Vega: not open source (Amazon's Program Materials License), so said once, not listed. */
export const AMAZON_PACKAGES = '@amazon-devices/';
export const AMAZON_NOTE =
  "The app also uses Amazon's Vega packages (the player, storage, device info, native modules and the Vega " +
  "platform), which are Amazon's, under its Program Materials License, and aren't open source.";

/** The licence as the app shows it. */
export function licenceText(project: OpenSourceProject): string {
  if (project.text) return project.text;
  switch (project.licence) {
    case 'MIT License':
      return mitLicence(project.copyright);
    case 'Apache License 2.0':
      return `${project.copyright}\n\n${APACHE_2}`;
    case 'Apache License 2.0 (some files MIT)':
      return `${project.copyright}\n\n${GVISOR}`;
    case 'BSD 3-Clause License':
      return GO_BSD; // starts with its own copyright line
  }
}

/** The MIT License's text under a project's copyright line. */
export function mitLicence(copyright: string): string {
  return `${copyright}\n\n${MIT_BODY}`;
}

const MIT_BODY =
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated ' +
  'documentation files (the "Software"), to deal in the Software without restriction, including without limitation ' +
  'the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and ' +
  'to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\n' +
  'The above copyright notice and this permission notice shall be included in all copies or substantial portions of ' +
  'the Software.\n\n' +
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ' +
  'THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE ' +
  'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF ' +
  'CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS ' +
  'IN THE SOFTWARE.';
