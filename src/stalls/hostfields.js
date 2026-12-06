// "Sellers wanted": the switch and four fields a Host fills in for an event's
// stalls. Used when promoting an event and on the Host's Sellers screen.

import { el, field } from '../dom.js';
import { checkStallSetup } from './rules.js';

/**
 * @param {{ price_cents: number, quantity: number, admits: number, wanted: string | null, open?: boolean } | null} offer the stalls as saved, if any
 * @returns {{ node: HTMLElement, check: () => { ok: boolean, on: boolean, values?: object } }}
 */
export function stallFields(offer = null, idPrefix = 'stall') {
  const on = el('input', { type: 'checkbox', id: `${idPrefix}-on`, class: 'switch__input' });
  on.checked = offer !== null && offer.open !== false;
  const price = field({ id: `${idPrefix}-price`, label: 'Price of one stall (rand)', value: offer ? String(offer.price_cents / 100) : '' });
  price.input.inputMode = 'decimal';
  const quantity = field({ id: `${idPrefix}-quantity`, label: 'Stalls available', value: offer ? String(offer.quantity) : '' });
  quantity.input.inputMode = 'numeric';
  const admits = field({ id: `${idPrefix}-admits`, label: 'People one stall lets in', value: offer ? String(offer.admits) : '2' });
  admits.input.inputMode = 'numeric';
  const wanted = field({ id: `${idPrefix}-wanted`, label: 'What you are looking for (optional)', value: offer?.wanted ?? '' });
  wanted.input.maxLength = 200;
  wanted.input.placeholder = 'Food, drinks, crafts';

  const details = el('div', { class: 'stall-setup__fields' }, [
    price.node,
    el('p', { class: 'field__hint', text: 'You decide the amount. Use 0 for a free stall.' }),
    quantity.node,
    admits.node,
    el('p', { class: 'field__hint', text: 'The seller and their helpers, scanned in at the door on one stall ticket.' }),
    wanted.node,
    el('p', { class: 'field__hint', text: 'You approve each seller before they pay. Only people registered as sellers see stalls; Goers never do.' }),
  ]);
  const show = () => { details.hidden = !on.checked; };
  on.addEventListener('change', show);
  show();

  const node = el('section', { class: 'stall-setup', 'aria-label': 'Sellers' }, [
    el('label', { class: 'switch-row', for: on.id }, [
      el('span', { class: 'switch-row__words' }, [
        el('span', { class: 'switch-row__title', text: 'Sellers wanted' }),
        el('span', { class: 'switch-row__text', text: 'Let people apply to sell at this event' }),
      ]),
      on,
      el('span', { class: 'switch-track', 'aria-hidden': 'true' }),
    ]),
    details,
  ]);

  function check() {
    if (!on.checked) return { ok: true, on: false };
    const result = checkStallSetup({ price: price.input.value, quantity: quantity.input.value, admits: admits.input.value, wanted: wanted.input.value });
    price.setError(result.errors.price);
    quantity.setError(result.errors.quantity);
    admits.setError(result.errors.admits);
    wanted.setError(result.errors.wanted);
    return { ok: result.ok, on: true, values: result.values };
  }

  return { node, check };
}
