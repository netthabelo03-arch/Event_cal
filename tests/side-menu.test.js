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

test('on a laptop, Discover\'s Events and Music sit in the side menu, each in its own colour', async () => {
  const { DISCOVER_LINKS } = await import('../src/usermenu.js');
  assert.deepEqual(DISCOVER_LINKS.map((link) => [link.side, link.text]), [['events', 'Events'], ['music', 'Music']]);
  const { parseRoute, hashFor } = await import('../src/router.js');
  assert.deepEqual(parseRoute('#/events'), { screen: 'discover', id: 'events' });
  assert.deepEqual(parseRoute('#/music'), { screen: 'discover', id: 'music' });
  assert.equal(hashFor({ screen: 'discover', id: 'music' }), '#/music');
  assert.equal(hashFor({ screen: 'discover' }), '#/');
  assert.match(css, /--color-events: #22c55e;/);
  assert.match(readFileSync(new URL('../src/theme/tokens.css', import.meta.url), 'utf8'), /--color-music: #a78bfa;/, 'music\'s colour is a theme token now (lighter on dark, deeper on light)');
  assert.match(css, /\.side-menu__item--music\[aria-current="page"\] \{ background: rgb\(167 139 250 \/ 0\.18\)/);
  const page = readFileSync(new URL('../src/screens/discover.js', import.meta.url), 'utf8');
  assert.match(page, /let side = discoverSide\(id \?\? storedSide\(\)\);/, 'the side menu link decides the side');
  assert.match(page, /querySelectorAll\('\.side-menu__item\[data-side\]'\)/, 'the menu follows the switch');
});
