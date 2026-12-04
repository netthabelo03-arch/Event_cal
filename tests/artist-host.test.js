import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isHost, isArtist, roleName, roleToSave } from '../src/roles.js';

test('an Artist can be Artist only, or Artist and Host', () => {
  assert.deepEqual(roleToSave('artist', false), { role: 'artist', also_artist: false });
  assert.deepEqual(roleToSave('artist', true), { role: 'host', also_artist: true }, 'kept as a Host who also posts music');
  assert.deepEqual(roleToSave('host', true), { role: 'host', also_artist: false }, 'the choice is only for Artists');
  const both = { role: 'host', also_artist: true };
  assert.equal(isHost(both), true);
  assert.equal(isArtist(both), true);
  assert.equal(roleName(both), 'Artist & Host');
  assert.equal(isArtist({ role: 'host', also_artist: false }), false);
  assert.equal(isHost({ role: 'artist' }), false);
  assert.equal(roleName({ role: 'artist' }), 'Artist');
});

test('the database lets an Artist and Host post music; only Hosts can carry it', () => {
  const sql = readFileSync(new URL('../supabase/037_artist_and_host.sql', import.meta.url), 'utf8');
  assert.match(sql, /check \(not also_artist or role = 'host'\)/);
  assert.match(sql, /and \(profiles\.role = 'artist' or \(profiles\.role = 'host' and profiles\.also_artist\)\)/);
});

test('every screen asks isHost or isArtist, never the role directly', () => {
  for (const file of ['usermenu.js', 'screens/newevent.js', 'screens/newtrack.js', 'screens/myevents.js', 'screens/payouts.js', 'screens/mymusic.js', 'screens/discover.js']) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /profile\?\.role (===|!==) '(host|artist)'/, file);
  }
  const profile = readFileSync(new URL('../src/screens/profile.js', import.meta.url), 'utf8');
  assert.match(profile, /text: 'Artist and Host'/);
});
