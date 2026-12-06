// "I also sell at events", on Profile: a switch and three details. Any
// account can be a seller as well as what it already is.

import { el, field, messageBox, whileBusy } from '../dom.js';
import { mySeller, saveSeller } from './api.js';
import { checkSeller, cleanSellerPhone, stallErrorMessage } from './rules.js';

/**
 * @param {{ user: { id: string } }} session
 * @param {(isSeller: boolean) => void} onSaved told after each save, so the menu can gain or lose "My stalls"
 */
export async function sellerSection(session, onSaved = () => {}) {
  let saved;
  try {
    saved = await mySeller(session.user.id);
  } catch {
    return null;
  }

  const on = el('input', { type: 'checkbox', id: 'seller-on', class: 'switch__input' });
  on.checked = saved.also_seller === true;
  const name = field({ id: 'seller-name', label: 'Business or stall name', value: saved.seller_name ?? '' });
  name.input.maxLength = 60;
  const goods = field({ id: 'seller-goods', label: 'What you sell', value: saved.seller_goods ?? '' });
  goods.input.maxLength = 200;
  goods.input.placeholder = 'Braai plates, pap, cold drinks';
  const phone = field({ id: 'seller-phone', label: 'Contact number', type: 'tel', autocomplete: 'tel', value: saved.seller_phone ?? '' });
  const message = messageBox();
  const save = el('button', { type: 'submit', class: 'button button--primary', text: 'Save' });

  const details = el('div', { class: 'seller-box__fields' }, [
    name.node, goods.node, phone.node,
    el('p', { class: 'field__hint', text: 'Your number is shown only to Hosts you apply to.' }),
  ]);
  const show = () => { details.hidden = !on.checked; };
  on.addEventListener('change', show);
  show();

  const form = el('form', { class: 'seller-box', novalidate: '', 'aria-label': 'Selling at events' }, [
    el('label', { class: 'switch-row', for: on.id }, [
      el('span', { class: 'switch-row__words' }, [
        el('span', { class: 'switch-row__title', text: 'I also sell at events' }),
        el('span', { class: 'switch-row__text', text: 'Food, drinks, clothing, crafts and more' }),
      ]),
      on,
      el('span', { class: 'switch-track', 'aria-hidden': 'true' }),
    ]),
    details,
    message.node,
    save,
    el('p', { class: 'field__hint', text: 'Your account stays the same. Being a seller adds "My stalls" to your menu, where you find events that want sellers.' }),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.clear();
    if (on.checked) {
      const errors = checkSeller({ name: name.input.value, goods: goods.input.value, phone: phone.input.value });
      name.setError(errors?.name ?? null);
      goods.setError(errors?.goods ?? null);
      phone.setError(errors?.phone ?? null);
      if (errors) return;
    }
    await whileBusy(save, 'Saving…', async () => {
      try {
        await saveSeller({ on: on.checked, name: name.input.value.trim(), goods: goods.input.value.trim(), phone: cleanSellerPhone(phone.input.value) });
        message.show(on.checked ? 'Saved. You can now apply for stalls: open My stalls in the menu.' : 'Saved. You are no longer listed as a seller.', 'success');
        onSaved(on.checked);
      } catch (error) {
        message.show(stallErrorMessage(error?.code));
      }
    });
  });

  return form;
}
