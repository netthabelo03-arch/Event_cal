import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { switchedOff, shownTabs, shownSides, shownHeadlines } from '../src/switches.js';
import { FEED_ON, MUSIC_ON } from '../src/config.js';
import { TABS } from '../src/tabbar.js';
import { parseRoute, resolveRoute } from '../src/router.js';
import { HEADLINES } from '../src/screens/headlines.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const OFF = { feed: false, music: false };
const ON = { feed: true, music: true };

test('the Feed and Music are switched off for now', () => {
  assert.equal(FEED_ON, false);
  assert.equal(MUSIC_ON, false);
});

test('off: the bottom bar keeps Discover and Tickets only', () => {
  assert.deepEqual(shownTabs(TABS, OFF).map((tab) => tab.text), ['Reminders', 'Discover', 'Tickets']);
  assert.deepEqual(shownTabs(TABS, ON).map((tab) => tab.text), ['Reminders', 'Discover', 'Music', 'Feed', 'Tickets']);
  assert.deepEqual(shownTabs(TABS, { feed: true, music: false }).map((tab) => tab.text), ['Reminders', 'Discover', 'Feed', 'Tickets']);
});

test('off: every Feed and Music address opens Discover', () => {
  for (const hash of ['#/feed', '#/feed/music', '#/music', '#/my-music', '#/new-track', '#/track/some-song', '#/artist/tich', '#/edit-track/11111111-1111-4111-8111-111111111111']) {
    assert.equal(switchedOff(parseRoute(hash), OFF), true, hash);
    assert.equal(switchedOff(parseRoute(hash), ON), false, hash);
    assert.deepEqual(resolveRoute(parseRoute(hash), true), { screen: 'discover', id: 'events' }, hash);
    assert.deepEqual(resolveRoute(parseRoute(hash), false), { screen: 'discover', id: 'events' }, hash);
  }
});

test('off: everything else still opens', () => {
  for (const hash of ['#/', '#/events', '#/event/jazz-night', '#/host/soweto-sounds', '#/tickets', '#/search', '#/reminders', '#/stalls', '#/profile', '#/review', '#/new-event']) {
    assert.equal(switchedOff(parseRoute(hash), OFF), false, hash);
  }
  // With only Music off the Feed opens, but not on its Music section.
  assert.equal(switchedOff(parseRoute('#/feed'), { feed: true, music: false }), false);
  assert.equal(switchedOff(parseRoute('#/feed/music'), { feed: true, music: false }), true);
});

test('off: Discover has one side and no headline about music or the feed', () => {
  const sides = [{ id: 'events' }, { id: 'music' }];
  assert.deepEqual(shownSides(sides, OFF).map((side) => side.id), ['events']);
  assert.deepEqual(shownSides([{ side: 'events' }, { side: 'music' }], OFF).map((side) => side.side), ['events']);
  // A line about a part that is off is never shown.
  const mixed = ['Find your next event', 'Watch the feed', 'Discover local artists', 'Post your music here', 'Hear it before you go', 'Fresh tracks from home', 'Get heard. Get booked.', "Don't hear about it on Monday", 'Sell tickets today'];
  assert.deepEqual(shownHeadlines(mixed, OFF), ['Find your next event', "Don't hear about it on Monday", 'Sell tickets today']);
  assert.deepEqual(shownHeadlines(mixed, ON), mixed);
  // The 70 lines no longer mention music or the feed (replaced 6 Dec), so all 70 show.
  assert.equal(HEADLINES.length, 70);
  assert.deepEqual(shownHeadlines(HEADLINES, OFF), HEADLINES);
  for (const line of ['Discover local events', 'Follow hosts you love', 'Sellers: book your stall', 'Install plusespot in one tap']) assert.ok(HEADLINES.includes(line), line);
});

