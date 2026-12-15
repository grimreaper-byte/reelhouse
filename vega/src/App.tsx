// Reelhouse for Vega: the stored sign-in decides between pairing and the app; the boot screen covers the start.

import {useKeplerAppStateManager} from '@amazon-devices/react-native-kepler';
import React, {useContext, useEffect, useState} from 'react';
import {RootTagContext, StyleSheet, View} from 'react-native';
import {ReadySignal, reportFullyDrawn} from './ready';
import {createServices, ReadyContext, ServicesContext, useProfile} from './services';
import {BootScreen} from './ui/BootScreen';
import {Root} from './ui/Root';
import {SignInScreen} from './ui/SignInScreen';
import {ToastHost} from './ui/components/Toast';
import {Palette} from './ui/theme';

export function App() {
  const [services] = useState(createServices);
  const [loaded, setLoaded] = useState(false);
  const rootTag = useContext(RootTagContext);
  const [ready] = useState(() => new ReadySignal(() => reportFullyDrawn(rootTag)));
  const appState = useKeplerAppStateManager();
  useEffect(() => {
    const change = appState.addEventListener('change', state => {
      if (state === 'active') ready.backInFront();
    });
    return () => change.remove();
  }, [appState, ready]);
  useEffect(() => {
    services.store.load().finally(() => setLoaded(true));
    services.start().catch(() => {});
  }, [services]);
  return (
    <ServicesContext.Provider value={services}>
      <ReadyContext.Provider value={ready}>
        <ToastHost>
          <View style={styles.root}>
            {loaded ? <Main /> : null}
            <BootScreen onGone={() => ready.bootGone()} />
          </View>
        </ToastHost>
      </ReadyContext.Provider>
    </ServicesContext.Provider>
  );
}

function Main() {
  const profile = useProfile();
  return profile ? <Root /> : <SignInScreen />;
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: Palette.background},
});
