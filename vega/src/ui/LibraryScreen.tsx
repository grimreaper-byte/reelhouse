// A library, as in the Android app (ui/library/LibraryScreen.kt): its name and size, the filters (All, Unwatched,
// In progress, Watched), Genre and Sort, then its posters in a grid. Up from the grid's top row reaches the chips;
// Left from its first column, the sidebar.

import React, {useEffect, useRef, useState} from 'react';
import {Dimensions, FlatList, StyleSheet, Text, View} from 'react-native';
import {LibraryQuery} from '../api/reelhouse';
import {Genre, Item, LibraryItemsResponse} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {PosterCard} from './components/Cards';
import {Chip} from './components/Chip';
import {ChoiceMenu} from './components/ChoiceMenu';
import {CenteredMessage, EDGE, Loading} from './components/Common';
import {countLabel} from './format';
import {
  DEFAULT_OPTIONS,
  emptyText,
  FILTERS,
  genreChoices,
  gridColumns,
  pickGenre,
  pickSort,
  sortChoices,
  sortLabel,
} from './libraryOptions';
import {RAIL_WIDTH} from './Sidebar';
import {Palette} from './theme';
import {useLoad} from './useLoad';

const GAP = 12;
const ROW_GAP = 16;
const MIN_CARD = 104;

export function LibraryScreen({id, title}: {id: number; title: string}) {
  const {api} = useServices();
  const nav = useNav();
  const screen = useScreen();
  const [options, setOptions] = useState<LibraryQuery>(DEFAULT_OPTIONS);
  const [menu, setMenu] = useState<'sort' | 'genre' | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const items = useLoad<LibraryItemsResponse>(() => api.libraryItems(id, options), [id, options]);

  useEffect(() => {
    api
      .genres(id)
      .then(setGenres)
      .catch(() => {});
  }, [api, id]);

  const {columns, cardWidth} = gridColumns(Dimensions.get('window').width - RAIL_WIDTH - EDGE * 2, MIN_CARD, GAP);
  const list = items.data?.items ?? [];
  // The top row brings the grid right to its top, so the next Up reaches the chips (as on Home).
  const grid = useRef<FlatList<Item>>(null);
  const toTop = () => grid.current?.scrollToOffset({offset: 0, animated: true});
  // A new filter: the old list's cards go, so its answer shows the spinner rather than the old cards.
  const showing = items.loading && items.data ? null : items.data;

  const closeMenu = (chip: string) => {
    setMenu(null);
    setTimeout(() => screen?.memory.focusKey(chip), 0);
  };
  const change = (o: LibraryQuery, chip: string) => {
    closeMenu(chip);
    if (JSON.stringify(o) !== JSON.stringify(options)) setOptions(o);
  };

  let body: React.ReactNode;
  if (showing) {
    body =
      list.length === 0 ? (
        <CenteredMessage text={emptyText(options)} />
      ) : (
        <FlatList
          ref={grid}
          key={columns}
          data={list}
          numColumns={columns}
          keyExtractor={item => String(item.id)}
          columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={styles.grid}
          renderItem={({item, index}) => (
            <GridCard
              item={item}
              width={cardWidth}
              first={index === 0}
              onFocus={index < columns ? toTop : undefined}
              onPress={() => nav.push({name: 'item', id: item.id})}
            />
          )}
          initialNumToRender={columns * 3}
          windowSize={7}
          showsVerticalScrollIndicator={false}
        />
      );
  } else if (items.error) {
    body = <CenteredMessage text={items.error} action="Try again" onAction={() => items.reload()} />;
  } else {
    body = <Loading />;
  }

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.title} numberOfLines={1}>
          {items.data?.library.name ?? title}
        </Text>
        {items.data ? <Text style={styles.count}>{countLabel(list.length)}</Text> : null}
      </View>
      <FocusGroup style={styles.chips} hold={{right: true}}>
        {FILTERS.map(f => (
          <Chip
            key={f.label}
            label={f.label}
            focusKey={`chip/${f.label}`}
            selected={(options.filter ?? null) === f.key}
            onPress={() => setOptions({...options, filter: f.key})}
          />
        ))}
        {genres.length > 0 ? (
          <Chip label={options.genre ?? 'Genre'} menu selected={!!options.genre} focusKey="chip/genre" onPress={() => setMenu('genre')} />
        ) : null}
        <Chip label={`Sort: ${sortLabel(options)}`} menu focusKey="chip/sort" onPress={() => setMenu('sort')} />
      </FocusGroup>
      {body}
      {menu === 'sort' ? (
        <ChoiceMenu
          title="SORT BY"
          choices={sortChoices(options)}
          onPick={k => change(pickSort(options, k), 'chip/sort')}
          onClose={() => closeMenu('chip/sort')}
        />
      ) : null}
      {menu === 'genre' ? (
        <ChoiceMenu
          title="GENRE"
          choices={genreChoices(genres, options.genre)}
          onPick={k => change(pickGenre(options, k), 'chip/genre')}
          onClose={() => closeMenu('chip/genre')}
        />
      ) : null}
    </View>
  );
}

function GridCard({
  item,
  width,
  first,
  onFocus,
  onPress,
}: {
  item: Item;
  width: number;
  first: boolean;
  onFocus?: () => void;
  onPress: () => void;
}) {
  return (
    <PosterCard item={item} width={width} focusKey={`item-${item.id}`} first={first} onFocus={onFocus} onPress={onPress} />
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  top: {flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: EDGE, paddingTop: 14, height: 56},
  title: {color: Palette.text, fontSize: 24, fontWeight: '600', flexShrink: 1},
  count: {color: Palette.textDim, fontSize: 14, marginLeft: 12},
  chips: {flexDirection: 'row', paddingHorizontal: EDGE, paddingBottom: 10},
  grid: {paddingHorizontal: EDGE, paddingTop: 6, paddingBottom: 32},
  gridRow: {gap: GAP, marginBottom: ROW_GAP},
});
