// The page of a film or show that isn't on the server, as in the Android app (ui/item/FilmScreen.kt): what TMDB knows
// of it, laid out as a film's page is (ItemScreen.tsx), with asking for it where playing it would be. Opened from a
// cast member's page, Home's Coming soon and Requests. Once it's on the server, its own page takes this one's place.

import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {FilmPage, RequestedBy, Related} from '../api/types';
import {useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {CenteredMessage, Loading} from './components/Common';
import {ConfirmBox} from './components/ConfirmBox';
import {FocusButton} from './components/FocusButton';
import {useToast} from './components/Toast';
import {DetailPage, Header, MovieSections} from './ItemScreen';
import {requestButton, RequestButton} from './requestsModel';
import {Palette, Type} from './theme';
import {errorText, useLiveReload, useLoad} from './useLoad';

const BUTTON = 'request';

export function FilmScreen({tmdbId, show}: {tmdbId: number; show: boolean}) {
  const {api} = useServices();
  const nav = useNav();
  const screen = useScreen();
  const toast = useToast();
  const page = useLoad<FilmPage>(() => api.film(tmdbId, show), [tmdbId, show]);
  // Other people's requests, and the film arriving on the server.
  useLiveReload(
    e => e.kind === 'requests' || e.kind === 'library' || e.kind === 'resync',
    () => page.reload(true),
  );
  const [related, setRelated] = useState<Related | null>(null);
  const [removing, setRemoving] = useState<RequestedBy | null>(null);
  const busy = useRef(false);

  const p = page.data;
  const active = screen?.active ?? true;
  const itemId = p?.itemId ?? null;
  useEffect(() => {
    if (itemId != null && active) nav.replace({name: 'film', tmdbId, show}, {name: 'item', id: itemId});
  }, [itemId, active, nav, tmdbId, show]);

  // After the page rather than beside it: of two answers arriving together, Vega hands over the second up to a second
  // late.
  const there = !!p && itemId == null;
  useEffect(() => {
    if (!there) return;
    let live = true;
    api
      .filmRelated(tmdbId, show)
      .then(r => live && setRelated(r))
      .catch(() => {}); // the page does without those rows
    return () => {
      live = false;
    };
  }, [api, there, tmdbId, show]);

  if (!p || itemId != null) {
    return (
      <View style={styles.screen}>
        {page.error && !p ? (
          <CenteredMessage text={page.error} action="Try again" onAction={() => page.reload()} />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  const title = p.film.title;
  /** Presses while one is under way do nothing (the button stays as it is, so the focus keeps its place on it). */
  const change = (done: string, call: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    call()
      .then(() => toast(done))
      .catch(e => toast(errorText(e))) // someone was quicker, say, or the limit is reached: the page then shows it
      .finally(() => {
        busy.current = false;
        page.reload(true);
      });
  };
  const remove = (r: RequestedBy) => change(`Removed the request for “${title}”`, () => api.removeRequest(r.id));

  const button = requestButton(p.request, p.requests);
  const press = (b: RequestButton) => {
    if (b.kind === 'asked') toast(b.why);
    else if (b.kind === 'remove') {
      if (b.confirm) setRemoving(b.request);
      else remove(b.request);
    } else if (b.full) toast(b.full);
    else change(`Requested “${title}”`, () => api.addRequest(tmdbId, show));
  };
  /** A closed box leaves Vega's focus nowhere: back to the button. */
  const closeBox = () => {
    setRemoving(null);
    setTimeout(() => screen?.memory.focusKey(BUTTON), 0);
  };

  const d = {item: p.film};
  return (
    <View style={styles.screen}>
      <DetailPage d={d}>
        {toTop => (
          <>
            <Header d={d} badges={['Not on this server']} toTop={toTop}>
              {button ? (
                <>
                  <FocusButton
                    label={button.label}
                    icon={button.kind === 'ask' ? 'plus' : button.kind === 'remove' ? 'x' : 'check'}
                    variant={button.kind === 'ask' ? 'filled' : 'outlined'}
                    focusKey={BUTTON}
                    first
                    onFocus={toTop}
                    onPress={() => press(button)}
                  />
                  <ButtonNote button={button} />
                </>
              ) : null}
            </Header>
            <MovieSections d={d} related={related} castFirst={!button} />
          </>
        )}
      </DetailPage>
      {removing ? (
        <ConfirmBox
          title="Remove this request?"
          text={`${removing.username} asked for “${title}”.`}
          yes="Remove"
          no="Cancel"
          onYes={() => {
            closeBox();
            remove(removing);
          }}
          onNo={closeBox}
        />
      ) : null}
    </View>
  );
}

/** Beside the button: who asked for it, or why no more can be asked for. */
function ButtonNote({button}: {button: RequestButton}) {
  if (button.kind === 'remove') return <Text style={styles.asked}>{button.note}</Text>;
  return button.kind === 'ask' && button.full ? <Text style={styles.full}>{button.full}</Text> : null;
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  asked: {color: Palette.accent, fontSize: Type.body, fontWeight: '600', marginLeft: 14},
  full: {color: Palette.textDim, fontSize: Type.small, marginLeft: 14, flexShrink: 1, maxWidth: 520},
});
