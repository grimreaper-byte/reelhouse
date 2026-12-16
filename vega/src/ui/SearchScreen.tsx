// Search, as in the Android app (ui/search/SearchScreen.kt): a box at the top (the focus starts there: typing is
// what this screen is for; OK on it brings up the keyboard), then what matched in rows: movies, shows, episodes, and
// titles with that name in their cast or crew. Down from the box goes to the results.

import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, View} from 'react-native';
import {Item, SearchResults} from '../api/types';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {LandscapeCard, PosterCard} from './components/Cards';
import {CardRow, CenteredMessage} from './components/Common';
import {SearchBox} from './components/SearchBox';
import {Palette} from './theme';
import {errorText} from './useLoad';
import {nothingFound} from './format';

const DEBOUNCE_MS = 300;

type Results =
  | {kind: 'idle'}
  | {kind: 'searching'}
  | {kind: 'done'; query: string; results: SearchResults}
  | {kind: 'failed'; message: string};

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
      <SearchBox label="Search" placeholder="Search movies, shows, people" value={query} onChange={setQuery} />
      {body}
    </View>
  );
}

function Found({query, r}: {query: string; r: SearchResults}) {
  // The first row brings the page right to its top, so the next Up reaches the box (as on Home).
  const page = useRef<ScrollView>(null);
  const toTop = () => page.current?.scrollTo({y: 0, animated: true});
  const sections = [
    {title: 'Movies', items: r.movies ?? []},
    {title: 'Shows', items: r.shows ?? []},
    {title: 'Episodes', items: r.episodes ?? [], landscape: true},
    {title: `With “${query}” in the cast or crew`, items: r.people ?? []},
  ].filter(s => s.items.length > 0);
  return (
    <ScrollView ref={page} contentContainerStyle={styles.results} showsVerticalScrollIndicator={false}>
      {sections.map((s, n) => (
        <Section key={s.title} {...s} onFocus={n === 0 ? toTop : undefined} />
      ))}
    </ScrollView>
  );
}

function Section({
  title,
  items,
  landscape,
  onFocus,
}: {
  title: string;
  items: Item[];
  landscape?: boolean;
  onFocus?: () => void;
}) {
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
          <LandscapeCard item={i} focusKey={focusKey} onFocus={onFocus} onPress={open} />
        ) : (
          <PosterCard item={i} focusKey={focusKey} onFocus={onFocus} onPress={open} />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  results: {paddingBottom: 32},
});
