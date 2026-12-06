// The new feed and liking an event (4 Dec 2026, migration 042).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortCount, eventLikesLabel, likeState } from '../src/events/likes.js';
import { REASONS } from '../src/gate.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('like counts are short enough to sit under a round button', () => {
  assert.equal(shortCount(0), '0');
  assert.equal(shortCount(128), '128');
  assert.equal(shortCount(999), '999');
  assert.equal(shortCount(1000), '1K');
  assert.equal(shortCount(1249), '1.2K');
  assert.equal(shortCount(34999), '34K');
  assert.equal(shortCount(1250000), '1.2M');
  assert.equal(shortCount(null), '0');
  assert.equal(eventLikesLabel(1), '1 like');
  assert.equal(eventLikesLabel(1280), '1,280 likes');
});

test('likeState: a signed-out tap asks to log in and changes nothing', async () => {
  const drawn = [];
  let asked = 0;
  const likes = likeState({ userId: null, eventId: 'e1', on: false, count: 5, draw: (state) => drawn.push(state), askToSignIn: () => { asked += 1; } });
  await likes.toggle();
  assert.equal(asked, 1);
  assert.deepEqual(drawn, [{ on: false, count: 5 }], 'drawn once, at the start');
  assert.ok(REASONS.like && REASONS.follow, 'the log-in screen says why');
});

test('042: one like per person per live event; counts are open, names are not', () => {
  const sql = read('../supabase/042_event_likes.sql').replace(/^--.*$/gm, '');
  assert.match(sql, /primary key \(user_id, event_id\)/);
  assert.match(sql, /for select to authenticated\s+using \(user_id = \(select auth\.uid\(\)\)\)/, 'a person sees only their own likes');
  assert.match(sql, /e\.id = event_likes\.event_id and e\.status = 'live'/, 'only live events can be liked');
  assert.match(sql, /grant execute on function public\.event_like_counts\(uuid\[\]\) to anon, authenticated;/, 'everyone sees the number');
  assert.match(sql, /returns table \(event_id uuid, likes bigint\)/, 'the count function returns numbers only');
  assert.match(sql, /if not public\.is_admin\(\) then raise exception 'admins_only'/);
  assert.match(sql, /revoke all on function public\.most_liked_events\(integer\) from public, anon;/);
});

test('the feed: rail, one clear button, progress line, the bottom bar stays', () => {
  const feed = read('../src/screens/feed.js');
  assert.match(feed, /rail: \[likeButton, \.\.\.\(Date\.parse\(event\.starts_at\) > Date\.now\(\) \? \[remind\] : \[\]\), shareButton\(event\.title, `#\/event\/\$\{event\.id\}`\), sound\],/, 'Like, Remind, Share, Sound');
  assert.match(feed, /askToSignIn: \(\) => askToSignIn\('like', here\),/);
  assert.match(feed, /if \(remindOn\) await addReminder\(userId, event\.id\);\n\s+else await removeReminder\(userId, event\.id\);/, 'a reminder straight from the feed');
  assert.match(feed, /`Get tickets\$\{price \? ` · \$\{price\}` : ''\}`/);
  assert.match(feed, /eventLikeCounts\(events\.map\(\(event\) => event\.id\)\)/, 'all the like counts in one request');
  assert.match(feed, /video\.play\(\)\.catch\(\(\) => \{ video\.muted = true; video\.play\(\)\.catch\(\(\) => \{\}\); \}\);/, 'a phone that refuses sound still plays the clip');
  const css = read('../src/app.css');
  assert.match(css, /\.fx-slide\.is-playing \.fx-progress > span \{ animation: fx-progress var\(--fx-seconds, 10s\) linear forwards; \}/);
  assert.match(css, /\.fx-video \{[^}]*object-fit: cover;/, 'the clip is cropped to fill the screen (4 Dec)');
  assert.doesNotMatch(css, /\.feed__(info|slide|video|tabs|sound)\b/, 'the old feed styles are gone');
  assert.match(css, /body\.full \.topbar > :not\(\.side-menu\) \{ display: none; \}/, 'on a laptop the feed has the side menu');
  const detail = read('../src/screens/detail.js');
  assert.match(detail, /if \(live\) actions\.unshift\(await likeButton\(event, viewerId\)\);/, 'the event page has the heart too');
});

test('the event list asks only for ticket columns that exist (006): position, not sort_order', () => {
  // 4 Dec: asking for a column the table does not have made the whole list fail, so no events showed.
  const table = read('../supabase/006_tickets.sql');
  const columns = table.slice(table.indexOf('create table if not exists public.ticket_types ('), table.indexOf(');', table.indexOf('create table if not exists public.ticket_types (')));
  const api = read('../src/events/api.js');
  const asked = [...api.matchAll(/ticket_types\(([^)]*)\)/g)].flatMap((m) => m[1].split(',').map((name) => name.trim()));
  assert.ok(asked.length > 0);
  // "kind" (ticket or stall) was added by 050.
  const added = [...read('../supabase/050_stalls.sql').matchAll(/alter table public\.ticket_types add column if not exists (\w+) /g)].map((m) => m[1]);
  for (const name of asked) assert.ok(added.includes(name) || new RegExp(`\\n\\s+${name} `).test(columns), `ticket_types has a column "${name}"`);
});

test('on a PC nothing shows behind or around the feed video: one video, cropped to its frame', () => {
  const css = read('../src/app.css');
  assert.match(css, /\.fx-backdrop \{ display: none; \}/, 'the blurred copy of the clip is no longer drawn');
  assert.match(css, /\.fx-stage \{ position: relative; inset: auto; flex: none; height: 100%; aspect-ratio: 9 \/ 16; border-radius: 20px; overflow: hidden;/, 'the frame clips the video to its shape');
});
