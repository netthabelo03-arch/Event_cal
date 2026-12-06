// The feed: one short video at a time, in two sections side by side.
// Events: live events with a video. Music: artists' live songs. Swipe up for
// the next one, sideways (or the words at the top) for the other section.
//
// The look (4 Dec 2026) follows what short-video apps settled on: the video
// fills the screen, a short rail of round buttons sits on its right (Like,
// Remind, Share, Sound), the words and one clear button sit over its lower
// part, and a thin line shows how far the preview has played. On a laptop the
// video is a tall column in the middle over a blurred copy of itself, with the
// rail beside it and a panel for tickets and what is up next.
//
// Open to everyone; liking, reminders and following ask a signed-out person
// to log in first.

import { lazyVideo, loadNow } from '../media/lazy.js';
import { guestTryPlay, askToSignIn } from '../gate.js';
import { listLiveEvents, clipUrl } from '../events/api.js';
import { listLiveTracks, audioUrl } from '../music/api.js';
import { formatWhenRange, ticketsOnSale, CATEGORIES } from '../events/rules.js';
import { genreName, playsLabel } from '../music/rules.js';
import { startFeed, attachBackdrop } from '../events/feed.js';
import { SECTIONS, sectionIndex, sectionAt, sectionHash, trackSound } from '../events/sections.js';
import { priceBadge, salesLine, dayVenue } from '../events/bits.js';
import { likedEventIds, eventLikeCounts, likeState, shortCount, HEART_ICON } from '../events/likes.js';
import { reminderIds, addReminder, removeReminder } from '../reminders/api.js';
import { dateTile, countdownLabel } from '../reminders/grid.js';
import { like, unlike } from '../music/social.js';
import { myLikes, followButton } from '../music/socialui.js';
import { formatRand } from '../tickets/rules.js';
import { goToTickets } from '../gotickets.js';
import { FEED_SECONDS } from '../rules/clip.js';
import { initials } from '../sample.js';
import { hashFor } from '../router.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon } from '../dom.js';
import { frameClip } from '../media/frame.js';

const BACK = '<path d="m15 18-6-6 6-6"></path>';
const SEARCH = '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>';
const BELL = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path>';
const BELL_ON = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" fill="currentColor"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path>';
const SHARE = '<path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6"></path>';
const TICK = '<path d="M20 6 9 17l-5-5"></path>';
const SOUND_ON = '<path d="M11 5 6 9H2v6h4l5 4z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"></path>';
const SOUND_OFF = '<path d="M11 5 6 9H2v6h4l5 4z"></path><path d="m16 9 6 6M22 9l-6 6"></path>';
const TICKET = '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"></path><path d="M13 5v2M13 11v2M13 17v2"></path>';
const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const UP = '<path d="m18 15-6-6-6 6"></path>';
const DOWN = '<path d="m6 9 6 6 6-6"></path>';

/** A round button on the rail, with a word (or a number) under it. */
function railButton(svg, label, text) {
  const round = el('span', { class: 'fx-rail__round' }, [icon(svg, 22)]);
  const word = el('span', { class: 'fx-rail__word', text });
  const button = el('button', { type: 'button', class: 'fx-rail__button', 'aria-label': label }, [round, word]);
  button.draw = (nextSvg, nextLabel, nextText, on = false) => {
    round.replaceChildren(icon(nextSvg, 22));
    word.textContent = nextText;
    button.setAttribute('aria-label', nextLabel);
    button.classList.toggle('is-on', on);
  };
  return button;
}

/** Share: the phone's share sheet, or the link copied. */
function shareButton(title, hash) {
  const button = railButton(SHARE, `Share ${title}`, 'Share');
  button.addEventListener('click', async () => {
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        button.draw(TICK, 'Link copied', 'Copied');
        setTimeout(() => button.draw(SHARE, `Share ${title}`, 'Share'), 2000);
      }
    } catch {
      // The share sheet was closed.
    }
  });
  return button;
}

