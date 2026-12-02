// What the deck looks like: the Now Playing page, the small player bar that
// follows the person around (a full player bar along the bottom on a laptop),
// and the Now Playing panel on the right of a wide laptop screen.

import { currentTrack, upNext, playing, position, toggle, next, previous, seek, hasPrevious, deckProblem, pictureFor, whileShown, playTrack, onDeck } from './deck.js';
import { formatTime, genreName, genreTone } from './rules.js';
import { queueRow } from './cards.js';
import { attachBackdrop } from '../events/feed.js';
import { clipUrl } from '../events/api.js';
import { likeButton } from './socialui.js';
import { el, icon } from '../dom.js';

const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const PAUSE = '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"></path>';
const NEXT = '<path d="M5 4l11 8-11 8z" fill="currentColor" stroke="none"></path><path d="M18 4v16" stroke-width="3"></path>';
const PREV = '<path d="M19 4L8 12l11 8z" fill="currentColor" stroke="none"></path><path d="M6 4v16" stroke-width="3"></path>';
const DOWN = '<path d="M6 9l6 6 6-6"></path>';
const SHARE = '<path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6"></path>';
const NOTE = '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>';

function iconButton(svg, size, className, label, onClick) {
  const button = el('button', { type: 'button', class: className, 'aria-label': label }, [icon(svg, size)]);
  button.addEventListener('click', onClick);
  return button;
}

/** Previous, play/pause and next, kept in step with the deck. */
function controls({ big = false } = {}) {
  const play = iconButton(PLAY, big ? 30 : 20, `np-play${big ? ' np-play--big' : ''}`, 'Play', toggle);
  const back = iconButton(PREV, big ? 26 : 18, 'np-skip', 'Previous song', previous);
  const skip = iconButton(NEXT, big ? 26 : 18, 'np-skip', 'Next song', next);
  const node = el('div', { class: 'np-controls' }, [back, play, skip]);
  const show = () => {
    const on = playing();
    play.replaceChildren(icon(on ? PAUSE : PLAY, big ? 30 : 20));
    play.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${currentTrack()?.title ?? ''}`.trim());
    skip.disabled = upNext().length === 0;
    back.disabled = !hasPrevious() && position().time <= 3;
  };
  whileShown(node, show);
  show();
  return node;
}

/** Time gone, a bar to drag, and the song's length. */
function progress() {
  const bar = el('input', { type: 'range', class: 'np-bar', min: '0', max: '1000', value: '0', step: '1', 'aria-label': 'Position in the song' });
  const now = el('span', { class: 'np-time', text: '0:00' });
  const total = el('span', { class: 'np-time', text: '' });
  bar.addEventListener('input', () => seek(Number(bar.value) / 1000));
  const node = el('div', { class: 'np-progress' }, [now, bar, total]);
  const show = () => {
    const { time, length } = position();
    now.textContent = formatTime(time);
    total.textContent = length > 0 ? formatTime(length) : '';
    if (length > 0 && !bar.matches?.(':active')) bar.value = String(Math.round((time / length) * 1000));
    bar.style.setProperty('--np-done', `${length > 0 ? (time / length) * 100 : 0}%`);
  };
  whileShown(node, show);
  show();
  return node;
}

/** A coloured square standing for a song in small places. */
function songTile(track, size = 44) {
  return el('span', { class: 'np-tile', 'aria-hidden': 'true', style: `width:${size}px;height:${size}px;background:${genreTone(track.genre)}` }, [icon(NOTE, Math.round(size * 0.4))]);
}

function upNextList() {
  const list = el('ol', { class: 'queue__list' });
  const empty = el('p', { class: 'event-row__meta', text: 'Nothing else to play yet.' });
  const node = el('div', { class: 'np-queue' }, [list, empty]);
  let shownFor = '';
  const show = () => {
    const songs = upNext();
    const key = songs.map((song) => song.id).join();
    if (key === shownFor) return;
    shownFor = key;
    list.replaceChildren(...songs.map((song) => queueRow(song, { onPlay: () => playNow(song, songs) })));
    empty.hidden = songs.length > 0;
  };
  whileShown(node, show);
  show();
  return node;
}

/** Play a song from a list: the songs after it in that list play next. */
export function playNow(song, list, viewerId = null) {
  const at = list.findIndex((item) => item.id === song.id);
  const rest = at >= 0 ? list.slice(at + 1) : null;
  playTrack(song, { queue: rest && rest.length > 0 ? rest : null, viewerId });
}

/**
 * Share a song outside plusespot: only its short video clip (on phones that
 * can share files) and a link back to plusespot. The full song is never shared.
 */
function shareButton(track) {
  return iconButton(SHARE, 22, 'np-icon', `Share ${track.title}`, async () => {
    const url = `${window.location.origin}${window.location.pathname}#/track/${track.id}`;
    const text = `${track.title} by ${track.artist_name || 'an artist'} on plusespot`;
    try {
      if (navigator.share && navigator.canShare) {
        const clip = await fetch(await clipUrl(track.clip_path)).then((response) => (response.ok ? response.blob() : null)).catch(() => null);
        const file = clip ? new File([clip], `${track.title.replace(/[^\w ]+/g, '').trim() || 'plusespot'}.mp4`, { type: clip.type || 'video/mp4' }) : null;
        if (file && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: track.title, text: `${text}: ${url}` });
          return;
        }
      }
      if (navigator.share) await navigator.share({ title: track.title, text, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      // The person closed the share sheet; nothing to do.
    }
  });
}

