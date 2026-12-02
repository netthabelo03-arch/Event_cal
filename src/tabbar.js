// The bar at the bottom of the screen on a phone: Discover, Music, Feed and
// Tickets, one tap from anywhere. On a laptop the side menu does this job, so
// CSS hides the bar from 1024px wide. It is not shown on screens that fill the
// whole window (the feed) or on the door scanner.

import { el, icon } from './dom.js';

export const TABS = [
  { id: 'discover', text: 'Discover', href: '#/events', svg: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"></path>' },
  { id: 'music', text: 'Music', href: '#/music', svg: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>' },
  { id: 'feed', text: 'Feed', href: '#/feed', svg: '<rect x="5" y="3" width="14" height="18" rx="3"></rect><path d="M10 9l5 3-5 3z"></path>' },
  { id: 'tickets', text: 'Tickets', href: '#/tickets', svg: '<path d="M3 8a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 0 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z"></path>' },
];

/** Screens without the bar: the full-screen feed and the door scanners. */
export const NO_TAB_SCREENS = ['feed', 'door', 'scan', 'play'];

/** Which tab a screen belongs to, or null. */
export function tabFor(route) {
  if (!route) return null;
  if (route.screen === 'discover') return route.id === 'music' ? 'music' : 'discover';
  if (route.screen === 'detail' && (route.kind === 'track' || route.kind === 'artist')) return 'music';
  if (route.screen === 'feed') return 'feed';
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
    bar = el('nav', { class: 'tabbar', 'aria-label': 'Main' }, TABS.map((tab) => el('a', {
      href: tab.href, class: 'tabbar__item', 'data-tab': tab.id,
    }, [icon(tab.svg, 22), el('span', { text: tab.text })])));
    document.body.append(bar);
  }
  bar.hidden = !showsTabBar(route);
  const current = tabFor(route);
  for (const item of bar.children) {
    if (item.dataset.tab === current) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}
