// Settings, for now: which Reelhouse this TV is paired with, how it reaches it, the account, and Sign out. Stage 6
// adds the rest (the phone remote, languages, About and the open-source licences).

import React, {useEffect, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {MeResponse} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useScreen} from '../focus/screenFocus';
import {useConnection, useProfile, useServices} from '../services';
import {APP_VERSION} from '../version';
import {Avatar} from './components/Cards';
import {FocusButton} from './components/FocusButton';
import {errorText} from './useLoad';
import {Palette, Type} from './theme';

export function SettingsScreen() {
  const services = useServices();
  const profile = useProfile();
  const conn = useConnection();
  const screen = useScreen();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (conn.phase !== 'connected' || !screen?.active) return;
    let live = true;
    services.api
      .me()
      .then(m => live && (setMe(m), setMeError(null)))
      .catch(e => live && setMeError(errorText(e)));
    return () => {
      live = false;
    };
  }, [conn.phase, conn.route?.baseUrl, services, screen?.active]);

  if (!profile) return null;
  const user = me?.user ?? profile.user;
  const where =
    conn.phase === 'connected' && conn.route
      ? `${conn.route.kind === 'home' ? 'On the home network' : 'At its web address'}: ${conn.route.baseUrl}`
      : conn.phase === 'offline'
      ? conn.problem ?? "Reelhouse can't be reached"
      : 'Looking for Reelhouse…';

  return (
    <View style={styles.screen}>
      <Text style={styles.heading}>Settings</Text>
      <View style={styles.account}>
        <Avatar user={user} size={56} />
        <View style={styles.accountText}>
          <Text style={styles.name}>
            {user.username}
            {user.isAdmin ? <Text style={styles.dim}> · admin</Text> : null}
          </Text>
          <Text style={styles.dim}>Signed in to {profile.serverName}</Text>
        </View>
      </View>
      <Text style={styles.label}>Connection</Text>
      <View style={styles.status}>
        {conn.phase === 'connecting' ? <ActivityIndicator color={Palette.accent} style={styles.spinner} /> : null}
        <Text style={[styles.line, conn.phase === 'offline' && styles.problem]}>{where}</Text>
      </View>
      {meError ? <Text style={[styles.dim, styles.problem]}>{meError}</Text> : null}
      <Text style={styles.label}>This TV</Text>
      <Text style={styles.line}>
        “{profile.deviceName}” in Reelhouse (Your account → Apps and devices). Reelhouse for Vega {APP_VERSION}.
      </Text>
      <FocusGroup style={styles.buttons}>
        {conn.phase === 'offline' ? (
          <FocusButton
            label="Try again"
            focusKey="try-again"
            first
            onPress={() => services.connection.reconnect()}
            style={styles.button}
          />
        ) : null}
        <FocusButton
          label={signingOut ? 'Signing out…' : 'Sign out'}
          variant="outlined"
          focusKey="sign-out"
          first={conn.phase !== 'offline'}
          disabled={signingOut}
          onPress={async () => {
            setSigningOut(true);
            await services.connection.signOut();
          }}
          style={styles.button}
        />
      </FocusGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background, paddingHorizontal: 32, paddingTop: 24},
  heading: {color: Palette.text, fontSize: 26, fontWeight: '600', marginBottom: 20},
  account: {flexDirection: 'row', alignItems: 'center', marginBottom: 8},
  accountText: {marginLeft: 16},
  name: {color: Palette.text, fontSize: Type.title, fontWeight: '600'},
  label: {color: Palette.textFaint, fontSize: 12, letterSpacing: 1, marginTop: 20, marginBottom: 6},
  line: {color: Palette.text, fontSize: Type.body},
  status: {flexDirection: 'row', alignItems: 'center'},
  spinner: {marginRight: 8},
  dim: {color: Palette.textDim, fontSize: Type.body},
  problem: {color: Palette.warn},
  buttons: {flexDirection: 'row', marginTop: 28},
  button: {marginRight: 12, minWidth: 140},
});
