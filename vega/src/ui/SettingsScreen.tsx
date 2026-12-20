// Settings (the Android app's ui/settings/SettingsScreen.kt, laid out for a TV): the account and this TV, how it
// reaches Reelhouse, the quality at home and away, the notes about new films and episodes, the phone remote's switches,
// About with the open-source licences, and Sign out.

import React, {useCallback, useEffect, useState, useSyncExternalStore} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {MeResponse, Quality} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useFocusKey, useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {DEFAULT_QUALITIES} from '../player/logic';
import {useConnection, useProfile, useServices} from '../services';
import {TunnelStatus} from '../tunnel/tunnel';
import {connectionText, tunnelText} from './connectionText';
import {APP_VERSION} from '../version';
import {Avatar} from './components/Cards';
import {ChoiceMenu} from './components/ChoiceMenu';
import {ConfirmBox} from './components/ConfirmBox';
import {RenameBox} from './components/RenameBox';
import {useToast} from './components/Toast';
import {followServerName} from '../deviceName';
import {errorText} from './useLoad';
import {Palette, Type} from './theme';

export function SettingsScreen() {
  const services = useServices();
  const profile = useProfile();
  const conn = useConnection();
  const screen = useScreen();
  const nav = useNav();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [qualities, setQualities] = useState<Quality[]>(DEFAULT_QUALITIES);
  const [picked, setPicked] = useState<{home: string | null; away: string | null}>({home: null, away: null});
  const [picking, setPicking] = useState<'home' | 'away' | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);
  const remote = useSyncExternalStore(
    useCallback(l => services.remotePrefs.subscribe(l), [services]),
    () => services.remotePrefs.current,
  );
  const newTitles = useSyncExternalStore(services.newTitles.on.subscribe, services.newTitles.on.get);

  useEffect(() => {
    if (conn.phase !== 'connected' || !screen?.active) return;
    let live = true;
    services.api
      .me()
      .then(m => {
        followServerName(services.store, m).catch(() => {});
        if (live) (setMe(m), setMeError(null));
      })
      .catch(e => live && setMeError(errorText(e)));
    services.api
      .qualities()
      .then(q => live && q.length > 0 && setQualities(q))
      .catch(() => {}); // the usual list
    return () => {
      live = false;
    };
  }, [conn.phase, conn.route?.baseUrl, services, screen?.active]);

  useEffect(() => {
    let live = true;
    Promise.all([services.playerPrefs.quality(true), services.playerPrefs.quality(false)])
      .then(([home, away]) => live && setPicked({home, away}))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [services, screen?.active]);

  // The tunnel's state, every 2 s while it's on screen.
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  useEffect(() => {
    if (!screen?.active) return;
    const look = () => setTunnel(services.connection.tunnelStatus());
    look();
    const timer = setInterval(look, 2000);
    return () => clearInterval(timer);
  }, [services, screen?.active, conn.route?.kind]);

  const backTo = useCallback((key: string) => setTimeout(() => screen?.memory.focusKey(key), 0), [screen]);

  if (!profile) return null;
  const user = me?.user ?? profile.user;
  // What Reelhouse calls this TV (numbered "(2)" as a second of its model, or renamed); kept for when it's away.
  const tvName = me?.device?.name ?? profile.deviceName;
  const where = connectionText(conn, profile.tunnel?.url);

  const label = (id: string | null | undefined) => (id ? qualities.find(q => q.id === id)?.label ?? id : null);
  const remoteDefault = me?.defaults?.remoteQuality ?? 'original';
  const automatic = (atHome: boolean) =>
    atHome || remoteDefault === 'original'
      ? 'Automatic (original)'
      : `Automatic (${label(remoteDefault) ?? "Reelhouse's choice"})`;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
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
        <FocusGroup style={styles.group}>
          <SettingRow
            label="This TV's name"
            value={tvName}
            focusKey="rename"
            first
            disabled={!me?.device}
            onPress={() => setRenaming(true)}
          />
        </FocusGroup>
        <Text style={styles.hint}>
          How your phone's remote and Your account → Apps and devices name this TV. OK renames it
          {me && !me.device ? ' (with Reelhouse 0.31.0 or later)' : ''}.
        </Text>

        <Section title="CONNECTION">
          <View style={styles.status}>
            {conn.phase === 'connecting' ? <ActivityIndicator color={Palette.accent} style={styles.spinner} /> : null}
            <Text style={[styles.line, conn.phase === 'offline' && styles.problem]}>{where}</Text>
          </View>
          {meError ? <Text style={[styles.dim, styles.problem]}>{meError}</Text> : null}
          <Text style={styles.dim}>{tunnelText(profile.tunnel ?? null, tunnel)}</Text>
          <FocusGroup style={styles.group}>
            <SettingRow
              label="Check the connection again"
              focusKey="check-connection"
              onPress={() => services.connection.reconnect()}
            />
          </FocusGroup>
        </Section>

        <Section title="PLAYBACK">
          <FocusGroup style={styles.group}>
            <SettingRow
              label="Quality at home"
              value={label(picked.home) ?? automatic(true)}
              focusKey="quality-home"
              onPress={() => setPicking('home')}
            />
            <SettingRow
              label="Quality away from home"
              value={label(picked.away) ?? automatic(false)}
              focusKey="quality-away"
              onPress={() => setPicking('away')}
            />
          </FocusGroup>
          <Text style={styles.hint}>Choosing a quality in the player changes these too.</Text>
          <Text style={styles.hint}>
            The sound and subtitles a film starts with follow Reelhouse's Settings → Languages, in the web app.
          </Text>
        </Section>

        <Section title="NOTIFICATIONS">
          <FocusGroup style={styles.group}>
            <SwitchRow
              label="Show new films and episodes"
              text={
                'A note in the top right corner when a film or episode is added to a library you can open, while Reelhouse is open here and also while something is playing.' +
                // An older Reelhouse says nothing, however the switch is.
                (me && !me.defaults?.tellsAdded ? ' Your Reelhouse needs version 0.33.0 or later for this.' : '')
              }
              on={newTitles}
              focusKey="new-titles"
              onPress={() => services.newTitles.set(!newTitles)}
            />
          </FocusGroup>
        </Section>

        <Section title="PHONE REMOTE">
          <FocusGroup style={styles.group}>
            <SwitchRow
              label="Let your phone control this TV"
              text="The Reelhouse app on your phone can play films, episodes and channels here, pause, skip or stop them, and change their sound, subtitles and volume, while Reelhouse is open here and the phone is on the same network."
              on={remote.target}
              focusKey="remote-target"
              onPress={() => services.remotePrefs.setTarget(!remote.target)}
            />
            <SwitchRow
              label="Let others at home use it"
              text="Other people with an account on this Reelhouse can play things here from their phones too, and see what's playing, when they're on the same network. It plays as your account, and only what both of you may watch."
              on={remote.target && remote.shared}
              disabled={!remote.target}
              focusKey="remote-shared"
              onPress={() => services.remotePrefs.setShared(!remote.shared)}
            />
          </FocusGroup>
        </Section>

        <Section title="ABOUT">
          <Text style={styles.line}>Reelhouse for Vega {APP_VERSION}</Text>
          <FocusGroup style={styles.group}>
            <SettingRow
              label="Open-source licences"
              value="Reelhouse's licence, and the projects built into the app"
              focusKey="licences"
              onPress={() => nav.push({name: 'licences'})}
            />
          </FocusGroup>
        </Section>

        <FocusGroup style={styles.signOut}>
          <SettingRow
            label={signingOut ? 'Signing out…' : 'Sign out'}
            focusKey="sign-out"
            disabled={signingOut}
            onPress={() => setConfirmSignOut(true)}
          />
        </FocusGroup>
      </ScrollView>

      {picking ? (
        <ChoiceMenu
          title={picking === 'home' ? 'QUALITY AT HOME' : 'QUALITY AWAY FROM HOME'}
          choices={[
            {key: '', label: automatic(picking === 'home'), checked: picked[picking] == null},
            ...qualities.map(q => ({key: q.id, label: q.label, checked: picked[picking] === q.id})),
          ]}
          onPick={k => {
            const id = k === '' ? null : k;
            services.playerPrefs.setQuality(picking === 'home', id).catch(() => {});
            setPicked(p => ({...p, [picking]: id}));
            setPicking(null);
            backTo(`quality-${picking}`);
          }}
          onClose={() => {
            setPicking(null);
            backTo(`quality-${picking}`);
          }}
        />
      ) : null}

      {renaming && me?.device ? (
        <RenameBox
          name={tvName}
          onSave={async name => {
            const id = me.device!.id;
            const kept = await services.api.renameDevice(id, name);
            await services.store.update(p => ({...p, deviceName: kept}));
            setMe(m => (m ? {...m, device: {id, name: kept}} : m));
            setRenaming(false);
            backTo('rename');
            toast(`This TV is now called ${kept}`);
          }}
          onClose={() => {
            setRenaming(false);
            backTo('rename');
          }}
        />
      ) : null}

      {confirmSignOut ? (
        <ConfirmBox
          title="Sign out?"
          text={
            `This TV is signed out of ${profile.serverName}` +
            (profile.tunnel ? ' and its app tunnel key is removed' : '') +
            '. You can pair it again any time.'
          }
          yes="Sign out"
          no="Cancel"
          onNo={() => {
            setConfirmSignOut(false);
            backTo('sign-out');
          }}
          onYes={async () => {
            setConfirmSignOut(false);
            setSigningOut(true);
            await services.connection.signOut();
          }}
        />
      ) : null}
    </View>
  );
}

