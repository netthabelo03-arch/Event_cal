// What the deck looks like: the Now Playing page, the small player bar that
// follows the person around (a full player bar along the bottom on a laptop),
// and the Now Playing panel on the right of a wide laptop screen.

import { currentTrack, upNext, playing, position, toggle, next, previous, seek, hasPrevious, deckProblem, pictureFor, whileShown, playTrack, onDeck, stopDeck, isSignedIn } from './deck.js';
import { formatTime, genreName, genreTone } from './rules.js';
import { queueRow } from './cards.js';
import { attachBackdrop } from '../events/feed.js';
import { clipUrl } from '../events/api.js';
import { audioUrl } from './api.js';
import { recordClipWithSound, shareSeconds } from './shareclip.js';
import { likeButton, liveBanner, showCard } from './socialui.js';
import { addTicks } from './ticks.js';
import { el, icon } from '../dom.js';

const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const PAUSE = '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"></path>';
const NEXT = '<path d="M5 4l11 8-11 8z" fill="currentColor" stroke="none"></path><path d="M18 4v16" stroke-width="3"></path>';
const PREV = '<path d="M19 4L8 12l11 8z" fill="currentColor" stroke="none"></path><path d="M6 4v16" stroke-width="3"></path>';
const DOWN = '<path d="M6 9l6 6 6-6"></path>';
const SHARE = '<path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6"></path>';
const CLOSE = '<path d="M6 6l12 12M18 6L6 18"></path>';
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

/** The clip's file name: the song's title, letters and spaces only. */
export function clipFileName(title, extension = 'mp4') {
  return `${String(title).replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-') || 'plusespot'}.${extension}`;
}

/**
 * Share a song outside plusespot: only its short video, with sound, plus a
 * link back. The full song is never shared.
 *
 * Phones only start sound and open the share menu straight after a tap, so
 * each of those happens on its own tap:
 * - a song whose video has its own sound: Share (the video loads), then Share video;
 * - a song with a separate audio file: Share, then Make video with sound (the
 *   picture and the start of the song are recorded together, as long as the
 *   clip, at most 30 seconds), then Share video.
 * Where a browser cannot share files (most laptops), the last button saves the
 * video instead, to post it anywhere.
 */
function shareButton(track) {
  const url = `${window.location.origin}${window.location.pathname}#/track/${track.id}`;
  const text = `${track.title} by ${track.artist_name || 'an artist'} on plusespot`;
  const status = el('p', { class: 'share-sheet__status', role: 'status' });
  const send = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Getting ready…', disabled: '' });
  const copy = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Copy link' });
  const sheet = el('div', { class: 'share-sheet', hidden: '' }, [
    el('p', { class: 'share-sheet__title', text: 'Share the short video' }),
    el('div', { class: 'confirm-row' }, [send, copy]),
    status,
  ]);
  const needsSound = Boolean(track.audio_path);
  const seconds = shareSeconds(track.clip_seconds, track.audio_seconds);
  // 'idle' → 'loading' → 'record' (songs with an audio file) → 'recording' → 'ready'
  let step = 'idle';
  let sources = null;
  let file = null;
  let canShareFile = false;

  const say = (words) => { status.textContent = words; };
  const button = (words, enabled) => {
    send.textContent = words;
    send.disabled = !enabled;
  };
  const failed = (words) => {
    step = 'idle';
    button('Try again', true);
    say(words);
  };
  const ready = (blob) => {
    file = new File([blob], clipFileName(track.title, blob.type.includes('webm') ? 'webm' : 'mp4'), { type: blob.type || 'video/mp4' });
    canShareFile = Boolean(navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
    step = 'ready';
    button(canShareFile ? 'Share video' : 'Save video', true);
    say(needsSound ? `Your ${seconds}-second video with sound is ready.` : '');
  };

  function load() {
    step = 'loading';
    button('Getting ready…', false);
    say('');
    if (needsSound) {
      Promise.all([clipUrl(track.clip_path), audioUrl(track.audio_path)])
        .then(([videoSrc, audioSrc]) => {
          sources = { videoSrc, audioSrc };
          step = 'record';
          button('Make video with sound', true);
          say(`Makes a ${seconds}-second video of the song. It takes about ${seconds} seconds.`);
        })
        .catch(() => failed('The song could not be loaded. Check the connection and try again.'));
      return;
    }
    clipUrl(track.clip_path)
      .then((address) => fetch(address))
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`status ${response.status}`))))
      .then(ready)
      .catch(() => failed('The video could not be loaded. Check the connection and try again.'));
  }

  function record() {
    step = 'recording';
    button('Adding the sound…', false);
    say('Keep this page open.');
    // Straight from the tap: the recording starts the song's sound.
    recordClipWithSound({
      ...sources,
      seconds,
      onProgress: (left) => button(left > 0 ? `Adding the sound… ${left}s` : 'Finishing…', false),
    })
      .then(({ blob }) => ready(blob))
      .catch(() => failed('This browser could not make the video with sound. Try Copy link, or try in Chrome or Safari on your phone.'));
  }

  function shareOrSave() {
    if (canShareFile) {
      // Straight from the tap, with nothing awaited before it.
      navigator.share({ files: [file], title: track.title, text: `${text}: ${url}` })
        .then(() => say('Shared.'))
        .catch((error) => { if (error?.name !== 'AbortError') say('Sharing did not work on this device. Try Copy link.'); });
      return;
    }
    // No file sharing here (most laptops): save the video to post it anywhere.
    const address = URL.createObjectURL(file);
    const save = el('a', { href: address, download: file.name });
    document.body.append(save);
    save.click();
    save.remove();
    setTimeout(() => URL.revokeObjectURL(address), 10000);
    say(`Saved ${file.name}. Post it anywhere, with the link to plusespot.`);
  }

  send.addEventListener('click', () => {
    if (step === 'ready') shareOrSave();
    else if (step === 'record') record();
    else if (step === 'idle') load();
  });
  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(url).then(() => say('Link copied.'), () => say(url));
  });

  const toggle = iconButton(SHARE, 22, 'np-icon', `Share ${track.title}`, () => {
    sheet.hidden = !sheet.hidden;
    toggle.setAttribute('aria-expanded', String(!sheet.hidden));
    if (!sheet.hidden && step === 'idle') load();
  });
  toggle.setAttribute('aria-expanded', 'false');
  toggle.sheet = sheet;
  return toggle;
}

