// The sidebar, as in the Android TV app (ui/Sidebar.kt) and the web app: Home, the libraries (in their order from
// Settings → Libraries) and Requests, then Settings at the bottom. A strip of icons beside every screen, opened out
// over the page while the focus is in it. Left from a page's first column comes in at the page's own entry; Right or
// Back goes back to where the page had the focus. Live TV and Radio (when this account may watch) sit at the bottom,
// above Settings.

import {TVFocusGuideView} from '@amazon-devices/react-native-kepler';
import React, {useEffect, useRef, useState} from 'react';
import {Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Library} from '../api/types';
import {useBack, BACK_OVERLAY} from '../focus/useBack';
import {Route, sameDestination} from '../nav/stack';
import {Icon, IconName} from './components/Icon';
import {libraryIconName, LibraryIconName} from './format';
import {Palette, Type} from './theme';

export const RAIL_WIDTH = 56;
const FULL_WIDTH = 232;
const INSET = 8;
const COLLAPSE_MS = 80; // moving between entries blurs one before the next takes the focus

const LIBRARY_ICON: Record<LibraryIconName, IconName> = {
  film: 'film',
  tv: 'tv',
  tvRecord: 'tv',
  tvOld: 'tvOld',
  tvFlat: 'tvFlat',
  tvPlay: 'tvPlay',
  clapperboard: 'clapperboard',
  movieCamera: 'movieCamera',
  trophy: 'trophy',
  heart: 'heart',
};
const RECORDING_SPOT: [number, number, number] = [12, 13, 3];

export interface SidebarProps {
  serverName: string;
  selected: Route;
  libraries: Library[];
  /** This account may watch live TV (and radio stations, which Tvheadend has some of). */
  liveTv?: boolean;
  radio?: boolean;
  /** How many titles are asked for, or null when this account has no Requests. */
  requests?: number | null;
  onPick: (route: Route) => void;
  /** Back, or Right out of it: to the page. */
  onLeave: () => void;
  /** The focus came in (the libraries are checked again). */
  onEnter?: () => void;
  /** Whether the focus is in it. */
  onOpen?: (open: boolean) => void;
}

export function Sidebar({
  serverName,
  selected,
  libraries,
  liveTv,
  radio,
  requests,
  onPick,
  onLeave,
  onEnter,
  onOpen,
}: SidebarProps) {
  const [expanded, setExpanded] = useState(false);
  const [entryNode, setEntryNode] = useState<React.ElementRef<typeof Pressable> | null>(null);
  const collapse = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(collapse.current ?? undefined), []);

  useBack(
    () => {
      onLeave();
      return true;
    },
    expanded,
    BACK_OVERLAY,
  );

  const focus = () => {
    if (collapse.current) clearTimeout(collapse.current);
    collapse.current = null;
    if (!expanded) onEnter?.();
    setExpanded(true);
    onOpen?.(true);
  };
  const blur = () => {
    if (collapse.current) clearTimeout(collapse.current);
    collapse.current = setTimeout(() => {
      setExpanded(false);
      onOpen?.(false);
    }, COLLAPSE_MS);
  };

  const row = (route: Route, icon: IconName, label: string, opts: {count?: number; spot?: [number, number, number]} = {}) => {
    const lit = sameDestination(selected, route);
    return (
      <NavRow
        key={route.name === 'library' ? `library-${route.id}` : route.name === 'guide' ? `guide-${route.radio}` : route.name}
        icon={icon}
        label={label}
        lit={lit}
        expanded={expanded}
        count={opts.count}
        spot={opts.spot}
        nodeRef={lit ? setEntryNode : undefined}
        onFocus={focus}
        onBlur={blur}
        onPress={() => onPick(route)}
      />
    );
  };

  return (
    <View style={[styles.bar, {width: expanded ? FULL_WIDTH : RAIL_WIDTH}, expanded && styles.open]}>
      {/* Up and Down stay in it: Live TV and Radio are far below the libraries, and the page's cards are nearer. */}
      <TVFocusGuideView
        style={styles.fill}
        destinations={entryNode ? [entryNode] : undefined}
        trapFocusUp
        trapFocusDown>
        <View style={styles.head}>
          <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="contain" />
          {expanded ? (
            <Text style={styles.server} numberOfLines={1}>
              {serverName}
            </Text>
          ) : null}
        </View>
        {/* With more libraries than fit, these scroll with the focus; Settings and the rest stay at the bottom. */}
        <ScrollView style={styles.fill} showsVerticalScrollIndicator={false}>
          {row({name: 'home'}, 'home', 'Home')}
          {/* Hidden but still there when closed, on one line, so the libraries don't move as the sidebar opens (in the
              narrow strip it wrapped onto four lines and pushed them down). */}
          {libraries.length > 0 ? (
            <Text style={[styles.heading, !expanded && styles.hidden]} numberOfLines={1}>
              LIBRARIES
            </Text>
          ) : null}
          {libraries.map(lib => {
            const name = libraryIconName(lib.type, lib.icon);
            return row({name: 'library', id: lib.id, title: lib.name}, LIBRARY_ICON[name], lib.name, {
              count: lib.count,
              spot: name === 'tvRecord' ? RECORDING_SPOT : undefined,
            });
          })}
          {requests != null ? row({name: 'requests'}, 'request', 'Requests', {count: requests}) : null}
        </ScrollView>
        {liveTv ? row({name: 'guide', radio: false}, 'tv', 'Live TV') : null}
        {radio ? row({name: 'guide', radio: true}, 'radio', 'Radio') : null}
        {row({name: 'settings'}, 'settings', 'Settings')}
      </TVFocusGuideView>
    </View>
  );
}

