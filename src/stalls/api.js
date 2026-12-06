// Stalls for sellers (050): everything the screens ask the database.

import { getClient } from '../auth/client.js';
import { startCheckout } from '../tickets/api.js';

/** Turn a database refusal into { code }, the way the ticket calls do. */
function asCode(error) {
  return { code: String(error?.message ?? '').trim() };
}

async function call(name, args) {
  const client = await getClient();
  const { data, error } = await client.rpc(name, args);
  if (error) throw asCode(error);
  return data;
}

/** The signed-in person's seller details. */
export async function mySeller(userId) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').select('also_seller, seller_name, seller_goods, seller_phone').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data ?? { also_seller: false, seller_name: null, seller_goods: null, seller_phone: null };
}

/** Switch selling on (with the details) or off. */
export function saveSeller({ on, name, goods, phone }) {
  return call('save_seller', { p_on: on, p_name: name, p_goods: goods, p_phone: phone });
}

/**
 * An event's stalls, for a seller or its Host; null when there are none (or
 * the person may not see them).
 * @returns {Promise<{ ticket_type_id: string, price_cents: number, quantity: number, taken: number, admits: number, wanted: string | null, open: boolean } | null>}
 */
export async function stallOffer(eventId) {
  const rows = await call('stall_offer', { p_event_id: eventId });
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

/** The Host switches stalls on (with the details) or off. */
export function saveEventStalls(eventId, { on, priceCents = 0, quantity = 1, admits = 1, wanted = '' }) {
  return call('save_event_stalls', { p_event_id: eventId, p_on: on, p_price_cents: priceCents, p_quantity: quantity, p_admits: admits, p_wanted: wanted });
}

/** Events that want sellers now, soonest first. Empty for someone who is not a seller. */
export async function eventsWantingSellers() {
  return (await call('events_wanting_sellers', {})) ?? [];
}

export function applyForStall(eventId, quantity, goods) {
  return call('apply_for_stall', { p_event_id: eventId, p_quantity: quantity, p_goods: goods });
}

export function withdrawStall(applicationId) {
  return call('withdraw_stall', { p_application_id: applicationId });
}

/** The Host says yes or no to an application. */
export function answerStall(applicationId, yes) {
  return call('answer_stall', { p_application_id: applicationId, p_yes: yes });
}

const APPLICATION = 'id, event_id, ticket_type_id, quantity, goods, seller_name, seller_phone, unit_price_cents, status, created_at, decided_at, pay_by, paid_at, order_id';

/** The signed-in seller's applications, newest first, each with its event and (once paid) its order. */
export async function myApplications(userId) {
  const client = await getClient();
  const { data, error } = await client.from('stall_applications')
    .select(`${APPLICATION}, events(id, title, starts_at, venue, city), orders(id, status, refund_status)`)
    .eq('seller_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Every application to one of the Host's events, oldest first. Only its Host gets any. */
export async function eventApplications(eventId) {
  const client = await getClient();
  const { data, error } = await client.from('stall_applications')
    .select(`${APPLICATION}, orders(id, status, refund_status)`)
    .eq('event_id', eventId).order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** Pay for an approved application: the same checkout as tickets, with the stall as the only item. */
export function payForStall(application) {
  return startCheckout(application.event_id, [{ ticket_type_id: application.ticket_type_id, quantity: application.quantity }]);
}
