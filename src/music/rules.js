// Rules for artists' music, kept apart from the screens so they can be tested.

import { checkClip } from '../events/rules.js';

/** Longest track audio an artist may upload, in seconds (10 minutes). The database enforces the same. */
export const MAX_AUDIO_SECONDS = 600;

/** Largest audio file, in bytes (20 MB). The storage bucket enforces the same. */
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

/** Audio files an artist can upload, and the ending each is saved with. */
export const AUDIO_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac' };

/**
 * Check the chosen audio file. The audio is optional, so no file is fine.
 * @param {{ type: string, size: number } | null} file
 * @param {number | null} seconds the audio's length, or null if it could not be read
 */
export function checkAudio(file, seconds) {
  if (!file) return null;
  if (!Object.hasOwn(AUDIO_TYPES, file.type)) return 'Use an MP3 or M4A audio file.';
  if (file.size > MAX_AUDIO_BYTES) return 'That file is larger than 20 MB. Choose a smaller file.';
  if (seconds === null) return 'That audio file could not be read. Try another file.';
  if (!(seconds > 0)) return 'That audio file could not be read. Try another file.';
  if (seconds > MAX_AUDIO_SECONDS) return 'The track is longer than 10 minutes. Choose a shorter one.';
  return null;
}

/** The storage path for new audio: the artist's own folder, a fresh name, the right ending. */
export function audioPath(userId, fileType, uniqueId) {
  return `${userId}/${uniqueId}.${AUDIO_TYPES[fileType]}`;
}

