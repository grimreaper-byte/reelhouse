// Live TV's guide (Tvheadend's EPG), as the Android TV app's (ui/livetv/GuideScreen.kt on a wide screen): the days
// along the top, then a grid of channels against time with a line at "now", loading more hours as it's scrolled on,
// and what the programme with the focus is underneath. Up and Down keep to one time (what's on now, or one further on),
// so the highlight goes straight down the channels. OK on a programme opens its details, with Watch and, for accounts
// allowed to, Record / Cancel recording / Stop recording and the series recording; OK on a channel plays it. Radio is
// the same guide with its stations, and Listen instead of Watch.

import React, {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {FlatList, LayoutChangeEvent, Pressable, StyleSheet, Text, View} from 'react-native';
import {Channel, Programme} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useFocusKey, useScreen} from '../focus/screenFocus';
import {BACK_OVERLAY, useBack} from '../focus/useBack';
import {
  airing,
  cancelSeriesText,
  channelTitle,
  clock,
  dayChip,
  dayLabel,
  DAYS,
  episodeText,
  firstHighlight,
  genreColour,
  genreGroup,
  GuideRow,
  guideRows,
  halfHours,
  KeptTime,
  keptTime,
  lengthText,
  markedRecording,
  minutes,
  mix,
  near,
  past,
  programmeAt,
  RECORD_ACTION_LABELS,
  recordAction,
  RecordAction,
  recordingLabel,
  scrollToShow,
  SERIES_ACTION_LABELS,
  seriesAction,
  SeriesAction,
  showName,
  span,
  timeSpan,
} from '../livetv/guide';
import {GuideModel} from '../livetv/GuideModel';
import {Value} from '../livetv/value';
import {useNav} from '../nav/Nav';
import {useConnection, useServices} from '../services';
import {Chip} from './components/Chip';
import {ConfirmBox} from './components/ConfirmBox';
import {CardButton} from './components/PlayerParts';
import {RemoteImage} from './components/RemoteImage';
import {useToast} from './components/Toast';
import {Palette, Type} from './theme';

const REFRESH_MS = 60_000;
const PX_PER_MIN = 4; // 30 minutes = 120
const ROW_H = 50;
const RULER_H = 26;
const CHANNEL_W = 150;
const EDGE = 24;
const GAP = 3;
const NEAR_END_PX = 600;
const TITLE_ROOM = 56;
const HOUR_PX = 60 * PX_PER_MIN;

type Node = React.ElementRef<typeof Pressable> | null;

/** What has the focus in the grid: a programme, or a channel without guide information (by its uuid). */
type Highlight = number | string | null;

