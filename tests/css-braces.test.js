// Every brace in the style sheets has its partner. A stray "}" silently drops
// the rule after it: that is how the artist's coming-events window lost its
// anchor and opened at the bottom of the page (found 5 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function braces(css) {
  const stray = [];
  let depth = 0;
  let line = 1;
  for (let i = 0; i < css.length; i += 1) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      line += css.slice(i, end + 2).split('\n').length - 1;
      i = end + 1;
      continue;
    }
    const c = css[i];
    if (c === '\n') line += 1;
    else if (c === '{') depth += 1;
    else if (c === '}') {
      if (depth === 0) stray.push(line);
      else depth -= 1;
    }
  }
  return { stray, unclosed: depth };
}

test('no stray or unclosed braces in the style sheets', () => {
  for (const file of ['../src/app.css', '../src/theme/tokens.css']) {
    assert.deepEqual(braces(readFileSync(new URL(file, import.meta.url), 'utf8')), { stray: [], unclosed: 0 }, file);
  }
});

test('the coming-events window opens under its line on every screen size, as glass', () => {
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.next-events \{ position: relative;/);
  assert.match(css, /\.artist-events \{ position: absolute; top: calc\(100% \+ 8px\); left: 50%; transform: translateX\(-50%\);/);
  assert.match(css, /\.artist-events \{[^}]*background: var\(--glass-bg\);[^}]*backdrop-filter: blur\(18px\)/);
  assert.match(css, /\.np-panel \{[^}]*background: var\(--glass-bg\);/);
});
