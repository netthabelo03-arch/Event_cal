// An artist's About (048, 5 Dec 2026): written or approved by the artist, never published without a press.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftAbout, checkArtistAbout, ABOUT_MAX, aboutStats, aboutSentence, aboutSentenceParts } from '../src/music/about.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the draft uses only the artist\'s own record, and only what speaks well of them', () => {
  const full = draftAbout({ name: 'Tich', genre: 'amapiano', titles: ['Vibe to the top', 'Nelson M', 'Tsamaya'], plays: 2431, listeners: 1250, tick: 'gold', followers: 12, shows: [{ title: 'Deaby day', venue: 'FNB stadium', hosting: true }] });
  assert.equal(full, 'Tich is an Amapiano artist on plusespot. 3 songs so far, including "Vibe to the top" and "Nelson M". 2,431 plays, 1,250 monthly listeners and 12 followers on plusespot. Holder of the gold tick. Hosting next at Deaby day, FNB stadium.');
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

test('the numbers beside the About are plusespot\'s own public counts; likes and hidden listeners stay out', () => {
  assert.deepEqual(aboutStats({ songs: 3, plays: 2431, followers: 12, listeners: 1250, events: 2 }), [
    { label: 'Monthly listeners', value: '1,250' },
    { label: 'Plays', value: '2,431' },
    { label: 'Songs', value: '3' },
    { label: 'Followers', value: '12' },
    { label: 'Coming events', value: '2' },
  ]);
  assert.deepEqual(aboutStats({ songs: 1, plays: 8, followers: null, listeners: null, events: 0 }), [
    { label: 'Plays', value: '8' },
    { label: 'Song', value: '1' },
  ], 'listeners under 1,000 are not passed in, so not shown; no events, no tile');
  const page = read('../src/screens/detail.js');
  assert.doesNotMatch(page.slice(page.indexOf('const numbers = {'), page.indexOf('const words = el(')), /like/i);
  assert.match(page, /if \(!sure\) \{ sure = true;/, 'an Admin presses twice to remove an About');
});

test('the numbers are written out as a sentence', () => {
  assert.equal(aboutSentence('Tich', { songs: 3, plays: 2431, followers: 12, listeners: 1250, events: 2 }),
    'Tich has 1,250 monthly listeners and 2,431 plays on plusespot, with 3 songs, 12 followers and 2 coming events.');
  assert.equal(aboutSentence('New Voice', { songs: 1, plays: 8, followers: null, listeners: null, events: 0 }), 'New Voice has 8 plays on plusespot, with 1 song.');
  assert.equal(aboutSentence('', {}), '');
});

test('the coming events in the sentence are a link to where tickets are bought', () => {
  assert.deepEqual(aboutSentenceParts('Tich', { songs: 3, plays: 2431, followers: 12, listeners: 1250, events: 2 }), {
    before: 'Tich has 1,250 monthly listeners and 2,431 plays on plusespot, with 3 songs, 12 followers and ',
    events: '2 coming events',
    after: '.',
  });
  assert.equal(aboutSentenceParts('Tich', { songs: 1, plays: 9, events: 1 }).events, '1 coming event');
  assert.deepEqual(aboutSentenceParts('Tich', { songs: 1, plays: 9, events: 0 }), { before: 'Tich has 9 plays on plusespot, with 1 song.', events: '', after: '' });
  const page = read('../src/screens/detail.js');
  assert.match(page, /class: 'about-artist__events'/);
  assert.match(page, /goToTickets\(shows\[0\]\.id\);/, 'one event: straight to its ticket box');
});
