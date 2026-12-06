// Keeps the page steady while someone scrolls. Things that move by themselves
// (the Featured strip taking turns, the headline changing) wait until the
// finger is off the screen and the page has stopped: moving them in the middle
// of a scroll makes a phone's page judder.

/** How long after the last touch or scroll the page counts as still moving. */
export const SETTLE_MS = 1500;

let lastMoved = 0;
let watching = false;

function moved() {
  lastMoved = Date.now();
}

function watch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  for (const name of ['scroll', 'touchstart', 'touchmove', 'wheel']) {
    window.addEventListener(name, moved, { passive: true, capture: true });
  }
}

/** Whether the person is scrolling or touching the page now, or was a moment ago. */
export function pageMoving(now = Date.now(), last = lastMoved) {
  watch();
  return now - last < SETTLE_MS;
}

/** Whether any of this element is on the screen. Unknown (no layout yet) counts as on screen. */
export function onScreen(node, viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight) {
  if (!node || typeof node.getBoundingClientRect !== 'function') return true;
  const box = node.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return true;
  return box.bottom > 0 && box.top < viewportHeight;
}

watch();