export function GuideScreen({radio}: {radio: boolean}) {
  const {api} = useServices();
  const nav = useNav();
  const toast = useToast();
  const screen = useScreen();
  const conn = useConnection();
  const base = conn.route?.baseUrl ?? null;
  const model = useMemo(() => new GuideModel(api, radio), [api, radio]);
  const s = useSyncExternalStore(model.subscribe, model.getState);
  const active = screen?.active ?? true;

  // The hours on screen are read again every minute while it's shown, as soon as it's back on top, and for a new route.
  useEffect(() => {
    if (base) model.reload();
  }, [base, model]);
  useEffect(() => {
    if (!active) return;
    if (model.getState().loaded) model.reload();
    const t = setInterval(() => model.reload(), REFRESH_MS);
    return () => clearInterval(t);
  }, [active, model]);
  useEffect(() => {
    if (!s.message) return;
    toast(s.message);
    model.messageShown();
  }, [s.message, toast, model]);

  const [open, setOpen] = useState<Programme | null>(null);
  const [cancelling, setCancelling] = useState<Programme | null>(null);
  // A box closed: the focus goes back to the programme it was about (Vega leaves it nowhere).
  const backTo = useCallback(
    (p: Programme) => {
      setTimeout(() => screen?.memory.focusKey(`p-${p.id}`), 0);
    },
    [screen],
  );
  const highlight = useMemo(() => new Value<Highlight>(null), []);
  const rows = useMemo(() => guideRows(s.channels, s.events), [s.channels, s.events]);
  const first = useMemo(() => firstHighlight(rows, s.now, s.from), [rows, s.now, s.from]);

  const verb = radio ? 'Listen' : 'Watch';
  const play = useCallback(
    (c: Channel) => nav.push({name: 'live', channel: c.uuid, radio: !!c.radio || radio}),
    [nav, radio],
  );

  let body: React.ReactNode;
  if (!s.loaded && s.error) {
    body = <Message text={s.error} action="Try again" onAction={() => model.reload()} />;
  } else if (!s.loaded) {
    body = <Message text="Loading the guide…" />;
  } else if (s.channels.length === 0) {
    body = (
      <Message
        text={
          radio
            ? 'No radio stations. Tvheadend gives radio stations a channel tag such as “Radio channels” when it maps them; stations without one show here once they’ve been played.'
            : 'No channels. Tvheadend has no channels this server’s account may watch.'
        }
      />
    );
  } else {
    body = (
      <>
        <Grid
          model={model}
          rows={rows}
          from={s.from}
          to={s.to}
          now={s.now}
          generation={s.generation}
          firstId={first?.id ?? null}
          verb={verb}
          onPlay={play}
          onOpen={setOpen}
          highlight={highlight}
        />
        <View style={styles.divider} />
        <Highlighted highlight={highlight} channels={s.channels} events={s.events} first={first} from={s.from} now={s.now} verb={verb} />
      </>
    );
  }

  const openNow = open ? s.events.find(e => e.id === open.id) ?? open : null;
  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.title}>{radio ? 'Radio' : 'Live TV'}</Text>
        {s.loaded && s.channels.length > 0 ? <DayChips day={s.day} now={s.now} onPick={d => model.pickDay(d)} /> : null}
      </View>
      {body}
      {openNow ? (
        <ProgrammeBox
          p={openNow}
          channel={s.channels.find(c => c.uuid === openNow.channel) ?? null}
          now={Math.floor(Date.now() / 1000)}
          canRecord={s.canRecord}
          canRecordSeries={s.canRecordSeries}
          verb={verb}
          onPlay={c => {
            setOpen(null);
            play(c);
          }}
          onRecord={a => {
            setOpen(null);
            backTo(openNow);
            model.record(openNow, a).catch(() => {});
          }}
          onSeries={a => {
            setOpen(null);
            if (a === 'cancelSeries') {
              setCancelling(openNow);
            } else {
              backTo(openNow);
              model.series(openNow, a, s.channels.find(c => c.uuid === openNow.channel)?.name ?? null).catch(() => {});
            }
          }}
          onClose={() => {
            setOpen(null);
            backTo(openNow);
          }}
        />
      ) : null}
      {cancelling ? (
        <ConfirmBox
          title="Cancel this series recording?"
          text={cancelSeriesText(showName(cancelling.title))}
          yes="Cancel series recording"
          no="Keep it"
          onYes={() => {
            const p = cancelling;
            setCancelling(null);
            backTo(p);
            model.series(p, 'cancelSeries', null).catch(() => {});
          }}
          onNo={() => {
            setCancelling(null);
            backTo(cancelling);
          }}
        />
      ) : null}
    </View>
  );
}

function Message({text, action, onAction}: {text: string; action?: string; onAction?: () => void}) {
  return (
    <View style={styles.message}>
      <Text style={styles.messageText}>{text}</Text>
      {action && onAction ? (
        <View style={styles.messageButton}>
          <CardButton label={action} onPress={onAction} preferred filled />
        </View>
      ) : null}
    </View>
  );
}

function DayChips({day, now, onPick}: {day: number; now: number; onPick: (d: number) => void}) {
  // Coming up from the grid, the focus goes to the day showing.
  const [entry, setEntry] = useState<React.ElementRef<typeof Pressable> | null>(null);
  return (
    <FocusGroup style={styles.chips} entry={entry} remember={false} hold={{right: true, up: true}}>
      {Array.from({length: DAYS}, (_, i) => (
        <Chip
          key={i}
          label={dayChip(i, now)}
          selected={i === day}
          onPress={() => onPick(i)}
          focusKey={`day-${i}`}
          nodeRef={i === day ? setEntry : undefined}
        />
      ))}
    </FocusGroup>
  );
}

// ---------- the grid ----------

interface GridProps {
  model: GuideModel;
  rows: GuideRow[];
  from: number;
  to: number;
  now: number;
  generation: number;
  /** Where the focus starts: what's on now on the first channel. */
  firstId: number | null;
  verb: string;
  onPlay: (c: Channel) => void;
  onOpen: (p: Programme) => void;
  highlight: Value<Highlight>;
}

