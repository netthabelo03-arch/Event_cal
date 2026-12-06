import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installWay, mayOffer, isIos, ASK_AGAIN_DAYS } from '../src/install.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('install: how each device can install plusespot', () => {
  assert.equal(installWay({ standalone: true, hasPrompt: true, ios: false }), 'installed', 'already opened as an app');
  assert.equal(installWay({ standalone: false, hasPrompt: true, ios: false }), 'button', 'Android and laptops: our Install button');
  assert.equal(installWay({ standalone: false, hasPrompt: false, ios: true }), 'ios', 'iPhone: the two taps');
  assert.equal(installWay({ standalone: false, hasPrompt: false, ios: false }), 'none');
});

test('install: the card is quiet for two weeks after "Not now"', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const day = 24 * 60 * 60 * 1000;
  assert.equal(ASK_AGAIN_DAYS, 14);
  assert.equal(mayOffer('button', 0, now), true);
  assert.equal(mayOffer('ios', NaN, now), true);
  assert.equal(mayOffer('button', now - 13 * day, now), false);
  assert.equal(mayOffer('button', now - 15 * day, now), true);
  assert.equal(mayOffer('installed', 0, now), false);
  assert.equal(mayOffer('none', 0, now), false);
});

test('install: telling an iPhone or iPad from other devices', () => {
  assert.equal(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), true);
  assert.equal(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true, 'an iPad that calls itself a Mac');
  assert.equal(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0), false);
  assert.equal(isIos('Mozilla/5.0 (Linux; Android 14)'), false);
});

test('install: the offer is kept from the first moment and shown on Discover and Profile', () => {
  const html = read('../index.html');
  assert.match(html, /addEventListener\('beforeinstallprompt', function \(event\) \{\s+event\.preventDefault\(\);\s+window\.__installPrompt = event;/);
  assert.ok(html.indexOf('beforeinstallprompt') < html.indexOf("import './src/app.js'"), 'before the app loads');
  assert.match(read('../src/app.js'), /installOnScreen\(route\.screen\);/);
  assert.match(read('../src/install.js'), /if \(screen !== 'discover' \|\| !mayOffer\(way, laterAt\(\)\)\) \{\s+removeCard\(\);/);
  assert.match(read('../src/screens/profile.js'), /const installBox = installSection\(\);/);
  const manifest = JSON.parse(read('../manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192') && manifest.icons.some((icon) => icon.sizes === '512x512'), 'the sizes a browser needs to offer an install');
});
