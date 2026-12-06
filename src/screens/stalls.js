// My stalls: a seller's applications (waiting, approved and to pay, paid with
// the stall ticket, or not taken) and the events that want sellers now.

import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, whileBusy } from '../dom.js';
import { formatWhen } from '../events/rules.js';
import { formatRand, checkoutErrorMessage } from '../tickets/rules.js';
import { myApplications, eventsWantingSellers, withdrawStall, payForStall } from '../stalls/api.js';
import { applicationState, applicationCents, STATE_LABEL, stallWords, admitsWords, payByWords, stallsLeft, stallErrorMessage, PAY_HOURS } from '../stalls/rules.js';

function applicationCard(application, navigate, redraw) {
  const state = applicationState(application);
  const event = application.events;
  const cents = applicationCents(application);
  const body = [];
  const message = el('p', { class: 'field__error', role: 'alert' });
  message.hidden = true;

  const takeBack = () => {
    const button = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Take back' });
    button.addEventListener('click', async () => {
      await whileBusy(button, 'Taking back…', async () => {
        try {
          await withdrawStall(application.id);
          redraw();
        } catch (error) {
          message.textContent = stallErrorMessage(error?.code);
          message.hidden = false;
        }
      });
    });
    return button;
  };

  if (state === 'waiting') {
    body.push(el('p', { class: 'stall-card__text', text: 'Sent to the Host. Their answer will show here. Nothing is paid yet.' }), takeBack());
  } else if (state === 'approved') {
    const pay = el('button', { type: 'button', class: 'button button--primary', text: cents === 0 ? 'Take the stall (free)' : `Pay ${formatRand(cents)}` });
    pay.addEventListener('click', async () => {
      message.hidden = true;
      let result = null;
      let problem = null;
      await whileBusy(pay, 'One moment…', async () => {
        try {
          result = await payForStall(application);
        } catch (error) {
          problem = error;
        }
      });
      if (problem) {
        message.textContent = problem.code === 'stall_not_approved' ? stallErrorMessage(problem.code) : checkoutErrorMessage(problem.code);
        message.hidden = false;
      } else if (result.status === 'paid' || result.demo === true) {
        navigate(`#/order/${result.order_id}`);
      } else if (typeof result.authorization_url === 'string' && result.authorization_url.startsWith('https://checkout.paystack.com/')) {
        // Paystack's own secure page takes the card details; it sends the person back here afterwards.
        window.location.assign(result.authorization_url);
      } else {
        message.textContent = checkoutErrorMessage('');
        message.hidden = false;
      }
    });
    body.push(el('p', { class: 'stall-card__text', text: `The Host said yes. Pay by ${payByWords(application.pay_by)} or the ${application.quantity === 1 ? 'stall goes' : 'stalls go'} back.` }), pay, takeBack());
  } else if (state === 'paid') {
    body.push(
      el('p', { class: 'stall-card__text', text: 'Paid. Your stall ticket is in My tickets: show its QR code at the door.' }),
      el('a', { href: `#/tickets/${application.event_id}`, class: 'button button--quiet button--small', text: 'Open the stall ticket' }),
    );
  } else if (state === 'refunded') {
    body.push(el('p', { class: 'stall-card__text', text: 'This stall was refunded.' }));
  } else if (state === 'expired') {
    body.push(el('p', { class: 'stall-card__text', text: `The ${PAY_HOURS} hours to pay ran out, so the ${application.quantity === 1 ? 'stall went' : 'stalls went'} back. You can apply again.` }), el('a', { href: `#/event/${application.event_id}`, class: 'text-link', text: 'Open the event' }));
  } else if (state === 'declined') {
    body.push(el('p', { class: 'stall-card__text', text: 'The Host did not take this application. Nothing was charged.' }));
  } else {
    body.push(el('p', { class: 'stall-card__text', text: 'You took this application back.' }));
  }

  return el('article', { class: 'stall-card' }, [
    el('div', { class: 'stall-card__top' }, [
      el('div', { class: 'stall-card__names' }, [
        el('a', { class: 'stall-card__title', href: `#/event/${application.event_id}`, text: event?.title ?? 'Event' }),
        el('span', { class: 'stall-card__meta', text: [event?.starts_at ? formatWhen(event.starts_at) : null, stallWords(application.quantity), cents === 0 ? 'free' : formatRand(cents)].filter(Boolean).join(' · ') }),
      ]),
      el('span', { class: `stall-state stall-state--${state}`, text: STATE_LABEL[state] }),
    ]),
    ...body,
    message,
  ]);
}

function wantedCard(row) {
  const left = stallsLeft(row);
  return el('a', { class: 'stall-card stall-card--link', href: `#/event/${row.event_id}` }, [
    el('div', { class: 'stall-card__top' }, [
      el('div', { class: 'stall-card__names' }, [
        el('span', { class: 'stall-card__title', text: row.title }),
        el('span', { class: 'stall-card__meta', text: [formatWhen(row.starts_at), row.venue, row.host_name ? `by ${row.host_name}` : null].filter(Boolean).join(' · ') }),
      ]),
      el('span', { class: 'stall-card__price', text: row.price_cents === 0 ? 'Free' : formatRand(row.price_cents) }),
    ]),
    el('p', { class: 'stall-card__text', text: `${left} of ${row.quantity} ${row.quantity === 1 ? 'stall' : 'stalls'} left · each ${admitsWords(row.admits)}${row.wanted ? ` · looking for: ${row.wanted}` : ''}` }),
  ]);
}

export async function renderStalls({ session, navigate }) {
  const { profile, admin } = await loadViewer(session);
  const head = [topBar({ profile, session, admin }), el('h1', { class: 'title', text: 'My stalls' })];

  if (profile?.also_seller !== true) {
    return [...head,
      el('p', { class: 'lead', text: 'Stalls are for people who sell at events: food, drinks, clothing, crafts and more.' }),
      el('p', { class: 'notice', text: 'To apply for a stall, switch on "I also sell at events" in your Profile.' }),
      el('a', { href: '#/profile', class: 'button button--primary', text: 'Open Profile' }),
    ];
  }

  const mine = el('section', { class: 'stall-list', 'aria-label': 'My applications' });
  const wanting = el('section', { class: 'stall-list', 'aria-label': 'Events that want sellers' });

  async function draw() {
    let applications;
    let events;
    try {
      [applications, events] = await Promise.all([myApplications(session.user.id), eventsWantingSellers()]);
    } catch {
      mine.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: 'Your stalls could not be loaded. Check your connection and try again.' }));
      return;
    }
    mine.replaceChildren(
      el('h2', { class: 'section__title', text: 'My applications' }),
      ...(applications.length === 0
        ? [el('p', { class: 'notice', text: 'You have not applied for a stall yet. Pick an event below.' })]
        : applications.map((application) => applicationCard(application, navigate, draw))),
    );
    wanting.replaceChildren(
      el('h2', { class: 'section__title', text: 'Events that want sellers' }),
      ...(events.length === 0
        ? [el('p', { class: 'notice', text: 'No event is asking for sellers right now. Check again soon.' })]
        : events.map(wantedCard)),
    );
  }
  await draw();

  // Side by side on a laptop: my applications, and the events that want sellers.
  return [...head, el('div', { class: 'stalls-page' }, [mine, wanting])];
}
