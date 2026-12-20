// The signed-in app: the sidebar beside a stack of screens (nav/stack.ts). Screens under the top one stay where they
// were, hidden, so Back finds them as they were left, with the focus put back on what had it.

import {useKeplerAppStateManager} from '@amazon-devices/react-native-kepler';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Library, MeResponse} from '../api/types';
import {FocusMemory, ScreenContext} from '../focus/screenFocus';
import {BACK_STACK, useBack} from '../focus/useBack';
import {Nav, NavContext} from '../nav/Nav';
import {
  back,
  Entry,
  fullScreen,
  goTo,
  initialStack,
  openPlayer,
  push,
  replace,
  Route,
  sameDestination,
  selectedIn,
  Stack,
} from '../nav/stack';
import {followServerName} from '../deviceName';
import {commandAction} from '../remote/dispatch';
import {useConnection, useProfile, useServices} from '../services';
import {NewTitleNote} from './components/NewTitleNote';
import {useToast} from './components/Toast';
import {FilmScreen} from './FilmScreen';
import {GuideScreen} from './GuideScreen';
import {HomeScreen} from './HomeScreen';
import {ItemScreen} from './ItemScreen';
import {LibraryScreen} from './LibraryScreen';
import {LicencesScreen} from './LicencesScreen';
import {LivePlayerScreen} from './LivePlayerScreen';
import {PersonScreen} from './PersonScreen';
import {PlayerScreen} from './PlayerScreen';
import {RequestsScreen} from './RequestsScreen';
import {SearchScreen} from './SearchScreen';
import {SettingsScreen} from './SettingsScreen';
import {RAIL_WIDTH, Sidebar} from './Sidebar';
import {Palette} from './theme';

