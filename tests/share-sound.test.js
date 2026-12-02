import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordType, shareSeconds, RECORD_TYPES, SHARE_MAX_SECONDS } from '../src/music/shareclip.js';

test('the shared video is as long as the clip, at most 30 seconds, and never longer than the song', () => {
  assert.equal(SHARE_MAX_SECONDS, 30);
  assert.equal(shareSeconds(10, 180), 10);
  assert.equal(shareSeconds(45, 180), 30);
  assert.equal(shareSeconds(20, 12), 12);
  assert.equal(shareSeconds(null, null), 30);
});

test('MP4 first, WebM only where MP4 cannot be recorded, none where nothing can', () => {
  assert.equal(recordType((type) => type.startsWith('video/mp4')), RECORD_TYPES[0]);
  assert.equal(recordType((type) => type === 'video/webm;codecs=vp8,opus'), 'video/webm;codecs=vp8,opus');
  assert.equal(recordType(() => false), null);
});
