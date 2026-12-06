// The crop tool (4 Dec 2026): the sums, the file-name crop for videos, the wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHAPES, biggest, cropFor, zoomForCorner, isWhole, cropSuffix, cropOf, viewBox, coverBox, cutSize } from '../src/media/croprules.js';
import { clipPath } from '../src/events/rules.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('shapes: Original, Square, 4:5, 16:9, 9:16', () => {
  assert.deepEqual(SHAPES.map((shape) => shape.name), ['Original', 'Square', '4:5', '16:9', '9:16']);
});

test('the biggest frame of a shape that fits the picture', () => {
  assert.deepEqual(biggest(1920, 1080, null), { w: 1, h: 1 });
  const tall = biggest(1920, 1080, 9 / 16); // a tall frame on a wide video
  assert.ok(near(tall.h, 1) && near(tall.w, (9 / 16) / (16 / 9)));
  const wide = biggest(1080, 1920, 16 / 9); // a wide frame on a tall video
  assert.ok(near(wide.w, 1) && near(wide.h, (9 / 16) / (16 / 9)));
  const square = biggest(1000, 1000, 1);
  assert.ok(near(square.w, 1) && near(square.h, 1));
});

test('the frame stays inside the picture, and zooming makes it smaller around its middle', () => {
  const whole = cropFor({ cx: 0.5, cy: 0.5, zoom: 1, ratio: null }, 1600, 900);
  assert.deepEqual(whole, { x: 0, y: 0, w: 1, h: 1 });
  const zoomed = cropFor({ cx: 0.5, cy: 0.5, zoom: 2, ratio: null }, 1600, 900);
  assert.deepEqual(zoomed, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  const pushed = cropFor({ cx: 0.99, cy: -1, zoom: 2, ratio: null }, 1600, 900);
  assert.deepEqual(pushed, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, 'dragged past the edge: it stops at the edge');
  assert.equal(cropFor({ zoom: 99 }, 100, 100).w, 0.2, 'zoom stops at 5×');
  assert.equal(cropFor({ zoom: 0.1 }, 100, 100).w, 1, 'and never goes wider than the picture');
});

test('dragging a corner zooms: further from the middle is a bigger frame', () => {
  const state = { cx: 0.5, cy: 0.5, ratio: null };
  assert.equal(zoomForCorner(state, 1, 1, 1000, 1000), 1);
  assert.equal(zoomForCorner(state, 0.75, 0.75, 1000, 1000), 2);
  assert.equal(zoomForCorner(state, 0.5, 0.5, 1000, 1000), 5, 'on the middle: as small as it goes');
});

test("a video's crop travels in its file name and reads back the same", () => {
  const crop = { x: 0.12, y: 0, w: 0.56, h: 1 };
  assert.equal(cropSuffix(crop), '.c120-0-560-1000');
  assert.equal(cropSuffix(null), '');
  assert.equal(cropSuffix({ x: 0, y: 0, w: 1, h: 0.999 }), '', 'keeping the whole picture adds nothing to the name');
  const path = clipPath('user-1', 'video/mp4', 'abc', crop);
  assert.equal(path, 'user-1/abc.c120-0-560-1000.mp4');
  assert.deepEqual(cropOf(path), crop);
  assert.deepEqual(cropOf(`https://x.supabase.co/storage/v1/object/public/clips/${path}`), crop, 'from the full address too');
  assert.equal(clipPath('user-1', 'video/mp4', 'abc'), 'user-1/abc.mp4', 'uncropped clips are named as before');
  assert.equal(cropOf('user-1/abc.mp4'), null);
  assert.equal(cropOf('user-1/abc.c900-0-560-1000.mp4'), null, 'a crop that leaves the picture is ignored');
  assert.equal(cropOf('user-1/abc.c0-0-10-10.mp4'), null, 'so is one too small to see');
  assert.equal(cropOf(null), null);
  assert.ok(isWhole(null) && isWhole({ x: 0, y: 0, w: 1, h: 1 }) && !isWhole(crop));
});

test('showing a crop: the CSS inset, and where the whole picture goes when the browser needs it placed by hand', () => {
  assert.equal(viewBox({ x: 0.12, y: 0, w: 0.56, h: 1 }), 'inset(0% 32% 0% 12%)');
  // A 1000×1000 picture, its right half kept, in a 100×200 frame: the half is 500×1000, so it fills the frame exactly.
  const placed = coverBox(100, 200, 1000, 1000, { x: 0.5, y: 0, w: 0.5, h: 1 });
  assert.deepEqual(placed, { width: 200, height: 200, left: -100, top: 0 });
  // The same crop in a square frame: scaled to cover, the crop's middle in the frame's middle.
  const square = coverBox(100, 100, 1000, 1000, { x: 0.5, y: 0, w: 0.5, h: 1 });
  assert.deepEqual(square, { width: 200, height: 200, left: -100, top: -50 });
});

test('a cut photo keeps its crop’s shape and is at most 1600 px on the long side', () => {
  assert.deepEqual(cutSize(4000, 3000, { x: 0, y: 0, w: 0.5, h: 1 }, 1600), { width: 1067, height: 1600 });
  assert.deepEqual(cutSize(800, 600, { x: 0, y: 0, w: 0.5, h: 0.5 }, 1600), { width: 400, height: 300 }, 'small photos are not blown up');
});

test('the crop screen opens when a photo or a video is picked, and cropped clips are framed wherever they play', () => {
  const event = read('../src/screens/newevent.js');
  assert.match(event, /clipCrop = await openCropper\(\{ kind: 'video', file: picked \}\);\n\s+if \(picked !== clipFile\) return;[\s\S]{0,900}upload = startClipUpload\(session\.user\.id, small\.file, showUpload, clipCrop\);/, 'crop first, then the upload starts under the cropped name');
  assert.match(event, /if \(photos\.length < MAX_PHOTOS\) photos\.push\(await cutPhoto\(file, crop\)\);/, 'photos are really cut before they upload');
  const track = read('../src/screens/newtrack.js');
  assert.match(track, /const crop = await openCropper\(\{ kind: 'video', file: picked \}\);/);
  assert.match(read('../src/music/api.js'), /clipPath\(userId, form\.clipFile\.type, crypto\.randomUUID\(\), form\.clipCrop \?\? null\)/);
  for (const file of ['../src/screens/feed.js', '../src/events/rotator.js', '../src/events/photos.js', '../src/music/cards.js', '../src/music/player.js', '../src/screens/mymusic.js']) {
    assert.match(read(file), /frameClip\(/, `${file} shows the crop`);
  }
  const frame = read('../src/media/frame.js');
  assert.match(frame, /CSS\.supports\('object-view-box', 'inset\(0\)'\)/);
  assert.match(frame, /if \(!crop\) return;/, 'clips without a crop are left alone');
  const cropper = read('../src/media/cropper.js');
  assert.match(cropper, /if \(event\.key === 'Escape'\) finish\(null\);/);
  assert.match(cropper, /resolve\(crop && !isWhole\(crop\) \? crop : null\);/, 'Cancel, or no change, keeps the whole picture');
});
