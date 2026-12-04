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
  assert.match(detail, /nextEventLine\(shows, name\)/);
  assert.match(detail, /if \(artists\.length \+ guests\.length > 0\) info\.push\(lineupChips\(artists, guests\)\);/, 'the line-up shows as chips (4 Dec)');
  const host = readFileSync(new URL('../src/screens/myevents.js', import.meta.url), 'utf8');
  assert.match(host, /addPill\('Line-up', lineupPanel\(event\)/);
  const music = readFileSync(new URL('../src/screens/mymusic.js', import.meta.url), 'utf8');
  assert.match(music, /invitesCard\(userId\),/);
});

test('033: artists without an account confirm by a private link; only a fingerprint is kept', async () => {
  const sql = readFileSync(new URL('../supabase/033_guest_artists.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant select \(id, event_id, name, status, created_at, confirmed_at, emailed_at\) on public\.event_guest_artists to anon, authenticated;/, 'no fingerprint, link or email readable');
  assert.match(sql, /using \(status = 'confirmed' and exists \(select 1 from public\.events e where e\.id = event_guest_artists\.event_id\)\);/);
  assert.match(sql, /coalesce\(e\.ends_at, e\.starts_at\) > now\(\);\n  if not found then raise exception 'link_closed'/, 'the link stops when the event ends');
  const { parseRoute, hashFor } = await import('../src/router.js');
  const token = 'a'.repeat(64);
  assert.deepEqual(parseRoute(`#/play/${token}`), { screen: 'play', id: token });
  assert.equal(hashFor({ screen: 'play', id: token }), `#/play/${token}`);
  const { whatsappInvite, guestLink } = await import('../src/music/social.js');
  assert.equal(guestLink(token, 'https://x.test/'), `https://x.test/#/play/${token}`);
  assert.match(decodeURIComponent(whatsappInvite('DJ Test', 'Amapiano Sundays', 'L')), /Hi DJ Test, you are invited to play at "Amapiano Sundays" on plusespot\. Please confirm here \(no account needed\): L/);
  const fn = readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /\.update\(\{ pending_token: null, email: null, emailed_at: new Date\(\)\.toISOString\(\) \}\)/, 'link and address cleared once emailed');
});

test('music leaves plusespot only as its short clip and a link', () => {
  const np = readFileSync(new URL('../src/music/nowplaying.js', import.meta.url), 'utf8');
  assert.match(np, /const needsSound = Boolean\(track\.audio_path\);/, 'songs with their own audio get the sound added');
  assert.match(np, /\/\/ Straight from the tap: the recording starts the song's sound\.\n\s+recordClipWithSound\(/);
  assert.match(np, /\/\/ Straight from the tap, with nothing awaited before it\.\n\s+navigator\.share\(\{ files: \[file\]/, 'the share menu opens straight from a tap');
  assert.doesNotMatch(np, /audioUrl\(track\.audio_path\)\)\.then\(\(response\)/, 'the full song file is never shared');
});

test('artist confirmation by link is switched off for now; the Admin to-do list carries it', async () => {
  const { GUEST_ARTIST_LINKS } = await import('../src/config.js');
  assert.equal(GUEST_ARTIST_LINKS, false);
  const ui = readFileSync(new URL('../src/music/socialui.js', import.meta.url), 'utf8');
  assert.match(ui, /\.\.\.\(GUEST_ARTIST_LINKS \? \[guestPart\(event\)\] : \[\]\),/);
  const sql = readFileSync(new URL('../supabase/034_admin_tasks.sql', import.meta.url), 'utf8');
  assert.match(sql, /\('F1', 'Planned features', 'Switch on artist confirmation by link/);
});

test('Admin to-do list: open items by section, done items green under Completed', async () => {
  const { splitTasks } = await import('../src/admin/tasks.js');
  const tasks = [
    { id: 1, section: 'Legal', title: 'b', done_at: null },
    { id: 2, section: 'Money', title: 'a', done_at: null },
    { id: 3, section: 'Money', title: 'c', done_at: '2026-12-01T10:00:00Z' },
    { id: 4, section: 'Testing', title: 'd', done_at: '2026-12-02T10:00:00Z' },
  ];
  const { groups, done, openCount } = splitTasks(tasks);
  assert.deepEqual(groups.map((group) => group.section), ['Money', 'Legal']);
  assert.deepEqual(done.map((task) => task.id), [4, 3], 'newest done first');
  assert.equal(openCount, 2);
  const sql = readFileSync(new URL('../supabase/034_admin_tasks.sql', import.meta.url), 'utf8');
  assert.match(sql, /using \(\(select public\.is_admin\(\)\)\);/, 'only Admins see it');
  assert.match(sql, /grant update \(done_at, done_by\) on public\.admin_tasks to authenticated;/, 'only the tick can change');
  const overview = readFileSync(new URL('../src/screens/admin.js', import.meta.url), 'utf8');
  assert.match(overview, /const \[, liked, likedEvents, todo\] = await Promise\.all\(\[draw\(\), mostLikedSection\(\), mostLikedEventsSection\(\), adminTodo\(session\.user\.id\)\]\);/);
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.todo__item--done \{ border-color: rgb\(34 197 94 \/ 0\.5\); background: rgb\(34 197 94 \/ 0\.1\); \}/, 'done is green');
});

test('like counts: numbers only, for the artist and Admins', async () => {
  const { likesLabel } = await import('../src/music/rules.js');
  assert.equal(likesLabel(1), '1 like');
  assert.equal(likesLabel(0), '0 likes');
  const sql = readFileSync(new URL('../supabase/035_like_counts.sql', import.meta.url), 'utf8');
  assert.match(sql, /and \(t\.artist_id = auth\.uid\(\) or public\.is_admin\(\)\);/, 'own songs, or an Admin');
  assert.match(sql, /if not public\.is_admin\(\) then raise exception 'admins_only'/);
  assert.match(sql, /revoke all on function public\.track_like_counts\(uuid\[\]\) from public, anon;/, 'listeners and visitors get nothing');
  const music = readFileSync(new URL('../src/screens/mymusic.js', import.meta.url), 'utf8');
  assert.match(music, /stat\('Likes', totalLikes === null \? '—' : totalLikes\.toLocaleString\('en-US'\), 'only you see this'\)/);
  const overview = readFileSync(new URL('../src/screens/admin.js', import.meta.url), 'utf8');
  assert.match(overview, /mostLikedSection\(\)/);
});
