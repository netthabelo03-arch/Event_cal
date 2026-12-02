// The deck: the one song playing on the site. It lives outside the pages, so
// the music keeps going when the person moves between screens. The pages, the
// small player bar and the laptop's Now Playing panel all show the deck and
// drive it; none of them owns the sound.
//
// A song with an audio file plays that file while its short video loops
// silently as the picture. A song without one plays its video with sound,
// no longer than the clip limit.

import { audioUrl, recordPlay, listLiveTracks } from './api.js';
import { clipUrl } from '../events/api.js';
import { noteView } from '../events/discovery.js';
import { MAX_CLIP_SECONDS } from '../rules/clip.js';
import { notePlayed, playlistFor, noteRecent } from './rules.js';
import { guestTryPlay, askToSignIn } from '../gate.js';
import { recordListen } from './ticks.js';

const PLAYED_KEY = 'plusespot.played';
const RECENT_KEY = 'plusespot.recent';
const PLAYS_KEY = 'plusespot.plays';

let signedIn = false;

/** Told by the app on every screen whether someone is logged in. */
export function setSignedIn(yes) {
  const wasSignedIn = signedIn;
  signedIn = Boolean(yes);
  // Logging out stops the music and closes the player.
  if (wasSignedIn && !signedIn) stopDeck();
}

/** Whether someone is logged in (for the player bar). */
export function isSignedIn() {
  return signedIn;
}

const listeners = new Set();
let host = null;
let track = null;
let sound = null;
let videoSrc = '';
let queue = [];
let history = [];
let problem = '';
let token = 0;

