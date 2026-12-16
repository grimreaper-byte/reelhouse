// The app's screens as a stack, as the Android app keeps them (ui/Root.kt, ui/Sidebar.kt): Home at the bottom, then
// what the sidebar picked, then pages opened from there. Back takes the top one away; never the last (Home): Back on
// Home leaves the app. Pure functions on immutable stacks, tested in Jest.

export type Route =
  | {name: 'home'}
  | {name: 'library'; id: number; title: string}
  | {name: 'item'; id: number}
  /** A film or show that isn't on the server, by its TMDB id (films and shows are numbered separately). */
  | {name: 'film'; tmdbId: number; show: boolean}
  /** fromItem: the film or show they were picked from; from one that isn't on the server, their own TMDB id. */
  | {name: 'person'; person: string; fromItem?: number | null; tmdbId?: number | null}
  | {name: 'requests'}
  | {name: 'search'}
  | {name: 'settings'}
  /** Settings → Open-source licences. */
  | {name: 'licences'}
  /** Live TV's guide, or Radio's. */
  | {name: 'guide'; radio: boolean}
  /** The player, over everything (the sidebar too): a film or episode from a position (seconds). */
  | {name: 'player'; id: number; startAt: number}
  /** The live player, over everything: a channel, or a radio station. */
  | {name: 'live'; channel: string; radio: boolean};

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
  if (a.name === 'guide' && b.name === 'guide') return a.radio === b.radio;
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
    case 'guide':
      return b.name === 'guide' && a.radio === b.radio;
    case 'live':
      return b.name === 'live' && a.channel === b.channel;
    case 'film':
      return b.name === 'film' && a.tmdbId === b.tmdbId && a.show === b.show;
    case 'person':
      return (
        b.name === 'person' &&
        a.person === b.person &&
        (a.fromItem ?? null) === (b.fromItem ?? null) &&
        (a.tmdbId ?? null) === (b.tmdbId ?? null)
      );
    default:
      return a.name === b.name;
  }
}

/** Whether the sidebar has an entry for this route. */
export function isDestination(r: Route): boolean {
  return ['home', 'library', 'requests', 'guide', 'settings'].includes(r.name);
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

/** The stack with another page in the place of one that's open (a film that has arrived on the server: its own page). */
export function replace(stack: Stack, from: Route, to: Route): Stack {
  return stack.some(e => sameRoute(e.route, from)) ? stack.map(e => (sameRoute(e.route, from) ? entry(to) : e)) : stack;
}

/** Opens a player from the phone remote: in place of the player on top, if one is open (else on top as usual). */
export function openPlayer(stack: Stack, route: Route): Stack {
  const top = stack[stack.length - 1];
  const under = top && fullScreen(top.route) && stack.length > 1 ? stack.slice(0, -1) : stack;
  // Always a new entry: the same film again from the phone (another start) starts afresh.
  return [...under, entry(route)];
}

/** Back: the stack without its top, or null on the last screen (Home), where Back leaves the app. */
export function back(stack: Stack): Stack | null {
  return stack.length <= 1 ? null : stack.slice(0, -1);
}

/** The sidebar destination the screen on top belongs to (a film opened from Movies: Movies), else Home. */
export function selectedIn(stack: Stack): Route {
  return stack.slice(1).find(e => isDestination(e.route))?.route ?? {name: 'home'};
}

/** Over the whole screen, the sidebar too: the players. */
export function fullScreen(r: Route): boolean {
  return r.name === 'player' || r.name === 'live';
}
