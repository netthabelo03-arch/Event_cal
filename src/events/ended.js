// Events leave Discover the moment they end, also while Discover stays open
// (an installed app brought back from the background keeps its page). Promoted
// events leave the Featured strip and the grids then too (8 Dec 2026).

/** When an event is over: its end, or its start when it has no end. */
export function endsAt(event) {
  return Date.parse(event.ends_at ?? event.starts_at);
}

/** The events not over yet. */
export function stillOn(events, now = Date.now()) {
  return events.filter((event) => endsAt(event) > now);
}

/** Milliseconds until the next of these events ends, or null when none will. */
export function msUntilNextEnd(events, now = Date.now()) {
  const ends = events.map(endsAt).filter((end) => Number.isFinite(end) && end > now);
  return ends.length === 0 ? null : Math.min(...ends) - now;
}

/** Look again at least this often, so a phone that slept through an end still catches it. */
export const LOOK_AGAIN_MS = 10 * 60 * 1000;

/**
 * Call onEnded with the events still on whenever one of them ends, and when
 * the app comes back to the front. Stops by itself once node leaves the page.
 * @param {() => object[]} getEvents  the events on the screen now
 * @param {(left: object[]) => void} onEnded
 * @param {HTMLElement} node
 */
export function watchEnds(getEvents, onEnded, node, clock = () => Date.now()) {
  let seen = false;
  let misses = 0;
  let timer = null;
  function stop() {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
  }
  function check() {
    clearTimeout(timer);
    if (!node.isConnected) {
      // Not on the page yet, or the screen was left.
      misses += 1;
      if (seen || misses > 5) stop();
      else timer = setTimeout(check, 1000);
      return;
    }
    seen = true;
    const now = clock();
    const events = getEvents();
    const left = stillOn(events, now);
    if (left.length !== events.length) onEnded(left);
    const wait = msUntilNextEnd(left, now);
    timer = setTimeout(check, wait === null ? LOOK_AGAIN_MS : Math.min(wait + 500, LOOK_AGAIN_MS));
  }
  document.addEventListener('visibilitychange', check);
  check();
  return stop;
}
