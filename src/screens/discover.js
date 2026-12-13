// Discover: the first screen everyone sees, signed in or not.
// Browsing is open. Clicking an item opens its details, which asks a
// signed-out person to log in first (see router.js and app.js).

import { isHost, isArtist } from '../roles.js';
import { listLiveEvents } from '../events/api.js';
import { cleanSearch } from '../events/discovery.js';
import { comingSoon, categoryCounts, ON_TABS, eventsOn, firstTab, emptyTab } from '../events/bits.js';
import { mosaicTile, sampleTile, categoryCard } from '../events/tiles.js';
import { featuredEvents, featuredStrip } from '../events/featured.js';
import { goToTickets } from '../gotickets.js';
import { savedEvents, saveEvents, sameEvents } from '../events/saved.js';
import { setDiscoverOnScreen } from '../discoverside.js';
import { headline } from './headlines.js';
import { legalLinks } from './legal.js';
import { listLiveTracks } from '../music/api.js';
import { CATEGORIES } from '../events/rules.js';
import { SAMPLE_SECTIONS, initials } from '../sample.js';
import { hashFor } from '../router.js';
import { loadViewer } from '../viewer.js';
import { topBar, displayName } from '../usermenu.js';
import { el, icon, linkTo } from '../dom.js';
import { NOW, shownSides } from '../switches.js';
import { watchEnds } from '../events/ended.js';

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

const SEARCH_ICON = '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>';
const PLAY_ICON = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';

/** The most tiles "What's on" and "More coming up" show before "See all". */
const MOST_ON = 9;
const MOST_LATER = 8;

function sectionHead(title, link = null) {
  return el('div', { class: 'dsc-section__head' }, [el('h2', { class: 'dsc-section__title', text: title }), ...(link ? [link] : [])]);
}

function categoryName(id) {
  return CATEGORIES.find((category) => category.id === id)?.name ?? '';
}

