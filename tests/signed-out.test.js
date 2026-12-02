import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guestMayPlay, FREE_SONGS, REASONS } from '../src/gate.js';

test('signed out: three different songs, then log in to keep listening', () => {
  assert.equal(FREE_SONGS, 3);
  let played = [];
  for (const id of ['a', 'b', 'c']) {
    const check = guestMayPlay(played, id);
    assert.equal(check.allowed, true);
    played = check.played;
  }
  assert.deepEqual(played, ['a', 'b', 'c']);
  assert.equal(guestMayPlay(played, 'b').allowed, true, 'one of the three again is fine');
  assert.equal(guestMayPlay(played, 'd').allowed, false, 'a fourth song asks to log in');
});

test('the log-in screens say why', () => {
  assert.match(REASONS.songs.lead, /played 3 songs/);
  assert.match(REASONS.tickets.lead, /pay for tickets/);
  const signin = readFileSync(new URL('../src/screens/signin.js', import.meta.url), 'utf8');
  assert.match(signin, /reason\?\.title \?\?/);
});

test('choosing tickets is open; paying asks to log in and comes back to the event', () => {
  const box = readFileSync(new URL('../src/tickets/box.js', import.meta.url), 'utf8');
  assert.match(box, /if \(!signedIn\) \{\n\s+askToSignIn\('tickets', `#\/event\/\$\{event\.id\}`\);\n\s+return;/);
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /askToSignIn\('songs', `#\/track\/\$\{song\.id\}`\);/);
});

test('laptop side menu before logging in: Events, Music, Log in, Create account, moving background', () => {
  const menu = readFileSync(new URL('../src/usermenu.js', import.meta.url), 'utf8');
  assert.match(menu, /function guestSideMenu\(\)/);
  assert.match(menu, /href: '#\/signin', class: 'button button--primary side-menu__button', text: 'Log in'/);
  assert.match(menu, /href: '#\/signup', class: 'button button--quiet side-menu__button', text: 'Create account'/);
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.side-menu__blob \{ animation: none; \} \}/);
});

test('the Feed\'s songs count toward the same free songs', async () => {
  const { safeNext } = await import('../src/router.js');
  assert.equal(safeNext('#/feed/music'), '#/feed/music', 'back to the music feed after logging in');
  const feed = readFileSync(new URL('../src/screens/feed.js', import.meta.url), 'utf8');
  assert.match(feed, /if \(session \|\| !track \|\| guestTryPlay\(track\.id\)\) return true;/);
  const deck = readFileSync(new URL('../src/music/deck.js', import.meta.url), 'utf8');
  assert.match(deck, /if \(!signedIn && !guestTryPlay\(song\.id\)\) \{/, 'one count, shared by the player and the Feed');
});
