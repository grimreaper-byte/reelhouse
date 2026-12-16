// Home, as in the Android TV app (ui/home/HomeScreen.kt): the logo and name, Search and your picture (Settings) at
// the top, then Reelhouse's rows: Continue Watching (with channels), new in each library, Watched by Others,
// Coming soon…

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {HomeResponse, Hub} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useConnection, useContentShown, useProfile, useServices} from '../services';
import {Avatar, ChannelCard, LandscapeCard, PosterCard} from './components/Cards';
import {CardRow, CenteredMessage, EDGE, Loading} from './components/Common';
import {IconButton} from './components/IconButton';
import {cardAfter, cardFocusKey, cardKey, cardOpens, FocusRow, focusRows, rowKey} from './homeRows';
import {Palette} from './theme';
import {useLiveReload, useLoad} from './useLoad';

/** Search in the top bar, always there. */
const TOP_SEARCH = 'top/search';

export function HomeScreen() {
  const {api, connection} = useServices();
  const conn = useConnection();
  const profile = useProfile();
  const nav = useNav();
  const home = useLoad<HomeResponse>(() => api.home(), []);
  // Coming soon turned on or off, or ready after all (Reelhouse asks TMDB for it); what's new in a library shows when
  // Home is next opened.
  useLiveReload(
    e => e.kind === 'library' && e.all,
    () => home.reload(true),
  );
  const hubs = (home.data?.hubs ?? []).filter(h => (h.items ?? []).length > 0);
  // A row whose cards changed is made anew (homeRows.ts); the focus goes back on the card that had it, or the one
  // nearest to it when that card is gone.
  const screen = useScreen();
  const rows = hubs.map(rowKey).join('|');
  const before = useRef<FocusRow[]>([]);
  useEffect(() => {
    const was = before.current;
    before.current = focusRows(hubs);
    if (!screen?.memory.hadFocus) return;
    const to = cardAfter(was, before.current, screen.memory.lastKey);
    if (to !== undefined) screen.memory.focused(to ?? TOP_SEARCH);
    if (!screen.holdsFocus()) return;
    const t = setTimeout(() => {
      // A card far along a row made anew isn't drawn yet: the row's first one then.
      const row = before.current.find(r => r.keys.includes(to ?? ''));
      if (!screen.memory.restore() && row) screen.memory.focusKey(row.keys[0]);
    }, 0);
    return () => clearTimeout(t);
    // Only when the rows change: the screen's own return is ScreenHost's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  // The first row brings the page right to its top: Vega stops a few points short of it, and would spend a press of Up
  // on those before the top bar.
  const page = useRef<ScrollView>(null);
  const toTop = useCallback(() => page.current?.scrollTo({y: 0, animated: true}), []);
  // Up from the rows reaches the top bar anywhere along it, at Search.
  const [searchNode, setSearchNode] = useState<View | null>(null);

  useContentShown(!!home.data || !!home.error || conn.phase === 'offline');

  let body: React.ReactNode;
  if (home.data) {
    body =
      hubs.length === 0 ? (
        <CenteredMessage text="Nothing to show yet. Add libraries in Reelhouse." />
      ) : (
        <ScrollView ref={page} contentContainerStyle={styles.rows} showsVerticalScrollIndicator={false}>
          {hubs.map((hub, n) => (
            <HubRow key={rowKey(hub)} hub={hub} first={n === 0} onFocus={n === 0 ? toTop : undefined} />
          ))}
        </ScrollView>
      );
  } else if (conn.phase === 'offline') {
    body = <CenteredMessage text={conn.problem ?? "Reelhouse can't be reached"} action="Try again" onAction={() => connection.reconnect()} />;
  } else if (home.error) {
    body = <CenteredMessage text={home.error} action="Try again" onAction={() => home.reload()} />;
  } else {
    body = <Loading text={conn.phase === 'connected' ? 'Loading…' : 'Connecting to Reelhouse…'} />;
  }

  return (
    <View style={styles.screen}>
      <FocusGroup style={styles.top} entry={searchNode}>
        <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.brand}>Reelhouse</Text>
        <View style={styles.spacer} />
        <IconButton
          label="Search"
          icon="search"
          focusKey={TOP_SEARCH}
          nodeRef={setSearchNode}
          onPress={() => nav.push({name: 'search'})}
        />
        {profile ? (
          <IconButton
            label="Your account and settings"
            focusKey="top/settings"
            onPress={() => nav.goTo({name: 'settings'})}
            style={styles.avatarButton}>
            {() => <Avatar user={profile.user} size={32} />}
          </IconButton>
        ) : null}
      </FocusGroup>
      {body}
    </View>
  );
}

function HubRow({hub, first, onFocus}: {hub: Hub; first: boolean; onFocus?: () => void}) {
  const nav = useNav();
  return (
    <CardRow
      title={hub.title}
      first={first}
      items={hub.items ?? []}
      keyOf={cardKey}
      renderCard={(item, n) => {
        const focusKey = cardFocusKey(hub, item);
        const isFirst = first && n === 0;
        if (item.channel) {
          const channel = item.channel;
          return (
            <ChannelCard
              channel={channel}
              focusKey={focusKey}
              first={isFirst}
              onFocus={onFocus}
              onPress={() => nav.push({name: 'live', channel: channel.uuid, radio: !!channel.radio})}
            />
          );
        }
        const open = () => nav.push(cardOpens(item));
        return hub.style === 'landscape' ? (
          <LandscapeCard item={item} focusKey={focusKey} first={isFirst} onFocus={onFocus} onPress={open} />
        ) : (
          <PosterCard item={item} focusKey={focusKey} first={isFirst} onFocus={onFocus} onPress={open} />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  top: {flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: EDGE},
  logo: {width: 32, height: 24},
  brand: {color: Palette.text, fontSize: 21, fontWeight: '700', marginLeft: 10, letterSpacing: -0.4},
  spacer: {flex: 1},
  avatarButton: {marginLeft: 6},
  rows: {paddingBottom: 32},
});
