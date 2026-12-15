// Search, as in the Android app (ui/search/SearchScreen.kt): a box at the top (the focus starts there: typing is
// what this screen is for; OK on it brings up the keyboard), then what matched in rows: movies, shows, episodes, and
// titles with that name in their cast or crew. Down from the box goes to the results.

import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, View} from 'react-native';
import {Item, SearchResults} from '../api/types';
import {useFocusKey} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {LandscapeCard, PosterCard} from './components/Cards';
import {CardRow, CenteredMessage, EDGE} from './components/Common';
import {Icon} from './components/Icon';
import {TypeBox} from './components/TypeBox';
import {Palette, Type} from './theme';
import {errorText} from './useLoad';
import {nothingFound} from './format';

const DEBOUNCE_MS = 300;

type Results =
  | {kind: 'idle'}
  | {kind: 'searching'}
  | {kind: 'done'; query: string; results: SearchResults}
  | {kind: 'failed'; message: string};

/** Whether a search found nothing at all. */
export function SearchScreen() {
  const {api} = useServices();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Results>({kind: 'idle'});
  const generation = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const mine = ++generation.current;
    if (!q) {
      setResults({kind: 'idle'});
      return;
    }
    const timer = setTimeout(() => {
      setResults({kind: 'searching'});
      api
        .search(q)
        .then(r => mine === generation.current && setResults({kind: 'done', query: q, results: r}))
        .catch(e => mine === generation.current && setResults({kind: 'failed', message: errorText(e)}));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [api, query]);

  let body: React.ReactNode;
  switch (results.kind) {
    case 'idle':
      body = <CenteredMessage text="Search your libraries by title, actor or director." />;
      break;
    case 'searching':
      body = (
        <View style={styles.center}>
          <ActivityIndicator color={Palette.accent} size="large" />
        </View>
      );
      break;
    case 'failed':
      body = <CenteredMessage text={results.message} />;
      break;
    case 'done':
      body = nothingFound(results.results) ? (
        <CenteredMessage text={`Nothing found for “${results.query}”.`} />
      ) : (
        <Found query={results.query} r={results.results} />
      );
      break;
  }

  return (
    <View style={styles.screen}>
      <SearchBox value={query} onChange={setQuery} />
      {body}
    </View>
  );
}

function SearchBox({value, onChange}: {value: string; onChange: (s: string) => void}) {
  const [active, setActive] = useState(false);
  const key = useFocusKey('search-box', true);
  return (
    <View style={[styles.box, active && styles.boxFocused]}>
      <Icon name="search" size={22} color={active ? Palette.accent : Palette.textDim} />
      <TypeBox
        label="Search"
        boxRef={key.ref}
        hasTVPreferredFocus={key.preferred}
        onFocus={key.onFocus}
        onActive={setActive}
        value={value}
        onChangeText={onChange}
        placeholder="Search movies, shows, people"
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        boxStyle={styles.input}
        textStyle={styles.inputText}
      />
    </View>
  );
}

function Found({query, r}: {query: string; r: SearchResults}) {
  return (
    <ScrollView contentContainerStyle={styles.results} showsVerticalScrollIndicator={false}>
      <Section title="Movies" items={r.movies ?? []} />
      <Section title="Shows" items={r.shows ?? []} />
      <Section title="Episodes" items={r.episodes ?? []} landscape />
      <Section title={`With “${query}” in the cast or crew`} items={r.people ?? []} />
    </ScrollView>
  );
}

function Section({title, items, landscape}: {title: string; items: Item[]; landscape?: boolean}) {
  const nav = useNav();
  return (
    <CardRow
      title={title}
      items={items}
      keyOf={i => String(i.id)}
      renderCard={i => {
        const open = () => nav.push({name: 'item', id: i.id});
        const focusKey = `${title}/${i.id}`;
        return landscape ? (
          <LandscapeCard item={i} focusKey={focusKey} onPress={open} />
        ) : (
          <PosterCard item={i} focusKey={focusKey} onPress={open} />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    marginHorizontal: EDGE,
    marginTop: 14,
    marginBottom: 4,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Palette.border,
    backgroundColor: Palette.elevated,
  },
  boxFocused: {borderColor: Palette.accent, backgroundColor: Palette.elevated2},
  input: {flex: 1, alignSelf: 'stretch', justifyContent: 'center', marginLeft: 10},
  inputText: {fontSize: Type.body + 2},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  results: {paddingBottom: 32},
});
