// The cards in rows and grids, as the Android app draws them (ui/components/Cards.kt): posters (2:3) for films,
// shows and seasons, wide ones (16:9) for episodes, channels and cast. The whole card takes the focus; its accent ring
// goes around the picture, clear of the words under it.

import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {CastMember, Channel, Item, User} from '../../api/types';
import {useFocusKey} from '../../focus/screenFocus';
import {
  defaultSubtitle,
  initials,
  landscapeLines,
  posterTitle,
  progressOf,
  timeAgo,
  unwatchedCount,
  watchedByNames,
  watchedByPeople,
} from '../format';
import {Palette, Type} from '../theme';
import {Icon} from './Icon';
import {RemoteImage} from './RemoteImage';

export const POSTER_WIDTH = 116;
export const LANDSCAPE_WIDTH = 236;
export const CAST_WIDTH = 92;

export interface CardFocus {
  /** Known by this on its screen, so the focus comes back to it. */
  focusKey?: string;
  /** Where the screen's focus starts. */
  first?: boolean;
  onFocus?: () => void;
}

/** The focus ring around a card's picture. */
export function Ring({radius = 8}: {radius?: number}) {
  return <View pointerEvents="none" style={[styles.ring, {borderRadius: radius}]} />;
}

export function useCardFocus(f: CardFocus) {
  const {ref, onFocus, preferred} = useFocusKey(f.focusKey, f.first);
  const [focused, setFocused] = useState(false);
  return {
    focused,
    props: {
      ref,
      hasTVPreferredFocus: preferred,
      onFocus: () => {
        setFocused(true);
        onFocus();
        f.onFocus?.();
      },
      onBlur: () => setFocused(false),
    },
  };
}

export interface PosterCardProps extends CardFocus {
  item: Item;
  onPress: () => void;
  width?: number;
  /** Replaces the usual line under the title (e.g. the year and the part someone played), on up to two lines. */
  subtitle?: string;
}

