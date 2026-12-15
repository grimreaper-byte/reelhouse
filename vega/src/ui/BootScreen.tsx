// The boot screen over the app while it starts, as in the Android app (ui/BootScreen.kt): the reel with
// "Reelhouse" under it for 2 seconds, then it fades into the app, which loads underneath meanwhile.

import React, {useEffect, useRef, useState} from 'react';
import {Animated, Image, StyleSheet, Text} from 'react-native';
import {Palette} from './theme';

export const BOOT_SHOWN_MS = 2000;

export function BootScreen({onGone}: {onGone?: () => void}) {
  const [gone, setGone] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const name = useRef(new Animated.Value(0)).current;
  const whenGone = useRef(onGone);
  whenGone.current = onGone;
  useEffect(() => {
    Animated.timing(name, {toValue: 1, duration: 400, useNativeDriver: true}).start();
    const t = setTimeout(() => {
      Animated.timing(opacity, {toValue: 0, duration: 350, useNativeDriver: true}).start(() => {
        setGone(true);
        whenGone.current?.();
      });
    }, BOOT_SHOWN_MS);
    return () => clearTimeout(t);
  }, [opacity, name]);
  if (gone) return null;
  return (
    <Animated.View style={[styles.cover, {opacity}]} pointerEvents="none" accessibilityLabel="Reelhouse">
      <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="contain" />
      <Animated.View style={{opacity: name}}>
        <Text style={styles.name}>Reelhouse</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Palette.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
  logo: {width: 204, height: 152},
  name: {color: Palette.text, fontSize: 40, fontWeight: '700', letterSpacing: -0.8, marginTop: 20},
});
