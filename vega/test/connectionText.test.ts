import {connectionText, tunnelText} from '../src/ui/connectionText';
import {TUNNEL} from './fakeTunnel';

describe("Settings' connection words", () => {
  it("names the way in, never the tunnel's local address", () => {
    const at = (kind: 'home' | 'tunnel' | 'web', baseUrl: string) =>
      connectionText({phase: 'connected', route: {kind, baseUrl}, problem: null}, TUNNEL.url);
    expect(at('home', 'http://192.168.0.3:8484')).toBe('On the home network: http://192.168.0.3:8484');
    expect(at('web', 'https://home.example.com')).toBe('At its web address: https://home.example.com');
    const tunnel = at('tunnel', 'http://127.0.0.1:40001/secret1');
    expect(tunnel).toBe('Through the app tunnel to http://10.78.0.1');
    expect(tunnel).not.toContain('secret1');
    expect(connectionText({phase: 'offline', route: null, problem: 'No way in'}, undefined)).toBe('No way in');
    expect(connectionText({phase: 'connecting', route: null, problem: null}, undefined)).toBe('Looking for Reelhouse…');
  });

  it("says how the tunnel is: not set up, ready, or how it's doing", () => {
    expect(tunnelText(null, null)).toMatch(/^App tunnel not set up: pair this TV with a code at home/);
    expect(tunnelText(TUNNEL, null)).toBe(
      "App tunnel ready (endpoint home.example.com:51821), used when the home network can't be reached",
    );
    const now = 1_700_000_000_000;
    expect(tunnelText(TUNNEL, {lastHandshake: now / 1000 - 90, rxBytes: 28_000_000, txBytes: 1}, now)).toBe(
      'App tunnel connected (last handshake 1 min ago) · 28 MB received',
    );
    expect(tunnelText(TUNNEL, {lastHandshake: 0, rxBytes: 0, txBytes: 0, lastError: 'no route'}, now)).toBe(
      'App tunnel waiting for Reelhouse · nothing received yet · no route',
    );
    expect(tunnelText(TUNNEL, {lastHandshake: now / 1000, rxBytes: 250_400, txBytes: 1}, now)).toBe(
      'App tunnel connected (last handshake just now) · 250 KB received',
    );
  });
});