/** "Mon 14 Dec" tile beside the times and the place. */
function whenRow(event) {
  const tile = dateTile(event.starts_at);
  return el('span', { class: 'fx-when' }, [
    el('span', { class: 'fx-when__tile', 'aria-hidden': 'true' }, [el('span', { class: 'fx-when__month', text: tile.month }), el('span', { class: 'fx-when__day', text: tile.day })]),
    el('span', { class: 'fx-when__text' }, [
      el('span', { class: 'fx-when__time', text: formatWhenRange(event.starts_at, event.ends_at) }),
      el('span', { class: 'fx-when__place', text: `${event.venue}, ${event.city}` }),
    ]),
  ]);
}

/**
 * One slide: a blurred copy of the clip behind, the clip, a shade, then the
 * words, the rail, the buttons and the progress line over it. `open` is where
 * a tap on the picture goes.
 */
function clipSlide({ open, label, videoSrc, clipPath, info, rail, buttons, panel = null }) {
  const video = el('video', { class: 'fx-video', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
  video.muted = true;
  // Lets the page read the clip's colours (the storage server allows it).
  video.crossOrigin = 'anonymous';
  // Fetched only as its slide nears the screen, not all at once when the feed opens.
  lazyVideo(video, videoSrc);
  // Shown the way its Host or Artist cropped it.
  frameClip(video, clipPath);
  // A tiny copy of the clip, read for its colours (see attachBackdrop); it is not shown.
  const backdrop = el('canvas', { class: 'fx-backdrop', width: '36', height: '64', 'aria-hidden': 'true' });
  const prev = el('button', { type: 'button', class: 'fx-step', 'aria-label': 'Previous video' }, [icon(UP, 22)]);
  const next = el('button', { type: 'button', class: 'fx-step', 'aria-label': 'Next video' }, [icon(DOWN, 22)]);
  const stage = el('div', { class: 'fx-stage' }, [
    video,
    el('span', { class: 'fx-shade', 'aria-hidden': 'true' }),
    el('a', { class: 'fx-open', href: open, 'aria-label': label }),
    el('div', { class: 'fx-foot' }, [
      el('div', { class: 'fx-info' }, info),
      el('div', { class: 'fx-buttons' }, buttons),
      el('div', { class: 'fx-progress', 'aria-hidden': 'true' }, [el('span')]),
    ]),
  ]);
  const side = el('div', { class: 'fx-rail' }, [...rail, el('div', { class: 'fx-steps' }, [prev, next])]);
  const node = el('article', { class: 'fx-slide', 'aria-label': label }, [backdrop, stage, side, ...(panel ? [panel] : [])]);
  node.style.setProperty('--fx-seconds', `${FEED_SECONDS}s`);
  // The shade over the clip takes its colour from the clip behind it.
  attachBackdrop(video, backdrop, { colourTarget: node });
  prev.addEventListener('click', () => node.previousElementSibling?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  next.addEventListener('click', () => node.nextElementSibling?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  return { node, video };
}

/** The laptop panel beside an event: its ticket types and prices, and Get tickets. */
function ticketsPanel(event, onSale) {
  const types = (event.ticket_types ?? []).slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const sales = salesLine(types);
  const href = hashFor({ screen: 'detail', kind: 'event', id: event.id });
  const get = el('a', { class: 'fx-primary', href }, [icon(TICKET, 18), onSale && types.length ? 'Get tickets' : 'See the event']);
  if (onSale && types.length) get.addEventListener('click', () => goToTickets(event.id));
  return el('div', { class: 'fx-card' }, [
    el('span', { class: 'fx-card__label', text: 'Tickets' }),
    ...(types.length === 0
      ? [el('span', { class: 'fx-card__note', text: 'No tickets needed, or not on sale yet.' })]
      : types.slice(0, 4).map((type) => el('span', { class: 'fx-card__row' }, [
        el('span', { text: type.name ?? 'Ticket' }),
        el('span', { class: 'fx-card__price', text: Number(type.price_cents) === 0 ? 'Free' : formatRand(type.price_cents) }),
      ]))),
    ...(sales && types.length ? [el('span', { class: 'fx-card__note fx-card__note--hot', text: sales })] : []),
    get,
  ]);
}

async function eventSlide(event, context) {
  const { userId, liked, counts, reminded } = context;
  const href = hashFor({ screen: 'detail', kind: 'event', id: event.id });
  const here = '#/feed';
  const types = event.ticket_types ?? [];
  const onSale = ticketsOnSale(event, Date.now());
  const price = priceBadge(types);
  const sales = salesLine(types);
  const hot = /%|fast|Sold out|last/i.test(sales);
  const category = CATEGORIES.find((item) => item.id === event.category)?.name ?? '';

  // Like: the heart and the number of likes. Everyone sees the number.
  const likeButton = railButton(HEART_ICON, `Like ${event.title}`, '0');
  const likes = likeState({
    userId,
    eventId: event.id,
    on: liked.has(event.id),
    count: counts.get(event.id) ?? 0,
    draw: ({ on, count }) => likeButton.draw(HEART_ICON, `${on ? 'Unlike' : 'Like'} ${event.title}`, shortCount(count), on),
    askToSignIn: () => askToSignIn('like', here),
  });
  likeButton.classList.add('fx-rail__button--like');
  likeButton.addEventListener('click', () => likes.toggle());

  // Remind me, straight from the feed.
  let remindOn = reminded.has(event.id);
  const remind = railButton(BELL, `Remind me about ${event.title}`, 'Remind');
  const drawRemind = () => remind.draw(remindOn ? BELL_ON : BELL, remindOn ? `Remove the reminder for ${event.title}` : `Remind me about ${event.title}`, remindOn ? 'Set' : 'Remind', remindOn);
  drawRemind();
  remind.addEventListener('click', async () => {
    if (!userId) {
      askToSignIn('reminder', here);
      return;
    }
    const was = remindOn;
    remindOn = !was;
    drawRemind();
    try {
      if (remindOn) await addReminder(userId, event.id);
      else await removeReminder(userId, event.id);
    } catch {
      remindOn = was;
      drawRemind();
    }
  });

  const sound = railButton(SOUND_OFF, 'Turn sound on', 'Sound');
  sound.classList.add('fx-sound');

  const primary = el('a', { class: 'fx-primary', href }, [icon(TICKET, 18), onSale && types.length ? `Get tickets${price ? ` · ${price}` : ''}` : 'See the event']);
  if (onSale && types.length) primary.addEventListener('click', () => goToTickets(event.id));
  const details = el('a', { class: 'fx-secondary', href, text: 'Details' });

  const slide = clipSlide({
    open: href,
    label: event.title,
    videoSrc: await clipUrl(event.clip_path),
    clipPath: event.clip_path,
    info: [
      el('span', { class: 'fx-chips' }, [
        ...(event.promoted ? [el('span', { class: 'fx-chip fx-chip--promoted', text: 'Promoted' })] : []),
        ...(category ? [el('span', { class: 'fx-chip', text: category })] : []),
        el('span', { class: 'fx-chip', text: countdownLabel(event.starts_at) }),
        ...(hot ? [el('span', { class: 'fx-chip fx-chip--hot', text: sales })] : []),
      ]),
      el('a', { class: 'fx-by', href: hashFor({ screen: 'detail', kind: 'host', id: event.host_id }) }, [
        el('span', { class: 'fx-by__photo', 'aria-hidden': 'true', text: initials(event.host_name || '') || 'H' }),
        el('span', { class: 'fx-by__name', text: event.host_name || 'A host' }),
      ]),
      el('a', { class: 'fx-title', href, text: event.title }),
      whenRow(event),
    ],
    rail: [likeButton, ...(Date.parse(event.starts_at) > Date.now() ? [remind] : []), shareButton(event.title, `#/event/${event.id}`), sound],
    buttons: [primary, details],
    panel: el('aside', { class: 'fx-panel' }, [ticketsPanel(event, onSale)]),
  });
  slide.event = event;
  slide.node.classList.add('fx-slide--event');
  slide.sound = sound;
  return slide;
}

async function trackSlide(track, context) {
  const { userId } = context;
  const sound = trackSound(track);
  const href = hashFor({ screen: 'detail', kind: 'track', id: track.id });
  const artist = hashFor({ screen: 'detail', kind: 'artist', id: track.artist_id });
  const here = '#/feed/music';

  // Like a song: a person's liked songs are their own, so there is no number.
  let on = false;
  const likeButton = railButton(HEART_ICON, `Like ${track.title}`, 'Like');
  likeButton.classList.add('fx-rail__button--like');
  const drawLike = () => likeButton.draw(HEART_ICON, `${on ? 'Unlike' : 'Like'} ${track.title}`, on ? 'Liked' : 'Like', on);
  if (userId) myLikes(userId).then((ids) => { on = ids.has(track.id); drawLike(); });
  likeButton.addEventListener('click', async () => {
    if (!userId) {
      askToSignIn('like', here);
      return;
    }
    const was = on;
    on = !was;
    drawLike();
    try {
      if (on) await like(userId, track.id);
      else await unlike(userId, track.id);
      const ids = await myLikes(userId);
      if (on) ids.add(track.id);
      else ids.delete(track.id);
    } catch {
      on = was;
      drawLike();
    }
  });

  const soundButton = railButton(SOUND_OFF, 'Turn sound on', 'Sound');
  soundButton.classList.add('fx-sound');

  // Follow the artist: the same button as on their page; signed out, it asks to log in.
  let follow = null;
  if (userId && userId !== track.artist_id) follow = followButton(userId, track.artist_id, undefined, track.artist_name ?? '');
  else if (!userId) {
    follow = el('button', { type: 'button', class: 'follow-button', text: 'Follow' });
    follow.addEventListener('click', () => askToSignIn('follow', here));
  }
  if (follow) follow.classList.add('fx-follow');

  const plays = Number(track.play_count) > 0 ? playsLabel(track.play_count) : '';
  const slide = clipSlide({
    open: href,
    label: `${track.title} by ${track.artist_name || 'an artist'}`,
    videoSrc: await clipUrl(track.clip_path),
    clipPath: track.clip_path,
    info: [
      el('span', { class: 'fx-chips' }, [el('span', { class: 'fx-chip', text: genreName(track.genre) })]),
      el('span', { class: 'fx-by' }, [
        el('a', { class: 'fx-by__link', href: artist }, [
          el('span', { class: 'fx-by__photo', 'aria-hidden': 'true', text: initials(track.artist_name || '') || 'A' }),
          el('span', { class: 'fx-by__name', text: track.artist_name || 'An artist' }),
        ]),
        ...(follow ? [follow] : []),
      ]),
      el('a', { class: 'fx-title', href, text: track.title }),
      ...(plays ? [el('span', { class: 'fx-meta', text: plays })] : []),
    ],
    rail: [likeButton, shareButton(track.title, `#/track/${track.id}`), soundButton],
    buttons: [
      el('a', { class: 'fx-primary', href }, [icon(PLAY, 16), 'Play the full song']),
      el('a', { class: 'fx-secondary', href: artist, text: 'Artist' }),
    ],
  });
  // The picture loops; the sound comes from the shared player below.
  slide.video.loop = true;
  slide.track = track;
  slide.sound = soundButton;
  slide.soundSrc = sound.bucket === 'audio' ? await audioUrl(sound.path) : await clipUrl(sound.path);
  return slide;
}

/** "Up next" for the laptop panel: the following three slides, each a button that goes to it. */
function upNext(slides, index, text) {
  const next = [1, 2, 3].map((step) => slides[index + step]).filter(Boolean);
  if (next.length === 0) return null;
  return el('div', { class: 'fx-card fx-card--next' }, [
    el('span', { class: 'fx-card__label', text: 'Up next' }),
    ...next.map((slide) => {
      const row = el('button', { type: 'button', class: 'fx-next' }, [
        el('span', { class: 'fx-next__title', text: text(slide).title }),
        el('span', { class: 'fx-next__meta', text: text(slide).meta }),
      ]);
      row.addEventListener('click', () => slide.node.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      return row;
    }),
  ]);
}

function emptyPane(title, text) {
  return el('div', { class: 'fx-empty' }, [
    el('p', { class: 'title', text: title }),
    el('p', { class: 'lead', text }),
    el('a', { href: '#/', class: 'button button--primary', text: 'Back to Discover' }),
  ]);
}

async function loadSlides(list, make) {
  let items;
  try {
    items = await list();
  } catch {
    items = [];
  }
  return Promise.all(items.map(make));
}

export async function renderFeed({ session = null, id = null } = {}) {
  const userId = session?.user?.id ?? null;
  // The feed plays videos: events with photos only are not in it.
  const [events, viewer] = await Promise.all([
    listLiveEvents().then((list) => list.filter((event) => event.clip_path)).catch(() => []),
    loadViewer(session).catch(() => ({ profile: null, admin: false })),
  ]);
  // The person's likes and reminders, and every event's like count, fetched once for the whole feed.
  const [liked, counts, reminded] = await Promise.all([
    likedEventIds(userId).catch(() => new Set()),
    eventLikeCounts(events.map((event) => event.id)).catch(() => new Map()),
    reminderIds(userId).catch(() => new Set()),
  ]);
  const context = { userId, liked, counts, reminded };
  const [eventSlides, trackSlides] = await Promise.all([
    Promise.all(events.map((event) => eventSlide(event, context))),
    loadSlides(() => listLiveTracks(50), (track) => trackSlide(track, context)),
  ]);
  // Laptop: each slide's panel ends with what comes after it.
  eventSlides.forEach((slide, index) => {
    const next = upNext(eventSlides, index, (item) => ({ title: item.event.title, meta: dayVenue(item.event) }));
    if (next) slide.node.querySelector('.fx-panel').append(next);
  });
  trackSlides.forEach((slide, index) => {
    const next = upNext(trackSlides, index, (item) => ({ title: item.track.title, meta: item.track.artist_name || 'An artist' }));
    if (next) slide.node.append(el('aside', { class: 'fx-panel' }, [next]));
  });

  // One sound player for the whole Music section. Phones allow sound only
  // after a tap; reusing one player keeps that permission from track to track.
  const player = el('audio', { preload: 'auto' });
  let soundOn = false;
  let playingTrack = -1;
  let playingEvent = -1;

  // Every slide has its own Sound button; they all show the one setting.
  const soundButtons = [...eventSlides, ...trackSlides].map((slide) => slide.sound);
  const showSound = () => {
    for (const button of soundButtons) button.draw(soundOn ? SOUND_ON : SOUND_OFF, soundOn ? 'Turn sound off' : 'Turn sound on', soundOn ? 'Sound on' : 'Sound', soundOn);
  };
  showSound();

  // Signed out, the Feed's songs count toward the free songs like anywhere else.
  const mayHear = (index) => {
    const track = trackSlides[index]?.track;
    if (session || !track || guestTryPlay(track.id)) return true;
    player.pause();
    soundOn = false;
    showSound();
    askToSignIn('songs', '#/feed/music');
    return false;
  };

  /** Mark the slide that plays, so its progress line runs (again) from the start. */
  const markPlaying = (slides, index) => {
    slides.forEach((slide, i) => slide.node.classList.toggle('is-playing', false));
    const node = slides[index]?.node;
    if (!node) return;
    // Reading the size makes the browser forget the old run of the line.
    void node.offsetWidth;
    node.classList.add('is-playing');
  };

  // An event's own video carries its sound. A phone may refuse sound that did
  // not start from a tap: then the clip plays on without it.
  const playEventSound = (index) => {
    playingEvent = index;
    markPlaying(eventSlides, index);
    eventSlides.forEach((slide, i) => { if (i !== index) slide.video.muted = true; });
    const video = eventSlides[index]?.video;
    if (!video) return;
    loadNow(video);
    video.muted = !soundOn;
    if (soundOn) video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
  };

  const playTrackSound = (index) => {
    playingTrack = index;
    markPlaying(trackSlides, index);
    const src = trackSlides[index]?.soundSrc;
    if (!src) return;
    if (soundOn && !mayHear(index)) return;
    if (player.src !== src) player.src = src;
    player.currentTime = 0;
    if (soundOn) player.play().catch(() => {});
  };

  let shown = sectionIndex(id);
  function toggleSound() {
    soundOn = !soundOn;
    showSound();
    if (shown === 0) {
      const video = eventSlides[Math.max(0, playingEvent)]?.video;
      if (video) video.muted = !soundOn;
      return;
    }
    if (!soundOn) {
      player.pause();
      return;
    }
    if (playingTrack === -1) playingTrack = 0;
    if (!mayHear(playingTrack)) return;
    const src = trackSlides[playingTrack]?.soundSrc;
    if (src && player.src !== src) player.src = src;
    player.play().catch(() => {});
  }
  for (const button of soundButtons) button.addEventListener('click', toggleSound);

  // The two sections, side by side.
  const eventsFeed = eventSlides.length
    ? el('div', { class: 'fx-list' }, eventSlides.map((item) => item.node))
    : emptyPane('Nothing on yet', 'There are no upcoming events with a video right now. Check back soon.');
  const musicFeed = trackSlides.length
    ? el('div', { class: 'fx-list' }, trackSlides.map((item) => item.node))
    : emptyPane('No music yet', 'Artists’ tracks show here once they are approved. Check back soon.');
  const panes = [
    el('section', { class: 'fx-pane', 'aria-label': 'Events' }, [eventsFeed]),
    el('section', { class: 'fx-pane', 'aria-label': 'Music' }, [musicFeed, player]),
  ];
  const row = el('div', { class: 'fx-feeds dark-island' }, panes);

  // The words at the top show where you are and switch on a tap.
  const tabs = SECTIONS.map((section, index) => {
    const tab = el('button', { type: 'button', class: 'fx-tab', role: 'tab', text: section.label });
    tab.addEventListener('click', () => go(index));
    return tab;
  });
  const back = el('a', { href: '#/', class: 'fx-round fx-top__back', 'aria-label': 'Back to Discover' }, [icon(BACK, 22)]);
  const search = el('a', { href: '#/search', class: 'fx-round', 'aria-label': 'Search events' }, [icon(SEARCH, 22)]);
  const bar = el('div', { class: 'fx-top' }, [back, el('div', { class: 'fx-tabs', role: 'tablist', 'aria-label': 'Feed sections' }, tabs), search]);

  const hint = el('p', { class: 'fx-hint', role: 'status' });

  let feeds = [null, null];
  function show(index) {
    shown = index;
    tabs.forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)));
    panes.forEach((pane, i) => pane.toggleAttribute('inert', i !== index));
    feeds.forEach((feed, i) => feed?.setActive(i === index));
    if (index !== 1) player.pause();
    if (index !== 0) eventSlides.forEach((slide) => { slide.video.muted = true; });
    const hash = sectionHash(index);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function go(index) {
    row.scrollTo({ left: index * row.clientWidth, behavior: 'smooth' });
    show(index);
  }

  // Swiping sideways: once the row settles on a section, that section plays.
  let settle = null;
  row.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      const index = sectionAt(row.scrollLeft, row.clientWidth);
      if (index !== shown) show(index);
    }, 120);
  }, { passive: true });

  // On a computer: left and right switch sections, up and down move through the videos.
  const onKey = (event) => {
    if (!row.isConnected) {
      window.removeEventListener('keydown', onKey);
      return;
    }
    if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    if (event.key === 'ArrowRight' && shown < SECTIONS.length - 1) go(shown + 1);
    if (event.key === 'ArrowLeft' && shown > 0) go(shown - 1);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const list = [eventsFeed, musicFeed][shown];
      if (!list.classList.contains('fx-list')) return;
      event.preventDefault();
      list.scrollBy({ top: (event.key === 'ArrowDown' ? 1 : -1) * list.clientHeight, behavior: 'smooth' });
    }
  };
  window.addEventListener('keydown', onKey);

  // Leaving the feed stops the music.
  const onLeave = () => setTimeout(() => {
    if (row.isConnected) return;
    player.pause();
    window.removeEventListener('hashchange', onLeave);
  }, 0);
  window.addEventListener('hashchange', onLeave);

  setTimeout(() => {
    row.scrollLeft = shown * row.clientWidth;
    feeds = [
      eventSlides.length ? startFeed(eventsFeed, eventSlides, { active: shown === 0, onPlay: playEventSound }) : null,
      trackSlides.length
        ? startFeed(musicFeed, trackSlides, {
          active: shown === 1,
          onPlay: playTrackSound,
          onStop: () => player.pause(),
        })
        : null,
    ];
    show(shown);
    hint.textContent = feeds.some(Boolean) ? 'Swipe up for the next one' : '';
    setTimeout(() => hint.classList.add('fx-hint--gone'), 3500);
  }, 0);

  // The top bar is here only for the laptop's side menu; its own row is hidden on the feed (see app.css).
  return [topBar({ profile: viewer.profile, session, admin: viewer.admin }), bar, row, hint];
}
