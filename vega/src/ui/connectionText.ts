// Settings' words for the connection and the app tunnel (src/ui/SettingsScreen.tsx).

import {ConnectionState} from '../connection/connection';
import {StoredTunnel, TunnelStatus} from '../tunnel/tunnel';
import {formatSize, timeAgo} from './format';

/** Where Reelhouse is reached. Never the tunnel's local address: it holds the secret that guards it in the app. */
export function connectionText(conn: ConnectionState, tunnelUrl: string | undefined): string {
  if (conn.phase === 'connected' && conn.route) {
    switch (conn.route.kind) {
      case 'home':
        return `On the home network: ${conn.route.baseUrl}`;
      case 'tunnel':
        return `Through the app tunnel${tunnelUrl ? ` to ${tunnelUrl}` : ''}`;
      default:
        return `At its web address: ${conn.route.baseUrl}`;
    }
  }
  if (conn.phase === 'offline') return conn.problem ?? "Reelhouse can't be reached";
  return 'Looking for Reelhouse…';
}

function tunnelStatusText(t: TunnelStatus, now: number = Date.now()): string {
  const shook =
    t.lastHandshake > 0
      ? `App tunnel connected (last handshake ${timeAgo(t.lastHandshake * 1000, now)})`
      : 'App tunnel waiting for Reelhouse';
  const err = t.lastError ? ` · ${t.lastError}` : '';
  return `${shook} · ${received(t.rxBytes)}${err}`;
}

function received(bytes: number): string {
  if (bytes <= 0) return 'nothing received yet';
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB received`;
  return `${formatSize(bytes)} received`;
}

/** The app tunnel's line: not set up, ready, or how the running one is doing. */
export function tunnelText(stored: StoredTunnel | null, status: TunnelStatus | null, now: number = Date.now()): string {
  if (!stored) {
    return "App tunnel not set up: pair this TV with a code at home while Reelhouse's app tunnel is on (Settings → Remote access)";
  }
  if (!status) return `App tunnel ready (endpoint ${stored.endpoint}), used when the home network can't be reached`;
  return tunnelStatusText(status, now);
}
