// The pieces the redesigned Discover, Event page and My tickets share: the
// date tile, the tall poster card, the ranked row, the host chip and the
// category tile.

import { clipUrl } from './api.js';
import { rotatingPicture } from './rotator.js';
import { dayVenue, priceBadge, eventsCount } from './bits.js';
import { dateTile } from '../reminders/grid.js';
import { initials } from '../sample.js';
import { hashFor } from '../router.js';
import { el, icon } from '../dom.js';

const TONES = { music: '#7c3aed', sport: '#16a34a', food: '#ea580c', business: '#0284c7', other: '#525252' };

/** The colour a category's tiles and placeholders use. */
export function categoryTone(category) {
  return TONES[category] ?? TONES.other;
}

/** The small "DEC / 14" tile that sits on pictures. */
export function dateTileNode(startsAt) {
  const tile = dateTile(startsAt);
  return el('span', { class: 'date-tile', 'aria-hidden': 'true' }, [
    el('span', { class: 'date-tile__month', text: tile.month }),
    el('span', { class: 'date-tile__day', text: tile.day }),
  ]);
}

// One clear picture per category: a music note, a trophy, a knife and fork,
// a briefcase, and four squares for everything else.
const CATEGORY_ICONS = {
  music: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
  sport: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M4 22h16"></path><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"></path><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"></path><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path>',
  food: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path><path d="M7 2v20"></path><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path>',
  business: '<rect x="2" y="7" width="20" height="14" rx="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>',
  other: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect>',
};

/** A category as a card: a small line icon, the name and how many events. A button, since it filters. */
export function categoryCard(category, count) {
  return el('button', { type: 'button', class: 'cat-card', 'aria-pressed': 'false', 'data-category': category.id }, [
    el('span', { class: 'cat-card__icon', 'aria-hidden': 'true' }, [icon(CATEGORY_ICONS[category.id] ?? CATEGORY_ICONS.other, 18)]),
    el('span', { class: 'cat-card__text' }, [
      el('span', { class: 'cat-card__name', text: category.name }),
      el('span', { class: 'cat-card__count', text: eventsCount(count) }),
    ]),
  ]);
}

/**
 * An event as a picture tile for Discover's grid: the video and photos taking
 * turns, the date tile, the category, the name and the price. The big tile
 * also says the day and venue and has "Get tickets".
 * @param {{ big?: boolean, categoryName?: string, onTickets?: (id: string) => void }} options
 * @returns {{ node: HTMLElement, stop: () => void }}
 */
export function mosaicTile(event, { big = false, categoryName = '', onTickets = null } = {}) {
  // A still picture: videos play on the event page and in the feed, not on Discover.
  const picture = rotatingPicture(event, clipUrl, 'mz__picture', { still: true });
  const price = priceBadge(event.ticket_types);
  const meta = big ? [dayVenue(event), price].filter(Boolean).join(' · ') : price;
  const tickets = big ? el('span', { class: 'mz__tickets', text: 'Get tickets' }) : null;
  if (tickets && onTickets) tickets.addEventListener('click', () => onTickets(event.id));
  const node = el('a', { class: `mz${big ? ' mz--big' : ''}`, href: hashFor({ screen: 'detail', kind: 'event', id: event.id }), style: `--tone:${categoryTone(event.category)}` }, [
    picture.node,
    el('span', { class: 'mz__scrim', 'aria-hidden': 'true' }),
    dateTileNode(event.starts_at),
    ...(event.promoted ? [el('span', { class: 'mz__tag', text: 'Promoted' })] : []),
    el('span', { class: 'mz__foot' }, [
      el('span', { class: 'mz__text' }, [
        ...(categoryName ? [el('span', { class: 'mz__label', text: categoryName })] : []),
        el('span', { class: 'mz__title', text: event.title }),
        ...(meta ? [el('span', { class: 'mz__meta', text: meta })] : []),
      ]),
      ...(tickets ? [tickets] : []),
    ]),
  ]);
  return { node, stop: picture.stop };
}

/** A sample event as a tile: its initials where the picture goes. */
export function sampleTile(item, { big = false, categoryName = '' } = {}) {
  return el('a', { class: `mz mz--sample${big ? ' mz--big' : ''}`, href: hashFor({ screen: 'detail', kind: 'event', id: item.id }), style: `--tone:${categoryTone(item.category)}` }, [
    el('span', { class: 'mz__initials', 'aria-hidden': 'true', text: initials(item.title) }),
    el('span', { class: 'mz__scrim', 'aria-hidden': 'true' }),
    el('span', { class: 'mz__tag mz__tag--sample', text: 'Sample' }),
    el('span', { class: 'mz__foot' }, [
      el('span', { class: 'mz__text' }, [
        ...(categoryName ? [el('span', { class: 'mz__label', text: categoryName })] : []),
        el('span', { class: 'mz__title', text: item.title }),
        el('span', { class: 'mz__meta', text: item.meta }),
      ]),
    ]),
  ]);
}
