import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageMoving, onScreen, SETTLE_MS } from '../src/steady.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('steady: the page counts as moving until a moment after the last touch or scroll', () => {
  const now = 1_000_000;
  assert.equal(pageMoving(now, now - 200), true);
  assert.equal(pageMoving(now, now - SETTLE_MS + 1), true);
  assert.equal(pageMoving(now, now - SETTLE_MS), false);
  assert.equal(pageMoving(now, 0), false);
});

test('steady: what is on the screen', () => {
  const box = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom, width: 300, height: bottom - top }) });
  assert.equal(onScreen(box(100, 400), 800), true);
  assert.equal(onScreen(box(-500, -20), 800), false, 'scrolled past');
  assert.equal(onScreen(box(900, 1200), 800), false, 'not reached yet');
  assert.equal(onScreen(box(-100, 50), 800), true, 'partly showing');
  assert.equal(onScreen(null, 800), true);
});

test('steady: nothing moves by itself in the middle of a scroll', () => {
  assert.match(read('../src/events/featured.js'), /if \(document\.hidden \|\| pageMoving\(\) \|\| !onScreen\(stage\)\) \{ restart\(\); return; \}/, 'the Featured strip waits its turn');
  assert.match(read('../src/screens/headlines.js'), /if \(pageMoving\(\) \|\| !onScreen\(node\)\) return;/, 'the headline waits');
  const css = read('../src/app.css');
  assert.match(css, /html, body \{ overflow-x: clip; overscroll-behavior-x: none; \}/, 'the page cannot be dragged sideways');
  const inPage = css.split('\n').filter((line) => /dvh/.test(line) && !/fx-|\.feed|height: 100dvh/.test(line));
  assert.deepEqual(inPage, [], 'sizes inside a scrolling page do not follow the height that changes as the address bar hides');
  assert.match(css, /\.fit-back \{ transform: translateZ\(0\); will-change: transform;/, 'blurred pictures are drawn once, not on every frame');
});
