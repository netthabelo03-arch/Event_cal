// The bar at the top of signed-in screens: the app name on the left and,
// on the right, the person's name. Clicking the name opens a small menu
// with Profile and Log out. On a laptop (1024px and wider) the same menu sits
// down the left side of the screen instead, always open.

import { isHost, isArtist } from './roles.js';
import { signOut } from './auth/api.js';
import { friendlyAuthError } from './auth/errors.js';
import { el, icon, brand, whileBusy } from './dom.js';
import { themeButton } from './theme.js';
import { shownSides, NOW } from './switches.js';

const CHEVRON = '<path d="M6 9l6 6 6-6"></path>';

/** Discover's two sides in the laptop side menu, each with its own colour (see app.css). */
export const DISCOVER_LINKS = [
  { side: 'events', text: 'Events', svg: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4M8 3v4M3 10h18"></path>' },
  { side: 'music', text: 'Music', svg: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>' },
];
const SEARCH = '<circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path>';

function searchButton() {
  return el('a', { href: '#/search', class: 'icon-button', 'aria-label': 'Search events' }, [icon(SEARCH, 20)]);
}

/**
 * The name to show on the menu button: first name, else the part of the
 * email before "@", else "Account".
 */
export function displayName(profile, session) {
  const first = String(profile?.full_name ?? '').trim().split(/\s+/)[0];
  if (first) return first;
  const emailName = String(session?.user?.email ?? '').split('@')[0];
  return emailName || 'Account';
}

/**
 * The links shown in the account menu, above Log out.
 * @returns {{ href: string, text: string }[]}
 */
export function menuLinks(profile, admin, on = NOW) {
  const links = [{ href: '#/profile', text: 'Profile' }, { href: '#/tickets', text: 'My tickets' }, { href: '#/reminders', text: 'My reminders' }];
  if (isHost(profile)) links.push({ href: '#/my-events', text: 'My events' });
  if (on.music && isArtist(profile)) links.push({ href: '#/my-music', text: 'My music' });
  // Sellers (050): their applications and the events that want sellers.
  if (profile?.also_seller === true) links.push({ href: '#/stalls', text: 'My stalls' });
  if (admin === true) links.push({ href: '#/admin', text: 'Admin overview' }, { href: '#/review', text: 'Review inbox' }, { href: '#/finance', text: 'Finance' }, { href: '#/admin-payouts', text: 'Payouts' });
  return links;
}

/**
 * The top bar. Signed out it offers Sign up and Log in; signed in it shows
 * the person's name with the account menu.
 * @returns {HTMLElement}
 */
export function topBar({ profile, session, admin = false }) {
  if (!session) {
    const signUp = el('a', { href: '#/signup', class: 'topbar__link', text: 'Sign up' });
    const logIn = el('a', { href: '#/signin', class: 'button button--primary button--small', text: 'Log in' });
    return el('header', { class: 'topbar' }, [brand(), el('div', { class: 'topbar__actions' }, [searchButton(), themeButton(), signUp, logIn]), guestSideMenu()]);
  }

  const name = displayName(profile, session);

  const button = el('button', {
    type: 'button',
    class: 'user-menu__button',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-label': `Account menu for ${name}`,
  }, [el('span', { class: 'user-menu__name', text: name }), icon(CHEVRON, 16)]);

  // Links in the menu depend on who is signed in: hosts get their events, admins the review queue.
  const links = menuLinks(profile, admin).map(({ href, text }) => el('a', { href, class: 'user-menu__item', role: 'menuitem', text }));
  const logOutItem = el('button', { type: 'button', class: 'user-menu__item user-menu__item--danger', role: 'menuitem', text: 'Log out' });
  const error = el('p', { class: 'user-menu__error', role: 'alert' });
  error.hidden = true;

  const list = el('div', { class: 'user-menu__list', role: 'menu' }, [...links, logOutItem, error]);
  list.hidden = true;

  const menu = el('div', { class: 'user-menu' }, [button, list]);

  function onOutsideClick(event) {
    if (!menu.contains(event.target)) close();
  }
  function onKey(event) {
    if (event.key === 'Escape') {
      close();
      button.focus();
    }
  }
  function open() {
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onKey);
  }
  function close() {
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onOutsideClick);
    document.removeEventListener('keydown', onKey);
  }

  button.addEventListener('click', () => (list.hidden ? open() : close()));
  for (const link of links) link.addEventListener('click', close);
  logOutItem.addEventListener('click', () => whileBusy(logOutItem, 'Logging out…', async () => {
    error.hidden = true;
    try {
      await signOut();
      close();
      // The app goes back to Discover by itself once signed out.
    } catch (problem) {
      error.textContent = friendlyAuthError(problem);
      error.hidden = false;
    }
  }));

  return el('header', { class: 'topbar' }, [brand(), el('div', { class: 'topbar__actions' }, [searchButton(), themeButton(), menu]), sideMenu({ name, profile, admin })]);
}

