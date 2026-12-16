// The box at the top of a screen for looking something up (Search, Requests): the screen's focus starts on it, and OK
// brings up the keyboard (TypeBox).

import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useFocusKey} from '../../focus/screenFocus';
import {Palette, Type} from '../theme';
import {EDGE} from './Common';
import {Icon} from './Icon';
import {TypeBox} from './TypeBox';

/** The box's focus key. */
export const SEARCH_BOX = 'search-box';

export interface SearchBoxProps {
  /** What it's for: the keyboard's title, and what a screen reader says. */
  label: string;
  placeholder: string;
  value: string;
  onChange: (s: string) => void;
  /** Has the focus, or is being typed in. */
  onActive?: (active: boolean) => void;
}

export function SearchBox({label, placeholder, value, onChange, onActive}: SearchBoxProps) {
  const [active, setActive] = useState(false);
  const key = useFocusKey(SEARCH_BOX, true);
  return (
    <View style={[styles.box, active && styles.boxFocused]}>
      <Icon name="search" size={22} color={active ? Palette.accent : Palette.textDim} />
      <TypeBox
        label={label}
        boxRef={key.ref}
        hasTVPreferredFocus={key.preferred}
        onFocus={key.onFocus}
        onActive={a => {
          setActive(a);
          onActive?.(a);
        }}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        boxStyle={styles.input}
        textStyle={styles.inputText}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    marginHorizontal: EDGE,
    marginTop: 14,
    marginBottom: 4,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Palette.border,
    backgroundColor: Palette.elevated,
  },
  boxFocused: {borderColor: Palette.accent, backgroundColor: Palette.elevated2},
  input: {flex: 1, alignSelf: 'stretch', justifyContent: 'center', marginLeft: 10},
  inputText: {fontSize: Type.body + 2},
});
