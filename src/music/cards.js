// Cards for real tracks and artists, shared by Discover and artist pages.

import { lazyVideo } from '../media/lazy.js';
import { clipUrl } from '../events/api.js';
import { genreName, genreTone } from './rules.js';
import { initials } from '../sample.js';
import { el, icon } from '../dom.js';
import { frameClip } from '../media/frame.js';

/**
 * A card for a real track: its clip stands where the picture goes.
 * @returns {Promise<{ node: HTMLElement, video: HTMLVideoElement }>}
 */
export async function trackCard(track) {
  const video = el('video', { class: 'card__art card__clip', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
  video.muted = true;
  lazyVideo(video, await clipUrl(track.clip_path));
  frameClip(video, track.clip_path);
  const node = el('a', { class: 'card card--event', href: `#/track/${track.id}` }, [
    video,
    el('span', { class: 'card__title', text: track.title }),
    el('span', { class: 'card__meta', text: `${track.artist_name || 'An artist'} · ${genreName(track.genre)}` }),
  ]);
  return { node, video };
}

/** A card for a real artist, from artistsFrom(). */
/** An artist in the Artists row: a round profile picture with the name underneath. */
export function artistCard(artist) {
  return el('a', { class: 'artist-chip', href: `#/artist/${artist.id}` }, [
    el('span', { class: 'artist-chip__photo', 'aria-hidden': 'true', text: initials(artist.name) || 'A' }),
    el('span', { class: 'artist-chip__name', 'data-artist-id': artist.id, text: artist.name }),
  ]);
}

const PLAY_SMALL = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const NOTE = '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>';

/**
 * One song in a list: a coloured square, the title, "Artist · Genre" (or other
 * words) and a round play button. The row opens the song's page; with onPlay
 * the button plays the song where the person is.
 * @param {object} track
 * @param {{ onPlay?: () => void, number?: number, meta?: string }} options
 */
export function queueRow(track, { onPlay = null, number = null, meta = null } = {}) {
  const href = `#/track/${track.id}`;
  const play = onPlay
    ? el('button', { type: 'button', class: 'queue__play', 'aria-label': `Play ${track.title}` }, [icon(PLAY_SMALL, 16)])
    : el('a', { href, class: 'queue__play', 'aria-label': `Play ${track.title}` }, [icon(PLAY_SMALL, 16)]);
  if (onPlay) play.addEventListener('click', onPlay);
  return el('li', { class: 'queue__row' }, [
    ...(number === null ? [] : [el('span', { class: 'queue__number', text: String(number) })]),
    el('a', { href, class: 'queue__link' }, [
      el('span', { class: 'queue__art', 'aria-hidden': 'true', style: `background:${genreTone(track.genre)}` }, [icon(NOTE, 20)]),
      el('span', { class: 'queue__text' }, [
        el('span', { class: 'queue__title', text: track.title }),
        el('span', { class: 'queue__meta', text: meta ?? `${track.artist_name || 'An artist'} · ${genreName(track.genre)}` }),
      ]),
    ]),
    play,
  ]);
}

/** A square card for a song on a laptop's music home: its colour, a play button, title and artist. */
export function songSquare(track, onPlay) {
  const play = el('button', { type: 'button', class: 'song-square__play', 'aria-label': `Play ${track.title}` }, [icon(PLAY_SMALL, 16)]);
  play.addEventListener('click', onPlay);
  return el('div', { class: 'song-square' }, [
    el('div', { class: 'song-square__art', style: `background:${genreTone(track.genre)}` }, [icon(NOTE, 32), play]),
    el('a', { href: `#/track/${track.id}`, class: 'song-square__title', text: track.title }),
    el('span', { class: 'song-square__meta', text: `${track.artist_name || 'An artist'} · ${genreName(track.genre)}` }),
  ]);
}
