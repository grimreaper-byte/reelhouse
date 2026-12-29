// The player's sound or subtitle delay, in a small panel over the film so it can be watched while it's set (the Android
// app's DelayPanel, ui/player/SyncControls.kt): the delay in words, the buttons to move it, Reset and Done. Back is Done.
// The subtitles' is at the top, clear of what it's moving. The volume and its amplification have the same panel.

import {useTVEventHandler} from '@amazon-devices/react-native-kepler';
import React, {useRef} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {delayText, SOUND_STEPS, stepLabel, SUBTITLE_STEPS} from '../../player/logic';
import {MenuChoice} from '../../player/PlayerController';
import {BOOST_STEPS, boostLabel, LEVEL_STEPS, levelLabel, VolumeSettings} from '../../player/volume';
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
  const {title, steps, hint} = KINDS[kind];
  return (
    <StepPanel
      title={title}
      value={delayText(ms, kind)}
      steps={steps}
      hint={hint}
      top={kind === 'subtitles'}
      onStep={step => onChange(ms + step)}
      onReset={() => onChange(0)}
      onDone={onDone}
    />
  );
}

/** The player's own volume, by arrows on the screen or the remote's own Up and Down. */
export function LevelPanel({
  level,
  muted,
  onChange,
  onDone,
}: {
  level: number;
  muted: boolean;
  onChange: (level: number) => void;
  onDone: () => void;
}) {
  return (
    <StepPanel
      title="Volume"
      value={levelLabel(level, muted)}
      steps={LEVEL_STEPS}
      arrows
      hint="Reelhouse's own volume on this TV, which your phone's remote sets too. It's remembered for everything played here."
      onStep={step => onChange(level + step)}
      onReset={() => onChange(100)}
      onDone={onDone}
    />
  );
}

/** Everything played on this device louder. */
export function BoostPanel({
  volume,
  onChange,
  onDone,
}: {
  volume: VolumeSettings;
  onChange: (v: VolumeSettings) => void;
  onDone: () => void;
}) {
  return (
    <StepPanel
      title="Volume amplification"
      value={boostLabel(volume.boostDb)}
      steps={BOOST_STEPS}
      hint="Makes everything played on this device louder. Sound that's already loud is held back, so it can't distort. Reelhouse converts the sound for it, so a change takes a moment."
      onStep={step => onChange({...volume, boostDb: volume.boostDb + step})}
      onReset={() => onChange({...volume, boostDb: 0})}
      onDone={onDone}
    />
  );
}

function StepPanel({
  title,
  value,
  steps,
  hint,
  arrows = false,
  top = false,
  onStep,
  onReset,
  onDone,
}: {
  title: string;
  value: string;
  steps: readonly number[];
  hint: string;
  /** The two steps as down and up arrows, which the remote's Up and Down press too. */
  arrows?: boolean;
  top?: boolean;
  onStep: (step: number) => void;
  onReset: () => void;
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
  const first = steps.find(s => s > 0);
  const keys = useRef<(type: string, released: boolean) => void>(() => {});
  keys.current = (type, released) => {
    if (!arrows || released) return;
    if (type === 'up') onStep(steps[steps.length - 1]);
    if (type === 'down') onStep(steps[0]);
  };
  useTVEventHandler(evt => {
    keys.current(evt.eventType, evt.eventKeyAction != null && evt.eventKeyAction !== 0);
  });
  return (
    <View style={[styles.at, top ? styles.top : styles.bottom]} pointerEvents="box-none">
      <View style={styles.panel}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.value}>{value}</Text>
        <FocusGroup style={styles.buttons} hold={{left: true, right: true, up: true, down: true}}>
          {steps.map(step => (
            <CardButton
              key={step}
              label={arrows ? `${title} ${step > 0 ? 'up' : 'down'}` : stepLabel(step)}
              icon={arrows ? 'chevronDown' : undefined}
              flip={step > 0}
              iconOnly={arrows}
              onPress={() => onStep(step)}
              preferred={step === first}
              filled
            />
          ))}
          <View style={styles.gap} />
          <CardButton label="Reset" onPress={onReset} />
          <CardButton label="Done" onPress={onDone} />
        </FocusGroup>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </View>
  );
}

/** The player's own volume in its settings menu. */
export function levelChoice(level: number, muted: boolean, openLevel: () => void): MenuChoice {
  return {key: 'level', label: 'Volume', detail: levelLabel(level, muted), pick: openLevel};
}

/** The volume settings in a player's settings menu. */
export function volumeChoices(volume: VolumeSettings, onChange: (v: VolumeSettings) => void, openBoost: () => void): MenuChoice[] {
  return [
    {
      key: 'normalise',
      label: 'Volume normalisation',
      note: 'Quiet speech louder, loud scenes quieter',
      checked: volume.normalise,
      pick: () => onChange({...volume, normalise: !volume.normalise}),
    },
    {key: 'boost', label: 'Volume amplification', detail: boostLabel(volume.boostDb), pick: openBoost},
  ];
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
