// Liking an event (042). A person's own likes are private to them; the number
// of likes on a live event is open to everyone.

import { getClient } from '../auth/client.js';

/** The ids of the events this person likes. */
export async function likedEventIds(userId) {
  if (!userId) return new Set();
  const client = await getClient();
  const { data, error } = await client.from('event_likes').select('event_id').eq('user_id', userId);
  if (error) throw error;
  return new Set(data.map((row) => row.event_id));
}

export async function likeEvent(userId, eventId) {
  const client = await getClient();
  const { error } = await client.from('event_likes').insert({ user_id: userId, event_id: eventId });
  // Liked already (a second tap, another tab): that is what was asked for.
  if (error && error.code !== '23505') throw error;
}

export async function unlikeEvent(userId, eventId) {
  const client = await getClient();
  const { error } = await client.from('event_likes').delete().eq('user_id', userId).eq('event_id', eventId);
  if (error) throw error;
}

/** Likes per event. A Map of id → count; events without likes are 0. */
export async function eventLikeCounts(eventIds) {
  if (eventIds.length === 0) return new Map();
  const client = await getClient();
  const { data, error } = await client.rpc('event_like_counts', { p_event_ids: eventIds });
  if (error) throw error;
  return new Map(data.map((row) => [row.event_id, Number(row.likes)]));
}

/** For Admins: the most liked live events. */
export async function mostLikedEvents(limit = 5) {
  const client = await getClient();
  const { data, error } = await client.rpc('most_liked_events', { p_limit: limit });
  if (error) throw error;
  return data.map((row) => ({ ...row, likes: Number(row.likes), views: Number(row.views) }));
}

/** "128", "1.2K", "34K": a like count short enough to sit under a round button. */
export function shortCount(count) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  if (n < 1000) return String(n);
  if (n < 10000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace('.0', '')}K`;
  if (n < 1000000) return `${Math.floor(n / 1000)}K`;
  return `${(Math.floor(n / 100000) / 10).toFixed(1).replace('.0', '')}M`;
}

/** "1 like", "128 likes". */
export function eventLikesLabel(count) {
  const n = Math.max(0, Number(count) || 0);
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'like' : 'likes'}`;
}

const HEART = '<path d="M12 21s-8-5.3-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.7-8 11-8 11z"></path>';

/**
 * What a like button needs, whatever it looks like: the state, the tap, the
 * roll-back when saving fails. `draw({ on, count })` redraws the button.
 * `askToSignIn()` is called instead when nobody is signed in.
 * @returns {{ toggle: () => Promise<void>, set: (on: boolean, count: number) => void }}
 */
export function likeState({ userId, eventId, on = false, count = 0, draw, askToSignIn }) {
  let state = { on, count };
  let busy = false;
  draw(state);
  return {
    set(nextOn, nextCount) {
      state = { on: nextOn, count: nextCount };
      draw(state);
    },
    async toggle() {
      if (!userId) {
        askToSignIn();
        return;
      }
      if (busy) return;
      busy = true;
      const before = state;
      state = { on: !before.on, count: Math.max(0, before.count + (before.on ? -1 : 1)) };
      draw(state);
      try {
        if (state.on) await likeEvent(userId, eventId);
        else await unlikeEvent(userId, eventId);
      } catch {
        state = before;
        draw(state);
      }
      busy = false;
    },
  };
}

export { HEART as HEART_ICON };
