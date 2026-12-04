// The music home: a greeting, genre buttons, quick picks (songs played on this
// device, then the most played), the newest song in a big card, the artists,
// and the new music. On a phone new music is a list; on a laptop, square cards.
// Choosing a genre narrows everything below the quick picks to that genre.

import { GENRES, genreName, greeting, quickPicks, artistsFrom } from './rules.js';
import { recentIds } from './deck.js';
import { playNow, songTile } from './nowplaying.js';
import { queueRow, artistCard, songSquare } from './cards.js';
import { el, icon, slidingPills } from '../dom.js';
import { likedSongs, showsFor, followedArtistIds } from './social.js';
import { showCard } from './socialui.js';
import { addTicks } from './ticks.js';

const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const HEART = '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z" fill="currentColor"></path>';

/** The genre buttons: All, then every genre that has a song, the most common first. */
export function genreChoices(tracks) {
  const counts = new Map();
  for (const track of tracks) counts.set(track.genre, (counts.get(track.genre) ?? 0) + 1);
  const present = GENRES.filter((genre) => counts.has(genre.id)).sort((a, b) => counts.get(b.id) - counts.get(a.id));
  return [{ id: 'all', name: 'All' }, ...present];
}

function quickTile(track, tracks, viewerId) {
  const button = el('button', { type: 'button', class: 'quick__tile', 'aria-label': `Play ${track.title}` }, [
    songTile(track, 52),
    el('span', { class: 'quick__title', text: track.title }),
  ]);
  button.addEventListener('click', () => playNow(track, tracks, viewerId));
  return button;
}

function heroCard(track, tracks, viewerId) {
  const play = el('button', { type: 'button', class: 'music-hero__play', 'aria-label': `Play ${track.title}` }, [icon(PLAY, 24)]);
  play.addEventListener('click', () => playNow(track, tracks, viewerId));
  return el('div', { class: 'music-hero' }, [
    el('p', { class: 'music-hero__label', text: 'New this week' }),
    el('a', { href: `#/track/${track.id}`, class: 'music-hero__title', text: track.title }),
    el('p', { class: 'music-hero__meta', text: `${track.artist_name || 'An artist'} · ${genreName(track.genre)}` }),
    play,
  ]);
}

/**
 * @param {object[]} tracks live songs, newest first
 * @param {{ viewerId?: string | null, now?: Date }} options
 * @returns {HTMLElement[]}
 */
export function musicHome(tracks, { viewerId = null, now = new Date() } = {}) {
  const picks = quickPicks(tracks, recentIds());
  const body = el('div', { class: 'music-home__body' });

  function show(genre) {
    const chosen = genre === 'all' ? tracks : tracks.filter((track) => track.genre === genre);
    const parts = [];
    if (chosen.length > 0) parts.push(heroCard(chosen[0], chosen, viewerId));
    const artists = artistsFrom(chosen).slice(0, 12);
    if (artists.length > 0) {
      const row = el('section', { class: 'section' }, [el('h2', { class: 'section__title', text: 'Artists' }), el('div', { class: 'row' }, artists.map(artistCard))]);
      addTicks(row);
      parts.push(row);
    }
    parts.push(el('section', { class: 'queue music-home__new', 'aria-label': 'New music' }, [
      el('h2', { class: 'section__title', text: 'New music' }),
      el('ol', { class: 'queue__list music-home__list' }, chosen.map((track) => queueRow(track, { onPlay: () => playNow(track, chosen, viewerId) }))),
      el('div', { class: 'music-home__squares' }, chosen.map((track) => songSquare(track, () => playNow(track, chosen, viewerId)))),
    ]));
    body.replaceChildren(...parts);
  }
  show('all');

  // Liked songs: one tile that plays them all, newest like first. Filled in once loaded.
  const quick = el('div', { class: 'quick', role: 'group', 'aria-label': 'Quick picks' }, picks.map((track) => quickTile(track, picks, viewerId)));
  if (viewerId) {
    likedSongs(viewerId).then((liked) => {
      if (liked.length === 0) return;
      const tile = el('button', { type: 'button', class: 'quick__tile quick__tile--liked', 'aria-label': `Play your ${liked.length} liked songs` }, [
        el('span', { class: 'np-tile quick__heart', 'aria-hidden': 'true', style: 'width:52px;height:52px' }, [icon(HEART, 22)]),
        el('span', { class: 'quick__title', text: 'Liked songs' }),
      ]);
      tile.addEventListener('click', () => playNow(liked[0], liked, viewerId));
      quick.append(tile);
      quick.hidden = false;
    }).catch(() => {});
  }
  quick.hidden = picks.length < 2;

  // Upcoming shows from artists this person follows or has played (signed out:
  // the artists on the page), the way Apple Music's home shows concerts.
  const upcoming = el('section', { class: 'section upcoming-shows', 'aria-label': 'Upcoming shows' });
  upcoming.hidden = true;
  (async () => {
    const byId = new Map(tracks.map((track) => [track.artist_id, track.artist_name || 'the artist']));
    const recentArtists = recentIds().map((id) => tracks.find((track) => track.id === id)?.artist_id).filter(Boolean);
    const followed = viewerId ? await followedArtistIds(viewerId).catch(() => []) : [];
    const wanted = [...new Set([...followed, ...recentArtists, ...(viewerId ? [] : [...byId.keys()])])].slice(0, 12);
    if (wanted.length === 0) return;
    const shows = await showsFor(wanted);
    const seen = new Set();
    const list = [];
    for (const [artistId, events] of shows) {
      for (const event of events) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        list.push({ event, name: byId.get(artistId) ?? 'An artist' });
      }
    }
    list.sort((a, b) => Date.parse(a.event.starts_at) - Date.parse(b.event.starts_at));
    if (list.length === 0) return;
    upcoming.replaceChildren(
      el('h2', { class: 'section__title', text: 'Upcoming shows' }),
      el('div', { class: 'upcoming-shows__row' }, list.slice(0, 8).map(({ event, name }) => showCard(event, name))),
    );
    upcoming.hidden = false;
  })().catch(() => {});

  return [
    el('div', { class: 'music-home__head' }, [
      el('h2', { class: 'music-home__title', text: 'Music' }),
      el('p', { class: 'music-home__hello', text: greeting(now.getHours()) }),
    ]),
    slidingPills('Genre', genreChoices(tracks), 'all', show),
    quick,
    upcoming,
    body,
  ];
}

