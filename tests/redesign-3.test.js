// The Event page, My tickets and Discover redesign (4 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { durationLabel, mapsLink, dayVenue, priceBadge, salesLine, thisWeekend, comingSoon, categoryCounts, eventsCount, spotlightOrder } from '../src/events/bits.js';
import { typeCounts, paidLabel, pastLabel } from '../src/screens/tickets.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('durationLabel: hours, minutes, days, nothing without an end', () => {
  assert.equal(durationLabel('2026-12-14T14:00:00Z', '2026-12-14T20:00:00Z'), '6 hours');
  assert.equal(durationLabel('2026-12-14T14:00:00Z', '2026-12-14T15:30:00Z'), '90 minutes');
  assert.equal(durationLabel('2026-12-14T14:00:00Z', '2026-12-14T16:30:00Z'), '2.5 hours');
  assert.equal(durationLabel('2026-12-14T14:00:00Z', '2026-12-17T14:00:00Z'), '3 days');
  assert.equal(durationLabel('2026-12-14T14:00:00Z', null), '');
  assert.equal(durationLabel('2026-12-14T14:00:00Z', '2026-12-14T14:00:00Z'), '');
});

test('mapsLink opens a Google Maps search for the venue and city', () => {
  assert.equal(mapsLink('Soweto Theatre', 'Johannesburg'), 'https://www.google.com/maps/search/?api=1&query=Soweto%20Theatre%2C%20Johannesburg');
  assert.equal(mapsLink('FNB Stadium', ''), 'https://www.google.com/maps/search/?api=1&query=FNB%20Stadium');
});

test('dayVenue, priceBadge and salesLine, as cards show them', () => {
  assert.equal(dayVenue({ starts_at: '2026-12-12T13:30:00Z', venue: 'FNB Stadium' }), 'Sat 12 Dec · FNB Stadium');
  assert.equal(priceBadge([{ price_cents: 15000 }, { price_cents: 35000 }]), 'from R150');
  assert.equal(priceBadge([{ price_cents: 0 }]), 'Free');
  assert.equal(priceBadge([]), '');
  assert.equal(salesLine([{ quantity: 100, sold: 82, price_cents: 100 }]), '75% sold', 'the same steps as everywhere else');
  assert.equal(salesLine([{ quantity: 100, sold: 99, price_cents: 100 }]), '90% sold', 'it stays at 90 until the last ticket is gone');
  assert.equal(salesLine([{ quantity: 100, sold: 50, price_cents: 100 }]), 'Selling fast');
  assert.equal(salesLine([{ quantity: 100, sold: 100, price_cents: 100 }]), 'Sold out');
  assert.equal(salesLine([{ quantity: 100, sold: 2, price_cents: 0 }]), 'Open to all');
  assert.equal(salesLine([{ quantity: 100, sold: 2, price_cents: 5000 }]), 'Tickets available');
  assert.equal(salesLine(null), '');
});

test('thisWeekend keeps the events that start this Saturday or Sunday (Johannesburg)', () => {
  // Friday 4 Dec 2026, 16:00 in Johannesburg.
  const now = Date.parse('2026-12-04T14:00:00Z');
  const events = [
    { id: 'a', starts_at: '2026-12-05T18:00:00Z' },
    { id: 'b', starts_at: '2026-12-06T10:00:00Z' },
    { id: 'c', starts_at: '2026-12-07T10:00:00Z' },
    { id: 'd', starts_at: '2026-12-05T08:00:00Z' },
  ];
  assert.deepEqual(thisWeekend(events, now).map((event) => event.id), ['d', 'a', 'b']);
  assert.deepEqual(comingSoon(events, 2).map((event) => event.id), ['d', 'a']);
});

