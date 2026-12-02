// Artist ticks and monthly listeners (036).
//
// Listeners: logged-in people who played an artist's songs in the last 28
// days, each counted once. Shown to everyone from 1,000; below that only the
// artist sees their number. Ticks, only while an artist has 1,000+ listeners:
//   gold      1,000+ listeners
//   platinum  gold, and 100,000+ plays in total
//   diamond   gold, and 1,000,000+ plays in total
// The same rules are in the database (artist_tick in 036_listeners_ticks.sql).

import { getClient } from '../auth/client.js';
import { el, icon } from '../dom.js';

export const GOLD_LISTENERS = 1000;
export const TICKS = {
  gold: { name: 'Gold tick', why: '1,000+ monthly listeners' },
  platinum: { name: 'Platinum tick', why: '1,000+ monthly listeners and 100,000+ plays' },
  diamond: { name: 'Diamond tick', why: '1,000+ monthly listeners and 1,000,000+ plays' },
};

/** The tick for given numbers (the same rule as the database). */
export function tickFor(listeners, plays) {
  if (!(listeners >= GOLD_LISTENERS)) return null;
  if (plays >= 1_000_000) return 'diamond';
  if (plays >= 100_000) return 'platinum';
  return 'gold';
}

/** "820", "1.2K", "15K", "2.3M" — short numbers for counts. */
export function shortCount(n) {
  const value = Number(n) || 0;
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(value / 1_000_000).toFixed(value < 10_000_000 ? 1 : 0).replace(/\.0$/, '')}M`;
}

/** "1.2K monthly listeners". */
export function listenersLabel(n) {
  return `${shortCount(n)} monthly ${Number(n) === 1 ? 'listener' : 'listeners'}`;
}

/** Note that a logged-in person listened to this song's artist today (once a day, counted by the database). */
export async function recordListen(trackId) {
  const client = await getClient();
  const { error } = await client.rpc('record_listen', { p_track_id: trackId });
  if (error) throw error;
}

const cache = new Map();

/**
 * Listeners (when shown), plays and tick for artists: a Map of id → { listeners, plays, tick }.
 * fresh: ask again rather than reuse numbers loaded earlier (an artist's own page in My music).
 */
export async function artistBadges(artistIds, { fresh = false } = {}) {
  const wanted = [...new Set(artistIds)].filter((id) => fresh || !cache.has(id));
  if (wanted.length > 0) {
    const client = await getClient();
    const { data, error } = await client.rpc('artist_badges', { p_artist_ids: wanted });
    if (error) throw error;
    for (const row of data ?? []) {
      cache.set(row.artist_id, { listeners: row.listeners === null ? null : Number(row.listeners), plays: Number(row.plays), tick: row.tick });
    }
  }
  return new Map(artistIds.map((id) => [id, cache.get(id) ?? { listeners: null, plays: 0, tick: null }]));
}

/** Forget loaded ticks (a different person is using the app now). */
export function forgetBadges() {
  cache.clear();
}

const CHECK = '<path d="M12 2l2.4 2.1 3.2-.3.9 3.1 2.8 1.6-1 3 1 3-2.8 1.6-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1L2.7 15.5l1-3-1-3 2.8-1.6.9-3.1 3.2.3z" fill="currentColor" stroke="none"></path><path d="M8.5 12.2l2.3 2.3 4.7-4.9" stroke="#0a0a0a" stroke-width="2.2" fill="none"></path>';

/** The tick next to an artist's name, or nothing. */
export function tickBadge(tick, size = 18) {
  if (!TICKS[tick]) return null;
  const node = el('span', { class: `tick tick--${tick}`, role: 'img', 'aria-label': `${TICKS[tick].name}: ${TICKS[tick].why}`, title: `${TICKS[tick].name}: ${TICKS[tick].why}` }, [icon(CHECK, size)]);
  return node;
}

/** Add ticks to the artist names inside `root` that carry data-artist-id, once the ticks are loaded. */
export async function addTicks(root) {
  const names = [...root.querySelectorAll('[data-artist-id]')];
  if (names.length === 0) return;
  let badges;
  try {
    badges = await artistBadges(names.map((node) => node.dataset.artistId));
  } catch {
    return;
  }
  for (const node of names) {
    const badge = tickBadge(badges.get(node.dataset.artistId)?.tick, 14);
    if (badge && !node.querySelector('.tick')) node.append(badge);
  }
}
