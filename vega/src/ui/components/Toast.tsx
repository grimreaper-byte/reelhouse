// A short message at the bottom of the screen for a few seconds (the Android app's snackbar): something that
// couldn't be done, or isn't in this version yet.

import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Palette, Type} from '../theme';

const SHOW_MS = 3500;

type Show = (text: string) => void;

const ToastContext = createContext<Show>(() => {});

export function useToast(): Show {
  return useContext(ToastContext);
}

export function ToastHost({children}: {children: React.ReactNode}) {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((t: string) => {
    if (timer.current) clearTimeout(timer.current);
    setText(t);
    timer.current = setTimeout(() => setText(null), SHOW_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {text ? (
        <View pointerEvents="none" style={styles.wrap}>
          <View style={styles.toast}>
            <Text style={styles.text}>{text}</Text>
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  wrap: {position: 'absolute', left: 0, right: 0, bottom: 28, alignItems: 'center', zIndex: 100},
  toast: {
    backgroundColor: Palette.elevated3,
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    maxWidth: 640,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  text: {color: Palette.text, fontSize: Type.body},
});
