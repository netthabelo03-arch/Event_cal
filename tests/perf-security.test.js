import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { firstScreenFiles, FIRST_SCREENS } from '../tools/stamp.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const ROOT = new URL('..', import.meta.url).pathname;

function sourceFiles(dir = join(ROOT, 'src')) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.js') ? [path] : [];
  });
}

test('speed: the first screen\'s files are fetched together, not one layer at a time', () => {
  const files = firstScreenFiles().map((path) => path.slice(ROOT.length));
  for (const name of [...FIRST_SCREENS, 'src/dom.js', 'src/router.js', 'src/events/featured.js']) assert.ok(files.includes(name), `${name} is a first-screen file`);
  assert.ok(!files.includes('src/screens/admin.js'), 'screens opened later are not fetched early');
  const early = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((match) => match[1]);
  assert.equal(early.length, files.length, 'one early link per first-screen file');
  const map = JSON.parse(html.slice(html.indexOf('{', html.indexOf('type="importmap"')), html.indexOf('</script>', html.indexOf('type="importmap"')))).imports;
  for (const address of early) assert.ok(Object.values(map).includes(address), `${address} is the same address the app imports, so it is fetched once`);
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('rel="modulepreload"'), 'the import map is read first');
});

test('speed: the page keeps the laptop side menu\'s room while it loads, so nothing jumps', () => {
  assert.match(html, /<body>\s*<script>[^<]*classList\.add\('starting'\)/, 'set before the first paint');
  assert.match(read('../src/app.css'), /body\.starting \{ padding-left: 232px; \}/);
  const app = read('../src/app.js');
  assert.match(app, /classList\.toggle\('starting', WIDE_SCREENS\.includes\(first\) \|\| FULL_SCREENS\.includes\(first\)\)/);
  assert.match(app, /warmUp\(\);[^}]*classList\.remove\('starting'\)/, 'given back when the first screen is in place');
});

test('speed: uploaded pictures, videos and songs may be kept for a year (their names never change)', () => {
  assert.equal(read('../src/media/keep.js').match(/KEEP_SECONDS = '(\d+)'/)[1], String(365 * 24 * 60 * 60));
  for (const name of ['../src/events/api.js', '../src/events/photos.js', '../src/music/api.js']) {
    const text = read(name);
    const uploads = text.match(/\.upload\([^\n]+/g) ?? [];
    assert.ok(uploads.length > 0, `${name} uploads files`);
    for (const line of uploads) assert.match(line, /upsert: false, cacheControl: KEEP_SECONDS/, `${name}: never replaced, kept for a year`);
  }
});

test('speed: script 049 adds the missing indexes and changes nothing else', () => {
  const sql = read('../supabase/049_indexes.sql').replace(/--.*$/gm, '');
  const statements = sql.split(';').map((part) => part.trim()).filter(Boolean);
  assert.equal(statements.length, 9);
  for (const statement of statements) assert.match(statement, /^create index if not exists \w+ on public\.\w+ \(\w+\)( where \w+ is not null)?$/);
});

test('security: outside libraries are loaded at an exact version, never "latest"', () => {
  const addresses = sourceFiles().flatMap((path) => readFileSync(path, 'utf8').match(/https:\/\/cdn\.jsdelivr\.net\/[^'"`\s]+/g) ?? []);
  assert.ok(addresses.length >= 3, 'the accounts, QR and camera libraries');
  for (const address of addresses) assert.match(address, /@\d+\.\d+\.\d+\/\+esm$/, `${address} names an exact version`);
});

test('security: plusespot does not run inside another site\'s page', () => {
  const guard = html.slice(html.indexOf('<head>'), html.indexOf('rel="preconnect"'));
  assert.match(guard, /window\.top !== window\.self/);
  assert.match(guard, /documentElement\.style\.display = 'none'/);
});

test('security: words people type are never turned into page code', () => {
  // innerHTML is used only for drawings made by our own code (icons, logo, QR code, headline picture).
  const allowed = { 'src/dom.js': 2, 'src/screens/myevents.js': 1, 'src/screens/tickets.js': 1, 'src/screens/headlines.js': 1 };
  const found = {};
  for (const path of sourceFiles()) {
    const text = readFileSync(path, 'utf8');
    const count = (text.match(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write|\beval\(|new Function\(/g) ?? []).length;
    if (count) found[path.slice(ROOT.length)] = count;
  }
  assert.deepEqual(found, allowed, 'a new use needs a review: is every part of it made by our own code?');
});

test('security: no secret key is in the app or the repository\'s scripts', () => {
  const places = [...sourceFiles(), join(ROOT, 'index.html'), join(ROOT, 'sw.js'), ...readdirSync(join(ROOT, 'supabase')).filter((name) => name.endsWith('.sql')).map((name) => join(ROOT, 'supabase', name))];
  for (const path of places) {
    const text = readFileSync(path, 'utf8');
    assert.doesNotMatch(text, /sb_secret_[A-Za-z0-9]{8,}|sk_(live|test)_[A-Za-z0-9]{8,}|xkeysib-[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}/, `${path.slice(ROOT.length)} holds a key`);
  }
});
