// The player (android/.../ui/player/PlayerScreen.kt on a TV): the picture, the app's own subtitles over it, and the
// controls the remote brings up, laid out as the Android app's (Media3's): the title and the subtitle, audio and
// quality buttons at the top, the play buttons in the middle, the seek bar and the times at the bottom with ⚙. With
// them hidden, Left and Right wind back and on, OK pauses or plays (or presses Skip intro while it shows), Up and
// Down bring them up; showing, Up and Down move between those rows, Left and Right along them (on the seek bar, they
// wind). Back puts away what's on top (a menu, the controls, the Skip button), then leaves.

import {FocusManager, useKeplerAppStateManager, useTVEventHandler} from '@amazon-devices/react-native-kepler';
import {decodingInfo, KeplerVideoSurfaceView} from '@amazon-devices/react-native-w3cmedia';
import React, {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {ActivityIndicator, Dimensions, findNodeHandle, Pressable, StyleSheet, Text, View} from 'react-native';
import {Item} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {BACK_SCREEN, useBack} from '../focus/useBack';
import {useNav} from '../nav/Nav';
import {deviceCaps, DecodingInfo, pictureConfig} from '../player/caps';
import {
  delayLabel,
  markerSpans,
  placeNameAt,
  playbackSummary,
  segmentLabel,
  usableChapters,
  usableMarkers,
} from '../player/logic';
import {MenuChoice, PlayerController, PlayerState} from '../player/PlayerController';
import {vegaMedia} from '../player/vegaMedia';
import {Cue} from '../player/vtt';
import {awaitRoute} from '../connection/awaitRoute';
import {useServices} from '../services';
import {ChoiceMenu} from './components/ChoiceMenu';
import {BoostPanel, DelayKind, DelayPanel, levelChoice, LevelPanel, volumeChoices} from './components/DelayPanel';
import {RemoteImage} from './components/RemoteImage';
import {CardButton, ErrorBox, Shade} from './components/PlayerParts';
import {Icon, IconName} from './components/Icon';
import {episodeLabel, playerTime} from './format';
import {Palette, Type} from './theme';
import {usePhoneRemote} from './usePhoneRemote';

const SKIP_BACK_S = 10;
const SKIP_FORWARD_S = 30;
const WIND_S = 10;
/** The subtitles' size as a part of the screen's height: Media3's own, so they're as big as on the Android app. */
const CUE_SIZE = 0.0533;
const CONTROLS_MS = 3000;
/** The poster in the controls' corner (2:3), in the Android app's sizes (CoverArt.kt), and the room made for it. */
const ART_WIDTH = 56;
const ART_MARGIN = 12;
const ART_ROOM = ART_MARGIN + ART_WIDTH;

type Menu = 'subtitles' | 'audio' | 'quality' | 'settings';
/** Set in a small panel over the film. */
type Panel = DelayKind | 'level' | 'boost';

/** The controls' rows, top to bottom: Up and Down move between them. */
const ZONES = ['top', 'buttons', 'seek', 'gear'] as const;
type Zone = (typeof ZONES)[number];

const MENU_TITLES: Record<Menu, string> = {
  subtitles: 'Subtitles',
  audio: 'Audio',
  quality: 'Quality',
  settings: 'Playback settings',
};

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
          ...vegaMedia(componentInstance, log),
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
  usePhoneRemote(controller);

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
   * Which row of the controls has the focus: the top bar's buttons, the middle ones, the seek bar (Left and Right
   * wind) or ⚙. Only that row can take the focus: Vega's focus goes to whatever is nearest in the direction pressed,
   * and the seek bar, as wide as the screen, is nearer than most buttons. Up and Down move between the rows.
   */
  const [zone, setZone] = useState<Zone>('buttons');
  const [menu, setMenu] = useState<Menu | null>(null);
  /** A delay, the volume or its amplification being set, in its panel over the film (the controls out of the way). */
  const [panel, setPanel] = useState<Panel | null>(null);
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
  const blocked = menu != null || panel != null || upNextShows || s.error != null;
  const skipShows = s.segment != null && !upNextShows;
  useEffect(() => {
    if (upNextShows) setPanel(null); // a delay being set is done with
  }, [upNextShows]);

  const keys = useRef<(type: string, action: number | undefined) => void>(() => {});
  keys.current = (type: string, action: number | undefined) => {
    // Someone is there: a paused player isn't let go for the screensaver yet (REST_AFTER_MS).
    controller.activity();
    // OK with the controls hidden acts when it's let go: acting as it's pressed would bring up the controls in time
    // for its release to press the Play/Pause button that has the focus. Everything else acts as it's pressed.
    const released = action != null && action !== 0;
    if (type === 'select' && !controls && !menu && !panel) {
      if (action != null && !released) return;
    } else if (released) {
      return;
    }
    if (menu) return; // the menu's own
    if (type === 'playpause' || type === 'play' || type === 'pause') {
      if (!upNextShows && !s.error) {
        controller.togglePlay();
        if (!panel) show('buttons');
      }
      return;
    }
    // These two do as the buttons on the screen: 10 seconds back, 30 on.
    if (type === 'rewind' || type === 'skip_backward') {
      controller.seekBy(-SKIP_BACK_S);
      if (!panel) show('seek');
      return;
    }
    if (type === 'forward' || type === 'skip_forward') {
      controller.seekBy(SKIP_FORWARD_S);
      if (!panel) show('seek');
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
    if (zone === 'seek' && (type === 'left' || type === 'right')) {
      controller.seekBy(type === 'left' ? -WIND_S : WIND_S);
    } else if (type === 'up' || type === 'down') {
      const at = ZONES.indexOf(zone) + (type === 'up' ? -1 : 1);
      if (at >= 0 && at < ZONES.length) setZone(ZONES[at]);
    }
  };
  useTVEventHandler(evt => {
    keys.current(evt.eventType, evt.eventKeyAction ?? undefined);
  });

  useBack(
    () => {
      if (menu || panel) return false; // the menu's own handler, or the panel's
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

  const adjust = (kind: Panel) => {
    setPanel(kind);
    setControls(false); // the film alone, to judge it by
  };
  const settings = (): MenuChoice[] => [
    levelChoice(s.level, s.muted, () => adjust('level')),
    ...(controller.volumeOffered() ? volumeChoices(s.volume, v => controller.setVolume(v), () => adjust('boost')) : []),
    {key: 'sound', label: 'Sound delay', detail: delayLabel(s.soundDelayMs), pick: () => adjust('sound')},
    ...(s.subtitleDelayMs != null
      ? [{key: 'subs', label: 'Subtitle delay', detail: delayLabel(s.subtitleDelayMs), pick: () => adjust('subtitles')}]
      : []),
    {
      key: 'remaining',
      label: 'Show time remaining',
      checked: s.timeRemaining,
      pick: () => controller.setTimeRemaining(!s.timeRemaining),
    },
  ];
  const choices = (m: Menu): MenuChoice[] => {
    if (m === 'subtitles') return controller.subtitleChoices();
    if (m === 'audio') return controller.audioChoices();
    return m === 'quality' ? controller.qualityChoices() : settings();
  };
  const menuChoices = menu ? choices(menu) : [];

  // They stay under a menu, so the focus comes back to the button that opened it.
  const showControls = controls && !upNextShows && s.error == null && s.info != null;

  return (
    <View style={styles.root}>
      <Surface controller={controller} />
      {s.resting ? <RestingArt item={s.item} /> : null}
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
          onEpisode={forward => (forward ? controller.playNext() : controller.playPrevious())}
          onMenu={setMenu}
          menuOpen={menu != null}
          onLeave={() => nav.back()}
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
          fromTop={menu === 'settings'}
          choices={menuChoices.length > 0 ? menuChoices : [{key: '__none', label: 'Nothing to choose from'}]}
          onPick={key => {
            setMenu(null);
            menuChoices.find(c => c.key === key)?.pick();
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {!panel || upNextShows || s.error ? null : panel === 'level' ? (
        <LevelPanel level={s.level} muted={s.muted} onChange={v => controller.setLevel(v)} onDone={() => setPanel(null)} />
      ) : panel === 'boost' ? (
        <BoostPanel volume={s.volume} onChange={v => controller.setVolume(v)} onDone={() => setPanel(null)} />
      ) : (
        <DelayPanel
          kind={panel}
          ms={panel === 'sound' ? s.soundDelayMs : s.subtitleDelayMs ?? 0}
          onChange={ms => (panel === 'sound' ? controller.setSoundDelay(ms) : controller.setSubtitleDelay(ms))}
          onDone={() => setPanel(null)}
        />
      )}
    </View>
  );
}

/**
 * Paused long enough that the player was let go (or back from the background paused): the film's art where the
 * picture was, dimmed under the controls, until Play.
 */
function RestingArt({item}: {item: Item | null}) {
  const art = item?.images?.backdrop ?? item?.images?.thumb ?? null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {art ? <RemoteImage path={art} width={960} placeholder="#000" style={StyleSheet.absoluteFill} /> : null}
      <View style={[StyleSheet.absoluteFill, styles.restingDim]} />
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
  onEpisode,
  onMenu,
  menuOpen,
  onLeave,
}: {
  s: PlayerState;
  zone: Zone;
  chapters: boolean;
  onPlay: () => void;
  onBack: () => void;
  onForward: () => void;
  onChapter: (forward: boolean) => void;
  onEpisode: (forward: boolean) => void;
  onMenu: (m: Menu) => void;
  /** A menu over them: as it goes, the focus is put back on the button that opened it (Vega drops it). */
  menuOpen: boolean;
  onLeave: () => void;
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
  // The views to put the focus on when Up or Down moves it to another row: the button there that last had it (at
  // first: Subtitles at the top, as on Android, and Play/Pause in the middle).
  const nodes = useRef(new Map<string, View | null>()).current;
  const lastIn = useRef<Record<Zone, string>>({top: 'subtitles', buttons: 'play', seek: 'seek', gear: 'gear'});
  const firstZone = useRef<Zone | null>(zone);
  const focusRow = (row: Zone) => {
    const node = nodes.get(lastIn.current[row]);
    const tag = node ? findNodeHandle(node) : null;
    if (tag != null) {
      try {
        FocusManager.focus(tag);
      } catch {
        // stays where it is
      }
    }
  };
  const focusNow = useRef(focusRow);
  focusNow.current = focusRow;
  useEffect(() => {
    if (zone === firstZone.current) return; // the first focus comes from hasTVPreferredFocus
    firstZone.current = null;
    focusNow.current(zone);
  }, [zone]);
  const hadMenu = useRef(menuOpen);
  useEffect(() => {
    if (hadMenu.current && !menuOpen) focusNow.current(zone);
    hadMenu.current = menuOpen;
  }, [menuOpen, zone]);
  const own = (row: Zone, key: string) => ({
    focusable: zone === row,
    preferred: zone === row && lastIn.current[row] === key && firstZone.current === row,
    nodeRef: (node: View | null) => nodes.set(key, node),
    onFocus: () => (lastIn.current[row] = key),
  });

  const top: ButtonSpec[] = [
    {key: 'subtitles', icon: 'subtitlesBox', label: 'Subtitles', onPress: () => onMenu('subtitles')},
    {key: 'audio', icon: 'musicNote', label: 'Audio', onPress: () => onMenu('audio')},
    {key: 'quality', icon: 'highQuality', label: 'Quality', onPress: () => onMenu('quality')},
  ];
  // ⏮ and ⏭ at the ends for the episodes beside this one; inside them, the web's chapter buttons for a film with
  // chapters. As on Android.
  const middle: ButtonSpec[] = [
    ...(s.info?.prev
      ? [{key: 'episodePrev', icon: 'skipPrevious', label: 'Previous episode', onPress: () => onEpisode(false)} as const]
      : []),
    ...(chapters
      ? [{key: 'chapterPrev', icon: 'chapterPrev', label: 'Previous chapter', onPress: () => onChapter(false)} as const]
      : []),
    {key: 'back', icon: 'rewindRing', label: `Back ${SKIP_BACK_S} seconds`, onPress: onBack, amount: SKIP_BACK_S},
    {
      key: 'play',
      icon: s.playing ? 'pauseCircle' : 'playCircle',
      label: s.playing ? 'Pause' : 'Play',
      onPress: onPlay,
    },
    {
      key: 'forward',
      icon: 'forwardRing',
      label: `Forward ${SKIP_FORWARD_S} seconds`,
      onPress: onForward,
      amount: SKIP_FORWARD_S,
    },
    ...(chapters
      ? [{key: 'chapterNext', icon: 'chapterNext', label: 'Next chapter', onPress: () => onChapter(true)} as const]
      : []),
    ...(s.info?.next
      ? [{key: 'episodeNext', icon: 'skipNextBar', label: 'Next episode', onPress: () => onEpisode(true)} as const]
      : []),
  ];
  const d = s.duration ?? 0;
  // "Intro", "Credits" or the chapter's name after the times, as the web's seek bar says.
  const poster = item?.images?.poster;
  const [noArt, setNoArt] = useState<string | null>(null);
  const art = !!poster && noArt !== poster;
  const place = placeNameAt(usableMarkers(s.info?.markers, d), usableChapters(s.info?.chapters), s.position);

  return (
    <>
      <View style={styles.scrim} pointerEvents="none" />
      <View style={styles.topBar}>
        <Shade from="top" />
        <FocusGroup style={styles.topRow} hold={{left: true, right: true, up: true, down: true}}>
          <RoundButton
            spec={{key: 'leave', icon: 'arrowBack', label: 'Back', onPress: onLeave}}
            {...own('top', 'leave')}
          />
          <View style={styles.titles}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {line ? (
              <Text style={styles.line} numberOfLines={1}>
                {line}
              </Text>
            ) : null}
          </View>
          {top.map(b => (
            <RoundButton key={b.key} spec={b} {...own('top', b.key)} />
          ))}
        </FocusGroup>
      </View>
      <View style={styles.middle} pointerEvents="box-none">
        <FocusGroup style={styles.middleRow} hold={{left: true, right: true, up: true, down: true}}>
          {/* With an episode on one side only, the other's place is kept, so Play stays in the middle. */}
          {s.info?.next && !s.info.prev ? <View style={styles.middleButton} /> : null}
          {middle.map(b => (
            <MiddleButton key={b.key} spec={b} {...own('buttons', b.key)} />
          ))}
          {s.info?.prev && !s.info.next ? <View style={styles.middleButton} /> : null}
        </FocusGroup>
      </View>
      <FocusGroup style={[styles.seekArea, art ? styles.seekBesideArt : null]} hold={{left: true, right: true, up: true, down: true}}>
        <SeekBar s={s} {...own('seek', 'seek')} />
      </FocusGroup>
      <View style={[styles.bottomBar, art ? styles.barBesideArt : null]}>
        <Text style={styles.times} numberOfLines={1}>
          <Text style={styles.timeNow}>
            {s.timeRemaining && d > 0 ? `-${playerTime(d - s.position)}` : playerTime(s.position)}
          </Text>
          <Text style={styles.timeDim}>{'  ·  '}</Text>
          <Text style={styles.timeDim}>{d > 0 ? playerTime(d) : '--:--'}</Text>
          {place ? <Text style={styles.timeDim}>{`  ·  ${place}`}</Text> : null}
        </Text>
        <FocusGroup hold={{left: true, right: true, up: true, down: true}}>
          <GearButton
            spec={{key: 'gear', icon: 'gear', label: 'Playback settings', onPress: () => onMenu('settings')}}
            {...own('gear', 'gear')}
          />
        </FocusGroup>
      </View>
      {/* The poster (an episode's is its series' or show's) in the bar's left corner, as on the web and Android. */}
      {art ? <RemoteImage path={poster} width={ART_WIDTH} style={styles.art} onError={() => setNoArt(poster)} /> : null}
    </>
  );
}

interface ButtonSpec {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  /** The seconds written in a back or forward button's arrow. */
  amount?: number;
}

interface FocusProps {
  focusable: boolean;
  preferred: boolean;
  nodeRef: (node: View | null) => void;
  onFocus: () => void;
}

/** A button with the focus's light behind it (Media3's, and Compose's in the top bar): drawn by each kind below. */
function useFocusLight(onFocus: () => void) {
  const [focused, setFocused] = useState(false);
  return {
    focused,
    handlers: {
      onFocus: () => {
        setFocused(true);
        onFocus();
      },
      onBlur: () => setFocused(false),
    },
  };
}

/** The top bar's: a 24 dp icon in 48 dp, a round light behind it while focused. */
function RoundButton({spec, focusable, preferred, nodeRef, onFocus}: {spec: ButtonSpec} & FocusProps) {
  const {focused, handlers} = useFocusLight(onFocus);
  return (
    <Pressable
      ref={nodeRef}
      focusable={focusable}
      hasTVPreferredFocus={preferred}
      accessibilityRole="button"
      accessibilityLabel={spec.label}
      onPress={spec.onPress}
      {...handlers}
      style={styles.roundButton}>
      {focused ? <View style={styles.roundLight} /> : null}
      <Icon name={spec.icon} size={24} color="#fff" />
    </Pressable>
  );
}

/** The middle row's: 52 dp, the picture 48 dp (the arrows 52 dp, their seconds inside), a wide round light. */
function MiddleButton({spec, focusable, preferred, nodeRef, onFocus}: {spec: ButtonSpec} & FocusProps) {
  const {focused, handlers} = useFocusLight(onFocus);
  return (
    <Pressable
      ref={nodeRef}
      focusable={focusable}
      hasTVPreferredFocus={preferred}
      accessibilityRole="button"
      accessibilityLabel={spec.label}
      onPress={spec.onPress}
      {...handlers}
      style={styles.middleButton}>
      {focused ? <View style={styles.middleLight} /> : null}
      <Icon name={spec.icon} size={spec.amount != null ? 52 : 48} color="#fff" />
      {spec.amount != null ? <Text style={styles.amount}>{spec.amount}</Text> : null}
    </Pressable>
  );
}

/** ⚙ at the bottom right: a square light while focused (Media3's). */
function GearButton({spec, focusable, preferred, nodeRef, onFocus}: {spec: ButtonSpec} & FocusProps) {
  const {focused, handlers} = useFocusLight(onFocus);
  return (
    <Pressable
      ref={nodeRef}
      focusable={focusable}
      hasTVPreferredFocus={preferred}
      accessibilityRole="button"
      accessibilityLabel={spec.label}
      onPress={spec.onPress}
      {...handlers}
      style={[styles.gearButton, focused && styles.gearLight]}>
      <Icon name={spec.icon} size={24} color="#fff" />
    </Pressable>
  );
}

/** Media3's time bar: a thin line across the screen, white up to here, its dot bigger while focused. */
function SeekBar({s, focusable, preferred, nodeRef, onFocus}: {s: PlayerState} & FocusProps) {
  const {focused, handlers} = useFocusLight(onFocus);
  const d = s.duration ?? 0;
  const fraction = d > 0 ? Math.min(1, Math.max(0, s.position / d)) : 0;
  const chapters = usableChapters(s.info?.chapters);
  // The intro and end credits as lighter bands, as on the web; the played part covers them.
  const bands = markerSpans(usableMarkers(s.info?.markers, d), d);
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / d) * 100))}%` as const;
  return (
    <Pressable
      accessibilityRole="adjustable"
      accessibilityLabel="Position"
      ref={nodeRef}
      focusable={focusable}
      hasTVPreferredFocus={preferred}
      {...handlers}
      style={styles.seekHit}>
      <View style={styles.track}>
        {bands.map(b => (
          <View key={b.from} style={[styles.band, {left: `${b.from * 100}%`, width: `${(b.to - b.from) * 100}%`}]} />
        ))}
        <View style={[styles.fill, {width: `${fraction * 100}%`}]} />
        {d > 0 ? chapters.slice(1).map(c => <View key={c.start} style={[styles.tick, {left: pct(c.start)}]} />) : null}
      </View>
      <View style={[styles.thumb, focused && styles.thumbFocused, {left: `${fraction * 100}%`}]} />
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
  const [noPicture, setNoPicture] = useState(false);
  const picture = next.images?.thumb;
  return (
    <View style={styles.upNext}>
      <View style={styles.upNextRow}>
        {picture && !noPicture ? (
          <RemoteImage
            path={picture}
            width={UP_NEXT_PICTURE}
            style={styles.upNextPicture}
            onError={() => setNoPicture(true)}
          />
        ) : null}
        <View style={styles.upNextWords}>
          <Text style={styles.upNextLabel}>Up next</Text>
          <Text style={styles.upNextTitle} numberOfLines={2}>
            {[episodeLabel(next), next.title].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      <FocusGroup style={styles.upNextButtons} hold={{left: true, right: true, up: true, down: true}}>
        <CardButton label={`Play now (${seconds})`} icon="play" onPress={onPlay} preferred filled />
        <CardButton label={fromCredits ? 'Watch credits' : 'Cancel'} onPress={onCancel} />
      </FocusGroup>
    </View>
  );
}

const UP_NEXT_PICTURE = 112;
const CUE_FONT = Math.round(Dimensions.get('window').height * CUE_SIZE);

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  restingDim: {backgroundColor: 'rgba(0,0,0,0.45)'},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  // The controls, in the Android app's sizes (Media3's controls, Compose's top bar; dp here as there).
  scrim: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)'},
  topBar: {position: 'absolute', top: 0, left: 0, right: 0, padding: 4},
  topRow: {flexDirection: 'row', alignItems: 'center'},
  titles: {flex: 1, paddingHorizontal: 4},
  title: {color: '#fff', fontSize: 16, fontWeight: '500'},
  line: {color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 1},
  roundButton: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  roundLight: {
    position: 'absolute',
    left: 4,
    top: 4,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.36)',
  },
  middle: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  middleRow: {flexDirection: 'row', alignItems: 'center'},
  middleButton: {width: 52, height: 52, marginHorizontal: 5, alignItems: 'center', justifyContent: 'center'},
  middleLight: {
    position: 'absolute',
    left: -10.5,
    top: -10.5,
    width: 73,
    height: 73,
    borderRadius: 36.5,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  amount: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 18,
    color: '#fff',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  seekArea: {position: 'absolute', left: 8, right: 8, bottom: 64},
  seekBesideArt: {left: 8 + ART_ROOM},
  barBesideArt: {paddingLeft: 14 + ART_ROOM},
  art: {position: 'absolute', left: ART_MARGIN, bottom: ART_MARGIN, width: ART_WIDTH, height: ART_WIDTH * 1.5, borderRadius: 4},
  seekHit: {height: 24, justifyContent: 'center'},
  track: {height: 4, backgroundColor: 'rgba(255,255,255,0.2)'},
  // The played part and the thumb in the app's orange, as the web player's seek bar.
  fill: {position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: Palette.accent},
  band: {position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.28)'},
  tick: {position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: 'rgba(0,0,0,0.7)'},
  thumb: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    top: 6,
    backgroundColor: Palette.accent,
  },
  thumbFocused: {width: 16, height: 16, borderRadius: 8, marginLeft: -8, top: 4},
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 14,
    paddingRight: 2,
    backgroundColor: 'rgba(0,0,0,0.69)',
  },
  times: {flexShrink: 1, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums']},
  timeNow: {color: '#fff'},
  timeDim: {color: 'rgba(255,255,255,0.7)'},
  gearButton: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  gearLight: {backgroundColor: 'rgba(255,255,255,0.12)'},
  cues: {position: 'absolute', left: 60, right: 60, alignItems: 'center'},
  cuesBottom: {bottom: 34},
  cuesRaised: {bottom: 100},
  cuesTop: {top: 30},
  cueLine: {
    color: '#fff',
    fontSize: CUE_FONT,
    lineHeight: Math.round(CUE_FONT * 1.28),
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 8,
    marginTop: 2,
  },
  italic: {fontStyle: 'italic'},
  bold: {fontWeight: '700'},
  skip: {
    position: 'absolute',
    right: 24,
    bottom: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  skipRaised: {bottom: 112},
  skipText: {color: '#000', fontSize: Type.body, fontWeight: '700', marginRight: 6},
  upNext: {
    position: 'absolute',
    right: 24,
    bottom: 24,
    width: 360,
    padding: 16,
    borderRadius: 10,
    backgroundColor: 'rgba(25,28,32,0.96)',
  },
  upNextRow: {flexDirection: 'row', alignItems: 'center'},
  upNextPicture: {width: UP_NEXT_PICTURE, height: (UP_NEXT_PICTURE * 9) / 16, borderRadius: 6, marginRight: 12},
  upNextWords: {flex: 1},
  upNextLabel: {color: Palette.accent, fontSize: Type.small, fontWeight: '700'},
  upNextTitle: {color: Palette.text, fontSize: Type.body, fontWeight: '600', marginTop: 4},
  upNextButtons: {flexDirection: 'row', marginTop: 12},
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  notePill: {top: 72},
  statusPill: {bottom: 96},
  pillText: {color: '#fff', fontSize: Type.small},
});
