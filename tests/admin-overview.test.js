import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inboxEntries, rand, changeLabel } from '../src/admin/queue.js';
import { greetingFor } from '../src/screens/admin.js';

const now = Date.parse('2026-12-04T12:00:00Z');
const queue = {
  events: [{ id: 'e1', title: 'Jozi Jazz Night', host_name: 'Orbit Live', created_at: '2026-12-04T07:00:00Z' }],
  tracks: [{ id: 't1', title: 'Hallelujah', artist_name: 'Nomsa', created_at: '2026-12-01T12:00:00Z' }],
  disputes: [
    { id: 'd1', due_at: '2026-12-05T12:00:00Z', status: 'open', tracks: { title: 'Deep', artist_name: 'Lwazi' } },
    { id: 'd2', due_at: '2026-12-03T16:00:00Z', status: 'open', tracks: { title: 'Nelson M', artist_name: 'Tich' } },
  ],
  reports: [{ kind: 'event', itemId: 'e9', count: 3, reasons: ['Misleading'], first: '2026-12-04T07:12:00Z', title: 'Braai & Beats' }],
  extensions: [{ id: 'x1', requested_ends_at: '2026-12-15T00:00:00Z', events: { title: 'Amapiano Sundays' } }],
};

test('inbox: overdue disputes first, then disputes, reports, end times, events, songs', () => {
  const entries = inboxEntries(queue, now);
  assert.deepEqual(entries.map((entry) => entry.key), ['dispute-d2', 'dispute-d1', 'report-event-e9', 'time-x1', 'event-e1', 'music-t1']);
  assert.equal(entries[0].urgent, true);
  assert.equal(entries[0].label, 'Dispute · overdue');
  assert.equal(entries[4].sub, 'Orbit Live · waiting 5 h');
  assert.equal(entries[5].sub, 'waiting 3 days');
  assert.equal(entries[1].index, 0, 'points back at its place in the queue');
});

test('money and comparisons', () => {
  assert.equal(rand(4835000), 'R48,350');
  assert.equal(rand(0), 'R0');
  assert.equal(changeLabel(118, 100), '▲ 18% on the days before');
  assert.equal(changeLabel(96, 100), '▼ 4% on the days before');
  assert.equal(changeLabel(50, 0), '', 'nothing to compare');
  assert.equal(greetingFor(9), 'Good morning');
  assert.equal(greetingFor(15), 'Good afternoon');
  assert.equal(greetingFor(20), 'Good evening');
});

test('039: the overview numbers are for Admins only, totals only', () => {
  const sql = readFileSync(new URL('../supabase/039_admin_overview.sql', import.meta.url), 'utf8');
  assert.match(sql, /if not public\.is_admin\(\) then\n\s+raise exception 'admins_only'/);
  assert.match(sql, /revoke all on function public\.admin_overview\(integer\) from public, anon;/);
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /email|buyer_id|account_last4/, 'no buyer or bank details');
  assert.match(sql, /least\(greatest\(coalesce\(p_days, 7\), 1\), 90\)/, 'period kept between 1 and 90 days');
});

test('the Admin pages are wired in', () => {
  const menu = readFileSync(new URL('../src/usermenu.js', import.meta.url), 'utf8');
  assert.match(menu, /\{ href: '#\/admin', text: 'Admin overview' \}, \{ href: '#\/review', text: 'Review inbox' \}, \{ href: '#\/finance', text: 'Finance' \}/);
  const review = readFileSync(new URL('../src/screens/review.js', import.meta.url), 'utf8');
  assert.match(review, /const next = order\[order\.indexOf\(row\) \+ 1\] \?\? order\[order\.indexOf\(row\) - 1\] \?\? null;/, 'after a decision the next item opens');
});
