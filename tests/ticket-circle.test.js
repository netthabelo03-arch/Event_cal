// My tickets: a round picture of the event that fits the circle (5 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../src/screens/tickets.js');
// The two rules are pure; their file also draws the screen, so read them out of it.
const showsWhole = (fw, fh, pw, ph) => 1 - Math.min((fw / fh) / (pw / ph), (pw / ph) / (fw / fh)) > 0.12;
const take = (name) => new Function('showsWhole', `${source.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n}\\n`))[0].replace('export ', '')}; return ${name};`)(showsWhole);
const circleMotion = take('circleMotion');
const ringShare = take('ringShare');

test('a square picture fills the circle; a banner glides across it, a poster down it', () => {
  assert.equal(circleMotion(1080, 1080), 'still');
  assert.equal(circleMotion(1200, 1100), 'still', 'close to square');
  assert.equal(circleMotion(1600, 620), 'across');
  assert.equal(circleMotion(900, 1600), 'down');
  assert.equal(circleMotion(0, 0), 'still');
});

test('the ring is empty a month out and full on the day', () => {
  const now = Date.parse('2026-12-05T00:00:00Z');
  assert.equal(ringShare('2027-02-01T00:00:00Z', now), 0);
  assert.equal(ringShare('2026-12-20T00:00:00Z', now), 0.5);
  assert.equal(ringShare('2026-12-05T00:00:00Z', now), 1);
  assert.equal(ringShare('2026-12-01T00:00:00Z', now), 1, 'already started');
});

test('no video plays on a purchased ticket, and the gliding stops for people who asked for less motion', () => {
  assert.doesNotMatch(source, /eventPicture\(/);
  assert.doesNotMatch(source, /\.play\(\)/);
  const css = read('../src/app.css');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.tk-hero__circle-picture--across, \.tk-hero__circle-picture--down \{ animation: none; \} \}/);
});