const rowLayout = (_: unknown, index: number) => ({length: ROW_H, offset: ROW_H * index, index});

function Grid({model, rows, from, to, now, generation, firstId, verb, onPlay, onOpen, highlight}: GridProps) {
  // How far along the hours the grid is scrolled (px); a new day starts from its beginning.
  const [scroll, setScroll] = useState(0);
  const [viewport, setViewport] = useState(0);
  const scrollRef = useRef(0);
  scrollRef.current = scroll;
  const total = ((to - from) / 60) * PX_PER_MIN;
  const maxScroll = Math.max(0, total - viewport);

  useEffect(() => {
    setScroll(0);
  }, [generation]);
  // Today's guide moves on with the time: the scroll moves back as much, so the hours on screen stay where they are.
  const lastFrom = useRef(from);
  useEffect(() => {
    if (from > lastFrom.current) setScroll(x => Math.max(0, x - ((from - lastFrom.current) / 60) * PX_PER_MIN));
    lastFrom.current = from;
  }, [from]);
  // More hours as the end comes near.
  useEffect(() => {
    if (viewport > 0 && scroll + viewport > total - NEAR_END_PX) model.loadMore().catch(() => {});
  }, [scroll, viewport, total, model]);

  const onLayout = (e: LayoutChangeEvent) => setViewport(e.nativeEvent.layout.width - CHANNEL_W - EDGE);

  // The time Up and Down keep to: from the programme Left or Right, or the start, put the focus on.
  const kept = useMemo(() => new Value<KeptTime>({now: true, time: 0}), []);
  useEffect(() => kept.set({now: true, time: 0}), [kept, generation]); // another day: not the last one's hours
  // The programme with the focus is brought into sight; going up and down, the hours on screen stay as they are.
  const show = useCallback(
    (p: Programme, upDown: boolean) => {
      const sp = span(p, from, to);
      const start = sp.startMin * PX_PER_MIN;
      const end = sp.endMin * PX_PER_MIN;
      const x = scrollToShow(scrollRef.current, start, end, viewport, Math.max(0, total - viewport), upDown, TITLE_ROOM);
      if (x !== scrollRef.current) setScroll(x);
      if (!upDown) kept.set(keptTime(p, now, from + (x / PX_PER_MIN) * 60));
      highlight.set(p.id);
    },
    [from, to, now, viewport, total, kept, highlight],
  );
  // Down from the days goes to the first channel's programme at that time, not to the channel's name.
  const [top, setTop] = useState<Node>(null);
  const showSilent = useCallback((c: Channel) => highlight.set(c.uuid), [highlight]);
  // Only the hours near those on screen are drawn, an hour at a time: each row that comes into sight is quicker to make.
  const firstHour = Math.floor(scroll / HOUR_PX);
  const a = from + (firstHour - 1) * 3600;
  const b = from + (firstHour + 2 + Math.ceil(viewport / HOUR_PX)) * 3600;

  const times = halfHours(from, to);
  const shownDay = dayLabel(from + Math.floor((scroll / PX_PER_MIN) * 60), now);
  const nowPx = ((now - from) / 60) * PX_PER_MIN - scroll;

  return (
    <View style={styles.grid} onLayout={onLayout}>
      <View style={styles.ruler}>
        <Text style={styles.rulerDay} numberOfLines={1}>
          {shownDay}
        </Text>
        <View style={styles.rulerTimes}>
          {times.map(t => (
            <Text
              key={t}
              style={[styles.rulerTime, {left: ((t - from) / 60) * PX_PER_MIN - scroll}]}
              numberOfLines={1}>
              {clock(t)}
            </Text>
          ))}
        </View>
      </View>
      <FocusGroup style={styles.rows}>
        <FocusGroup style={styles.rows} entry={top} remember={false}>
          <FlatList
            data={rows}
            keyExtractor={r => r.channel.uuid}
            getItemLayout={rowLayout}
            showsVerticalScrollIndicator={false}
            initialNumToRender={8}
            maxToRenderPerBatch={4}
            updateCellsBatchingPeriod={16}
            windowSize={5}
            renderItem={({item, index}) => (
              <Row
                row={item}
                onEntry={index === 0 ? setTop : undefined}
                from={from}
                to={to}
                now={now}
                scroll={scroll}
                a={a}
                b={b}
                kept={kept}
                firstId={firstId}
                verb={verb}
                onPlay={onPlay}
                onOpen={onOpen}
                onFocus={show}
                onFocusSilent={showSilent}
              />
            )}
          />
        </FocusGroup>
        {nowPx >= 0 && nowPx <= viewport ? (
          <View pointerEvents="none" style={[styles.nowLine, {left: CHANNEL_W + nowPx}]} />
        ) : null}
      </FocusGroup>
    </View>
  );
}