/**
 * The Now Playing page for the song on the deck: the video in its own shape on
 * a background coloured from it, the title, the controls, then tabs for what
 * plays next and about the song.
 * @param {object} track the song (already on the deck)
 * @param {{ extra?: HTMLElement[], about?: HTMLElement[], viewerId?: string | null, shows?: object[] }} parts
 *   more for the page, the About tab, who is looking (for the heart), and the artist's coming shows
 *   (the next one as a banner under the title, all of them in the Upcoming shows tab)
 */
export function nowPlayingPage(track, { extra = [], about = [], viewerId = null, shows = [] } = {}) {
  const artistName = track.artist_name || 'the artist';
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
  const share = shareButton(track);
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
    ...(shows.length > 0 ? [{ id: 'live', name: 'Upcoming shows', body: el('div', { class: 'stack' }, shows.slice(0, 5).map((event) => showCard(event, artistName))) }] : []),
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
      share,
    ]),
    share.sheet,
    frame,
    el('div', { class: 'np-headline' }, [
      el('div', { class: 'np-head' }, [
        el('h1', { class: 'np-title', text: track.title }),
        el('p', { class: 'np-by' }, [el('a', { href: `#/artist/${track.artist_id}`, 'data-artist-id': track.artist_id, text: track.artist_name || 'An artist' }), ` · ${genreName(track.genre)}`]),
      ]),
      ...[likeButton(viewerId, track)].filter(Boolean),
    ]),
    ...(shows.length > 0 ? [liveBanner(shows[0], artistName, shows.length - 1)] : []),
    progress(),
    controls({ big: true }),
    trouble,
    ...extra,
    el('div', { class: 'np-tabs', role: 'tablist', 'aria-label': 'More about this song' }, tabButtons),
    ...tabs.map((tab) => tab.body),
  );
  addTicks(page);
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
    iconButton(CLOSE, 20, 'mini__close', `Stop ${track.title} and close the player`, stopDeck),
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
      // Only for someone logged in with a song on (playing or paused).
      const show = Boolean(track) && isSignedIn() && !barHidden(bar.route);
      bar.hidden = !show;
      // The panel shows on wide laptops, beside every screen but the song's own page and the feed.
      const panelOn = show;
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
