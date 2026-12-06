// The bar at the bottom of the screen on a phone: Reminders first, then
// Discover, Music, Feed and Tickets (Music and the Feed only while switched on), one tap from anywhere. On a laptop the side menu does this job, so
// CSS hides the bar from 1024px wide. It is not shown on screens that fill the
// whole window (the feed) or on the door scanner.

import { el, icon } from './dom.js';
import { shownTabs } from './switches.js';

// A compass for Discover, headphones for Music, a play button in a frame for
// the Feed, a bell for Reminders, and a ticket with its tear line for Tickets.
export const TABS = [
  { id: 'reminders', text: 'Reminders', href: '#/reminders', svg: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>' },
  { id: 'discover', text: 'Discover', href: '#/events', svg: '<circle cx="12" cy="12" r="10"></circle><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"></path>' },
  { id: 'music', text: 'Music', href: '#/music', svg: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"></path>' },
  { id: 'feed', text: 'Feed', href: '#/feed', svg: '<rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="m10 8.5 5.5 3.5-5.5 3.5z"></path>' },
  { id: 'tickets', text: 'Tickets', href: '#/tickets', svg: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"></path><path d="M13 5v2M13 11v2M13 17v2"></path>' },
];

/** Screens without the bar: the door scanners and the guest-artist page. The feed keeps it (4 Dec), so Discover, Music and Tickets stay one tap away. */
export const NO_TAB_SCREENS = ['door', 'scan', 'play'];

/** Which tab a screen belongs to, or null. */
export function tabFor(route) {
  if (!route) return null;
  if (route.screen === 'discover') return route.id === 'music' ? 'music' : 'discover';
  if (route.screen === 'detail' && (route.kind === 'track' || route.kind === 'artist')) return 'music';
  if (route.screen === 'feed') return 'feed';
  if (route.screen === 'reminders') return 'reminders';
  if (route.screen === 'tickets' || route.screen === 'order') return 'tickets';
  return null;
}

/** Whether a screen shows the bar. */
export function showsTabBar(route) {
  return !NO_TAB_SCREENS.includes(route?.screen);
}

let bar = null;

/** Put the bar on the page once, then mark the current tab on every screen. */
export function updateTabBar(route) {
  if (!bar) {
    bar = el('nav', { class: 'tabbar', 'aria-label': 'Main' }, shownTabs(TABS).map((tab) => el('a', {
      href: tab.href, class: 'tabbar__item', 'data-tab': tab.id,
    }, [el('span', { class: 'tabbar__icon' }, [icon(tab.svg, 22)]), el('span', { class: 'tabbar__text', text: tab.text })])));
    document.body.append(bar);
  }
  bar.hidden = !showsTabBar(route);
  const current = tabFor(route);
  for (const item of bar.children) {
    if (item.dataset.tab === current) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}
