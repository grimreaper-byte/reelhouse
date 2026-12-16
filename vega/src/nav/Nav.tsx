// Moving between screens: push a page, go back, or go to a sidebar destination. The screens get these from context.

import {createContext, useContext} from 'react';
import {Route} from './stack';

export interface Nav {
  /** Opens a page on top. */
  push(route: Route): void;
  /** Puts another page in the place of one that's open. */
  replace(from: Route, to: Route): void;
  /** Back: the screen under this one (false on Home, where Back leaves the app). */
  back(): boolean;
  /** A sidebar destination: Home, then that page. */
  goTo(route: Route): void;
}

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav outside NavContext');
  return nav;
}
