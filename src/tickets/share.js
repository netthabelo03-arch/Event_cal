// Sending a ticket to someone by link (054). Only the buyer can send a
// ticket, and the person who takes it cannot send it on. Taking the ticket
// moves it to that person's My tickets with a code of its own.

import { getClient } from '../auth/client.js';

/** The link's address in the app: "#/ticket/<64 characters>". */
export const SHARE_TOKEN = /^[0-9a-f]{64}$/;

/** The full link to send. */
export function shareLink(token, base = `${location.origin}${location.pathname}`) {
  return `${base}#/ticket/${token}`;
}

/**
 * Whether the Send button is offered on a ticket: bought by this person (only
 * the buyer sees the order), paid, not used, not a stall, and the event has
 * not been over for 5 hours.
 */
export function canSend(ticket, now = Date.now()) {
  if (!ticket?.orders || ticket.orders.status !== 'paid' || ticket.orders.refund_status) return false;
  if (ticket.checked_in_at) return false;
  if ((ticket.ticket_types?.kind ?? 'ticket') !== 'ticket') return false;
  const end = Date.parse(ticket.events?.ends_at ?? ticket.events?.starts_at ?? '');
  return Number.isFinite(end) && now < end + SHARE_HOURS_AFTER_END * 3600 * 1000;
}

/** Hours after the event ends when an unclaimed link stops working. The database has the same number. */
export const SHARE_HOURS_AFTER_END = 5;

async function call(name, args) {
  const client = await getClient();
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}

/** Make a link for one ticket. A new link replaces one nobody has taken yet. @returns {Promise<string>} the token */
export const shareTicket = (ticketId) => call('share_ticket', { p_ticket_id: ticketId });
export const cancelShare = (ticketId) => call('cancel_ticket_share', { p_ticket_id: ticketId });
/** What a link is for. @returns {Promise<object | null>} */
export const shareInfo = async (token) => (await call('ticket_share_info', { p_token: token }))?.[0] ?? null;
/** Take the ticket. @returns {Promise<string>} the event's id */
export const claimShare = (token) => call('claim_ticket_share', { p_token: token });
/** The buyer's links: waiting and taken. */
export const myShares = async () => (await call('my_ticket_shares', {})) ?? [];

const ERRORS = {
  buyer_only: 'Only the person who bought a ticket can send it. A ticket that was sent to you cannot be sent on.',
  ticket_used: 'This ticket has been used at the door.',
  stalls_stay: 'A stall cannot be sent to someone else.',
  event_over: 'This event is over.',
  not_your_ticket: 'This is not your ticket.',
  share_unknown: 'This link is not a ticket link.',
  share_taken: 'Someone has already taken this ticket.',
  share_cancelled: 'The sender took this link back.',
  share_expired: 'This link has expired.',
  share_own: 'This is your own ticket. Send the link to the person it is for.',
};

/** Words for an error from the functions above. */
export function shareErrorMessage(error) {
  const key = Object.keys(ERRORS).find((name) => String(error?.message ?? '').includes(name));
  return key ? ERRORS[key] : 'That did not work. Check the connection and try again.';
}

/** What the link's page says for each state of a link. */
export function shareStateMessage(status) {
  switch (status) {
    case 'open': return null;
    case 'yours': return 'This ticket is already in My tickets.';
    case 'taken': return ERRORS.share_taken;
    case 'cancelled': return ERRORS.share_cancelled;
    case 'expired': return ERRORS.share_expired;
    case 'used': return ERRORS.ticket_used;
    case 'own': return ERRORS.share_own;
    default: return ERRORS.share_unknown;
  }
}
