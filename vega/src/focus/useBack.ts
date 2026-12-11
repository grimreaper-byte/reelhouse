// The remote's Back button. Handlers return true when they dealt with it, false to pass it on; when none does, the app
// goes back (on the first screen, out of the app to the launcher, as Amazon's tests expect).
//
// One BackHandler listener asks the handlers by level, highest first, then the latest first: the screen stack is level
// 0, a screen's own handling level 1, something over it (a menu, the sidebar) level 2. React registers a child's
// effects before its parent's, so plain BackHandler order would ask the screen stack before a screen made with it.

import {useEffect, useRef} from 'react';
import {BackHandler} from 'react-native';

export const BACK_STACK = 0;
export const BACK_SCREEN = 1;
export const BACK_OVERLAY = 2;

interface Registered {
  level: number;
  order: number;
  handler: () => boolean;
}

const handlers: Registered[] = [];
let order = 0;
let listening = false;

/** Asks the handlers in turn; whether one dealt with Back. Exported for the tests. */
export function dispatchBack(): boolean {
  const sorted = [...handlers].sort((a, b) => b.level - a.level || b.order - a.order);
  return sorted.some(h => h.handler());
}

/** Adds a handler; returns its removal. Exported for the tests. */
export function addBackHandler(handler: () => boolean, level: number): () => void {
  if (!listening) {
    listening = true;
    BackHandler.addEventListener('hardwareBackPress', dispatchBack);
  }
  const reg = {level, order: ++order, handler};
  handlers.push(reg);
  return () => {
    const i = handlers.indexOf(reg);
    if (i >= 0) handlers.splice(i, 1);
  };
}

export function useBack(handler: () => boolean, enabled = true, level = BACK_SCREEN) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return;
    return addBackHandler(() => latest.current(), level);
  }, [enabled, level]);
}
