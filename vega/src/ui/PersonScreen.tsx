// A cast member, as in the Android app (ui/person/PersonScreen.kt): their photo and what TMDB knows, their titles on
// this server as a grid, then the movies they've been in that aren't on it.

import React, {useState} from 'react';
import {Dimensions, FlatList, Pressable, StyleSheet, Text, View} from 'react-native';
import {OtherMovie, PersonPage} from '../api/types';
import {useFocusKey} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {PosterCard, Ring} from './components/Cards';
import {CenteredMessage, EDGE, Loading} from './components/Common';
import {Icon} from './components/Icon';
import {RemoteImage} from './components/RemoteImage';
import {factLines, hereLine, initials, otherMoviesNote, partLine, plural} from './format';
import {gridColumns} from './libraryOptions';
import {RAIL_WIDTH} from './Sidebar';
import {Palette, Type} from './theme';
import {useLoad} from './useLoad';

const GAP = 12;
const PHOTO = 124;

export function PersonScreen({name, fromItem, tmdbId}: {name: string; fromItem: number | null; tmdbId: number | null}) {
  const {api} = useServices();
  const nav = useNav();
  const page = useLoad<PersonPage>(() => api.person(name, fromItem, tmdbId), [name, fromItem, tmdbId]);
  const p = page.data;
  if (!p) {
    return (
      <View style={styles.screen}>
        {page.error ? <CenteredMessage text={page.error} action="Try again" onAction={() => page.reload()} /> : <Loading />}
      </View>
    );
  }
  const {columns, cardWidth} = gridColumns(Dimensions.get('window').width - RAIL_WIDTH - EDGE * 2, 104, GAP);
  const items = p.items ?? [];
  return (
    <View style={styles.screen}>
      <FlatList
        key={columns}
        data={items}
        numColumns={columns}
        keyExtractor={i => String(i.id)}
        columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            <Header p={p} />
            <Text style={styles.section}>On this server</Text>
            {items.length === 0 ? <Text style={styles.note}>Nothing with {p.name} is on this server.</Text> : null}
          </>
        }
        renderItem={({item, index}) => (
          <PosterCard
            item={item}
            width={cardWidth}
            focusKey={`item-${item.id}`}
            first={index === 0}
            subtitle={partLine(item.year, item.role, item.directed)}
            onPress={() => nav.push({name: 'item', id: item.id})}
          />
        )}
        ListFooterComponent={<OtherMovies p={p} />}
      />
    </View>
  );
}

/**
 * The photo, with the name level with its top, what's known about them and the biography beside it (beside rather
 * than under, so the first row of their titles fits on the screen under it).
 */
function Header({p}: {p: PersonPage}) {
  const [noPhoto, setNoPhoto] = useState(false);
  const others = p.others?.items?.length ?? 0;
  const facts = p.info ? factLines(p.info) : [];
  return (
    <View>
      <View style={styles.header}>
        <View style={styles.photo}>
          {p.profile && !noPhoto ? (
            <RemoteImage path={p.profile} width={PHOTO} onError={() => setNoPhoto(true)} style={StyleSheet.absoluteFill} />
          ) : (
            <Text style={styles.initials}>{initials(p.name)}</Text>
          )}
        </View>
        <View style={styles.headText}>
          <Text style={styles.name}>{p.name}</Text>
          <Text style={styles.dim}>
            {[hereLine(p.items ?? []), others > 0 ? `${plural(others, 'more movie')}` : null].filter(Boolean).join(' · ')}
          </Text>
          {facts.length > 0 ? <Text style={styles.facts}>{facts.join('\n')}</Text> : null}
          {p.info?.biography ? <Biography text={p.info.biography} first={!p.items?.length && others === 0} /> : null}
        </View>
      </View>
    </View>
  );
}

/** Four lines of it, and when there's more, OK shows the rest. [first]: there's no title for the focus to start on. */
function Biography({text, first}: {text: string; first: boolean}) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const key = useFocusKey('biography', first);
  const long = text.length > 320;
  const body = (
    <Text style={styles.bio} numberOfLines={open ? undefined : 4}>
      {text}
    </Text>
  );
  if (!long) return <View style={styles.bioWrap}>{body}</View>;
  return (
    <Pressable
      ref={key.ref}
      hasTVPreferredFocus={key.preferred}
      accessibilityRole="button"
      accessibilityLabel={open ? 'Show less' : 'Show the whole biography'}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={() => setOpen(o => !o)}
      style={styles.bioWrap}>
      {body}
      <Text style={styles.more}>{open ? 'Less' : 'More…'}</Text>
      {focused ? <Ring /> : null}
    </Pressable>
  );
}

