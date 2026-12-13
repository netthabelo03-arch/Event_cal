import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/screens/discover.js', import.meta.url), 'utf8');

test('signed out too: Events | Music at the top, the same as after logging in', () => {
  assert.doesNotMatch(page, /if \(!session\) \{\n\s+return \[topBar/, 'no separate signed-out page');
  assert.match(page, /const events = eventsSide\(liveEvents, \{ profile, session, eventsFailed, search \}\);/, 'one events side for everyone');
  assert.match(page, /musicSpot\.replaceChildren\(el\('div', \{ class: 'music-home' \}, home\.musicHome\(tracks/, 'the music home fills the Music side once it is first shown');
});

test('signed in: Events | Music at the top; each side shows only its own things', async () => {
  const { DISCOVER_SIDES, discoverSide } = await import('../src/screens/discover.js');
  assert.deepEqual(DISCOVER_SIDES.map((side) => side.name), ['Events', 'Music']);
  assert.equal(discoverSide('music', { feed: true, music: true }), 'music');
  assert.equal(discoverSide('music', { feed: false, music: false }), 'events', 'Music switched off: Events');
  assert.equal(discoverSide('events'), 'events');
  assert.equal(discoverSide(null), 'events', 'starts on Events');
  assert.equal(discoverSide('nonsense'), 'events');
  assert.match(page, /const eventsView = el\('div', \{ class: 'discover-view' \}, \[\.\.\.events,/);
  assert.match(page, /const musicView = el\('div', \{ class: 'discover-view' \}, \[musicSpot,/);
  assert.match(page, /eventsView\.hidden = side !== 'events';\n\s+musicView\.hidden = side !== 'music';/);
  assert.match(page, /return \[bar, eventsView, musicView, legalLinks\(\)\];/, 'the switch left the screen: the bottom bar and the side menu choose the side (4 Dec)');
  assert.match(page, /localStorage\.setItem\(SIDE_KEY, side\)/, 'the side chosen last is remembered');
});
