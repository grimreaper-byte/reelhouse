// A labelled text box for the remote: the label above, the accent border while focused.

import React, {useState} from 'react';
import {StyleSheet, Text, TextInput, TextInputProps, View} from 'react-native';
import {Palette, Type} from '../theme';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  /** Takes the focus when the screen opens. */
  first?: boolean;
}

export function TextField({label, first, ...input}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, focused && styles.labelFocused]}>{label}</Text>
      <TextInput
        {...input}
        hasTVPreferredFocus={first}
        placeholderTextColor={Palette.textFaint}
        selectionColor={Palette.accent}
        onFocus={e => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={e => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[styles.input, focused && styles.inputFocused]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {width: '100%', marginBottom: 12},
  label: {color: Palette.textDim, fontSize: Type.small, marginBottom: 4},
  labelFocused: {color: Palette.accent},
  input: {
    height: 44,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: Palette.border,
    backgroundColor: Palette.elevated,
    color: Palette.text,
    fontSize: Type.body,
    paddingHorizontal: 12,
    paddingVertical: 0,
    textAlignVertical: 'center',
  },
  inputFocused: {borderColor: Palette.accent, backgroundColor: Palette.elevated2},
});
