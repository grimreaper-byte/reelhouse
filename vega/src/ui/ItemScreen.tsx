// A film's, show's, season's or episode's page, as in the Android app (ui/item/ItemScreen.kt): the artwork behind,
// the poster, title and details, Play (Stage 4) and Watched, the overview, then what each kind has: a show's next
// episode, seasons and cast; a season's episodes; an episode's neighbours and file; a film's credits, cast, file and
// related films. The page of one that isn't on the server (FilmScreen.tsx) is laid out the same, from these parts.

import React, {useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Item, ItemDetails, MediaInfo, Related, Version} from '../api/types';
import {FocusGroup} from '../focus/FocusGroup';
import {useFocusKey, useScreen} from '../focus/screenFocus';
import {useNav} from '../nav/Nav';
import {useServices} from '../services';
import {CastCard, LandscapeCard, PosterCard, ProgressBar, Ring} from './components/Cards';
import {Chip} from './components/Chip';
import {CardRow, CenteredMessage, EDGE, Loading, SectionTitle} from './components/Common';
import {FocusButton} from './components/FocusButton';
import {Icon} from './components/Icon';
import {IconButton} from './components/IconButton';
import {RemoteImage} from './components/RemoteImage';
import {useToast} from './components/Toast';
import {VersionsBox} from './components/VersionsBox';
import {
  backdropOf,
  episodeLabel,
  fileDetails,
  formatDuration,
  formatPosition,
  isWatched,
  metaLine,
  progressOf,
  qualityLabels,
  remaining,
  resumePoint,
} from './format';
import {Palette, Type} from './theme';
import {errorText, useLoad} from './useLoad';

const POSTER = 124;
/** The Play version… button, by its focus key. */
const VERSIONS = 'versions';
// Where the bands that darken the artwork towards the bottom start: each adds a little, so there's no hard edge.
const SHADE = ['35%', '45%', '55%', '65%', '75%', '85%'] as const;

