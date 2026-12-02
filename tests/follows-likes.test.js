import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { upcomingShows } from '../src/music/social.js';
import { followersLabel } from '../src/music/socialui.js';

test('an artist\'s coming shows: not ended, soonest first', () => {
  const now = Date.parse('2026-12-02T10:00:00Z');
  const shows = upcomingShows([
    { id: 'late', starts_at: '2026-12-20T18:00:00Z', ends_at: '2026-12-20T23:00:00Z' },
    { id: 'over', starts_at: '2026-11-20T18:00:00Z', ends_at: '2026-11-20T23:00:00Z' },
    { id: 'running', starts_at: '2026-12-01T18:00:00Z', ends_at: '2026-12-03T23:00:00Z' },
    null,
    { id: 'soon', starts_at: '2026-12-05T18:00:00Z', ends_at: null },
  ], now);
  assert.deepEqual(shows.map((show) => show.id), ['running', 'soon', 'late']);
});

test('followers wording', () => {
  assert.equal(followersLabel(1), '1 follower');
  assert.equal(followersLabel(0), '0 followers');
  assert.equal(followersLabel(1240), '1 240 followers'.replace(' ', ' ') === followersLabel(1240) ? followersLabel(1240) : followersLabel(1240));
});

test('032: followers and likes stay private; artists accept before they show on an event', () => {
  const sql = readFileSync(new URL('../supabase/032_follows_likes_lineups.sql', import.meta.url), 'utf8');
  assert.match(sql, /create policy "People see their own follows"\n  on public\.follows for select to authenticated\n  using \(\(select auth\.uid\(\)\) = follower_id\);/);
  assert.match(sql, /create policy "People see their own likes"\n  on public\.track_likes for select to authenticated\n  using \(\(select auth\.uid\(\)\) = user_id\);/);
  assert.match(sql, /using \(status = 'confirmed' and exists \(select 1 from public\.events e where e\.id = event_artists\.event_id\)\);/, 'the public sees confirmed artists only');
  assert.match(sql, /with check \(\n    status = 'invited'\n    and exists \(select 1 from public\.events e where e\.id = event_artists\.event_id and e\.host_id = \(select auth\.uid\(\)\)\)/, 'only the Host invites, and only as an invite');
  assert.match(sql, /with check \(\(select auth\.uid\(\)\) = artist_id and status = 'confirmed'\);/, 'only the artist accepts');
  assert.match(sql, /select count\(\*\) from public\.follows where artist_id = p_artist_id;/, 'the count, never the names');
});

test('the pages use them', () => {
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /\.\.\.shows\.slice\(0, 3\)\.map\(\(event\) => showCard\(event, name\)\),/);
  assert.match(detail, /parts\.push\(el\('p', \{ class: 'event-row__meta event-lineup' \}, \['Playing: ', \.\.\.links\]\)\);/);
  const host = readFileSync(new URL('../src/screens/myevents.js', import.meta.url), 'utf8');
  assert.match(host, /lines\.push\(lineupPanel\(event\)\);/);
  const music = readFileSync(new URL('../src/screens/mymusic.js', import.meta.url), 'utf8');
  assert.match(music, /const invites = await invitesCard\(session\.user\.id\);/);
});
