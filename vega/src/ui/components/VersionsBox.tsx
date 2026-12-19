// A film's copies (SD and HD, say), best first: play or resume any of them (the Android app's VersionsDialog). The focus
// stays in it, starting at the first; Back closes it.

import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {Version} from '../../api/types';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {formatPosition, versionDetails} from '../format';
import {Palette, Type} from '../theme';
import {CardButton} from './PlayerParts';

export function VersionsBox({
  versions,
  resume,
  onPlay,
  onClose,
}: {
  versions: Version[];
  /** Where the film was left (seconds), or 0. */
  resume: number;
  onPlay: (id: number, from: number) => void;
  onClose: () => void;
}) {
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
        <Text style={styles.title}>Play version</Text>
        <FocusGroup style={styles.list} hold={{left: true, right: true, up: true, down: true}}>
          <ScrollView showsVerticalScrollIndicator={false}>
            {versions.map((v, i) => (
              <View key={v.id} style={styles.version}>
                <View style={styles.head}>
                  <Text style={styles.label}>{v.label}</Text>
                  {i === 0 ? <Text style={styles.note}>Plays by default</Text> : null}
                </View>
                <Text style={styles.details}>{versionDetails(v)}</Text>
                <View style={styles.buttons}>
                  {resume > 0 ? (
                    <>
                      <CardButton
                        label={`Resume from ${formatPosition(resume)}`}
                        onPress={() => onPlay(v.id, resume)}
                        preferred={i === 0}
                        filled
                      />
                      <CardButton label="From the start" onPress={() => onPlay(v.id, 0)} />
                    </>
                  ) : (
                    <CardButton label="Play" icon="play" onPress={() => onPlay(v.id, 0)} preferred={i === 0} filled />
                  )}
                </View>
              </View>
            ))}
            <View style={styles.buttons}>
              <CardButton label="Close" onPress={onClose} />
            </View>
          </ScrollView>
        </FocusGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  box: {
    width: 560,
    maxHeight: 460,
    padding: 22,
    borderRadius: 12,
    backgroundColor: Palette.elevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  title: {color: Palette.text, fontSize: Type.title, fontWeight: '700'},
  list: {flexShrink: 1},
  version: {marginTop: 16},
  head: {flexDirection: 'row', alignItems: 'center'},
  label: {color: Palette.text, fontSize: Type.body, fontWeight: '700'},
  note: {color: Palette.accent, fontSize: Type.small, marginLeft: 10},
  details: {color: Palette.textDim, fontSize: Type.small, marginTop: 4},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', marginTop: 8},
});
