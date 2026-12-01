import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/screens/discover.js', import.meta.url), 'utf8');

test('signed out: one page, with New music and Artists right under the events, then hosts', () => {
  assert.match(page, /if \(!session\) \{\n\s+return \[topBar\(\{ profile, session, admin \}\), \.\.\.events, \.\.\.music, hosts, legalLinks\(\)\];/);
  // The event list ends with the category rows, so music comes straight after them.
  const events = page.slice(page.indexOf('const events = ['), page.indexOf('];', page.indexOf('const events = [')));
  assert.ok(events.trim().endsWith('browse.rows,'), 'the events part ends with the category rows');
  assert.match(page, /music\.push\(row, section\('Artists', artistsFrom\(tracks\)/, 'New music, then Artists');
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
  assert.match(page, /return \[topBar\(\{ profile, session, admin \}\), switcher, eventsView, musicView, legalLinks\(\)\];/);
  assert.match(page, /localStorage\.setItem\(SIDE_KEY, side\)/, 'the side chosen last is remembered');
});
