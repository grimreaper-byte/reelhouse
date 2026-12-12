// Reelhouse for Vega: the stored sign-in decides between pairing and the app; the boot screen covers the start.

import React, {useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {createServices, ServicesContext, useProfile} from './services';
import {BootScreen} from './ui/BootScreen';
import {Root} from './ui/Root';
import {SignInScreen} from './ui/SignInScreen';
import {ToastHost} from './ui/components/Toast';
import {Palette} from './ui/theme';

export function App() {
  const [services] = useState(createServices);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    services.store.load().finally(() => setLoaded(true));
    services.start().catch(() => {});
  }, [services]);
  return (
    <ServicesContext.Provider value={services}>
      <ToastHost>
        <View style={styles.root}>
          {loaded ? <Main /> : null}
          <BootScreen />
        </View>
      </ToastHost>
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
