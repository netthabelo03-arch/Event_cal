// Follows, liked songs, and which artists play at which events (032).
// Each function throws on failure; screens show friendlyAuthError(error).
//
// Who follows an artist and who liked a song stay private: a person only ever
// reads their own follows and likes. An artist's follower count comes from
// artist_follower_count(), which gives the number and nothing else.

import { getClient } from '../auth/client.js';

const TRACK_COLUMNS = 'id, artist_id, artist_name, title, genre, about, clip_path, clip_seconds, status, created_at, play_count, audio_path, audio_seconds';
const EVENT_COLUMNS = 'id, title, starts_at, ends_at, venue, city, host_name, status, cancelled_at';

// ---------- follows ----------

export async function isFollowing(userId, artistId) {
  const client = await getClient();
  const { data, error } = await client.from('follows').select('artist_id').eq('follower_id', userId).eq('artist_id', artistId).maybeSingle();
  if (error) throw error;
  return data !== null;
}

export async function follow(userId, artistId) {
  const client = await getClient();
  const { error } = await client.from('follows').insert({ follower_id: userId, artist_id: artistId });
  // Already following counts as done.
  if (error && error.code !== '23505') throw error;
}

export async function unfollow(userId, artistId) {
  const client = await getClient();
  const { error } = await client.from('follows').delete().eq('follower_id', userId).eq('artist_id', artistId);
  if (error) throw error;
}

export async function followerCount(artistId) {
  const client = await getClient();
  const { data, error } = await client.rpc('artist_follower_count', { p_artist_id: artistId });
  if (error) throw error;
  return Number(data ?? 0);
}

// ---------- liked songs ----------

/** The ids of the songs this person likes. */
export async function likedIds(userId) {
  const client = await getClient();
  const { data, error } = await client.from('track_likes').select('track_id').eq('user_id', userId);
  if (error) throw error;
  return new Set(data.map((row) => row.track_id));
}

export async function like(userId, trackId) {
  const client = await getClient();
  const { error } = await client.from('track_likes').insert({ user_id: userId, track_id: trackId });
  if (error && error.code !== '23505') throw error;
}

export async function unlike(userId, trackId) {
  const client = await getClient();
  const { error } = await client.from('track_likes').delete().eq('user_id', userId).eq('track_id', trackId);
  if (error) throw error;
}

