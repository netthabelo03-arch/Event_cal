// Starts the app: finds out whether someone is signed in, shows the right
// screen for the address, and keeps both in step.

import { parseRoute, resolveRoute, hashFor, PROTECTED_SCREENS, SHOWCASE_SCREENS, WIDE_SCREENS, FULL_SCREENS } from './router.js';
import { currentSession, onAuthChange } from './auth/api.js';
import { saveNext, takeNext } from './next.js';
import { el, brand } from './dom.js';
import { renderDiscover, switchDiscoverSide } from './screens/discover.js';
import { renderDetail } from './screens/detail.js';
import { renderSignUp } from './screens/signup.js';
import { renderSignIn } from './screens/signin.js';
import { renderForgot } from './screens/forgot.js';
import { renderNewPassword } from './screens/newpassword.js';
import { renderProfile } from './screens/profile.js';
import { renderMyEvents } from './screens/myevents.js';
import { renderPayouts } from './screens/payouts.js';
import { renderNewEvent } from './screens/newevent.js';
import { renderReview } from './screens/review.js';
import { renderAdmin } from './screens/admin.js';
import { renderFinance } from './screens/finance.js';
import { renderFeed } from './screens/feed.js';
import { renderSearch } from './screens/search.js';
import { renderReminders } from './screens/reminders.js';
import { renderTickets } from './screens/tickets.js';
import { renderOrder } from './screens/order.js';
import { renderScan } from './screens/scan.js';
import { renderDoor } from './screens/door.js';
import { renderPlayInvite } from './screens/playinvite.js';
import { renderMyMusic } from './screens/mymusic.js';
import { renderNewTrack } from './screens/newtrack.js';
import { renderTerms, renderPrivacy } from './screens/legal.js';
import { forgetViewer } from './viewer.js';
import { updateTabBar } from './tabbar.js';
import { reclaim, setSignedIn } from './music/deck.js';
import { startFresh } from './fresh.js';
import { clearSignInReason } from './gate.js';
import { updatePlayerBar } from './music/nowplaying.js';

const SCREENS = {
  discover: renderDiscover,
  detail: renderDetail,
  signup: renderSignUp,
  signin: renderSignIn,
  forgot: renderForgot,
  'new-password': renderNewPassword,
  profile: renderProfile,
  'my-events': renderMyEvents,
  payouts: renderPayouts,
  'new-event': renderNewEvent,
  review: renderReview,
  admin: renderAdmin,
  finance: renderFinance,
  feed: renderFeed,
  search: renderSearch,
  reminders: renderReminders,
  tickets: renderTickets,
  order: renderOrder,
  scan: renderScan,
  door: renderDoor,
  play: renderPlayInvite,
  'my-music': renderMyMusic,
  'new-track': renderNewTrack,
  'edit-track': renderNewTrack,
  'edit-event': renderNewEvent,
  terms: renderTerms,
  privacy: renderPrivacy,
};

const root = document.getElementById('app');

let session = null;
let latestRender = 0;

function navigate(hash) {
  window.location.hash = hash;
}

function loadingScreen() {
  return [brand(), el('p', { class: 'lead', role: 'status', text: 'Loading…' })];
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

  document.body.classList.toggle('with-showcase', SHOWCASE_SCREENS.includes(route.screen));
  document.body.classList.toggle('wide', WIDE_SCREENS.includes(route.screen));
  document.body.classList.toggle('full', FULL_SCREENS.includes(route.screen));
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
  const pending = SCREENS[route.screen]({ session, navigate, kind: route.kind, id: route.id });
  if (pending instanceof Promise && root.childElementCount === 0) root.replaceChildren(...loadingScreen());

  let content;
  try {
    content = await pending;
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

// Every file loaded: tells the reload-once guard in index.html that the app started.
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
