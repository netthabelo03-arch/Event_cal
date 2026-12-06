// The stall box on an event page. Only a registered seller gets one (the
// database gives nobody else the stall); a Goer sees the page with tickets only.

import { el, icon, whileBusy } from '../dom.js';
import { formatRand } from '../tickets/rules.js';
import { stallOffer, applyForStall, mySeller } from './api.js';
import { stallsLeft, stallWords, admitsWords, stallErrorMessage, PAY_HOURS } from './rules.js';

const MINUS = '<path d="M5 12h14"></path>';
const PLUS = '<path d="M12 5v14M5 12h14"></path>';

/**
 * @param {{ id: string, host_id: string }} event
 * @param {string | null} viewerId
 * @param {{ also_seller?: boolean } | null} profile
 * @returns {Promise<HTMLElement | null>}
 */
export async function stallBox(event, viewerId, profile) {
  if (!viewerId || profile?.also_seller !== true || event.host_id === viewerId) return null;
  let offer;
  let seller;
  try {
    [offer, seller] = await Promise.all([stallOffer(event.id), mySeller(viewerId)]);
  } catch {
    return null;
  }
  if (!offer) return null;

  const left = stallsLeft(offer);
  const head = [
    el('span', { class: 'stall-box__tag', text: 'For sellers' }),
    el('div', { class: 'stall-box__top' }, [
      el('h2', { class: 'stall-box__title', text: 'A stall at this event' }),
      el('span', { class: 'stall-box__price', text: offer.price_cents === 0 ? 'Free' : formatRand(offer.price_cents) }),
    ]),
    el('p', { class: 'stall-box__facts', text: `${left} of ${offer.quantity} ${offer.quantity === 1 ? 'stall' : 'stalls'} left · each stall ${admitsWords(offer.admits)}` }),
  ];
  if (offer.wanted) head.push(el('p', { class: 'stall-box__facts', text: `The Host is looking for: ${offer.wanted}` }));
  const node = el('section', { class: 'stall-box', id: 'stall', 'aria-label': 'Stalls for sellers' }, head);

  if (!offer.open || left === 0) {
    node.append(el('p', { class: 'stall-box__note', text: left === 0 ? 'All the stalls are taken.' : 'The Host is not taking more sellers.' }), el('a', { href: '#/stalls', class: 'text-link', text: 'Open My stalls' }));
    return node;
  }

  let wanted = 1;
  const count = el('span', { class: 'stepper__count', 'aria-live': 'polite' });
  const minus = el('button', { type: 'button', class: 'stepper__button', 'aria-label': 'One stall fewer' }, [icon(MINUS, 18)]);
  const plus = el('button', { type: 'button', class: 'stepper__button', 'aria-label': 'One stall more' }, [icon(PLUS, 18)]);
  const goods = el('input', { id: 'stall-goods', class: 'input', type: 'text', maxlength: '200' });
  goods.value = seller.seller_goods ?? '';
  const total = el('span', { class: 'stall-box__sum' });
  const message = el('p', { class: 'field__error', role: 'alert' });
  message.hidden = true;
  const apply = el('button', { type: 'button', class: 'button button--primary' });

  function update() {
    count.textContent = String(wanted);
    minus.disabled = wanted <= 1;
    plus.disabled = wanted >= left;
    total.textContent = offer.price_cents === 0 ? 'Free' : formatRand(wanted * offer.price_cents);
    apply.textContent = `Apply for ${stallWords(wanted)}`;
  }
  minus.addEventListener('click', () => { wanted = Math.max(1, wanted - 1); update(); });
  plus.addEventListener('click', () => { wanted = Math.min(left, wanted + 1); update(); });

  apply.addEventListener('click', async () => {
    message.hidden = true;
    if (goods.value.trim().length < 2) {
      message.textContent = 'Say what you will sell at this event.';
      message.hidden = false;
      return;
    }
    let problem = null;
    await whileBusy(apply, 'Sending…', async () => {
      try {
        await applyForStall(event.id, wanted, goods.value.trim());
      } catch (error) {
        problem = error;
      }
    });
    if (problem) {
      update();
      message.textContent = stallErrorMessage(problem.code);
      message.hidden = false;
      return;
    }
    form.replaceWith(el('div', { class: 'stall-box__done', role: 'status' }, [
      el('p', { class: 'stall-box__note', text: `Sent to the Host: ${stallWords(wanted)}. Nothing is paid yet. If the Host says yes you have ${PAY_HOURS} hours to pay.` }),
      el('a', { href: '#/stalls', class: 'button button--quiet', text: 'Open My stalls' }),
    ]));
  });

  const form = el('div', { class: 'stall-box__form' }, [
    el('div', { class: 'stall-box__row' }, [el('span', { class: 'stall-box__label', text: 'How many stalls' }), el('div', { class: 'stepper' }, [minus, count, plus])]),
    el('label', { class: 'field__label', for: 'stall-goods', text: 'What will you sell here?' }),
    goods,
    el('div', { class: 'stall-box__row stall-box__row--total' }, [el('span', { text: 'Total if approved' }), total]),
    message,
    apply,
    el('p', { class: 'stall-box__note', text: `Nothing is paid now. The Host answers first; if it is a yes you have ${PAY_HOURS} hours to pay.` }),
  ]);
  node.append(form);
  update();
  return node;
}