interface RowProps {
  row: GuideRow;
  from: number;
  to: number;
  now: number;
  scroll: number;
  /** The hours drawn. */
  a: number;
  b: number;
  kept: Value<KeptTime>;
  firstId: number | null;
  verb: string;
  onPlay: (c: Channel) => void;
  onOpen: (p: Programme) => void;
  /** A programme has the focus; whether it's where Up and Down lead to on this channel. */
  onFocus: (p: Programme, upDown: boolean) => void;
  onFocusSilent: (c: Channel) => void;
  /** Hears which view the focus goes to on this channel. */
  onEntry?: (node: Node) => void;
}

const Row = React.memo(function Row(props: RowProps) {
  const {row, from, to, now, scroll, a, b, kept, firstId, verb, onPlay, onOpen, onFocus, onFocusSilent, onEntry} = props;
  const programmes = useMemo(() => near(row.programmes, a, b), [row, a, b]);
  // Where the focus goes when it comes to this channel from the one above or below (or from the channel's name): the
  // programme at the time kept to. Vega's own choice, whatever is nearest, drifted along the hours.
  const entryId = useSyncExternalStore(kept.subscribe, () => {
    const k = kept.get();
    return programmeAt(programmes, k.now ? now : k.time)?.id ?? null;
  });
  const [entry, setEntry] = useState<Node>(null);
  useEffect(() => onEntry?.(entry), [onEntry, entry]);
  const entryRef = useRef(entryId);
  entryRef.current = entryId;
  const focused = useCallback((p: Programme) => onFocus(p, p.id === entryRef.current), [onFocus]);
  return (
    <View style={styles.row}>
      <ChannelCell channel={row.channel} verb={verb} onPress={() => onPlay(row.channel)} />
      {row.programmes.length === 0 ? (
        <Silent channel={row.channel} verb={verb} onPress={onPlay} onFocus={onFocusSilent} />
      ) : (
        <FocusGroup style={styles.timeline} entry={entry} remember={false}>
          <View style={[styles.hours, {left: -scroll, width: ((to - from) / 60) * PX_PER_MIN}]}>
            {programmes.map(p => {
              const sp = span(p, from, to);
              if (sp.endMin <= sp.startMin) return null;
              const left = sp.startMin * PX_PER_MIN;
              const width = Math.max(4, (sp.endMin - sp.startMin) * PX_PER_MIN - GAP);
              return (
                <Block
                  key={p.id}
                  p={p}
                  left={left}
                  width={width}
                  // Partly scrolled off to the left: its title moves along to stay in sight.
                  shift={Math.min(Math.max(0, scroll - left), Math.max(0, width - TITLE_ROOM))}
                  now={now}
                  first={p.id === firstId}
                  nodeRef={p.id === entryId ? setEntry : undefined}
                  onPress={onOpen}
                  onFocus={focused}
                />
              );
            })}
          </View>
        </FocusGroup>
      )}
    </View>
  );
});

/** The row of a channel without guide information: the focus passes over it as over a programme; OK plays the channel. */
function Silent({channel, verb, onPress, onFocus}: {channel: Channel; verb: string; onPress: (c: Channel) => void; onFocus: (c: Channel) => void}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`none-${channel.uuid}`);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="button"
      accessibilityLabel={`${verb} ${channel.name}, no guide information`}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus(channel);
      }}
      onBlur={() => setFocused(false)}
      onPress={() => onPress(channel)}
      style={[styles.timeline, styles.silent, focused && styles.focused]}>
      <Text style={[styles.noGuide, focused && styles.onAccent]}>No guide information</Text>
    </Pressable>
  );
}

function ChannelCell({channel, verb, onPress}: {channel: Channel; verb: string; onPress: () => void}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`ch-${channel.uuid}`);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="button"
      accessibilityLabel={`${verb} ${channel.name}`}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.channel, focused && styles.focused]}>
      <ChannelLogo channel={channel} size={36} />
      <View style={styles.channelText}>
        {channel.number != null ? (
          <Text style={[styles.channelNumber, focused && styles.onAccent]}>{channel.number}</Text>
        ) : null}
        <Text style={[styles.channelName, focused && styles.onAccent]} numberOfLines={2}>
          {channel.name}
        </Text>
      </View>
    </Pressable>
  );
}

