// The app's screens as a stack, as the Android app keeps them (ui/Root.kt, ui/Sidebar.kt): Home at the bottom, then
// what the sidebar picked, then pages opened from there. Back takes the top one away; never the last (Home): Back on
// Home leaves the app. Pure functions on immutable stacks, tested in Jest.

export type Route =
  | {name: 'home'}
  | {name: 'library'; id: number; title: string}
  | {name: 'item'; id: number}
  | {name: 'person'; person: string; fromItem?: number | null}
  | {name: 'search'}
  | {name: 'settings'}
  /** The player, over everything (the sidebar too): a film or episode from a position (seconds). */
  | {name: 'player'; id: number; startAt: number};

export interface Entry {
  /** Stays the same while the entry is on the stack, so its screen keeps its state. */
  key: string;
  route: Route;
}

export type Stack = readonly Entry[];

let counter = 0;

export function entry(route: Route): Entry {
  counter += 1;
  return {key: `${route.name}-${counter}`, route};
}

export function initialStack(): Stack {
  return [entry({name: 'home'})];
}

/** The same sidebar destination (a library is known by its id, not its name, which can change). */
export function sameDestination(a: Route, b: Route): boolean {
  if (a.name === 'library' && b.name === 'library') return a.id === b.id;
  return a.name === b.name;
}

/** Whether two routes show the same page. */
export function sameRoute(a: Route, b: Route): boolean {
  switch (a.name) {
    case 'library':
      return b.name === 'library' && a.id === b.id;
    case 'item':
      return b.name === 'item' && a.id === b.id;
    case 'player':
      return b.name === 'player' && a.id === b.id;
    case 'person':
      return b.name === 'person' && a.person === b.person && (a.fromItem ?? null) === (b.fromItem ?? null);
    default:
      return a.name === b.name;
  }
}

/** Whether the sidebar has an entry for this route. */
export function isDestination(r: Route): boolean {
  return r.name === 'home' || r.name === 'library' || r.name === 'settings';
}

/**
 * The stack after picking a sidebar destination: Home, then that page (Home alone for Home), keeping the entries it
 * shares with the stack at the bottom (and with them their screens' state).
 */
export function goTo(stack: Stack, destination: Route): Stack {
  const target: Route[] = destination.name === 'home' ? [destination] : [{name: 'home'}, destination];
  let keep = 0;
  while (keep < stack.length && keep < target.length && sameRoute(stack[keep].route, target[keep])) keep++;
  return [...stack.slice(0, keep), ...target.slice(keep).map(entry)];
}

/** Opens a page on top (the page already on top again: nothing changes). */
export function push(stack: Stack, route: Route): Stack {
  const top = stack[stack.length - 1];
  if (top && sameRoute(top.route, route)) return stack;
  return [...stack, entry(route)];
}

/** Back: the stack without its top, or null on the last screen (Home), where Back leaves the app. */
export function back(stack: Stack): Stack | null {
  return stack.length <= 1 ? null : stack.slice(0, -1);
}

/** The sidebar destination the screen on top belongs to (a film opened from Movies: Movies), else Home. */
export function selectedIn(stack: Stack): Route {
  return stack.slice(1).find(e => isDestination(e.route))?.route ?? {name: 'home'};
}
