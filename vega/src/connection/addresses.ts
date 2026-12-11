// Reelhouse addresses, as the Android app handles them (android/.../data/Addresses.kt). React Native's URL class
// can't read a host or port, so addresses are taken apart by hand here.

export const DEFAULT_PORT = 8484;

/** An address taken apart: scheme, host (IPv6 without its brackets), port (null: none given) and path. */
export interface AddressParts {
  scheme: 'http' | 'https';
  host: string;
  port: number | null;
  path: string;
}

const ADDRESS = /^(https?):\/\/(\[[0-9a-fA-F:.]+\]|[^/:?#\s[\]@]+)(?::(\d{1,5}))?(\/[^\s]*)?$/i;

/** Splits an http(s) address into its parts, or null when it isn't one. */
export function parseAddress(url: string): AddressParts | null {
  const m = ADDRESS.exec(url.trim());
  if (!m) return null;
  const port = m[3] ? Number(m[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  return {
    scheme: m[1].toLowerCase() as 'http' | 'https',
    host: m[2].replace(/^\[|\]$/g, ''),
    port,
    path: m[4] ?? '',
  };
}

/**
 * Turns what someone typed ("192.168.0.3", "192.168.0.3:8484", "https://myhome.duckdns.org:8443/") into a base
 * address without a trailing slash. Plain addresses get http:// and Reelhouse's default port.
 */
export function normalizeAddress(input: string): string {
  let s = input.trim().replace(/\/+$/, '');
  if (!s) throw new Error("Enter Reelhouse's address");
  const hasScheme = s.includes('://');
  if (!hasScheme) s = `http://${s}`;
  const parts = parseAddress(s);
  if (!parts) throw new Error(`That doesn't look like an address: ${input.trim()}`);
  if (!hasScheme && parts.port === null) s = `${s}:${DEFAULT_PORT}`;
  return s;
}

/** base + path, for bases with or without a path of their own. Full addresses in path are kept as they are. */
export function joinUrl(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return base.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`);
}

/**
 * True for addresses that only work at home: private IPv4 ranges, link-local, .local names and IPv6 local
 * addresses. Everything else (a dynamic DNS name, a public IP) is a web address.
 */
export function isHomeAddress(url: string): boolean {
  const host = parseAddress(url)?.host.toLowerCase();
  if (!host) return false;
  if (host.endsWith('.local') || host === 'localhost') return true;
  if (host.includes(':')) return host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd');
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every(p => /^\d{1,3}$/.test(p))) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** Home addresses first, then web addresses, without duplicates (the order within each kind is kept). */
export function orderAddresses(urls: string[]): string[] {
  const unique = urls.filter((u, i) => urls.indexOf(u) === i);
  return [...unique.filter(isHomeAddress), ...unique.filter(u => !isHomeAddress(u))];
}
