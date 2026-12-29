// Pieces both players use (the film player and the live player): round control buttons, a box's buttons, the error
// box with Try again, and the shading behind the bars.

import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {Palette, Type} from '../theme';
import {Icon, IconName} from './Icon';

/** Darkening behind a bar, in bands (no gradients here): strongest at the screen's edge. */
export function Shade({from}: {from: 'top' | 'bottom'}) {
  // Faint layers, each reaching a little further from the edge: their steps are too small to see.
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {SHADE_LAYERS.map(reach => (
        <View key={reach} style={[styles.band, {height: `${reach}%`}, from === 'top' ? {top: 0} : {bottom: 0}]} />
      ))}
    </View>
  );
}

const SHADE_LAYERS = [100, 92, 84, 76, 68, 60, 52, 44, 36, 28, 20, 12];

export function ControlButton({
  icon,
  label,
  onPress,
  preferred = false,
  big = false,
  text,
  focusable = true,
  nodeRef,
  onFocus,
  flip,
  dot,
  lit,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  preferred?: boolean;
  big?: boolean;
  text?: string;
  focusable?: boolean;
  nodeRef?: (node: View | null) => void;
  onFocus?: () => void;
  /** The icon upside down (chevronDown as an up arrow). */
  flip?: boolean;
  /** A coloured dot before the text instead of an icon (Live's red dot). */
  dot?: string;
  /** Outlined in the accent colour without the focus (behind live); the fill stays the focus's own. */
  lit?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const color = focused ? Palette.accentText : lit ? Palette.accent : Palette.text;
  return (
    <Pressable
      ref={nodeRef}
      focusable={focusable}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={preferred}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[
        styles.control,
        big && styles.controlBig,
        text ? styles.controlText : null,
        lit && styles.controlLit,
        focused && styles.controlFocused,
      ]}>
      {dot ? <View style={[styles.dot, {backgroundColor: focused ? Palette.accentText : lit ? Palette.accent : dot}]} /> : null}
      {icon ? <Icon name={icon} size={big ? 30 : 24} color={color} flip={flip} /> : null}
      {text ? <Text style={[styles.controlLabel, {color}]}>{text}</Text> : null}
    </Pressable>
  );
}

export function CardButton({
  label,
  icon,
  flip,
  iconOnly = false,
  onPress,
  preferred = false,
  filled = false,
}: {
  label: string;
  icon?: IconName;
  /** The icon upside down (chevronDown as an up arrow). */
  flip?: boolean;
  /** The icon says it all; the label is only read out. */
  iconOnly?: boolean;
  onPress: () => void;
  preferred?: boolean;
  filled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const color = focused ? Palette.accentText : Palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={preferred}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.cardButton, filled && styles.cardButtonFilled, focused && styles.controlFocused]}>
      {icon ? <Icon name={icon} size={iconOnly ? 24 : 18} color={color} flip={flip} /> : null}
      {iconOnly ? null : <Text style={[styles.cardButtonText, {color}]}>{label}</Text>}
    </Pressable>
  );
}

export function ErrorBox({
  title,
  text,
  onRetry,
  onBack,
  backLabel = 'Back',
}: {
  title?: string | null;
  text: string;
  onRetry: () => void;
  onBack: () => void;
  backLabel?: string;
}) {
  return (
    <View style={styles.center}>
      <View style={styles.errorBox}>
        {title ? <Text style={styles.errorTitle}>{title}</Text> : null}
        <Text style={styles.errorText}>{text}</Text>
        <FocusGroup style={styles.errorButtons} hold={{left: true, right: true, up: true, down: true}}>
          <CardButton label="Try again" onPress={onRetry} preferred filled />
          <CardButton label={backLabel} onPress={onBack} />
        </FocusGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  band: {position: 'absolute', left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.055)'},
  control: {
    height: 44,
    minWidth: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginRight: 10,
  },
  controlBig: {height: 56, minWidth: 56, borderRadius: 28},
  controlText: {paddingHorizontal: 14},
  controlFocused: {backgroundColor: Palette.accent},
  controlLit: {borderWidth: 2, borderColor: Palette.accent, backgroundColor: 'rgba(0,0,0,0.45)'},
  dot: {width: 8, height: 8, borderRadius: 4, marginRight: 2},
  controlLabel: {fontSize: Type.small, fontWeight: '600', marginLeft: 6},
  cardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 8,
    marginRight: 8,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  cardButtonFilled: {backgroundColor: Palette.elevated3, borderColor: Palette.elevated3},
  cardButtonText: {fontSize: Type.body, fontWeight: '600', marginLeft: 4},
  errorBox: {
    maxWidth: 460,
    padding: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(25,28,32,0.96)',
    alignItems: 'center',
  },
  errorTitle: {color: Palette.text, fontSize: Type.title, fontWeight: '700', marginBottom: 8, textAlign: 'center'},
  errorText: {color: Palette.text, fontSize: Type.body, textAlign: 'center', lineHeight: 22},
  errorButtons: {flexDirection: 'row', marginTop: 16},
});
