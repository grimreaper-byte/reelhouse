// The player's sound or subtitle delay, in a small panel over the film so it can be watched while it's set (the Android
// app's DelayPanel, ui/player/SyncControls.kt): the delay in words, the buttons to move it, Reset and Done. Back is Done.
// The subtitles' is at the top, clear of what it's moving.

import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {delayText, SOUND_STEPS, stepLabel, SUBTITLE_STEPS} from '../../player/logic';
import {Palette, Type} from '../theme';
import {CardButton} from './PlayerParts';

const KINDS = {
  sound: {
    title: 'Sound delay',
    steps: SOUND_STEPS,
    hint: "Sound before the mouths move? Make it later (+). After them? Earlier (−). It's kept for this film and this sound track. Reelhouse converts the film while it's set.",
  },
  subtitles: {
    title: 'Subtitle delay',
    steps: SUBTITLE_STEPS,
    hint: "Subtitles before the words? Make them later (+). After them? Earlier (−). It's kept for this film and these subtitles.",
  },
} as const;

export type DelayKind = keyof typeof KINDS;

export function DelayPanel({
  kind,
  ms,
  onChange,
  onDone,
}: {
  kind: DelayKind;
  ms: number;
  onChange: (ms: number) => void;
  onDone: () => void;
}) {
  useBack(
    () => {
      onDone();
      return true;
    },
    true,
    BACK_OVERLAY,
  );
  const {title, steps, hint} = KINDS[kind];
  const first = steps.find(s => s > 0);
  return (
    <View style={[styles.at, kind === 'subtitles' ? styles.top : styles.bottom]} pointerEvents="box-none">
      <View style={styles.panel}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.value}>{delayText(ms, kind)}</Text>
        <FocusGroup style={styles.buttons} hold={{left: true, right: true, up: true, down: true}}>
          {steps.map(step => (
            <CardButton key={step} label={stepLabel(step)} onPress={() => onChange(ms + step)} preferred={step === first} filled />
          ))}
          <View style={styles.gap} />
          <CardButton label="Reset" onPress={() => onChange(0)} />
          <CardButton label="Done" onPress={onDone} />
        </FocusGroup>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: {position: 'absolute', left: 0, right: 0, alignItems: 'center'},
  top: {top: 24},
  bottom: {bottom: 24},
  panel: {width: 520, padding: 16, borderRadius: 12, backgroundColor: 'rgba(25,28,32,0.95)'},
  title: {color: Palette.accent, fontSize: Type.small, fontWeight: '700'},
  value: {color: Palette.text, fontSize: Type.title, fontWeight: '600', marginTop: 6},
  buttons: {flexDirection: 'row', alignItems: 'center', marginTop: 10},
  gap: {flex: 1},
  hint: {color: Palette.textDim, fontSize: Type.small, marginTop: 10},
});
