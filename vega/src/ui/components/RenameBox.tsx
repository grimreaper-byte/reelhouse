// Renaming this TV (Settings): a box over the screen with the name to type over, Cancel and Rename. Two sticks of
// the same model sign in as "Amazon AFTCA002" and "Amazon AFTCA002 (2)"; "Living room" and "Bedroom" tell them
// apart on the phone's remote. The focus stays in the box, starting on the name (OK there brings up the keyboard);
// Back is Cancel. Reelhouse's refusal (another app has that name) shows in the box, which stays open.

import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {errorText} from '../../api/http';
import {cleanDeviceName, DEVICE_NAME_MAX, nameProblem} from '../../deviceName';
import {FocusGroup} from '../../focus/FocusGroup';
import {BACK_OVERLAY, useBack} from '../../focus/useBack';
import {Palette, Type} from '../theme';
import {CardButton} from './PlayerParts';
import {TextField} from './TextField';

export function RenameBox({
  name,
  onSave,
  onClose,
}: {
  name: string;
  /** Sends the cleaned name; a throw is shown in the box. */
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useBack(
    () => {
      if (!busy) onClose();
      return true;
    },
    true,
    BACK_OVERLAY,
  );

  const save = async () => {
    if (busy) return;
    const wrong = nameProblem(text);
    if (wrong) return setProblem(wrong);
    const clean = cleanDeviceName(text);
    if (clean === name) return onClose();
    setBusy(true);
    try {
      await onSave(clean);
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  };

  return (
    <View style={styles.scrim}>
      <View style={styles.box}>
        <Text style={styles.title}>Rename this TV</Text>
        <Text style={styles.text}>
          The name your phone's remote, Activity and Your account → Apps and devices show for it. Each of your apps needs
          a name of its own.
        </Text>
        <FocusGroup style={styles.form} hold={{left: true, right: true, up: true, down: true}}>
          <TextField
            label="Name"
            value={text}
            onChangeText={t => {
              setText(t);
              setProblem(null);
            }}
            maxLength={DEVICE_NAME_MAX}
            editable={!busy}
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={save}
            first
          />
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          <View style={styles.buttons}>
            <CardButton label="Cancel" onPress={onClose} />
            <CardButton label={busy ? 'Renaming…' : 'Rename'} onPress={save} filled />
          </View>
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
    padding: 22,
    borderRadius: 12,
    backgroundColor: Palette.elevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  title: {color: Palette.text, fontSize: Type.title, fontWeight: '700'},
  text: {color: Palette.textDim, fontSize: Type.body, lineHeight: 21, marginTop: 8},
  form: {marginTop: 16},
  problem: {color: Palette.warn, fontSize: Type.body, marginBottom: 6},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', marginTop: 6},
});
