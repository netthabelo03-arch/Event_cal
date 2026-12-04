// Notifications made to read well on a paired smart watch (5 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { forWatch, ticketsUrl } from '../supabase/functions/send-reminders/schedule.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every notification carries one tag per event, and a ticket holder gets "Show ticket"', () => {
  const notice = { title: 'Chippa vs Marumo starts soon', body: 'Today at 15:00 · Old Peter Mokaba', url: 'https://x.test/app/#/event/e1' };
  assert.deepEqual(forWatch(notice, 'e1', false, 'https://x.test/app/'), { ...notice, tag: 'event-e1' });
  assert.deepEqual(forWatch(notice, 'e1', true, 'https://x.test/app/'), { ...notice, tag: 'event-e1', ticketUrl: 'https://x.test/app/#/tickets/e1' });
  assert.equal(ticketsUrl('https://x.test/app#/old', 'e9'), 'https://x.test/app/#/tickets/e9');
});

test('the service worker keeps it short, tags it, and sends "Show ticket" to the ticket', () => {
  const sw = read('../sw.js');
  assert.match(sw, /short\(typeof data\.title === 'string' \? data\.title : 'plusespot', 60\)/);
  assert.match(sw, /body: short\(typeof data\.body === 'string' \? data\.body : '', 120\)/);
  assert.match(sw, /badge: 'icons\/badge-96\.png'/);
  assert.match(sw, /\{ tag: data\.tag, renotify: true \}/);
  assert.match(sw, /\{ action: 'ticket', title: 'Show ticket' \}/);
  assert.match(sw, /event\.action === 'ticket' && event\.notification\.data\?\.ticketUrl/);
  assert.match(sw, /url\.href\.startsWith\(self\.registration\.scope\)/, 'still only opens addresses inside the app');
  assert.ok(existsSync(new URL('../icons/badge-96.png', import.meta.url)));
});

test('the job adds the watch details to reminders, sales alerts and new-event alerts', () => {
  const job = read('../supabase/functions/send-reminders/index.ts');
  assert.equal(job.match(/forWatch\(/g)?.length, 3);
});
