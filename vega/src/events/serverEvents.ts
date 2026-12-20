// Reelhouse's live update stream (GET /api/events, server/events.js), as the Android app reads it
// (data/events/LiveUpdates.kt): server-sent events, parsed here from the text as it arrives.

import {RemoteCommand, remoteCommandFrom} from '../remote/remote';
import {NewTitle, newTitlesFrom} from './newTitles';

/** One event as sent: its type (the `event:` line) and its data. */
export interface RawEvent {
  type: string;
  data: string;
}

/**
 * Splits the stream's text into events as it arrives (the text/event-stream format): `event:` and `data:` lines, a
 * blank line ending each event, comment lines (`:`, the server's keepalive) skipped, and a line cut in two by the
 * network kept until the rest comes.
 */
export class SseParser {
  private rest = '';
  private type = '';
  private data: string[] = [];
  /** The last chunk ended with \r: a \n starting the next one is the same line end. */
  private skipLf = false;

  feed(chunk: string): RawEvent[] {
    const out: RawEvent[] = [];
    let text = this.rest + chunk;
    if (this.skipLf && text.startsWith('\n')) text = text.slice(1);
    this.skipLf = text.endsWith('\r');
    const lines = text.split(/\r\n|\r|\n/);
    // The last piece has no line end yet (or is empty after one).
    this.rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line === '') {
        if (this.data.length > 0) out.push({type: this.type || 'message', data: this.data.join('\n')});
        this.type = '';
        this.data = [];
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') this.type = value;
      else if (field === 'data') this.data.push(value);
    }
    return out;
  }

  /** A new stream: nothing half-read carries over. */
  reset(): void {
    this.rest = '';
    this.skipLf = false;
    this.type = '';
    this.data = [];
  }
}

/** What the app does something with. */
export type ServerEvent =
  /** The stream opened (each time, the first too). */
  | {kind: 'hello'}
  /** Live TV was switched on or off, or this account's Live TV changed: ask GET /api/me again. */
  | {kind: 'livetv'}
  /** What's asked for changed, or Requests was switched on or off. */
  | {kind: 'requests'}
  /** A library's items changed; all: everything may have (a library gone, another order, Coming soon on or off). */
  | {kind: 'library'; all: boolean}
  /** Films and episodes were added, for the notes in the corner (newTitles.ts). */
  | {kind: 'added'; titles: NewTitle[]}
  /** A phone's command for this TV. */
  | {kind: 'remote'; command: RemoteCommand}
  /** This TV's stream as a target opened: it tells Reelhouse again what it offers. */
  | {kind: 'remote-hello'};

/** The event, or null for one the app doesn't use (or can't read). */
export function parseServerEvent(e: RawEvent): ServerEvent | null {
  switch (e.type) {
    case 'hello':
      return {kind: 'hello'};
    case 'livetv':
      return {kind: 'livetv'};
    case 'requests':
      return {kind: 'requests'};
    case 'library':
      return {kind: 'library', all: /"(deleted|order)":true/.test(e.data)};
    case 'added': {
      const titles = newTitlesFrom(e.data);
      return titles ? {kind: 'added', titles} : null;
    }
    case 'remote-hello':
      return {kind: 'remote-hello'};
    case 'remote': {
      let data: unknown;
      try {
        data = JSON.parse(e.data);
      } catch {
        return null;
      }
      const command = remoteCommandFrom(data);
      return command ? {kind: 'remote', command} : null;
    }
    default:
      return null;
  }
}
