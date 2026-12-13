// Save a ticket to the phone's wallet (13 Dec 2026). Android: Google Wallet,
// which shows the same changing code as My tickets. iPhone: Apple Wallet,
// which cannot show a changing code, so the card there has the event and a
// link to My tickets, and the code is shown in plusespot at the door.
// The work is done by the wallet Edge Function.

import { getClient } from '../auth/client.js';
import { GOOGLE_WALLET_ON, APPLE_WALLET_ON } from '../config.js';
import { isIos } from '../install.js';

/** Which wallet this phone uses, or null when that wallet is not switched on yet. */
export function walletFor(nav = globalThis.navigator, on = { google: GOOGLE_WALLET_ON, apple: APPLE_WALLET_ON }) {
  const ios = isIos(nav?.userAgent ?? '', nav?.platform ?? '', nav?.maxTouchPoints ?? 0);
  if (ios) return on.apple ? 'apple' : null;
  return on.google ? 'google' : null;
}

/** The button's words. */
export const WALLET_LABEL = { google: 'Add to Google Wallet', apple: 'Add to Apple Wallet' };

/** What saving does, said under the button. */
export const WALLET_NOTE = {
  google: 'Google Wallet shows the same code, changing every 45 seconds.',
  apple: 'Apple Wallet keeps the event and reminds you on the day. At the door, open My tickets here: the code is shown only in plusespot.',
};

/** The address to go to for saving this ticket. @returns {Promise<string>} */
export async function walletUrl(kind, ticketId) {
  const client = await getClient();
  const { data, error } = await client.functions.invoke('wallet', { body: { kind, ticket_id: ticketId } });
  if (error) {
    const answer = await error.context?.json?.().catch(() => null);
    throw new Error(answer?.error ?? error.message);
  }
  return data.url;
}

const ERRORS = {
  wallet_not_set_up: 'Saving to the wallet is not ready yet. Show the code from My tickets for now.',
  ticket_used: 'This ticket has been used at the door.',
  not_your_ticket: 'This ticket is not yours any more.',
};

export function walletErrorMessage(error) {
  const key = Object.keys(ERRORS).find((name) => String(error?.message ?? '').includes(name));
  return key ? ERRORS[key] : 'That did not work. Check the connection and try again.';
}