/**
 * The account menu as a panel down the left side, for laptops. CSS shows it
 * from 1024px wide and hides the dropdown button there.
 */
/** Discover's two sides as side-menu links, each in its own colour. */
function sideLinks(here) {
  return shownSides(DISCOVER_LINKS).map(({ side, text, svg }) => el('a', {
    href: `#/${side}`,
    class: `side-menu__item side-menu__item--${side}`,
    'data-side': side,
    ...(here === `#/${side}` ? { 'aria-current': 'page' } : {}),
  }, [el('span', { class: 'side-menu__icon', 'aria-hidden': 'true' }, [icon(svg, 18)]), el('span', { text })]));
}

/**
 * The laptop side menu before signing in: Events and Music, then Log in and
 * Create account, over a slowly moving background (still for people who ask
 * their device for less motion).
 */
function guestSideMenu() {
  const here = typeof location === 'object' ? location.hash || '#/' : '#/';
  return el('nav', { class: 'side-menu side-menu--guest', 'aria-label': 'Menu' }, [
    el('div', { class: 'side-menu__motion', 'aria-hidden': 'true' }, [
      el('span', { class: 'side-menu__blob side-menu__blob--one' }),
      el('span', { class: 'side-menu__blob side-menu__blob--two' }),
      el('span', { class: 'side-menu__blob side-menu__blob--three' }),
    ]),
    el('p', { class: 'side-menu__hello', text: NOW.music ? 'Events and music near you' : 'Events near you' }),
    el('div', { class: 'side-menu__list side-menu__list--discover', role: 'group', 'aria-label': 'Discover' }, sideLinks(here)),
    el('div', { class: 'side-menu__account' }, [
      el('a', { href: '#/signin', class: 'button button--primary side-menu__button', text: 'Log in' }),
      el('a', { href: '#/signup', class: 'button button--quiet side-menu__button', text: 'Create account' }),
    ]),
  ]);
}

function sideMenu({ name, profile, admin }) {
  const here = typeof location === 'object' ? location.hash || '#/' : '#/';
  const links = menuLinks(profile, admin).map(({ href, text }) => el('a', {
    href,
    class: 'side-menu__item',
    ...(href === here ? { 'aria-current': 'page' } : {}),
    text,
  }));
  const logOut = el('button', { type: 'button', class: 'side-menu__item side-menu__item--danger', text: 'Log out' });
  const error = el('p', { class: 'user-menu__error', role: 'alert' });
  error.hidden = true;
  logOut.addEventListener('click', () => whileBusy(logOut, 'Logging out…', async () => {
    error.hidden = true;
    try {
      await signOut();
    } catch (problem) {
      error.textContent = friendlyAuthError(problem);
      error.hidden = false;
    }
  }));
  // Discover's two sides, each in its own colour (on a phone they are the buttons at the top of Discover).
  const sides = sideLinks(here);
  return el('nav', { class: 'side-menu', 'aria-label': 'Menu' }, [
    el('span', { class: 'side-menu__avatar', 'aria-hidden': 'true', text: name.charAt(0).toUpperCase() }),
    el('span', { class: 'side-menu__name', text: name }),
    el('div', { class: 'side-menu__list side-menu__list--discover', role: 'group', 'aria-label': 'Discover' }, sides),
    el('div', { class: 'side-menu__list' }, [...links, logOut, error]),
  ]);
}
