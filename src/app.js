// Starts the app: finds out whether someone is signed in, shows the right
// screen for the address, and keeps both in step.

import { parseRoute, resolveRoute, hashFor, PROTECTED_SCREENS, SHOWCASE_SCREENS, WIDE_SCREENS, FULL_SCREENS } from './router.js';
import { currentSession, onAuthChange } from './auth/api.js';
import { saveNext, takeNext } from './next.js';
import { el, brand } from './dom.js';
import { switchDiscoverSide } from './discoverside.js';
import { forgetViewer } from './viewer.js';
import { updateTabBar } from './tabbar.js';
import { reclaim, setSignedIn } from './music/deck.js';
import { startFresh } from './fresh.js';
import { clearSignInReason } from './gate.js';
import { updatePlayerBar } from './music/nowplaying.js';
import { installOnScreen } from './install.js';

// Each screen's code is fetched the first time that screen is opened, so the
// app starts with only what the first screen needs (4 Dec: it used to load
// every screen before showing anything). `warmUp` below fetches the rest in
// the background once the first screen is up.
const SCREENS = {
  discover: () => import('./screens/discover.js').then((m) => m.renderDiscover),
  detail: () => import('./screens/detail.js').then((m) => m.renderDetail),
  signup: () => import('./screens/signup.js').then((m) => m.renderSignUp),
  signin: () => import('./screens/signin.js').then((m) => m.renderSignIn),
  forgot: () => import('./screens/forgot.js').then((m) => m.renderForgot),
  'new-password': () => import('./screens/newpassword.js').then((m) => m.renderNewPassword),
  profile: () => import('./screens/profile.js').then((m) => m.renderProfile),
  'my-events': () => import('./screens/myevents.js').then((m) => m.renderMyEvents),
  payouts: () => import('./screens/payouts.js').then((m) => m.renderPayouts),
  'admin-payouts': () => import('./screens/adminpayouts.js').then((m) => m.renderAdminPayouts),
  'new-event': () => import('./screens/newevent.js').then((m) => m.renderNewEvent),
  review: () => import('./screens/review.js').then((m) => m.renderReview),
  admin: () => import('./screens/admin.js').then((m) => m.renderAdmin),
  finance: () => import('./screens/finance.js').then((m) => m.renderFinance),
  feed: () => import('./screens/feed.js').then((m) => m.renderFeed),
  search: () => import('./screens/search.js').then((m) => m.renderSearch),
  reminders: () => import('./screens/reminders.js').then((m) => m.renderReminders),
  tickets: () => import('./screens/tickets.js').then((m) => m.renderTickets),
  order: () => import('./screens/order.js').then((m) => m.renderOrder),
  scan: () => import('./screens/scan.js').then((m) => m.renderScan),
  stalls: () => import('./screens/stalls.js').then((m) => m.renderStalls),
  sellers: () => import('./screens/sellers.js').then((m) => m.renderSellers),
  door: () => import('./screens/door.js').then((m) => m.renderDoor),
  play: () => import('./screens/playinvite.js').then((m) => m.renderPlayInvite),
  take: () => import('./screens/take.js').then((m) => m.renderTake),
  'my-music': () => import('./screens/mymusic.js').then((m) => m.renderMyMusic),
  'new-track': () => import('./screens/newtrack.js').then((m) => m.renderNewTrack),
  'edit-track': () => import('./screens/newtrack.js').then((m) => m.renderNewTrack),
  'edit-event': () => import('./screens/newevent.js').then((m) => m.renderNewEvent),
  terms: () => import('./screens/legal.js').then((m) => m.renderTerms),
  privacy: () => import('./screens/legal.js').then((m) => m.renderPrivacy),
};

/**
 * Once the first screen is showing, fetch the app's other files quietly, a few
 * at a time, so the next screen opens at once and every file comes from the
 * same version as this page (the service worker saves them).
 */