function readJson(storage, key, fallback) {
  try {
    const value = JSON.parse(window[storage].getItem(key) ?? 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(storage, key, value) {
  try {
    window[storage].setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the site just remembers less; that is acceptable.
  }
}

/** Songs played on this device, newest first (for the quick picks on the music home). */
export function recentIds() {
  const ids = readJson('localStorage', RECENT_KEY, []);
  return Array.isArray(ids) ? ids : [];
}

function tell() {
  for (const listener of [...listeners]) listener();
}

/** Be told whenever the song, its state or its place changes. Returns a function that stops it. */
export function onDeck(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Like onDeck, but stops by itself once `node` has left the page. */
export function whileShown(node, listener) {
  const stop = onDeck(() => {
    if (!node.isConnected) {
      // Give a node that is about to be put on the page one turn to get there.
      setTimeout(() => { if (!node.isConnected) stop(); }, 0);
      return;
    }
    listener();
  });
  return stop;
}

function hostNode() {
  if (!host) {
    host = document.createElement('div');
    host.className = 'deck';
    host.hidden = true;
    document.body.append(host);
  }
  return host;
}

export function currentTrack() {
  return track;
}

export function upNext() {
  return queue;
}

export function hasPrevious() {
  return history.length > 0;
}

export function playing() {
  return Boolean(sound) && !sound.paused && !sound.ended;
}

export function deckProblem() {
  return problem;
}

function limit() {
  return track?.audio_path ? Infinity : MAX_CLIP_SECONDS;
}

/** { time, length } in seconds. */
export function position() {
  if (!sound || !track) return { time: 0, length: 0 };
  const known = Number.isFinite(sound.duration) && sound.duration > 0 ? sound.duration : (track.audio_path ? track.audio_seconds : track.clip_seconds) ?? 0;
  return { time: sound.currentTime || 0, length: Math.min(known, limit()) };
}

function countPlay(trackId) {
  const result = noteView(readJson('localStorage', PLAYS_KEY, {}), trackId, Date.now());
  writeJson('localStorage', PLAYS_KEY, result.seen);
  if (result.count) recordPlay(trackId).catch(() => {});
}

function stopSound() {
  if (!sound) return;
  sound.pause();
  sound.removeAttribute('src');
  sound.remove();
  sound = null;
}

function finished() {
  if (queue.length > 0) next();
  else if (sound) {
    sound.currentTime = 0;
    tell();
  }
}

/**
 * Play a song. Playing the song already on the deck just resumes it.
 * @param {object} song a track row
 * @param {{ queue?: object[] | null, viewerId?: string | null, autoplay?: boolean }} options
 *   queue: what plays after it, in order (worked out from the live songs if not given)
 */
export async function playTrack(song, { queue: given = null, viewerId = null, autoplay = true } = {}) {
  if (track && track.id === song.id && sound) {
    if (autoplay && sound.paused) sound.play().catch(tell);
    return;
  }
  // Signed out: three different songs, then log in to keep listening.
  if (!signedIn && !guestTryPlay(song.id)) {
    if (sound) sound.pause();
    askToSignIn('songs', `#/track/${song.id}`);
    return;
  }
  const mine = ++token;
  if (track) history = [track, ...history].slice(0, 20);
  stopSound();
  track = song;
  videoSrc = '';
  problem = '';
  queue = given ?? [];
  tell();

  const played = notePlayed(readJson('sessionStorage', PLAYED_KEY, []), song.id);
  writeJson('sessionStorage', PLAYED_KEY, played);
  writeJson('localStorage', RECENT_KEY, noteRecent(recentIds(), song.id));

  let soundSrc;
  try {
    videoSrc = await clipUrl(song.clip_path);
    soundSrc = song.audio_path ? await audioUrl(song.audio_path) : videoSrc;
  } catch {
    if (mine !== token) return;
    problem = 'This song could not be played. Check the connection and try again.';
    tell();
    return;
  }
  if (mine !== token) return;

  if (song.audio_path) {
    sound = document.createElement('audio');
    sound.preload = 'metadata';
  } else {
    sound = document.createElement('video');
    sound.playsInline = true;
    sound.setAttribute('playsinline', '');
    sound.className = 'deck__picture';
    sound.crossOrigin = 'anonymous';
  }
  sound.src = soundSrc;
  // Each handler belongs to this song's player; once the player is stopped or
  // replaced, its late events are ignored.
  const media = sound;
  const own = (handler) => () => { if (sound === media) handler(); };
  for (const name of ['play', 'pause', 'loadedmetadata']) media.addEventListener(name, own(tell));
  media.addEventListener('timeupdate', own(() => {
    // A song without audio never plays past the clip limit.
    if (media.currentTime >= limit()) finished();
    else tell();
  }));
  media.addEventListener('ended', own(finished));
  media.addEventListener('error', own(() => {
    problem = 'This song could not be played. Check the connection and try again.';
    tell();
  }));
  hostNode().append(sound);
  if (song.status === 'live' && song.artist_id !== viewerId) countPlay(song.id);
  // Logged in: counts toward the artist's monthly listeners (once a day, by the database).
  if (signedIn && song.status === 'live') recordListen(song.id).catch(() => {});
  if (autoplay) sound.play().catch(tell);
  tell();

  if (given === null) {
    try {
      const live = await listLiveTracks(50);
      if (mine === token) {
        queue = playlistFor(song, live, played);
        tell();
      }
    } catch {
      // No list: the song still plays, with nothing after it.
    }
  }
}

/** Play or pause. */
export function toggle() {
  if (!sound) return;
  problem = '';
  if (sound.paused) sound.play().catch(tell);
  else sound.pause();
}

/** Stop the song and close the player: nothing is playing afterwards. */
export function stopDeck() {
  token += 1;
  stopSound();
  track = null;
  queue = [];
  history = [];
  problem = '';
  tell();
}

/** The next song in the list. */
export function next() {
  if (queue.length === 0) return;
  const [first, ...rest] = queue;
  const before = track;
  playTrack(first, { queue: rest.length > 0 ? rest : null });
  followOnPage(before, first);
}

/** The song before this one, or the start of this one if it has played a while. */
export function previous() {
  if (sound && sound.currentTime > 3) {
    sound.currentTime = 0;
    return;
  }
  if (history.length === 0) return;
  const [last, ...older] = history;
  const before = track;
  const rest = [track, ...queue];
  history = older;
  track = null; // so playTrack does not put this song back on the history
  playTrack(last, { queue: rest });
  history = older;
  followOnPage(before, last);
}

/** Jump to a place in the song, 0 to 1. */
export function seek(fraction) {
  const { length } = position();
  if (sound && length > 0) sound.currentTime = Math.max(0, Math.min(1, fraction)) * length;
}

/** Someone looking at a song's page sees the new song when the deck moves on. */
function followOnPage(before, after) {
  if (before && window.location.hash === `#/track/${before.id}`) window.location.hash = `#/track/${after.id}`;
}

/**
 * The song's moving picture for a view. A song with audio gets its own silent,
 * looping copy of the video that moves while the music plays. A song without
 * audio has only one video, the one making the sound, so the view borrows it;
 * reclaim() takes it back before the page changes.
 */
export function pictureFor(className) {
  if (!track) return null;
  if (sound && sound.tagName === 'VIDEO') {
    sound.className = `deck__picture ${className}`;
    fitFrame(sound);
    return sound;
  }
  const video = document.createElement('video');
  video.className = className;
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  for (const name of ['muted', 'loop', 'playsinline']) video.setAttribute(name, '');
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.setAttribute('aria-hidden', 'true');
  fitFrame(video);
  // The video's address may still be on its way: take it when it comes.
  const forId = track.id;
  const keepTime = () => {
    if (!video.getAttribute('src') && videoSrc && track?.id === forId) video.src = videoSrc;
    if (playing()) video.play().catch(() => {});
    else video.pause();
  };
  whileShown(video, keepTime);
  setTimeout(keepTime, 0);
  return video;
}

/**
 * Whatever frame a video is put in takes the video's own shape (wide, square
 * or tall), so the whole video shows and nothing is cut off.
 */
function fitFrame(video) {
  const fit = () => {
    if (video.videoWidth > 0 && video.parentElement) video.parentElement.style.setProperty('--video-ratio', String(video.videoWidth / video.videoHeight));
  };
  video.addEventListener('loadedmetadata', fit);
  setTimeout(fit, 0);
}

/** Put a borrowed video back out of sight, so leaving a page does not stop the song. */
export function reclaim() {
  if (sound && sound.tagName === 'VIDEO' && sound.parentNode !== host) {
    sound.className = 'deck__picture';
    hostNode().append(sound);
  }
}

/** For tests: forget everything. */
export function resetDeck() {
  stopSound();
  track = null;
  queue = [];
  history = [];
  problem = '';
  token += 1;
  listeners.clear();
}