/** This person's liked songs that are still live, the newest like first. */
export async function likedSongs(userId) {
  const client = await getClient();
  const { data, error } = await client.from('track_likes').select(`created_at, tracks (${TRACK_COLUMNS})`).eq('user_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return data.map((row) => row.tracks).filter((track) => track && track.status === 'live');
}

// ---------- who plays at an event ----------

/**
 * An artist's coming shows, soonest first: events they host, and events whose
 * Host invited them and they accepted. Each event carries hosting: true when
 * the artist is its Host. Only live, not cancelled events that have not ended.
 */
export async function artistShows(artistId, now = Date.now()) {
  return (await showsFor([artistId], now)).get(artistId) ?? [];
}

/** Coming shows for several artists at once: a Map of artist id → events (as artistShows). */
export async function showsFor(artistIds, now = Date.now()) {
  const ids = [...new Set(artistIds)];
  const shows = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return shows;
  const client = await getClient();
  const [playing, hosting] = await Promise.all([
    client.from('event_artists').select(`artist_id, events (${EVENT_COLUMNS})`).in('artist_id', ids).eq('status', 'confirmed'),
    client.from('events').select(`${EVENT_COLUMNS}, host_id`).in('host_id', ids).eq('status', 'live').is('cancelled_at', null),
  ]);
  if (playing.error) throw playing.error;
  if (hosting.error) throw hosting.error;
  for (const event of hosting.data) shows.get(event.host_id)?.push({ ...event, hosting: true });
  for (const row of playing.data) {
    const list = shows.get(row.artist_id);
    if (list && row.events && !list.some((event) => event.id === row.events.id)) list.push({ ...row.events, hosting: false });
  }
  for (const [id, events] of shows) shows.set(id, upcomingShows(events.filter((event) => event.status === 'live' && !event.cancelled_at), now));
  return shows;
}

/** The artists this person follows. */
export async function followedArtistIds(userId) {
  const client = await getClient();
  const { data, error } = await client.from('follows').select('artist_id').eq('follower_id', userId);
  if (error) throw error;
  return data.map((row) => row.artist_id);
}

/** Shows that have not ended, soonest first. Pure, for tests. */
export function upcomingShows(events, now = Date.now()) {
  return events
    .filter((event) => event && Date.parse(event.ends_at ?? event.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

/** Artists confirmed for an event, by id. */
export async function eventLineup(eventId) {
  const client = await getClient();
  const { data, error } = await client.from('event_artists').select('artist_id').eq('event_id', eventId).eq('status', 'confirmed');
  if (error) throw error;
  return data.map((row) => row.artist_id);
}

/** Everyone invited to or playing at one of the Host's events. */
export async function hostLineup(eventId) {
  const client = await getClient();
  const { data, error } = await client.from('event_artists').select('artist_id, status').eq('event_id', eventId).order('created_at');
  if (error) throw error;
  return data;
}

export async function inviteArtist(eventId, artistId) {
  const client = await getClient();
  const { error } = await client.from('event_artists').insert({ event_id: eventId, artist_id: artistId, status: 'invited' });
  if (error && error.code !== '23505') throw error;
}

/** Take an artist off an event (the Host), or say no / step out (the artist). */
export async function removeArtist(eventId, artistId) {
  const client = await getClient();
  const { error } = await client.from('event_artists').delete().eq('event_id', eventId).eq('artist_id', artistId);
  if (error) throw error;
}

/** Invites waiting for this artist, with the event. */
export async function myInvites(artistId) {
  const client = await getClient();
  const { data, error } = await client.from('event_artists').select(`status, event_id, events (${EVENT_COLUMNS})`).eq('artist_id', artistId).order('created_at', { ascending: false });
  if (error) throw error;
  return data.filter((row) => row.events);
}

export async function acceptInvite(eventId, artistId) {
  const client = await getClient();
  const { error } = await client.from('event_artists').update({ status: 'confirmed' }).eq('event_id', eventId).eq('artist_id', artistId);
  if (error) throw error;
}

// ---------- artists without a plusespot account (033) ----------

/** The Host's invites for artists without an account, oldest first. */
export async function hostGuests(eventId) {
  const client = await getClient();
  const { data, error } = await client.from('event_guest_artists').select('id, name, status, emailed_at').eq('event_id', eventId).order('created_at');
  if (error) throw error;
  return data;
}

/**
 * Invite an artist without an account. Returns the private link's secret
 * (shown to the Host once). With an email address, plusespot also emails it
 * once email is set up.
 */
export async function inviteGuest(eventId, name, email = '') {
  const client = await getClient();
  const { data, error } = await client.rpc('invite_guest_artist', { p_event_id: eventId, p_name: name, p_email: email || null });
  if (error) throw error;
  return data[0].token;
}

export async function removeGuest(guestId) {
  const client = await getClient();
  const { error } = await client.from('event_guest_artists').delete().eq('id', guestId);
  if (error) throw error;
}

/** Names of artists without an account who confirmed for an event. */
export async function eventGuestNames(eventId) {
  const client = await getClient();
  const { data, error } = await client.from('event_guest_artists').select('name').eq('event_id', eventId).eq('status', 'confirmed').order('confirmed_at');
  if (error) throw error;
  return data.map((row) => row.name);
}

/** What an invite link shows; throws 'link_closed' once the event ended or was cancelled. */
export async function guestInvite(token) {
  const client = await getClient();
  const { data, error } = await client.rpc('guest_invite_details', { p_token: token });
  if (error) throw error;
  return data[0];
}

export async function answerGuestInvite(token, yes, name = null) {
  const client = await getClient();
  const { error } = await client.rpc('answer_guest_invite', { p_token: token, p_yes: yes, p_name: name });
  if (error) throw error;
}

/** The address an invite link opens. */
export function guestLink(token, base = `${window.location.origin}${window.location.pathname}`) {
  return `${base}#/play/${token}`;
}

/** A WhatsApp message carrying the invite. */
export function whatsappInvite(name, eventTitle, link) {
  const text = `Hi ${name}, you are invited to play at "${eventTitle}" on plusespot. Please confirm here (no account needed): ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// ---------- like counts (035): numbers only, for the artist and Admins ----------

/** Likes per song, for songs the caller made (an Admin: any). A Map of id → count. */
export async function likeCounts(trackIds) {
  if (trackIds.length === 0) return new Map();
  const client = await getClient();
  const { data, error } = await client.rpc('track_like_counts', { p_track_ids: trackIds });
  if (error) throw error;
  return new Map(data.map((row) => [row.track_id, Number(row.likes)]));
}

/** For Admins: the most liked live songs. */
export async function mostLiked(limit = 20) {
  const client = await getClient();
  const { data, error } = await client.rpc('most_liked_tracks', { p_limit: limit });
  if (error) throw error;
  return data.map((row) => ({ ...row, likes: Number(row.likes), plays: Number(row.plays) }));
}
