// "Get tickets" on a song, an artist page or the music home opens the event
// already at its ticket box, not at the top of the event page.

const KEY = 'plusespot.go-tickets';

/** Note that the next event page to open should go straight to its tickets. */
export function goToTickets(eventId) {
  try {
    window.sessionStorage.setItem(KEY, eventId);
  } catch {
    // Without storage the event page opens at the top, as usual.
  }
}

/** Whether this event page should open at its tickets (asked once). */
export function takeGoToTickets(eventId) {
  try {
    const wanted = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return wanted === eventId;
  } catch {
    return false;
  }
}
