// The app's icons (scripts/make-icons.mjs draws them from the web app's own): white, tinted to the colour asked for.

import React from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {Palette} from '../theme';

const ICONS = {
  back10: require('../../assets/icons/back10.png'),
  chapterNext: require('../../assets/icons/chapterNext.png'),
  chapterPrev: require('../../assets/icons/chapterPrev.png'),
  check: require('../../assets/icons/check.png'),
  chevronDown: require('../../assets/icons/chevronDown.png'),
  chevronLeft: require('../../assets/icons/chevronLeft.png'),
  chevronRight: require('../../assets/icons/chevronRight.png'),
  clapperboard: require('../../assets/icons/clapperboard.png'),
  film: require('../../assets/icons/film.png'),
  fwd30: require('../../assets/icons/fwd30.png'),
  heart: require('../../assets/icons/heart.png'),
  home: require('../../assets/icons/home.png'),
  info: require('../../assets/icons/info.png'),
  movieCamera: require('../../assets/icons/movieCamera.png'),
  pause: require('../../assets/icons/pause.png'),
  play: require('../../assets/icons/play.png'),
  radio: require('../../assets/icons/radio.png'),
  record: require('../../assets/icons/record.png'),
  request: require('../../assets/icons/request.png'),
  search: require('../../assets/icons/search.png'),
  server: require('../../assets/icons/server.png'),
  settings: require('../../assets/icons/settings.png'),
  signOut: require('../../assets/icons/signOut.png'),
  skipNext: require('../../assets/icons/skipNext.png'),
  speed: require('../../assets/icons/speed.png'),
  star: require('../../assets/icons/star.png'),
  subtitles: require('../../assets/icons/subtitles.png'),
  trophy: require('../../assets/icons/trophy.png'),
  tv: require('../../assets/icons/tv.png'),
  tvFlat: require('../../assets/icons/tvFlat.png'),
  tvOld: require('../../assets/icons/tvOld.png'),
  tvPlay: require('../../assets/icons/tvPlay.png'),
  user: require('../../assets/icons/user.png'),
  volume: require('../../assets/icons/volume.png'),
  x: require('../../assets/icons/x.png'),
};

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  /** The recording TV's red spot, drawn over the icon whatever its colour: [x, y, radius] on its 24x24 grid. */
  spot?: [number, number, number];
  /** Upside down (chevronDown as an up arrow). */
  flip?: boolean;
}

export function Icon({name, size = 24, color = Palette.textDim, spot, flip}: IconProps) {
  const k = size / 24;
  return (
    <View style={[{width: size, height: size}, flip && styles.flip]}>
      <Image source={ICONS[name]} style={{width: size, height: size, tintColor: color}} />
      {spot ? (
        <View
          style={[
            styles.spot,
            {
              left: (spot[0] - spot[2]) * k,
              top: (spot[1] - spot[2]) * k,
              width: spot[2] * 2 * k,
              height: spot[2] * 2 * k,
              borderRadius: spot[2] * k,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  spot: {position: 'absolute', backgroundColor: Palette.danger},
  flip: {transform: [{rotate: '180deg'}]},
});