export function Root() {
  const {api, live, receiver, deviceName, connection, store} = useServices();
  const toast = useToast();
  const appState = useKeplerAppStateManager();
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
      replace: (from: Route, to: Route) => setStack(s => replace(s, from, to)),
      goTo: (route: Route) => setStack(s => goTo(s, route)),
    }),
    [],
  );
  useBack(() => nav.back(), true, BACK_STACK);

  // The libraries for the sidebar, and whether this account has Live TV, Radio and Requests: when there's a route, and
  // each time the focus goes into the sidebar.
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [liveTv, setLiveTv] = useState<NonNullable<MeResponse['liveTv']>>({});
  /** How many titles are asked for; null without Requests (or from a server older than this app's Requests needs). */
  const [requests, setRequests] = useState<number | null>(null);
  const base = conn.route?.baseUrl ?? null;
  const loadAccount = useCallback(() => {
    api
      .me()
      .then(me => {
        followServerName(store, me).catch(() => {});
        return me;
      })
      .then(me => {
        setLiveTv(old => {
          const now = me.liveTv ?? {};
          const same = !!old.available === !!now.available && !!old.radio === !!now.radio;
          return same ? old : now;
        });
        setRequests(me.requests?.available && me.requests.filmPages ? me.requests.count ?? 0 : null);
      })
      .catch(() => {});
  }, [api, store]);
  const loadSidebar = useCallback(() => {
    api
      .libraries()
      .then(setLibraries)
      .catch(() => {}); // kept as they were; the screens say what's wrong
    loadAccount();
  }, [api, loadAccount]);
  useEffect(() => {
    if (base) loadSidebar();
  }, [base, loadSidebar]);

  // The live update stream is open only while the app is on screen (as the Android app's), and the app tunnel stops a
  // minute after it leaves; Live TV switched on or off, or events missed while it was closed: the sidebar looks again.
  useEffect(() => {
    const change = appState.addEventListener('change', state => {
      if (state === 'background') {
        live.setActive(false);
        connection.setForeground(false);
      } else if (state === 'active') {
        live.setActive(true);
        connection.setForeground(true);
      }
    });
    const off = live.subscribe(e => {
      if (e.kind === 'livetv' || e.kind === 'resync') loadSidebar();
      else if (e.kind === 'requests') loadAccount();
    });
    return () => {
      change.remove();
      off();
    };
  }, [appState, live, connection, loadSidebar, loadAccount]);

  // A phone's commands (the phone remote): a play opens the player, in place of one that's open; Stop leaves it; the
  // rest go to the player on screen.
  useEffect(
    () =>
      receiver.subscribe(command => {
        const s = stackRef.current;
        // The name Reelhouse has for this TV now (it may have been renamed), for "Nothing is playing on …".
        const name = store.profile?.deviceName ?? deviceName;
        const action = commandAction(command, s[s.length - 1].route, receiver.player != null, name);
        switch (action.kind) {
          case 'open':
            setStack(st => openPlayer(st, action.route));
            if (action.toast) toast(action.toast);
            receiver.done(command);
            break;
          case 'close':
            nav.back();
            receiver.done(command);
            break;
          case 'player':
            receiver.done(command, receiver.player ? receiver.player(command) : 'Nothing is playing');
            break;
          case 'refuse':
            receiver.done(command, action.problem);
            break;
        }
      }),
    [receiver, deviceName, store, nav, toast],
  );

  const top = stack[stack.length - 1];
  // The players cover the whole screen; the pages and the sidebar wait under them, hidden.
  const playing = fullScreen(top.route);
  const toPage = () => memories.get(top.key)?.restore() ?? false;
  const selected = selectedIn(stack);
  const inSidebar = useRef(false);

  return (
    <NavContext.Provider value={nav}>
      <View style={styles.root}>
        <View style={styles.page}>
          {stack.map((e, i) =>
            fullScreen(e.route) ? null : (
              <ScreenHost
                key={e.key}
                entry={e}
                active={i === stack.length - 1}
                memories={memories}
                inSidebar={inSidebar}
              />
            ),
          )}
        </View>
        <View style={[StyleSheet.absoluteFill, playing && styles.hidden]} pointerEvents="box-none">
          <Sidebar
            serverName={profile?.serverName ?? 'Reelhouse'}
            selected={selected}
            libraries={libraries}
            liveTv={!!liveTv.available}
            radio={!!liveTv.available && !!liveTv.radio}
            requests={requests}
            onEnter={loadSidebar}
            onOpen={open => {
              inSidebar.current = open;
            }}
            onLeave={toPage}
            onPick={route => {
              // The page already showing: back to it, where it had the focus.
              if (sameDestination(selected, route) && stack.length === (route.name === 'home' ? 1 : 2)) toPage();
              else nav.goTo(route);
            }}
          />
        </View>
        {stack.map((e, i) =>
          fullScreen(e.route) ? (
            <ScreenHost
              key={e.key}
              entry={e}
              active={i === stack.length - 1}
              memories={memories}
              inSidebar={inSidebar}
              full
            />
          ) : null,
        )}
        <NewTitleNote overPlayer={playing} />
      </View>
    </NavContext.Provider>
  );
}

function ScreenHost({
  entry,
  active,
  memories,
  inSidebar,
  full = false,
}: {
  entry: Entry;
  active: boolean;
  memories: Map<string, FocusMemory>;
  inSidebar: {readonly current: boolean};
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
  const info = useMemo(
    () => ({active, memory, holdsFocus: () => active && !inSidebar.current}),
    [active, memory, inSidebar],
  );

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
    case 'film':
      return <FilmScreen tmdbId={route.tmdbId} show={route.show} />;
    case 'person':
      return <PersonScreen name={route.person} fromItem={route.fromItem ?? null} tmdbId={route.tmdbId ?? null} />;
    case 'requests':
      return <RequestsScreen />;
    case 'search':
      return <SearchScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'licences':
      return <LicencesScreen />;
    case 'guide':
      return <GuideScreen radio={route.radio} />;
    case 'player':
      return <PlayerScreen id={route.id} startAt={route.startAt} />;
    case 'live':
      return <LivePlayerScreen channel={route.channel} radio={route.radio} />;
  }
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: Palette.background},
  page: {flex: 1, marginLeft: RAIL_WIDTH},
  hidden: {display: 'none'},
  full: {zIndex: 20, backgroundColor: '#000'},
});
