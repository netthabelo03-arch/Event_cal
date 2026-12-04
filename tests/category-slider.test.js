import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Discover (4 Dec): Browse is a row of category tiles with counts; a chosen category shows its events right under them', () => {
  const page = read('../src/screens/discover.js');
  assert.match(page, /const tiles = counts\.map\(\(category\) => categoryTile\(category, category\.count\)\);/);
  assert.doesNotMatch(page, /scrollIntoView\(/, 'choosing a category does not scroll the page');
  assert.match(page, /picked\.replaceChildren\(\.\.\.cards\.map\(\(card\) => card\.node\)\);/, 'the chosen category\'s events show under the tiles');
  assert.match(page, /chosen = chosen === id \? null : id;/, 'pressing the tile again puts it away');
  assert.doesNotMatch(page, /Never miss what's on/, 'the headline went; the spotlight is the first thing');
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