/** "Good evening, Thabelo" (Johannesburg time); "Welcome to plusespot" before signing in. */
export function greeting(profile, session, now = new Date()) {
  if (!session) return 'Welcome to plusespot';
  const hour = Number(new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: 'numeric', hourCycle: 'h23' }).format(now));
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${displayName(profile, session)}`;
}

/**
 * The events side of Discover, in order, nothing mixed (4 Dec):
 * greeting, changing headline and search; Browse by category; What's on
 * (Today | This weekend | This month) as picture tiles, the first one big;
 * Watch the feed; More coming up. A category card filters both grids.
 */
function eventsSide(liveEvents, { profile, session, eventsFailed, search = searchBox() }) {
  const samples = SAMPLE_SECTIONS.find((sample) => sample.kind === 'event')?.items ?? [];
  const real = liveEvents.length > 0;
  let tab = firstTab(liveEvents);
  let category = null;
  let stops = [];

  const cards = categoryCounts(liveEvents)
    .sort((x, y) => CATEGORIES.findIndex((c) => c.id === x.id) - CATEGORIES.findIndex((c) => c.id === y.id))
    .map((item) => categoryCard(item, item.count));
  const tabs = ON_TABS.map((option) => el('button', { type: 'button', role: 'tab', class: 'dsc-tab', id: `on-tab-${option.id}`, text: option.name }));
  const onGrid = el('div', { class: 'mz-grid mz-grid--lead', role: 'tabpanel' });
  const onEmpty = el('p', { class: 'event-row__meta', role: 'status' });
  const laterGrid = el('div', { class: 'mz-grid' });
  const seeAll = linkTo('#/search', 'See all');
  seeAll.className = 'dsc-section__link';
  const later = el('section', { class: 'dsc-section', 'aria-label': 'More coming up' }, [sectionHead('More coming up', seeAll), laterGrid]);

  // Promoted events take turns in one big tile at the top (events/featured.js).
  const featured = featuredStrip(featuredEvents(liveEvents), { categoryName, onTickets: goToTickets });

  function tile(event, big) {
    const made = mosaicTile(event, { big, categoryName: categoryName(event.category), onTickets: goToTickets });
    stops.push(made.stop);
    return made.node;
  }

  function draw() {
    stops.forEach((stop) => stop());
    stops = [];
    tabs.forEach((button, index) => {
      const on = ON_TABS[index].id === tab;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
    });
    cards.forEach((card) => card.setAttribute('aria-pressed', String(card.dataset.category === category)));
    onGrid.setAttribute('aria-labelledby', `on-tab-${tab}`);
    if (!real) {
      // No real events yet: the samples, so the screen is not empty.
      const items = samples.filter((item) => !category || item.category === category);
      onGrid.replaceChildren(...items.slice(0, MOST_ON).map((item, index) => sampleTile(item, { big: index === 0, categoryName: categoryName(item.category) })));
      onEmpty.textContent = items.length === 0 ? emptyTab('', categoryName(category)) : '';
      onEmpty.hidden = items.length > 0;
      later.hidden = true;
      return;
    }
    // Promoted events show in Featured and also here, in their place by date (asked for 6 Dec).
    const wanted = liveEvents.filter((event) => !category || event.category === category);
    const on = eventsOn(wanted, tab);
    onGrid.replaceChildren(...on.slice(0, MOST_ON).map((event, index) => tile(event, index === 0)));
    onGrid.classList.toggle('mz-grid--few', on.length <= 3);
    onEmpty.textContent = on.length === 0 ? emptyTab(tab, categoryName(category)) : '';
    onEmpty.hidden = on.length > 0;
    // Everything not shown above, soonest first: no event is out of reach.
    const shown = new Set(on.slice(0, MOST_ON).map((event) => event.id));
    const rest = comingSoon(wanted.filter((event) => !shown.has(event.id)), MOST_LATER);
    laterGrid.replaceChildren(...rest.map((event) => tile(event, false)));
    later.hidden = rest.length === 0;
  }
  tabs.forEach((button, index) => button.addEventListener('click', () => { tab = ON_TABS[index].id; draw(); }));
  // Pressing a category again shows every category.
  cards.forEach((card) => card.addEventListener('click', () => { category = category === card.dataset.category ? null : card.dataset.category; draw(); }));
  draw();

  const feed = el('a', { href: '#/feed', class: 'feed-bar' }, [
    el('span', { class: 'feed-bar__icon', 'aria-hidden': 'true' }, [icon(PLAY_ICON, 18)]),
    el('span', { class: 'feed-bar__text' }, [el('span', { class: 'feed-bar__title', text: 'Watch the feed' }), el('span', { class: 'feed-bar__note', text: 'Short previews of upcoming events' })]),
    el('span', { class: 'feed-bar__go', 'aria-hidden': 'true', text: '›' }),
  ]);

  return [
    el('div', { class: 'dsc-hello' }, [
      el('div', { class: 'dsc-hello__text' }, [el('p', { class: 'dsc-hello__greeting', text: greeting(profile, session) }), headline(el)]),
      search,
    ]),
    // Say so when the real events could not be fetched, rather than quietly showing only samples.
    ...(eventsFailed ? [el('p', { class: 'message message--error', role: 'alert', text: 'Events could not be loaded just now. Check your connection and reload the page. The items below are samples.' })] : []),
    ...(featured ? [featured.node] : []),
    el('section', { class: 'dsc-section', 'aria-labelledby': 'browse-title' }, [
      el('h2', { class: 'dsc-section__title', id: 'browse-title', text: 'Browse by category' }),
      el('div', { class: 'cat-cards' }, cards),
    ]),
    el('section', { class: 'dsc-section', 'aria-labelledby': 'on-title' }, [
      el('h2', { class: 'dsc-section__title', id: 'on-title', text: "What's on" }),
      ...(real ? [el('div', { class: 'dsc-tabs', role: 'tablist', 'aria-label': "What's on" }, tabs)] : [el('p', { class: 'notice', text: 'Items marked Sample are placeholders until real events are posted.' })]),
      onGrid,
      onEmpty,
    ]),
    ...(real && NOW.feed ? [feed] : []),
    later,
  ];
}

/** The search box at the top: typing and pressing Enter opens the Search screen with the words. */
// The search box is made once per visit to Discover and kept when the events
// are drawn again (fresh list, an event ending), so words being typed on a
// phone are not lost and the keyboard stays open (13 Dec). It has its own
// button, since not every phone keyboard shows a Search key.
function searchBox() {
  const input = el('input', { type: 'search', class: 'dsc-search__input', placeholder: 'Search events, venues, hosts', 'aria-label': 'Search events', autocomplete: 'off', enterkeyhint: 'search' });
  const go = el('button', { type: 'submit', class: 'dsc-search__go', 'aria-label': 'Search', text: '→' });
  const form = el('form', { class: 'dsc-search', role: 'search' }, [icon(SEARCH_ICON, 18), input, go]);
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
  // The events from the last visit show at once; the fresh list replaces them
  // when it arrives (and is saved for next time). Without saved events the
  // screen waits for the list. Both are allowed to fail: browsing must still work.
  let eventsFailed = false;
  const saved = savedEvents();
  const fresh = listLiveEvents().then((list) => { saveEvents(list); return list; });
  const [{ profile, admin }, liveEvents] = await Promise.all([
    loadViewer(session),
    saved ?? fresh.catch(() => {
      eventsFailed = true;
      return [];
    }),
  ]);

  const search = searchBox();
  const events = eventsSide(liveEvents, { profile, session, eventsFailed, search });

  // Music: its songs and its code are fetched the first time the Music side is
  // shown, so the Events side never waits for them.
  const musicSpot = el('div', { class: 'discover-view__music' }, [el('p', { class: 'lead', role: 'status', text: 'Loading music…' })]);
  let musicLoaded = false;
  async function loadMusic() {
    if (musicLoaded) return;
    musicLoaded = true;
    let tracks = [];
    let home = null;
    try {
      [tracks, home] = await Promise.all([listLiveTracks().catch(() => []), import('../music/home.js')]);
    } catch {
      // The music code could not be fetched (offline): say so and try again next time.
      musicLoaded = false;
      musicSpot.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: 'Music could not be loaded just now. Check your connection and try again.' }));
      return;
    }
    if (tracks.length > 0) {
      musicSpot.replaceChildren(el('div', { class: 'music-home' }, home.musicHome(tracks, { viewerId: session?.user?.id ?? null })));
    } else {
      // A sample until artists have posted.
      const sample = SAMPLE_SECTIONS.find((item) => item.kind === 'artist');
      musicSpot.replaceChildren(
        el('p', { class: 'notice', text: 'The music below is a sample until artists post their first tracks.' }),
        section(sample.title, sample.items.map((item) => sampleCard('artist', item))),
      );
    }
  }

  let roleLink = null;
  let musicLink = null;
  if (isHost(profile)) {
    roleLink = el('p', { class: 'link-row' }, [`You are signed in as ${isArtist(profile) ? 'an Artist & Host' : 'a Host'}. `, linkTo('#/new-event', 'Promote an event')]);
  }
  if (NOW.music && isArtist(profile)) {
    musicLink = el('p', { class: 'link-row' }, [`You are signed in as ${isHost(profile) ? 'an Artist & Host' : 'an Artist'}. `, linkTo('#/new-track', 'Post your music')]);
  }
  if (profile && !roleLink && !musicLink) {
    // Everyone starts as a Goer; this is the way to become a Host or an Artist.
    roleLink = el('p', { class: 'link-row' }, NOW.music
      ? ['Hosting an event or making music? ', linkTo('#/profile', 'Switch to Host or Artist')]
      : ['Hosting an event? ', linkTo('#/profile', 'Switch to Host')]);
  }

  // Everyone, signed in or not: Events | Music at the top (the side menu on a
  // laptop). Each side shows only its own things, with the same cards.
  // A Goer's "switch" link sits under the events; a Host's under the events; an Artist's under the music.
  const eventsView = el('div', { class: 'discover-view' }, [...events, ...(roleLink ? [roleLink] : [])]);
  const musicView = el('div', { class: 'discover-view' }, [musicSpot, ...(musicLink ? [musicLink] : [])]);
  // #/events or #/music (the side menu on a laptop) wins; otherwise the side used last.
  let side = discoverSide(id ?? storedSide());
  function show(next) {
    side = discoverSide(next);
    eventsView.hidden = side !== 'events';
    musicView.hidden = side !== 'music';
    if (side === 'music') loadMusic();
    rememberSide(side);
    // The address and the laptop side menu follow the switch.
    const hash = `#/${side}`;
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
    for (const item of document.querySelectorAll('.side-menu__item[data-side]')) {
      item.toggleAttribute('aria-current', item.dataset.side === side);
      if (item.dataset.side === side) item.setAttribute('aria-current', 'page');
    }
  }
  // Events | Music is chosen in the bottom bar on a phone and in the side menu
  // on a laptop, so the switch itself is no longer on the screen (4 Dec).
  // Saved events were shown: when the fresh list differs, draw the Events side again with it.
  // The events on the screen now. When one ends, it leaves at once: from the
  // Featured strip, the grids and the counts (also while the app stays open).
  let onScreenNow = liveEvents;
  // Not while someone is typing a search: moving the box would close the
  // phone's keyboard. The new list is drawn when they leave the box.
  let waiting = null;
  function redrawEvents(list, failed = eventsFailed) {
    onScreenNow = list;
    if (search.contains(document.activeElement)) {
      waiting = failed;
      return;
    }
    eventsView.replaceChildren(...eventsSide(list, { profile, session, eventsFailed: failed, search }), ...(roleLink ? [roleLink] : []));
  }
  search.addEventListener('focusout', () => setTimeout(() => {
    if (waiting === null || search.contains(document.activeElement) || !eventsView.isConnected) return;
    const failed = waiting;
    waiting = null;
    redrawEvents(onScreenNow, failed);
  }, 300));
  watchEnds(() => onScreenNow, (left) => redrawEvents(left), eventsView);
  if (saved) {
    fresh.then((list) => {
      if (!eventsView.isConnected || sameEvents(list, saved)) return;
      redrawEvents(list, false);
    }).catch(() => {
      // Offline or the request failed: the saved events stay.
    });
  }
  const bar = topBar({ profile, session, admin });
  // Both sides are on the page already, so the bottom bar and the side menu can
  // change side at once, without loading the screen again (see switchDiscoverSide).
  setDiscoverOnScreen({ view: eventsView, userId: session?.user?.id ?? null, show, side: () => side, sides: shownSides(DISCOVER_SIDES).map((option) => option.id) });
  show(side);
  // The side menu is on the page only once returned, so mark it again then.
  setTimeout(() => show(side), 0);
  return [bar, eventsView, musicView, legalLinks()];
}

/** The two sides of Discover for a signed-in person. */
export const DISCOVER_SIDES = [
  { id: 'events', name: 'Events' },
  { id: 'music', name: 'Music' },
];

/** A known side, Events otherwise. */
export function discoverSide(value, on = NOW) {
  return shownSides(DISCOVER_SIDES, on).some((option) => option.id === value) ? value : 'events';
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
