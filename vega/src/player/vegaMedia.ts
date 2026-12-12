// Vega's player (W3C media, VideoPlayer) for the film player and the live player: made when a player needs one, and
// let go when it no longer does (Amazon: the player is released when the app goes into the background).

import {VideoPlayer} from '@amazon-devices/react-native-w3cmedia';
import {MediaElement} from './PlayerController';

type ComponentInstance = Parameters<VideoPlayer['setMediaControlFocus']>[0];

export function vegaMedia(componentInstance: ComponentInstance, log: (line: string) => void) {
  return {
    createMedia: async (): Promise<MediaElement> => {
      const player = new VideoPlayer();
      // The remote's play and pause buttons and Alexa go to this player (Vega Media Controls).
      try {
        await player.setMediaControlFocus(componentInstance);
      } catch (e) {
        log(`no media control focus: ${String(e)}`);
      }
      await player.initialize();
      player.autoplay = false;
      return player as unknown as MediaElement;
    },
    releaseMedia: async (media: MediaElement): Promise<void> => {
      await (media as unknown as VideoPlayer).deinitialize();
    },
  };
}
