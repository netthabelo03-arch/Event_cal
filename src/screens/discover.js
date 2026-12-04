// Discover: the first screen everyone sees, signed in or not.
// Browsing is open. Clicking an item opens its details, which asks a
// signed-out person to log in first (see router.js and app.js).

import { isHost, isArtist } from '../roles.js';
import { listLiveEvents, listTrending } from '../events/api.js';
import { hostsFrom, trendingFrom, trendingDetails, cleanSearch } from '../events/discovery.js';
import { thisWeekend, comingSoon, categoryCounts, spotlightOrder, priceBadge, salesLine } from '../events/bits.js';
import { posterCard, samplePoster, rankedRow, hostChip, categoryTile, categoryTone, dateTileNode } from '../events/tiles.js';
import { countdownLabel } from '../reminders/grid.js';
import { goToTickets } from '../gotickets.js';
import { legalLinks } from './legal.js';
import { listLiveTracks } from '../music/api.js';
import { musicHome } from '../music/home.js';
import { clipUrl } from '../events/api.js';
import { eventPicture } from '../events/photos.js';
import { CATEGORIES, formatWhen } from '../events/rules.js';
import { SAMPLE_SECTIONS, initials } from '../sample.js';
import { hashFor } from '../router.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon, linkTo } from '../dom.js';

function sampleCard(kind, item) {
  return el('a', { class: `card card--${kind}`, href: hashFor({ screen: 'detail', kind, id: item.id }) }, [
    el('span', { class: 'card__art', 'aria-hidden': 'true', text: initials(item.title) }),
    el('span', { class: 'card__title', text: item.title }),
    el('span', { class: 'card__meta', text: item.meta }),
  ]);
}

function section(title, cards) {
  return el('section', { class: 'section' }, [el('h2', { class: 'section__title', text: title }), el('div', { class: 'row' }, cards)]);
}

/** The spotlight shows the next slide after this long. */
export const SPOT_SECONDS = 8;

const TICKET_ICON = '<path d="M3 8a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 0 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z"></path>';
const BELL_ICON = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path>';
const SEARCH_ICON = '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>';

/** One spotlight slide: the event's video (or first photo), with its words over it. */
async function spotSlide(item, sample) {
  const href = hashFor({ screen: 'detail', kind: 'event', id: item.id });
  let art;
  let video = null;
  if (sample) {
    art = el('span', { class: 'spot__initials', 'aria-hidden': 'true', text: initials(item.title), style: `--tone:${categoryTone(item.category)}` });
  } else {
    const picture = await eventPicture(item, 'spot__picture', clipUrl);
    video = picture.video;
    if (video) video.loop = true;
    art = picture.node;
  }
  const kicker = sample ? 'Sample' : [CATEGORIES.find((c) => c.id === item.category)?.name, countdownLabel(item.starts_at), salesLine(item.ticket_types)].filter(Boolean).join(' · ');
  const meta = sample ? item.meta : [`${formatWhen(item.starts_at)} · ${item.venue}, ${item.city}`, priceBadge(item.ticket_types)].filter(Boolean).join(' · ');
  const tickets = el('a', { href, class: 'button button--primary' }, [icon(TICKET_ICON, 18), sample ? 'See the sample' : 'Get tickets']);
  if (!sample) tickets.addEventListener('click', () => goToTickets(item.id));
  const remind = el('a', { href, class: 'spot__round', 'aria-label': `Remind me about ${item.title}` }, [icon(BELL_ICON, 18)]);
  const node = el('div', { class: 'spot__slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': item.title }, [
    art,
    el('span', { class: 'spot__scrim', 'aria-hidden': 'true' }),
    ...(sample ? [el('span', { class: 'spot__tag spot__tag--sample', text: 'Sample' })] : item.promoted ? [el('span', { class: 'spot__tag', text: 'Promoted' })] : []),
    ...(sample ? [] : [dateTileNode(item.starts_at)]),
    el('div', { class: 'spot__text' }, [
      el('span', { class: 'spot__kicker', text: kicker }),
      el('a', { class: 'spot__title', href, text: item.title }),
      el('span', { class: 'spot__meta', text: meta }),
      el('span', { class: 'spot__buttons' }, [tickets, ...(sample ? [] : [remind])]),
    ]),
  ]);
  return { node, video };
}

/**
 * The spotlight: one big event at a time (promoted first), its video playing,
 * the next one after SPOT_SECONDS or a tap on a dot or arrow. Samples when
 * there are no real events yet.
 */
