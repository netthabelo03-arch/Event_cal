import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noteRecent, greeting, quickPicks, popularFirst, mainGenre } from '../src/music/rules.js';
import { genreChoices } from '../src/music/home.js';

const t = (id, genre, plays = 0) => ({ id, genre, play_count: plays, title: id, artist_id: 'a' });

test('songs played on this device: newest first, each once, at most 12', () => {
  assert.deepEqual(noteRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  assert.deepEqual(noteRecent([], 'x'), ['x']);
  assert.equal(noteRecent(Array.from({ length: 12 }, (_, i) => `s${i}`), 'new').length, 12);
});

test('the greeting follows the time of day', () => {
  assert.equal(greeting(7), 'Good morning');
  assert.equal(greeting(12), 'Good afternoon');
  assert.equal(greeting(17), 'Good afternoon');
  assert.equal(greeting(18), 'Good evening');
});

test('quick picks: played here first, then the most played, six in all', () => {
  const tracks = [t('a', 'house', 1), t('b', 'house', 50), t('c', 'house', 9), t('d', 'house', 30), t('e', 'house'), t('f', 'house'), t('g', 'house', 2)];
  assert.deepEqual(quickPicks(tracks, ['e', 'gone', 'a']).map((x) => x.id), ['e', 'a', 'b', 'd', 'c', 'g']);
  assert.equal(quickPicks(tracks, []).length, 6);
});

test('artist page: most played first, and the genre they make most', () => {
  assert.deepEqual(popularFirst([t('a', 'x', 1), t('b', 'x', 9), t('c', 'x', 4)]).map((x) => x.id), ['b', 'c', 'a']);
  assert.equal(mainGenre([t('a', 'house'), t('b', 'amapiano'), t('c', 'amapiano')]), 'amapiano');
});

test('genre buttons: All, then genres that have songs, most songs first', () => {
  assert.deepEqual(genreChoices([t('a', 'house'), t('b', 'amapiano'), t('c', 'amapiano')]).map((g) => g.name), ['All', 'Amapiano', 'House']);
});

test('the music keeps playing between pages: one deck, a player bar, a Now Playing page', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /async function show\(\) \{\n[^\n]*\n\s+reclaim\(\);/, 'the song\'s video is taken back before a page changes');
  assert.match(app, /updatePlayerBar\(route\);/);
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /return \[nowPlayingPage\(track, \{ extra, about, viewerId \}\)\];/);
  assert.match(detail, /songList\('Popular', popular, \{ numbered: true/);
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /if \(song\.status === 'live' && song\.artist_id !== viewerId\) countPlay\(song\.id\);/, 'artists playing their own songs are not counted');
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(min-width: 1280px\) \{\n\s+\/\*[^*]+\*\/\n\s+\.np-panel \{ position: fixed;/, 'the Now Playing panel shows on wide screens');
});

test('videos fill their frames (4 Dec): cards crop the clip; the player\'s frame still takes the video\'s shape', () => {
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.card__clip \{ display: block; object-fit: cover;/);
  assert.match(css, /\.np-panel__picture \{ --video-ratio: 0\.5625; align-self: center; aspect-ratio: var\(--video-ratio\);/);
  // Later on 4 Dec: a photo that would lose a real part of itself is shown whole over a blurred copy (fit.test.js); nothing else is.
  assert.doesNotMatch(css.replace('img.is-whole, video.is-whole { object-fit: contain; }', ''), /object-fit: contain/, 'no video is letterboxed, and photos only by the fitting rule');
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /function fitFrame\(video\)/);
});

test('the player bar has an X that stops the song and closes the player', () => {
  const np = readFileSync(new URL('../src/music/nowplaying.js', import.meta.url), 'utf8');
  assert.match(np, /iconButton\(CLOSE, 20, 'mini__close', `Stop \$\{track\.title\} and close the player`, stopDeck\)/);
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /export function stopDeck\(\) \{\n  token \+= 1;\n  stopSound\(\);\n  track = null;/);
});

test('the player bar shows only to someone logged in with a song on', () => {
  const np = readFileSync(new URL('../src/music/nowplaying.js', import.meta.url), 'utf8');
  assert.match(np, /const show = Boolean\(track\) && isSignedIn\(\) && !barHidden\(bar\.route\);/);
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.ok(app.indexOf('setSignedIn(signedIn);') < app.indexOf('updatePlayerBar(route);'), 'the deck knows before the bar is drawn');
});

test('logging out stops the music', () => {
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /if \(wasSignedIn && !signedIn\) stopDeck\(\);/);
});

test('a fresh start when the person changes: logged in, logged out, or another account', async () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(after !== before\) startFresh\(\);/);
  const { PERSONAL_LOCAL_KEYS, PERSONAL_SESSION_KEYS } = await import('../src/fresh.js');
  assert.deepEqual(PERSONAL_LOCAL_KEYS, ['plusespot.recent', 'plusespot.discover-side'], 'quick picks and Discover side cleared');
  assert.deepEqual(PERSONAL_SESSION_KEYS, ['plusespot.played']);
  assert.equal(PERSONAL_LOCAL_KEYS.includes('plusespot.guest-songs'), false, 'free songs are not handed out again');
  const fresh = readFileSync(new URL('../src/fresh.js', import.meta.url), 'utf8');
  assert.match(fresh, /stopDeck\(\);\n  forgetLikes\(\);/);
});
