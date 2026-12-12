// A question over the screen with two answers (cancel a series recording, sign out): the focus stays in it, starting
// on the safe answer; Back is the safe answer too. Vega leaves the focus nowhere when it closes: the caller puts it
// back (screen memory's focusKey).

import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {Palette, Type} from '../theme';
import {CardButton} from './PlayerParts';

export function ConfirmBox({
  title,
  text,
  yes,
  no,
  onYes,
  onNo,
}: {
  title: string;
  text: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
}) {
  useBack(
    () => {
      onNo();
      return true;
    },
    true,
    BACK_OVERLAY,
  );
  return (
    <View style={styles.scrim}>
      <View style={styles.box}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
        <FocusGroup style={styles.buttons} hold={{left: true, right: true, up: true, down: true}}>
          <CardButton label={no} onPress={onNo} preferred filled />
          <CardButton label={yes} onPress={onYes} />
        </FocusGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  box: {
    width: 560,
    padding: 22,
    borderRadius: 12,
    backgroundColor: Palette.elevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  title: {color: Palette.text, fontSize: Type.title, fontWeight: '700'},
  text: {color: Palette.textDim, fontSize: Type.body, lineHeight: 21, marginTop: 8},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', marginTop: 18},
});
