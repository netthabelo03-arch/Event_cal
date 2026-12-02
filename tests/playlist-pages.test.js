import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playlistFor, nextTrack, genreTone } from '../src/music/rules.js';
import { TABS, tabFor, showsTabBar } from '../src/tabbar.js';

const t = (id, artist, genre) => ({ id, artist_id: artist, genre, title: id });

test('a song\'s Next up list: same artist first, then same genre, then the rest; unplayed before played', () => {
  const current = t('now', 'tich', 'amapiano');
  const all = [current, t('a', 'other', 'house'), t('b', 'other', 'amapiano'), t('c', 'tich', 'afrobeats'), t('d', 'tich', 'house')];
  assert.deepEqual(playlistFor(current, all).map((x) => x.id), ['c', 'd', 'b', 'a']);
  assert.deepEqual(playlistFor(current, all, ['c']).map((x) => x.id), ['d', 'b', 'a', 'c'], 'already played goes last');
  assert.equal(playlistFor(current, all)[0].id, nextTrack(current, all).id, 'the first in the list is what plays next');
  assert.equal(playlistFor(current, all, [], 2).length, 2);
  assert.deepEqual(playlistFor(current, [current]), []);
  assert.equal(genreTone('amapiano'), '#1e3a5f');
  assert.equal(genreTone('nonsense'), genreTone('other'));
});

test('song and artist pages: the song in a big card, then the list', () => {
  const page = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(page, /variant: 'card',/);
  assert.match(page, /parts\.push\(queueSection\('Next up', queue\)\)/);
  assert.match(page, /caption: 'Latest song'/);
  assert.match(page, /queueSection\(`More from \$\{name\}`, rest\)/);
  const cards = readFileSync(new URL('../src/music/cards.js', import.meta.url), 'utf8');
  assert.match(cards, /export function queueRow\(track\)/);
  assert.match(cards, /`\$\{track\.artist_name \|\| 'An artist'\} · \$\{genreName\(track\.genre\)\}`/);
});

test('on a phone, a bar at the bottom: Discover, Music, Feed, Tickets', () => {
  assert.deepEqual(TABS.map((tab) => [tab.text, tab.href]), [['Discover', '#/events'], ['Music', '#/music'], ['Feed', '#/feed'], ['Tickets', '#/tickets']]);
  assert.equal(tabFor({ screen: 'discover' }), 'discover');
  assert.equal(tabFor({ screen: 'discover', id: 'music' }), 'music');
  assert.equal(tabFor({ screen: 'detail', kind: 'track', id: 'x' }), 'music');
  assert.equal(tabFor({ screen: 'detail', kind: 'artist', id: 'x' }), 'music');
  assert.equal(tabFor({ screen: 'detail', kind: 'event', id: 'x' }), null);
  assert.equal(tabFor({ screen: 'order', id: 'x' }), 'tickets');
  assert.equal(showsTabBar({ screen: 'feed' }), false, 'the full-screen feed has its own controls');
  assert.equal(showsTabBar({ screen: 'door', id: 'x' }), false);
  assert.equal(showsTabBar({ screen: 'discover' }), true);
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(min-width: 1024px\) \{\n\s+\.tabbar \{ display: none; \}/, 'laptops use the side menu');
});

test('the song card takes the video\'s own shape', async () => {
  const { cardRatio } = await import('../src/music/player.js');
  assert.equal(cardRatio(1080, 1920), '0.5625');
  assert.equal(cardRatio(1920, 1080), '1.7778');
  assert.equal(cardRatio(0, 1920), null);
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.player--card \{ --video-ratio: 0\.5625; aspect-ratio: var\(--video-ratio\);/);
  assert.match(css, /\.player--card \.player__video \{ object-fit: cover;/);
});
