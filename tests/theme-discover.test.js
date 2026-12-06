// The light and dark versions of the site, and the Discover built for them (4 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeOf, otherTheme, switchLabel, DEFAULT_THEME, THEME_COLOURS } from '../src/theme.js';
import { HEADLINES, HEADLINE_STYLES, REPEATED_HEADLINE, headlineOrder, headlineSize } from '../src/screens/headlines.js';
import { ON_TABS, eventsOn, firstTab, emptyTab } from '../src/events/bits.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('theme: light unless dark was chosen; the switch names where it goes', () => {
  assert.equal(DEFAULT_THEME, 'light');
  assert.equal(themeOf('dark'), 'dark');
  assert.equal(themeOf('nonsense'), 'light');
  assert.equal(themeOf(null), 'light');
  assert.equal(otherTheme('light'), 'dark');
  assert.equal(otherTheme('dark'), 'light');
  assert.equal(switchLabel('light'), 'Switch to the dark version');
  assert.equal(switchLabel('dark'), 'Switch to the light version');
});

test('theme: index.html sets the version before the first paint, and both versions have every colour', () => {
  const index = read('../index.html');
  assert.match(index, /localStorage\.getItem\('plusespot\.theme'\) === 'dark'/);
  assert.ok(index.indexOf("setAttribute('data-theme', theme)") < index.indexOf('rel="stylesheet"'), 'before the stylesheets');
  const tokens = read('../src/theme/tokens.css');
  const dark = tokens.slice(tokens.indexOf(':root {'), tokens.indexOf(':root[data-theme="light"] {'));
  const light = tokens.slice(tokens.indexOf(':root[data-theme="light"] {'), tokens.indexOf(':root[data-theme="light"] :is('));
  const names = (text) => [...text.matchAll(/(--(?:color|tint|tile|veil|well|lime|card)[a-z-]*):/g)].map((m) => m[1]).sort();
  assert.deepEqual(names(light), names(dark), 'the light version overrides every colour the dark one sets');
  assert.match(tokens, new RegExp(`--color-ground: ${THEME_COLOURS.light};`));
  assert.match(tokens, new RegExp(`--color-ground: ${THEME_COLOURS.dark};`));
  assert.match(tokens, /:is\(\.fx-feeds, \.player, \.mini,/, 'players and the feed stay dark in the light version');
  const menu = read('../src/usermenu.js');
  assert.equal(menu.match(/searchButton\(\), themeButton\(\),/g).length, 2, 'the switch is in the top bar, signed in or not');
});

test('headline: 70 different lines, the first fixed, the two asked-for lines in place', () => {
  assert.equal(HEADLINES.length, 70);
  assert.equal(new Set(HEADLINES).size, 70);
  assert.equal(HEADLINES[0], 'Find your next event');
  assert.equal(HEADLINES[14], 'chieftown to the world 👶 Masigwena');
  assert.equal(HEADLINES[49], 'Every event, one place');
  assert.ok(!HEADLINES.includes('Find your next favourite song'));
  const order = headlineOrder(HEADLINES, () => 0.5);
  assert.equal(order[0], 'Find your next event');
  // "chieftown to the world 👶 Masigwena" comes back after every five other lines.
  assert.equal(order.length, 69 + 13);
  order.forEach((line, index) => {
    assert.equal(line === REPEATED_HEADLINE, index % 6 === 5, `position ${index + 1}`);
  });
  assert.deepEqual(order.filter((line) => line !== REPEATED_HEADLINE).sort(), HEADLINES.filter((line) => line !== REPEATED_HEADLINE).sort(), 'every other line is shown once per round');
  assert.equal(HEADLINE_STYLES.length, 5);
});

test('headline: long lines get smaller type so they stay on one line', () => {
  const bold = HEADLINE_STYLES[0];
  assert.equal(headlineSize('Go out more', bold, 340), bold.phone, 'a short line gets the full size');
  assert.equal(headlineSize('Go out more', bold, 560, true), bold.laptop);
  for (const style of HEADLINE_STYLES) {
    for (const text of HEADLINES) {
      const shown = style.id === 'caps' ? text.toUpperCase() : text;
      const size = headlineSize(shown, style, 340);
      assert.ok(size >= 14 && size * style.width * shown.length <= 340 + 1 || size === 14, `${text} fits in ${style.id}`);
    }
  }
});

test("What's on: today, this weekend, the next 30 days; promoted first", () => {
  const now = Date.parse('2026-12-04T14:00:00Z'); // Friday 16:00 in Johannesburg
  const events = [
    { id: 'tonight', starts_at: '2026-12-04T18:00:00Z' },
    { id: 'sat', starts_at: '2026-12-05T13:00:00Z' },
    { id: 'sun-promoted', starts_at: '2026-12-06T10:00:00Z', promoted: true },
    { id: 'mid', starts_at: '2026-12-14T14:00:00Z' },
    { id: 'far', starts_at: '2027-01-09T12:00:00Z' },
    { id: 'running', starts_at: '2026-12-04T08:00:00Z', ends_at: '2026-12-04T20:00:00Z' },
  ];
  assert.deepEqual(ON_TABS.map((tab) => tab.name), ['Today', 'This weekend', 'This month']);
  assert.deepEqual(eventsOn(events, 'today', now).map((e) => e.id), ['running', 'tonight']);
  assert.deepEqual(eventsOn(events, 'weekend', now).map((e) => e.id), ['sun-promoted', 'sat']);
  assert.deepEqual(eventsOn(events, 'month', now).map((e) => e.id), ['sun-promoted', 'running', 'tonight', 'sat', 'mid']);
  assert.equal(firstTab(events, now), 'weekend');
  assert.equal(firstTab([events[3]], now), 'month');
  assert.equal(emptyTab('today'), 'Nothing on today.');
  assert.equal(emptyTab('weekend', 'Sport'), 'No sport events this weekend.');
});

test('Discover is in order: hello and search, categories, what is on, the feed, more coming up', () => {
  const page = read('../src/screens/discover.js');
  const side = page.slice(page.indexOf('function eventsSide('), page.indexOf('/** The search box at the top'));
  const order = ["class: 'dsc-hello'", "'Browse by category'", "text: \"What's on\"", '...(real && NOW.feed ? [feed] : []),', '    later,\n'].map((part) => side.lastIndexOf(part));
  assert.ok(order.every((at) => at > 0), 'every part is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in that order, nothing mixed');
  assert.match(side, /laterGrid\.replaceChildren\(\.\.\.rest\.map\(\(event\) => tile\(event, false\)\)\);/, 'events not shown above are still within reach');
  assert.doesNotMatch(page, /spotlightSection|trendingSection|discover-switch/, 'the spotlight, trending rows and the top switch are gone');
});

test('Music in the bottom bar changes side at once when Discover is already on screen', () => {
  const side = read('../src/discoverside.js');
  assert.match(side, /if \(!onScreen \|\| !onScreen\.view\.isConnected \|\| onScreen\.userId !== userId\) return false;/, 'only for the Discover on screen, and the same person');
  assert.match(side, /onScreen\.side\(\) === id\) return false;/, 'asking for the same side again draws the screen afresh');
  const app = read('../src/app.js');
  assert.match(app, /if \(route\.screen === 'discover' && switchDiscoverSide\(route\.id, session\?\.user\?\.id \?\? null\)\) \{\n\s+latestRender \+= 1;/, 'no waiting for the events and songs to load again');
});
