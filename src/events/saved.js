// The live events from the last visit, kept on the device so Discover can show
// them at once while the fresh list is fetched. Live events are public, so
// nothing private is kept here.

const KEY = 'plusespot.live-events';

/** Saved lists older than this are not shown. */
export const SAVED_FOR_MS = 12 * 60 * 60 * 1000;

/** The saved events still worth showing: saved recently, and not ended since. */
export function usable(saved, now = Date.now()) {
  if (!saved || !Array.isArray(saved.events) || !(now - saved.at < SAVED_FOR_MS) || now < saved.at) return null;
  return saved.events.filter((event) => Date.parse(event.ends_at ?? event.starts_at) > now);
}

/** Whether two lists would look the same on Discover (same events, same details, same order). */
export function sameEvents(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The events saved on this device, or null. */
export function savedEvents(now = Date.now()) {
  try {
    return usable(JSON.parse(localStorage.getItem(KEY) ?? 'null'), now);
  } catch {
    return null;
  }
}

export function saveEvents(events, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: now, events }));
  } catch {
    // Private browsing or a full store: the next visit just waits for the list.
  }
}