function Section({title, children}: {title: string; children: React.ReactNode}) {
  return (
    <View style={styles.section}>
      <Text style={styles.label}>{title}</Text>
      {children}
    </View>
  );
}

/** A row OK opens or does: its name, and what it's set to. */
function SettingRow({
  label,
  value,
  focusKey,
  first = false,
  disabled = false,
  onPress,
}: {
  label: string;
  value?: string;
  focusKey: string;
  first?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey, first);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${value}` : label}
      hasTVPreferredFocus={key.preferred}
      focusable={!disabled}
      disabled={disabled}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.row, focused && styles.rowFocused, disabled && styles.rowDisabled]}>
      <Text style={[styles.rowLabel, focused && styles.focusedText]}>{label}</Text>
      {value ? (
        <Text style={[styles.rowValue, focused && styles.focusedText]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** A switch: OK turns it on or off. The focus lights up only its On/Off button, not the whole row with its text. */
function SwitchRow({
  label,
  text,
  on,
  focusKey,
  disabled = false,
  onPress,
}: {
  label: string;
  text: string;
  on: boolean;
  focusKey: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{checked: on, disabled}}
      focusable={!disabled}
      disabled={disabled}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.row, styles.switchRow, disabled && styles.rowDisabled]}>
      <View style={styles.switchText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowText}>{text}</Text>
      </View>
      <View style={[styles.pill, on && styles.pillOn, focused && styles.pillFocused]}>
        <Text style={[styles.pillText, on && styles.pillTextOn, focused && styles.pillTextFocused]}>
          {on ? 'On' : 'Off'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  content: {paddingHorizontal: 32, paddingTop: 24, paddingBottom: 48, maxWidth: 720},
  heading: {color: Palette.text, fontSize: 26, fontWeight: '600', marginBottom: 20},
  account: {flexDirection: 'row', alignItems: 'center', marginBottom: 12},
  accountText: {marginLeft: 16},
  name: {color: Palette.text, fontSize: Type.title, fontWeight: '600'},
  section: {marginTop: 22},
  label: {color: Palette.textFaint, fontSize: 12, letterSpacing: 1, marginBottom: 6},
  line: {color: Palette.text, fontSize: Type.body},
  status: {flexDirection: 'row', alignItems: 'center'},
  spinner: {marginRight: 8},
  dim: {color: Palette.textDim, fontSize: Type.body},
  hint: {color: Palette.textFaint, fontSize: Type.small, marginTop: 6},
  problem: {color: Palette.warn},
  group: {marginTop: 6},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginVertical: 2,
    borderRadius: 8,
    backgroundColor: Palette.elevated,
  },
  rowFocused: {backgroundColor: Palette.accent},
  rowDisabled: {opacity: 0.45},
  rowLabel: {color: Palette.text, fontSize: Type.body, fontWeight: '600'},
  rowValue: {color: Palette.textDim, fontSize: Type.body, marginLeft: 16, flex: 1, textAlign: 'right'},
  rowText: {color: Palette.textDim, fontSize: Type.small, lineHeight: 18, marginTop: 3},
  focusedText: {color: Palette.accentText},
  switchRow: {alignItems: 'flex-start', paddingVertical: 10},
  switchText: {flex: 1, marginRight: 16},
  pill: {
    minWidth: 52,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: Palette.border,
    alignItems: 'center',
  },
  pillOn: {borderColor: Palette.accent, backgroundColor: 'rgba(229,160,13,0.18)'},
  pillFocused: {borderColor: Palette.text, backgroundColor: Palette.accent},
  pillText: {color: Palette.textDim, fontSize: Type.small, fontWeight: '700'},
  pillTextOn: {color: Palette.accent},
  pillTextFocused: {color: Palette.accentText},
  signOut: {marginTop: 28, width: 220},
});
