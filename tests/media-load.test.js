import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsShrinking, targetSize, recordingKind, KINDS, renamed, patienceMs, sizeWords, SMALL_ENOUGH_BYTES, LONG_SIDE, VIDEO_BITS, AUDIO_BITS } from '../src/media/shrink.js';
import { NEAR_SCREEN } from '../src/media/lazy.js';
import { uploadRequest } from '../src/events/upload.js';
import { KEEP_SECONDS } from '../src/media/keep.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const MB = 1024 * 1024;

test('shrink: which videos are made smaller before upload', () => {
  assert.equal(SMALL_ENOUGH_BYTES, 3 * MB);
  assert.equal(needsShrinking({ type: 'video/mp4', size: 2 * MB }), false, 'a small MP4 goes up as it is');
  assert.equal(needsShrinking({ type: 'video/mp4', size: 6 * MB }), true);
  assert.equal(needsShrinking({ type: 'video/quicktime', size: 1 * MB }), true, 'a .mov is always turned into the kind every phone plays');
  assert.equal(needsShrinking({ type: 'video/webm', size: 1 * MB }), true);
});

test('shrink: the smaller picture keeps its shape, is never enlarged, and has even sides', () => {
  assert.equal(LONG_SIDE, 960);
  assert.deepEqual(targetSize(1080, 1920), { width: 540, height: 960 });
  assert.deepEqual(targetSize(3840, 2160), { width: 960, height: 540 });
  assert.deepEqual(targetSize(640, 360), { width: 640, height: 360 }, 'not enlarged');
  assert.deepEqual(targetSize(1081, 1921), { width: 540, height: 960 });
  const odd = targetSize(853, 481);
  assert.equal(odd.width % 2, 0);
  assert.equal(odd.height % 2, 0);
});

test('shrink: a 30-second clip comes to about 3 MB', () => {
  const bytes = ((VIDEO_BITS + AUDIO_BITS) * 30) / 8;
  assert.ok(bytes > 2 * MB && bytes < 3.2 * MB, `${(bytes / MB).toFixed(1)} MB`);
  assert.equal(sizeWords(33.4 * MB), '33.4 MB');
  assert.equal(sizeWords(640 * 1024), '640 KB');
});

test('shrink: records only MP4 with H.264 video and AAC sound, which every phone plays', () => {
  assert.deepEqual(recordingKind((kind) => kind.startsWith('video/mp4')), { recorder: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', type: 'video/mp4', ending: 'mp4' });
  for (const kind of KINDS) assert.match(kind, /^video\/mp4;codecs=avc1[.\w]*,mp4a\.40\.2$/, kind);
  assert.equal(recordingKind((kind) => kind === 'video/mp4' || kind.startsWith('video/webm') || /opus|vp9/.test(kind)), null, 'a browser that can only record other kinds uploads the original');
  assert.equal(recordingKind(() => false), null, 'then the original is uploaded');
  assert.equal(recordingKind(() => { throw new Error('no'); }), null);
  assert.equal(renamed('holiday.MOV', 'mp4'), 'holiday.mp4');
  assert.equal(renamed('clip', 'mp4'), 'clip.mp4');
  assert.equal(renamed('', 'webm'), 'clip.webm');
  assert.equal(patienceMs(30), 55000, 'gives up after a while and keeps the original');
});

test('shrink: failing to shrink never blocks an upload, and sending the form waits for it', () => {
  const code = read('../src/media/shrink.js');
  assert.match(code, /catch \{\s+return \{ file, shrunk: false \};/, 'any error keeps the original');
  assert.match(code, /small\.size > 0 && small\.size < file\.size \? \{ file: small, shrunk: true \} : \{ file, shrunk: false \}/, 'a copy that is not smaller is thrown away');
  for (const name of ['../src/screens/newevent.js', '../src/screens/newtrack.js']) {
    const form = read(name);
    assert.match(form, /const small = await smallerClip\(picked,/);
    assert.match(form, /clipFile = small\.file;/);
    assert.match(form, /event\.preventDefault\(\);\n    await shrinking;/);
  }
});

test('lazy: card and feed videos are fetched only as they near the screen', () => {
  assert.equal(NEAR_SCREEN, '300px');
  const lazy = read('../src/media/lazy.js');
  assert.match(lazy, /video\.preload = 'none';/, 'nothing is downloaded while it waits');
  assert.match(lazy, /if \(poster\) video\.poster = poster;/);
  for (const [name, call] of [['../src/events/photos.js', /lazyVideo\(video, await clipUrl\(event\.clip_path\)\)/], ['../src/music/cards.js', /lazyVideo\(video, await clipUrl\(track\.clip_path\)\)/],
    ['../src/screens/mymusic.js', /lazyVideo\(video, url\)/], ['../src/screens/tickets.js', /lazyVideo\(video, `\$\{url\}#t=0\.1`\)/], ['../src/screens/feed.js', /lazyVideo\(video, videoSrc\)/]]) {
    assert.match(read(name), call, name);
  }
  for (const name of ['../src/events/feed.js', '../src/events/preview.js', '../src/screens/feed.js']) assert.match(read(name), /loadNow\(video\);/, `${name}: a video about to play is fetched first`);
});

test('keep: every upload path lets phones keep the file for a year, the background upload too', () => {
  assert.equal(uploadRequest('u/clip.mp4', 'video/mp4', 'token').headers['cache-control'], `max-age=${KEEP_SECONDS}`);
  assert.doesNotMatch(read('../src/events/upload.js'), /max-age=3600/);
});
