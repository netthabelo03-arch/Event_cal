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
  like: {
    title: 'Log in to like',
    lead: 'Log in or create a free account to like events and songs. You will come straight back.',
  },
  follow: {
    title: 'Log in to follow',
    lead: 'Log in or create a free account to follow artists and hear about their shows.',
  },
  ticket: {
    title: 'Log in to take your ticket',
    lead: 'Log in or create a free account and the ticket moves to your My tickets. You will come straight back.',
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

const GUEST_KEY = 'plusespot.guest-songs';

/**
 * For a signed-out person about to hear a song, anywhere on the site (the
 * player or the Feed): true if it is one of their free songs (and counts it),
 * false once the free songs are used up.
 */
export function guestTryPlay(songId) {
  let played = [];
  try {
    const saved = JSON.parse(window.localStorage.getItem(GUEST_KEY) ?? '[]');
    if (Array.isArray(saved)) played = saved;
  } catch {
    played = [];
  }
  const check = guestMayPlay(played, songId);
  if (check.allowed) {
    try {
      window.localStorage.setItem(GUEST_KEY, JSON.stringify(check.played));
    } catch {
      // Without storage the count starts again next visit.
    }
  }
  return check.allowed;
}
