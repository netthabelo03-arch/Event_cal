import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countdownLabel, dateTile, reminderWhen, fromPrice, groupReminders, calendarFile } from '../src/reminders/grid.js';

const now = Date.parse('2026-12-04T12:00:00Z');

test('countdown, date tile, reminder time and price', () => {
  assert.equal(countdownLabel('2026-12-04T20:00:00Z', now), 'Today');
  assert.equal(countdownLabel('2026-12-05T08:00:00Z', now), 'Tomorrow');
  assert.equal(countdownLabel('2026-12-14T14:00:00Z', now), 'In 10 days');
  assert.equal(countdownLabel('2026-12-27T10:00:00Z', now), 'In 3 weeks');
  assert.equal(countdownLabel('2027-03-01T10:00:00Z', now), 'In 3 months');
  assert.equal(countdownLabel('2026-12-04T10:00:00Z', now), 'Now');
  assert.deepEqual(dateTile('2026-12-14T14:00:00Z'), { month: 'DEC', day: '14' });
  assert.equal(reminderWhen('2026-12-14T14:00:00Z'), 'Email Sun 13 Dec · phone 2 h before');
  assert.equal(fromPrice([{ price_cents: 15000 }, { price_cents: 30000 }]), 'From R150');
  assert.equal(fromPrice([{ price_cents: 0 }]), 'Free entry');
  assert.equal(fromPrice([]), '');
});

test('the next event, then groups by month, then what already happened', () => {
  const events = [
    { id: 'c', title: 'Summer', starts_at: '2027-01-09T13:00:00Z', ends_at: null },
    { id: 'a', title: 'Amapiano', starts_at: '2026-12-14T14:00:00Z', ends_at: '2026-12-14T22:00:00Z' },
    { id: 'p', title: 'Rambo', starts_at: '2026-12-03T20:00:00Z', ends_at: null },
    { id: 'b', title: 'Simba', starts_at: '2026-12-19T12:00:00Z', ends_at: null },
    { id: 'on', title: 'Now on', starts_at: '2026-12-04T10:00:00Z', ends_at: '2026-12-04T23:00:00Z' },
  ];
  const { next, groups, past } = groupReminders(events, now);
  assert.equal(next.id, 'on', 'an event still on is next, not past');
  assert.deepEqual(groups.map((group) => [group.title, group.events.map((event) => event.id)]), [['December 2026', ['a', 'b']], ['January 2027', ['c']]]);
  assert.deepEqual(past.map((event) => event.id), ['p']);
});

test('Add to calendar makes an .ics file', () => {
  const ics = calendarFile({ id: 'e1', title: 'Jozi Jazz, live', starts_at: '2026-12-20T17:00:00Z', ends_at: '2026-12-20T22:00:00Z', venue: 'The Orbit', city: 'Johannesburg' }, 'https://x/#/event/e1');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261220T170000Z\r\nDTEND:20261220T220000Z/);
  assert.match(ics, /SUMMARY:Jozi Jazz\\, live/);
  assert.match(ics, /LOCATION:The Orbit\\, Johannesburg/);
});

test('the page keeps past reminders and lays out as a grid', () => {
  const api = readFileSync(new URL('../src/reminders/api.js', import.meta.url), 'utf8');
  assert.match(api, /photo_paths, teams, ticket_types\(quantity, sold, price_cents, kind\)/);
  const screen = readFileSync(new URL('../src/screens/reminders.js', import.meta.url), 'utf8');
  assert.match(screen, /if \(next\) parts\.push\(section\('Next up', \[await heroCard\(userId, next, gone, follows\)\]\)\);/);
  assert.match(screen, /section\('Already happened'/);
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.rem-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 16px; \}/);
});
