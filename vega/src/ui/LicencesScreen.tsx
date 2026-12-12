// Settings → Open-source licences (the Android app's ui/settings/LicencesScreen.kt): Reelhouse's own licence first,
// then each open-source project built into the app; OK on one shows its licence.

import React, {useCallback, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {AMAZON_NOTE, mitLicence, OPEN_SOURCE, OpenSourceProject, REELHOUSE} from '../about/licences';
import {FocusGroup} from '../focus/FocusGroup';
import {useFocusKey, useScreen} from '../focus/screenFocus';
import {BACK_OVERLAY, useBack} from '../focus/useBack';
import {CardButton} from './components/PlayerParts';
import {Palette, Type} from './theme';

export function LicencesScreen() {
  const screen = useScreen();
  const [open, setOpen] = useState<OpenSourceProject | null>(null);
  const close = useCallback(() => {
    const was = open;
    setOpen(null);
    if (was) setTimeout(() => screen?.memory.focusKey(`lib-${was.name}`), 0);
  }, [open, screen]);
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.heading}>Open-source licences</Text>
        <FocusGroup>
          <ProjectRow project={REELHOUSE} first onPress={() => setOpen(REELHOUSE)} />
          <Text style={styles.label}>BUILT INTO THE APP</Text>
          {OPEN_SOURCE.map(p => (
            <ProjectRow key={p.name} project={p} onPress={() => setOpen(p)} />
          ))}
        </FocusGroup>
        <Text style={styles.note}>{AMAZON_NOTE}</Text>
      </ScrollView>
      {open ? <LicenceBox project={open} onClose={close} /> : null}
    </View>
  );
}

function ProjectRow({project, first = false, onPress}: {project: OpenSourceProject; first?: boolean; onPress: () => void}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`lib-${project.name}`, first);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="button"
      accessibilityLabel={`${project.name}, ${project.licence}`}
      hasTVPreferredFocus={key.preferred}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.row, focused && styles.rowFocused]}>
      <View style={styles.rowText}>
        <Text style={[styles.name, focused && styles.focusedText]}>{project.name}</Text>
        <Text style={[styles.copyright, focused && styles.focusedText]} numberOfLines={1}>
          {project.copyright}
        </Text>
      </View>
      <Text style={[styles.licence, focused && styles.focusedText]}>{project.licence}</Text>
    </Pressable>
  );
}

function LicenceBox({project, onClose}: {project: OpenSourceProject; onClose: () => void}) {
  useBack(
    () => {
      onClose();
      return true;
    },
    true,
    BACK_OVERLAY,
  );
  return (
    <View style={styles.scrim}>
      <View style={styles.box}>
        <Text style={styles.boxTitle}>{project.name}</Text>
        {project.note ? <Text style={styles.boxNote}>{project.note}</Text> : null}
        <Text style={styles.boxLicence}>
          {project.licence} · {project.url}
        </Text>
        <Text style={styles.boxText}>{mitLicence(project.copyright)}</Text>
        <FocusGroup style={styles.boxButtons} hold={{left: true, right: true, up: true, down: true}}>
          <CardButton label="Close" onPress={onClose} preferred filled />
        </FocusGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  content: {paddingHorizontal: 32, paddingTop: 24, paddingBottom: 48, maxWidth: 720},
  heading: {color: Palette.text, fontSize: 26, fontWeight: '600', marginBottom: 16},
  label: {color: Palette.textFaint, fontSize: 12, letterSpacing: 1, marginTop: 20, marginBottom: 6},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginVertical: 2,
    borderRadius: 8,
    backgroundColor: Palette.elevated,
  },
  rowFocused: {backgroundColor: Palette.accent},
  rowText: {flex: 1, marginRight: 16},
  name: {color: Palette.text, fontSize: Type.body, fontWeight: '600'},
  copyright: {color: Palette.textDim, fontSize: Type.small, marginTop: 2},
  licence: {color: Palette.accent, fontSize: Type.small, fontWeight: '600'},
  focusedText: {color: Palette.accentText},
  note: {color: Palette.textFaint, fontSize: Type.small, lineHeight: 18, marginTop: 18},
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  box: {
    width: 720,
    padding: 22,
    borderRadius: 12,
    backgroundColor: Palette.elevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  boxTitle: {color: Palette.text, fontSize: Type.title, fontWeight: '700'},
  boxNote: {color: Palette.textDim, fontSize: Type.small, marginTop: 4},
  boxLicence: {color: Palette.accent, fontSize: Type.small, fontWeight: '600', marginTop: 8},
  boxText: {color: Palette.textDim, fontSize: 11, lineHeight: 15, marginTop: 10},
  boxButtons: {flexDirection: 'row', marginTop: 16},
});