/** "3:07" for a number of seconds. */
export function formatTime(seconds) {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Genres an artist can choose. The database accepts exactly these ids. */
export const GENRES = [
  { id: 'amapiano', name: 'Amapiano' },
  { id: 'hiphop', name: 'Hip hop' },
  { id: 'afrobeats', name: 'Afrobeats' },
  { id: 'house', name: 'House' },
  { id: 'gospel', name: 'Gospel' },
  { id: 'rnb', name: 'R&B' },
  { id: 'other', name: 'Other' },
];

export function genreName(id) {
  return GENRES.find((genre) => genre.id === id)?.name ?? 'Music';
}

export function checkTrackTitle(value) {
  const length = String(value ?? '').trim().length;
  if (length === 0) return 'Enter the name of the track.';
  if (length < 2) return 'The name is too short.';
  if (length > 80) return 'Keep the name to 80 characters or fewer.';
  return null;
}

export function checkGenre(value) {
  return GENRES.some((genre) => genre.id === value) ? null : 'Choose a genre.';
}

export function checkAbout(value) {
  return String(value ?? '').trim().length > 500 ? 'Keep this to 500 characters or fewer.' : null;
}

/**
 * Check everything on the "Post your music" form.
 * @param {{ clipOptional?: boolean }} [options] clipOptional: no new clip is needed (editing)
 * @returns {{ ok: boolean, errors: { clip?: string, title?: string, genre?: string, about?: string, audio?: string } }}
 */
export function checkTrack({ title, genre, about, clipFile, clipSeconds, audioFile, audioSeconds }, { clipOptional = false } = {}) {
  const errors = {};
  // When editing a track that was not approved, the artist may keep the clip it has.
  const clip = clipOptional && !clipFile ? null : checkClip(clipFile ?? null, clipSeconds ?? null);
  if (clip) errors.clip = clip.replace('of your event', 'of your music');
  const titleError = checkTrackTitle(title);
  if (titleError) errors.title = titleError;
  const genreError = checkGenre(genre);
  if (genreError) errors.genre = genreError;
  const aboutError = checkAbout(about);
  if (aboutError) errors.about = aboutError;
  const audioError = checkAudio(audioFile ?? null, audioSeconds ?? null);
  if (audioError) errors.audio = audioError;
  return { ok: Object.keys(errors).length === 0, errors };
}

/** "1 play", "12 plays" */
export function playsLabel(count) {
  const plays = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${plays} ${plays === 1 ? 'play' : 'plays'}`;
}

/**
 * The artists behind a list of tracks, most tracks first.
 * @returns {{ id: string, name: string, count: number }[]}
 */
export function artistsFrom(tracks) {
  const byId = new Map();
  for (const track of tracks) {
    const artist = byId.get(track.artist_id) ?? { id: track.artist_id, name: '', count: 0 };
    artist.count += 1;
    if (!artist.name && track.artist_name) artist.name = track.artist_name;
    byId.set(track.artist_id, artist);
  }
  return [...byId.values()].map((artist) => ({ ...artist, name: artist.name || 'An artist' })).sort((a, b) => b.count - a.count);
}

/**
 * What plays after a track ends: another track by the same artist first, then
 * one in the same genre, then the newest of the rest. Tracks already played in
 * this visit are passed over until everything has been played once.
 * @param {{ id: string, artist_id: string, genre: string }} current
 * @param {{ id: string, artist_id: string, genre: string }[]} tracks live tracks, newest first
 * @param {string[]} playedIds ids already played in this visit
 * @returns the next track, or null if there is no other track
 */
export function nextTrack(current, tracks, playedIds = []) {
  const others = tracks.filter((track) => track.id !== current.id);
  if (others.length === 0) return null;
  const played = new Set(playedIds);
  const fresh = others.filter((track) => !played.has(track.id));
  const pool = fresh.length > 0 ? fresh : others;
  const rank = (track) => (track.artist_id === current.artist_id ? 0 : track.genre === current.genre ? 1 : 2);
  // A stable sort keeps "newest first" inside each group.
  return [...pool].sort((a, b) => rank(a) - rank(b))[0];
}

/** Add a track to the list of those played in this visit (newest last, at most 100). */
export function notePlayed(playedIds, trackId) {
  return [...playedIds.filter((id) => id !== trackId), trackId].slice(-100);
}

/**
 * The songs that follow one, in order: unplayed ones first; within each, the
 * same artist, then the same genre, then the newest of the rest (the order
 * tracks arrive in). The first one is what nextTrack picks.
 */
export function playlistFor(current, tracks, playedIds = [], limit = 10) {
  const others = tracks.filter((track) => track.id !== current.id);
  const played = new Set(playedIds);
  const rank = (track) => (track.artist_id === current.artist_id ? 0 : track.genre === current.genre ? 1 : 2);
  const byRank = (list) => [...list].sort((a, b) => rank(a) - rank(b));
  return [...byRank(others.filter((track) => !played.has(track.id))), ...byRank(others.filter((track) => played.has(track.id)))].slice(0, limit);
}

/** A colour for a song's square in a list, by genre. */
export function genreTone(genre) {
  const tones = { amapiano: '#1e3a5f', hiphop: '#4a2f1d', afrobeats: '#3b2a52', house: '#14532d', gospel: '#5b4a14', rnb: '#581c3a', other: '#3f3f46' };
  return tones[genre] ?? tones.other;
}

/** The songs played on this device, newest first, at most 12, each once. */
export function noteRecent(ids, trackId, keep = 12) {
  return [trackId, ...ids.filter((id) => id !== trackId)].slice(0, keep);
}

/** "Good morning", "Good afternoon" or "Good evening", by the hour. */
export function greeting(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The quick picks on the music home: songs played on this device first (newest
 * first), then the most played of the rest, six in all.
 */
export function quickPicks(tracks, recent, count = 6) {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const mine = recent.map((id) => byId.get(id)).filter(Boolean);
  const taken = new Set(mine.map((track) => track.id));
  const popular = [...tracks].filter((track) => !taken.has(track.id)).sort((a, b) => (b.play_count ?? 0) - (a.play_count ?? 0));
  return [...mine, ...popular].slice(0, count);
}

/** An artist's songs, most played first. */
export function popularFirst(tracks) {
  return [...tracks].sort((a, b) => (b.play_count ?? 0) - (a.play_count ?? 0));
}

/** The genre an artist makes most, from their songs. */
export function mainGenre(tracks) {
  const counts = new Map();
  for (const track of tracks) counts.set(track.genre, (counts.get(track.genre) ?? 0) + 1);
  let best = null;
  for (const [genre, count] of counts) if (best === null || count > counts.get(best)) best = genre;
  return best;
}

/** "1 like", "12 likes". */
export function likesLabel(count) {
  const n = Number(count) || 0;
  return `${n.toLocaleString('en-ZA')} ${n === 1 ? 'like' : 'likes'}`;
}
