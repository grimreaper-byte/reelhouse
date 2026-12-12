// What Root does with a phone's command (the Android app's ui/Root.kt): a play opens the player, in place of one that's
// open; Stop leaves the player; channel up/down (zap) goes to the channel player open; the rest go to the player on
// screen, or are answered with "Nothing is playing".

import {fullScreen, Route} from '../nav/stack';
import {playingFromText, RemoteCommand} from './remote';

export type CommandAction =
  /** Open a player (over the one open, which goes), then answer done; `toast` says who started it. */
  | {kind: 'open'; route: Route; toast: string | null}
  /** Leave the player, then answer done. */
  | {kind: 'close'}
  /** The player on screen does it and answers. */
  | {kind: 'player'}
  /** Answered with this problem. */
  | {kind: 'refuse'; problem: string};

/**
 * @param top the screen on top
 * @param hasPlayer whether a player on screen takes commands (it has set the receiver's handler)
 */
export function commandAction(
  command: RemoteCommand,
  top: Route,
  hasPlayer: boolean,
  deviceName: string,
): CommandAction {
  const playing = fullScreen(top) && hasPlayer;
  if (command.type === 'play' && command.itemId != null) {
    return {
      kind: 'open',
      route: {name: 'player', id: command.itemId, startAt: Math.max(0, command.start ?? 0)},
      toast: playingFromText(command.from),
    };
  }
  if (command.type === 'play' && command.channel) {
    if (command.zap && top.name === 'live' && hasPlayer) return {kind: 'player'};
    return {
      kind: 'open',
      route: {name: 'live', channel: command.channel, radio: !!command.radio},
      toast: command.zap ? null : playingFromText(command.from),
    };
  }
  if (command.type === 'stop' && fullScreen(top)) return {kind: 'close'};
  if (playing) return {kind: 'player'};
  return {kind: 'refuse', problem: `Nothing is playing on ${deviceName}`};
}
