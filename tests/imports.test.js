import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.js') ? [path] : [];
  });
}

test('every relative import in src points at a file that exists', () => {
  const root = new URL('../src', import.meta.url).pathname;
  const missing = [];
  for (const file of files(root)) {
    const text = readFileSync(file, 'utf8');
    // Both kinds: `from './x.js'` and the on-demand `import('./x.js')`.
    for (const match of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) {
      const target = resolve(dirname(file), match[1]);
      if (!existsSync(target)) missing.push(`${file.replace(root, 'src')} → ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});