test('categoryCounts puts the busy categories first; spotlightOrder puts promoted events first', () => {
  const events = [{ category: 'sport', starts_at: '2026-12-10T10:00:00Z' }, { category: 'music', starts_at: '2026-12-08T10:00:00Z', promoted: true }, { category: 'sport', starts_at: '2026-12-09T10:00:00Z' }];
  const counts = categoryCounts(events);
  assert.deepEqual(counts.slice(0, 2).map((c) => [c.id, c.count]), [['sport', 2], ['music', 1]]);
  assert.equal(counts.length, 5);
  assert.deepEqual(spotlightOrder(events).map((event) => event.starts_at), ['2026-12-08T10:00:00Z', '2026-12-09T10:00:00Z', '2026-12-10T10:00:00Z']);
  assert.equal(eventsCount(1), '1 event');
  assert.equal(eventsCount(4), '4 events');
});

test('My tickets: what was bought, what was paid, and how a past event went', () => {
  const tickets = [
    { code: 'A', orders: { id: 'o1', total_cents: 31076, paid_at: '2026-12-04T09:00:00Z' }, ticket_types: { name: 'General' } },
    { code: 'B', orders: { id: 'o1', total_cents: 31076, paid_at: '2026-12-04T09:00:00Z' }, ticket_types: { name: 'General' }, checked_in_at: '2026-12-14T15:00:00Z' },
    { code: 'C', orders: { id: 'o2', total_cents: 0, created_at: '2026-12-03T09:00:00Z' }, ticket_types: { name: 'VIP' } },
  ];
  assert.equal(typeCounts(tickets), '2 × General, 1 × VIP');
  assert.equal(paidLabel(tickets), 'Paid R310.76 · 3 Dec');
  assert.equal(paidLabel([tickets[2]]), 'Free');
  assert.equal(paidLabel([{ code: 'Z' }]), '');
  assert.equal(pastLabel({ starts_at: '2026-12-03T18:00:00Z' }, tickets), '3 Dec · 3 tickets · went');
  assert.equal(pastLabel({ starts_at: '2026-12-03T18:00:00Z' }, [tickets[0]]), '3 Dec · 1 ticket · not used');
});

test('the screens are wired up', () => {
  const detail = read('../src/screens/detail.js');
  assert.match(detail, /tickets = await ticketsBox\(event, navigate, Boolean\(viewerId\), \{ onChange: \(cart\) => bar\?\.update\(cart\) \}\);/, 'the phone pay bar follows the basket');
  assert.match(detail, /pay\.addEventListener\('click', \(\) => tickets\.buy\.click\(\)\);/);
  assert.match(detail, /info\.push\(hostRow\(event, others\.length \+ \(live \? 1 : 0\)\)\);/);
  assert.match(detail, /if \(others\.length > 0\) info\.push\(moreFromHost\(event, others\)\);/);
  assert.match(detail, /actions\.push\(calendarButton\(event\), shareButton\(event\.title, `#\/event\/\$\{event\.id\}`\)\);/);
  const tickets = read('../src/screens/tickets.js');
  assert.match(tickets, /\{ id: 'coming', title: 'Coming up', count: upcoming\.length, node: comingPanel \},/);
  assert.match(tickets, /hero\.refreshQr = qr\.refresh;/, 'a refund takes the ticket out of the QR panel too');
  const api = read('../src/tickets/api.js');
  assert.match(api, /events\(id, title, starts_at, ends_at, venue, city, status, refund_days, clip_path, photo_paths, ticket_types\(quantity, sold, price_cents\)\)/);
  const events = read('../src/events/api.js');
  assert.match(events, /\.select\(`\$\{COLUMNS\}, ticket_types\(name, quantity, sold, price_cents, position, kind\)`\)\n\s+\.eq\('status', 'live'\)/, 'Discover and the feed get prices and sales with the events');
  const search = read('../src/screens/search.js');
  assert.match(search, /let text = takeSearch\(\);/, 'words typed on Discover reach the Search screen');
  const router = read('../src/router.js');
  assert.match(router, /'my-music', 'tickets', /, 'My tickets uses the laptop width');
  const css = read('../src/app.css');
  assert.match(css, /@media \(min-width: 1024px\) \{ \.pay-bar \{ display: none; \} \}/, 'the pay bar is for phones');
  assert.match(css, /\.tk-hero \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 340px; \}/, 'the QR panel sits on the right on a laptop');
  assert.match(css, /\.tk-hero__left { display: contents; }/, 'on a phone the QR code comes right after the picture');
});
