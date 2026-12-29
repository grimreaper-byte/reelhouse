// Watching a channel, or listening to a radio station (the Android TV app's ui/livetv/LivePlayerScreen.kt). TV: the
// picture full screen; Up and Down change channel over it, showing what's on, without the buttons; OK, Left or Right
// bring up the buttons (previous channel, play/pause, next channel, Live, Quality, ⚙). Back puts away what's showing,
// then leaves. Radio: the station's logo and programme fill the screen, and its buttons stay.

import {useKeplerAppStateManager, useTVEventHandler} from '@amazon-devices/react-native-kepler';
import {KeplerVideoSurfaceView} from '@amazon-devices/react-native-w3cmedia';
import React, {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {awaitRoute} from '../connection/awaitRoute';
import {FocusGroup} from '../focus/FocusGroup';
import {BACK_SCREEN, useBack} from '../focus/useBack';
import {channelTitle, progress, timeSpan} from '../livetv/guide';
import {behindText} from '../livetv/live';
import {LivePlayerController, LivePlayerState} from '../livetv/LivePlayerController';
import {useNav} from '../nav/Nav';
import {vegaMedia} from '../player/vegaMedia';
import {useServices} from '../services';
import {ChoiceMenu} from './components/ChoiceMenu';
import {BoostPanel, levelChoice, LevelPanel, volumeChoices} from './components/DelayPanel';
import {ControlButton, ErrorBox, Shade} from './components/PlayerParts';
import {ChannelLogo} from './GuideScreen';
import {Palette, Type} from './theme';
import {usePhoneRemote} from './usePhoneRemote';

const CONTROLS_MS = 3000;

/** Nothing over the picture; what's on (after changing channel); or that and the buttons. */
type Controls = 'hidden' | 'info' | 'buttons';

type Menu = 'quality' | 'settings';

const CHANNEL_UP = new Set(['channel_up', 'channelUp', 'channelup', 'page_up', 'pageUp']);
const CHANNEL_DOWN = new Set(['channel_down', 'channelDown', 'channeldown', 'page_down', 'pageDown']);

function log(line: string) {
  console.info(`Reelhouse live: ${line}`);
}

/** The time now (seconds), turning over every 15 s for the progress bars. */
function useClock(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function LivePlayerScreen({channel, radio}: {channel: string; radio: boolean}) {
  const services = useServices();
  const nav = useNav();
  const appState = useKeplerAppStateManager();
  const componentInstance = appState.getComponentInstance();
  const controller = useMemo(
    () =>
      new LivePlayerController(
        {
          api: services.api,
          prefs: services.playerPrefs,
          atHome: () => services.connection.current.route?.kind === 'home',
          awaitRoute: timeoutMs => awaitRoute(services.connection, timeoutMs),
          ...vegaMedia(componentInstance, log),
          log,
        },
        channel,
        radio,
      ),
    // One player for the screen's life; channel changes play in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const s = useSyncExternalStore(controller.subscribe, controller.getState);
  usePhoneRemote(controller);
  const now = useClock();

  useEffect(() => {
    controller.start().catch(e => log(`start failed: ${String(e)}`));
    return () => {
      controller.close().catch(() => {});
    };
  }, [controller]);

  // In the background the stream stops and the player is let go (Amazon's rule); back in front the channel starts
  // again. The TV's HDMI unplugged: paused (Amazon's rule).
  useEffect(() => {
    const change = appState.addEventListener('change', state => {
      log(`app ${String(state)}`);
      if (state === 'background') controller.background().catch(() => {});
      else if (state === 'active') controller.foreground().catch(() => {});
    });
    const display = appState.addEventListener('displayChange', state => {
      log(`display ${String(state)}`);
      if (state === 'displayDisconnected') controller.pause();
    });
    return () => {
      change.remove();
      display.remove();
    };
  }, [controller, appState]);

  useEffect(() => {
    if (s.missing) nav.back();
  }, [s.missing, nav]);

  // ---------- the controls ----------

  const [controls, setControls] = useState<Controls>('info');
  const [menu, setMenu] = useState<Menu | null>(null);
  /** The volume or its amplification being set, in its panel over the picture. */
  const [panel, setPanel] = useState<'level' | 'boost' | null>(null);
  const [lastKey, setLastKey] = useState(0);
  const touch = () => setLastKey(Date.now());

  // They go after a few seconds of nothing pressed while it plays; paused or starting, what's on stays.
  useEffect(() => {
    if (s.radio || controls === 'hidden' || menu || !s.playing) return;
    const t = setTimeout(() => setControls('hidden'), CONTROLS_MS);
    return () => clearTimeout(t);
  }, [controls, menu, s.playing, s.radio, lastKey]);

  const buttons = s.radio || controls === 'buttons';
  const keys = useRef<(type: string, action: number | undefined) => void>(() => {});
  keys.current = (type: string, action: number | undefined) => {
    // OK without the buttons acts when it's let go: acting as it's pressed would bring up the buttons in time for its
    // release to press Play/Pause. Everything else acts as it's pressed.
    const released = action != null && action !== 0;
    if (type === 'select' && !buttons && !menu && !panel) {
      if (action != null && !released) return;
    } else if (released) {
      return;
    }
    if (menu || panel || s.error) return; // theirs
    if (type === 'playpause' || type === 'play' || type === 'pause') {
      controller.togglePlay();
      if (!buttons) setControls('info');
      touch();
      return;
    }
    if (type === 'up' || CHANNEL_UP.has(type)) {
      controller.zap(1);
      if (controls === 'hidden') setControls('info');
      touch();
      return;
    }
    if (type === 'down' || CHANNEL_DOWN.has(type)) {
      controller.zap(-1);
      if (controls === 'hidden') setControls('info');
      touch();
      return;
    }
    if (!buttons && (type === 'select' || type === 'left' || type === 'right')) {
      setControls('buttons');
      touch();
      return;
    }
    if (buttons) touch();
  };
  useTVEventHandler(evt => {
    keys.current(evt.eventType, evt.eventKeyAction ?? undefined);
  });

  useBack(
    () => {
      if (menu || panel) return false; // the menu's own handler, or the panel's
      if (!s.radio && !s.error && controls !== 'hidden' && s.playing) {
        setControls('hidden');
        return true;
      }
      nav.back();
      return true;
    },
    true,
    BACK_SCREEN,
  );

  const adjust = (kind: 'level' | 'boost') => {
    setPanel(kind);
    if (!s.radio) setControls('hidden'); // the picture alone while it's set
  };
  const menuChoices =
    menu === 'quality'
      ? controller.qualityChoices()
      : menu === 'settings'
      ? [
          levelChoice(s.level, s.muted, () => adjust('level')),
          ...(s.volumeOffered ? volumeChoices(s.volume, v => controller.setVolume(v), () => adjust('boost')) : []),
        ]
      : [];
  const showBars = !s.radio && (controls !== 'hidden' || !s.playing) && s.error == null;

  return (
    <View style={styles.root}>
      <Surface controller={controller} />
      {s.radio ? (
        <RadioScreen s={s} now={now} controller={controller} onMenu={setMenu} />
      ) : showBars ? (
        <TvBars s={s} now={now} buttons={controls === 'buttons'} controller={controller} onMenu={setMenu} />
      ) : null}
      {(s.loading || s.buffering) && !s.error ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color={Palette.accent} />
        </View>
      ) : null}
      {s.error ? (
        <ErrorBox
          title={s.errorTitle}
          text={s.error}
          onRetry={() => controller.retry()}
          onBack={() => nav.back()}
        />
      ) : null}
      {menu ? (
        <ChoiceMenu
          title={menu === 'quality' ? 'Quality' : 'Playback settings'}
          fromTop={menu === 'settings'}
          choices={menuChoices.length > 0 ? menuChoices : [{key: '__none', label: 'Nothing to choose from'}]}
          onPick={key => {
            setMenu(null);
            menuChoices.find(c => c.key === key)?.pick();
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {!panel || s.error ? null : panel === 'level' ? (
        <LevelPanel level={s.level} muted={s.muted} onChange={v => controller.setLevel(v)} onDone={() => setPanel(null)} />
      ) : (
        <BoostPanel volume={s.volume} onChange={v => controller.setVolume(v)} onDone={() => setPanel(null)} />
      )}
    </View>
  );
}

/** The picture: drawn once (Vega's surface view logs every render). */
const Surface = React.memo(function Surface({controller}: {controller: LivePlayerController}) {
  return (
    <KeplerVideoSurfaceView
      style={StyleSheet.absoluteFill}
      onSurfaceViewCreated={(handle: string) => controller.setSurface(handle)}
      onSurfaceViewDestroyed={() => controller.setSurface(null)}
    />
  );
});

/** TV: the channel along the top; what's on, and (with them) the buttons, along the bottom. */
function TvBars({
  s,
  now,
  buttons,
  controller,
  onMenu,
}: {
  s: LivePlayerState;
  now: number;
  buttons: boolean;
  controller: LivePlayerController;
  onMenu: (menu: Menu) => void;
}) {
  return (
    <>
      <View style={styles.topBar} pointerEvents="none">
        <Shade from="top" />
        <Text style={styles.title} numberOfLines={1}>
          {s.channel ? channelTitle(s.channel) : ''}
        </Text>
      </View>
      <View style={styles.bottomBar}>
        <Shade from="bottom" />
        <View style={styles.nowRow}>
          {s.channel ? <ChannelLogo channel={s.channel} size={52} /> : null}
          <NowText s={s} now={now} />
          {!buttons ? <LiveBadge behindMs={s.behindMs} /> : null}
        </View>
        {buttons ? <Buttons s={s} controller={controller} onMenu={onMenu} /> : null}
      </View>
    </>
  );
}

/** Radio: the station's logo and programme fill the screen, and the buttons stay. */
function RadioScreen({
  s,
  now,
  controller,
  onMenu,
}: {
  s: LivePlayerState;
  now: number;
  controller: LivePlayerController;
  onMenu: (menu: Menu) => void;
}) {
  const p = s.now;
  return (
    <View style={styles.radio}>
      <View style={styles.radioMiddle}>
        {s.channel ? <ChannelLogo channel={s.channel} size={128} /> : null}
        {s.channel ? <Text style={styles.radioChannel}>{channelTitle(s.channel)}</Text> : null}
        {p ? (
          <>
            <Text style={styles.radioTitle} numberOfLines={2}>
              {p.title}
            </Text>
            <Text style={styles.radioLine}>{[timeSpan(p), p.subtitle].filter(Boolean).join(' · ')}</Text>
            <Progress value={progress(p, now)} style={styles.radioProgress} />
            {p.description || p.summary ? (
              <Text style={styles.radioText} numberOfLines={4}>
                {p.description || p.summary}
              </Text>
            ) : null}
          </>
        ) : !s.loading ? (
          <Text style={styles.radioLine}>No guide information</Text>
        ) : null}
        {s.next ? (
          <Text style={styles.radioNext} numberOfLines={1}>
            Next: {timeSpan(s.next).split('–')[0]} {s.next.title}
          </Text>
        ) : null}
      </View>
      <View style={styles.radioButtons}>
        <Buttons s={s} controller={controller} onMenu={onMenu} />
      </View>
    </View>
  );
}

/** Previous channel, play/pause, next channel; Live, Quality and ⚙ on the right. */
function Buttons({
  s,
  controller,
  onMenu,
}: {
  s: LivePlayerState;
  controller: LivePlayerController;
  onMenu: (menu: Menu) => void;
}) {
  const noun = s.radio ? 'station' : 'channel';
  const behind = behindText(s.behindMs);
  return (
    <FocusGroup style={styles.buttons} hold={{left: true, right: true, up: true, down: true}}>
      <View style={styles.group}>
        <ControlButton icon="chevronDown" label={`Previous ${noun}`} onPress={() => controller.zap(-1)} />
        <ControlButton
          icon={s.playing ? 'pause' : 'play'}
          label={s.playing ? 'Pause' : 'Play'}
          onPress={() => controller.togglePlay()}
          big
          preferred
        />
        <ControlButton icon="chevronDown" flip label={`Next ${noun}`} onPress={() => controller.zap(1)} />
      </View>
      <View style={styles.group}>
        <ControlButton
          label={behind ? 'Back to live' : 'Live'}
          text={behind ?? 'Live'}
          dot={Palette.danger}
          lit={behind != null}
          onPress={() => controller.goLive()}
        />
        {s.qualities.length > 1 ? (
          <ControlButton icon="speed" label="Quality" text="Quality" onPress={() => onMenu('quality')} />
        ) : null}
        <ControlButton icon="gear" label="Playback settings" onPress={() => onMenu('settings')} />
      </View>
    </FocusGroup>
  );
}

/** What's on: its title, channel and times, how far through it is, and what's next. */
function NowText({s, now}: {s: LivePlayerState; now: number}) {
  const p = s.now;
  return (
    <View style={styles.nowText}>
      <Text style={styles.nowTitle} numberOfLines={1}>
        {p?.title ?? s.channel?.name ?? ''}
      </Text>
      <Text style={styles.nowLine} numberOfLines={1}>
        {p
          ? [s.channel?.name, timeSpan(p), p.subtitle].filter(Boolean).join(' · ')
          : s.loading
          ? ''
          : 'No guide information'}
      </Text>
      {p ? <Progress value={progress(p, now)} style={styles.nowProgress} /> : null}
      {s.next ? (
        <Text style={styles.nowLine} numberOfLines={1}>
          Next: {timeSpan(s.next).split('–')[0]} {s.next.title}
        </Text>
      ) : null}
    </View>
  );
}

/** "● Live", or how far behind (in the accent colour). */
function LiveBadge({behindMs}: {behindMs: number}) {
  const behind = behindText(behindMs);
  return (
    <View style={[styles.badge, behind != null && styles.badgeBehind]}>
      <View style={[styles.badgeDot, behind != null && styles.badgeDotBehind]} />
      <Text style={[styles.badgeText, behind != null && styles.badgeTextBehind]}>{behind ?? 'Live'}</Text>
    </View>
  );
}

function Progress({value, style}: {value: number; style?: object}) {
  return (
    <View style={[styles.track, style]}>
      <View style={[styles.fill, {width: `${Math.round(value * 1000) / 10}%`}]} />
    </View>
  );
}

const EDGE = 32;

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  topBar: {position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: EDGE, paddingTop: 20, paddingBottom: 36},
  title: {color: '#fff', fontSize: Type.title, fontWeight: '700'},
  bottomBar: {position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: EDGE, paddingTop: 48, paddingBottom: 18},
  nowRow: {flexDirection: 'row', alignItems: 'center'},
  nowText: {flex: 1, marginHorizontal: 14},
  nowTitle: {color: '#fff', fontSize: Type.title - 2, fontWeight: '700'},
  nowLine: {color: 'rgba(255,255,255,0.75)', fontSize: Type.small, marginTop: 2},
  nowProgress: {marginVertical: 5},
  track: {height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden'},
  fill: {position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: Palette.accent},
  buttons: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12},
  group: {flexDirection: 'row', alignItems: 'center'},
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  badgeBehind: {backgroundColor: Palette.accent},
  badgeDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: Palette.danger},
  badgeDotBehind: {backgroundColor: Palette.accentText},
  badgeText: {color: '#fff', fontSize: Type.small, fontWeight: '600', marginLeft: 6},
  badgeTextBehind: {color: Palette.accentText},
  radio: {...StyleSheet.absoluteFillObject, backgroundColor: Palette.background},
  radioMiddle: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 120},
  radioChannel: {color: Palette.textDim, fontSize: Type.body, marginTop: 16},
  radioTitle: {color: Palette.text, fontSize: Type.headline - 6, fontWeight: '700', textAlign: 'center', marginTop: 8},
  radioLine: {color: Palette.textDim, fontSize: Type.body, textAlign: 'center', marginTop: 4},
  radioProgress: {width: 240, marginVertical: 10},
  radioText: {color: Palette.textDim, fontSize: Type.small, lineHeight: 19, textAlign: 'center'},
  radioNext: {color: Palette.textDim, fontSize: Type.small, marginTop: 12},
  radioButtons: {paddingHorizontal: EDGE, paddingBottom: 22},
});
