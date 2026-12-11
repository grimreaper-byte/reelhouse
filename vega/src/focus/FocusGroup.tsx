// Focus helpers for the remote, the Android TV app's ideas (android/.../ui/common/Remote.kt) on Vega's own focus
// guide: a group that sends the focus back to where it was when it's entered again, and can hold the focus at its
// edges (a row's ends, a grid's sides) instead of letting it jump to whatever is nearest.

import {TVFocusGuideView} from '@amazon-devices/react-native-kepler';
import React from 'react';
import {StyleProp, ViewStyle} from 'react-native';

type Destination = React.ComponentProps<typeof TVFocusGuideView>['destinations'] extends (infer D)[] | undefined ? D : never;

export interface FocusGroupProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Return to the item that last had the focus (first visit: the first item). On by default. */
  remember?: boolean;
  /** Edges the focus can't leave the group by. */
  hold?: {up?: boolean; down?: boolean; left?: boolean; right?: boolean};
  /**
   * Where the focus goes when it comes into the group's area, wherever it comes in. Vega only moves the focus to
   * something roughly in line with where it is: a bar whose buttons are at its far end is reached through its whole
   * width this way.
   */
  entry?: Destination | null;
}

export function FocusGroup({children, style, remember = true, hold, entry}: FocusGroupProps) {
  return (
    <TVFocusGuideView
      style={style}
      autoFocus={remember}
      destinations={entry ? [entry] : undefined}
      trapFocusUp={hold?.up}
      trapFocusDown={hold?.down}
      trapFocusLeft={hold?.left}
      trapFocusRight={hold?.right}>
      {children}
    </TVFocusGuideView>
  );
}
