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
  assert.match(read('../src/media/cropper.js'), /const whole = showsWhole\(preview\.width, height, partWidth, partHeight\);/);
  const css = read('../src/app.css');
  assert.match(css, /img\.is-whole \{ object-fit: contain; \}/);
  assert.match(css, /\.fit-back \{[^}]*filter: blur\(/);
});
