// A menu of choices over the screen (Sort, Genre): the focus stays in it, starting at the chosen one; OK picks, Back
// closes it. The Android app's DropdownMenu, sized for a TV.

import React, {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {Palette, Type} from '../theme';
import {Icon} from './Icon';

export interface Choice {
  key: string;
  label: string;
  /** Shown after the label, dimmer (a count). */
  detail?: string;
  /** What it does, on a line of its own under the label. */
  note?: string;
  checked?: boolean;
  /** A line above it (the sort direction after the sorts). */
  divider?: boolean;
}

export interface ChoiceMenuProps {
  title: string;
  choices: Choice[];
  /** Starts at the first line rather than the chosen one (a list of settings, not of choices). */
  fromTop?: boolean;
  onPick: (key: string) => void;
  onClose: () => void;
}

export function ChoiceMenu({title, choices, fromTop = false, onPick, onClose}: ChoiceMenuProps) {
  useBack(
    () => {
      onClose();
      return true;
    },
    true,
    BACK_OVERLAY,
  );
  const start = fromTop ? 0 : Math.max(0, choices.findIndex(c => c.checked));
  return (
    <View style={styles.scrim}>
      <View style={styles.panel}>
        <Text style={styles.title}>{title}</Text>
        <FocusGroup hold={{up: true, down: true, left: true, right: true}} style={styles.list}>
          <ScrollView showsVerticalScrollIndicator={false}>
            {choices.map((c, i) => (
              <ChoiceRow key={c.key} choice={c} first={i === start} onPress={() => onPick(c.key)} />
            ))}
          </ScrollView>
        </FocusGroup>
      </View>
    </View>
  );
}

function ChoiceRow({choice, first, onPress}: {choice: Choice; first: boolean; onPress: () => void}) {
  const [focused, setFocused] = useState(false);
  return (
    <>
      {choice.divider ? <View style={styles.divider} /> : null}
      <Pressable
        hasTVPreferredFocus={first}
        accessibilityRole="menuitem"
        accessibilityLabel={choice.label}
        accessibilityState={{checked: !!choice.checked}}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={onPress}
        style={[styles.row, !!choice.note && styles.rowWithNote, focused && styles.rowFocused]}>
        <View style={styles.text}>
          <Text style={[styles.label, focused && styles.labelFocused]} numberOfLines={1}>
            {choice.label}
            {choice.detail ? <Text style={[styles.detail, focused && styles.labelFocused]}> {choice.detail}</Text> : null}
          </Text>
          {choice.note ? (
            <Text style={[styles.detail, focused && styles.labelFocused]} numberOfLines={1}>
              {choice.note}
            </Text>
          ) : null}
        </View>
        {choice.checked ? <Icon name="check" size={18} color={focused ? Palette.accentText : Palette.accent} /> : null}
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  panel: {
    width: 340,
    maxHeight: 460,
    backgroundColor: Palette.elevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingVertical: 12,
  },
  title: {color: Palette.textDim, fontSize: Type.small, letterSpacing: 1, marginHorizontal: 20, marginBottom: 8},
  list: {flexShrink: 1},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    marginHorizontal: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  rowFocused: {backgroundColor: Palette.accent},
  rowWithNote: {height: 56},
  text: {flex: 1},
  label: {color: Palette.text, fontSize: Type.body},
  labelFocused: {color: Palette.accentText},
  detail: {color: Palette.textFaint, fontSize: Type.small},
  divider: {height: 1, backgroundColor: Palette.border, marginVertical: 6, marginHorizontal: 12},
});