let warmed = false;
function warmUp() {
  if (warmed) return;
  warmed = true;
  let files;
  try {
    files = Object.values(JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports);
  } catch {
    return;
  }
  const next = () => {
    const url = files.shift();
    if (!url) return;
    fetch(url).catch(() => {}).finally(() => setTimeout(next, 40));
  };
  const begin = () => { next(); next(); next(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(begin, { timeout: 4000 });
  else setTimeout(begin, 2500);
}


const root = document.getElementById('app');

let session = null;
let latestRender = 0;

function navigate(hash) {
  window.location.hash = hash;
}

function loadingScreen() {
  return [brand(), el('p', { class: 'lead', role: 'status', text: 'Loading…' })];
}

/** The page frame a screen uses: narrow, wide, full, or beside the moving panel. */
function frameFor(screen) {
  document.body.classList.toggle('with-showcase', SHOWCASE_SCREENS.includes(screen));
  document.body.classList.toggle('wide', WIDE_SCREENS.includes(screen));
  document.body.classList.toggle('full', FULL_SCREENS.includes(screen));
}

async function show() {
  // A song whose video makes its sound must not stop when its page goes away.
  reclaim();
  const asked = parseRoute(window.location.hash);
  const signedIn = session !== null;
  setSignedIn(signedIn);
  if (signedIn) clearSignInReason();
  const route = resolveRoute(asked, signedIn);

  if (route.screen !== asked.screen) {
    if (!signedIn && PROTECTED_SCREENS.includes(asked.screen)) {
      // A signed-out person clicked an item: remember it, ask them to log in,
      // and bring them back to it afterwards.
      saveNext(hashFor(asked));
      navigate(hashFor(route));
    } else {
      // A signed-in person on a log-in screen: go to what they wanted, else Discover.
      navigate(takeNext() ?? hashFor(route));
    }
    return;
  }

  frameFor(route.screen);
  updateTabBar(route);
  updatePlayerBar(route);

  // Events <-> Music while Discover is on the screen: both sides are already
  // there, so show the other one now instead of loading the screen again.
  if (route.screen === 'discover' && switchDiscoverSide(route.id, session?.user?.id ?? null)) {
    latestRender += 1;
    window.scrollTo(0, 0);
    return;
  }

  // Screens that fetch data are slow; if the person moves on meanwhile,
  // only the newest screen may be drawn.
  const thisRender = ++latestRender;
  if (root.childElementCount === 0) root.replaceChildren(...loadingScreen());

  let content;
  try {
    // The screen's code (fetched on first use), then the screen itself.
    const render = await SCREENS[route.screen]();
    content = await render({ session, navigate, kind: route.kind, id: route.id });
  } catch {
    // Most often the connection dropped while the screen was loading.
    const retry = el('button', { type: 'button', class: 'button button--primary', text: 'Try again' });
    retry.addEventListener('click', show);
    const home = el('a', { href: '#/', class: 'button button--quiet', text: 'Back to Discover' });
    content = [
      brand(),
      el('h1', { class: 'title', text: 'This screen could not be shown' }),
      el('p', { class: 'message message--error', role: 'alert', text: navigator.onLine === false ? 'You are offline. Connect to the internet and try again.' : 'Something went wrong while loading it. Check your connection and try again.' }),
      el('div', { class: 'link-row' }, [retry, home]),
    ];
  }
  if (thisRender !== latestRender) return;

  root.replaceChildren(...content);
  root.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  warmUp();
  // The first screen is in place, with its own side menu: see start().
  document.body.classList.remove('starting');
  // On Discover, offer to install the app where the device can.
  installOnScreen(route.screen);
}

/**
 * Paystack sends the payer back to the app's address with "?order=<id>" or
 * "?boost=<id>". Turn that into the right screen and tidy the address bar.
 */
function arriveFromPayment() {
  const params = new URLSearchParams(window.location.search);
  const order = params.get('order');
  const boost = params.get('boost');
  if (order && /^[0-9a-f-]{36}$/.test(order)) {
    window.history.replaceState(null, '', `${window.location.pathname}#/order/${order}`);
  } else if (boost && /^[0-9a-f-]{36}$/.test(boost)) {
    // My events confirms the boost's payment when it opens.
    try {
      window.sessionStorage.setItem('boost-to-confirm', boost);
    } catch {
      // Without storage the webhook still switches the boost on.
    }
    window.history.replaceState(null, '', `${window.location.pathname}#/my-events`);
  }
}

async function start() {
  arriveFromPayment();
  // The frame of the screen asked for, before "Loading…" is drawn, so the page
  // does not jump sideways when the screen arrives (performance review, Dec 2026).
  const first = parseRoute(window.location.hash).screen;
  frameFor(first);
  // On laptops these screens have the menu down the left side: keep its room
  // while "Loading…" shows, until the first screen is in place.
  document.body.classList.toggle('starting', WIDE_SCREENS.includes(first) || FULL_SCREENS.includes(first));
  root.replaceChildren(...loadingScreen());
  try {
    session = await currentSession();
    if (session !== null) {
      // Arriving already signed in, for example from the link in the
      // confirmation email: go to the item they clicked before, if any.
      const next = takeNext();
      if (next) navigate(next);
    }
    await onAuthChange((event, newSession) => {
      const before = session?.user?.id ?? null;
      const after = newSession?.user?.id ?? null;
      session = newSession;
      // The library also reports routine events, such as refreshing the session
      // when the tab regains focus. Redrawing then would wipe a half-filled form,
      // so only redraw when who is signed in has changed.
      if (event !== 'PASSWORD_RECOVERY' && before === after) return;
      // A different person now (logged in, logged out, or another account):
      // start fresh, with nothing from the last person showing.
      if (after !== before) startFresh();
      forgetViewer();
      // Deferred, because the accounts library must finish its own work
      // before the app asks it for anything else.
      setTimeout(() => {
        if (event === 'PASSWORD_RECOVERY') {
          navigate('#/new-password');
        } else if (before === null && after !== null) {
          // Just signed in, possibly from the link in the confirmation email:
          // go to the item they asked for, if there was one.
          const next = takeNext();
          if (next) navigate(next);
        } else if (after === null) {
          // Just logged out: back to Discover.
          navigate('#/');
        }
        show();
      }, 0);
    });
  } catch {
    // The accounts service could not be reached. Browsing still works, and the
    // log-in screens show a clear error when the person tries to use them.
    session = null;
  }
  window.addEventListener('hashchange', show);
  watchConnection();
  show();
}

/**
 * A bar across the top while the device is offline, so a screen that will not
 * load is not a mystery. It goes by itself when the connection is back.
 */
function watchConnection() {
  const bar = el('p', { class: 'offline-bar', role: 'status', text: 'You are offline. Some things will not load until you are back online.' });
  bar.hidden = navigator.onLine !== false;
  document.body.prepend(bar);
  window.addEventListener('offline', () => { bar.hidden = false; });
  window.addEventListener('online', () => { bar.hidden = true; });
}

// The start-up files loaded: tells the reload-once guard in index.html that the app started.
window.__plusespotStarted = true;
start();

// Lets people add the app to their home screen and open it with a weak connection.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // The app still works without it; it just will not open offline.
    });
  });
}
