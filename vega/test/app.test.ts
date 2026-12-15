/// <reference types="node" />
import {readFileSync} from 'fs';
import {join} from 'path';
import {deviceNameFrom} from '../src/deviceName';
import {APP_VERSION} from '../src/version';

const root = join(__dirname, '..');

describe('the version', () => {
  it('is the same in version.ts, package.json and manifest.toml', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const manifest = readFileSync(join(root, 'manifest.toml'), 'utf8');
    expect(pkg.version).toBe(APP_VERSION);
    expect(manifest).toMatch(new RegExp(`^version = "${APP_VERSION.replace(/\./g, '\\.')}"$`, 'm'));
  });

  it('names the component after the package id', () => {
    const manifest = readFileSync(join(root, 'manifest.toml'), 'utf8');
    const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
    expect(manifest).toMatch(/^id = "app\.reelhouse\.android"$/m);
    expect(app.name).toBe('app.reelhouse.android.main');
    expect(manifest).toContain(`id = "${app.name}"`);
  });

  it('asks for the on-screen keyboard, or the text boxes on a real stick open none', () => {
    const manifest = readFileSync(join(root, 'manifest.toml'), 'utf8').replace(/\r/g, '');
    expect(manifest).toContain('[[wants.service]]\nid = "com.amazon.inputmethod.service"\n');
  });
});

describe('deviceNameFrom', () => {
  it('puts the maker before the model, as the Android app does', () => {
    expect(deviceNameFrom('Amazon', 'AFTCA002')).toBe('Amazon AFTCA002');
    expect(deviceNameFrom('amazon', 'Amazon Fire TV')).toBe('Amazon Fire TV');
    expect(deviceNameFrom('Amazon', '')).toBe('Fire TV (Vega)');
    expect(deviceNameFrom(undefined, undefined)).toBe('Fire TV (Vega)');
    expect(deviceNameFrom('', 'X'.repeat(80))).toHaveLength(60);
  });
});
