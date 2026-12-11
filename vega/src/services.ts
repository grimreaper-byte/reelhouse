// The app's long-lived parts, made once at start and shared through React context (as AppContainer is in Android).

import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import {getModel} from '@amazon-devices/react-native-device-info';
import {createContext, useContext, useEffect, useState} from 'react';
import {ReelhouseApi} from './api/reelhouse';
import {ConnectionManager, ConnectionState} from './connection/connection';
import {deviceNameFrom} from './deviceName';
import {Pairer} from './pairing/pairer';
import {PlayerPrefs} from './store/playerPrefs';
import {ProfileStore, ServerProfile} from './store/profileStore';

export interface Services {
  store: ProfileStore;
  api: ReelhouseApi;
  connection: ConnectionManager;
  deviceName: string;
  pairer(): Pairer;
  playerPrefs: PlayerPrefs;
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
    fetch: (url, init) => fetch(url, init),
    base: () => connection?.baseUrl ?? null,
    token: () => store.profile?.token ?? null,
    onUnauthorized: () => {
      if (!store.profile) return;
      notice.text = 'This TV was signed out of Reelhouse. Pair it again to continue.';
      store.clear();
    },
  });
  // Made before the profile is read, so reading it starts the first connection.
  connection = new ConnectionManager(store, api);
  return {
    store,
    api,
    connection,
    deviceName,
    pairer: () => new Pairer(api, deviceName),
    playerPrefs: new PlayerPrefs(AsyncStorage),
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
