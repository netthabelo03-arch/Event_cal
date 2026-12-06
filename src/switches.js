// Parts of the app that can be switched off for now: the Feed and Music.
// The switches themselves are FEED_ON and MUSIC_ON in config.js. Every screen
// asks here, so switching a part back on is one word in config.js (Admin
// to-do item F4).
//
// Off means: no tab, no menu link, no headline about it, and its addresses
// open Discover instead. Nothing is deleted: songs, artists and clips stay in
// the database, and Admin and the review queue still show them.

import { FEED_ON, MUSIC_ON } from './config.js';

/** What is on, from config.js. Tests pass their own. */
export const NOW = { feed: FEED_ON, music: MUSIC_ON };

/** Screens that belong to Music. */
export const MUSIC_SCREENS = ['my-music', 'new-track', 'edit-track'];

/**
 * Whether a route belongs to a part that is switched off.
 * @param {{ screen: string, kind?: string, id?: string }} route
 */
export function switchedOff(route, on = NOW) {
  if (!route) return false;
  if (!on.feed && route.screen === 'feed') return true;
  if (on.music) return false;
  if (MUSIC_SCREENS.includes(route.screen)) return true;
  if (route.screen === 'discover' && route.id === 'music') return true;
  if (route.screen === 'feed' && route.id === 'music') return true;
  return route.screen === 'detail' && (route.kind === 'track' || route.kind === 'artist');
}

/** The bottom bar's tabs that are on. */
export function shownTabs(tabs, on = NOW) {
  return tabs.filter((tab) => (tab.id !== 'feed' || on.feed) && (tab.id !== 'music' || on.music));
}

/** Discover's sides that are on (Events always is). */
export function shownSides(sides, on = NOW) {
  return sides.filter((side) => (side.side ?? side.id) !== 'music' || on.music);
}

const MUSIC_WORDS = /music|artist|song|\btracks?\b|sound|listen|hear it|press play|play it|stream|playlist|get heard/i;

/** Discover's headlines without the ones about a part that is off. */
export function shownHeadlines(lines, on = NOW) {
  return lines.filter((line) => (on.feed || !/\bfeed\b/i.test(line)) && (on.music || !MUSIC_WORDS.test(line)));
}