async function spotlightSection(liveEvents) {
  const samples = SAMPLE_SECTIONS.find((sample) => sample.kind === 'event')?.items ?? [];
  const chosen = liveEvents.length > 0 ? spotlightOrder(liveEvents).map((event) => [event, false]) : samples.slice(0, 3).map((item) => [item, true]);
  if (chosen.length === 0) return null;
  const slides = await Promise.all(chosen.map(([item, sample]) => spotSlide(item, sample)));
  const dots = slides.map((slide, index) => {
    const dot = el('button', { type: 'button', class: 'spot__dot', 'aria-label': `Show ${chosen[index][0].title}` });
    dot.addEventListener('click', () => { show(index); restart(); });
    return dot;
  });
  const prev = el('button', { type: 'button', class: 'spot__arrow spot__arrow--prev', 'aria-label': 'Previous', text: '‹' });
  const next = el('button', { type: 'button', class: 'spot__arrow spot__arrow--next', 'aria-label': 'Next', text: '›' });
  let current = 0;
  let timer = null;
  function show(index) {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const on = i === current;
      slide.node.classList.toggle('is-on', on);
      slide.node.setAttribute('aria-hidden', String(!on));
      if (slide.video) {
        if (on) slide.video.play().catch(() => {});
        else slide.video.pause();
      }
    });
    dots.forEach((dot, i) => dot.classList.toggle('is-on', i === current));
  }
  function restart() {
    clearTimeout(timer);
    if (slides.length > 1) timer = setTimeout(() => { show(current + 1); restart(); }, SPOT_SECONDS * 1000);
  }
  prev.addEventListener('click', () => { show(current - 1); restart(); });
  next.addEventListener('click', () => { show(current + 1); restart(); });
  const node = el('section', { class: `spot${slides.length > 1 ? ' spot--many' : ''}`, 'aria-label': 'Spotlight', 'aria-roledescription': 'carousel' }, [
    ...slides.map((slide) => slide.node),
    ...(slides.length > 1 ? [prev, next, el('div', { class: 'spot__dots' }, dots)] : []),
  ]);
  show(0);
  // Videos only play while the spotlight is on the page.
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) { show(current); restart(); } else { clearTimeout(timer); slides.forEach((slide) => slide.video?.pause()); }
      }
    }, { threshold: 0.2 }).observe(node);
  } else {
    restart();
  }
  return node;
}

function sectionHead(title, link = null) {
  return el('div', { class: 'dsc-section__head' }, [el('h2', { class: 'dsc-section__title', text: title }), ...(link ? [link] : [])]);
}

/** This weekend's events as tall cards; the next few events when the weekend is quiet. */
function weekendSection(liveEvents) {
  if (liveEvents.length === 0) return null;
  const weekend = thisWeekend(liveEvents);
  const events = weekend.length > 0 ? weekend.slice(0, 4) : comingSoon(liveEvents, 4);
  const cards = events.map((event) => posterCard(event));
  const seeAll = linkTo('#/search', 'See all ›');
  seeAll.className = 'dsc-section__link';
  return el('section', { class: 'dsc-section', 'aria-label': weekend.length > 0 ? 'This weekend' : 'Coming up' }, [
    sectionHead(weekend.length > 0 ? 'This weekend' : 'Coming up', seeAll),
    el('div', { class: 'poster-row' }, cards.map((card) => card.node)),
  ]);
}

/**
 * Browse by category: a tile per category with how many events it has.
 * Choosing one shows its events right under the tiles, as tall cards; a
 * category with no real event yet shows a sample.
 */
