// A chip: a filter that's on or off (All, Unwatched…), or one that opens a menu (Genre ▾, Sort ▾), as the Android
// app's FilterChips.

import React, {useCallback, useState} from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {useFocusKey} from '../../focus/screenFocus';
import {Palette, Type} from '../theme';
import {Icon} from './Icon';

export interface ChipProps {
  label: string;
  selected?: boolean;
  /** Opens a menu: a ▾ after the label. */
  menu?: boolean;
  onPress: () => void;
  focusKey?: string;
  first?: boolean;
  onFocus?: () => void;
  /** The chip's view (a focus group's entry point). */
  nodeRef?: (node: React.ElementRef<typeof Pressable> | null) => void;
}

export function Chip({label, selected, menu, onPress, focusKey, first, onFocus, nodeRef}: ChipProps) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey, first);
  const keyRef = key.ref;
  const ref = useCallback(
    (node: React.ElementRef<typeof Pressable> | null) => {
      keyRef(node);
      nodeRef?.(node);
    },
    [keyRef, nodeRef],
  );
  const color = focused ? Palette.accentText : selected ? Palette.accent : Palette.textDim;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{selected}}
      hasTVPreferredFocus={key.preferred}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.chip, selected && styles.selected, focused && styles.focused]}>
      {selected && !menu ? <Icon name="check" size={16} color={color} /> : null}
      <Text style={[styles.label, {color}, selected && !menu && styles.afterIcon]} numberOfLines={1}>
        {label}
      </Text>
      {menu ? <Icon name="chevronDown" size={16} color={color} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 12,
    marginRight: 8,
  },
  selected: {borderColor: Palette.accent, backgroundColor: 'rgba(229,160,13,0.12)'},
  focused: {backgroundColor: Palette.accent, borderColor: Palette.accent},
  label: {fontSize: Type.small + 1, fontWeight: '600', marginRight: 2},
  afterIcon: {marginLeft: 6},
});
