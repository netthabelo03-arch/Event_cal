import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('an artist shows as a round picture with the name underneath, nothing else', () => {
  const cards = readFileSync(new URL('../src/music/cards.js', import.meta.url), 'utf8');
  const fn = cards.slice(cards.indexOf('export function artistCard'), cards.indexOf('}', cards.indexOf('el(\'span\', { class: \'artist-chip__name\'')) + 1);
  assert.match(fn, /class: 'artist-chip'/);
  assert.ok(fn.indexOf('artist-chip__photo') < fn.indexOf('artist-chip__name'), 'picture first, name underneath');
  assert.doesNotMatch(fn, /tracks'/, 'no track count');
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.artist-chip \{[^}]*flex-direction: column; align-items: center;/);
  assert.match(css, /\.artist-chip__photo \{[^}]*border-radius: 50%;/);
  assert.match(css, /\.artist-chip__name \{[^}]*text-align: center;/);
});
