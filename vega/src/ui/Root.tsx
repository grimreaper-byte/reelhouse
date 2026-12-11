// The signed-in app: the sidebar beside a stack of screens (nav/stack.ts). Screens under the top one stay where they
// were, hidden, so Back finds them as they were left, with the focus put back on what had it.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Library} from '../api/types';
import {FocusMemory, ScreenContext} from '../focus/screenFocus';
import {BACK_STACK, useBack} from '../focus/useBack';
import {Nav, NavContext} from '../nav/Nav';
import {back, Entry, goTo, initialStack, push, Route, sameDestination, selectedIn, Stack} from '../nav/stack';
import {useConnection, useProfile, useServices} from '../services';
import {HomeScreen} from './HomeScreen';
import {ItemScreen} from './ItemScreen';
import {LibraryScreen} from './LibraryScreen';
import {PersonScreen} from './PersonScreen';
import {PlayerScreen} from './PlayerScreen';
import {SearchScreen} from './SearchScreen';
import {SettingsScreen} from './SettingsScreen';
import {RAIL_WIDTH, Sidebar} from './Sidebar';
import {Palette} from './theme';

export function Root() {
  const {api} = useServices();
  const profile = useProfile();
  const conn = useConnection();
  const [stack, setStack] = useState<Stack>(initialStack);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const memories = useRef(new Map<string, FocusMemory>()).current;

  const nav: Nav = useMemo(
    () => ({
      push: (route: Route) => setStack(s => push(s, route)),
      back: () => {
        const b = back(stackRef.current);
        if (!b) return false;
        setStack(b);
        return true;
      },
      goTo: (route: Route) => setStack(s => goTo(s, route)),
    }),
    [],
  );
  useBack(() => nav.back(), true, BACK_STACK);

  // The libraries for the sidebar: when there's a route, and each time the focus goes into the sidebar.
  const [libraries, setLibraries] = useState<Library[]>([]);
  const base = conn.route?.baseUrl ?? null;
  const loadLibraries = useCallback(() => {
    api
      .libraries()
      .then(setLibraries)
      .catch(() => {}); // kept as they were; the screens say what's wrong
  }, [api]);
  useEffect(() => {
    if (base) loadLibraries();
  }, [base, loadLibraries]);

  const top = stack[stack.length - 1];
  // The player covers the whole screen; the pages and the sidebar wait under it, hidden.
  const playing = top.route.name === 'player';
  const toPage = () => memories.get(top.key)?.restore() ?? false;
  const selected = selectedIn(stack);

  return (
    <NavContext.Provider value={nav}>
      <View style={styles.root}>
        <View style={styles.page}>
          {stack.map((e, i) =>
            e.route.name === 'player' ? null : (
              <ScreenHost key={e.key} entry={e} active={i === stack.length - 1} memories={memories} />
            ),
          )}
        </View>
        <View style={[StyleSheet.absoluteFill, playing && styles.hidden]} pointerEvents="box-none">
          <Sidebar
            serverName={profile?.serverName ?? 'Reelhouse'}
            selected={selected}
            libraries={libraries}
            onEnter={loadLibraries}
            onLeave={toPage}
            onPick={route => {
              // The page already showing: back to it, where it had the focus.
              if (sameDestination(selected, route) && stack.length === (route.name === 'home' ? 1 : 2)) toPage();
              else nav.goTo(route);
            }}
          />
        </View>
        {stack.map((e, i) =>
          e.route.name === 'player' ? (
            <ScreenHost key={e.key} entry={e} active={i === stack.length - 1} memories={memories} full />
          ) : null,
        )}
      </View>
    </NavContext.Provider>
  );
}

function ScreenHost({
  entry,
  active,
  memories,
  full = false,
}: {
  entry: Entry;
  active: boolean;
  memories: Map<string, FocusMemory>;
  /** Over the whole screen (the player). */
  full?: boolean;
}) {
  const memory = useMemo(() => new FocusMemory(), []);
  useEffect(() => {
    memories.set(entry.key, memory);
    return () => {
      memories.delete(entry.key);
    };
  }, [entry.key, memories, memory]);
  const info = useMemo(() => ({active, memory}), [active, memory]);

  // Back on top: the focus goes back to what had it, once the screen above has gone.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) {
      const t = setTimeout(() => memory.restore(), 0);
      wasActive.current = active;
      return () => clearTimeout(t);
    }
    wasActive.current = active;
  }, [active, memory]);

  return (
    <View style={[StyleSheet.absoluteFill, full && styles.full, !active && styles.hidden]}>
      <ScreenContext.Provider value={info}>{screenFor(entry.route)}</ScreenContext.Provider>
    </View>
  );
}

function screenFor(route: Route): React.ReactElement {
  switch (route.name) {
    case 'home':
      return <HomeScreen />;
    case 'library':
      return <LibraryScreen id={route.id} title={route.title} />;
    case 'item':
      return <ItemScreen id={route.id} />;
    case 'person':
      return <PersonScreen name={route.person} fromItem={route.fromItem ?? null} />;
    case 'search':
      return <SearchScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'player':
      return <PlayerScreen id={route.id} startAt={route.startAt} />;
  }
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: Palette.background},
  page: {flex: 1, marginLeft: RAIL_WIDTH},
  hidden: {display: 'none'},
  full: {zIndex: 20, backgroundColor: '#000'},
});
