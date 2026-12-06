// Discover's Featured strip: promoted events take turns in the big tile (5 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
// The rules are pure, but their file also draws tiles: read them out of the source.
const source = read('../src/events/featured.js');
const pure = (name) => new Function(`${source.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n}\\n`))[0].replace('export ', '')}; return ${name};`)();
const featuredEvents = pure('featuredEvents');
const featuredOrder = pure('featuredOrder');

const NOW = Date.parse('2026-12-05T00:00:00Z');
const event = (id, starts, promoted = true, ends = null) => ({ id, starts_at: starts, ends_at: ends, promoted });

test('featured: the promoted events still to come, soonest first', () => {
  const list = featuredEvents([
    event('late', '2026-12-20T10:00:00Z'),
    event('plain', '2026-12-06T10:00:00Z', false),
    event('soon', '2026-12-06T10:00:00Z'),
    event('over', '2026-12-01T10:00:00Z', true, '2026-12-01T12:00:00Z'),
    event('on-now', '2026-12-04T22:00:00Z', true, '2026-12-05T02:00:00Z'),
  ], NOW);
  assert.deepEqual(list.map((item) => item.id), ['on-now', 'soon', 'late']);
});

test('whose turn it is to go first moves on by one each visit', () => {
  const list = ['a', 'b', 'c'];
  assert.deepEqual(featuredOrder(list, 0), ['a', 'b', 'c']);
  assert.deepEqual(featuredOrder(list, 1), ['b', 'c', 'a']);
  assert.deepEqual(featuredOrder(list, 5), ['c', 'a', 'b']);
  assert.deepEqual(featuredOrder([], 3), []);
});

test('the strip: 5 seconds each, paused when touched, one event does not move, and promoted events also show in What\'s on', () => {
  assert.match(source, /export const FEATURED_SECONDS = 5;/);
  assert.match(source, /const list = featuredOrder\(events, events\.length > 1 \? nextStart\(\) : 0\);/);
  assert.match(source, /stage\.addEventListener\('pointerenter', pause\);/);
  assert.match(source, /if \(!many \|\| calm \|\| paused\) return;/);
  const discover = read('../src/screens/discover.js');
  // 6 Dec: promoted events also show in What's on.
  assert.doesNotMatch(discover, /featuredIds/);
  assert.match(read('../src/app.css'), /\.ft\.is-running \.ft__bar\.is-on \.ft__fill \{ animation: ft-fill 5s linear both; \}/);
});
