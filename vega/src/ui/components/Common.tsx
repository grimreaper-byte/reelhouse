// Pieces every screen uses: a message in the middle (with Try again), loading, section titles, and a row of cards
// that scrolls sideways and keeps the focus at its end (the Android TV app's focusRow).

import React from 'react';
import {ActivityIndicator, FlatList, StyleSheet, Text, View} from 'react-native';
import {FocusGroup} from '../../focus/FocusGroup';
import {Palette, Type} from '../theme';
import {FocusButton} from './FocusButton';

/** Space at a page's sides (the Android app's 16 dp). */
export const EDGE = 16;

export interface MessageProps {
  text: string;
  action?: string;
  onAction?: () => void;
  secondAction?: string;
  onSecondAction?: () => void;
}

export function CenteredMessage({text, action, onAction, secondAction, onSecondAction}: MessageProps) {
  return (
    <View style={styles.center}>
      <Text style={styles.message}>{text}</Text>
      {action || secondAction ? (
        <FocusGroup style={styles.actions}>
          {action && onAction ? <FocusButton label={action} first onPress={onAction} style={styles.action} /> : null}
          {secondAction && onSecondAction ? (
            <FocusButton label={secondAction} variant="outlined" onPress={onSecondAction} style={styles.action} />
          ) : null}
        </FocusGroup>
      ) : null}
    </View>
  );
}

export function Loading({text}: {text?: string}) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={Palette.accent} size="large" />
      {text ? <Text style={[styles.message, styles.loadingText]}>{text}</Text> : null}
    </View>
  );
}

export function SectionTitle({text, first}: {text: string; first?: boolean}) {
  return <Text style={[styles.section, first && styles.sectionFirst]}>{text}</Text>;
}

export interface CardRowProps<T> {
  title?: string;
  items: readonly T[];
  keyOf: (item: T) => string;
  renderCard: (item: T, index: number) => React.ReactElement;
  /** The first row on a screen: less space above its title. */
  first?: boolean;
  gap?: number;
}

/** A titled row of cards: scrolls sideways, keeps the focus at its last card, and comes back to the card it left. */
export function CardRow<T>({title, items, keyOf, renderCard, first, gap = 12}: CardRowProps<T>) {
  if (items.length === 0) return null;
  return (
    <View>
      {title ? <SectionTitle text={title} first={first} /> : null}
      <FocusGroup hold={{right: true}}>
        <FlatList
          horizontal
          data={items}
          keyExtractor={keyOf}
          renderItem={({item, index}) => renderCard(item, index)}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rowContent}
          ItemSeparatorComponent={() => <View style={{width: gap}} />}
          initialNumToRender={10}
          windowSize={5}
        />
      </FocusGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40},
  message: {color: Palette.textDim, fontSize: Type.body, textAlign: 'center', maxWidth: 520},
  loadingText: {marginTop: 14},
  actions: {flexDirection: 'row', marginTop: 20},
  action: {marginHorizontal: 6, minWidth: 140},
  section: {
    color: Palette.text,
    fontSize: 17,
    fontWeight: '600',
    marginLeft: EDGE,
    marginRight: EDGE,
    marginTop: 18,
    marginBottom: 10,
  },
  sectionFirst: {marginTop: 6},
  // Room above and below for the focus ring around the cards.
  rowContent: {paddingHorizontal: EDGE, paddingVertical: 5},
});
