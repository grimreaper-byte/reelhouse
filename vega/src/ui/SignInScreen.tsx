// Pairing this TV with Reelhouse (android/.../ui/pair/PairScreen.kt, the TV's ways): "Sign in with your phone" (it
// finds Reelhouse on the network and shows a code to approve on a phone: src/pairing/tvSignIn.ts), "Pair with your
// phone (away from home)" (it shows a QR code for a phone to scan and send a pairing to: src/pairing/qrPairing.ts), a
// code made in Reelhouse on a computer or phone, typed in, or a username and password (for both it finds Reelhouse on
// the network, or asks for its address: src/pairing/serverSearch.ts). No scanning a QR code here: a TV has no camera.

import React, {RefObject, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useBack} from '../focus/useBack';
import {FoundServer} from '../pairing/discovery';
import {cleanCode, codeReady, PairingError} from '../pairing/pairer';
import {QrPairing, QrPairingStep} from '../pairing/qrPairing';
import {SearchStep, ServerSearch} from '../pairing/serverSearch';
import {TvSignIn, TvSignInStep} from '../pairing/tvSignIn';
import {ServerProfile} from '../store/profileStore';
import {useContentShown, useServices} from '../services';
import {FocusButton} from './components/FocusButton';
import {QrCode} from './components/QrCode';
import {TextField} from './components/TextField';
import {TypeBoxHandle} from './components/TypeBox';
import {FORM_WIDTH, Palette, Type} from './theme';

type Mode = 'choose' | 'phone' | 'qr' | 'code' | 'password';

