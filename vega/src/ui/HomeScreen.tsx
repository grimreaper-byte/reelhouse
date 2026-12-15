// Home, as in the Android TV app (ui/home/HomeScreen.kt): the logo and name, Search and your picture (Settings) at
// the top, then Reelhouse's rows: Continue Watching (with channels), new in each library, Watched by Others…

import React, {useEffect, useState} from 'react';
import {Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {HomeResponse, Hub} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useConnection, useContentShown, useProfile, useServices} from '../services';
import {Avatar, ChannelCard, LandscapeCard, PosterCard} from './components/Cards';
import {CardRow, CenteredMessage, EDGE, Loading} from './components/Common';
import {IconButton} from './components/IconButton';
import {cardKey, rowKey} from './homeRows';
import {Palette} from './theme';
import {useLoad} from './useLoad';

export function HomeScreen() {
  const {api, connection} = useServices();
  const conn = useConnection();
  const profile = useProfile();
  const nav = useNav();
  const home = useLoad<HomeResponse>(() => api.home(), []);
  const hubs = (home.data?.hubs ?? []).filter(h => (h.items ?? []).length > 0);
  // A row whose cards changed is made anew (homeRows.ts); the focus goes back on the card that had it.
  const screen = useScreen();
  const rows = hubs.map(rowKey).join('|');
  useEffect(() => {
    if (!screen?.active || !screen.memory.hadFocus) return;
    const t = setTimeout(() => screen.memory.restore(), 0);
    return () => clearTimeout(t);
    // Only when the rows change: the screen's own return is ScreenHost's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  // Up from the rows reaches the top bar anywhere along it, at Search.
  const [searchNode, setSearchNode] = useState<View | null>(null);

  useContentShown(!!home.data || !!home.error || conn.phase === 'offline');

  let body: React.ReactNode;
  if (home.data) {
    body =
      hubs.length === 0 ? (
        <CenteredMessage text="Nothing to show yet. Add libraries in Reelhouse." />
      ) : (
        <ScrollView contentContainerStyle={styles.rows} showsVerticalScrollIndicator={false}>
          {hubs.map((hub, n) => (
            <HubRow key={rowKey(hub)} hub={hub} first={n === 0} />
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
          focusKey="top/search"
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

function HubRow({hub, first}: {hub: Hub; first: boolean}) {
  const nav = useNav();
  return (
    <CardRow
      title={hub.title}
      first={first}
      items={hub.items ?? []}
      keyOf={cardKey}
      renderCard={(item, n) => {
        const focusKey = `${hub.id}/${item.channel?.uuid ?? item.id}`;
        const isFirst = first && n === 0;
        if (item.channel) {
          const channel = item.channel;
          return (
            <ChannelCard
              channel={channel}
              focusKey={focusKey}
              first={isFirst}
              onPress={() => nav.push({name: 'live', channel: channel.uuid, radio: !!channel.radio})}
            />
          );
        }
        const open = () => nav.push({name: 'item', id: item.id});
        return hub.style === 'landscape' ? (
          <LandscapeCard item={item} focusKey={focusKey} first={isFirst} onPress={open} />
        ) : (
          <PosterCard item={item} focusKey={focusKey} first={isFirst} onPress={open} />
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
