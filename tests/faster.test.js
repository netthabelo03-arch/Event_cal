// Making the app quicker to open (4 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { usable, sameEvents, SAVED_FOR_MS } from '../src/events/saved.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('saved events: shown only when recent, and never an event that has ended since', () => {
  const now = Date.parse('2026-12-04T19:00:00Z');
  const events = [
    { id: 'ended', starts_at: '2026-12-04T10:00:00Z', ends_at: '2026-12-04T18:00:00Z' },
    { id: 'on', starts_at: '2026-12-04T17:00:00Z', ends_at: '2026-12-04T23:00:00Z' },
    { id: 'later', starts_at: '2026-12-10T17:00:00Z', ends_at: null },
  ];
  assert.deepEqual(usable({ at: now - 60000, events }, now).map((e) => e.id), ['on', 'later']);
  assert.equal(usable({ at: now - SAVED_FOR_MS - 1, events }, now), null, 'too old');
  assert.equal(usable({ at: now + 60000, events }, now), null, 'a clock that went backwards');
  assert.equal(usable(null, now), null);
  assert.equal(usable({ at: now, events: 'x' }, now), null);
  assert.equal(sameEvents(events, JSON.parse(JSON.stringify(events))), true);
  assert.equal(sameEvents(events, events.slice(1)), false);
});

test('Discover: saved events first, the fresh list after; events and boosts asked for together; music only when shown', () => {
  const page = read('../src/screens/discover.js');
  assert.match(page, /const saved = savedEvents\(\);\n\s+const fresh = listLiveEvents\(\)\.then\(\(list\) => \{ saveEvents\(list\); return list; \}\);/);
  assert.match(page, /if \(!eventsView\.isConnected \|\| sameEvents\(list, saved\)\) return;/, 'drawn again only when something changed');
  assert.match(page, /if \(side === 'music'\) loadMusic\(\);/);
  assert.doesNotMatch(page, /^import .*music\/home\.js/m, 'the music home is not loaded with the Events side');
  const api = read('../src/events/api.js');
  assert.match(api, /const \[\{ data, error \}, promoted\] = await Promise\.all\(\[/);
});

test('start-up: every screen is loaded on first use, and the rest is fetched in the background', () => {
  const app = read('../src/app.js');
  assert.doesNotMatch(app, /^import .* from '\.\/screens\//m, 'no screen is loaded before it is needed');
  assert.equal(app.match(/\(\) => import\('\.\/screens\/[a-z]+\.js'\)\.then\(\(m\) => m\.render[A-Za-z]+\),/g).length, 30);
  assert.match(app, /const render = await SCREENS\[route\.screen\]\(\);/);
  assert.match(app, /root\.replaceChildren\(\.\.\.content\);\n\s+root\.focus\(\{ preventScroll: true \}\);\n\s+window\.scrollTo\(0, 0\);\n\s+warmUp\(\);/);
});

test('service worker: versioned files come from the saved copy without asking the server; the page itself is always checked', () => {
  const sw = read('../sw.js');
  assert.match(sw, /if \(url\.searchParams\.has\('v'\)\) \{\n\s+event\.respondWith\(\n\s+caches\.match\(request\)\.then\(\(saved\) => saved \?\? fetch\(request\)/);
  assert.match(sw, /fetch\(request, \{ cache: 'no-cache' \}\)/, 'index.html still goes to the network first');
  assert.match(sw, /\.catch\(\(\) => caches\.match\(request\)\.then\(\(saved\) => saved \?\? Response\.error\(\)\)\)/, 'offline falls back to what is saved');
});

test('lighter pictures: Discover shows stills, and photos already seen come from the device', async () => {
  const { stillMedia } = await import('../src/events/rotator.js');
  const video = { kind: 'video', path: 'a.mp4' };
  const photos = [{ kind: 'photo', path: '1.jpg' }, { kind: 'photo', path: '2.jpg' }];
  assert.deepEqual(stillMedia([video, ...photos]), photos, 'photos only when there are photos');
  assert.deepEqual(stillMedia([video]), [{ ...video, still: true }], 'a video-only event shows its first moment, not playing');
  assert.deepEqual(stillMedia([]), []);
  assert.match(read('../src/events/tiles.js'), /rotatingPicture\(event, clipUrl, 'mz__picture', \{ still: true \}\)/);
  assert.match(read('../src/events/rotator.js'), /if \(node\.tagName === 'VIDEO' && !items\[k\]\.still\) \{/, 'a still video is never played');
  const sw = read('../sw.js');
  assert.match(sw, /const PICTURE = \/\\\/storage\\\/v1\\\/object\\\/public\\\/photos\\\/\.\+\\\.\(jpe\?g\|png\|webp\)\$\/i;/, 'photos only, never videos');
  assert.match(sw, /if \(!PICTURE\.test\(url\.pathname\) \|\| request\.headers\.has\('range'\)\) return;/);
  assert.match(sw, /names\.filter\(\(name\) => name !== CACHE && name !== PICTURES\)/, 'an app update does not throw the saved photos away');
  assert.match(sw, /keys\.slice\(0, Math\.max\(0, keys\.length - MOST_PICTURES\)\)/, 'the oldest go when there are too many');
  assert.match(read('../src/events/photos.js'), /const LONG_SIDE = 1600;/, 'photos are shrunk before upload (038)');
});