function OtherMovies({p}: {p: PersonPage}) {
  const others = p.others?.items ?? [];
  const note = otherMoviesNote(p.name, p.others?.status, others.length);
  return (
    <View>
      <Text style={styles.section}>{others.length === 0 ? 'Not on this server' : `Not on this server · ${others.length}`}</Text>
      {note ? (
        <Text style={styles.note}>{note}</Text>
      ) : (
        others.map((m, n) => (
          <OtherMovieRow key={m.tmdbId} m={m} opens={!!p.filmPages} first={!p.items?.length && n === 0} />
        ))
      )}
    </View>
  );
}

/**
 * Opens its page, where it can be asked for (server 0.32.0). From an older server there's nothing to open, but the
 * focus stops at each all the same, so a remote can scroll down the list (the page scrolls with the focus).
 * [first]: the focus starts here, as none of their titles is on the server.
 */
function OtherMovieRow({m, opens, first}: {m: OtherMovie; opens: boolean; first: boolean}) {
  const nav = useNav();
  const [noPoster, setNoPoster] = useState(false);
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`other-${m.tmdbId}`, first);
  const line = partLine(m.year, m.role);
  return (
    <Pressable
      ref={key.ref}
      hasTVPreferredFocus={key.preferred}
      accessibilityRole={opens ? 'button' : undefined}
      accessibilityLabel={[m.title, line].filter(Boolean).join(', ')}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
      }}
      onBlur={() => setFocused(false)}
      onPress={opens ? () => nav.push({name: 'film', tmdbId: m.tmdbId, show: false}) : undefined}
      style={[styles.other, focused && styles.otherFocused]}>
      <View style={styles.otherPoster}>
        {m.poster && !noPoster ? (
          <RemoteImage path={m.poster} width={46} onError={() => setNoPoster(true)} style={StyleSheet.absoluteFill} />
        ) : (
          <Icon name="film" size={18} color={Palette.textFaint} />
        )}
      </View>
      <View style={styles.otherText}>
        <Text style={styles.otherTitle} numberOfLines={1}>
          {m.title}
        </Text>
        {line ? (
          <Text style={styles.dimSmall} numberOfLines={2}>
            {line}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  content: {paddingHorizontal: EDGE, paddingBottom: 40},
  gridRow: {gap: GAP, marginBottom: 16},
  header: {flexDirection: 'row', paddingTop: 20},
  photo: {
    width: PHOTO,
    height: PHOTO * 1.5,
    borderRadius: 8,
    backgroundColor: Palette.elevated2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {color: Palette.textFaint, fontSize: 30, fontWeight: '600'},
  headText: {flex: 1, marginLeft: 20},
  name: {color: Palette.text, fontSize: 30, fontWeight: '600'},
  dim: {color: Palette.textDim, fontSize: Type.body, marginTop: 4},
  dimSmall: {color: Palette.textDim, fontSize: Type.small},
  facts: {color: Palette.textDim, fontSize: Type.small, marginTop: 10, lineHeight: 19},
  bioWrap: {marginTop: 8, marginLeft: -4, padding: 4, borderRadius: 8},
  bio: {color: Palette.text, fontSize: Type.small + 1, lineHeight: 20},
  more: {color: Palette.accent, fontSize: Type.small, marginTop: 4},
  section: {color: Palette.text, fontSize: 17, fontWeight: '600', marginTop: 22, marginBottom: 12},
  note: {color: Palette.textDim, fontSize: Type.body, marginBottom: 8},
  other: {flexDirection: 'row', alignItems: 'center', marginBottom: 6, padding: 4, borderRadius: 8},
  otherFocused: {backgroundColor: Palette.elevated2},
  otherPoster: {
    width: 46,
    height: 69,
    borderRadius: 4,
    backgroundColor: Palette.elevated2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  otherText: {flex: 1, marginLeft: 12},
  otherTitle: {color: Palette.text, fontSize: Type.body, fontWeight: '600'},
});