/** A channel's logo, or its first letters when it has none (or it can't be shown). */
export function ChannelLogo({channel, size}: {channel: Channel; size: number}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [channel.icon]);
  return (
    <View style={[styles.logo, {width: size, height: size}]}>
      {channel.icon && !failed ? (
        <RemoteImage
          path={channel.icon}
          width={size}
          resizeMode="contain"
          placeholder="transparent"
          onError={() => setFailed(true)}
          style={{width: size * 0.84, height: size * 0.84}}
        />
      ) : (
        <Text style={[styles.logoLetters, {fontSize: Math.round(size / 3)}]}>{channel.name.slice(0, 2)}</Text>
      )}
    </View>
  );
}

interface BlockProps {
  p: Programme;
  left: number;
  width: number;
  shift: number;
  now: number;
  first: boolean;
  nodeRef?: (node: Node) => void;
  onPress: (p: Programme) => void;
  onFocus: (p: Programme) => void;
}

const Block = React.memo(function Block({p, left, width, shift, now, first, nodeRef, onPress, onFocus}: BlockProps) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`p-${p.id}`, first);
  const keyRef = key.ref;
  const ref = useCallback(
    (node: Node) => {
      keyRef(node);
      nodeRef?.(node);
    },
    [keyRef, nodeRef],
  );
  const base = airing(p, now) ? Palette.elevated3 : Palette.elevated2;
  const colour = genreColour(genreGroup(p));
  const fill = focused ? Palette.accent : colour ? mix(base, colour, 0.3) : base;
  const marked = markedRecording(p);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={`${p.title}, ${timeSpan(p)}`}
      hasTVPreferredFocus={key.preferred}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus(p);
      }}
      onBlur={() => setFocused(false)}
      onPress={() => onPress(p)}
      style={[
        styles.block,
        {left, width, backgroundColor: fill},
        past(p, now) && !focused && styles.past,
        marked && !focused && styles.blockMarked,
      ]}>
      {p.dvr?.state === 'recording' ? <View style={styles.recordingBar} /> : null}
      <View style={[styles.blockText, {paddingLeft: 8 + shift}]}>
        <View style={styles.blockTitleRow}>
          {marked ? <View style={styles.recDot} /> : null}
          <Text style={[styles.blockTitle, focused && styles.onAccent]} numberOfLines={1}>
            {p.title}
          </Text>
        </View>
        <Text style={[styles.blockTime, focused && styles.onAccentDim]} numberOfLines={1}>
          {timeSpan(p)}
        </Text>
      </View>
    </Pressable>
  );
});

/** What has the focus, under the grid: a programme, or a channel without guide information. */
function Highlighted({
  highlight,
  channels,
  events,
  first,
  from,
  now,
  verb,
}: {
  highlight: Value<Highlight>;
  channels: Channel[];
  events: Programme[];
  first: Programme | null;
  from: number;
  now: number;
  verb: string;
}) {
  const on = useSyncExternalStore(highlight.subscribe, highlight.get);
  const silent = typeof on === 'string' ? channels.find(c => c.uuid === on) : undefined;
  if (silent) {
    return (
      <View style={styles.summary}>
        <Text style={[styles.summaryTitle, styles.silentTitle]}>{channelTitle(silent)}</Text>
        <Text style={styles.summaryText}>{`No guide information. Press OK to ${verb.toLowerCase()}.`}</Text>
      </View>
    );
  }
  const p = events.find(e => e.id === on && e.stop > from) ?? first;
  return p ? <Summary p={p} channel={channels.find(c => c.uuid === p.channel) ?? null} now={now} /> : null;
}

