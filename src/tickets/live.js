// Live ticket codes (054). A ticket's QR code holds its 12-character code
// followed by 6 digits that change every 45 seconds, so a picture of a ticket
// stops working within moments. The digits are worked out from the ticket's
// secret and the time, the same way the database does it at the door:
// the first 8 hex characters of sha256("<secret>:<window>") as a number,
// modulo one million.
//
// The secrets are fetched once and kept on the phone, so the code keeps
// changing even without signal at the door. The server's time is kept with
// them, so a phone whose clock is wrong still shows the right code.

import { getClient } from '../auth/client.js';

/** How long one code lasts. The database has the same number (ticket_code_seconds). */
export const CODE_SECONDS = 45;

/** Which 45-second window a moment falls in. */
export function windowAt(ms) {
  return Math.floor(ms / 1000 / CODE_SECONDS);
}

/** Seconds until the code changes, from 45 down to 1. */
export function secondsLeft(ms) {
  return CODE_SECONDS - (Math.floor(ms / 1000) % CODE_SECONDS);
}

/**
 * The 6 digits for a secret in one window.
 * @param {string} secret
 * @param {number} window from windowAt()
 * @returns {Promise<string>}
 */
export async function liveDigits(secret, window) {
  const bytes = new TextEncoder().encode(`${secret}:${window}`);
  const hash = new DataView(await crypto.subtle.digest('SHA-256', bytes));
  return String(hash.getUint32(0) % 1_000_000).padStart(6, '0');
}

/** What the QR code holds: the ticket's code, then the digits. */
export function liveText(code, digits) {
  return `${code}${digits}`;
}

/** The digits as people read them: "482 913". */
export function digitsLabel(digits) {
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

const KEY = (userId) => `plusespot.ticket-keys.${userId}`;

/** The secrets kept on this phone: { offset, keys: { [ticketId]: secret } }, or null. */
export function savedKeys(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY(userId)) ?? 'null');
    return saved && typeof saved.keys === 'object' ? saved : null;
  } catch {
    return null;
  }
}

/** How far this phone's clock is from the server's, in milliseconds. */
export function clockOffset(serverTime, nowMs) {
  const server = Date.parse(serverTime);
  return Number.isFinite(server) ? server - nowMs : 0;
}

/**
 * Fetch this person's ticket secrets and keep them on the phone. Without a
 * connection the ones kept earlier are used.
 * @returns {Promise<{ offset: number, keys: Record<string, string> } | null>}
 */
export async function loadKeys(userId) {
  try {
    const client = await getClient();
    const { data, error } = await client.rpc('my_ticket_keys');
    if (error) throw error;
    const fresh = { offset: clockOffset(data?.[0]?.server_time, Date.now()), keys: Object.fromEntries((data ?? []).map((row) => [row.ticket_id, row.secret])) };
    try {
      localStorage.setItem(KEY(userId), JSON.stringify(fresh));
    } catch {
      // Private browsing: the codes still work while the page is open.
    }
    return fresh;
  } catch {
    return savedKeys(userId);
  }
}
