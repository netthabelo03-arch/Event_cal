import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endsAt, stillOn, msUntilNextEnd, LOOK_AGAIN_MS } from '../src/events/ended.js';
import { featuredEvents } from '../src/events/featured.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-08T16:00:00Z');
const ended = { id: 'a', promoted: true, starts_at: '2026-12-07T16:30:00Z', ends_at: '2026-12-07T19:00:00Z' };
const endingSoon = { id: 'b', promoted: true, starts_at: '2026-12-08T13:00:00Z', ends_at: '2026-12-08T16:05:00Z' };
const later = { id: 'c', promoted: false, starts_at: '2026-12-10T16:00:00Z', ends_at: null };

test('an event is over at its end, or at its start when it has none', () => {
  assert.equal(endsAt(ended), Date.parse('2026-12-07T19:00:00Z'));
  assert.equal(endsAt(later), Date.parse('2026-12-10T16:00:00Z'));
  assert.deepEqual(stillOn([ended, endingSoon, later], NOW).map((e) => e.id), ['b', 'c']);
  assert.equal(msUntilNextEnd([ended, endingSoon, later], NOW), 5 * 60 * 1000);
  assert.equal(msUntilNextEnd([ended], NOW), null);
  assert.equal(LOOK_AGAIN_MS, 10 * 60 * 1000);
});

test('a promoted event leaves the Featured strip once it ends', () => {
  assert.deepEqual(featuredEvents([ended, endingSoon, later], NOW).map((e) => e.id), ['b']);
  assert.deepEqual(featuredEvents([ended, endingSoon, later], Date.parse('2026-12-08T16:06:00Z')).map((e) => e.id), []);
});

test('Discover takes ended events off while it stays open, and the Host no longer sees Promoted', () => {
  const discover = read('../src/screens/discover.js');
  assert.match(discover, /watchEnds\(\(\) => onScreenNow, \(left\) => redrawEvents\(left\), eventsView\);/);
  assert.match(discover, /function redrawEvents\(list, failed = eventsFailed\) \{\s+onScreenNow = list;/);
  assert.match(read('../src/events/ended.js'), /document\.addEventListener\('visibilitychange', check\);/, 'also when the app comes back to the front');
  assert.match(read('../src/screens/myevents.js'), /const boosted = boostedUntil\(event\.boosts\) && stillOn\(\[event\]\)\.length === 1;/);
});

test('the database stops calling an event promoted when it ends', () => {
  const sql = read('../supabase/055_promoted_until_end.sql');
  assert.match(sql, /and e\.status = 'live'\s+and coalesce\(e\.ends_at, e\.starts_at\) > now\(\);/);
  assert.match(sql, /grant execute on function public\.promoted_event_ids\(\) to anon, authenticated;/);
});
