// Cards for real events and hosts, shared by Discover, Search and host pages.

import { clipUrl } from './api.js';
import { eventPicture } from './photos.js';
import { formatWhen } from './rules.js';
import { upcomingLabel } from './discovery.js';
import { initials } from '../sample.js';
import { hashFor } from '../router.js';
import { el } from '../dom.js';

/**
 * A card for a real event: its clip (or first photo) stands where the picture goes.
 * @returns {Promise<{ node: HTMLElement, video: HTMLVideoElement | null }>}
 */
export async function eventCard(event) {
  // Its video, or its first photo when it has no video (038).
  const { node: art, video } = await eventPicture(event, 'card__art card__clip', clipUrl);
  const node = el('a', { class: 'card card--event', href: hashFor({ screen: 'detail', kind: 'event', id: event.id }) }, [
    art,
    ...(event.promoted ? [el('span', { class: 'card__tag', text: 'Promoted' })] : []),
    el('span', { class: 'card__title', text: event.title }),
    el('span', { class: 'card__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}` }),
  ]);
  return { node, video };
}

/** A card for a real host, from hostsFrom(). */
export function hostCard(host) {
  return el('a', { class: 'card card--host', href: hashFor({ screen: 'detail', kind: 'host', id: host.id }) }, [
    el('span', { class: 'card__art', 'aria-hidden': 'true', text: initials(host.name) || 'H' }),
    el('span', { class: 'card__title', text: host.name }),
    el('span', { class: 'card__meta', text: upcomingLabel(host.count) }),
  ]);
}