/**
 * The Now Playing page for the song on the deck: the video in its own shape on
 * a background coloured from it, the title, the controls, then tabs for what
 * plays next and about the song.
 * @param {object} track the song (already on the deck)
 * @param {{ extra?: HTMLElement[], about?: HTMLElement[], viewerId?: string | null, live?: HTMLElement[] }} parts
 *   more for the page, the About tab, who is looking (for the heart), and the artist's coming shows
 */
export function nowPlayingPage(track, { extra = [], about = [], viewerId = null, live = [] } = {}) {
  const picture = pictureFor('np-picture__video');
  const backdrop = el('canvas', { class: 'np-wash', width: '36', height: '64', 'aria-hidden': 'true' });
  const frame = el('div', { class: 'np-picture' }, picture ? [picture] : []);
  if (picture) {
    const shape = () => {
      if (picture.videoWidth > 0) frame.style.setProperty('--video-ratio', String(picture.videoWidth / picture.videoHeight));
    };
    picture.addEventListener('loadedmetadata', shape);
    shape();
  }
  const page = el('div', { class: 'np' }, []);
  if (picture) attachBackdrop(picture, backdrop, { colourTarget: page });

  const trouble = el('p', { class: 'field__error', role: 'alert' });
  const showTrouble = () => {
    trouble.textContent = deckProblem();
    trouble.hidden = !deckProblem();
  };
  whileShown(trouble, showTrouble);
  showTrouble();

  const tabs = [
    { id: 'next', name: 'Up next', body: upNextList() },
    ...(live.length > 0 ? [{ id: 'live', name: `${track.artist_name || 'Artist'} live`, body: el('div', { class: 'stack' }, live) }] : []),
    { id: 'about', name: 'About', body: el('div', { class: 'stack' }, about) },
  ];
  const tabButtons = tabs.map((tab, index) => {
    const button = el('button', { type: 'button', class: 'np-tab', role: 'tab', 'aria-selected': String(index === 0), text: tab.name });
    button.addEventListener('click', () => {
      tabs.forEach((other, i) => {
        tabButtons[i].setAttribute('aria-selected', String(other === tab));
        other.body.hidden = other !== tab;
      });
    });
    return button;
  });
  tabs.slice(1).forEach((tab) => { tab.body.hidden = true; });

  page.append(
    backdrop,
    el('div', { class: 'np-top' }, [
      el('a', { href: '#/music', class: 'np-icon', 'aria-label': 'Back to music' }, [icon(DOWN, 24)]),
      el('p', { class: 'np-from', text: `Playing from ${track.artist_name || 'an artist'}` }),
      shareButton(track),
    ]),
    frame,
    el('div', { class: 'np-headline' }, [
      el('div', { class: 'np-head' }, [
        el('h1', { class: 'np-title', text: track.title }),
        el('p', { class: 'np-by' }, [el('a', { href: `#/artist/${track.artist_id}`, text: track.artist_name || 'An artist' }), ` · ${genreName(track.genre)}`]),
      ]),
      ...[likeButton(viewerId, track)].filter(Boolean),
    ]),
    progress(),
    controls({ big: true }),
    trouble,
    ...extra,
    el('div', { class: 'np-tabs', role: 'tablist', 'aria-label': 'More about this song' }, tabButtons),
    ...tabs.map((tab) => tab.body),
  );
  return page;
}