export function SignInScreen() {
  const services = useServices();
  useContentShown(true);
  const [mode, setMode] = useState<Mode>('choose');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState(() => services.notice.text);
  // One address for both forms, so a mistyped code doesn't mean typing the address again.
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const codeBox = useRef<TypeBoxHandle>(null);
  const usernameBox = useRef<TypeBoxHandle>(null);
  const passwordBox = useRef<TypeBoxHandle>(null);

  useEffect(() => {
    services.notice.text = null; // shown once
  }, [services]);

  // "Sign in with your phone": its steps, while it runs.
  const [step, setStep] = useState<TvSignInStep | null>(null);
  const tv = useRef<TvSignIn | null>(null);
  if (!tv.current) {
    tv.current = new TvSignIn(services.pairer, services.looker, p => services.store.save(p), setStep);
  }
  useEffect(() => () => tv.current?.cancel(), []);

  // "Type a pairing code" and "Sign in with a password": looking for Reelhouse, then the form.
  const [searchStep, setSearchStep] = useState<SearchStep | null>(null);
  const search = useRef<ServerSearch | null>(null);
  if (!search.current) search.current = new ServerSearch(services.looker, setSearchStep);
  useEffect(() => () => search.current?.cancel(), []);

  // "Pair with your phone (away from home)": its steps, while it shows.
  const [qrStep, setQrStep] = useState<QrPairingStep | null>(null);
  const qr = useRef<QrPairing | null>(null);
  if (!qr.current) {
    qr.current = new QrPairing(
      services.handoff,
      services.pairer,
      p => services.store.save(p),
      setQrStep,
      services.deviceName,
    );
  }
  useEffect(() => () => qr.current?.cancel(), []);

  const show = (m: Mode) => {
    setError(null);
    // Back to the first screen (with Back or the Back button) forgets the password and the code, as on Android; the
    // address and username stay. A failed sign-in keeps them all, to try again.
    if (m === 'choose') {
      setPassword('');
      setCode('');
    }
    if (m !== 'phone') {
      tv.current?.cancel();
      setStep(null);
    }
    if (m !== 'qr') {
      qr.current?.cancel();
      setQrStep(null);
    }
    if (m !== 'code' && m !== 'password') {
      search.current?.cancel();
      setSearchStep(null);
    }
    setMode(m);
  };

  const withPhone = () => {
    show('phone');
    void tv.current?.start();
  };

  const withQr = () => {
    show('qr');
    qr.current?.start();
  };

  const withForm = (m: 'code' | 'password') => {
    show(m);
    void search.current?.start();
  };

  useBack(() => {
    if (busy || mode === 'choose') return busy !== null; // while busy, Back waits; on the first screen it leaves
    if (mode === 'qr' && (qrStep?.kind === 'pairing' || qrStep?.kind === 'paired')) return true; // pairing: it waits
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

  const searching = mode === 'code' || mode === 'password';
  const form = searching && searchStep?.kind === 'form' ? searchStep : null;
  const found = form?.server ?? null;
  const formAddress = found?.base ?? address;
  const pair = () => run('Pairing with Reelhouse…', () => services.pairer().pairWithCode(formAddress, code));
  const typeAddress = () => {
    setError(null); // it was about the Reelhouse found
    search.current?.typeAddress();
  };
  const signIn = () => run('Signing in…', () => services.pairer().signIn(formAddress, username, password));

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
              At home, this TV shows a code to approve in the Reelhouse app on your phone (or in Reelhouse's Settings in
              a web browser). Away from home, it shows a QR code for your phone to scan. Or type a pairing code made in
              Reelhouse: Your account → Apps and devices → Pair the Reelhouse app.
            </Text>
            <FocusButton label="Sign in with your phone" first onPress={withPhone} style={styles.wide} />
            <FocusButton
              label="Pair with your phone (away from home)"
              variant="outlined"
              onPress={withQr}
              style={styles.wide}
            />
            <FocusButton
              label="Type a pairing code"
              variant="outlined"
              onPress={() => withForm('code')}
              style={styles.wide}
            />
            <FocusButton label="Sign in with a password instead" variant="text" onPress={() => withForm('password')} />
          </>
        ) : mode === 'phone' ? (
          <PhoneSteps
            step={step}
            address={address}
            setAddress={setAddress}
            onAddress={() => void tv.current?.useAddress(address)}
            onServer={srv => void tv.current?.useAddress(srv.base, srv.name)}
            onBack={() => show('choose')}
          />
        ) : mode === 'qr' ? (
          <QrSteps step={qrStep} onAgain={withQr} onBack={() => show('choose')} />
        ) : searching && searchStep?.kind === 'servers' ? (
          <ServerChoice
            servers={searchStep.servers}
            onServer={srv => search.current?.pick(srv)}
            onBack={() => show('choose')}
          />
        ) : searching && !form ? (
          <Working text={LOOKING} onBack={() => show('choose')} />
        ) : mode === 'code' ? (
          // A form of its own for each Reelhouse, so the focus starts again on the box to fill.
          <React.Fragment key={found?.base ?? 'address'}>
            <Text style={styles.dim}>
              {found
                ? `${foundText(found)} Type the code shown under the QR code.`
                : 'On the same network as Reelhouse, type its address and the code shown under the QR code.'}
            </Text>
            {found ? null : (
              <AddressField value={address} onChange={setAddress} busy={!!busy} next={codeBox} />
            )}
            <TextField
              label="Pairing code"
              handle={codeBox}
              value={code}
              onChangeText={t => setCode(cleanCode(t))}
              first={!!found}
              editable={!busy}
              placeholder="XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              onDone={() => codeReady(code) && formAddress.trim() && pair()}
            />
            <FocusButton
              label="Pair"
              onPress={pair}
              disabled={!formAddress.trim() || !codeReady(code)}
              style={styles.wide}
            />
            {found ? (
              <FocusButton label="Type the address instead" variant="text" onPress={typeAddress} disabled={!!busy} />
            ) : null}
            <FocusButton label="Back" variant="text" onPress={() => show('choose')} />
          </React.Fragment>
        ) : (
          <React.Fragment key={found?.base ?? 'address'}>
            <Text style={styles.dim}>
              {found ? `${foundText(found)} ` : ''}Sign in with your Reelhouse username and password.
            </Text>
            {found ? null : (
              <AddressField value={address} onChange={setAddress} busy={!!busy} next={usernameBox} />
            )}
            <TextField
              label="Username"
              handle={usernameBox}
              next={passwordBox}
              value={username}
              onChangeText={setUsername}
              first={!!found}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextField
              label="Password"
              handle={passwordBox}
              value={password}
              onChangeText={setPassword}
              editable={!busy}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              onDone={() => formAddress.trim() && username.trim() && password && signIn()}
            />
            <FocusButton
              label="Sign in"
              onPress={signIn}
              disabled={!formAddress.trim() || !username.trim() || !password}
              style={styles.wide}
            />
            {found ? (
              <FocusButton label="Type the address instead" variant="text" onPress={typeAddress} disabled={!!busy} />
            ) : null}
            <FocusButton label="Back" variant="text" onPress={() => show('choose')} />
          </React.Fragment>
        )}
        {/* The form stays while it works, so the focus stays where it was (on the button) for another go. */}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={Palette.accent} style={styles.spinner} />
            <Text style={styles.busyText}>{busy}</Text>
          </View>
        ) : error ?? form?.error ? (
          <Text style={styles.error}>{error ?? form?.error}</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

const LOOKING = 'Looking for Reelhouse on this network…';

/** A found Reelhouse's address as it's shown (and would be typed). */
const shownBase = (srv: FoundServer) => srv.base.replace(/^http:\/\//, '');

const foundText = (srv: FoundServer) => `Found ${srv.name} (${shownBase(srv)}) on this network.`;

/** Something under way, with only Back to press. */
function Working({text, onBack}: {text: string; onBack: () => void}) {
  return (
    <>
      <View style={styles.busy}>
        <ActivityIndicator color={Palette.accent} style={styles.spinner} />
        <Text style={styles.busyText}>{text}</Text>
      </View>
      <FocusButton label="Back" variant="text" first onPress={onBack} />
    </>
  );
}

/** Several Reelhouses answered on this network: which one. */
function ServerChoice({
  servers,
  onServer,
  onBack,
}: {
  servers: FoundServer[];
  onServer: (s: FoundServer) => void;
  onBack: () => void;
}) {
  return (
    <>
      <Text style={styles.dim}>More than one Reelhouse answered on this network. Which one?</Text>
      {servers.map((srv, i) => (
        <FocusButton
          key={srv.id}
          label={`${srv.name} (${shownBase(srv)})`}
          variant="outlined"
          first={i === 0}
          onPress={() => onServer(srv)}
          style={styles.wide}
        />
      ))}
      <FocusButton label="Back" variant="text" onPress={onBack} />
    </>
  );
}

/** "Sign in with your phone", step by step. */
function PhoneSteps({
  step,
  address,
  setAddress,
  onAddress,
  onServer,
  onBack,
}: {
  step: TvSignInStep | null;
  address: string;
  setAddress: (v: string) => void;
  onAddress: () => void;
  onServer: (s: FoundServer) => void;
  onBack: () => void;
}) {
  if (!step || step.kind === 'looking' || step.kind === 'signedIn') {
    return <Working text={step?.kind === 'looking' ? step.message : 'Signing in…'} onBack={onBack} />;
  }
  if (step.kind === 'servers') {
    return <ServerChoice servers={step.servers} onServer={onServer} onBack={onBack} />;
  }
  if (step.kind === 'address') {
    return (
      <>
        <Text style={styles.dim}>
          Type Reelhouse's address (as you'd type it in a web browser at home). This TV then shows a code to approve on
          your phone.
        </Text>
        <AddressField
          value={address}
          onChange={setAddress}
          busy={false}
          onSubmit={() => address.trim() && onAddress()}
        />
        <FocusButton label="Show the code" onPress={onAddress} disabled={!address.trim()} style={styles.wide} />
        <FocusButton label="Back" variant="text" onPress={onBack} />
        {step.error ? <Text style={styles.error}>{step.error}</Text> : null}
      </>
    );
  }
  return (
    <>
      <Text style={styles.dim}>
        On your phone, open Reelhouse → Settings → Sign in a TV, and approve this code. Or in a web browser: Reelhouse's
        Settings → Your account → Sign in a TV.
      </Text>
      <Text style={styles.tvCode} accessibilityLabel={`Code ${step.wait.code.split('').join(' ')}`}>
        {step.wait.code}
      </Text>
      <View style={[styles.busy, styles.waiting]}>
        <ActivityIndicator color={Palette.accent} style={styles.spinner} />
        <Text style={styles.busyText}>Waiting for your phone · {step.wait.serverName ?? 'Reelhouse'}</Text>
      </View>
      <FocusButton label="Back" variant="text" first onPress={onBack} />
    </>
  );
}

/** "Pair with your phone (away from home)", step by step. */
function QrSteps({step, onAgain, onBack}: {step: QrPairingStep | null; onAgain: () => void; onBack: () => void}) {
  if (!step || step.kind === 'pairing' || step.kind === 'paired') {
    const from = step?.kind === 'pairing' && step.from ? ` (sent from ${step.from})` : '';
    return (
      <View style={styles.busy}>
        <ActivityIndicator color={Palette.accent} style={styles.spinner} />
        <Text style={styles.busyText}>
          {step?.kind === 'paired' ? 'Signing in…' : step ? `Pairing with Reelhouse${from}…` : 'Making a code…'}
        </Text>
      </View>
    );
  }
  if (step.kind === 'showing') {
    return (
      <>
        <Text style={styles.dim}>
          With your phone on the same Wi-Fi as this TV, open Reelhouse on the phone → Settings → Sign in a TV → Away
          from home? Scan the TV's QR code, and scan this. Your phone pairs the TV with its Reelhouse, through the app
          tunnel.
        </Text>
        <QrCode rows={step.qr} maxSize={180} label="QR code for pairing this TV from your phone" />
        <View style={styles.lines}>
          <Text style={[styles.busyText, styles.centred]}>Waiting for your phone</Text>
          <Text style={[styles.busyText, styles.centred]}>The code works for 10 minutes</Text>
          <ActivityIndicator color={Palette.accent} style={styles.under} />
        </View>
        <FocusButton label="Back" variant="text" first onPress={onBack} />
      </>
    );
  }
  return (
    <>
      <Text style={styles.error}>
        {step.kind === 'expired' ? 'The code ran out after 10 minutes. Show a new one to try again.' : step.error}
      </Text>
      <View style={styles.gap} />
      <FocusButton label="Show a new code" first onPress={onAgain} style={styles.wide} />
      <FocusButton label="Back" variant="text" onPress={onBack} />
    </>
  );
}

function AddressField({
  value,
  onChange,
  busy,
  onSubmit,
  next,
}: {
  value: string;
  onChange: (v: string) => void;
  busy: boolean;
  onSubmit?: () => void;
  next?: RefObject<TypeBoxHandle | null>;
}) {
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
      next={next}
      onDone={onSubmit}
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
  busyText: {color: Palette.textDim, fontSize: Type.body, flexShrink: 1}, // a long line wraps inside the column
  notice: {
    alignSelf: 'stretch',
    backgroundColor: Palette.elevated2,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  noticeText: {color: Palette.text, fontSize: Type.body},
  error: {color: Palette.danger, fontSize: Type.body, textAlign: 'center', marginTop: 14},
  waiting: {marginTop: 4, marginBottom: 18},
  // The QR code's two lines, centred, with the dots under them.
  lines: {alignSelf: 'stretch', alignItems: 'center', marginTop: 8, marginBottom: 10},
  centred: {textAlign: 'center'},
  under: {marginTop: 8},
  gap: {height: 18},
  tvCode: {color: Palette.accent, fontSize: 64, fontWeight: '700', letterSpacing: 10, marginVertical: 12},
});
