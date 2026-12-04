// The tickets box on an event page: each ticket type with a - and + button,
// the total, and the button that starts paying.

import { askToSignIn } from '../gate.js';
import { listTicketTypes, startCheckout } from './api.js';
import { formatRand, availabilityLabel, cartSummary, maxFor, buyLabel, checkoutErrorMessage, remaining, buyable, meterPercent, ticketTone, HELD_NOTE, eventSales, eventSalesLabel, salesTone } from './rules.js';
import { orderPrice, refundNotice } from '../rules/fees.js';
import { el, icon, whileBusy } from '../dom.js';

const MINUS = '<path d="M5 12h14"></path>';
const PLUS = '<path d="M12 5v14M5 12h14"></path>';

/**
 * @param {{ onChange?: (cart: { count: number, totalCents: number }) => void }} options
 *   onChange hears every change to the basket (the phone's sticky pay bar).
 * The box's `buy` button is exposed as `node.buy`, so another button can press it.
 */
export async function ticketsBox(event, navigate, signedIn = true, { onChange = null } = {}) {
  let types;
  try {
    types = await listTicketTypes(event.id);
  } catch {
    return null;
  }
  if (types.length === 0) return null;

  const quantities = {};
  const rows = [];
  const total = el('p', { class: 'tickets__total', role: 'status' });
  const message = el('p', { class: 'field__error', role: 'alert' });
  message.hidden = true;
  const buy = el('button', { type: 'button', class: 'button button--primary' });

  function update() {
    for (const { type, count, minus, plus } of rows) {
      const chosen = quantities[type.id] ?? 0;
      count.textContent = String(chosen);
      minus.disabled = chosen === 0;
      plus.disabled = chosen >= maxFor(type, quantities);
    }
    const summary = cartSummary(types, quantities);
    const price = orderPrice(summary.totalCents);
    total.textContent = summary.count === 0 ? ''
      : price.bookingFeeCents === 0 ? `Total: ${formatRand(price.totalCents)}`
        : `Tickets ${formatRand(price.subtotalCents)} + booking fee ${formatRand(price.bookingFeeCents)} = ${formatRand(price.totalCents)}`;
    buy.textContent = buyLabel(summary.count, price.totalCents);
    buy.disabled = summary.count === 0;
    onChange?.({ count: summary.count, totalCents: price.totalCents });
  }

  for (const type of types) {
    const count = el('span', { class: 'stepper__count', 'aria-live': 'polite' });
    const minus = el('button', { type: 'button', class: 'stepper__button', 'aria-label': `One fewer ${type.name} ticket` }, [icon(MINUS, 18)]);
    const plus = el('button', { type: 'button', class: 'stepper__button', 'aria-label': `One more ${type.name} ticket` }, [icon(PLUS, 18)]);
    minus.addEventListener('click', () => {
      quantities[type.id] = Math.max(0, (quantities[type.id] ?? 0) - 1);
      update();
    });
    plus.addEventListener('click', () => {
      quantities[type.id] = Math.min(maxFor(type, quantities), (quantities[type.id] ?? 0) + 1);
      update();
    });
    const label = availabilityLabel(type);
    rows.push({ type, count, minus, plus });
    const soldOut = remaining(type) === 0;
    rows.at(-1).node = el('li', { class: `ticket-type ticket-type--${ticketTone(type)}${soldOut ? ' ticket-type--sold-out' : ''}` }, [
      el('span', { class: 'ticket-type__text' }, [
        el('span', { class: 'ticket-type__name', text: type.name }),
        el('span', { class: 'ticket-type__price', text: formatRand(type.price_cents) }),
        // A number shows only from 75% (in steps); before that the bar and a few words.
        ...(label ? [
          el('span', { class: 'sold-meter', role: 'img', 'aria-label': label }, [
            el('span', { class: 'sold-meter__fill', style: `width:${meterPercent(type)}%` }),
          ]),
          el('span', { class: `event-row__meta${soldOut ? ' sold-meter__label--out' : ''}`, text: label }),
        ] : []),
        // Tickets are left but all being paid for by others right now.
        ...(!soldOut && buyable(type) === 0 ? [el('span', { class: 'event-row__meta sold-meter__label--held', text: HELD_NOTE })] : []),
      ]),
      el('span', { class: 'stepper' }, [minus, count, plus]),
    ]);
  }

  buy.addEventListener('click', async () => {
    message.hidden = true;
    const summary = cartSummary(types, quantities);
    if (summary.count === 0) return;
    // Anyone can choose tickets; paying needs an account, so the tickets go to the right person.
    if (!signedIn) {
      askToSignIn('tickets', `#/event/${event.id}`);
      return;
    }
    let result = null;
    let problem = null;
    await whileBusy(buy, summary.totalCents === 0 ? 'Getting your tickets…' : 'Opening payment…', async () => {
      try {
        result = await startCheckout(event.id, summary.items);
      } catch (error) {
        problem = error;
      }
    });
    if (problem) {
      update();
      message.textContent = checkoutErrorMessage(problem.code);
      message.hidden = false;
      return;
    }
    if (result.status === 'paid' || result.demo === true) {
      // Free tickets are ready; demo payments are taken on the order screen.
      navigate(`#/order/${result.order_id}`);
    } else if (typeof result.authorization_url === 'string' && result.authorization_url.startsWith('https://checkout.paystack.com/')) {
      // Paystack's own secure page takes the card details; it sends the person back here afterwards.
      window.location.assign(result.authorization_url);
    } else {
      update();
      message.textContent = checkoutErrorMessage('');
      message.hidden = false;
    }
  });

  update();
  // "Selling fast · 82% gone" next to the heading, from all the types together.
  const sales = eventSales(types);
  const salesLabel = eventSalesLabel(sales);
  const node = el('section', { class: 'stack tickets' }, [
    el('div', { class: 'tickets__head' }, [
      el('h2', { class: 'section__title', text: 'Tickets' }),
      ...(salesLabel ? [el('span', { class: `chip chip--${salesTone(sales)}`, text: salesLabel })] : []),
    ]),
    el('ul', { class: 'ticket-types' }, rows.map((row) => row.node)),
    total,
    message,
    buy,
    el('p', { class: 'event-row__meta', text: 'Your tickets appear in My tickets after paying. The booking fee covers the card payment.' }),
    // Said plainly before paying, including when refunds are already closed.
    ((notice) => el('p', { class: `refund-notice refund-notice--${notice.tone}`, text: notice.text }))(refundNotice(event)),
  ]);
  node.buy = buy;
  return node;
}
