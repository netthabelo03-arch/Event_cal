// Sellers, for the Host of one event: switch stalls on and set the price,
// then answer each seller who applies. Nobody else sees this list.

import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, messageBox, whileBusy } from '../dom.js';
import { getHostedEvent } from '../tickets/api.js';
import { formatWhen } from '../events/rules.js';
import { formatRand } from '../tickets/rules.js';
import { stallFields } from '../stalls/hostfields.js';
import { stallOffer, saveEventStalls, eventApplications, answerStall } from '../stalls/api.js';
import { applicationState, applicationCents, STATE_LABEL, stallWords, payByWords, hostTotals, stallErrorMessage } from '../stalls/rules.js';

function applicationRow(application, redraw) {
  const state = applicationState(application);
  const cents = applicationCents(application);
  const message = el('p', { class: 'field__error', role: 'alert' });
  message.hidden = true;
  const facts = [application.goods, stallWords(application.quantity), cents === 0 ? 'free' : formatRand(cents)];
  if (state === 'approved') facts.push(`to pay by ${payByWords(application.pay_by)}`);
  const row = el('div', { class: 'seller-row' }, [
    el('div', { class: 'stall-card__top' }, [
      el('div', { class: 'stall-card__names' }, [
        el('span', { class: 'stall-card__title', text: application.seller_name }),
        el('span', { class: 'stall-card__meta', text: facts.join(' · ') }),
        el('a', { class: 'stall-card__meta seller-row__phone', href: `tel:${application.seller_phone.replace(/[^0-9+]/g, '')}`, text: application.seller_phone }),
      ]),
      ...(state === 'waiting' ? [] : [el('span', { class: `stall-state stall-state--${state}`, text: state === 'approved' ? 'To pay' : STATE_LABEL[state] })]),
    ]),
  ]);
  if (state === 'waiting') {
    const answer = (yes, text, busy, style) => {
      const button = el('button', { type: 'button', class: `button button--${style} button--small`, text });
      button.addEventListener('click', async () => {
        message.hidden = true;
        await whileBusy(button, busy, async () => {
          try {
            await answerStall(application.id, yes);
            redraw();
          } catch (error) {
            message.textContent = stallErrorMessage(error?.code);
            message.hidden = false;
          }
        });
      });
      return button;
    };
    row.append(el('div', { class: 'seller-row__answers' }, [answer(true, 'Approve', 'Approving…', 'primary'), answer(false, 'Decline', 'Declining…', 'quiet')]), message);
  }
  return row;
}

export async function renderSellers({ session, id }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/my-events', 'Back to My events');
  back.className = 'text-link';
  const head = [topBar({ profile, session, admin }), back, el('h1', { class: 'title', text: 'Sellers' })];

  let event;
  try {
    event = await getHostedEvent(id, session.user.id);
  } catch {
    return [...head, el('p', { class: 'message message--error', role: 'alert', text: 'This could not be loaded. Check your connection and try again.' })];
  }
  if (!event) return [...head, el('p', { class: 'notice', text: 'Only the Host of an event can see its sellers.' })];

  const totals = el('div', { class: 'seller-totals' });
  const lists = el('div', { class: 'stall-list' });
  const setup = el('div', { class: 'stall-setup-holder' });

  async function draw() {
    let offer;
    let applications;
    try {
      [offer, applications] = await Promise.all([stallOffer(id), eventApplications(id)]);
    } catch {
      lists.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: 'The sellers could not be loaded. Check your connection and try again.' }));
      return;
    }

    // The switch and the price.
    const fields = stallFields(offer, 'sellers');
    const message = messageBox();
    const save = el('button', { type: 'button', class: 'button button--primary', text: 'Save' });
    save.addEventListener('click', async () => {
      message.clear();
      const check = fields.check();
      if (!check.ok) return;
      await whileBusy(save, 'Saving…', async () => {
        try {
          await saveEventStalls(id, check.on ? { on: true, ...check.values } : { on: false });
          await draw();
        } catch (error) {
          message.show(stallErrorMessage(error?.code));
        }
      });
    });
    setup.replaceChildren(fields.node, message.node, save);

    const sums = hostTotals(applications);
    totals.replaceChildren(...(offer ? [
      [`${offer.taken} of ${offer.quantity}`, 'stalls taken'],
      [String(sums.toAnswer), 'to answer'],
      [sums.paidCents === 0 ? 'R0' : formatRand(sums.paidCents), 'paid so far'],
    ] : []).map(([number, words]) => el('div', { class: 'seller-total' }, [el('span', { class: 'seller-total__number', text: number }), el('span', { class: 'seller-total__words', text: words })])));

    const group = (title, states, empty) => {
      const rows = applications.filter((application) => states.includes(applicationState(application)));
      if (rows.length === 0 && !empty) return null;
      return el('section', { class: 'seller-group', 'aria-label': title }, [
        el('h2', { class: 'seller-group__title', text: title }),
        ...(rows.length === 0 ? [el('p', { class: 'stall-card__text', text: empty })] : rows.map((application) => applicationRow(application, draw))),
      ]);
    };
    lists.replaceChildren(...[
      offer || applications.length > 0 ? group('Waiting for your answer', ['waiting'], 'Nobody is waiting. New applications show here.') : null,
      group('Approved', ['approved', 'paid'], null),
      group('No longer taking a stall', ['declined', 'withdrawn', 'expired', 'refunded'], null),
    ].filter(Boolean));
  }
  await draw();

  return [...head,
    el('p', { class: 'lead', text: `${event.title} · ${formatWhen(event.starts_at)} · only you see this list` }),
    // On a laptop: the numbers and the applications on the left, the settings on the right.
    el('div', { class: 'sellers-page' }, [el('div', { class: 'sellers-page__main' }, [totals, lists]), setup]),
  ];
}
