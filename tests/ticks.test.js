import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tickFor, shortCount, listenersLabel, GOLD_LISTENERS } from '../src/music/ticks.js';

test('ticks: gold at 1,000 listeners; platinum and diamond by plays, only with 1,000+ listeners', () => {
  assert.equal(GOLD_LISTENERS, 1000);
  assert.equal(tickFor(999, 5_000_000), null);
  assert.equal(tickFor(1000, 10), 'gold');
  assert.equal(tickFor(1500, 99_999), 'gold');
  assert.equal(tickFor(1500, 100_000), 'platinum');
  assert.equal(tickFor(1500, 1_000_000), 'diamond');
  assert.equal(tickFor(null, 1_000_000), null);
});

test('the same rule in the database', () => {
  const sql = readFileSync(new URL('../supabase/036_listeners_ticks.sql', import.meta.url), 'utf8');
  assert.match(sql, /when coalesce\(p_listeners, 0\) < public\.listener_gold\(\) then null\n    when coalesce\(p_plays, 0\) >= 1000000 then 'diamond'\n    when coalesce\(p_plays, 0\) >= 100000 then 'platinum'\n    else 'gold'/);
  assert.match(sql, /case when n\.listeners >= public\.listener_gold\(\) or n\.artist_id = auth\.uid\(\) or public\.is_admin\(\)\n              then n\.listeners end/, 'public sees the count only from 1,000');
  assert.match(sql, /revoke all on public\.artist_listens from anon, authenticated;/, 'who listened is never readable');
  assert.match(sql, /day < \(now\(\) at time zone 'Africa\/Johannesburg'\)::date - 35/, 'forgotten after 35 days');
});

test('short counts', () => {
  assert.equal(shortCount(820), '820');
  assert.equal(shortCount(1200), '1.2K');
  assert.equal(shortCount(1000), '1K');
  assert.equal(shortCount(15400), '15K');
  assert.equal(shortCount(2_300_000), '2.3M');
  assert.equal(listenersLabel(1200), '1.2K monthly listeners');
});

test('logged-in plays count toward listeners; artist page, Now Playing and artist chips show ticks', () => {
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /if \(signedIn && song\.status === 'live'\) recordListen\(song\.id\)/);
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /const tick = tickBadge\(badge\.tick, 26\);/);
  const privacy = readFileSync(new URL('../src/screens/legal.js', import.meta.url), 'utf8');
  assert.match(privacy, /these notes are deleted after 35 days/);
});

test('My music always asks for the artist\'s own numbers fresh', () => {
  const music = readFileSync(new URL('../src/screens/mymusic.js', import.meta.url), 'utf8');
  assert.match(music, /artistBadges\(\[session\.user\.id\], \{ fresh: true \}\)/);
});
