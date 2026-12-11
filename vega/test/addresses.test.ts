import {isHomeAddress, joinUrl, normalizeAddress, orderAddresses, parseAddress} from '../src/connection/addresses';

describe('normalizeAddress', () => {
  it('adds http:// and the default port to a bare address', () => {
    expect(normalizeAddress('192.168.0.3')).toBe('http://192.168.0.3:8484');
    expect(normalizeAddress('  nas.local  ')).toBe('http://nas.local:8484');
  });

  it('keeps a port that was typed', () => {
    expect(normalizeAddress('192.168.0.3:8599')).toBe('http://192.168.0.3:8599');
  });

  it("keeps a full address as it is, without the trailing slash, and doesn't add a port", () => {
    expect(normalizeAddress('https://myhome.duckdns.org:8443/')).toBe('https://myhome.duckdns.org:8443');
    expect(normalizeAddress('https://reelhouse.example.com')).toBe('https://reelhouse.example.com');
    expect(normalizeAddress('HTTP://192.168.0.3:8484')).toBe('HTTP://192.168.0.3:8484');
  });

  it('takes IPv6 addresses in brackets', () => {
    expect(normalizeAddress('[fd00::5]:8484')).toBe('http://[fd00::5]:8484');
  });

  it('refuses nothing, other schemes and junk with a message for the person', () => {
    expect(() => normalizeAddress('   ')).toThrow("Enter Reelhouse's address");
    expect(() => normalizeAddress('ftp://192.168.0.3')).toThrow("doesn't look like an address");
    expect(() => normalizeAddress('192.168.0.3:99999')).toThrow("doesn't look like an address");
    expect(() => normalizeAddress('my server')).toThrow("doesn't look like an address");
  });
});

describe('parseAddress', () => {
  it('takes an address apart', () => {
    expect(parseAddress('https://a.example.com:8443/path')).toEqual({
      scheme: 'https',
      host: 'a.example.com',
      port: 8443,
      path: '/path',
    });
    expect(parseAddress('http://[fe80::1]')?.host).toBe('fe80::1');
    expect(parseAddress('192.168.0.3')).toBeNull();
  });
});

describe('joinUrl', () => {
  it('joins with exactly one slash', () => {
    expect(joinUrl('http://a:8484', '/api/server')).toBe('http://a:8484/api/server');
    expect(joinUrl('http://a:8484/', 'api/server')).toBe('http://a:8484/api/server');
    expect(joinUrl('http://10.78.0.1/base', '/api/me')).toBe('http://10.78.0.1/base/api/me');
  });

  it('keeps full addresses', () => {
    expect(joinUrl('http://a:8484', 'https://b/x')).toBe('https://b/x');
  });
});

describe('isHomeAddress', () => {
  it.each([
    'http://192.168.0.3:8484',
    'http://10.0.0.2',
    'http://172.16.4.1',
    'http://172.31.255.1',
    'http://127.0.0.1:8484',
    'http://169.254.1.1',
    'http://nas.local:8484',
    'http://localhost:8484',
    'http://[fd00::5]:8484',
    'http://[fe80::1]',
  ])('%s is at home', url => expect(isHomeAddress(url)).toBe(true));

  it.each([
    'https://myhome.duckdns.org:8443',
    'http://172.32.0.1',
    'http://8.8.8.8',
    'http://[2001:db8::1]',
    'not an address',
  ])('%s is not', url => expect(isHomeAddress(url)).toBe(false));
});

describe('orderAddresses', () => {
  it('puts home addresses first and drops repeats', () => {
    expect(
      orderAddresses(['https://web.example.com', 'http://192.168.0.3:8484', 'https://web.example.com', 'http://nas.local']),
    ).toEqual(['http://192.168.0.3:8484', 'http://nas.local', 'https://web.example.com']);
  });
});