export function ItemScreen({id}: {id: number}) {
  const {api} = useServices();
  const toast = useToast();
  const details = useLoad<ItemDetails>(async () => {
    const d = await api.item(id);
    // One of a film's other copies: the film's page.
    return d.item.versionOf ? api.item(d.item.versionOf) : d;
  }, [id]);
  const [related, setRelated] = useState<Related | null>(null);
  const [busy, setBusy] = useState<number[]>([]);
  const [picking, setPicking] = useState(false);
  const nav = useNav();
  const screen = useScreen();

  const d = details.data;
  const relatedFor = d && (d.item.type === 'movie' || d.item.type === 'show') ? d.item.id : null;
  useEffect(() => {
    if (relatedFor == null) return;
    let live = true;
    api
      .related(relatedFor)
      .then(r => live && setRelated(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, relatedFor]);

  const setWatched = (target: Item, watched: boolean) => {
    if (busy.includes(target.id)) return;
    setBusy(b => [...b, target.id]);
    api
      .setWatched(target.id, watched)
      .then(() => details.reload(true))
      .catch(e => toast(errorText(e)))
      .finally(() => setBusy(b => b.filter(x => x !== target.id)));
  };

  if (!d) {
    return (
      <View style={styles.screen}>
        {details.error ? (
          <CenteredMessage text={details.error} action="Try again" onAction={() => details.reload()} />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  const versions = d.item.versions ?? [];
  const closeVersions = () => {
    setPicking(false);
    screen?.memory.focusKey(VERSIONS); // Vega leaves it nowhere
  };
  return (
    <View style={styles.screen}>
      <DetailPage d={d}>
        {toTop => (
          <>
            <Header d={d} badges={qualityLabels(d.item)} toTop={toTop}>
              <ItemButtons d={d} busy={busy.includes(d.item.id)} onWatched={w => setWatched(d.item, w)} toTop={toTop}>
                {/* A film with more than one copy (SD and HD, say): pick which one to play. */}
                {versions.length > 1 ? (
                  <FocusButton
                    label="Play version…"
                    variant="outlined"
                    focusKey={VERSIONS}
                    onFocus={toTop}
                    onPress={() => setPicking(true)}
                    style={styles.button}
                  />
                ) : null}
              </ItemButtons>
            </Header>
            {d.item.type === 'show' ? <ShowSections d={d} related={related} /> : null}
            {d.item.type === 'season' ? <SeasonSections d={d} busy={busy} onWatched={setWatched} /> : null}
            {d.item.type === 'episode' ? <EpisodeSections d={d} /> : null}
            {d.item.type === 'movie' ? <MovieSections d={d} related={related} /> : null}
          </>
        )}
      </DetailPage>
      {picking ? (
        <VersionsBox
          versions={versions}
          resume={resumePoint(d.item)}
          onPlay={(versionId, startAt) => {
            closeVersions();
            nav.push({name: 'player', id: versionId, startAt});
          }}
          onClose={closeVersions}
        />
      ) : null}
    </View>
  );
}

/** The artwork, darkened towards the bottom, with the page scrolling over it. toTop: back up to its start. */
export function DetailPage({d, children}: {d: ItemDetails; children: (toTop: () => void) => React.ReactNode}) {
  const scroll = useRef<ScrollView>(null);
  const toTop = () => scroll.current?.scrollTo({y: 0, animated: true});
  const backdrop = backdropOf(d);
  return (
    <View style={styles.screen}>
      {backdrop ? (
        <RemoteImage path={backdrop} width={960} placeholder={Palette.background} style={StyleSheet.absoluteFill} />
      ) : null}
      <View style={[StyleSheet.absoluteFill, styles.dim]} />
      {SHADE.map((top, i) => (
        <View key={top} style={[styles.shade, {top}]} />
      ))}
      <ScrollView ref={scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {children(toTop)}
      </ScrollView>
    </View>
  );
}

// ---------- header ----------

/** The poster, title and details, the page's buttons (children), and the overview. */
export function Header({
  d,
  badges,
  toTop,
  children,
}: {
  d: ItemDetails;
  /** In boxes after the details: the picture's quality, say. */
  badges: string[];
  toTop: () => void;
  children: React.ReactNode;
}) {
  const nav = useNav();
  const item = d.item;
  const meta = metaLine(d);
  return (
    <View>
      <View style={styles.header}>
        {item.type !== 'episode' ? (
          <RemoteImage path={item.images?.poster} width={POSTER} style={styles.poster} />
        ) : null}
        <View style={[styles.headText, item.type !== 'episode' && styles.besidePoster]}>
          {(item.type === 'episode' || item.type === 'season') && d.show ? (
            <LinkText
              label={d.show.title}
              focusKey="show-link"
              onFocus={toTop}
              onPress={() => nav.push({name: 'item', id: d.show!.id})}
            />
          ) : null}
          <Text style={styles.title}>{item.title}</Text>
          {meta || badges.length > 0 ? (
            <View style={styles.metaRow}>
              {meta ? <Text style={styles.meta}>{meta}</Text> : null}
              {badges.map(b => (
                <Text key={b} style={styles.quality}>
                  {b}
                </Text>
              ))}
            </View>
          ) : null}
          {item.genres && item.genres.length > 0 ? (
            <Text style={styles.genres}>{item.genres.slice(0, 4).join(' · ')}</Text>
          ) : null}
        </View>
      </View>
      <FocusGroup style={styles.buttons}>{children}</FocusGroup>
      {item.tagline ? <Text style={styles.tagline}>{item.tagline}</Text> : null}
      {item.overview ? <Overview text={item.overview} /> : null}
    </View>
  );
}

/** Play and Watched, any more (children), and how much of it is left. */
function ItemButtons({
  d,
  busy,
  onWatched,
  toTop,
  children,
}: {
  d: ItemDetails;
  busy: boolean;
  onWatched: (w: boolean) => void;
  toTop: () => void;
  children?: React.ReactNode;
}) {
  const watched = isWatched(d.item);
  const left = remaining(d.item);
  return (
    <>
      <PlayButtons d={d} toTop={toTop} />
      <FocusButton
        label={watched ? 'Watched' : 'Mark watched'}
        icon={watched ? 'check' : undefined}
        variant="outlined"
        focusKey="watched"
        first={!hasPlay(d)}
        disabled={busy}
        onFocus={toTop}
        onPress={() => onWatched(!watched)}
        style={styles.button}
      />
      {children}
      {left ? <Text style={styles.left}>{left}</Text> : null}
    </>
  );
}

function hasPlay(d: ItemDetails): boolean {
  return d.item.type === 'movie' || d.item.type === 'episode' || !!d.onDeck;
}

/** Play or resume a film or episode; on a show or season, the next episode to watch (where it was left). */
function PlayButtons({d, toTop}: {d: ItemDetails; toTop: () => void}) {
  const nav = useNav();
  const play = (id: number, startAt: number) => nav.push({name: 'player', id, startAt});
  const item = d.item;
  if (item.type === 'movie' || item.type === 'episode') {
    const resume = resumePoint(item);
    return resume > 0 ? (
      <>
        <FocusButton
          label={`Resume from ${formatPosition(resume)}`}
          icon="play"
          focusKey="play"
          first
          onFocus={toTop}
          onPress={() => play(item.id, resume)}
          style={styles.button}
        />
        <FocusButton
          label="From the start"
          variant="outlined"
          focusKey="from-start"
          onFocus={toTop}
          onPress={() => play(item.id, 0)}
          style={styles.button}
        />
      </>
    ) : (
      <FocusButton
        label="Play"
        icon="play"
        focusKey="play"
        first
        onFocus={toTop}
        onPress={() => play(item.id, 0)}
        style={styles.button}
      />
    );
  }
  const next = d.onDeck;
  if (!next) return null;
  return (
    <FocusButton
      label={`Play ${episodeLabel(next) ?? next.title}`}
      icon="play"
      focusKey="play"
      first
      onFocus={toTop}
      onPress={() => play(next.id, resumePoint(next))}
      style={styles.button}
    />
  );
}

/** The overview: four lines, and when there's more, OK shows the rest. */
function Overview({text}: {text: string}) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const long = text.length > 380;
  const body = (
    <Text style={styles.overview} numberOfLines={open ? undefined : 4}>
      {text}
    </Text>
  );
  if (!long) return <View style={styles.overviewWrap}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open ? 'Show less' : 'Show the whole summary'}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => setOpen(o => !o)}
      style={styles.overviewWrap}>
      {body}
      <Text style={styles.more}>{open ? 'Less' : 'More…'}</Text>
      {focused ? <Ring /> : null}
    </Pressable>
  );
}

/** Words that open something (a season's show, an episode's season), in the accent colour. */
function LinkText({
  label,
  onPress,
  focusKey,
  onFocus,
}: {
  label: string;
  onPress: () => void;
  focusKey: string;
  onFocus?: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(focusKey);
  return (
    <Pressable
      ref={key.ref}
      accessibilityRole="link"
      accessibilityLabel={label}
      onFocus={() => {
        setFocused(true);
        key.onFocus();
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={[styles.link, focused && styles.linkFocused]}>
      <Text style={[styles.linkText, focused && styles.linkTextFocused]}>{label}</Text>
    </Pressable>
  );
}

// ---------- sections per kind ----------

function ShowSections({d, related}: {d: ItemDetails; related: Related | null}) {
  const nav = useNav();
  const next = d.onDeck;
  return (
    <>
      {next ? (
        <>
          <SectionTitle text="Up next" />
          <View style={styles.padded}>
            <LandscapeCard item={next} focusKey="ondeck" onPress={() => nav.push({name: 'item', id: next.id})} />
          </View>
        </>
      ) : null}
      <PosterRow title="Seasons" items={d.children ?? []} />
      <CastRow d={d} />
      <RelatedRows related={related} />
    </>
  );
}

function SeasonSections({
  d,
  busy,
  onWatched,
}: {
  d: ItemDetails;
  busy: number[];
  onWatched: (i: Item, w: boolean) => void;
}) {
  const nav = useNav();
  const seasons = d.seasons ?? [];
  return (
    <>
      {seasons.length > 1 ? (
        <FocusGroup style={styles.chipRow} hold={{right: true}}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContent}>
            {seasons.map(s => (
              <Chip
                key={s.id}
                label={s.title}
                selected={s.id === d.item.id}
                focusKey={`season-${s.id}`}
                onPress={() => s.id !== d.item.id && nav.push({name: 'item', id: s.id})}
              />
            ))}
          </ScrollView>
        </FocusGroup>
      ) : null}
      <SectionTitle text="Episodes" />
      {(d.children ?? []).map(ep => (
        <EpisodeRow
          key={ep.id}
          ep={ep}
          busy={busy.includes(ep.id)}
          onPress={() => nav.push({name: 'item', id: ep.id})}
          onWatched={w => onWatched(ep, w)}
        />
      ))}
    </>
  );
}

function EpisodeSections({d}: {d: ItemDetails}) {
  const nav = useNav();
  const {prev, next, season} = d;
  return (
    <>
      {prev || next ? (
        <FocusGroup style={styles.prevNext}>
          {prev ? (
            <FocusButton
              label={`‹ ${episodeLabel(prev) ?? 'Previous'}`}
              variant="outlined"
              focusKey="prev"
              onPress={() => nav.push({name: 'item', id: prev.id})}
              style={styles.button}
            />
          ) : null}
          {next ? (
            <FocusButton
              label={`${episodeLabel(next) ?? 'Next'} ›`}
              variant="outlined"
              focusKey="next"
              onPress={() => nav.push({name: 'item', id: next.id})}
              style={styles.button}
            />
          ) : null}
        </FocusGroup>
      ) : null}
      {season ? (
        <View style={styles.padded}>
          <LinkText
            label={`All episodes of ${season.title}`}
            focusKey="season-link"
            onPress={() => nav.push({name: 'item', id: season.id})}
          />
        </View>
      ) : null}
      <FileSection media={d.item.media} />
    </>
  );
}

/**
 * A film's credits, cast, file and related films (and those of a show that isn't on the server). castFirst: the page
 * has no button, so the focus starts on the cast.
 */
export function MovieSections({d, related, castFirst}: {d: ItemDetails; related: Related | null; castFirst?: boolean}) {
  const i = d.item;
  const show = i.type === 'show';
  const directors = i.directors ?? [];
  return (
    <>
      {directors.length > 0 || i.studio ? (
        <View style={[styles.padded, styles.credits]}>
          {directors.length > 0 ? <Labelled label={show ? 'Created by' : 'Directed by'} value={directors.join(', ')} /> : null}
          {i.studio ? <Labelled label={show ? 'Network' : 'Studio'} value={i.studio} /> : null}
        </View>
      ) : null}
      <CastRow d={d} first={castFirst} />
      <FileSection media={i.media} versions={i.versions} />
      <RelatedRows related={related} />
    </>
  );
}

function CastRow({d, first}: {d: ItemDetails; first?: boolean}) {
  const nav = useNav();
  const {id} = d.item;
  const cast = (d.item.cast ?? []).slice(0, 30);
  return (
    <CardRow
      title="Cast"
      items={cast}
      keyOf={p => p.name}
      renderCard={(p, n) => (
        <CastCard
          person={p}
          focusKey={`cast-${p.name}`}
          first={first && n === 0}
          // From one that isn't on the server there's no item to tell same-named people apart by: their own TMDB id.
          onPress={() => nav.push({name: 'person', person: p.name, ...(id ? {fromItem: id} : {tmdbId: p.tmdbId})})}
        />
      )}
    />
  );
}

function RelatedRows({related}: {related: Related | null}) {
  if (!related) return null;
  return (
    <>
      <PosterRow title="More like this" items={related.similar ?? []} />
      {(related.byCast ?? []).map(row => (
        <PosterRow key={row.name} title={`More with ${row.name}`} items={row.items ?? []} />
      ))}
    </>
  );
}

function PosterRow({title, items}: {title: string; items: Item[]}) {
  const nav = useNav();
  return (
    <CardRow
      title={title}
      items={items}
      keyOf={i => String(i.id)}
      renderCard={i => (
        <PosterCard item={i} focusKey={`${title}/${i.id}`} onPress={() => nav.push({name: 'item', id: i.id})} />
      )}
    />
  );
}

/** The file's details; a film with more than one copy lists each (best first: the one Play plays). */
function FileSection({media, versions = []}: {media?: MediaInfo | null; versions?: Version[]}) {
  if (versions.length > 1) {
    return (
      <>
        <SectionTitle text="Files" />
        {versions.map((v, i) => (
          <View key={v.id} style={styles.padded}>
            <Text style={styles.versionLabel}>{i === 0 ? `${v.label} · plays by default` : v.label}</Text>
            {v.media ? <FileLines media={v.media} /> : null}
          </View>
        ))}
      </>
    );
  }
  if (!media) return null;
  return (
    <>
      <SectionTitle text="File" />
      <View style={styles.padded}>
        <FileLines media={media} />
      </View>
    </>
  );
}

function FileLines({media}: {media: MediaInfo}) {
  return (
    <>
      {fileDetails(media).map(([label, value]) => (
        <Labelled key={label} label={label} value={value} />
      ))}
    </>
  );
}

function Labelled({label, value}: {label: string; value: string}) {
  if (!value.trim()) return null;
  return (
    <View style={styles.labelled}>
      <Text style={styles.labelledLabel}>{label}</Text>
      <Text style={styles.labelledValue}>{value}</Text>
    </View>
  );
}

function EpisodeRow({
  ep,
  busy,
  onPress,
  onWatched,
}: {
  ep: Item;
  busy: boolean;
  onPress: () => void;
  onWatched: (w: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const key = useFocusKey(`episode-${ep.id}`);
  const watched = !!ep.state?.watched;
  const details = [formatDuration(ep.duration), ep.airDate].filter(Boolean).join(' · ');
  return (
    <FocusGroup style={styles.episode} remember={false}>
      <Pressable
        ref={key.ref}
        accessibilityRole="button"
        accessibilityLabel={ep.title}
        onFocus={() => {
          setFocused(true);
          key.onFocus();
        }}
        onBlur={() => setFocused(false)}
        onPress={onPress}
        style={styles.episodeMain}>
        <View style={styles.thumbBox}>
          <RemoteImage path={ep.images?.thumb ?? ep.images?.poster} width={132} style={styles.thumb}>
            <ProgressBar progress={progressOf(ep)} height={3} />
          </RemoteImage>
          {focused ? <Ring /> : null}
        </View>
        <View style={styles.episodeText}>
          <Text style={[styles.episodeTitle, focused && styles.episodeTitleFocused]} numberOfLines={2}>
            {[ep.episodeNumber != null ? `${ep.episodeNumber}.` : null, ep.title].filter(Boolean).join(' ')}
          </Text>
          {details ? <Text style={styles.episodeDetails}>{details}</Text> : null}
          {ep.overview ? (
            <Text style={styles.episodeOverview} numberOfLines={2}>
              {ep.overview}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <IconButton
        label={watched ? 'Watched: mark unwatched' : 'Mark watched'}
        focusKey={`episode-${ep.id}/watched`}
        onPress={() => !busy && onWatched(!watched)}
        style={styles.episodeToggle}>
        {focused2 =>
          watched ? (
            <View style={styles.checkCircle}>
              <Icon name="check" size={16} color={Palette.accentText} />
            </View>
          ) : (
            <View style={[styles.emptyCircle, focused2 && styles.emptyCircleFocused]}>
              <Icon name="check" size={16} color={focused2 ? Palette.accentText : Palette.textFaint} />
            </View>
          )
        }
      </IconButton>
    </FocusGroup>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Palette.background},
  dim: {backgroundColor: 'rgba(17,19,21,0.72)'},
  shade: {position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(17,19,21,0.12)'},
  content: {paddingBottom: 40},
  header: {flexDirection: 'row', paddingHorizontal: EDGE, paddingTop: 24},
  poster: {width: POSTER, height: POSTER * 1.5, borderRadius: 6},
  headText: {flex: 1, justifyContent: 'flex-end'},
  besidePoster: {marginLeft: 20},
  title: {color: Palette.text, fontSize: 30, fontWeight: '600'},
  metaRow: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 6},
  meta: {color: Palette.textDim, fontSize: Type.body, marginRight: 8},
  quality: {
    color: Palette.textDim,
    fontSize: 11,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: Palette.textFaint,
    borderRadius: 3,
    paddingHorizontal: 5,
    marginRight: 6,
  },
  genres: {color: Palette.textDim, fontSize: Type.small, marginTop: 4},
  buttons: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: EDGE, marginTop: 18},
  button: {marginRight: 10},
  left: {color: Palette.textDim, fontSize: Type.small, marginLeft: 4},
  tagline: {color: Palette.textDim, fontSize: Type.body, fontStyle: 'italic', marginHorizontal: EDGE, marginTop: 14},
  overviewWrap: {marginHorizontal: EDGE - 4, marginTop: 12, maxWidth: 760, padding: 4, borderRadius: 8},
  overview: {color: Palette.text, fontSize: Type.body, lineHeight: 22},
  more: {color: Palette.accent, fontSize: Type.small, marginTop: 4},
  link: {alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 6, marginLeft: -6, paddingVertical: 2},
  linkFocused: {backgroundColor: Palette.accent},
  linkText: {color: Palette.accent, fontSize: Type.body, fontWeight: '600'},
  linkTextFocused: {color: Palette.accentText},
  padded: {paddingHorizontal: EDGE},
  credits: {marginTop: 16},
  chipRow: {marginTop: 16},
  chipContent: {paddingHorizontal: EDGE, paddingVertical: 4},
  prevNext: {flexDirection: 'row', paddingHorizontal: EDGE, marginTop: 18, marginBottom: 10},
  versionLabel: {color: Palette.text, fontSize: Type.body, fontWeight: '600', marginTop: 10, marginBottom: 4},
  labelled: {flexDirection: 'row', paddingVertical: 3},
  labelledLabel: {color: Palette.textDim, fontSize: Type.small, width: 110},
  labelledValue: {color: Palette.text, fontSize: Type.small, flex: 1},
  episode: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: EDGE, paddingVertical: 8},
  episodeMain: {flex: 1, flexDirection: 'row'},
  thumbBox: {width: 132, height: (132 * 9) / 16},
  thumb: {width: '100%', height: '100%', borderRadius: 6},
  episodeText: {flex: 1, marginLeft: 14},
  episodeTitle: {color: Palette.text, fontSize: Type.body},
  episodeTitleFocused: {fontWeight: '600'},
  episodeDetails: {color: Palette.textDim, fontSize: Type.small, marginTop: 2},
  episodeOverview: {color: Palette.textFaint, fontSize: Type.small, marginTop: 2},
  episodeToggle: {marginLeft: 12},
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Palette.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCircleFocused: {borderColor: Palette.accentText},
});
