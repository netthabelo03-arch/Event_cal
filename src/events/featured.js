// Discover's "Featured" strip (5 Dec 2026): when several events are promoted,
// each one gets the whole big tile in turn, for FEATURED_SECONDS. The event
// that starts changes on every visit, so no Host is always first. The visitor
// can swipe (phone) or use the arrows (laptop); touching or pointing at the
// tile pauses it. One promoted event simply keeps the tile: nothing moves.

import { pageMoving, onScreen } from '../steady.js';
import { clipUrl } from './api.js';
import { rotatingPicture } from './rotator.js';
import { mosaicTile } from './tiles.js';
import { formatWhen } from './rules.js';
import { el, icon } from '../dom.js';

export const FEATURED_SECONDS = 5;
const START_KEY = 'plusespot.featured-start';
const LEFT_ICON = '<path d="m15 6-6 6 6 6"/>';
const RIGHT_ICON = '<path d="m9 6 6 6-6 6"/>';

/** The promoted events still to come, soonest first. Pure, for tests. */
export function featuredEvents(events, now = Date.now()) {
  return events
    .filter((event) => event.promoted && Date.parse(event.ends_at ?? event.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

/** The same events, starting from the `start`-th: whose turn it is to go first. Pure, for tests. */
export function featuredOrder(events, start) {
  if (events.length === 0) return [];
  const from = ((start % events.length) + events.length) % events.length;
  return [...events.slice(from), ...events.slice(0, from)];
}

/** Which event starts this visit: one further along than last visit. */
function nextStart() {
  try {
    const last = Number(localStorage.getItem(START_KEY));
    const start = Number.isFinite(last) ? last + 1 : Math.floor(Math.random() * 1000);
    localStorage.setItem(START_KEY, String(start));
    return start;
  } catch {
    return Math.floor(Math.random() * 1000);
  }
}

/**
 * @param {object[]} events  from featuredEvents()
 * @param {{ categoryName: (id: string) => string, onTickets: (id: string) => void }} options
 * @returns {{ node: HTMLElement, stop: () => void } | null}  null when nothing is promoted
 */
export function featuredStrip(events, { categoryName, onTickets }) {
  if (events.length === 0) return null;
  const list = featuredOrder(events, events.length > 1 ? nextStart() : 0);
  const many = list.length > 1;
  const stops = [];
  let current = 0;

  const slides = list.map((event, index) => {
    const tile = mosaicTile(event, { big: true, categoryName: categoryName(event.category), onTickets });
    stops.push(tile.stop);
    return el('div', { class: 'ft__slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': `${index + 1} of ${list.length}: ${event.title}` }, [tile.node]);
  });
  const track = el('div', { class: 'ft__track', tabindex: many ? '0' : '-1', 'aria-label': 'Featured events' }, slides);
  const count = el('span', { class: 'ft__count', 'aria-hidden': 'true' });
  const bars = el('div', { class: 'ft__bars', 'aria-hidden': 'true' }, list.map(() => el('span', { class: 'ft__bar' }, [el('span', { class: 'ft__fill' })])));
  const prev = el('button', { type: 'button', class: 'ft__arrow ft__arrow--prev', 'aria-label': 'Previous featured event' }, [icon(LEFT_ICON, 20)]);
  const next = el('button', { type: 'button', class: 'ft__arrow ft__arrow--next', 'aria-label': 'Next featured event' }, [icon(RIGHT_ICON, 20)]);
  // Laptop: the others, by name, beside the big tile.
  const upNext = el('div', { class: 'ft__next-list' });
  const turn = el('span', { class: 'ft__turn' });
  const aside = el('aside', { class: 'ft__next', 'aria-label': 'Up next' }, [el('span', { class: 'ft__next-title', text: 'Up next' }), upNext, turn]);
  const thumbs = list.map((event, index) => {
    const picture = rotatingPicture(event, clipUrl, 'ft__thumb', { still: true });
    stops.push(picture.stop);
    const button = el('button', { type: 'button', class: 'ft__next-item' }, [
      picture.node,
      el('span', { class: 'ft__next-text' }, [el('span', { class: 'ft__next-name', text: event.title }), el('span', { class: 'ft__next-when', text: formatWhen(event.starts_at) })]),
    ]);
    button.addEventListener('click', () => go(index));
    return button;
  });

  const width = () => slides[0]?.getBoundingClientRect().width || track.clientWidth || 1;
  const gap = () => (slides.length > 1 ? slides[1].offsetLeft - slides[0].offsetLeft - width() : 0);
  const at = () => Math.max(0, Math.min(list.length - 1, Math.round(track.scrollLeft / Math.max(1, width() + gap()))));
  function show() {
    current = at();
    count.textContent = `${current + 1} of ${list.length}`;
    turn.textContent = `${current + 1} of ${list.length} · changes every ${FEATURED_SECONDS} seconds`;
    [...bars.children].forEach((bar, index) => {
      bar.classList.toggle('is-done', index < current);
      bar.classList.toggle('is-on', index === current);
    });
    // Up next: the two after this one, in turn order.
    upNext.replaceChildren(...[1, 2].map((step) => (current + step) % list.length).filter((index, place, all) => index !== current && all.indexOf(index) === place).map((index) => thumbs[index]));
  }
  function go(index) {
    const to = ((index % list.length) + list.length) % list.length;
    track.scrollTo({ left: to * (width() + gap()), behavior: 'smooth' });
    restart();
  }
  prev.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  track.addEventListener('scroll', () => requestAnimationFrame(() => { if (at() !== current) { show(); restart(); } }), { passive: true });

  const stage = el('div', { class: 'ft__stage' }, [el('div', { class: 'ft__view' }, [track, ...(many ? [prev, next] : [])]), ...(many ? [aside] : [])]);
  const node = el('section', { class: `dsc-section ft${many ? ' ft--many' : ''}`, 'aria-labelledby': 'featured-title' }, [
    el('div', { class: 'dsc-section__head' }, [el('h2', { class: 'dsc-section__title', id: 'featured-title', text: 'Featured' }), ...(many ? [count] : [])]),
    stage,
    ...(many ? [bars] : []),
  ]);

  // Taking turns. Paused while touched, pointed at or focused, while the tab is hidden, and for people who asked for less motion.
  let timer = null;
  let paused = false;
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function restart() {
    clearTimeout(timer);
    // Start the bar again from empty.
    node.classList.remove('is-running');
    void node.offsetWidth;
    if (!many || calm || paused) return;
    node.classList.add('is-running');
    timer = setTimeout(() => {
      if (!node.isConnected) return;
      // Wait a turn while the tab is hidden, while the person is scrolling or touching the page,
      // or while the strip is off the screen: moving it then makes a phone's page judder.
      if (document.hidden || pageMoving() || !onScreen(stage)) { restart(); return; }
      go(current + 1);
    }, FEATURED_SECONDS * 1000);
  }
  const pause = () => { paused = true; node.classList.add('is-paused'); clearTimeout(timer); };
  const resume = () => { paused = false; node.classList.remove('is-paused'); restart(); };
  if (many) {
    stage.addEventListener('pointerenter', pause);
    stage.addEventListener('pointerleave', resume);
    stage.addEventListener('touchstart', pause, { passive: true });
    stage.addEventListener('touchend', () => setTimeout(resume, 1500), { passive: true });
    stage.addEventListener('focusin', pause);
    stage.addEventListener('focusout', resume);
  }
  setTimeout(() => { show(); restart(); }, 0);

  return {
    node,
    stop: () => {
      clearTimeout(timer);
      stops.forEach((stop) => stop());
    },
  };
}
