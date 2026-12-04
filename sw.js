// Service worker: makes the app installable and lets it open when offline.
// The page itself (index.html) always comes from the network first, so people
// get the newest version; the app's files, whose addresses carry their
// version, come from the saved copy. Without a connection everything falls
// back to what is saved.

const CACHE = 'event-cal-shell-v24';

// Event photos: kept on the device once seen, so a return visit does not
// download them again. A photo's address never changes (each upload gets a
// new name). Videos are not kept: they are large and are played in pieces.
const PICTURES = 'plusespot-pictures-v1';
const MOST_PICTURES = 200;
const PICTURE = /\/storage\/v1\/object\/public\/photos\/.+\.(jpe?g|png|webp)$/i;

/** Keep a photo; when there are too many, drop the ones saved first. */
async function keepPicture(request, response) {
  const cache = await caches.open(PICTURES);
  await cache.put(request, response);
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - MOST_PICTURES))) await cache.delete(old);
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE && name !== PICTURES).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/** Save a good answer; for a versioned file, drop the older versions of it. */
async function keep(request, response) {
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
  const url = new URL(request.url);
  if (!url.searchParams.has('v')) return;
  for (const old of await cache.keys()) {
    const oldUrl = new URL(old.url);
    if (oldUrl.pathname === url.pathname && oldUrl.search !== url.search) await cache.delete(old);
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;

  // An event photo from storage: the saved copy if there is one, else fetch and save it.
  // (A photo fetched by an <img> comes back "opaque": it can be saved and shown, though not read.)
  if (url.origin !== self.location.origin) {
    if (!PICTURE.test(url.pathname) || request.headers.has('range')) return;
    event.respondWith(
      caches.open(PICTURES).then((cache) => cache.match(request)).then((saved) => saved ?? fetch(request).then((response) => {
        if (response.ok || response.type === 'opaque') keepPicture(request, response.clone());
        return response;
      })),
    );
    return;
  }

  // Files with a versioned address (?v=<hash of their contents>) never change:
  // a saved copy is the file. Answer from the saved copy at once, without
  // asking the server (4 Dec: asking for all of them on every visit made the
  // app slow to start on a slow line). A new version has a new address, which
  // index.html names, so it is fetched once and saved.
  if (url.searchParams.has('v')) {
    event.respondWith(
      caches.match(request).then((saved) => saved ?? fetch(request).then((response) => {
        if (response.ok) keep(request, response.clone());
        return response;
      })),
    );
    return;
  }

  event.respondWith(
    // Everything else (index.html first of all): the network first. "no-cache"
    // makes the browser check with the server every time, so a new version of
    // the app is picked up at once instead of after the browser's own cache
    // expires (up to 10 minutes on GitHub Pages).
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) keep(request, response.clone());
        return response;
      })
      .catch(() => caches.match(request).then((saved) => saved ?? Response.error())),
  );
});

// Phone notifications sent by the reminder sender (Sprint 4).
// A notification is also what a paired smart watch shows (the phone passes it
// on), so it is kept short enough to read at a glance on a small face.
const short = (text, most) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > most ? `${clean.slice(0, most - 1).trimEnd()}…` : clean;
};

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const url = typeof data.url === 'string' ? data.url : self.registration.scope;
  const ticketUrl = typeof data.ticketUrl === 'string' ? data.ticketUrl : null;
  event.waitUntil(self.registration.showNotification(short(typeof data.title === 'string' ? data.title : 'plusespot', 60), {
    body: short(typeof data.body === 'string' ? data.body : '', 120),
    icon: 'icons/icon-192.png',
    // The small one-colour mark for the status bar and the watch.
    badge: 'icons/badge-96.png',
    // A newer message about the same event takes the older one's place, and buzzes again.
    ...(typeof data.tag === 'string' ? { tag: data.tag, renotify: true } : {}),
    timestamp: Date.now(),
    vibrate: [80, 40, 80],
    // Buttons, where the phone or watch shows them: the ticket first for someone who holds one.
    actions: [...(ticketUrl ? [{ action: 'ticket', title: 'Show ticket' }] : []), { action: 'open', title: 'Open event' }],
    data: { url, ticketUrl },
  }));
});

// Tapping the notification opens the event, reusing an open app window if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // "Show ticket" goes to the ticket; the notification itself, or "Open event", to the event.
  const wanted = (event.action === 'ticket' && event.notification.data?.ticketUrl) || event.notification.data?.url || self.registration.scope;
  // Only open addresses inside this app.
  const url = new URL(wanted, self.registration.scope);
  const target = url.href.startsWith(self.registration.scope) ? url.href : self.registration.scope;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.navigate(target).catch(() => {});
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