interface NavRowProps {
  icon: IconName;
  label: string;
  lit: boolean;
  expanded: boolean;
  count?: number;
  spot?: [number, number, number];
  nodeRef?: (node: React.ElementRef<typeof Pressable> | null) => void;
  onFocus: () => void;
  onBlur: () => void;
  onPress: () => void;
}

function NavRow({icon, label, lit, expanded, count, spot, nodeRef, onFocus, onBlur, onPress}: NavRowProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      ref={nodeRef}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{selected: lit}}
      onFocus={() => {
        setFocused(true);
        onFocus();
      }}
      onBlur={() => {
        setFocused(false);
        onBlur();
      }}
      onPress={onPress}
      style={[styles.navRow, lit && styles.navLit, focused && styles.navFocused]}>
      <Icon name={icon} size={22} color={focused ? Palette.accentText : lit ? Palette.accent : Palette.textDim} spot={spot} />
      {expanded ? (
        <>
          <Text style={[styles.navLabel, lit && styles.navLabelLit, focused && styles.navLabelFocused]} numberOfLines={1}>
            {label}
          </Text>
          {count != null && count > 0 ? (
            <Text style={[styles.navCount, focused && styles.navLabelFocused]}>{count}</Text>
          ) : null}
        </>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: Palette.background,
    paddingHorizontal: INSET,
    paddingVertical: 12,
    zIndex: 10,
  },
  open: {borderRightWidth: 1, borderRightColor: Palette.border, elevation: 16},
  fill: {flex: 1},
  head: {flexDirection: 'row', alignItems: 'center', height: 44, paddingLeft: 4, marginBottom: 6},
  logo: {width: 32, height: 24},
  server: {color: Palette.text, fontSize: 17, fontWeight: '700', marginLeft: 10, flexShrink: 1},
  heading: {color: Palette.textFaint, fontSize: 11, letterSpacing: 1, marginLeft: 12, marginTop: 16, marginBottom: 6},
  hidden: {opacity: 0},
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 9,
    // Above, not below: below the last one in the list, Vega would spend a press of Down on scrolling it into view.
    marginTop: 2,
  },
  navLit: {backgroundColor: Palette.elevated2},
  navFocused: {backgroundColor: Palette.accent},
  navLabel: {color: Palette.textDim, fontSize: Type.body, marginLeft: 14, flex: 1},
  navLabelLit: {color: Palette.text},
  navLabelFocused: {color: Palette.accentText, fontWeight: '600'},
  navCount: {color: Palette.textFaint, fontSize: 12},
});