function browseSection(liveEvents) {
  const samples = SAMPLE_SECTIONS.find((sample) => sample.kind === 'event')?.items ?? [];
  const counts = categoryCounts(liveEvents);
  const tiles = counts.map((category) => categoryTile(category, category.count));
  const picked = el('div', { class: 'poster-grid', 'aria-live': 'polite' });
  picked.hidden = true;
  let chosen = null;
  let stops = [];
  function choose(id) {
    stops.forEach((stop) => stop());
    stops = [];
    chosen = chosen === id ? null : id;
    tiles.forEach((tile) => tile.setAttribute('aria-pressed', String(tile.dataset.category === chosen)));
    picked.replaceChildren();
    picked.hidden = chosen === null;
    if (chosen === null) return;
    const events = liveEvents.filter((event) => event.category === chosen);
    if (events.length > 0) {
      const cards = events.map((event) => posterCard(event));
      stops = cards.map((card) => card.stop);
      picked.replaceChildren(...cards.map((card) => card.node));
    } else {
      const items = samples.filter((item) => item.category === chosen);
      picked.replaceChildren(...(items.length ? items.map(samplePoster) : [el('p', { class: 'event-row__meta', text: 'Nothing in this category yet.' })]));
    }
  }
  tiles.forEach((tile) => tile.addEventListener('click', () => choose(tile.dataset.category)));
  return el('section', { class: 'dsc-section', 'aria-labelledby': 'browse-title' }, [
    el('h2', { class: 'dsc-section__title', id: 'browse-title', text: 'Browse' }),
    el('div', { class: 'cat-tiles' }, tiles),
    picked,
  ]);
}

/**
 * Trending this week: ranked rows, by recent views and tickets sold. Hidden when too quiet.
 * Only Admins see each event's activity (tickets or views this week).
 */
async function trendingSection(liveEvents, admin) {
  if (liveEvents.length === 0) return null;
  let rows;
  try {
    rows = await listTrending(12);
  } catch {
    return null;
  }
  const list = trendingFrom(rows, liveEvents);
  if (list.length === 0) return null;
  const ranked = list.slice(0, 6).map((item) => rankedRow(item.event, item.rank, trendingDetails(item, admin)?.label ?? null));
  return el('section', { class: 'dsc-section', 'aria-label': 'Trending this week' }, [
    sectionHead('Trending this week'),
    el('div', { class: 'ranked-list' }, ranked.map((row) => row.node)),
  ]);
}

/** The search box at the top: typing and pressing Enter opens the Search screen with the words. */
function searchBox() {
  const input = el('input', { type: 'search', class: 'dsc-search__input', placeholder: 'Search events, venues, hosts', 'aria-label': 'Search events', autocomplete: 'off' });
  const form = el('form', { class: 'dsc-search', role: 'search' }, [icon(SEARCH_ICON, 18), input]);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    rememberSearch(input.value);
    location.hash = '#/search';
  });
  return form;
}

const SEARCH_KEY = 'plusespot.search-words';

/** Hand the words typed on Discover to the Search screen. */
export function rememberSearch(text) {
  try {
    sessionStorage.setItem(SEARCH_KEY, cleanSearch(text));
  } catch {
    // Search opens empty; the person types again.
  }
}

/** The words typed on Discover, taken once. */
export function takeSearch() {
  try {
    const text = sessionStorage.getItem(SEARCH_KEY) ?? '';
    sessionStorage.removeItem(SEARCH_KEY);
    return text;
  } catch {
    return '';
  }
}

