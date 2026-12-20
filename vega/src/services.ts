// The app's long-lived parts, made once at start and shared through React context (as AppContainer is in Android).

import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import {getModel} from '@amazon-devices/react-native-device-info';
import {createContext, useContext, useEffect, useState} from 'react';
import {requestHeaders} from './api/http';
import {nudgedFetch} from './api/networkNudge';
import {ReelhouseApi} from './api/reelhouse';
import {ConnectionManager, ConnectionState} from './connection/connection';
import {deviceNameFrom} from './deviceName';
import {LiveUpdates} from './events/liveUpdates';
import {NewTitles} from './events/newTitles';
import {xhrStream} from './events/xhrStream';
import {Pairer} from './pairing/pairer';
import {Looker, nativeLooker} from './pairing/discovery';
import {Handoff, nativeHandoff} from './pairing/handoff';
import {ReadySignal} from './ready';
import {liveStreamQuery, RemoteReceiver} from './remote/remote';
import {PlayerPrefs} from './store/playerPrefs';
import {ProfileStore, ServerProfile} from './store/profileStore';
import {RemotePrefs} from './store/remotePrefs';
import {goTunnelEngine} from './tunnel/goTunnel';
import {TunnelEngine} from './tunnel/tunnel';
import RhTunnelModule from './turbo-modules/RhTunnel';

export interface Services {
  store: ProfileStore;
  api: ReelhouseApi;
  connection: ConnectionManager;
  deviceName: string;
  pairer(): Pairer;
  /** The app tunnel (the Go library), or null when its native module isn't there. */
  tunnelEngine: TunnelEngine | null;
  /** Looks for Reelhouse on the home network (the Go library), or null without its native module. */
  looker: Looker | null;
  /** Listens for a phone's pairing ("Pair with your phone (away from home)"; the Go library), or null without it. */
  handoff: Handoff | null;
  playerPrefs: PlayerPrefs;
  /** The phone remote's switches (Settings). */
  remotePrefs: RemotePrefs;
  /** The notes in the corner when a film or episode is added (Settings; off unless switched on). */
  newTitles: NewTitles;
  /** Reelhouse's live update stream (the phone remote's commands come down it). */
  live: LiveUpdates;
  /** The phone remote, this TV's side: commands for Root and the player on screen. */
  receiver: RemoteReceiver;
  /** Starts what runs beside the screens (the live update stream), once the stored settings are read. */
  start(): Promise<void>;
  /** Shown on the sign-in screen once: why this device is signed out (e.g. it was signed out at Reelhouse). */
  notice: {text: string | null};
}

export function createServices(): Services {
  const store = new ProfileStore(AsyncStorage);
  const deviceName = deviceNameFrom('Amazon', modelName());
  const notice = {text: null as string | null};
  // The connection is made before the API reads from it, so the API's base is a function of it.
  let connection: ConnectionManager | null = null;
  const api = new ReelhouseApi({
    fetch: nudgedFetch((url, init) => fetch(url, init)),
    base: () => connection?.baseUrl ?? null,
    token: () => store.profile?.token ?? null,
    onUnauthorized: () => {
      if (!store.profile) return;
      notice.text = 'This TV was signed out of Reelhouse. Pair it again to continue.';
      store.clear();
    },
    onUnreachable: () => connection?.recheck(),
  });
  const tunnelEngine = goTunnelEngine(RhTunnelModule);
  // Made before the profile is read, so reading it starts the first connection.
  const conn = new ConnectionManager(store, api, undefined, tunnelEngine);
  connection = conn;
  const remotePrefs = new RemotePrefs(AsyncStorage);
  const live = new LiveUpdates({
    openStream: xhrStream,
    connection: conn,
    headers: () => {
      const token = store.profile?.token;
      return token ? requestHeaders({token}) : null;
    },
    query: () => liveStreamQuery(remotePrefs.current.target, remotePrefs.current.shared),
    log: line => console.info(`Reelhouse events: ${line}`),
  });
  const newTitles = new NewTitles(AsyncStorage);
  live.subscribe(e => {
    if (e.kind === 'added') newTitles.added(e.titles);
  });
  const receiver = new RemoteReceiver(api, () => remotePrefs.current.target);
  // Commands only while a phone may control this TV (a stream opened before the switch went off may still bring one).
  live.subscribe(e => {
    if (!remotePrefs.current.target) return;
    if (e.kind === 'remote') receiver.received(e.command);
    else if (e.kind === 'remote-hello') receiver.hello();
  });
  // The switches change what the stream says about this TV: it's opened again.
  remotePrefs.subscribe(() => live.refresh());
  // What was chosen in the player for a film belongs to the sign-in.
  const playerPrefs = new PlayerPrefs(AsyncStorage);
  let signedIn = false;
  store.subscribe(p => {
    if (signedIn && !p) {
      playerPrefs.forgetItems();
      newTitles.clear();
    }
    signedIn = p != null;
  });
  let started: Promise<void> | null = null;
  return {
    store,
    api,
    connection: conn,
    deviceName,
    pairer: () => new Pairer(api, deviceName, Date.now, tunnelEngine),
    tunnelEngine,
    looker: nativeLooker(RhTunnelModule),
    handoff: nativeHandoff(RhTunnelModule),
    playerPrefs,
    remotePrefs,
    newTitles,
    live,
    receiver,
    start: () =>
      (started ??= Promise.all([remotePrefs.load(), newTitles.load()]).then(() => {
        live.start();
      })),
    notice,
  };
}

/** The device's model (Vega's Platform.constants has none; device-info gives only the model, no maker). */
function modelName(): string | null {
  try {
    const m = String(getModel() ?? '').trim();
    return m && m.toLowerCase() !== 'unknown' ? m : null;
  } catch {
    return null;
  }
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const s = useContext(ServicesContext);
  if (!s) throw new Error('useServices outside ServicesContext');
  return s;
}

/** For telling Vega the app can be used (ready.ts). */
export const ReadyContext = createContext<ReadySignal | null>(null);

/** A screen that can be the first one says so once it shows something to use. */
export function useContentShown(shown: boolean): void {
  const ready = useContext(ReadyContext);
  useEffect(() => {
    if (shown) ready?.contentShown();
  }, [ready, shown]);
}

/** The stored profile, following changes. */
export function useProfile(): ServerProfile | null {
  const {store} = useServices();
  const [profile, setProfile] = useState(store.profile);
  useEffect(() => {
    setProfile(store.profile);
    return store.subscribe(setProfile);
  }, [store]);
  return profile;
}

/** The connection's state, following changes. */
export function useConnection(): ConnectionState {
  const {connection} = useServices();
  const [state, setState] = useState(connection.current);
  useEffect(() => {
    setState(connection.current);
    return connection.subscribe(setState);
  }, [connection]);
  return state;
}
