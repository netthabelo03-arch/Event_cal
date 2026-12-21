// Host payouts (056): the Admin controls and what a Host sees about their money.

import { getClient } from '../auth/client.js';

/** Call a database function; a refusal becomes { code } (for example reason_needed). */
async function call(name, args) {
  const client = await getClient();
  const { data, error } = await client.rpc(name, args);
  if (error) throw { code: String(error.message ?? '').trim() };
  return data;
}

/** Everything the Admin Payouts screen shows. */
export const loadAdminPayouts = () => call('admin_payouts');
/** 1, 2 or 3 hours after the end. */
export const setPayoutHours = (eventId, hours) => call('admin_set_payout_hours', { p_event_id: eventId, p_hours: hours });
export const holdPayout = (eventId, reason) => call('admin_hold_payout', { p_event_id: eventId, p_reason: reason });
export const releasePayout = (eventId, reason) => call('admin_release_payout', { p_event_id: eventId, p_reason: reason });
/** 'auto', 'new', 'trusted' or 'paused'. */
export const setHostLevel = (hostId, level, reason) => call('admin_set_host_level', { p_host_id: hostId, p_level: level, p_reason: reason });
export const addDebt = (hostId, eventId, cents, reason) => call('admin_add_debt', { p_host_id: hostId, p_event_id: eventId, p_cents: cents, p_reason: reason });
export const coverDebt = (debtId, reason) => call('admin_cover_debt', { p_debt_id: debtId, p_reason: reason });

/** A Host's own payouts: their level, what they owe, and each event's money. */
export const loadMyPayouts = () => call('my_payouts');

/** "R1 250.50" or "1250" typed by an Admin, as cents; null if it is not an amount. */
export function randsTyped(text) {
  const clean = String(text ?? '').replace(/[R\s]/gi, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents > 0 ? cents : null;
}
