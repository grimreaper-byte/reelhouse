// What's typed in a text box, for the remote. Vega opens its keyboard as soon as a TextInput has the focus, so moving
// past one would open it each time. So the remote's focus goes to a plain box showing the text, and only OK puts a
// TextInput (and with it the keyboard) there. Typing ends when the keyboard goes (Done, Next, Previous, Search or
// Back); the plain box then has the focus again, or the next one is typed in.

import {FocusManager} from '@amazon-devices/react-native-kepler';
import React, {RefObject, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {
  findNodeHandle,
  Keyboard,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import {Palette} from '../theme';
import {keyboardOptions, shownText} from '../typing';

/** What another box's Next needs: open this one's keyboard. */
export interface TypeBoxHandle {
  open(): void;
}

export interface TypeBoxProps extends Omit<TextInputProps, 'style' | 'onFocus' | 'onBlur' | 'onSubmitEditing'> {
  /** What the box is for: the keyboard's title, and what a screen reader says. */
  label: string;
  value: string;
  handle?: RefObject<TypeBoxHandle | null>;
  /** The box the keyboard's Next goes to. */
  next?: RefObject<TypeBoxHandle | null>;
  /** Done (or Search) was pressed on the keyboard. */
  onDone?: () => void;
  /** Has the focus, or is being typed in. */
  onActive?: (active: boolean) => void;
  onFocus?: () => void;
  boxRef?: (node: View | null) => void;
  boxStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export function TypeBox({
  label,
  value,
  handle,
  next,
  onDone,
  onActive,
  onFocus,
  boxRef,
  boxStyle,
  textStyle,
  hasTVPreferredFocus,
  editable = true,
  placeholder,
  secureTextEntry,
  returnKeyType,
  ...input
}: TypeBoxProps) {
  const [typing, setTyping] = useState(false);
  const [focused, setFocused] = useState(false);
  const box = useRef<View | null>(null);

  const setBox = useCallback(
    (node: View | null) => {
      box.current = node;
      boxRef?.(node);
    },
    [boxRef],
  );

  const open = useCallback(() => {
    if (editable) setTyping(true);
  }, [editable]);
  useImperativeHandle(handle, () => ({open}), [open]);

  /** Typing is over; the box itself takes the focus back, unless it goes to the next one. */
  const close = useCallback((refocus: boolean) => {
    setTyping(false);
    setFocused(refocus); // the TextInput goes away before it can say it lost the focus
    if (!refocus) return;
    const tag = findNodeHandle(box.current);
    if (tag != null) FocusManager.focus(tag);
  }, []);

  useEffect(() => {
    if (!typing) return;
    const hidden = Keyboard.addListener('keyboardDidHide', () => close(true));
    return () => hidden.remove();
  }, [typing, close]);

  const active = focused || typing;
  const told = useRef(onActive);
  told.current = onActive;
  useEffect(() => told.current?.(active), [active]);

  return (
    <Pressable
      ref={setBox}
      accessibilityRole="button"
      accessibilityLabel={secureTextEntry || !value ? label : `${label}, ${value}`}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={open}
      style={boxStyle}>
      {typing ? (
        <TextInput
          {...input}
          {...({auxOptions: keyboardOptions(label)} as TextInputProps)}
          accessibilityLabel={label}
          value={value}
          placeholder={placeholder}
          placeholderTextColor={Palette.textFaint}
          selectionColor={Palette.accent}
          secureTextEntry={secureTextEntry}
          returnKeyType={next ? 'next' : returnKeyType ?? 'done'}
          submitBehavior="submit"
          autoFocus
          onSubmitEditing={() => {
            if (next?.current) {
              close(false);
              next.current.open();
            } else {
              close(true);
              onDone?.();
            }
          }}
          style={[styles.text, textStyle]}
        />
      ) : (
        <Text numberOfLines={1} style={[styles.text, textStyle, !value && styles.placeholder]}>
          {shownText(value, placeholder, secureTextEntry)}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  text: {color: Palette.text, paddingHorizontal: 0, paddingVertical: 0},
  placeholder: {color: Palette.textFaint},
});
