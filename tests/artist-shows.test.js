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

test('no show promos on songs or the music home', () => {
  const np = readFileSync(new URL('../src/music/nowplaying.js', import.meta.url), 'utf8');
  assert.doesNotMatch(np, /liveBanner|Upcoming shows|showCard/);
  const home = readFileSync(new URL('../src/music/home.js', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /Upcoming shows|showsFor|showCard/);
});

test('artist page: the next event is one small line under the info line, no big box', () => {
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.doesNotMatch(detail, /onStageBadge|upcomingShowsSection/);
  assert.match(detail, /const next = shows\.length > 0 \? nextEventLine\(shows, name\) : null;\n\s+const metaSpot = el\('div', \{ class: 'artist-hero__spot' \}, \[meta, \.\.\.\(next \? \[next\] : \[\]\)\]\);/);
  assert.doesNotMatch(detail, /next\.hidden/, 'always shown when there is a next event');
  assert.match(detail, /if \(takeGoToTickets\(event\.id\)\) \{\n\s+setTimeout\(\(\) => tickets\.scrollIntoView/, 'Get tickets opens the event at its ticket box');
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

test('the Next event line opens all the artist\'s coming events, each to its own tickets', () => {
  const ui = readFileSync(new URL('../src/music/socialui.js', import.meta.url), 'utf8');
  assert.match(ui, /if \(shows\.length === 1\) \{\n\s+return ticketsLink\(first, 'next-event'/, 'one event: straight to its tickets');
  assert.match(ui, /text: `All \$\{shows\.length\} events ›`/);
  assert.match(ui, /shows\.map\(\(event\) => \{[\s\S]*?ticketsLink\(event, 'artist-events__row'/, 'each row opens its own event');
  assert.match(ui, /event\.hosting \? `\$\{artistName\} hosts` : `\$\{artistName\} plays`/, 'hosted and accepted invites both listed');
});

test('with more than one event, the Next event line takes turns showing each', () => {
  const ui = readFileSync(new URL('../src/music/socialui.js', import.meta.url), 'utf8');
  assert.match(ui, /turn = \(turn \+ 1\) % shows\.length;/);
  assert.match(ui, /if \(!wrap\.isConnected\) \{\n\s+clearInterval\(timer\);/, 'stops when the page is left');
});
