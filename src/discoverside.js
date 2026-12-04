// Which side of Discover (Events or Music) is on the screen, and a way to
// change it at once. Kept apart from the Discover screen so the app's start-up
// code can use it without loading that screen's code.

let onScreen = null;

/** Discover tells this module it is on the screen. */
export function setDiscoverOnScreen(state) {
  onScreen = state;
}

/**
 * Change Discover's side at once when Discover is already on the screen for
 * this person: Music in the bottom bar must not wait for the events and songs
 * to be fetched again. False when Discover has to be drawn (not on screen,
 * someone else signed in, or the same side asked again).
 */
export function switchDiscoverSide(id, userId = null) {
  if (!onScreen || !onScreen.view.isConnected || onScreen.userId !== userId) return false;
  if (!onScreen.sides.includes(id) || onScreen.side() === id) return false;
  onScreen.show(id);
  return true;
}
