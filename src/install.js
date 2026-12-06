// "Install plusespot": puts the app on the phone's home screen or the laptop's
// desktop, straight from the browser. No app store.
//
// Android and laptops (Chrome, Edge): the browser offers an install and we
// show our own button for it. iPhone and iPad: the browser has no such offer,
// so we show the two taps that do it (Share, then Add to Home Screen).

import { el } from './dom.js';

/** A "Not now" is remembered for this long, then the card may show again. */
export const ASK_AGAIN_DAYS = 14;
const LATER_KEY = 'plusespot.install-later';

/**
 * How this device can install the app, if at all.
 * @param {{ standalone: boolean, hasPrompt: boolean, ios: boolean }} device
 * @returns {'installed' | 'button' | 'ios' | 'none'}
 */
export function installWay({ standalone, hasPrompt, ios }) {
  if (standalone) return 'installed';
  if (hasPrompt) return 'button';
  if (ios) return 'ios';
  return 'none';
}

/** Whether the card may show now: only where installing is possible, and not within ASK_AGAIN_DAYS of a "Not now". */
export function mayOffer(way, laterAt, now = Date.now()) {
  if (way !== 'button' && way !== 'ios') return false;
  if (!Number.isFinite(laterAt) || laterAt <= 0) return true;
  return now - laterAt > ASK_AGAIN_DAYS * 24 * 60 * 60 * 1000;
}

/** iPhone, iPad or iPod (an iPad may call itself a Mac, but has a touch screen). */
export function isIos(userAgent, platform = '', touchPoints = 0) {
  return /iphone|ipad|ipod/i.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1);
}

function device(win = window) {
  const standalone = win.matchMedia?.('(display-mode: standalone)').matches === true || win.navigator.standalone === true;
  return { standalone, hasPrompt: Boolean(win.__installPrompt), ios: isIos(win.navigator.userAgent, win.navigator.platform, win.navigator.maxTouchPoints) };
}

function laterAt() {
  try { return Number(localStorage.getItem(LATER_KEY)); } catch { return 0; }
}

/** Ask the browser to install. @returns {Promise<boolean>} whether the person said yes */
async function install() {
  const offer = window.__installPrompt;
  if (!offer) return false;
  offer.prompt();
  const choice = await offer.userChoice.catch(() => null);
  // The browser lets each offer be used once.
  window.__installPrompt = null;
  return choice?.outcome === 'accepted';
}

const IOS_STEPS = 'Tap the Share button at the bottom of Safari, then "Add to Home Screen".';

let card = null;

function removeCard() {
  card?.remove();
  card = null;
}

/**
 * The small card on Discover offering the app. Shown where the device can
 * install it, gone on other screens, and quiet for two weeks after "Not now".
 */
export function offerInstall(screen) {
  const way = installWay(device());
  if (screen !== 'discover' || !mayOffer(way, laterAt())) {
    removeCard();
    return;
  }
  if (card) return;
  const later = el('button', { type: 'button', class: 'button button--quiet button--small', text: way === 'ios' ? 'Got it' : 'Not now' });
  later.addEventListener('click', () => {
    try { localStorage.setItem(LATER_KEY, String(Date.now())); } catch { /* asked again next visit */ }
    removeCard();
  });
  const actions = [later];
  if (way === 'button') {
    const yes = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Install' });
    yes.addEventListener('click', () => {
      // The browser's own install window takes over from here.
      removeCard();
      install();
    });
    actions.unshift(yes);
  }
  card = el('aside', { class: 'install-card', 'aria-label': 'Install plusespot' }, [
    el('img', { class: 'install-card__icon', src: 'icons/icon-192.png', alt: '', width: '44', height: '44' }),
    el('div', { class: 'install-card__words' }, [
      el('span', { class: 'install-card__title', text: 'Get the plusespot app' }),
      el('span', { class: 'install-card__text', text: way === 'ios' ? IOS_STEPS : 'Opens from your home screen, full screen, with your tickets at hand.' }),
    ]),
    el('div', { class: 'install-card__actions' }, actions),
  ]);
  document.body.append(card);
}

/** The same offer as a section on Profile, for finding it later. Null where the app is installed or cannot be. */
export function installSection() {
  const way = installWay(device());
  if (way === 'installed' || way === 'none') return null;
  const parts = [
    el('h2', { class: 'install-box__title', text: 'Install the app' }),
    el('p', { class: 'field__hint', text: way === 'ios' ? IOS_STEPS : 'Put plusespot on your home screen or desktop. It opens full screen, like any app. No app store needed.' }),
  ];
  if (way === 'button') {
    const yes = el('button', { type: 'button', class: 'button button--primary', text: 'Install plusespot' });
    yes.addEventListener('click', async () => {
      if (await install()) section.replaceChildren(el('p', { class: 'message message--success', role: 'status', text: 'Installed. Look for plusespot on your home screen.' }));
    });
    parts.push(yes);
  }
  const section = el('section', { class: 'install-box', 'aria-label': 'Install the app' }, parts);
  return section;
}

let currentScreen = '';

// The browser's offer can arrive at any time (index.html keeps it); once installed, the card goes.
if (typeof window !== 'undefined') {
  window.addEventListener('plusespot-installable', () => offerInstall(currentScreen));
  window.addEventListener('appinstalled', () => { window.__installPrompt = null; removeCard(); });
}

/** Called by the app each time a screen is shown. */
export function installOnScreen(screen) {
  currentScreen = screen;
  offerInstall(screen);
}
