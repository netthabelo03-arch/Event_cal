// Cards for real tracks and artists, shared by Discover and artist pages.

import { clipUrl } from '../events/api.js';
import { genreName, genreTone } from './rules.js';
import { initials } from '../sample.js';
import { el, icon } from '../dom.js';

/**
 * A card for a real track: its clip stands where the picture goes.
 * @returns {Promise<{ node: HTMLElement, video: HTMLVideoElement }>}
 */
export async function trackCard(track) {
  const video = el('video', { class: 'card__art card__clip', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
  video.muted = true;
  video.src = await clipUrl(track.clip_path);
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
    el('span', { class: 'artist-chip__name', text: artist.name }),
  ]);
}

const PLAY_SMALL = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const NOTE = '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>';

/** One song in a Next up list: a coloured square, the title, "Artist · Genre" and a play button. Opens the song. */
export function queueRow(track) {
  const href = `#/track/${track.id}`;
  return el('li', { class: 'queue__row' }, [
    el('a', { href, class: 'queue__link' }, [
      el('span', { class: 'queue__art', 'aria-hidden': 'true', style: `background:${genreTone(track.genre)}` }, [icon(NOTE, 20)]),
      el('span', { class: 'queue__text' }, [
        el('span', { class: 'queue__title', text: track.title }),
        el('span', { class: 'queue__meta', text: `${track.artist_name || 'An artist'} · ${genreName(track.genre)}` }),
      ]),
    ]),
    el('a', { href, class: 'queue__play', 'aria-label': `Play ${track.title}` }, [icon(PLAY_SMALL, 16)]),
  ]);
}
