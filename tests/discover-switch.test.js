import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/screens/discover.js', import.meta.url), 'utf8');

test('signed out too: Events | Music at the top, the same as after logging in', () => {
  assert.doesNotMatch(page, /if \(!session\) \{\n\s+return \[topBar/, 'no separate signed-out page');
  // The event list: spotlight, this weekend, browse, trending (4 Dec).
  const events = page.slice(page.indexOf('const events = ['), page.indexOf('];', page.indexOf('const events = [')));
  assert.ok(events.includes('...(stage ? [stage] : []),') && events.includes('browse,') && events.includes('...(trending ? [trending] : []),'), 'spotlight, browse and trending are in the events part');
  assert.match(page, /music\.push\(el\('div', \{ class: 'music-home' \}, musicHome\(tracks/, 'the music home comes under the events');
});

test('signed in: Events | Music at the top; each side shows only its own things', async () => {
  const { DISCOVER_SIDES, discoverSide } = await import('../src/screens/discover.js');
  assert.deepEqual(DISCOVER_SIDES.map((side) => side.name), ['Events', 'Music']);
  assert.equal(discoverSide('music'), 'music');
  assert.equal(discoverSide('events'), 'events');
  assert.equal(discoverSide(null), 'events', 'starts on Events');
  assert.equal(discoverSide('nonsense'), 'events');
  assert.match(page, /const eventsView = el\('div', \{ class: 'discover-view' \}, \[\.\.\.events, hosts,/);
  assert.match(page, /const musicView = el\('div', \{ class: 'discover-view' \}, \[\.\.\.music,/);
  assert.match(page, /eventsView\.hidden = side !== 'events';\n\s+musicView\.hidden = side !== 'music';/);
  assert.match(page, /const topRow = el\('div', \{ class: 'dsc-top' \}, \[switcher, \.\.\.top\]\);/, 'the switch shares the top row with search and the feed button');
  assert.match(page, /return \[bar, topRow, eventsView, musicView, legalLinks\(\)\];/);
  assert.match(page, /localStorage\.setItem\(SIDE_KEY, side\)/, 'the side chosen last is remembered');
});
