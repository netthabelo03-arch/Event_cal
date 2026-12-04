import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { showLabel } from '../src/music/socialui.js';

test('an artist\'s shows include events they host, not only ones they play at', () => {
  const social = readFileSync(new URL('../src/music/social.js', import.meta.url), 'utf8');
  assert.match(social, /client\.from\('events'\)\.select\(`\$\{EVENT_COLUMNS\}, host_id`\)\.in\('host_id', ids\)\.eq\('status', 'live'\)\.is\('cancelled_at', null\)/);
  assert.match(social, /event\.status === 'live' && !event\.cancelled_at/, 'never an event in review or cancelled');
  assert.equal(showLabel({ hosting: true }, 'Tich'), 'Tich hosts');
  assert.equal(showLabel({ hosting: false }, 'Tich'), 'See Tich live');
});

test('the next show sits on the song, under the title, with Get tickets', () => {
  const np = readFileSync(new URL('../src/music/nowplaying.js', import.meta.url), 'utf8');
  assert.match(np, /\.\.\.\(shows\.length > 0 \? \[liveBanner\(shows\[0\], artistName, shows\.length - 1\)\] : \[\]\),\n\s+progress\(\),/);
  assert.match(np, /name: 'Upcoming shows'/);
  const ui = readFileSync(new URL('../src/music/socialui.js', import.meta.url), 'utf8');
  assert.match(ui, /'Get tickets'\]\),\n  \]\);\n\}/);
});

test('artist page: Upcoming shows; music home: Upcoming shows from followed and played artists', () => {
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.doesNotMatch(detail, /onStageBadge/, 'no badge in the top of the artist page');
  assert.match(detail, /if \(takeGoToTickets\(event\.id\)\) \{\n\s+setTimeout\(\(\) => tickets\.scrollIntoView/, 'Get tickets opens the event at its ticket box');
  const home = readFileSync(new URL('../src/music/home.js', import.meta.url), 'utf8');
  assert.match(home, /const wanted = \[\.\.\.new Set\(\[\.\.\.followed, \.\.\.recentArtists/);
});

test('artist page: while their music plays, the next event shows under the info line', () => {
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /const on = currentTrack\(\)\?\.artist_id === artistId && playing\(\);\n\s+next\.hidden = !on;\n\s+\};/);
  assert.doesNotMatch(detail, /meta\.hidden = on;/, 'genre, songs and followers stay');
});

test('038: events have up to 4 photos and/or a video, at least one', async () => {
  const { eventMedia, hasMedia, MAX_PHOTOS } = await import('../src/events/photos.js');
  assert.equal(MAX_PHOTOS, 4);
  assert.deepEqual(eventMedia({ clip_path: 'v.mp4', photo_paths: ['a', 'b'] }).map((item) => item.kind), ['video', 'photo', 'photo'], 'video first, then photos');
  assert.equal(eventMedia({ clip_path: null, photo_paths: ['a', 'b', 'c', 'd', 'e'] }).length, 4);
  assert.equal(hasMedia({ clip: false, photos: 0 }), false);
  assert.equal(hasMedia({ clip: false, photos: 1 }), true);
  const { checkEvent } = await import('../src/events/rules.js');
  const { errors } = checkEvent({ title: '', date: '', time: '', endDate: '', endTime: '', venue: '', category: null, description: '', clipFile: null, clipSeconds: null, photoCount: 0 }, Date.now());
  assert.equal(errors.clip, 'Add at least 1 photo or a video.');
  const withPhoto = checkEvent({ title: '', date: '', time: '', endDate: '', endTime: '', venue: '', category: null, description: '', clipFile: null, clipSeconds: null, photoCount: 1 }, Date.now());
  assert.equal(withPhoto.errors.clip, undefined, 'a photo is enough');
  const sql = readFileSync(new URL('../supabase/038_event_photos.sql', import.meta.url), 'utf8');
  assert.match(sql, /check \(clip_path is not null or cardinality\(photo_paths\) >= 1\)/);
  assert.match(sql, /check \(cardinality\(photo_paths\) <= 4\)/);
  assert.match(sql, /and not exists \(select 1 from public\.events e where o\.bucket_id = 'photos' and o\.name = any \(e\.photo_paths\)\)/, 'the clean-up never removes an event\'s photos');
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /const gallery = await eventGallery\(event, clipUrl/);
  const feed = readFileSync(new URL('../src/screens/feed.js', import.meta.url), 'utf8');
  assert.match(feed, /\.filter\(\(event\) => event\.clip_path\)/, 'the Feed plays videos only');
});
