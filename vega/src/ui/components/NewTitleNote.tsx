// A film or episode was just added (events/newTitles.ts): a note in the top right corner for a few seconds, over the
// page or the player, laid out as the Android app's (ui/NewTitleNote.kt). It never takes the focus.

import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Animated, StyleSheet, Text, View} from 'react-native';
import {NewTitle} from '../../events/newTitles';
import {useServices} from '../../services';
import {Palette, Type} from '../theme';
import {Icon} from './Icon';
import {RemoteImage} from './RemoteImage';

const SLIDE_MS = 250;

/** `overPlayer`: in the corner itself; on a page, under the row its own buttons are in. */
export function NewTitleNote({overPlayer}: {overPlayer: boolean}) {
  const {newTitles} = useServices();
  const note = useSyncExternalStore(newTitles.showing.subscribe, newTitles.showing.get);
  // The one drawn stays until it has slid away; then the next one (if there is one) slides in.
  const [drawn, setDrawn] = useState<NewTitle | null>(null);
  const latest = useRef(note);
  latest.current = note;
  const there = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (note === drawn) return;
    if (!drawn) {
      setDrawn(note);
      return;
    }
    const out = Animated.timing(there, {toValue: 0, duration: SLIDE_MS, useNativeDriver: true});
    out.start(() => setDrawn(latest.current));
    return () => out.stop();
  }, [note, drawn, there]);
  useEffect(() => {
    if (!drawn) return;
    there.setValue(0);
    Animated.timing(there, {toValue: 1, duration: SLIDE_MS, useNativeDriver: true}).start();
  }, [drawn, there]);
  if (!drawn) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessible
      accessibilityLabel={[drawn.heading, drawn.title, drawn.text].filter(Boolean).join(', ')}
      style={[
        styles.note,
        overPlayer ? styles.corner : styles.underBar,
        {opacity: there, transform: [{translateX: there.interpolate({inputRange: [0, 1], outputRange: [48, 0]})}]},
      ]}>
      <View style={styles.edge} />
      {drawn.image ? (
        <RemoteImage path={drawn.image} width={44} style={styles.picture} placeholder={Palette.elevated3} />
      ) : (
        <View style={[styles.picture, styles.none]}>
          <Icon name="film" size={22} color={Palette.textFaint} />
        </View>
      )}
      <View style={styles.words}>
        <Text style={styles.heading} numberOfLines={1}>
          {drawn.heading}
        </Text>
        <Text style={styles.title} numberOfLines={1}>
          {drawn.title}
        </Text>
        {drawn.text ? (
          <Text style={styles.text} numberOfLines={1}>
            {drawn.text}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  note: {
    position: 'absolute',
    right: 24,
    zIndex: 90,
    maxWidth: 340,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.elevated2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
  },
  corner: {top: 24},
  underBar: {top: 68},
  edge: {width: 3, alignSelf: 'stretch', backgroundColor: Palette.accent},
  picture: {width: 44, height: 66, margin: 10, borderRadius: 4, backgroundColor: Palette.elevated3},
  none: {alignItems: 'center', justifyContent: 'center'},
  words: {flexShrink: 1, paddingVertical: 10, paddingRight: 18},
  heading: {color: Palette.accent, fontSize: 12, fontWeight: '600'},
  title: {color: Palette.text, fontSize: 16, fontWeight: '600', marginTop: 1},
  text: {color: Palette.textDim, fontSize: Type.small + 1, marginTop: 1},
});
