import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const menu = readFileSync(new URL('../src/usermenu.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');

test('on a laptop the account menu sits down the left side, with the same links and Log out', () => {
  assert.match(menu, /sideMenu\(\{ name, profile, admin \}\)\]\);/, 'the signed-in top bar carries the side menu');
  assert.match(menu, /menuLinks\(profile, admin\)\.map\(\(\{ href, text \}\) => el\('a', \{\n\s+href,\n\s+class: 'side-menu__item'/, 'same links as the dropdown');
  assert.match(menu, /text: 'Log out' \}\);\n\s+const error = el\('p', \{ class: 'user-menu__error'/);
  const wide = css.slice(css.indexOf('@media (min-width: 1024px) {\n  .side-menu {'));
  assert.match(wide, /\.side-menu \{\n\s+position: fixed;[\s\S]*?left: 0;/, 'fixed on the left');
  assert.match(wide, /body:has\(\.side-menu\) \{ padding-left: 232px; \}/, 'the page moves over');
  assert.match(wide, /\.topbar \.user-menu \{ display: none; \}/, 'no dropdown button on a laptop');
  assert.match(css, /^\.side-menu \{ display: none; \}$/m, 'phones keep the dropdown');
});
