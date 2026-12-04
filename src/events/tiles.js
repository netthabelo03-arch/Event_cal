// The pieces the redesigned Discover, Event page and My tickets share: the
// date tile, the tall poster card, the ranked row, the host chip and the
// category tile.

import { clipUrl } from './api.js';
import { rotatingPicture } from './rotator.js';
import { dayVenue, priceBadge, salesLine, eventsCount } from './bits.js';
import { dateTile, countdownLabel } from '../reminders/grid.js';
import { initials } from '../sample.js';
import { hashFor } from '../router.js';
import { el } from '../dom.js';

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

/**
 * A tall 4:5 card: the event's video and photos taking turns, the date tile,
 * the countdown, the price, then the title, day and venue, and how it sells.
 * @returns {{ node: HTMLElement, stop: () => void }}
 */
export function posterCard(event, { countdown = true } = {}) {
  const picture = rotatingPicture(event, clipUrl, 'poster__picture');
  const price = priceBadge(event.ticket_types);
  const sales = salesLine(event.ticket_types);
  const tone = sales === 'Sold out' ? 'poster__sales--out' : /%|fast|last/i.test(sales) ? 'poster__sales--hot' : '';
  const node = el('a', { class: 'poster', href: hashFor({ screen: 'detail', kind: 'event', id: event.id }), style: `--tone:${categoryTone(event.category)}` }, [
    el('span', { class: 'poster__art' }, [
      picture.node,
      dateTileNode(event.starts_at),
      ...(countdown ? [el('span', { class: 'poster__when', text: countdownLabel(event.starts_at) })] : []),
      ...(event.promoted ? [el('span', { class: 'poster__tag', text: 'Promoted' })] : []),
      ...(price ? [el('span', { class: 'poster__price', text: price })] : []),
    ]),
    el('span', { class: 'poster__body' }, [
      el('span', { class: 'poster__title', text: event.title }),
      el('span', { class: 'poster__meta', text: dayVenue(event) }),
      ...(sales ? [el('span', { class: `poster__sales ${tone}`.trim(), text: sales })] : []),
    ]),
  ]);
  return { node, stop: picture.stop };
}

/** A sample event as a poster, with its initials where the picture goes. */
export function samplePoster(item) {
  return el('a', { class: 'poster poster--sample', href: hashFor({ screen: 'detail', kind: 'event', id: item.id }), style: `--tone:${categoryTone(item.category)}` }, [
    el('span', { class: 'poster__art' }, [
      el('span', { class: 'poster__initials', 'aria-hidden': 'true', text: initials(item.title) }),
      el('span', { class: 'poster__tag poster__tag--sample', text: 'Sample' }),
    ]),
    el('span', { class: 'poster__body' }, [
      el('span', { class: 'poster__title', text: item.title }),
      el('span', { class: 'poster__meta', text: item.meta }),
    ]),
  ]);
}

/**
 * A ranked row for Trending: the number, a small picture, title, day and
 * venue, and how it sells. `extra` is the admin-only activity line.
 * @returns {{ node: HTMLElement, stop: () => void }}
 */
export function rankedRow(event, rank, extra = null) {
  const picture = rotatingPicture(event, clipUrl, 'ranked__picture');
  const bits = [salesLine(event.ticket_types), priceBadge(event.ticket_types)].filter(Boolean);
  const node = el('a', { class: 'ranked', href: hashFor({ screen: 'detail', kind: 'event', id: event.id }), style: `--tone:${categoryTone(event.category)}` }, [
    el('span', { class: 'ranked__rank', 'aria-label': `Number ${rank}`, text: String(rank) }),
    el('span', { class: 'ranked__art' }, [picture.node]),
    el('span', { class: 'ranked__text' }, [
      el('span', { class: 'ranked__title', text: event.title }),
      el('span', { class: 'ranked__meta', text: dayVenue(event) }),
      ...(bits.length ? [el('span', { class: 'ranked__sales', text: bits.join(' · ') })] : []),
      ...(extra ? [el('span', { class: 'ranked__trend', title: 'Only admins see this', text: extra })] : []),
    ]),
  ]);
  return { node, stop: picture.stop };
}

/** A host as a chip: initials, name and how many events are coming up. */
export function hostChip(host) {
  return el('a', { class: 'host-chip', href: hashFor({ screen: 'detail', kind: 'host', id: host.id }) }, [
    el('span', { class: 'host-chip__photo', 'aria-hidden': 'true', text: initials(host.name) || 'H' }),
    el('span', { class: 'host-chip__name', text: host.name }),
    el('span', { class: 'host-chip__count', text: eventsCount(host.count) }),
  ]);
}

/** A category tile with its count; a button, since it filters the page. */
export function categoryTile(category, count, chosen = false) {
  return el('button', { type: 'button', class: 'cat-tile', 'aria-pressed': String(chosen), 'data-category': category.id, style: `--tone:${categoryTone(category.id)}` }, [
    el('span', { class: 'cat-tile__name', text: category.name }),
    el('span', { class: 'cat-tile__count', text: String(count) }),
  ]);
}
