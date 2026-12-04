// An artist's About (048): a few lines on the artist's page and in the About
// tab while their songs play. The artist writes it, or starts from a draft
// made only from their own plusespot record. Nothing is shown to anyone until
// the artist presses "Use this" or "Save".

import { getClient } from '../auth/client.js';
import { genreName } from './rules.js';
import { GOLD_LISTENERS } from './ticks.js';

export const ABOUT_MAX = 600;

/** null when the words are fine, or what to tell the artist. */
export function checkArtistAbout(text) {
  const length = String(text ?? '').trim().length;
  return length > ABOUT_MAX ? `Keep it to ${ABOUT_MAX} characters. You have ${length}.` : null;
}

const count = (n, one, many) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;

/**
 * A draft About from the artist's own record on plusespot: who they are, what
 * they have posted, how it is doing and where they play next. Only facts that
 * are there, and only ones in their favour: a small number is left out, not
 * shown as small. Pure, for tests.
 * @param {{ name: string, genre?: string, titles?: string[], plays?: number, listeners?: number|null, tick?: string|null, followers?: number|null, shows?: { title: string, venue?: string, hosting?: boolean }[] }} facts
 */
export function draftAbout({ name, genre, titles = [], plays = 0, listeners = null, tick = null, followers = null, shows = [] }) {
  const who = String(name ?? '').trim() || 'This artist';
  const lines = [];
  const kind = genre ? `${/^[aeiou]/i.test(genreName(genre)) ? 'an' : 'a'} ${genreName(genre)} artist` : 'an artist';
  lines.push(`${who} is ${kind} on plusespot.`);
  if (titles.length === 1) lines.push(`Listen to "${titles[0]}".`);
  else if (titles.length === 2) lines.push(`Songs include "${titles[0]}" and "${titles[1]}".`);
  else if (titles.length > 2) lines.push(`${count(titles.length, 'song', 'songs')} so far, including "${titles[0]}" and "${titles[1]}".`);
  const proud = [];
  if (plays >= 100) proud.push(count(plays, 'play', 'plays'));
  if (listeners !== null && listeners >= GOLD_LISTENERS) proud.push(`${count(listeners, 'monthly listener', 'monthly listeners')}`);
  if (followers !== null && followers >= 10) proud.push(count(followers, 'follower', 'followers'));
  if (proud.length > 0) lines.push(`${proud.join(', ').replace(/, ([^,]*)$/, ' and $1')} on plusespot.`);
  if (tick) lines.push(`Holder of the ${tick} tick.`);
  const next = shows[0];
  if (next) lines.push(`${next.hosting ? 'Hosting' : 'Playing'} next at ${next.title}${next.venue ? `, ${next.venue}` : ''}.`);
  return lines.join(' ').slice(0, ABOUT_MAX);
}

/** An artist's About, for anyone. '' when they have none. */
export async function artistAbout(artistId) {
  const client = await getClient();
  const { data, error } = await client.rpc('artist_about', { p_artist_id: artistId });
  if (error) throw error;
  return typeof data === 'string' ? data : '';
}

/** Save the signed-in artist's own About ('' removes it). */
export async function saveMyAbout(text) {
  const client = await getClient();
  const { data, error } = await client.rpc('save_my_about', { p_text: text });
  if (error) throw error;
  return typeof data === 'string' ? data : '';
}

/**
 * The numbers shown with an artist's About, from plusespot's own counts.
 * Only what is public: songs, plays, followers, coming events, and monthly
 * listeners once they are shown to everyone (the caller passes null below
 * that). Likes stay private. Pure, for tests.
 * @returns {{ label: string, value: string }[]}
 */
export function aboutStats({ songs = null, plays = null, followers = null, listeners = null, events = null }) {
  const show = (n) => Number(n).toLocaleString('en-US');
  const rows = [];
  if (listeners !== null) rows.push({ label: 'Monthly listeners', value: show(listeners) });
  if (plays !== null) rows.push({ label: 'Plays', value: show(plays) });
  if (songs !== null) rows.push({ label: songs === 1 ? 'Song' : 'Songs', value: show(songs) });
  if (followers !== null) rows.push({ label: followers === 1 ? 'Follower' : 'Followers', value: show(followers) });
  if (events) rows.push({ label: events === 1 ? 'Coming event' : 'Coming events', value: show(events) });
  return rows;
}

/** An Admin takes an artist's About down. */
export async function adminClearAbout(artistId) {
  const client = await getClient();
  const { error } = await client.rpc('admin_clear_about', { p_artist_id: artistId });
  if (error) throw error;
}

/**
 * The same numbers as one written sentence, for the About:
 * "Tich has 1,250 monthly listeners and 3,074 plays on plusespot, with 2 songs,
 * 12 followers and 2 coming events." Pure, for tests.
 */
export function aboutSentence(name, numbers) {
  const who = String(name ?? '').trim() || 'This artist';
  const parts = aboutStats(numbers).map((row) => `${row.value} ${row.label.toLowerCase()}`);
  if (parts.length === 0) return '';
  const join = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
  // The listening numbers first, then what the artist has posted and who follows.
  const heard = parts.filter((part) => /monthly listener|play/.test(part));
  const rest = parts.filter((part) => !heard.includes(part));
  if (heard.length === 0) return `${who} has ${join(rest)} on plusespot.`;
  return `${who} has ${join(heard)} on plusespot${rest.length ? `, with ${join(rest)}` : ''}.`;
}

/**
 * The same sentence in three pieces, so the coming events can be a link to
 * where their tickets are bought: { before, events, after }. `events` is ''
 * when the artist has none coming. Pure, for tests.
 */
export function aboutSentenceParts(name, numbers) {
  const sentence = aboutSentence(name, numbers);
  const found = sentence.match(/\d[\d,]* coming events?/);
  if (!found) return { before: sentence, events: '', after: '' };
  return { before: sentence.slice(0, found.index), events: found[0], after: sentence.slice(found.index + found[0].length) };
}
