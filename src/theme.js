// The light and dark versions of the site. The choice is kept on the device;
// without one the site opens light. index.html sets <html data-theme> before
// the first paint (so there is no flash); this file changes it afterwards.
// The colours themselves are in theme/tokens.css.

import { el, icon } from './dom.js';

export const THEME_KEY = 'plusespot.theme';
export const THEMES = ['light', 'dark'];
export const DEFAULT_THEME = 'light';

/** The browser bar's colour for each version (the page's ground colour). */
export const THEME_COLOURS = { light: '#f7f5f0', dark: '#0a0a0a' };

/** A known version, the default otherwise. */
export function themeOf(value) {
  return THEMES.includes(value) ? value : DEFAULT_THEME;
}

/** The other version. */
export function otherTheme(theme) {
  return themeOf(theme) === 'light' ? 'dark' : 'light';
}

/** What the switch says: it names the version it changes to. */
export function switchLabel(theme) {
  return themeOf(theme) === 'light' ? 'Switch to the dark version' : 'Switch to the light version';
}

export function storedTheme() {
  try {
    return themeOf(localStorage.getItem(THEME_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Show a version now: the page's colours and the browser bar. */
export function applyTheme(theme) {
  const chosen = themeOf(theme);
  document.documentElement.dataset.theme = chosen;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOURS[chosen]);
  return chosen;
}

/** Show a version and remember it on this device. */
export function setTheme(theme) {
  const chosen = applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, chosen);
  } catch {
    // Private browsing: the version still changes, until the page is reloaded.
  }
  return chosen;
}

const SUN = '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path>';
const MOON = '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>';

/** The round button in the top bar: a moon while light, a sun while dark. */
export function themeButton() {
  const button = el('button', { type: 'button', class: 'icon-button theme-button' });
  function show() {
    const theme = themeOf(document.documentElement.dataset.theme);
    button.replaceChildren(icon(theme === 'light' ? MOON : SUN, 20));
    button.setAttribute('aria-label', switchLabel(theme));
    button.title = switchLabel(theme);
  }
  button.addEventListener('click', () => {
    setTheme(otherTheme(document.documentElement.dataset.theme));
    // Every such button on the page (top bar, side menu) follows.
    for (const other of document.querySelectorAll('.theme-button')) other.dispatchEvent(new Event('themechange'));
  });
  button.addEventListener('themechange', show);
  show();
  return button;
}
