import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Discover (4 Dec): Browse by category is a row of cards with counts; a chosen category filters the grids in place', () => {
  const page = read('../src/screens/discover.js');
  assert.match(page, /\.map\(\(item\) => categoryCard\(item, item\.count\)\);/);
  assert.doesNotMatch(page, /scrollIntoView\(/, 'choosing a category does not scroll the page');
  assert.match(page, /category = category === card\.dataset\.category \? null : card\.dataset\.category; draw\(\);/, 'pressing the card again shows every category');
  // 5 Dec: with no category chosen, the featured events are left to the Featured strip.
  assert.match(page, /const wanted = liveEvents\.filter\(\(event\) => \(category \? event\.category === category : !featuredIds\.has\(event\.id\)\)\);/);
});

test('Search: the category pills are one row that slides left, not several lines', () => {
  assert.match(read('../src/screens/search.js'), /slidingPills\('Category', categories, category,/);
  const css = read('../src/app.css');
  const rule = css.slice(css.indexOf('.pills--slide {'), css.indexOf('}', css.indexOf('.pills--slide {')));
  assert.match(rule, /flex-wrap: nowrap;/);
  assert.match(rule, /overflow-x: auto;/);
  assert.match(css, /\.pills--slide \.pill \{ flex: 0 0 auto; white-space: nowrap;/);
  const dom = read('../src/dom.js');
  assert.match(dom, /row\?\.scrollTo\(\{ left: button\.offsetLeft - \(row\.clientWidth - button\.offsetWidth\) \/ 2/, 'the chosen pill slides to the middle of its row');
  assert.doesNotMatch(dom.slice(dom.indexOf('export function slidingPills')), /scrollIntoView/, 'the page itself never scrolls');
});