export async function renderDiscover({ session, id = null }) {
  // Both are allowed to fail: browsing must still work without them.
  let eventsFailed = false;
  const [{ profile, admin }, liveEvents] = await Promise.all([
    loadViewer(session),
    listLiveEvents().catch(() => {
      eventsFailed = true;
      return [];
    }),
  ]);

  const top = [];
  top.push(searchBox());
  if (liveEvents.length > 0) {
    top.push(el('a', { href: '#/feed', class: 'button button--primary button--small dsc-feed', text: 'Watch the feed' }));
  }

  const [stage, trending] = await Promise.all([spotlightSection(liveEvents), trendingSection(liveEvents, admin === true)]);
  const weekend = weekendSection(liveEvents);
  const browse = browseSection(liveEvents);
  const events = [
    ...(stage ? [stage] : []),
    // Say so when the real events could not be fetched, rather than quietly showing only samples.
    ...(eventsFailed ? [el('p', { class: 'message message--error', role: 'alert', text: 'Events could not be loaded just now. Check your connection and reload the page. The items below are samples.' })] : []),
    ...(liveEvents.length === 0 ? [el('p', { class: 'notice', text: 'Items marked Sample are placeholders until real events are posted.' })] : []),
    ...(weekend ? [weekend] : []),
    browse,
    ...(trending ? [trending] : []),
  ];
  const hosts = liveEvents.length > 0
    ? el('section', { class: 'dsc-section', 'aria-label': 'Hosts with events coming up' }, [sectionHead('Hosts with events coming up'), el('div', { class: 'host-chips' }, hostsFrom(liveEvents).slice(0, 12).map(hostChip))])
    : ((sample) => section(sample.title, sample.items.map((item) => sampleCard('host', item))))(SAMPLE_SECTIONS.find((item) => item.kind === 'host'));

  // New music and Artists: real tracks once artists have posted, a sample until then.
  let tracks = [];
  try {
    tracks = await listLiveTracks();
  } catch {
    tracks = [];
  }
  const music = [];
  if (tracks.length > 0) {
    music.push(el('div', { class: 'music-home' }, musicHome(tracks, { viewerId: session?.user?.id ?? null })));
  } else {
    const sample = SAMPLE_SECTIONS.find((item) => item.kind === 'artist');
    music.push(
      el('p', { class: 'notice', text: 'The music below is a sample until artists post their first tracks.' }),
      section(sample.title, sample.items.map((item) => sampleCard('artist', item))),
    );
  }

  let roleLink = null;
  let musicLink = null;
  if (isHost(profile)) {
    roleLink = el('p', { class: 'link-row' }, [`You are signed in as ${isArtist(profile) ? 'an Artist & Host' : 'a Host'}. `, linkTo('#/new-event', 'Promote an event')]);
  }
  if (isArtist(profile)) {
    musicLink = el('p', { class: 'link-row' }, [`You are signed in as ${isHost(profile) ? 'an Artist & Host' : 'an Artist'}. `, linkTo('#/new-track', 'Post your music')]);
  }
  if (profile && !roleLink && !musicLink) {
    // Everyone starts as a Goer; this is the way to become a Host or an Artist.
    roleLink = el('p', { class: 'link-row' }, ['Hosting an event or making music? ', linkTo('#/profile', 'Switch to Host or Artist')]);
  }

  // Everyone, signed in or not: Events | Music at the top (the side menu on a
  // laptop). Each side shows only its own things, with the same cards.
  // A Goer's "switch" link sits under the events; a Host's under the events; an Artist's under the music.
  const eventsView = el('div', { class: 'discover-view' }, [...events, hosts, ...(roleLink ? [roleLink] : [])]);
  const musicView = el('div', { class: 'discover-view' }, [...music, ...(musicLink ? [musicLink] : [])]);
  // #/events or #/music (the side menu on a laptop) wins; otherwise the side used last.
  let side = discoverSide(id ?? storedSide());
  const tabs = DISCOVER_SIDES.map((option) => {
    const tab = el('button', { type: 'button', role: 'tab', class: 'discover-switch__tab', id: `discover-tab-${option.id}`, text: option.name });
    tab.addEventListener('click', () => show(option.id));
    return tab;
  });
  function show(next) {
    side = discoverSide(next);
    tabs.forEach((tab, index) => {
      const on = DISCOVER_SIDES[index].id === side;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    eventsView.hidden = side !== 'events';
    musicView.hidden = side !== 'music';
    rememberSide(side);
    // The address and the laptop side menu follow the switch.
    const hash = `#/${side}`;
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
    for (const item of document.querySelectorAll('.side-menu__item[data-side]')) {
      item.toggleAttribute('aria-current', item.dataset.side === side);
      if (item.dataset.side === side) item.setAttribute('aria-current', 'page');
    }
  }
  const switcher = el('div', { class: 'discover-switch', role: 'tablist', 'aria-label': 'Discover' }, tabs);
  // The switch, the search box and "Watch the feed" share the top row (the
  // side menu takes the switch's place on a laptop).
  const topRow = el('div', { class: 'dsc-top' }, [switcher, ...top]);
  const bar = topBar({ profile, session, admin });
  show(side);
  // The side menu is on the page only once returned, so mark it again then.
  setTimeout(() => show(side), 0);
  return [bar, topRow, eventsView, musicView, legalLinks()];
}

/** The two sides of Discover for a signed-in person. */
export const DISCOVER_SIDES = [
  { id: 'events', name: 'Events' },
  { id: 'music', name: 'Music' },
];

/** A known side, Events otherwise. */
export function discoverSide(value) {
  return DISCOVER_SIDES.some((option) => option.id === value) ? value : 'events';
}

const SIDE_KEY = 'plusespot.discover-side';

function storedSide() {
  try {
    return localStorage.getItem(SIDE_KEY);
  } catch {
    return null;
  }
}

function rememberSide(side) {
  try {
    localStorage.setItem(SIDE_KEY, side);
  } catch {
    // Private browsing: the switch still works, it just starts on Events next time.
  }
}
