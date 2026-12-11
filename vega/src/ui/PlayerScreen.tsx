// The player (android/.../ui/player/PlayerScreen.kt on a TV): the picture, the app's own subtitles over it, and the
// controls the remote brings up. With them hidden, Left and Right wind back and on, OK pauses or plays (or presses
// Skip intro while it shows), Up and Down bring them up; showing, the arrows move between them, and on the seek bar
// Left and Right wind. Back puts away what's on top (a menu, the controls, the Skip button), then leaves.

import {FocusManager, useKeplerAppStateManager, useTVEventHandler} from '@amazon-devices/react-native-kepler';
import {decodingInfo, KeplerVideoSurfaceView, VideoPlayer} from '@amazon-devices/react-native-w3cmedia';
import React, {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {ActivityIndicator, findNodeHandle, Pressable, StyleSheet, Text, View} from 'react-native';
import {Item} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {BACK_SCREEN, useBack} from '../focus/useBack';
import {useNav} from '../nav/Nav';
import {deviceCaps, DecodingInfo, pictureConfig} from '../player/caps';
import {playbackSummary, segmentLabel, usableChapters, usableMarkers} from '../player/logic';
import {MediaElement, MenuChoice, PlayerController, PlayerState} from '../player/PlayerController';
import {Cue} from '../player/vtt';
import {useServices} from '../services';
import {ChoiceMenu} from './components/ChoiceMenu';
import {Icon, IconName} from './components/Icon';
import {episodeLabel, formatPosition} from './format';
import {Palette, Type} from './theme';

const SKIP_BACK_S = 10;
const SKIP_FORWARD_S = 30;
const WIND_S = 10;
const CONTROLS_MS = 5000;

type Menu = 'subtitles' | 'audio' | 'quality';

type Zone = 'seek' | 'buttons';

const MENU_TITLES: Record<Menu, string> = {subtitles: 'Subtitles', audio: 'Audio', quality: 'Quality'};

/** To the device log (loggingctl), where console lines from a release build arrive. */
function log(line: string) {
  console.info(`Reelhouse player: ${line}`);
}

export function PlayerScreen({id, startAt}: {id: number; startAt: number}) {
  const services = useServices();
  const nav = useNav();
  const appState = useKeplerAppStateManager();
  const componentInstance = appState.getComponentInstance();
  const controller = useMemo(
    () =>
      new PlayerController(
        {
          api: services.api,
          caps: () => deviceCaps(decodingInfo as unknown as DecodingInfo),
          canDecodePicture: async (codec, width, height) => {
            const config = pictureConfig(codec, width, height);
            if (!config) return true;
            try {
              return (await (decodingInfo as unknown as DecodingInfo)(config)).supported;
            } catch {
              return true; // let the player try
            }
          },
          prefs: services.playerPrefs,
          atHome: () => services.connection.current.route?.kind === 'home',
          awaitRoute: timeoutMs => awaitRoute(services.connection, timeoutMs),
          createMedia: async () => {
            const player = new VideoPlayer();
            // The remote's play and pause buttons and Alexa go to this player (Vega Media Controls).
            try {
              await player.setMediaControlFocus(componentInstance);
            } catch (e) {
              log(`no media control focus: ${String(e)}`);
            }
            await player.initialize();
            player.autoplay = false;
            return player as unknown as MediaElement;
          },
          releaseMedia: async media => {
            await (media as unknown as VideoPlayer).deinitialize();
          },
          log,
        },
        id,
        startAt,
      ),
    // One player for the screen's life; the next episode plays in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const s = useSyncExternalStore(controller.subscribe, controller.getState);

  useEffect(() => {
    controller.start().catch(e => log(`start failed: ${String(e)}`));
    return () => {
      controller.close().catch(() => {});
    };
  }, [controller]);

  // In the background the player is let go (Amazon's rule); back in front it carries on from there. The TV's
  // HDMI unplugged: paused (Amazon's rule), and it stays paused when it's back.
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
    if (s.finished) nav.back();
  }, [s.finished, nav]);

  // ---------- the controls ----------

  const [controls, setControls] = useState(true);
  /**
   * Where the focus is in the controls: the seek bar (Left and Right wind) or the buttons. Only that part can take the
   * focus: Vega's focus goes to whatever is nearest in the direction pressed, and the seek bar, as wide as the screen
   * just above the buttons, is nearer than the button beside. Up and Down move between the two.
   */
  const [zone, setZone] = useState<Zone>('buttons');
  const [menu, setMenu] = useState<Menu | null>(null);
  const [lastKey, setLastKey] = useState(0);

  const show = (at: Zone) => {
    if (!controls) setZone(at);
    setControls(true);
    setLastKey(Date.now());
  };

  // They go after a few seconds of nothing pressed while it plays; paused, they stay.
  useEffect(() => {
    if (!controls || menu || !s.playing) return;
    const t = setTimeout(() => setControls(false), CONTROLS_MS);
    return () => clearTimeout(t);
  }, [controls, menu, s.playing, lastKey]);

  const upNextShows = s.upNext != null;
  const blocked = menu != null || upNextShows || s.error != null;
  const skipShows = s.segment != null && !upNextShows;

  const keys = useRef<(type: string, action: number | undefined) => void>(() => {});
  keys.current = (type: string, action: number | undefined) => {
    // OK with the controls hidden acts when it's let go: acting as it's pressed would bring up the controls in time
    // for its release to press the Play/Pause button that has the focus. Everything else acts as it's pressed.
    const released = action != null && action !== 0;
    if (type === 'select' && !controls && !menu) {
      if (action != null && !released) return;
    } else if (released) {
      return;
    }
    if (menu) return; // the menu's own
    if (type === 'playpause' || type === 'play' || type === 'pause') {
      if (!upNextShows && !s.error) {
        controller.togglePlay();
        show('buttons');
      }
      return;
    }
    if (type === 'rewind' || type === 'skip_backward') {
      controller.seekBy(-WIND_S);
      show('seek');
      return;
    }
    if (type === 'forward' || type === 'skip_forward') {
      controller.seekBy(WIND_S);
      show('seek');
      return;
    }
    if (blocked) return;
    if (!controls) {
      switch (type) {
        case 'left':
          controller.seekBy(-WIND_S);
          show('seek');
          break;
        case 'right':
          controller.seekBy(WIND_S);
          show('seek');
          break;
        case 'select':
          if (!(skipShows && controller.skipSegment())) controller.togglePlay();
          show('buttons');
          break;
        case 'up':
        case 'down':
          show('buttons');
          break;
      }
      return;
    }
    setLastKey(Date.now());
    if (zone === 'seek') {
      if (type === 'left' || type === 'right') controller.seekBy(type === 'left' ? -WIND_S : WIND_S);
      else if (type === 'down') setZone('buttons');
    } else if (type === 'up') {
      setZone('seek');
    }
  };
  useTVEventHandler(evt => {
    keys.current(evt.eventType, evt.eventKeyAction ?? undefined);
  });

  useBack(
    () => {
      if (menu) return false; // the menu's own handler
      if (controls && !s.error && !upNextShows && s.info) {
        setControls(false);
        return true;
      }
      if (s.upNextFromCredits) {
        controller.watchCredits();
        return true;
      }
      if (skipShows) {
        controller.dismissSegment();
        return true;
      }
      nav.back();
      return true;
    },
    true,
    BACK_SCREEN,
  );

  const choices = (m: Menu): MenuChoice[] =>
    m === 'subtitles'
      ? controller.subtitleChoices()
      : m === 'audio'
      ? controller.audioChoices()
      : controller.qualityChoices();
  const menuChoices = menu ? choices(menu) : [];

  // They stay under a menu, so the focus comes back to the button that opened it.
  const showControls = controls && !upNextShows && s.error == null && s.info != null;

  return (
    <View style={styles.root}>
      <Surface controller={controller} />
      <Subtitles cues={s.cues} raised={showControls} />
      {showControls ? (
        <Controls
          s={s}
          zone={zone}
          chapters={usableChapters(s.info?.chapters).length > 0}
          onPlay={() => controller.togglePlay()}
          onBack={() => controller.seekBy(-SKIP_BACK_S)}
          onForward={() => controller.seekBy(SKIP_FORWARD_S)}
          onChapter={forward => controller.skipChapter(forward)}
          onMenu={setMenu}
        />
      ) : null}
      {skipShows && s.segment ? <SkipButton label={segmentLabel(s.segment.type, false)} raised={showControls} /> : null}
      {s.upNext ? (
        <UpNext
          next={s.upNext}
          seconds={s.countdown}
          fromCredits={s.upNextFromCredits}
          onPlay={() => controller.playNext()}
          onCancel={() => (s.upNextFromCredits ? controller.watchCredits() : controller.cancelUpNext())}
        />
      ) : null}
      {s.note ? (
        <View style={[styles.pill, styles.notePill]} pointerEvents="none">
          <Text style={styles.pillText}>{s.note}</Text>
        </View>
      ) : null}
      {s.status && !s.error ? (
        <View style={[styles.pill, styles.statusPill]} pointerEvents="none">
          <Text style={styles.pillText}>{s.status}</Text>
        </View>
      ) : null}
      {(s.loading || s.buffering) && !s.error ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color={Palette.accent} />
        </View>
      ) : null}
      {s.error ? <ErrorBox text={s.error} onRetry={() => controller.retry()} onBack={() => nav.back()} /> : null}
      {menu ? (
        <ChoiceMenu
          title={MENU_TITLES[menu]}
          choices={menuChoices.length > 0 ? menuChoices : [{key: '__none', label: 'Nothing to choose from'}]}
          onPick={key => {
            setMenu(null);
            menuChoices.find(c => c.key === key)?.pick();
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

/** The picture: drawn once (Vega's surface view logs every render, and the controls re-render four times a second). */
const Surface = React.memo(function Surface({controller}: {controller: PlayerController}) {
  return (
    <KeplerVideoSurfaceView
      style={StyleSheet.absoluteFill}
      onSurfaceViewCreated={(handle: string) => controller.setSurface(handle)}
      onSurfaceViewDestroyed={() => controller.setSurface(null)}
    />
  );
});

/** Waits for the connection to find a route (asking it to look again), up to a time. */
function awaitRoute(
  connection: {
    baseUrl: string | null;
    reconnect(): Promise<void>;
    subscribe(l: (s: {phase: string}) => void): () => void;
  },
  timeoutMs: number,
): Promise<boolean> {
  if (connection.baseUrl) return Promise.resolve(true);
  connection.reconnect().catch(() => {});
  return new Promise(resolve => {
    let unsubscribe: () => void = () => {};
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(!!connection.baseUrl);
    }, timeoutMs);
    unsubscribe = connection.subscribe(state => {
      if (state.phase === 'connected' && connection.baseUrl) {
        clearTimeout(timer);
        unsubscribe();
        resolve(true);
      }
    });
  });
}

// ---------- pieces ----------

/** The cues showing, drawn by the app: at the bottom (above the controls while they show), or at the top. */
function Subtitles({cues, raised}: {cues: Cue[]; raised: boolean}) {
  if (cues.length === 0) return null;
  const top = cues.filter(c => c.top);
  const bottom = cues.filter(c => !c.top);
  const block = (list: Cue[]) =>
    list.flatMap((c, i) =>
      c.lines.map((line, j) => (
        <Text key={`${i}-${j}`} style={styles.cueLine}>
          {line.map((span, k) => (
            <Text key={k} style={[span.italic && styles.italic, span.bold && styles.bold]}>
              {span.text}
            </Text>
          ))}
        </Text>
      )),
    );
  return (
    <>
      {top.length > 0 ? (
        <View style={[styles.cues, styles.cuesTop]} pointerEvents="none">
          {block(top)}
        </View>
      ) : null}
      {bottom.length > 0 ? (
        <View style={[styles.cues, raised ? styles.cuesRaised : styles.cuesBottom]} pointerEvents="none">
          {block(bottom)}
        </View>
      ) : null}
    </>
  );
}

function Controls({
  s,
  zone,
  chapters,
  onPlay,
  onBack,
  onForward,
  onChapter,
  onMenu,
}: {
  s: PlayerState;
  zone: Zone;
  chapters: boolean;
  onPlay: () => void;
  onBack: () => void;
  onForward: () => void;
  onChapter: (forward: boolean) => void;
  onMenu: (m: Menu) => void;
}) {
  const item = s.item;
  const title = !item
    ? ''
    : item.type === 'episode'
    ? [s.showTitle, episodeLabel(item)].filter(Boolean).join(' · ')
    : item.title;
  const line = [item?.type === 'episode' ? item.title : null, s.info ? playbackSummary(s.info, s.qualityLabel) : null]
    .filter(Boolean)
    .join(' · ');
  // The views to put the focus on when Up or Down moves it between the seek bar and the buttons (the button that
  // last had it, else Play/Pause).
  const nodes = useRef(new Map<string, View | null>()).current;
  const lastButton = useRef('play');
  const firstZone = useRef(zone);
  useEffect(() => {
    if (zone === firstZone.current) return; // the first focus comes from hasTVPreferredFocus
    firstZone.current = '' as Zone;
    const node = zone === 'seek' ? nodes.get('seek') : nodes.get(lastButton.current) ?? nodes.get('play');
    const tag = node ? findNodeHandle(node) : null;
    if (tag != null) {
      try {
        FocusManager.focus(tag);
      } catch {
        // stays where it is
      }
    }
  }, [zone, nodes]);
  const hasAudio = (s.info?.audioTracks?.length ?? 0) > 1;
  const hasSubtitles = (s.info?.subtitleTracks ?? []).some(
    t => (t.kind === 'text' && !!t.url) || (t.kind === 'image' && t.streamIndex != null),
  );
  const left: ButtonSpec[] = [
    ...(chapters
      ? [{key: 'chapterPrev', icon: 'chapterPrev', label: 'Previous chapter', onPress: () => onChapter(false)} as const]
      : []),
    {key: 'back', icon: 'back10', label: `Back ${SKIP_BACK_S} seconds`, onPress: onBack},
    {key: 'play', icon: s.playing ? 'pause' : 'play', label: s.playing ? 'Pause' : 'Play', onPress: onPlay, big: true},
    {key: 'forward', icon: 'fwd30', label: `Forward ${SKIP_FORWARD_S} seconds`, onPress: onForward},
    ...(chapters
      ? [{key: 'chapterNext', icon: 'chapterNext', label: 'Next chapter', onPress: () => onChapter(true)} as const]
      : []),
  ];
  const right: ButtonSpec[] = [
    ...(hasSubtitles
      ? [
          {
            key: 'subtitles',
            icon: 'subtitles',
            label: 'Subtitles',
            onPress: () => onMenu('subtitles'),
            text: 'Subtitles',
          } as const,
        ]
      : []),
    ...(hasAudio
      ? [{key: 'audio', icon: 'volume', label: 'Audio', onPress: () => onMenu('audio'), text: 'Audio'} as const]
      : []),
    {key: 'quality', icon: 'speed', label: 'Quality', onPress: () => onMenu('quality'), text: 'Quality'},
  ];
  const button = (b: ButtonSpec) => (
    <ControlButton
      key={b.key}
      icon={b.icon}
      label={b.label}
      onPress={b.onPress}
      big={b.big}
      text={b.text}
      focusable={zone === 'buttons'}
      preferred={b.key === 'play' && zone === 'buttons'}
      nodeRef={node => nodes.set(b.key, node)}
      onFocus={() => (lastButton.current = b.key)}
    />
  );

  return (
    <>
      <View style={styles.topBar} pointerEvents="none">
        <Shade from="top" />
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {line ? (
          <Text style={styles.line} numberOfLines={1}>
            {line}
          </Text>
        ) : null}
      </View>
      <View style={styles.bottomBar}>
        <Shade from="bottom" />
        <FocusGroup hold={{left: true, right: true}}>
          <SeekBar s={s} focusable={zone === 'seek'} nodeRef={node => nodes.set('seek', node)} />
        </FocusGroup>
        <FocusGroup style={styles.buttons} hold={{left: true, right: true, down: true}}>
          <View style={styles.group}>{left.map(b => button(b))}</View>
          <View style={styles.group}>{right.map(b => button(b))}</View>
        </FocusGroup>
      </View>
    </>
  );
}

/** Darkening behind a bar, in bands (no gradients here): strongest at the screen's edge. */
function Shade({from}: {from: 'top' | 'bottom'}) {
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

function SeekBar({s, focusable, nodeRef}: {s: PlayerState; focusable: boolean; nodeRef: (node: View | null) => void}) {
  const [focused, setFocused] = useState(false);
  const d = s.duration ?? 0;
  const fraction = d > 0 ? Math.min(1, Math.max(0, s.position / d)) : 0;
  const chapters = usableChapters(s.info?.chapters);
  const markers = usableMarkers(s.info?.markers, d);
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / d) * 100))}%` as const;
  return (
    <View style={styles.seekRow}>
      <Text style={styles.time}>{formatPosition(s.position)}</Text>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Position"
        ref={nodeRef}
        focusable={focusable}
        hasTVPreferredFocus={focusable}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.seekHit}>
        <View style={[styles.track, focused && styles.trackFocused]}>
          {d > 0
            ? markers.map(m => (
                <View
                  key={`${m.type}-${m.start}`}
                  style={[styles.markerSpan, {left: pct(m.start), width: pct(m.end - m.start)}]}
                />
              ))
            : null}
          <View style={[styles.fill, {width: `${fraction * 100}%`}]} />
          {d > 0
            ? chapters.slice(1).map(c => <View key={c.start} style={[styles.tick, {left: pct(c.start)}]} />)
            : null}
        </View>
        <View style={[styles.thumb, focused && styles.thumbFocused, {left: `${fraction * 100}%`}]} />
      </Pressable>
      <Text style={styles.time}>{d > 0 ? formatPosition(d) : '--:--'}</Text>
    </View>
  );
}

interface ButtonSpec {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  big?: boolean;
  text?: string;
}

function ControlButton({
  icon,
  label,
  onPress,
  preferred = false,
  big = false,
  text,
  focusable,
  nodeRef,
  onFocus,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  preferred?: boolean;
  big?: boolean;
  text?: string;
  focusable: boolean;
  nodeRef: (node: View | null) => void;
  onFocus: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const color = focused ? Palette.accentText : Palette.text;
  return (
    <Pressable
      ref={nodeRef}
      focusable={focusable}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={preferred}
      onFocus={() => {
        setFocused(true);
        onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[
        styles.control,
        big && styles.controlBig,
        text ? styles.controlText : null,
        focused && styles.controlFocused,
      ]}>
      <Icon name={icon} size={big ? 30 : 24} color={color} />
      {text ? <Text style={[styles.controlLabel, {color}]}>{text}</Text> : null}
    </Pressable>
  );
}

/** Skip intro / Skip credits at the bottom right. Not focusable: OK presses it while the controls are hidden. */
function SkipButton({label, raised}: {label: string; raised: boolean}) {
  return (
    <View style={[styles.skip, raised && styles.skipRaised]} pointerEvents="none">
      <Text style={styles.skipText}>{label}</Text>
      <Icon name="skipNext" size={20} color="#000" />
    </View>
  );
}

/** The next episode with its countdown; from the end credits the other button is "Watch credits". */
function UpNext({
  next,
  seconds,
  fromCredits,
  onPlay,
  onCancel,
}: {
  next: Item;
  seconds: number;
  fromCredits: boolean;
  onPlay: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.upNext}>
      <Text style={styles.upNextLabel}>Up next</Text>
      <Text style={styles.upNextTitle} numberOfLines={2}>
        {[episodeLabel(next), next.title].filter(Boolean).join(' · ')}
      </Text>
      <FocusGroup style={styles.upNextButtons} hold={{left: true, right: true, up: true, down: true}}>
        <CardButton label={`Play now (${seconds})`} icon="play" onPress={onPlay} preferred filled />
        <CardButton label={fromCredits ? 'Watch credits' : 'Cancel'} onPress={onCancel} />
      </FocusGroup>
    </View>
  );
}

function CardButton({
  label,
  icon,
  onPress,
  preferred = false,
  filled = false,
}: {
  label: string;
  icon?: IconName;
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
      {icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Text style={[styles.cardButtonText, {color}]}>{label}</Text>
    </Pressable>
  );
}

function ErrorBox({text, onRetry, onBack}: {text: string; onRetry: () => void; onBack: () => void}) {
  return (
    <View style={styles.center}>
      <View style={styles.errorBox}>
        <Text style={styles.errorText}>{text}</Text>
        <FocusGroup style={styles.errorButtons} hold={{left: true, right: true, up: true, down: true}}>
          <CardButton label="Try again" onPress={onRetry} preferred filled />
          <CardButton label="Back" onPress={onBack} />
        </FocusGroup>
      </View>
    </View>
  );
}

const EDGE = 32;

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  band: {position: 'absolute', left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.055)'},
  topBar: {position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: EDGE, paddingTop: 20, paddingBottom: 36},
  title: {color: '#fff', fontSize: Type.title, fontWeight: '700'},
  line: {color: 'rgba(255,255,255,0.75)', fontSize: Type.small, marginTop: 2},
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: EDGE,
    paddingTop: 40,
    paddingBottom: 18,
  },
  seekRow: {flexDirection: 'row', alignItems: 'center'},
  time: {color: '#fff', fontSize: Type.small, width: 64, textAlign: 'center', fontVariant: ['tabular-nums']},
  seekHit: {flex: 1, height: 28, justifyContent: 'center'},
  track: {height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden'},
  trackFocused: {height: 6, borderRadius: 3},
  fill: {position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: Palette.accent},
  markerSpan: {position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.35)'},
  tick: {position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: 'rgba(0,0,0,0.7)'},
  thumb: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    backgroundColor: '#fff',
    top: 8,
  },
  thumbFocused: {width: 18, height: 18, borderRadius: 9, marginLeft: -9, top: 5, backgroundColor: Palette.accent},
  buttons: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10},
  group: {flexDirection: 'row', alignItems: 'center'},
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
  controlLabel: {fontSize: Type.small, fontWeight: '600', marginLeft: 6},
  cues: {position: 'absolute', left: 60, right: 60, alignItems: 'center'},
  cuesBottom: {bottom: 34},
  cuesRaised: {bottom: 150},
  cuesTop: {top: 30},
  cueLine: {
    color: '#fff',
    fontSize: 24,
    lineHeight: 31,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 8,
    marginTop: 2,
  },
  italic: {fontStyle: 'italic'},
  bold: {fontWeight: '700'},
  skip: {
    position: 'absolute',
    right: EDGE,
    bottom: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  skipRaised: {bottom: 150},
  skipText: {color: '#000', fontSize: Type.body, fontWeight: '700', marginRight: 6},
  upNext: {
    position: 'absolute',
    right: EDGE,
    bottom: 36,
    width: 340,
    padding: 16,
    borderRadius: 10,
    backgroundColor: 'rgba(25,28,32,0.96)',
  },
  upNextLabel: {color: Palette.accent, fontSize: Type.small, fontWeight: '700'},
  upNextTitle: {color: Palette.text, fontSize: Type.body, fontWeight: '600', marginTop: 4},
  upNextButtons: {flexDirection: 'row', marginTop: 12},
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
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  notePill: {top: 80},
  statusPill: {bottom: 110},
  pillText: {color: '#fff', fontSize: Type.small},
  errorBox: {
    maxWidth: 460,
    padding: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(25,28,32,0.96)',
    alignItems: 'center',
  },
  errorText: {color: Palette.text, fontSize: Type.body, textAlign: 'center', lineHeight: 22},
  errorButtons: {flexDirection: 'row', marginTop: 16},
});
