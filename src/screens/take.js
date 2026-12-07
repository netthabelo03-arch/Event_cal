// A ticket someone sent by link (054): "#/ticket/<link>". Anyone who opens the
// link sees what it is for. Taking the ticket needs an account: it then moves
// to this person's My tickets with a code of its own, and leaves the sender's.
// A ticket taken this way cannot be sent on.

import { shareInfo, claimShare, shareErrorMessage, shareStateMessage } from '../tickets/share.js';
import { askToSignIn } from '../gate.js';
import { formatWhen } from '../events/rules.js';
import { brand, el, whileBusy, linkTo } from '../dom.js';

export async function renderTake({ session, id }) {
  const closed = (text) => [brand(), el('h1', { class: 'title', text: 'Ticket link' }), el('p', { class: 'lead', text }), el('p', { class: 'link-row' }, [linkTo('#/events', 'See what is on')])];
  let info;
  try {
    info = await shareInfo(id);
  } catch (error) {
    return closed(shareErrorMessage(error));
  }
  if (!info || info.status === 'unknown') return closed(shareStateMessage('unknown'));

  const what = [
    el('p', { class: 'caption', text: `${info.from_name} sent you a ticket` }),
    el('h1', { class: 'title', text: info.event_title }),
    el('p', { class: 'lead', text: `${formatWhen(info.starts_at)} · ${info.venue}${info.city ? `, ${info.city}` : ''}` }),
    el('p', { class: 'chip chip--good take__type', text: info.ticket_type ?? 'Ticket' }),
  ];
  if (info.status === 'yours') {
    const open = linkTo(`#/tickets/${info.event_id}`, 'Open My tickets');
    open.className = 'button button--primary';
    return [brand(), ...what, el('p', { class: 'message', text: shareStateMessage('yours') }), open];
  }
  if (info.status !== 'open') return [brand(), ...what, el('p', { class: 'message message--error', role: 'alert', text: shareStateMessage(info.status) })];

  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  const how = el('p', { class: 'field__hint', text: 'The ticket moves to your My tickets, where its QR code changes every 45 seconds. Show it there at the door: a picture of it will not work. You cannot send it on to someone else.' });
  if (!session) {
    const logIn = el('button', { type: 'button', class: 'button button--primary', text: 'Log in to take the ticket' });
    logIn.addEventListener('click', () => askToSignIn('ticket', `#/ticket/${id}`));
    return [brand(), ...what, how, logIn, el('p', { class: 'field__hint', text: 'New here? Create a free account from the log-in screen. If you are asked to confirm your email, open this link again afterwards.' })];
  }
  const take = el('button', { type: 'button', class: 'button button--primary', text: 'Take this ticket' });
  take.addEventListener('click', () => whileBusy(take, 'Moving the ticket…', async () => {
    problem.hidden = true;
    try {
      const eventId = await claimShare(id);
      window.location.hash = `#/tickets/${eventId}`;
    } catch (error) {
      problem.textContent = shareErrorMessage(error);
      problem.hidden = false;
    }
  }));
  return [brand(), ...what, how, problem, take];
}