/** The programme with the focus, under the grid: when, what, and its description. */
function Summary({p, channel, now}: {p: Programme; channel: Channel | null; now: number}) {
  const day = dayLabel(p.start, now);
  const line = [channel?.name, episodeText(p), p.subtitle, lengthText(p, now)].filter(Boolean).join(' · ');
  const colour = genreColour(genreGroup(p));
  return (
    <View style={styles.summary}>
      <View style={styles.summaryHead}>
        <Text style={styles.summaryWhen}>{(day === 'Today' ? '' : `${day}, `) + timeSpan(p)}</Text>
        <Text style={styles.summaryTitle} numberOfLines={1}>
          {p.title}
        </Text>
        {p.dvr ? <Text style={styles.summaryRec}>{recordingLabel(p.dvr)}</Text> : null}
      </View>
      <View style={styles.summaryLineRow}>
        <Text style={styles.summaryLine} numberOfLines={1}>
          {line}
        </Text>
        {p.genreName ? (
          <View style={styles.genre}>
            <View style={[styles.genreDot, {backgroundColor: colour ?? Palette.textFaint}]} />
            <Text style={styles.summaryLine}>{p.genreName}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.summaryText} numberOfLines={3}>
        {p.description || p.summary || 'No description.'}
      </Text>
    </View>
  );
}

// ---------- a programme's details ----------

function ProgrammeBox({
  p,
  channel,
  now,
  canRecord,
  canRecordSeries,
  verb,
  onPlay,
  onRecord,
  onSeries,
  onClose,
}: {
  p: Programme;
  channel: Channel | null;
  now: number;
  canRecord: boolean;
  canRecordSeries: boolean;
  verb: string;
  onPlay: (c: Channel) => void;
  onRecord: (a: RecordAction) => void;
  onSeries: (a: SeriesAction) => void;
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
  const action = recordAction(p, now, canRecord);
  const series = seriesAction(p, now, canRecordSeries);
  const watch = airing(p, now) && channel != null;
  const sub = [episodeText(p), p.subtitle].filter(Boolean).join(' · ');
  const note =
    !canRecord && !past(p, now)
      ? 'Your account can’t schedule recordings.'
      : p.dvr?.canChange === false && !past(p, now)
      ? p.dvr.series
        ? 'Someone else has a series recording of this; only they or an admin can change it.'
        : 'Someone else set this recording; only they or an admin can cancel it.'
      : null;
  return (
    <View style={styles.scrim}>
      <View style={styles.box}>
        <View style={styles.boxHead}>
          {channel ? <ChannelLogo channel={channel} size={44} /> : null}
          <View style={styles.boxHeadText}>
            <Text style={styles.boxTitle} numberOfLines={2}>
              {p.title}
            </Text>
            <Text style={styles.boxLine}>
              {[channel ? channelTitle(channel) : null, `${dayLabel(p.start, now)}, ${timeSpan(p)}`, `${minutes(p)} min`]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        </View>
        {sub ? <Text style={styles.boxSub}>{sub}</Text> : null}
        {p.genreName ? (
          <View style={[styles.genre, styles.boxGenre]}>
            <View style={[styles.genreDot, {backgroundColor: genreColour(genreGroup(p)) ?? Palette.textFaint}]} />
            <Text style={styles.summaryLine}>{p.genreName}</Text>
          </View>
        ) : null}
        {p.dvr ? <Text style={styles.boxRec}>{recordingLabel(p.dvr)}</Text> : null}
        <Text style={styles.boxText} numberOfLines={8}>
          {p.description || p.summary || 'No description.'}
        </Text>
        {note ? <Text style={styles.boxNote}>{note}</Text> : null}
        <FocusGroup style={styles.boxButtons} hold={{left: true, right: true, up: true, down: true}}>
          {watch && channel ? (
            <CardButton label={verb} icon="play" onPress={() => onPlay(channel)} preferred filled />
          ) : null}
          {action ? (
            <CardButton
              label={RECORD_ACTION_LABELS[action]}
              icon={action === 'record' || action === 'restore' ? 'record' : undefined}
              onPress={() => onRecord(action)}
              preferred={!watch}
            />
          ) : null}
          {series ? <CardButton label={SERIES_ACTION_LABELS[series]} onPress={() => onSeries(series)} /> : null}
          <CardButton label="Close" onPress={onClose} preferred={!watch && !action} />
        </FocusGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  top: {flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: EDGE},
  title: {color: Palette.text, fontSize: Type.title + 2, fontWeight: '700', marginRight: 20},
  chips: {flexDirection: 'row', alignItems: 'center'},
  message: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 80},
  messageText: {color: Palette.textDim, fontSize: Type.body, textAlign: 'center', lineHeight: 22},
  messageButton: {marginTop: 16},
  grid: {flex: 1, paddingLeft: EDGE},
  ruler: {flexDirection: 'row', height: RULER_H, alignItems: 'center'},
  rulerDay: {width: CHANNEL_W, color: Palette.textDim, fontSize: Type.small, fontWeight: '600'},
  rulerTimes: {flex: 1, height: RULER_H, overflow: 'hidden'},
  rulerTime: {position: 'absolute', top: 5, color: Palette.textDim, fontSize: Type.small, paddingLeft: 6, width: 120},
  rows: {flex: 1},
  row: {flexDirection: 'row', height: ROW_H, paddingVertical: 2},
  channel: {
    width: CHANNEL_W - 8,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 6,
    backgroundColor: Palette.elevated,
    paddingHorizontal: 6,
  },
  channelText: {flex: 1, marginLeft: 8},
  channelNumber: {color: Palette.textFaint, fontSize: 11},
  channelName: {color: Palette.text, fontSize: Type.small, fontWeight: '600'},
  focused: {backgroundColor: Palette.accent},
  onAccent: {color: Palette.accentText},
  onAccentDim: {color: 'rgba(26,19,0,0.75)'},
  logo: {borderRadius: 6, backgroundColor: Palette.elevated2, alignItems: 'center', justifyContent: 'center'},
  logoLetters: {color: Palette.textDim, fontWeight: '700'},
  timeline: {flex: 1, overflow: 'hidden'},
  hours: {position: 'absolute', top: 0, bottom: 0},
  silent: {justifyContent: 'center', borderRadius: 6, marginRight: EDGE},
  silentTitle: {marginLeft: 0},
  noGuide: {color: Palette.textFaint, fontSize: Type.small, marginLeft: 8},
  block: {position: 'absolute', top: 0, bottom: 0, borderRadius: 6, overflow: 'hidden', justifyContent: 'center'},
  blockMarked: {borderWidth: 1, borderColor: Palette.danger},
  past: {opacity: 0.55},
  recordingBar: {position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: Palette.danger},
  blockText: {paddingRight: 6},
  blockTitleRow: {flexDirection: 'row', alignItems: 'center'},
  recDot: {width: 7, height: 7, borderRadius: 4, backgroundColor: Palette.danger, marginRight: 5},
  blockTitle: {color: Palette.text, fontSize: Type.small, fontWeight: '700', flexShrink: 1},
  blockTime: {color: Palette.textDim, fontSize: 11, marginTop: 1},
  nowLine: {position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: Palette.accent},
  divider: {height: 1, backgroundColor: Palette.border},
  summary: {height: 112, paddingHorizontal: EDGE, paddingTop: 8},
  summaryHead: {flexDirection: 'row', alignItems: 'center'},
  summaryWhen: {color: Palette.accent, fontSize: Type.body, fontWeight: '600'},
  summaryTitle: {color: Palette.text, fontSize: Type.body + 1, fontWeight: '700', marginLeft: 10, flexShrink: 1},
  summaryRec: {color: Palette.warn, fontSize: Type.small, fontWeight: '600', marginLeft: 10},
  summaryLineRow: {flexDirection: 'row', alignItems: 'center', marginTop: 2},
  summaryLine: {color: Palette.textDim, fontSize: Type.small},
  genre: {flexDirection: 'row', alignItems: 'center', marginLeft: 10},
  genreDot: {width: 9, height: 9, borderRadius: 5, marginRight: 5},
  summaryText: {color: Palette.textDim, fontSize: Type.small, lineHeight: 18, marginTop: 5},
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
  boxHead: {flexDirection: 'row', alignItems: 'center'},
  boxHeadText: {flex: 1, marginLeft: 12},
  boxTitle: {color: Palette.text, fontSize: Type.title, fontWeight: '700'},
  boxLine: {color: Palette.textDim, fontSize: Type.small, marginTop: 2},
  boxSub: {color: Palette.text, fontSize: Type.body, marginTop: 12},
  boxGenre: {marginLeft: 0, marginTop: 8},
  boxRec: {color: Palette.warn, fontSize: Type.body, fontWeight: '600', marginTop: 8},
  boxText: {color: Palette.textDim, fontSize: Type.body, lineHeight: 21, marginTop: 10},
  boxNote: {color: Palette.textFaint, fontSize: Type.small, marginTop: 10},
  boxButtons: {flexDirection: 'row', flexWrap: 'wrap', marginTop: 18},
});

