// A round button with an icon (or something else, e.g. your picture) for top bars: the accent colour when it has the
// focus.

import React, {useState} from 'react';
import {Pressable, StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import {useFocusKey} from '../../focus/screenFocus';
import {Palette} from '../theme';
import {Icon, IconName} from './Icon';

export interface IconButtonProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** Drawn instead of an icon, given whether the button has the focus. */
  children?: (focused: boolean) => React.ReactNode;
  focusKey?: string;
  first?: boolean;
  onFocus?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Given the button's view (e.g. for a FocusGroup's entry). */
  nodeRef?: (node: View | null) => void;
}

export function IconButton({label, onPress, icon, children, focusKey, first, onFocus, style, nodeRef}: IconButtonProps) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey, first);
  return (
    <Pressable
      ref={node => {
        key.ref(node);
        nodeRef?.(node);
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={key.preferred}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.button, focused && styles.focused, style]}>
      {children ? children(focused) : icon ? <Icon name={icon} size={22} color={focused ? Palette.accentText : Palette.text} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  focused: {backgroundColor: Palette.accent, borderColor: Palette.accent},
});