export function PosterCard({item, onPress, width = POSTER_WIDTH, subtitle, ...f}: PosterCardProps) {
  const {focused, props} = useCardFocus(f);
  const people = subtitle === undefined && item.watchedBy && item.watchedBy.length > 0 ? watchedByPeople(item) : [];
  return (
    <Pressable {...props} onPress={onPress} style={{width}} accessibilityRole="button" accessibilityLabel={posterTitle(item)}>
      <View style={{width, height: width * 1.5}}>
        <RemoteImage path={item.images?.poster} width={width} style={styles.picture}>
          <Badge item={item} />
          <ProgressBar progress={progressOf(item)} />
        </RemoteImage>
        {focused ? <Ring /> : null}
      </View>
      <Text style={[styles.title, focused && styles.titleFocused]} numberOfLines={1}>
        {posterTitle(item)}
      </Text>
      {people.length > 0 ? (
        <>
          <PeopleLine people={people} label={watchedByNames(people.map(p => p.username))} />
          {item.watchedAt != null ? (
            <Text style={styles.faint} numberOfLines={1}>
              {timeAgo(item.watchedAt)}
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={styles.sub} numberOfLines={subtitle !== undefined ? 2 : 1}>
          {subtitle ?? defaultSubtitle(item)}
        </Text>
      )}
    </Pressable>
  );
}

export interface LandscapeCardProps extends CardFocus {
  item: Item;
  onPress: () => void;
  width?: number;
}

export function LandscapeCard({item, onPress, width = LANDSCAPE_WIDTH, ...f}: LandscapeCardProps) {
  const {focused, props} = useCardFocus(f);
  const [title, sub] = landscapeLines(item);
  const picture = item.images?.thumb ?? item.images?.backdrop ?? item.images?.poster;
  return (
    <Pressable {...props} onPress={onPress} style={{width}} accessibilityRole="button" accessibilityLabel={title}>
      <View style={{width, height: (width * 9) / 16}}>
        <RemoteImage path={picture} width={width} style={styles.picture}>
          <ProgressBar progress={progressOf(item)} />
        </RemoteImage>
        {focused ? <Ring /> : null}
      </View>
      <Text style={[styles.title, focused && styles.titleFocused]} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

export interface ChannelCardProps extends CardFocus {
  channel: Channel;
  onPress: () => void;
}

/** A live channel in Continue Watching: its logo on a poster-sized card. */
export function ChannelCard({channel, onPress, ...f}: ChannelCardProps) {
  const {focused, props} = useCardFocus(f);
  const width = POSTER_WIDTH;
  const [noLogo, setNoLogo] = useState(false);
  return (
    <Pressable {...props} onPress={onPress} style={{width}} accessibilityRole="button" accessibilityLabel={channel.name}>
      <View style={[styles.picture, styles.channelBox, {width, height: width * 1.5}]}>
        {channel.icon && !noLogo ? (
          <RemoteImage
            path={channel.icon}
            width={(width * 2) / 3}
            resizeMode="contain"
            placeholder="transparent"
            onError={() => setNoLogo(true)}
            style={{width: (width * 2) / 3, height: (width * 2) / 3}}
          />
        ) : (
          <Icon name={channel.radio ? 'radio' : 'tv'} size={40} color={Palette.textFaint} />
        )}
        {focused ? <Ring /> : null}
      </View>
      <Text style={[styles.title, focused && styles.titleFocused]} numberOfLines={1}>
        {channel.name}
      </Text>
    </Pressable>
  );
}

export interface CastCardProps extends CardFocus {
  person: CastMember;
  onPress: () => void;
}

export function CastCard({person, onPress, ...f}: CastCardProps) {
  const {focused, props} = useCardFocus(f);
  const width = CAST_WIDTH;
  const [noPhoto, setNoPhoto] = useState(false);
  return (
    <Pressable {...props} onPress={onPress} style={{width}} accessibilityRole="button" accessibilityLabel={person.name}>
      <View style={[styles.picture, styles.castBox, {width, height: width * 1.5}]}>
        {person.profile && !noPhoto ? (
          <RemoteImage path={person.profile} width={width} onError={() => setNoPhoto(true)} style={styles.castPhoto} />
        ) : (
          <Text style={styles.initials}>{initials(person.name)}</Text>
        )}
        {focused ? <Ring /> : null}
      </View>
      <Text style={[styles.small, focused && styles.titleFocused]} numberOfLines={2}>
        {person.name}
      </Text>
      {person.role ? (
        <Text style={styles.role} numberOfLines={2}>
          {person.role}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Someone's picture in a circle, or their first letter. */
export function Avatar({user, size}: {user: User; size: number}) {
  const [failed, setFailed] = useState(false);
  const round = {width: size, height: size, borderRadius: size / 2};
  if (user.avatar && !failed) {
    return <RemoteImage path={user.avatar} width={size} style={round} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[round, styles.letter]}>
      <Text style={[styles.letterText, {fontSize: size * 0.5}]}>{user.username.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** Who watched a card (Home's Watched by Others): their pictures, overlapping, and their names. */
function PeopleLine({people, label}: {people: User[]; label: string}) {
  return (
    <View style={styles.people}>
      {people.slice(0, 3).map((u, i) => (
        <View key={u.id} style={[styles.peopleAvatar, i > 0 && styles.peopleOverlap]}>
          <Avatar user={u} size={16} />
        </View>
      ))}
      <Text style={[styles.sub, styles.peopleLabel]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Badge({item}: {item: Item}) {
  const unwatched = unwatchedCount(item);
  if (item.state?.watched) {
    return (
      <View style={[styles.badge, styles.watched]}>
        <Icon name="check" size={16} color={Palette.accentText} />
      </View>
    );
  }
  if (unwatched > 0) {
    return (
      <View style={[styles.badge, styles.count]}>
        <Text style={styles.countText}>{unwatched}</Text>
      </View>
    );
  }
  return null;
}

export function ProgressBar({progress, height = 4}: {progress: number; height?: number}) {
  if (progress <= 0) return null;
  return (
    <View style={[styles.progress, {height}]}>
      <View style={[styles.progressFill, {width: `${progress * 100}%`, height}]} />
    </View>
  );
}

const styles = StyleSheet.create({
  picture: {borderRadius: 6, width: '100%', height: '100%'},
  ring: {
    position: 'absolute',
    left: -4,
    top: -4,
    right: -4,
    bottom: -4,
    borderWidth: 3,
    borderColor: Palette.accent,
  },
  title: {color: Palette.text, fontSize: Type.body - 1, marginTop: 6},
  titleFocused: {color: Palette.text, fontWeight: '600'},
  sub: {color: Palette.textDim, fontSize: Type.small},
  faint: {color: Palette.textFaint, fontSize: Type.small, marginTop: 2},
  small: {color: Palette.text, fontSize: Type.small, marginTop: 4},
  role: {color: Palette.textDim, fontSize: 12},
  channelBox: {backgroundColor: Palette.elevated2, alignItems: 'center', justifyContent: 'center'},
  castBox: {backgroundColor: Palette.elevated2, alignItems: 'center', justifyContent: 'center', overflow: 'visible'},
  castPhoto: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 6},
  initials: {color: Palette.textFaint, fontSize: 22, fontWeight: '600'},
  letter: {backgroundColor: Palette.elevated3, alignItems: 'center', justifyContent: 'center'},
  letterText: {color: Palette.text, fontWeight: '700'},
  people: {flexDirection: 'row', alignItems: 'center', marginTop: 3},
  peopleAvatar: {borderRadius: 9, borderWidth: 1, borderColor: Palette.background},
  peopleOverlap: {marginLeft: -6},
  peopleLabel: {marginLeft: 5, flexShrink: 1},
  badge: {position: 'absolute', top: 6, right: 6},
  watched: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {borderRadius: 11, backgroundColor: Palette.accent, paddingHorizontal: 7, paddingVertical: 2},
  countText: {color: Palette.accentText, fontSize: 12, fontWeight: '700'},
  progress: {position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(17,19,21,0.7)'},
  progressFill: {backgroundColor: Palette.accent},
});
