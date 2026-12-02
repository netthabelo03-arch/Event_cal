// Asking a signed-out person to log in, at the two moments it is needed:
// after three songs, and when they go to pay for tickets. Everything else
// (browsing, events, artists, the first three songs) is open to everyone.
//
// The reason is remembered for half an hour, so the log-in and sign-up
// screens can say why they appeared; after logging in, the person goes back
// to where they were (next.js).

import { saveNext } from './next.js';

const REASON_KEY = 'plusespot.signin-reason';
const KEEP_MS = 30 * 60 * 1000;

/** How many different songs a signed-out person can play. */
export const FREE_SONGS = 3;

export const REASONS = {
  songs: {
    title: 'Keep listening',
    lead: `You have played ${FREE_SONGS} songs. Log in or create a free account to keep listening.`,
  },
  reminder: {
    title: 'Log in for reminders',
    lead: 'Log in or create a free account and we will remind you before the event.',
  },
  tickets: {
    title: 'Log in to buy tickets',
    lead: 'Log in or create a free account to pay for tickets. You will come straight back to this event.',
  },
};

/** Remember why, remember where to come back to, and open the log-in screen. */
export function askToSignIn(reason, next) {
  saveNext(next);
  try {
    window.sessionStorage.setItem(REASON_KEY, JSON.stringify({ reason, at: Date.now() }));
  } catch {
    // Without storage the log-in screen shows its usual words.
  }
  window.location.hash = '#/signin';
}

/** Why the person was asked to log in, if it was one of the reasons above and recent. */
export function signInReason(now = Date.now()) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(REASON_KEY) ?? 'null');
    if (!saved || !REASONS[saved.reason] || now - saved.at > KEEP_MS) return null;
    return REASONS[saved.reason];
  } catch {
    return null;
  }
}

/** Forget the reason (once signed in). */
export function clearSignInReason() {
  try {
    window.sessionStorage.removeItem(REASON_KEY);
  } catch {
    // Nothing to forget.
  }
}

/**
 * Whether a signed-out person may start this song: any of the first three
 * different songs, and those again. Returns the updated list to keep.
 * @returns {{ allowed: boolean, played: string[] }}
 */
export function guestMayPlay(played, songId, free = FREE_SONGS) {
  if (played.includes(songId)) return { allowed: true, played };
  if (played.length >= free) return { allowed: false, played };
  return { allowed: true, played: [...played, songId] };
}
