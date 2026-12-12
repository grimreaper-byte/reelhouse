// A QR code drawn with plain views, black on white with its quiet zone (the rows come from the Go library:
// src/pairing/handoff.ts). Each module is a whole number of screen pixels, so phones read it easily off a TV.

import React from 'react';
import {PixelRatio, StyleSheet, View} from 'react-native';
import {modulePixels, QUIET_ZONE, qrRuns} from '../qrRuns';

export function QrCode({rows, maxSize, label}: {rows: string[]; maxSize: number; label: string}) {
  const ratio = PixelRatio.get();
  const cell = modulePixels(rows.length, Math.floor(maxSize * ratio)) / ratio;
  return (
    <View
      style={[styles.box, {padding: QUIET_ZONE * cell}]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}>
      {rows.map((row, y) => (
        <View key={y} style={[styles.row, {height: cell}]}>
          {qrRuns(row).map((run, x) => (
            <View
              key={x}
              style={{width: run.length * cell, height: cell, backgroundColor: run.dark ? '#000000' : '#FFFFFF'}}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {backgroundColor: '#FFFFFF', borderRadius: 4, alignSelf: 'center'},
  row: {flexDirection: 'row'},
});
