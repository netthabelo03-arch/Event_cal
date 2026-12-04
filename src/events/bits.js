// Small facts about events that the redesigned Event page, My tickets and
// Discover show: how long an event runs, the Maps link, what is on this
// weekend, how many events each category has. Pure, for tests.

import { dateRange } from './discovery.js';
import { CATEGORIES } from './rules.js';
import { eventSales, eventSalesLabel } from '../tickets/rules.js';

const HOUR = 3600000;

/** "6 hours", "90 minutes", "2 days", or '' without an end. */
export function durationLabel(startsAt, endsAt) {
  if (!endsAt) return '';
  const ms = Date.parse(endsAt) - Date.parse(startsAt);
  if (!(ms > 0)) return '';
  if (ms < 2 * HOUR) return `${Math.round(ms / 60000)} minutes`;
  if (ms < 48 * HOUR) {
    const hours = Math.round(ms / HOUR * 2) / 2;
    return `${hours} hours`;
  }
  return `${Math.round(ms / (24 * HOUR))} days`;
}

/** A Google Maps search for the venue, opened in a new tab. */
export function mapsLink(venue, city) {
  const query = [venue, city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** "Sat 12 Dec · FNB Stadium" (the time left out, for cards and rows). */
export function dayVenue(event) {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(event.starts_at)).replace(',', '');
  return `${day} · ${event.venue}`;
}

/** "Free", "from R80", or '' without ticket types. */
export function priceBadge(types) {
  if (!types || types.length === 0) return '';
  const cents = Math.min(...types.map((type) => Number(type.price_cents) || 0));
  return cents === 0 ? 'Free' : `from R${Math.round(cents / 100).toLocaleString('en-US')}`;
}

/** "82% sold", "Sold out", "Open to all" for a free event, "Tickets available", or ''. */
export function salesLine(types) {
  if (!types || types.length === 0) return '';
  const label = eventSalesLabel(eventSales(types)).replace(' of tickets sold', ' sold');
  const free = types.every((type) => (Number(type.price_cents) || 0) === 0);
  return label === 'Tickets available' && free ? 'Open to all' : label;
}

/** The live events starting this weekend (Johannesburg time), soonest first. */
export function thisWeekend(events, now = Date.now()) {
  const range = dateRange('weekend', now);
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  return events
    .filter((event) => {
      const start = Date.parse(event.starts_at);
      return start >= from && start <= to;
    })
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

/** The next `count` events to start, soonest first. */
export function comingSoon(events, count = 4) {
  return events.slice().sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, count);
}

/** Each category with its number of live events, those with events first. */
export function categoryCounts(events) {
  return CATEGORIES
    .map((category) => ({ ...category, count: events.filter((event) => event.category === category.id).length }))
    .sort((a, b) => b.count - a.count);
}

/** "4 events", "1 event". */
export function eventsCount(count) {
  return `${count} ${count === 1 ? 'event' : 'events'}`;
}

/** Which live event to put in Discover's spotlight first: promoted ones, then the soonest. */
export function spotlightOrder(events, max = 5) {
  const promoted = events.filter((event) => event.promoted);
  const rest = events.filter((event) => !event.promoted).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return [...promoted, ...rest].slice(0, max);
}

/** Discover's "What's on" tabs. */
export const ON_TABS = [
  { id: 'today', name: 'Today' },
  { id: 'weekend', name: 'This weekend' },
  { id: 'month', name: 'This month' },
];

const MONTH_MS = 30 * 24 * HOUR;

/** The live events on in a tab's window (Johannesburg time), promoted first, then soonest. "This month" is the next 30 days. */
export function eventsOn(events, tab, now = Date.now()) {
  let from = now;
  let to = now + MONTH_MS;
  if (tab === 'today' || tab === 'weekend') {
    const range = dateRange(tab, now);
    from = Date.parse(range.from);
    to = Date.parse(range.to);
  }
  return events
    .filter((event) => {
      const start = Date.parse(event.starts_at);
      const end = event.ends_at ? Date.parse(event.ends_at) : start;
      // Started already but still running counts as on.
      return start <= to && Math.max(start, end) >= from;
    })
    .sort((a, b) => (b.promoted ? 1 : 0) - (a.promoted ? 1 : 0) || Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

/** The tab Discover opens on: this weekend when something is on, else this month. */
export function firstTab(events, now = Date.now()) {
  return eventsOn(events, 'weekend', now).length > 0 ? 'weekend' : 'month';
}

/** "Nothing on today.", for an empty tab. */
export function emptyTab(tab, categoryName = '') {
  const what = categoryName ? `No ${categoryName.toLowerCase()} events` : 'Nothing on';
  return `${what} ${{ today: 'today', weekend: 'this weekend', month: 'in the next 30 days' }[tab] ?? ''}.`.replace(' .', '.');
}
