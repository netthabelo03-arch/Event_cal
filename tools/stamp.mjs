// Gives every app file a versioned address in index.html, so a phone always
// loads one matching set of files after an update (defect D-010, same fix as Street Property D-012).
//
// Each file's address gets ?v=<first 10 characters of its SHA-256>. A file
// that did not change keeps its address and stays cached; a changed file gets
// a new address, which no cache has seen.
//
// Run before every deploy:   node tools/stamp.mjs
// The tests fail if index.html is out of date.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

export function fileVersion(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 10);
}

/** The files a file loads straight away (its "import ... from" lines), as full paths. */
function loadsAtOnce(path) {
  const text = readFileSync(path, 'utf8');
  const found = [
    ...text.matchAll(/^\s*import\s+(?:[^'"]*?from\s+)?['"](\.[^'"]+)['"]/gm),
    ...text.matchAll(/^\s*export\s+[^'"]*?from\s+['"](\.[^'"]+)['"]/gm),
  ];
  return found.map((match) => resolve(dirname(path), match[1]));
}

/** The screens most people open first. Their files are fetched together (see firstScreenFiles). */
export const FIRST_SCREENS = ['src/app.js', 'src/screens/discover.js'];

/**
 * Every file the first screen needs, as full paths, in a steady order.
 * Without this list the browser finds them one layer at a time (a file, then
 * the files it names, then theirs), which costs a round trip per layer.
 */
export function firstScreenFiles(root = ROOT) {
  const seen = new Set();
  const queue = FIRST_SCREENS.map((name) => join(root, name));
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    queue.push(...loadsAtOnce(path));
  }
  return [...seen].sort();
}

/** The block that goes between the version markers in index.html. */
export function versionBlock(root = ROOT) {
  const files = walk(join(root, 'src')).filter((p) => /\.(js|css)$/.test(p)).sort();
  const address = (path) => `./${relative(root, path).split(sep).join('/')}`;
  const version = (path) => fileVersion(readFileSync(path));
  const imports = {};
  for (const path of files.filter((p) => p.endsWith('.js'))) imports[address(path)] = `${address(path)}?v=${version(path)}`;
  const css = ['src/theme/tokens.css', 'src/app.css']
    .map((name) => `  <link rel="stylesheet" href="${name}?v=${version(join(root, name))}">`);
  const map = JSON.stringify({ imports }, null, 2).split('\n').map((line) => `  ${line}`).join('\n');
  // After the import map, so every browser reads the map before it fetches a file.
  const early = firstScreenFiles(root)
    .map((path) => `  <link rel="modulepreload" href="${address(path)}?v=${version(path)}">`);
  return [
    ...css,
    '  <script type="importmap">',
    map,
    '  </script>',
    ...early,
  ].join('\n');
}

const START = '<!-- version:start (written by tools/stamp.mjs) -->';
const END = '<!-- version:end -->';

const POLICY_START = '<!-- policy:start (written by tools/stamp.mjs) -->';
const POLICY_END = '<!-- policy:end -->';

/** Where plusespot's data lives. The only outside address the app may talk to, besides the two below. */
export const DATA_HOST = 'tylodszndhehbiedlqjp.supabase.co';

/**
 * The page's content security policy: the browser's list of where code,
 * pictures, video and data may come from. Anything not on the list is refused,
 * so code slipped into the page from elsewhere cannot run or send data away.
 *
 * - Code: plusespot's own files, the three libraries on cdn.jsdelivr.net, and
 *   the small scripts written into index.html itself, each named by its
 *   fingerprint (so a changed or added one is refused until stamped again).
 *   No "eval".
 * - Data: only plusespot's own database.
 * - Pictures, video, sound: plusespot's own files and storage.
 * - Fonts and their styles: Google Fonts.
 * - No plugins, no frames, forms only to plusespot itself.
 *
 * @param {string[]} scriptHashes fingerprints of the inline scripts, as 'sha256-…'
 */
export function contentPolicy(scriptHashes) {
  return [
    "default-src 'self'",
    `script-src 'self' https://cdn.jsdelivr.net ${scriptHashes.map((hash) => `'${hash}'`).join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: https://${DATA_HOST}`,
    `media-src 'self' blob: https://${DATA_HOST}`,
    `connect-src 'self' https://${DATA_HOST} wss://${DATA_HOST} https://cdn.jsdelivr.net`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/** The fingerprint of every script written into the page itself (those with no src), in page order. */
export function inlineScriptHashes(html) {
  return [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => `sha256-${createHash('sha256').update(match[1], 'utf8').digest('base64')}`);
}

export function stampedIndex(html, block) {
  const from = html.indexOf(START);
  const to = html.indexOf(END);
  if (from < 0 || to < from) throw new Error('index.html has no version markers');
  const versioned = `${html.slice(0, from + START.length)}\n${block}\n  ${html.slice(to)}`;
  // The policy names the page's own scripts by fingerprint, the import map among them, so it is written last.
  const start = versioned.indexOf(POLICY_START);
  const end = versioned.indexOf(POLICY_END);
  if (start < 0 || end < start) throw new Error('index.html has no policy markers');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${contentPolicy(inlineScriptHashes(versioned))}">`;
  return `${versioned.slice(0, start + POLICY_START.length)}\n  ${meta}\n  ${versioned.slice(end)}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = join(ROOT, 'index.html');
  const before = readFileSync(path, 'utf8');
  const after = stampedIndex(before, versionBlock());
  if (after !== before) writeFileSync(path, after);
  console.log(after === before ? 'index.html already up to date' : 'index.html stamped');
}
