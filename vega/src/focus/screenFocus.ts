// Where the focus was on each screen, so coming back to it (Back from a film's page, Right out of the sidebar) puts
// the focus where it was, as the Android TV app's RemoteScreen does. Vega has no focus restoring of its own: the
// focusable things on a screen register themselves by a key (a row and an item, say), the screen remembers the key
// that last had the focus, and FocusManager.focus puts it back on whatever has that key now (a reloaded row's card
// is a new view, with the same key).

import {FocusManager} from '@amazon-devices/react-native-kepler';
import {createContext, useCallback, useContext, useRef} from 'react';
import {findNodeHandle} from 'react-native';

type Node = Parameters<typeof findNodeHandle>[0];

export class FocusMemory {
  private readonly nodes = new Map<string, Node>();
  private last: string | null = null;

  /** Whether anything on this screen has had the focus (then its first item doesn't take it again). */
  get hadFocus(): boolean {
    return this.last !== null;
  }

  get lastKey(): string | null {
    return this.last;
  }

  register(key: string, node: Node) {
    this.nodes.set(key, node);
  }

  unregister(key: string, node: Node) {
    if (this.nodes.get(key) === node) this.nodes.delete(key);
  }

  focused(key: string) {
    this.last = key;
  }

  /** Forgets where the focus was (the screen starts again at its first item). */
  reset() {
    this.last = null;
  }

  /** Puts the focus back on what last had it, if it's still there; whether it could. */
  restore(): boolean {
    const node = this.last ? this.nodes.get(this.last) : undefined;
    if (!node) return false;
    const tag = findNodeHandle(node);
    if (tag == null) return false;
    try {
      FocusManager.focus(tag);
      return true;
    } catch {
      return false;
    }
  }

  /** Puts the focus on the thing with this key, if it's there. */
  focusKey(key: string): boolean {
    const node = this.nodes.get(key);
    const tag = node ? findNodeHandle(node) : null;
    if (tag == null) return false;
    try {
      FocusManager.focus(tag);
      return true;
    } catch {
      return false;
    }
  }
}

export interface ScreenInfo {
  /** The screen on top, the one showing. */
  active: boolean;
  memory: FocusMemory;
  /** Whether the focus is on this screen now, not in the sidebar beside it: only then may the screen move it. */
  holdsFocus: () => boolean;
}

export const ScreenContext = createContext<ScreenInfo | null>(null);

export function useScreen(): ScreenInfo | null {
  return useContext(ScreenContext);
}

/**
 * For something that can take the focus: a ref to give it and an onFocus to call, which remember it on its screen by
 * key. first: where the screen's focus starts (until something on it has had the focus).
 */
export function useFocusKey(key: string | undefined, first = false) {
  const screen = useScreen();
  const current = useRef<Node>(null);
  const ref = useCallback(
    (node: Node) => {
      if (!screen || key === undefined) return;
      if (node) {
        current.current = node;
        screen.memory.register(key, node);
      } else if (current.current) {
        screen.memory.unregister(key, current.current);
        current.current = null;
      }
    },
    [screen, key],
  );
  const onFocus = useCallback(() => {
    if (screen && key !== undefined) screen.memory.focused(key);
  }, [screen, key]);
  // Outside the screen stack (the sign-in screen), first is simply where the focus starts.
  const preferred = screen ? first && screen.active && !screen.memory.hadFocus : first;
  return {ref, onFocus, preferred};
}
