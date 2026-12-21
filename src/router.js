// Turns the part of the address after "#" into a screen to show,
// and decides which screens need a signed-in person.
//
// Anyone can browse Discover ("#/"). Opening an item ("#/event/jazz-night"),
// or the profile, needs an account: a signed-out person is sent to sign in
// and brought back to what they asked for afterwards.

import { switchedOff, NOW } from './switches.js';

const DISCOVER = { screen: 'discover' };

/** Screens whose address is just their name, like "#/signin". */
const NAMED_SCREENS = ['signup', 'signin', 'forgot', 'new-password', 'profile', 'my-events', 'new-event', 'review', 'feed', 'search', 'reminders', 'tickets', 'stalls', 'my-music', 'new-track', 'terms', 'privacy', 'payouts', 'admin', 'finance', 'admin-payouts'];

/** The kinds of item that have a details screen. */
export const ITEM_KINDS = ['event', 'host', 'artist', 'track'];

const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** An order's id is a UUID, and so is an event's (used by the door screen). */
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Screens that only a signed-in person may open. */
export const PROTECTED_SCREENS = ['profile', 'new-password', 'my-events', 'new-event', 'review', 'reminders', 'tickets', 'order', 'scan', 'stalls', 'sellers', 'my-music', 'new-track', 'edit-track', 'edit-event', 'payouts', 'admin', 'finance', 'admin-payouts'];

/**
 * Where a person may be sent back to after logging in: the screens that need
 * an account, and the pages of events, songs and artists (open to everyone,
 * but buying tickets or a fourth song asks to log in first; see gate.js).
 */
export const RETURN_SCREENS = [...PROTECTED_SCREENS, 'detail', 'feed', 'take'];

/** Screens that make no sense once signed in. */
export const GUEST_SCREENS = ['signup', 'signin', 'forgot'];

/** Screens that get the moving panel beside them on big screens. */
export const SHOWCASE_SCREENS = [...GUEST_SCREENS, 'new-password'];

/** Screens that use the full width on big screens. */
export const WIDE_SCREENS = ['discover', 'detail', 'search', 'review', 'admin', 'finance', 'admin-payouts', 'reminders', 'my-events', 'my-music', 'tickets', 'new-event', 'edit-event', 'stalls', 'sellers'];

/** The feed's sections besides Events, which is the plain "#/feed". */
export const FEED_SECTIONS = ['music'];

/** Discover's two sides for signed-in people: #/events and #/music. */
export const DISCOVER_SIDE_IDS = ['events', 'music'];

/** Screens that fill the whole window, edge to edge. */
export const FULL_SCREENS = ['feed'];

/**
 * @param {string} hash the address hash, for example "#/event/jazz-night"
 * @returns {{ screen: string, kind?: string, id?: string }}
 */
export function parseRoute(hash) {
  const parts = String(hash ?? '').replace(/^#/, '').split('/').filter(Boolean);
  if (parts.length === 1 && NAMED_SCREENS.includes(parts[0])) {
    return { screen: parts[0] };
  }
  if (parts.length === 1 && DISCOVER_SIDE_IDS.includes(parts[0])) {
    // Discover opened on its Events or Music side (signed in).
    return { screen: 'discover', id: parts[0] };
  }
  if (parts.length === 2 && parts[0] === 'feed' && FEED_SECTIONS.includes(parts[1])) {
    // The feed opened on its Music section.
    return { screen: 'feed', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'play' && /^[0-9a-f]{64}$/.test(parts[1])) {
    // An artist's invite link to confirm they are playing (033): no account needed.
    return { screen: 'play', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'ticket' && /^[0-9a-f]{64}$/.test(parts[1])) {
    // A ticket someone sent by link (054): what it is for is shown to anyone; taking it needs an account.
    return { screen: 'take', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'door' && /^[0-9a-f]{64}$/.test(parts[1])) {
    // A door scanner's own link (027): no account needed.
    return { screen: 'door', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'order' && ORDER_ID.test(parts[1])) {
    return { screen: 'order', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'edit-track' && ORDER_ID.test(parts[1])) {
    return { screen: 'edit-track', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'edit-event' && ORDER_ID.test(parts[1])) {
    return { screen: 'edit-event', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'tickets' && ORDER_ID.test(parts[1])) {
    // My tickets with one event's folder open.
    return { screen: 'tickets', id: parts[1] };
  }
  if (parts.length === 2 && parts[0] === 'scan' && ORDER_ID.test(parts[1])) {
    return { screen: 'scan', id: parts[1] };
  }
  // A Host's sellers for one event (050).
  if (parts.length === 2 && parts[0] === 'sellers' && ORDER_ID.test(parts[1])) {
    return { screen: 'sellers', id: parts[1] };
  }
  if (parts.length === 2 && ITEM_KINDS.includes(parts[0]) && ITEM_ID.test(parts[1])) {
    return { screen: 'detail', kind: parts[0], id: parts[1] };
  }
  // Anything unknown falls back to Discover instead of a blank page.
  return DISCOVER;
}

/**
 * Apply the sign-in rules to a route.
 * A signed-out person asking for a protected screen is sent to sign in;
 * a signed-in person asking for a sign-in screen is sent to Discover.
 */
export function resolveRoute(route, signedIn, on = NOW) {
  // A part that is switched off for now (the Feed, Music) opens Discover.
  if (switchedOff(route, on)) return { screen: 'discover', id: 'events' };
  if (!signedIn && PROTECTED_SCREENS.includes(route.screen)) return { screen: 'signin' };
  if (signedIn && GUEST_SCREENS.includes(route.screen)) return DISCOVER;
  return route;
}

/** @returns {string} the address hash for a route */
export function hashFor(route) {
  if (route.screen === 'discover') return DISCOVER_SIDE_IDS.includes(route.id) ? `#/${route.id}` : '#/';
  if (route.screen === 'detail') return `#/${route.kind}/${route.id}`;
  if (route.screen === 'order') return `#/order/${route.id}`;
  if (route.screen === 'scan') return `#/scan/${route.id}`;
  if (route.screen === 'sellers') return `#/sellers/${route.id}`;
  if (route.screen === 'door') return `#/door/${route.id}`;
  if (route.screen === 'take') return `#/ticket/${route.id}`;
  if (route.screen === 'play') return `#/play/${route.id}`;
  if (route.screen === 'tickets' && route.id) return `#/tickets/${route.id}`;
  if (route.screen === 'edit-track') return `#/edit-track/${route.id}`;
  if (route.screen === 'edit-event') return `#/edit-event/${route.id}`;
  if (route.screen === 'feed' && FEED_SECTIONS.includes(route.id)) return `#/feed/${route.id}`;
  return `#/${route.screen}`;
}

/**
 * Check an address that was remembered as "where to go after signing in".
 * Only a well-formed address of a protected screen is accepted, so a stored
 * value can never send someone somewhere unexpected.
 * @returns {string | null} the address, or null if it should be ignored
 */
export function safeNext(hash) {
  if (typeof hash !== 'string') return null;
  const route = parseRoute(hash);
  if (!RETURN_SCREENS.includes(route.screen) || route.screen === 'new-password') return null;
  return hashFor(route) === hash ? hash : null;
}