let bar = null;
let panel = null;

/** Screens with no player bar: the feed (its own sound), the door scanners, and the song's own page. */
function barHidden(route) {
  return ['feed', 'door', 'scan', 'play'].includes(route?.screen) || (route?.screen === 'detail' && route.kind === 'track');
}

function fillBar() {
  const track = currentTrack();
  if (!track) return;
  bar.replaceChildren(
    el('a', { href: `#/track/${track.id}`, class: 'mini__song', 'aria-label': `Open ${track.title}` }, [
      songTile(track, 40),
      el('span', { class: 'mini__text' }, [
        el('span', { class: 'mini__title', text: track.title }),
        el('span', { class: 'mini__by', text: track.artist_name || 'An artist' }),
      ]),
    ]),
    controls(),
    progress(),
  );
}

function fillPanel() {
  const track = currentTrack();
  if (!track) return;
  // A song with audio gets its own silent copy of the video here; a song whose
  // video makes the sound keeps it for the song's page and shows a square here.
  const picture = track.audio_path ? pictureFor('np-panel__video') : songTile(track, 120);
  panel.replaceChildren(
    el('p', { class: 'np-from', text: 'Now playing' }),
    el('a', { href: `#/track/${track.id}`, class: 'np-panel__picture', 'aria-label': `Open ${track.title}` }, picture ? [picture] : []),
    el('div', { class: 'np-head' }, [
      el('p', { class: 'np-panel__title', text: track.title }),
      el('p', { class: 'np-by' }, [el('a', { href: `#/artist/${track.artist_id}`, text: track.artist_name || 'An artist' }), ` · ${genreName(track.genre)}`]),
    ]),
    el('h2', { class: 'np-panel__heading', text: 'Up next' }),
    upNextList(),
  );
}

/**
 * Put the player bar and the laptop panel on the page once, then keep them in
 * step with the deck and the screen. Called on every screen change.
 */
export function updatePlayerBar(route) {
  if (!bar) {
    bar = el('div', { class: 'mini', role: 'region', 'aria-label': 'Player' });
    panel = el('aside', { class: 'np-panel', 'aria-label': 'Now playing' });
    document.body.append(panel, bar);
    let shownId = null;
    let panelId = null;
    const refresh = () => {
      const track = currentTrack();
      const id = track?.id ?? null;
      if (id !== shownId) {
        shownId = id;
        fillBar();
      }
      bar.hidden = !track || barHidden(bar.route);
      // The panel shows on wide laptops, beside every screen but the song's own page and the feed.
      const panelOn = Boolean(track) && !barHidden(bar.route);
      if (panelOn && id !== panelId) {
        panelId = id;
        fillPanel();
      }
      if (!panelOn) panelId = null;
      panel.hidden = !panelOn;
      document.body.classList.toggle('has-player', !bar.hidden);
    };
    bar.refresh = refresh;
    onDeck(refresh);
  }
  bar.route = route;
  bar.refresh();
}

export { songTile };
