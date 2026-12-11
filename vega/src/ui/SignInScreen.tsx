// Pairing this TV with Reelhouse (android/.../ui/pair/PairScreen.kt, the TV's ways): a code made in Reelhouse on
// a computer or phone, typed in with Reelhouse's address, or a username and password. No QR code (no camera) and
// no "pair from your phone" (a Vega app can't listen for the phone).

import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useBack} from '../focus/useBack';
import {cleanCode, codeReady, PairingError} from '../pairing/pairer';
import {ServerProfile} from '../store/profileStore';
import {useServices} from '../services';
import {FocusButton} from './components/FocusButton';
import {TextField} from './components/TextField';
import {FORM_WIDTH, Palette, Type} from './theme';

type Mode = 'choose' | 'code' | 'password';

export function SignInScreen() {
  const services = useServices();
  const [mode, setMode] = useState<Mode>('choose');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState(() => services.notice.text);
  // One address for both forms, so a mistyped code doesn't mean typing the address again.
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    services.notice.text = null; // shown once
  }, [services]);

  const show = (m: Mode) => {
    setError(null);
    setMode(m);
  };

  useBack(() => {
    if (busy || mode === 'choose') return busy !== null; // while busy, Back waits; on the first screen it leaves
    show('choose');
    return true;
  });

  const run = async (message: string, work: () => Promise<ServerProfile>) => {
    if (busy) return;
    setBusy(message);
    setError(null);
    try {
      const profile = await work();
      await services.store.save(profile); // the app switches to Home on its own
    } catch (e) {
      setError(e instanceof PairingError ? e.message : `Pairing failed: ${e instanceof Error ? e.message : String(e)}`);
      setBusy(null);
    }
  };

  const pair = () => run('Pairing with Reelhouse…', () => services.pairer().pairWithCode(address, code));
  const signIn = () =>
    run('Signing in…', () => services.pairer().signIn(address, username, password));

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.column}>
        <View style={styles.brand}>
          <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="contain" />
          <Text style={styles.title}>Reelhouse</Text>
        </View>
        <Text style={styles.subtitle}>Pair this TV with your Reelhouse</Text>
        {notice ? (
          <View style={styles.notice}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}
        {mode === 'choose' ? (
          <>
            <Text style={styles.dim}>
              In Reelhouse on a computer or phone, open Your account → Apps and devices → Pair the Reelhouse app. Then
              type Reelhouse's address and the code shown under the QR code.
            </Text>
            <FocusButton label="Type the code" first onPress={() => show('code')} style={styles.wide} />
            <FocusButton label="Sign in with a password instead" variant="text" onPress={() => show('password')} />
          </>
        ) : mode === 'code' ? (
          <>
            <Text style={styles.dim}>
              On the same network as Reelhouse, type its address and the code shown under the QR code.
            </Text>
            <AddressField value={address} onChange={setAddress} busy={!!busy} />
            <TextField
              label="Pairing code"
              value={code}
              onChangeText={t => setCode(cleanCode(t))}
              editable={!busy}
              placeholder="XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => codeReady(code) && address.trim() && pair()}
            />
            <FocusButton
              label="Pair"
              onPress={pair}
              disabled={!address.trim() || !codeReady(code)}
              style={styles.wide}
            />
            <FocusButton label="Back" variant="text" onPress={() => show('choose')} />
          </>
        ) : (
          <>
            <Text style={styles.dim}>Sign in with your Reelhouse username and password.</Text>
            <AddressField value={address} onChange={setAddress} busy={!!busy} />
            <TextField
              label="Username"
              value={username}
              onChangeText={setUsername}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              editable={!busy}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => address.trim() && username.trim() && password && signIn()}
            />
            <FocusButton
              label="Sign in"
              onPress={signIn}
              disabled={!address.trim() || !username.trim() || !password}
              style={styles.wide}
            />
            <FocusButton label="Back" variant="text" onPress={() => show('choose')} />
          </>
        )}
        {/* The form stays while it works, so the focus stays where it was (on the button) for another go. */}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={Palette.accent} style={styles.spinner} />
            <Text style={styles.busyText}>{busy}</Text>
          </View>
        ) : error ? (
          <Text style={styles.error}>{error}</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

function AddressField({value, onChange, busy}: {value: string; onChange: (v: string) => void; busy: boolean}) {
  return (
    <TextField
      label="Reelhouse address"
      value={value}
      onChangeText={onChange}
      editable={!busy}
      placeholder="192.168.1.20:8484"
      keyboardType="url"
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="next"
      first
    />
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  content: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32},
  column: {width: FORM_WIDTH, alignItems: 'center'},
  brand: {flexDirection: 'row', alignItems: 'center', marginBottom: 6},
  logo: {width: 48, height: 36, marginRight: 12},
  title: {color: Palette.accent, fontSize: Type.headline, fontWeight: '600'},
  subtitle: {color: Palette.text, fontSize: Type.title - 2, marginBottom: 18, textAlign: 'center'},
  dim: {color: Palette.textDim, fontSize: Type.body, textAlign: 'center', marginBottom: 16, lineHeight: 21},
  wide: {alignSelf: 'stretch', marginBottom: 8},
  busy: {flexDirection: 'row', alignItems: 'center', marginTop: 14},
  spinner: {marginRight: 10},
  busyText: {color: Palette.textDim, fontSize: Type.body},
  notice: {
    alignSelf: 'stretch',
    backgroundColor: Palette.elevated2,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  noticeText: {color: Palette.text, fontSize: Type.body},
  error: {color: Palette.danger, fontSize: Type.body, textAlign: 'center', marginTop: 14},
});
