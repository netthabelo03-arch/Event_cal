// A fresh start whenever the person using this phone or computer changes
// (someone logs in, logs out, or another account logs in): nothing the last
// person did shows to the next one.
//
// Cleared: the song playing, the songs played recently (the quick picks), the
// side of Discover last chosen, the liked songs loaded, and the scroll place.
// Kept: the count of free songs played without an account (so logging out
// does not give more free songs), the one-play-a-day counting, and where a
// person who was just asked to log in (to buy tickets or keep listening)
// should be taken back to.

import { stopDeck } from './music/deck.js';
import { forgetLikes } from './music/socialui.js';
import { forgetBadges } from './music/ticks.js';

export const PERSONAL_LOCAL_KEYS = ['plusespot.recent', 'plusespot.discover-side'];
export const PERSONAL_SESSION_KEYS = ['plusespot.played'];

export function startFresh(win = window) {
  stopDeck();
  forgetLikes();
  forgetBadges();
  for (const key of PERSONAL_LOCAL_KEYS) {
    try { win.localStorage.removeItem(key); } catch { /* nothing stored */ }
  }
  for (const key of PERSONAL_SESSION_KEYS) {
    try { win.sessionStorage.removeItem(key); } catch { /* nothing stored */ }
  }
  win.scrollTo(0, 0);
}
