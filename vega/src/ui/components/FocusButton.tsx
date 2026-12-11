// A button for the remote: filled (the main action), outlined, or plain text, with an icon if wanted. Focus shows as
// the accent colour, as in the Android TV app.

import React, {useState} from 'react';
import {Pressable, StyleProp, StyleSheet, Text, ViewStyle} from 'react-native';
import {useFocusKey} from '../../focus/screenFocus';
import {Palette, Type} from '../theme';
import {Icon, IconName} from './Icon';

export interface FocusButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'outlined' | 'text';
  icon?: IconName;
  /** Takes the focus when the screen opens (until something on it has had the focus). */
  first?: boolean;
  /** Known by this on its screen, so the focus comes back to it. */
  focusKey?: string;
  onFocus?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function FocusButton({label, onPress, variant = 'filled', icon, first, focusKey, onFocus, disabled, style}: FocusButtonProps) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey, first);
  const filled = variant === 'filled';
  const color = focused ? (filled ? Palette.accentText : Palette.text) : variant === 'text' ? Palette.textDim : Palette.text;
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={key.preferred}
      focusable={!disabled}
      disabled={disabled}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[
        styles.base,
        filled && styles.filled,
        variant === 'outlined' && styles.outlined,
        variant === 'text' && styles.text,
        focused && !filled && styles.focusedOther,
        focused && filled && styles.focusedFilled,
        disabled && styles.disabled,
        style,
      ]}>
      {icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Text style={[styles.label, icon && styles.withIcon, variant === 'text' && styles.textLabel, {color}]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  filled: {backgroundColor: Palette.elevated3},
  outlined: {borderColor: Palette.border},
  text: {minHeight: 36},
  focusedFilled: {backgroundColor: Palette.accent, transform: [{scale: 1.03}]},
  focusedOther: {borderColor: Palette.accent, backgroundColor: Palette.elevated2},
  disabled: {opacity: 0.45},
  label: {fontSize: Type.body, fontWeight: '600'},
  withIcon: {marginLeft: 8},
  textLabel: {fontWeight: '500'},
});
