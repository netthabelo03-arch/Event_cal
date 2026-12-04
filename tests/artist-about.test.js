// An artist's About (048, 5 Dec 2026): written or approved by the artist, never published without a press.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftAbout, checkArtistAbout, ABOUT_MAX } from '../src/music/about.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the draft uses only the artist\'s own record, and only what speaks well of them', () => {
  const full = draftAbout({ name: 'Tich', genre: 'amapiano', titles: ['Vibe to the top', 'Nelson M', 'Tsamaya'], plays: 2431, listeners: 1250, tick: 'gold', followers: 12, shows: [{ title: 'Deaby day', venue: 'FNB stadium', hosting: true }] });
  assert.equal(full, 'Tich is an Amapiano artist on plusespot. 3 songs so far, including "Vibe to the top" and "Nelson M". 2 431 plays, 1 250 monthly listeners and 12 followers on plusespot. Holder of the gold tick. Hosting next at Deaby day, FNB stadium.'.replace(/ (?=\d{3})/g, ' '));
  const small = draftAbout({ name: 'New Voice', genre: 'gospel', titles: ['First song'], plays: 8, listeners: 3, followers: 0 });
  assert.equal(small, 'New Voice is a Gospel artist on plusespot. Listen to "First song".', 'small numbers are left out, not shown as small');
  assert.equal(draftAbout({ name: '' }), 'This artist is an artist on plusespot.');
  assert.ok(draftAbout({ name: 'x'.repeat(900) }).length <= ABOUT_MAX);
});

test('the About has a length limit', () => {
  assert.equal(checkArtistAbout('A short story.'), null);
  assert.match(checkArtistAbout('x'.repeat(ABOUT_MAX + 5)), /Keep it to 600 characters\. You have 605\./);
});

test('048: only the artist writes it, anyone reads it, an Admin can take it down', () => {
  const sql = read('../supabase/048_artist_about.sql');
  assert.match(sql, /check \(char_length\(about\) <= 600\)/);
  assert.match(sql, /grant execute on function public\.artist_about\(uuid\) to anon, authenticated;/);
  assert.match(sql, /update public\.profiles set about = cleaned where id = caller;/);
  assert.match(sql, /raise exception 'not_an_artist'/);
  assert.match(sql, /if not public\.is_admin\(\) then raise exception 'admins_only'/);
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /grant update[^;]*about/, 'no direct writing of the column');
});

test('nothing is published until the artist presses a button', () => {
  const box = read('../src/music/aboutbox.js');
  assert.match(box, /May we put it on your page\? Nothing shows until you say yes\./);
  assert.equal(box.match(/await saveMyAbout\(/g)?.length, 3, 'saved only from Use this, Save and Remove');
  for (const call of box.matchAll(/about = await saveMyAbout\(/g)) {
    assert.ok(box.lastIndexOf("addEventListener('click'", call.index) > 0);
  }
  assert.match(read('../src/screens/detail.js'), /artistAbout\(artistId\)\.then/);
});
