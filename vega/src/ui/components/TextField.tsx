// A labelled text box for the remote: the label above, the accent border while focused. OK opens the keyboard
// (TypeBox.tsx).

import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Palette, Type} from '../theme';
import {TypeBox, TypeBoxProps} from './TypeBox';

export interface TextFieldProps
  extends Omit<TypeBoxProps, 'onActive' | 'boxRef' | 'boxStyle' | 'textStyle' | 'hasTVPreferredFocus'> {
  /** Takes the focus when the screen opens. */
  first?: boolean;
}

export function TextField({label, first, ...input}: TextFieldProps) {
  const [active, setActive] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
      <TypeBox
        {...input}
        label={label}
        hasTVPreferredFocus={first}
        onActive={setActive}
        boxStyle={[styles.box, active && styles.boxActive]}
        textStyle={styles.text}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {width: '100%', marginBottom: 12},
  label: {color: Palette.textDim, fontSize: Type.small, marginBottom: 4},
  labelActive: {color: Palette.accent},
  box: {
    height: 44,
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 2,
    borderColor: Palette.border,
    backgroundColor: Palette.elevated,
    paddingHorizontal: 12,
  },
  boxActive: {borderColor: Palette.accent, backgroundColor: Palette.elevated2},
  text: {fontSize: Type.body},
});
