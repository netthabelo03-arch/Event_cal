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

const CATEGORY_ICONS = {
  music: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
  sport: '<circle cx="12" cy="12" r="9"></circle><path d="M12 3v18M3 12h18M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8"></path>',
  food: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3c-2 2-3 4-3 7s1 4 3 4v7"></path>',
  business: '<rect x="3" y="7" width="18" height="13" rx="2"></rect><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"></path>',
  other: '<circle cx="5" cy="12" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="19" cy="12" r="1.5"></circle>',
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
  const picture = rotatingPicture(event, clipUrl, 'mz__picture');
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
