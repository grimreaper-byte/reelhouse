// Requests, as in the Android app (ui/requests/RequestsScreen.kt): look a film or show up on TMDB to ask for it, and
// under that every request, newest first, with who asked and when. Here each card is one stop for the remote, and OK
// opens its page (FilmScreen.tsx, or its own when it's on the server), where asking for it and removing it are. The
// list follows other people's changes as they happen.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Dimensions, FlatList, Pressable, StyleSheet, Text, View} from 'react-native';
import {FilmRequest, RequestsResponse} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useProfile, useServices} from '../services';
import {Avatar, Ring, useCardFocus} from './components/Cards';
import {CenteredMessage, EDGE, Loading} from './components/Common';
import {ConfirmBox} from './components/ConfirmBox';
import {FocusButton} from './components/FocusButton';
import {Icon} from './components/Icon';
import {RemoteImage} from './components/RemoteImage';
import {SEARCH_BOX, SearchBox} from './components/SearchBox';
import {useToast} from './components/Toast';
import {gridColumns} from './libraryOptions';
import {
  cardKeys,
  focusAfter,
  GridCard,
  gridLines,
  Line,
  opens,
  requestedDay,
  resultState,
  Search,
  typeAndYear,
} from './requestsModel';
import {RAIL_WIDTH} from './Sidebar';
import {Palette, Type} from './theme';
import {errorText, useLiveReload, useLoad} from './useLoad';

const GAP = 12;
const DEBOUNCE_MS = 400;
const REMOVE_ALL = 'remove-all';
const GONE = 'gone';

