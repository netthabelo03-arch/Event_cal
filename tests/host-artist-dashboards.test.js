import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextTurn, PHOTO_SECONDS } from '../src/events/rotator.js';
import { PREVIEW_SECONDS } from '../src/rules/clip.js';
import { tickProgress } from '../src/screens/mymusic.js';

test('the card picture takes turns: the video for 10 s, each photo for 4 s, round and round', () => {
  const items = [{ kind: 'video' }, { kind: 'photo' }, { kind: 'photo' }];
  assert.equal(PREVIEW_SECONDS, 10);
  assert.equal(PHOTO_SECONDS, 4);
  assert.deepEqual(nextTurn(items, -1), { index: 0, seconds: 10 });
  assert.deepEqual(nextTurn(items, 0), { index: 1, seconds: 4 });
  assert.deepEqual(nextTurn(items, 2), { index: 0, seconds: 10 }, 'back to the start');
  assert.equal(nextTurn([], 0), null);
});

test('tick progress: listeners to gold, then plays to platinum and diamond', () => {
  assert.deepEqual(tickProgress({ listeners: 820, plays: 2431, tick: null }), { have: 'No tick yet', next: 'Gold at 1,000 monthly listeners', value: 820, goal: 1000, unit: 'listeners' });
  assert.equal(tickProgress({ listeners: 1250, plays: 5505, tick: 'gold' }).next, 'Platinum at 100,000 plays');
  assert.equal(tickProgress({ listeners: 3400, plays: 250000, tick: 'platinum' }).goal, 1000000);
  assert.equal(tickProgress({ listeners: 3400, plays: 2000000, tick: 'diamond' }).have, 'Diamond tick');
});

test('My events: cards with stats and action pills, past events small; My music: the hero, stats, songs grid', () => {
  const events = readFileSync(new URL('../src/screens/myevents.js', import.meta.url), 'utf8');
  assert.match(events, /rotatingPicture\(event, clipUrl, 'ev-card__picture'\)/, 'the picture rotates');
  assert.match(events, /addPill\('Cancel event…', cancelPanel\(event, card\), \{ auto: true, danger: true \}\)/, 'cancel is a red pill at the end');
  assert.match(events, /tile\('Takings', \[takings, takingsNote\]\)/);
  assert.match(events, /past\.slice\(0, 12\)\.map\(\(event\) => pastRow\(event, payFor\.get\(event\.id\)\)\)/);
  const music = readFileSync(new URL('../src/screens/mymusic.js', import.meta.url), 'utf8');
  assert.match(music, /class: 'mm-hero'/);
  assert.match(music, /songCard\(track, disputes\.filter/);
  assert.match(music, /showsSection\(shows\)/);
});
