// Finance for Admins (040): money received, money used, and the running costs
// an Admin types in. The sums are done in the database (admin_finance).

import { getClient } from '../auth/client.js';

export const COST_CATEGORIES = ['Hosting', 'Email', 'Domain', 'Marketing', 'Legal', 'Other'];

export const FINANCE_PERIODS = [
  { id: 'month', name: 'This month' },
  { id: 'last', name: 'Last month' },
  { id: 'quarter', name: '3 months' },
  { id: 'year', name: 'This year' },
];

function iso(year, month, day) {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

/** Today in Johannesburg as YYYY-MM-DD. */
export function joburgToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(now);
}

/** The first and last day of a period, from today (YYYY-MM-DD). Pure, for tests. */
export function periodRange(id, today) {
  const [y, m] = today.split('-').map(Number);
  if (id === 'last') return { from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) };
  if (id === 'quarter') return { from: iso(y, m - 3, 1), to: today };
  if (id === 'year') return { from: iso(y, 0, 1), to: today };
  return { from: iso(y, m - 1, 1), to: today };
}

/** "1 – 4 December 2026" */
export function rangeLabel({ from, to }) {
  const fmt = (value, parts) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', ...parts }).format(new Date(`${value}T00:00:00Z`));
  if (from.slice(0, 7) === to.slice(0, 7)) return `${fmt(from, { day: 'numeric' })} – ${fmt(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `${fmt(from, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** Rands typed by a person ("1 250,50", "R99.99") to cents, or null. */
export function randsToCents(text) {
  const clean = String(text ?? '').replace(/[Rr\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents >= 1 && cents <= 100000000 ? cents : null;
}

/** What one item is, for the list and the download. */
export function itemText(item) {
  if (item.kind === 'fee') return { type: 'Ticket fee', what: item.event_title ?? 'An event' };
  if (item.kind === 'boost') return { type: 'Boost', what: `${item.event_title ?? 'An event'} · ${item.what ?? ''}`.replace(/ · $/, '') };
  if (item.kind === 'card_fee') return { type: 'Card fee', what: `Paystack, on a boost for ${item.event_title ?? 'an event'}` };
  return { type: 'Cost', what: item.what ?? 'A cost' };
}

/** The items as a CSV file for an accountant: date, type, what, amount in rands. Pure, for tests. */
export function toCsv(items) {
  const cell = (value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = items.map((item) => {
    const { type, what } = itemText(item);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date(item.at));
    return [day, type, what, (Number(item.cents) / 100).toFixed(2)].map(cell).join(',');
  });
  return ['Date,Type,What,Amount (R)', ...rows].join('\n');
}

export async function loadFinance({ from, to }) {
  const client = await getClient();
  const { data, error } = await client.rpc('admin_finance', { p_from: from, p_to: to });
  if (error) throw error;
  return data;
}

export async function addCost({ spentOn, what, category, cents }) {
  const client = await getClient();
  const { error } = await client.from('admin_costs').insert({ spent_on: spentOn, what: what.trim(), category, amount_cents: cents });
  if (error) throw error;
}

export async function removeCost(id) {
  const client = await getClient();
  const { error } = await client.from('admin_costs').delete().eq('id', id);
  if (error) throw error;
}