export function RequestsScreen() {
  const {api} = useServices();
  const nav = useNav();
  const toast = useToast();
  const screen = useScreen();
  const me = useProfile()?.user;
  const list = useLoad<RequestsResponse>(() => api.requests(), []);
  const {query, setQuery, search, again} = useTitleSearch();
  useLiveReload(
    e => e.kind === 'requests' || e.kind === 'resync',
    () => {
      list.reload(true);
      again();
    },
  );
  const [confirming, setConfirming] = useState(false);
  // Down from the box goes to the first card, the best match (Vega would take the one under the box's middle).
  const [inBox, setInBox] = useState(true);
  const grid = useRef<FlatList<Line>>(null);

  const {columns, cardWidth} = gridColumns(Dimensions.get('window').width - RAIL_WIDTH - EDGE * 2, 104, GAP);
  const requests = list.data?.requests;
  const available = !!list.data?.available;
  const lines = useMemo(() => gridLines(search, requests ?? [], available, columns), [search, requests, available, columns]);
  /** Turned off (or not for this account any more) while it was open. */
  const gone = list.data ? list.error : null;

  const focusSoon = useCallback(
    (key: string) => {
      const t = setTimeout(() => {
        // Not shown any more, say: the box, always there.
        if (screen && !screen.memory.focusKey(key)) screen.memory.focusKey(SEARCH_BOX);
      }, 0);
      return () => clearTimeout(t);
    },
    [screen],
  );

  // The cards changed: the focus goes on to the same card (its line is a new view), or the next when it's gone.
  const keys = cardKeys(lines);
  const shown = keys.join('|');
  const before = useRef<string[]>([]);
  useEffect(() => {
    const was = before.current;
    before.current = keys;
    if (!screen) return;
    const to = focusAfter(was, keys, screen.memory.lastKey);
    if (to === undefined) return;
    // From the sidebar, Right comes back to it.
    screen.memory.focused(to ?? SEARCH_BOX);
    if (screen.holdsFocus()) return focusSoon(to ?? SEARCH_BOX);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  useEffect(() => {
    if (gone && screen?.holdsFocus()) return focusSoon(GONE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  if (!list.data || gone) {
    return (
      <View style={styles.screen}>
        {gone ? (
          <View style={styles.gone}>
            <Text style={styles.note}>{gone}</Text>
            <FocusButton label="Home" focusKey={GONE} onPress={() => nav.goTo({name: 'home'})} style={styles.goneButton} />
          </View>
        ) : list.error ? (
          <CenteredMessage text={list.error} action="Try again" onAction={() => list.reload()} />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  const count = requests?.length ?? 0;
  const removeAll = () => {
    setConfirming(false);
    focusSoon(SEARCH_BOX); // the button goes with the requests
    api
      .removeAllRequests()
      .then(() => toast('Removed all requests'))
      .catch(e => toast(errorText(e)))
      .finally(() => list.reload(true));
  };

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.title}>Requests</Text>
        <Text style={styles.intro} numberOfLines={2}>
          Ask for a movie or TV show that isn’t on the server. When it turns up in a library you can open, its request goes
          by itself.
        </Text>
        {me?.isAdmin && count > 0 ? (
          <FocusButton
            label="Remove all"
            variant="outlined"
            focusKey={REMOVE_ALL}
            onPress={() => setConfirming(true)}
            style={styles.removeAll}
          />
        ) : null}
      </View>
      {available ? (
        <SearchBox
          label="Find a movie or TV show"
          placeholder="Find a movie or TV show to request"
          value={query}
          onChange={setQuery}
          onActive={setInBox}
        />
      ) : (
        <Text style={[styles.note, styles.noteInset]}>
          {me?.isAdmin
            ? "Requests need a TMDB API key: add one in Reelhouse's Settings → Metadata (in a browser)."
            : "Requests need a TMDB API key, which an admin can add in Reelhouse's Settings."}
        </Text>
      )}
      <FlatList
        ref={grid}
        data={lines}
        extraData={inBox}
        keyExtractor={l => l.key}
        renderItem={({item}) => (
          <GridLine
            line={item}
            cardWidth={cardWidth}
            toFirst={inBox}
            onOpen={card => nav.push(opens(card))}
            onFocus={() => item.kind === 'cards' && item.first && grid.current?.scrollToOffset({offset: 0, animated: true})}
          />
        )}
        contentContainerStyle={styles.grid}
        initialNumToRender={6}
        windowSize={7}
        showsVerticalScrollIndicator={false}
      />
      {confirming ? (
        <ConfirmBox
          title="Remove all requests?"
          text={
            count === 1
              ? `The request for “${requests![0].title}” will be removed.`
              : `All ${count} requests, everyone’s, will be removed.`
          }
          yes="Remove all"
          no="Cancel"
          onYes={removeAll}
          onNo={() => {
            setConfirming(false);
            focusSoon(REMOVE_ALL);
          }}
        />
      ) : null}
    </View>
  );
}

/** Looks films and shows up as they're typed. again: quietly once more, for the "Asked for by …" marks. */
function useTitleSearch() {
  const {api} = useServices();
  const active = useScreen()?.active ?? true;
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({kind: 'idle'});
  const generation = useRef(0);
  const done = search.kind === 'done' ? search.query : null;

  const run = useCallback(
    (q: string, quiet: boolean) => {
      const mine = ++generation.current;
      if (!quiet) setSearch({kind: 'searching'});
      api
        .searchTitles(q)
        .then(results => mine === generation.current && setSearch({kind: 'done', query: q, results}))
        .catch(e => !quiet && mine === generation.current && setSearch({kind: 'failed', message: errorText(e)}));
    },
    [api],
  );

  useEffect(() => {
    const q = query.trim();
    generation.current++; // what was asked for before doesn't count any more
    if (!q) {
      setSearch({kind: 'idle'});
      return;
    }
    const timer = setTimeout(() => run(q, false), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, run]);

  const again = useCallback(() => {
    if (done !== null) run(done, true);
  }, [done, run]);

  // Back from a film's page, where it may have been asked for.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) again();
    wasActive.current = active;
  }, [active, again]);

  return {query, setQuery, search, again};
}

function GridLine({
  line,
  cardWidth,
  toFirst,
  onOpen,
  onFocus,
}: {
  line: Line;
  cardWidth: number;
  /** The focus comes into the grid at its first card. */
  toFirst: boolean;
  onOpen: (card: GridCard) => void;
  onFocus: () => void;
}) {
  const [firstCard, setFirstCard] = useState<View | null>(null);
  switch (line.kind) {
    case 'heading':
      return <Text style={styles.heading}>{line.text}</Text>;
    case 'note':
      return <Text style={styles.note}>{line.text}</Text>;
    case 'busy':
      return <ActivityIndicator color={Palette.accent} size="large" style={styles.busy} />;
    case 'cards':
      return (
        <FocusGroup style={styles.row} remember={false} entry={line.first && toFirst ? firstCard : null}>
          {line.cards.map((card, n) => (
            <TitleCard
              key={card.key}
              card={card}
              width={cardWidth}
              nodeRef={line.first && n === 0 ? setFirstCard : undefined}
              onFocus={onFocus}
              onPress={() => onOpen(card)}
            />
          ))}
        </FocusGroup>
      );
  }
}

function TitleCard({
  card,
  width,
  nodeRef,
  onFocus,
  onPress,
}: {
  card: GridCard;
  width: number;
  nodeRef?: (node: View | null) => void;
  onFocus: () => void;
  onPress: () => void;
}) {
  const t = card.title;
  const {focused, props} = useCardFocus({focusKey: card.key, onFocus});
  const {ref} = props;
  const setNode = useCallback(
    (node: View | null) => {
      ref(node);
      nodeRef?.(node);
    },
    [ref, nodeRef],
  );
  const [noPoster, setNoPoster] = useState(false);
  const state = card.kind === 'result' ? resultState(card.title) : null;
  return (
    <Pressable
      {...props}
      ref={setNode}
      onPress={onPress}
      style={{width}}
      accessibilityRole="button"
      accessibilityLabel={t.title}>
      <View style={[styles.picture, {width, height: width * 1.5}]}>
        {t.poster && !noPoster ? (
          <RemoteImage path={t.poster} width={width} onError={() => setNoPoster(true)} style={styles.poster} />
        ) : (
          <>
            <Icon name={t.type === 'show' ? 'tv' : 'film'} size={28} color={Palette.textFaint} />
            <Text style={styles.noPoster} numberOfLines={3}>
              {t.title}
            </Text>
          </>
        )}
        {focused ? <Ring /> : null}
      </View>
      <Text style={[styles.cardTitle, focused && styles.cardTitleFocused]} numberOfLines={1}>
        {t.title}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {typeAndYear(t)}
      </Text>
      {card.kind === 'request' ? <Who request={card.title} /> : null}
      {state ? (
        <Text style={styles.state} numberOfLines={2}>
          {state}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Who asked for it, with their picture, and the day. */
function Who({request}: {request: FilmRequest}) {
  return (
    <>
      <View style={styles.who}>
        <Avatar user={request.user} size={16} />
        <Text style={[styles.sub, styles.whoName]} numberOfLines={1}>
          {request.user.username}
        </Text>
      </View>
      <Text style={styles.day} numberOfLines={1}>
        {requestedDay(request)}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  top: {flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: EDGE, marginTop: 12},
  title: {color: Palette.text, fontSize: 24, fontWeight: '700'},
  intro: {color: Palette.textDim, fontSize: Type.small, flex: 1, marginLeft: 18, maxWidth: 560},
  removeAll: {marginLeft: 'auto'},
  grid: {paddingHorizontal: EDGE, paddingBottom: 32},
  row: {flexDirection: 'row', gap: GAP, paddingTop: 5, marginBottom: 14},
  heading: {color: Palette.text, fontSize: 17, fontWeight: '600', marginTop: 12, marginBottom: 6},
  note: {color: Palette.textDim, fontSize: Type.body, marginBottom: 8},
  noteInset: {marginHorizontal: EDGE, marginTop: 14},
  busy: {marginTop: 24, marginBottom: 12},
  gone: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40},
  goneButton: {marginTop: 16, minWidth: 140},
  picture: {borderRadius: 6, backgroundColor: Palette.elevated2, alignItems: 'center', justifyContent: 'center'},
  poster: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 6},
  noPoster: {color: Palette.textFaint, fontSize: Type.small, textAlign: 'center', marginTop: 6, paddingHorizontal: 6},
  cardTitle: {color: Palette.text, fontSize: Type.body - 1, marginTop: 6},
  cardTitleFocused: {fontWeight: '600'},
  sub: {color: Palette.textDim, fontSize: Type.small},
  who: {flexDirection: 'row', alignItems: 'center', marginTop: 4},
  whoName: {marginLeft: 5, flexShrink: 1},
  day: {color: Palette.textFaint, fontSize: 12, marginTop: 1},
  state: {color: Palette.accent, fontSize: Type.small, fontWeight: '600', marginTop: 2},
});
