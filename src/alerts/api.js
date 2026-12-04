// Alerts (047): a person's own switches for the messages plusespot may send.
// Nothing is sent unless a switch is on; "new events" and "tickets selling"
// are off until the person says yes.

import { getClient } from '../auth/client.js';

/** What a person who was never asked has: only the reminders they tap for themselves. */
export const NEVER_ASKED = Object.freeze({ asked: false, newEvents: false, ticketSales: false, reminders: true });

/** The three switches, in the order My reminders shows them. */
export const ALERT_KINDS = [
  { id: 'newEvents', name: 'New events', note: 'When an artist or team you follow, or a Host whose event you went to, has a new event approved.' },
  { id: 'ticketSales', name: 'Tickets selling', note: 'When tickets for those events, or events you set a reminder or hold a ticket for, pass 75%, 85%, 90% and 95% sold, and when they sell out.' },
  { id: 'reminders', name: 'The day before and 2 hours before', note: 'For events you tapped “Remind me” on. As today.' },
];

/** A stored row as the app uses it. Pure, for tests. */
export function settingsFrom(row) {
  if (!row) return { ...NEVER_ASKED };
  return { asked: true, newEvents: row.new_events === true, ticketSales: row.ticket_sales === true, reminders: row.reminders !== false };
}

/** "Tich · artist": one thing a person gets alerts about. Pure, for tests. */
export function sourceLabel(source) {
  const what = { artist: 'artist', team: 'team', went: 'you went' }[source.kind] ?? '';
  return what ? `${source.name} · ${what}` : source.name;
}

let cached = null;
let cachedFor = null;

export async function alertSettings(userId) {
  if (cached && cachedFor === userId) return cached;
  const client = await getClient();
  const { data, error } = await client.from('alert_settings').select('new_events, ticket_sales, reminders').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  cached = settingsFrom(data);
  cachedFor = userId;
  return cached;
}

export async function saveAlertSettings(userId, { newEvents, ticketSales, reminders }) {
  const client = await getClient();
  const { error } = await client.rpc('save_alert_settings', { p_new_events: newEvents, p_ticket_sales: ticketSales, p_reminders: reminders });
  if (error) throw error;
  cached = { asked: true, newEvents, ticketSales, reminders };
  cachedFor = userId;
  return cached;
}

/** The artists, teams and Hosts this person would hear about. */
export async function alertSources() {
  const client = await getClient();
  const { data, error } = await client.rpc('my_alert_sources');
  if (error) throw error;
  return data ?? [];
}