test('the screens ask the switches, and the to-do list says how to switch back on', () => {
  assert.match(read('../src/tabbar.js'), /shownTabs\(TABS\)\.map/);
  assert.match(read('../src/router.js'), /if \(switchedOff\(route, on\)\) return \{ screen: 'discover', id: 'events' \};/);
  assert.match(read('../src/usermenu.js'), /shownSides\(DISCOVER_LINKS\)/);
  assert.match(read('../src/screens/discover.js'), /real && NOW\.feed \? \[feed\]/);
  const todo = read('../supabase/053_todo_feed_music.sql');
  assert.match(todo, /'F4', 'Planned features', 'Switch the Feed and Music back on/);
  assert.match(todo, /Set FEED_ON and MUSIC_ON to true in src\/config\.js/);
});

test('the five story lines come together, in order, after every ten other lines', async () => {
  const { STORY_HEADLINES, STORY_AFTER, withStory, headlineOrder, REPEATED_HEADLINE } = await import('../src/screens/headlines.js');
  assert.deepEqual(STORY_HEADLINES, ["For the next event you're looking for", 'Taki bought the ticket', 'Hope also bought the ticket', 'Your friends already bought tickets', 'What are you waiting for?']);
  assert.equal(STORY_AFTER, 10);
  const plain = headlineOrder(HEADLINES, () => 0.42);
  const round = withStory(plain);
  assert.equal(round[0], 'Find your next event');
  // Every 10 other lines, then the five; and the round ends with them.
  const step = 10 + STORY_HEADLINES.length;
  for (let at = 10; at < round.length; at += step) assert.deepEqual(round.slice(at, at + 5), STORY_HEADLINES, `at ${at}`);
  assert.deepEqual(round.slice(-5), STORY_HEADLINES);
  assert.equal(round.length, plain.length + STORY_HEADLINES.length * Math.ceil(plain.length / 10));
  // Between two groups there are never more than 10 other lines, also from the end of one round to the next.
  let since = 0;
  for (const line of [...round, ...round]) {
    if (STORY_HEADLINES.includes(line)) { since = 0; continue; }
    since += 1;
    assert.ok(since <= 10);
  }
  for (const line of HEADLINES) assert.ok(round.includes(line), line);
  assert.ok(round.includes(REPEATED_HEADLINE));
  assert.equal(HEADLINES.length, 70);
  assert.match(read('../src/screens/headlines.js'), /const lines = withStory\(headlineOrder\(shownHeadlines\(HEADLINES\)\)\);/);
});

test('the legal pages name the company and how to reach it', () => {
  const legal = read('../src/screens/legal.js');
  assert.match(legal, /plusespot is run by MYD Studio \(Pty\) Ltd, registration number 2025\/734126\/07/);
  assert.equal((legal.match(/NetsiandaTL\.Work@gmail\.com/g) ?? []).length, 2);
  assert.match(legal, /'Tell us first: write to pulsespotcomplaints@gmail\.com and give us 30 days/, 'complaints go to their own address');
  assert.doesNotMatch(legal, /\[contact email\]|\[company or owner name\]/);
});

test('search on a phone: the box survives redraws, has its own button, and does not zoom', () => {
  const discover = read('../src/screens/discover.js');
  assert.match(discover, /const search = searchBox\(\);\n  const events = eventsSide\(liveEvents, \{ profile, session, eventsFailed, search \}\);/);
  assert.match(discover, /if \(search\.contains\(document\.activeElement\)\) \{\s+waiting = failed;\s+return;/, 'no redraw while typing');
  assert.match(discover, /eventsSide\(list, \{ profile, session, eventsFailed: failed, search \}\)/, 'the same box is kept');
  assert.match(discover, /el\('button', \{ type: 'submit', class: 'dsc-search__go', 'aria-label': 'Search'/);
  assert.match(discover, /enterkeyhint: 'search'/);
  assert.match(read('../src/app.css'), /\.dsc-search__input \{ font-size: 16px; \}/);
  const api = read('../src/events/api.js');
  assert.match(api, /city\.ilike\.\$\{pattern\},host_name\.ilike\.\$\{pattern\}\$\{named \? `,category\.eq\.\$\{named\.id\}` : ''\}/);
});
