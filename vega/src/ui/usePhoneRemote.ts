// The player on screen takes the phone remote's commands (remote.ts RemoteReceiver.player) and tells Reelhouse what the
// phone may change, each time that changes; leaving, it says nothing plays (the Android app's players do the same).

import {useEffect} from 'react';
import {RemoteCommand, RemoteControls, RemoteHandler} from '../remote/remote';
import {useServices} from '../services';

export interface PhoneRemotePlayer {
  remoteCommand(c: RemoteCommand): string | null;
  remoteControls(): RemoteControls | null;
  subscribe(listener: () => void): () => void;
}

export function usePhoneRemote(player: PhoneRemotePlayer): void {
  const {receiver} = useServices();
  useEffect(() => {
    let last = '';
    const offer = () => {
      if (receiver.player !== handler) return;
      const now = player.remoteControls();
      const key = JSON.stringify(now);
      if (key === last) return; // the state changes every second; what the phone may change, seldom
      last = key;
      receiver.offer(now);
    };
    // After a command, at once: a volume change isn't a change of the player's state.
    const handler: RemoteHandler = c => {
      const problem = player.remoteCommand(c);
      offer();
      return problem;
    };
    receiver.player = handler;
    offer();
    const off = player.subscribe(offer);
    return () => {
      off();
      if (receiver.player === handler) {
        receiver.player = null;
        receiver.offer(null); // nothing for the phone to change now
      }
    };
  }, [receiver, player]);
}
