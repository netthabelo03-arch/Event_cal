// Photos of any shape, well fitted in frames of any shape (4 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cutShare, showsWhole, MOST_CUT } from '../src/media/fit.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('how much of a picture is lost when it fills a frame', () => {
  assert.equal(cutShare(100, 100, 400, 400), 0);
  assert.equal(cutShare(100, 100, 200, 100), 0.5, 'a 2:1 banner in a square loses half');
  assert.equal(cutShare(200, 100, 100, 100), 0.5, 'and a square in a 2:1 strip');
  assert.ok(Math.abs(cutShare(90, 160, 1600, 620) - (1 - (9 / 16) / (1600 / 620))) < 1e-9);
  assert.equal(cutShare(0, 100, 10, 10), 0, 'a frame not yet on screen: nothing to decide');
});

test('a close fit fills the frame; a poor fit is shown whole', () => {
  assert.equal(showsWhole(400, 400, 1080, 1080), false);
  assert.equal(showsWhole(400, 500, 1080, 1280), false, 'nearly the same shape: fill, a sliver is lost');
  assert.equal(showsWhole(400, 400, 1600, 620), true, 'a wide banner in a square tile');
  assert.equal(showsWhole(360, 640, 1600, 620), true, 'a wide banner in the tall feed');
  assert.equal(showsWhole(1200, 400, 1080, 1920), true, 'a tall poster in a wide strip');
  assert.ok(MOST_CUT > 0.05 && MOST_CUT < 0.25);
});

test('every event photo goes through the rule, and the crop screen previews use it too', () => {
  assert.match(read('../src/events/rotator.js'), /else fitPhoto\(node\);/);
  const photos = read('../src/events/photos.js');
  assert.equal(photos.match(/fitPhoto\(img\);/g)?.length, 2, 'the single picture and the gallery');
  assert.match(photos, /fitVideo\(video, event\.clip_path\);/, 'and a video standing as the event\'s picture');
  assert.match(read('../src/media/cropper.js'), /const whole = showsWhole\(preview\.width, height, partWidth, partHeight\);/);
  const css = read('../src/app.css');
  assert.match(css, /img\.is-whole, video\.is-whole \{ object-fit: contain; \}/);
  assert.match(css, /\.fit-back \{[^}]*filter: blur\(/);
});

import { frameHeight, isBanner, TALLEST_FRAME, WIDEST_FRAME } from '../src/media/fit.js';

test('the event page frame takes the first picture\'s shape, between a 4:5 poster and a 3:1 banner', () => {
  assert.equal(frameHeight(1072, 1600 / 620, 900), Math.round(1072 / (1600 / 620)), 'a wide banner on a laptop: a frame of exactly its shape');
  assert.equal(frameHeight(390, 1600 / 620, 844), Math.round(390 / (16 / 9)), 'on a phone: no flatter than 16:9, the banner whole inside it');
  assert.equal(frameHeight(390, 1, 844), 390, 'a square picture: a square frame');
  assert.equal(frameHeight(390, 9 / 16, 844), Math.round(390 / TALLEST_FRAME), 'a tall poster: no taller than 4:5');
  assert.equal(frameHeight(1120, 6, 900), Math.round(1120 / WIDEST_FRAME), 'a very wide strip: no flatter than 3:1');
  assert.equal(frameHeight(700, 0.8, 600), Math.round(600 * 0.78), 'never taller than most of the window');
  assert.equal(isBanner(1500 / 500), true);
  assert.equal(isBanner(16 / 9), true);
  assert.equal(isBanner(4 / 3), false);
  assert.match(read('../src/screens/detail.js'), /layout\?\.classList\.toggle\('event-layout--banner', banner\);/);
  assert.match(read('../src/app.css'), /\.gallery\[style\*="--gallery-height"\] \.gallery__slide \{ height: var\(--gallery-height\); \}/);
});
