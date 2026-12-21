// My events: a host's own events with their review status, and the way in
// to posting a new one.

import { eventLikeCounts, eventLikesLabel } from '../events/likes.js';
import { isHost } from '../roles.js';
import { lineupPanel } from '../music/socialui.js';
import { listMyEvents, requestEventEnd, latestEndRequest, clipUrl } from '../events/api.js';
import { rotatingPicture } from '../events/rotator.js';
import { photoUrl } from '../events/photos.js';
import { addTicketTypes, cancelEvent, eventTakings, getMyPayout, setRefundDays } from '../tickets/api.js';
import { loadMyPayouts } from '../admin/payouts.js';
import { hostPayoutLine, levelText } from '../rules/payouts.js';
import { REFUND_CHOICES, refundPolicyLabel } from '../rules/fees.js';
import { ticketEditor } from '../tickets/editor.js';
import { formatRand, moneyErrorMessage } from '../tickets/rules.js';
import { DOOR_DEVICE_LIMIT, listDoorDevices, addDoorDevice, revokeDoorDevice, doorLink, doorErrorMessage, lastUsedLabel } from '../tickets/doors.js';
import { qrSvgForText } from '../tickets/qr.js';
import { startBoost, payDemoBoost, verifyBoost } from '../boosts/api.js';
import { BOOST_OPTIONS, boostedUntil, boostedLabel, boostErrorMessage } from '../boosts/rules.js';
import { statusOf, formatWhen, formatWhenRange, johannesburgParts, startsAtIso, checkExtension, extensionMessage, extensionStatus } from '../events/rules.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, whileBusy } from '../dom.js';
import { stillOn } from '../events/ended.js';

/**
 * "Add tickets" for an upcoming event that has none yet (for example one posted
 * before ticket sales existed). Opens the ticket editor in place.
 */
function addTicketsPanel(event) {
  const open = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Add tickets' });
  const panel = el('div', { class: 'stack' }, [open]);
  open.addEventListener('click', () => {
    const editor = ticketEditor();
    const message = el('p', { class: 'field__error', role: 'alert' });
    message.hidden = true;
    const save = el('button', { type: 'button', class: 'button button--primary', text: 'Save tickets' });
    const cancel = el('button', { type: 'button', class: 'text-link', text: 'Cancel' });
    cancel.addEventListener('click', () => panel.replaceChildren(open));
    save.addEventListener('click', async () => {
      message.hidden = true;
      const result = editor.check();
      if (!result.ok || result.types.length === 0) {
        message.textContent = result.types.length === 0 ? 'Add at least one ticket type.' : 'Fix the highlighted tickets and try again.';
        message.hidden = false;
        return;
      }
      let saved = false;
      await whileBusy(save, 'Saving…', async () => {
        try {
          await addTicketTypes(event.id, result.types);
          saved = true;
        } catch (error) {
          message.textContent = friendlyAuthError(error);
          message.hidden = false;
        }
      });
      if (saved) {
        const total = result.types.reduce((sum, type) => sum + type.quantity, 0);
        const when = event.status === 'live' ? 'They are on sale now.' : 'They go on sale when the event is approved.';
        panel.replaceChildren(el('p', { class: 'event-row__meta', role: 'status', text: `${total} tickets added. ${when}` }));
      }
    });
    panel.replaceChildren(editor.node, message, el('div', { class: 'link-row' }, [save, cancel]));
  });
  return panel;
}

/**
 * "Boost this clip" for a live, upcoming event: choose 1, 3 or 7 days, pay,
 * and the clip moves to the front as "Promoted". A second boost adds time.
 */
function boostPanel(event) {
  const status = el('span', { class: 'chip chip--good' });
  const showUntil = (until) => {
    status.hidden = !until;
    if (until) status.textContent = boostedLabel(until);
  };
  showUntil(boostedUntil(event.boosts));
  const open = el('button', { type: 'button', class: 'button button--quiet button--small', text: boostedUntil(event.boosts) ? 'Add more boost days' : 'Boost this clip' });
  const body = el('div', { class: 'stack' }, [open]);
  const panel = el('div', { class: 'stack boost' }, [status, body]);
  const reset = () => body.replaceChildren(open);

  const problem = el('p', { class: 'field__error', role: 'alert' });
  const fail = (text) => {
    problem.textContent = text;
    problem.hidden = false;
  };
  const done = (until) => {
    showUntil(until);
    open.textContent = 'Add more boost days';
    body.replaceChildren(el('p', { class: 'event-row__meta', role: 'status', text: 'Your clip now shows first, marked Promoted.' }), open);
  };

  open.addEventListener('click', () => {
    problem.hidden = true;
    const cancel = el('button', { type: 'button', class: 'text-link', text: 'Cancel' });
    cancel.addEventListener('click', reset);
    const choices = BOOST_OPTIONS.map((option) => {
      const button = el('button', { type: 'button', class: 'button button--quiet button--small', text: `${option.label} · ${formatRand(option.cents)}` });
      button.addEventListener('click', async () => {
        problem.hidden = true;
        let started = null;
        await whileBusy(button, 'Starting…', async () => {
          try {
            started = await startBoost(event.id, option.days);
          } catch (error) {
            fail(boostErrorMessage(error?.code));
          }
        });
        if (!started) return;
        if (started.authorization_url) {
          window.location.assign(started.authorization_url);
          return;
        }
        if (started.demo !== true) {
          fail(boostErrorMessage(''));
          return;
        }
        // Demo payments: no real money. The host taps Pay and the boost starts.
        const pay = el('button', { type: 'button', class: 'button button--primary', text: `Pay ${formatRand(started.amount_cents)} (demo)` });
        pay.addEventListener('click', async () => {
          problem.hidden = true;
          let paid = null;
          await whileBusy(pay, 'Paying…', async () => {
            try {
              paid = await payDemoBoost(started.boost_id);
            } catch {
              paid = null;
            }
          });
          if (paid?.status === 'paid') done(paid.ends_at);
          else fail('The demo payment did not go through. Please try again.');
        });
        body.replaceChildren(
          el('p', { class: 'event-row__meta', text: `Demo payment for a ${option.label} boost: no real money is charged and no card is needed.` }),
          problem,
          el('div', { class: 'link-row' }, [pay, cancel]),
        );
      });
      return button;
    });
    body.replaceChildren(
      el('p', { class: 'event-row__meta', text: 'A boost shows your clip first on Discover, in the feed and in search, marked Promoted.' }),
      el('div', { class: 'pills' }, choices),
      problem,
      cancel,
    );
  });

  problem.hidden = true;
  return panel;
}

/** Change the refund rule; only works until the first ticket is sold. */
function refundRulePanel(event) {
  const line = el('span', { class: 'event-row__meta', text: `Refunds: ${refundPolicyLabel(event.refund_days)}` });
  const change = el('button', { type: 'button', class: 'text-link', text: 'Change' });
  const area = el('div', { class: 'refund-rule' }, [line, change]);
  const showLine = () => {
    area.className = 'refund-rule';
    area.replaceChildren(line, change);
  };
  change.addEventListener('click', () => {
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const pills = REFUND_CHOICES.map((choice) => {
      const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(choice.days === (event.refund_days ?? null)), text: choice.label });
      button.addEventListener('click', async () => {
        problem.hidden = true;
        try {
          await setRefundDays(event.id, choice.days);
          event.refund_days = choice.days;
          line.textContent = `Refunds: ${refundPolicyLabel(choice.days)}`;
          showLine();
        } catch (error) {
          problem.textContent = moneyErrorMessage(error?.message);
          problem.hidden = false;
        }
      });
      return button;
    });
    const close = el('button', { type: 'button', class: 'text-link', text: 'Leave it as it is' });
    close.addEventListener('click', showLine);
    area.className = 'refund-rule refund-rule--open';
    area.replaceChildren(
      el('span', { class: 'field__label', text: 'Until when can buyers cancel and get their money back?' }),
      el('div', { class: 'pills' }, pills),
      problem,
      close,
    );
  });
  return area;
}

/**
 * "Ends: …" with "Ask to extend": the Host asks an Admin for a later end time
 * (026). The answer shows here: waiting, approved, or not approved with the
 * Admin's note.
 */
function endTimePanel(event) {
  const line = el('span', { class: 'event-row__meta', text: `Ends: ${formatWhen(event.ends_at)}` });
  const ask = el('button', { type: 'button', class: 'text-link', text: 'Ask to extend' });
  const status = el('span', { class: 'chip' });
  status.hidden = true;
  const area = el('div', { class: 'refund-rule' }, [line, ask, status]);
  const showStatus = (request) => {
    const shown = extensionStatus(request);
    status.hidden = !shown;
    if (shown) {
      status.className = `chip chip--${shown.tone}`;
      status.textContent = shown.text;
    }
    // One open request at a time.
    ask.hidden = request?.status === 'pending';
  };
  const showLine = () => {
    area.className = 'refund-rule';
    area.replaceChildren(line, ask, status);
  };
  latestEndRequest(event.id).then(showStatus).catch(() => {});
  ask.addEventListener('click', () => {
    const now = johannesburgParts(event.ends_at);
    const date = el('input', { type: 'date', class: 'input', value: now.date, 'aria-label': 'New end date' });
    const time = el('input', { type: 'time', class: 'input', value: now.time, 'aria-label': 'New end time' });
    const reason = el('textarea', { class: 'input input--area', rows: '2', maxlength: '500', 'aria-label': 'Why the event needs more time' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const send = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Send request' });
    const close = el('button', { type: 'button', class: 'text-link', text: 'Leave it as it is' });
    close.addEventListener('click', showLine);
    send.addEventListener('click', async () => {
      const wrong = checkExtension(event, date.value, time.value, reason.value);
      if (wrong) {
        problem.textContent = wrong;
        problem.hidden = false;
        return;
      }
      problem.hidden = true;
      await whileBusy(send, 'Sending…', async () => {
        try {
          await requestEventEnd(event.id, startsAtIso(date.value, time.value), reason.value.trim());
          showStatus({ status: 'pending', requested_ends_at: startsAtIso(date.value, time.value) });
          showLine();
        } catch (error) {
          problem.textContent = extensionMessage(error);
          problem.hidden = false;
        }
      });
    });
    area.className = 'refund-rule refund-rule--open';
    area.replaceChildren(
      el('span', { class: 'field__label', text: 'Until when should the event run?' }),
      el('p', { class: 'field__hint', text: 'An admin checks the request. Until it is approved, the event ends at its current time. Up to 31 days after the start.' }),
      el('div', { class: 'field-pair' }, [date, time]),
      el('label', { class: 'field__label', text: 'Why does it need more time?' }),
      reason,
      problem,
      el('div', { class: 'confirm-row' }, [send, close]),
    );
  });
  return area;
}

/** Ticket money for one event: what was sold, plusespot's 5%, what the Host gets, refunds. */
/**
 * "Cancel event": two taps, then every buyer is refunded in full. It sits in
 * its own area at the bottom of the event, set apart from everything else,
 * so it cannot be tapped by mistake (for example instead of "No refunds").
 */
function cancelPanel(event, row) {
  const open = el('button', { type: 'button', class: 'button button--danger button--small', text: 'Cancel event…' });
  const area = el('div', { class: 'event-row__danger' }, [open]);
  open.addEventListener('click', () => {
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const sure = el('button', { type: 'button', class: 'button button--danger', text: 'Yes, cancel and refund everyone' });
    const keep = el('button', { type: 'button', class: 'button button--quiet', text: 'No, keep the event' });
    keep.addEventListener('click', () => area.replaceChildren(open));
    sure.addEventListener('click', async () => {
      problem.hidden = true;
      let result = null;
      await whileBusy(sure, 'Cancelling…', async () => {
        try {
          result = await cancelEvent(event.id);
        } catch (error) {
          problem.textContent = moneyErrorMessage(error?.code);
          problem.hidden = false;
        }
      });
      if (!result) return;
      const refunds = result.refunds === 0 ? 'Nobody had paid yet, so there was nothing to refund.'
        : `${result.refunds} ${result.refunds === 1 ? 'order is' : 'orders are'} being refunded in full.${result.failed > 0 ? ` ${result.failed} could not be started; we will follow up.` : ''}`;
      row.replaceChildren(
        el('span', { class: 'event-row__title', text: event.title }),
        el('span', { class: 'chip chip--bad', text: 'Cancelled' }),
        el('p', { class: 'event-row__meta', role: 'status', text: `The event is cancelled and no longer listed. ${refunds}` }),
      );
    });
    area.replaceChildren(
      el('p', { class: 'event-row__meta', text: 'This cannot be undone. The event leaves Discover, every ticket stops working, and every buyer gets their money back in full, booking fee included. As the Host you are responsible for paying every buyer back: the refunds come out of your sales, and you owe plusespot the card fees on those refunds (about 3% of each sale), taken from your next payouts. Your payouts pause until plusespot has spoken to you.' }),
      problem,
      el('div', { class: 'confirm-row' }, [keep, sure]),
    );
  });
  return area;
}

/** "Up to 7 days before", "None", or "Not set": the refund rule in a few words. */
export function refundShort(days) {
  if (days === null || days === undefined) return 'Not set';
  if (days === 0) return 'None';
  return `Up to ${days} ${days === 1 ? 'day' : 'days'} before`;
}

/** The card's picture: the video and photos taking turns, with the status over it. */
function cardArt(event) {
  const status = statusOf(event.status);
  const { node: picture, stop } = rotatingPicture(event, clipUrl, 'ev-card__picture');
  // An event that has ended is no longer shown as Promoted, even if boost days are left.
  const boosted = boostedUntil(event.boosts) && stillOn([event]).length === 1;
  const art = el('a', { href: `#/event/${event.id}`, class: 'ev-card__art', 'aria-label': `Open ${event.title}` }, [
    picture,
    el('span', { class: `ev-badge ev-badge--${status.tone}`, text: event.status === 'rejected' ? 'Sent back' : status.label }),
    ...(boosted ? [el('span', { class: 'ev-badge ev-badge--boost', text: 'Promoted' })] : []),
  ]);
  art.stop = stop;
  return art;
}

/** The sold / takings / views / refund tiles of a live event. */
function statTiles(event) {
  const types = Array.isArray(event.ticket_types) ? event.ticket_types : [];
  const sold = types.reduce((sum, type) => sum + type.sold, 0);
  const total = types.reduce((sum, type) => sum + type.quantity, 0);
  const takings = el('span', { class: 'ev-tile__value', text: '—' });
  const takingsNote = el('span', { class: 'ev-tile__note', text: 'no sales yet' });
  eventTakings(event.id).then((t) => {
    if (!t || (t.paid_orders === 0 && Number(t.refunded_cents) === 0)) return;
    const sales = Number(t.tickets_cents);
    const commission = Number(t.commission_cents);
    takings.textContent = formatRand(sales - commission);
    takingsNote.textContent = `${formatRand(commission)} fee${Number(t.refunded_cents) > 0 ? ` · ${formatRand(Number(t.refunded_cents))} refunded` : ''}`;
  }).catch(() => {});
  // Likes (042) sit under the views: both say how much interest the event gets.
  const likesNote = el('span', { class: 'ev-tile__note', text: 'on plusespot' });
  eventLikeCounts([event.id]).then((counts) => {
    const likes = counts.get(event.id) ?? 0;
    if (likes > 0) likesNote.textContent = eventLikesLabel(likes);
  }).catch(() => {});
  const tile = (label, children) => el('div', { class: 'ev-tile' }, [el('span', { class: 'ev-tile__label', text: label }), ...children]);
  return el('div', { class: 'ev-tiles' }, [
    tile('Sold', types.length === 0
      ? [el('span', { class: 'ev-tile__value', text: 'No tickets' }), el('span', { class: 'ev-tile__note', text: 'free entry, or add some' })]
      : [el('span', { class: 'ev-tile__value', text: `${sold} / ${total}` }), el('span', { class: 'sold-meter', role: 'img', 'aria-label': `${total ? Math.round((sold / total) * 100) : 0}% sold` }, [el('span', { class: 'sold-meter__fill', style: `width:${total ? Math.min(100, (sold / total) * 100) : 0}%` })])]),
    tile('Takings', [takings, takingsNote]),
    tile('Views', [el('span', { class: 'ev-tile__value', text: Number(event.view_count || 0).toLocaleString('en-US') }), likesNote]),
    tile('Refunds', [el('span', { class: 'ev-tile__value ev-tile__value--small', text: refundShort(event.refund_days) }), el('span', { class: 'ev-tile__note', text: 'for buyers' })]),
  ]);
}

/**
 * One event as a card: the picture (video and photos taking turns), the
 * details, the numbers, then a row of actions. Managing panels (boost,
 * line-up, refund rule, more time, cancel) open in a drawer under the row.
 */
function eventCard(event, pay) {
  const upcoming = Date.parse(event.starts_at) > Date.now();
  const running = (event.status === 'live' || event.status === 'in_review') && !event.cancelled_at && Date.parse(event.ends_at ?? event.starts_at) > Date.now();
  const hasTickets = Array.isArray(event.ticket_types) && event.ticket_types.length > 0;
  const card = el('article', { class: `ev-card ev-card--${event.status}` });
  const art = cardArt(event);

  const head = el('div', { class: 'ev-card__head' }, [
    el('div', { class: 'ev-card__titles' }, [
      el('a', { href: `#/event/${event.id}`, class: 'ev-card__title', text: event.title }),
      el('span', { class: 'ev-card__when', text: `${formatWhenRange(event.starts_at, event.ends_at)} · ${event.venue}` }),
      ...(event.status === 'in_review' ? [el('span', { class: 'ev-card__note ev-card__note--waiting', text: 'An admin is checking it · usually within a day' })] : []),
    ]),
  ]);
  if (event.status === 'live') {
    const view = el('a', { href: `#/event/${event.id}`, class: 'button button--quiet button--small', text: 'View event' });
    head.append(view);
  }

  const parts = [head];
  if (event.status === 'rejected' && event.reject_reason) {
    parts.push(el('p', { class: 'ev-card__reason' }, [el('strong', { text: 'Reason: ' }), event.reject_reason]));
  }
  if (event.status === 'live' || event.status === 'cancelled') parts.push(statTiles(event));
  // When the Host's ticket money is paid (056): always after the event ends.
  const line = event.status === 'live' ? hostPayoutLine(pay) : null;
  if (line) parts.push(el('p', { class: `ev-pay ev-pay--${line.tone}`, text: line.text }));
  if (!hasTickets && (event.status === 'live' || event.status === 'in_review') && upcoming) {
    parts.push(el('div', { class: 'ev-card__prompt' }, [
      el('span', { text: event.status === 'live' ? 'No tickets yet. Add them and sales start right away.' : 'No tickets yet. Add them now so sales start the moment it goes live.' }),
      addTicketsPanel(event),
    ]));
  }

  // Actions: the main ones as buttons, the managing panels behind pills that open a drawer.
  const actions = el('div', { class: 'ev-actions' });
  const drawer = el('div', { class: 'ev-drawer' });
  drawer.hidden = true;
  const pills = [];
  const openIn = (pill, panel, auto) => {
    const on = drawer.firstChild === panel && !drawer.hidden;
    for (const other of pills) other.setAttribute('aria-pressed', 'false');
    if (on) {
      drawer.hidden = true;
      drawer.replaceChildren();
      return;
    }
    pill.setAttribute('aria-pressed', 'true');
    drawer.replaceChildren(panel);
    drawer.hidden = false;
    if (auto && !panel.dataset.opened) {
      panel.dataset.opened = '1';
      panel.querySelector('button')?.click();
    }
  };
  const addPill = (label, panel, { auto = true, danger = false } = {}) => {
    const pill = el('button', { type: 'button', class: `ev-pill${danger ? ' ev-pill--danger' : ''}`, 'aria-pressed': 'false', text: label });
    pill.addEventListener('click', () => openIn(pill, panel, auto));
    pills.push(pill);
    actions.append(pill);
  };
  if (event.status === 'rejected' && upcoming) {
    actions.append(el('a', { href: `#/edit-event/${event.id}`, class: 'button button--primary button--small', text: 'Edit and send back' }));
  }
  if (event.status === 'live' && hasTickets) {
    actions.append(el('a', { href: `#/scan/${event.id}`, class: 'button button--primary button--small', text: 'Scan tickets' }));
  }
  // Stalls for sellers (050): set them up and answer applications.
  if ((event.status === 'live' || event.status === 'in_review') && upcoming && !event.cancelled_at) {
    actions.append(el('a', { href: `#/sellers/${event.id}`, class: 'button button--quiet button--small', text: 'Sellers' }));
  }
  if (event.status === 'live' && upcoming) addPill(boostedUntil(event.boosts) ? 'Boost again' : 'Boost', boostPanel(event));
  if (running) addPill('Line-up', lineupPanel(event), { auto: false });
  if ((event.status === 'live' || event.status === 'in_review') && upcoming) addPill(`Refunds · ${refundShort(event.refund_days)}`, refundRulePanel(event), { auto: false });
  if ((event.status === 'live' || event.status === 'in_review') && !event.cancelled_at && event.ends_at && Date.parse(event.ends_at) > Date.now()) addPill('Ask to extend', endTimePanel(event), { auto: false });
  if ((event.status === 'live' || event.status === 'in_review') && upcoming) {
    const spacer = el('span', { class: 'ev-actions__gap' });
    actions.append(spacer);
    addPill('Cancel event…', cancelPanel(event, card), { auto: true, danger: true });
  }
  if (actions.children.length > 0) parts.push(actions, drawer);

  card.append(art, el('div', { class: 'ev-card__body' }, parts));
  return card;
}

/** A past or cancelled event: one small grey line. */
function pastRow(event, pay) {
  const types = Array.isArray(event.ticket_types) ? event.ticket_types : [];
  const sold = types.reduce((sum, type) => sum + type.sold, 0);
  const total = types.reduce((sum, type) => sum + type.quantity, 0);
  const { node: picture } = eventStill(event);
  const note = el('span', { class: 'event-row__meta', text: event.status === 'cancelled' ? 'Cancelled' : `${formatWhen(event.starts_at)}${total ? ` · ${sold} / ${total} sold` : ''}` });
  const line = event.status === 'live' ? hostPayoutLine(pay) : null;
  if (line) {
    note.textContent += ` · ${line.text}`;
  } else if (event.status !== 'cancelled') {
    eventTakings(event.id).then((t) => {
      if (t && t.paid_orders > 0) note.textContent += ` · ${formatRand(Number(t.tickets_cents) - Number(t.commission_cents))} yours`;
    }).catch(() => {});
  }
  return el('a', { href: `#/event/${event.id}`, class: `ev-past${event.status === 'cancelled' ? ' ev-past--cancelled' : ''}` }, [
    picture,
    el('span', { class: 'ev-past__text' }, [el('span', { class: 'ev-past__title', text: event.title }), note]),
  ]);
}

function eventStill(event) {
  const first = event.photo_paths?.[0];
  const img = el('img', { class: 'ev-past__picture', alt: '', loading: 'lazy' });
  if (first) photoUrl(first).then((url) => { img.src = url; }).catch(() => {});
  return { node: img };
}

/** Tickets sold, takings and views across the host's live events. */
function summaryStrip(events) {
  const live = events.filter((event) => event.status === 'live');
  const sold = live.flatMap((event) => event.ticket_types ?? []).reduce((sum, type) => sum + type.sold, 0);
  const views = live.reduce((sum, event) => sum + Number(event.view_count || 0), 0);
  const takings = el('span', { class: 'admin-stat__value', text: '—' });
  Promise.all(live.map((event) => eventTakings(event.id).catch(() => null))).then((all) => {
    const yours = all.reduce((sum, t) => sum + (t ? Number(t.tickets_cents) - Number(t.commission_cents) : 0), 0);
    takings.textContent = formatRand(yours);
  });
  const stat = (label, value, note) => el('div', { class: 'admin-stat' }, [el('span', { class: 'admin-stat__label', text: label }), value, el('span', { class: 'admin-stat__note', text: note })]);
  return el('section', { class: 'admin-stats ev-stats', 'aria-label': 'Your numbers' }, [
    stat('Tickets sold', el('span', { class: 'admin-stat__value', text: sold.toLocaleString('en-US') }), `${live.length} live ${live.length === 1 ? 'event' : 'events'}`),
    stat('Your takings', takings, "after plusespot's 5%"),
    stat('Views', el('span', { class: 'admin-stat__value', text: views.toLocaleString('en-US') }), 'across your live events'),
  ]);
}

/**
 * Door scanners (027): up to 20 phones that scan tickets for the Host. Each
 * gets a secret link (shown once, with a QR code to open it on the phone).
 */
async function doorDevicesCard(userId) {
  const list = el('ul', { class: 'door-devices' });
  const count = el('p', { class: 'event-row__meta' });
  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  const fresh = el('div', { class: 'door-devices__new' });
  fresh.hidden = true;
  let devices = await listDoorDevices(userId).catch(() => []);

  const name = el('input', { type: 'text', class: 'input', maxlength: '40', placeholder: 'For example Gate 1', 'aria-label': 'Scanner name' });
  const add = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Add a scanner' });

  function draw() {
    count.textContent = `${devices.length} of ${DOOR_DEVICE_LIMIT} scanners. Each opens a link on a phone and checks tickets in for your events, from 12 hours before the start until the end. No account needed.`;
    add.disabled = devices.length >= DOOR_DEVICE_LIMIT;
    list.replaceChildren(...devices.map((device) => {
      const off = el('button', { type: 'button', class: 'text-link', text: 'Switch off' });
      const row = el('li', { class: 'door-device' }, [
        el('span', { class: 'event-row__title', text: device.name }),
        el('span', { class: 'event-row__meta', text: lastUsedLabel(device.last_used_at, Date.now()) }),
        off,
      ]);
      off.addEventListener('click', async () => {
        if (off.dataset.sure !== 'yes') {
          off.dataset.sure = 'yes';
          off.textContent = 'Tap again to switch it off for good';
          return;
        }
        await whileBusy(off, 'Switching off…', async () => {
          try {
            await revokeDoorDevice(device.id);
            devices = devices.filter((item) => item.id !== device.id);
            draw();
          } catch (error) {
            problem.textContent = doorErrorMessage(error);
            problem.hidden = false;
          }
        });
      });
      return row;
    }));
  }

  add.addEventListener('click', async () => {
    problem.hidden = true;
    const label = name.value.trim();
    if (!label) {
      problem.textContent = doorErrorMessage({ message: 'no_name' });
      problem.hidden = false;
      return;
    }
    await whileBusy(add, 'Adding…', async () => {
      try {
        const made = await addDoorDevice(label);
        devices.push({ id: made.device_id, name: label, last_used_at: null });
        name.value = '';
        draw();
        const link = doorLink(made.token, location.href);
        const copy = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Copy link' });
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(link);
            copy.textContent = 'Copied';
          } catch {
            copy.textContent = 'Select the link and copy it';
          }
        });
        const picture = el('div', { class: 'door-devices__qr', 'aria-label': `QR code for ${label}` });
        qrSvgForText(link).then((svg) => { if (svg) picture.innerHTML = svg; });
        fresh.replaceChildren(
          el('p', { class: 'field__label', text: `Link for ${label}` }),
          el('p', { class: 'field__hint', text: 'Open it on the scanning phone: scan this QR code with its camera, or send the link. It is shown only now. Anyone with the link can check your tickets in, so share it only with your door staff. Lost it? Switch the scanner off and add a new one.' }),
          picture,
          el('p', { class: 'door-devices__link', text: link }),
          copy,
        );
        fresh.hidden = false;
      } catch (error) {
        problem.textContent = doorErrorMessage(error);
        problem.hidden = false;
      }
    });
  });

  draw();
  // A compact card; the list and the "add" form open under it.
  const body = el('div', { class: 'ev-setup__body' }, [count, list, el('div', { class: 'field-pair' }, [name, add]), problem, fresh]);
  body.hidden = true;
  const manage = el('button', { type: 'button', class: 'button button--quiet button--small', 'aria-expanded': 'false', text: 'Manage' });
  manage.addEventListener('click', () => {
    body.hidden = !body.hidden;
    manage.setAttribute('aria-expanded', String(!body.hidden));
  });
  return el('section', { class: 'ev-setup ev-setup--wide', 'aria-label': 'Door scanners' }, [
    el('div', { class: 'ev-setup__row' }, [
      el('span', { class: 'ev-setup__text' }, [
        el('span', { class: 'ev-setup__title', text: `${devices.length} door ${devices.length === 1 ? 'scanner' : 'scanners'}` }),
        el('span', { class: 'ev-setup__note', text: 'Phones that check tickets in at the door' }),
      ]),
      manage,
    ]),
    body,
  ]);
}

/**
 * Where the Host's ticket money goes and when (056: always after the event):
 * their bank, or a nudge to add it. Bank details saved before 056 must be
 * saved once more (Paystack now pays by transfer).
 */
async function payoutCard(userId, pay) {
  const payout = await getMyPayout(userId).catch(() => null);
  const ready = Boolean(payout?.recipient_code);
  const level = pay?.level ?? 'new';
  const debt = Number(pay?.debt_cents) || 0;
  const title = !payout ? 'Add your bank details' : !ready ? 'Confirm your bank details again' : `Payouts go to ${payout.bank_name} ···· ${payout.account_last4}`;
  const note = !payout ? 'So your ticket money reaches you after each event'
    : !ready ? 'We changed how Hosts are paid: save your bank details once more'
    : `${levelText(level)}${debt > 0 ? ` · You owe plusespot R${Math.round(debt / 100)}; it comes off your next payout` : ''}`;
  return el('a', { href: '#/payouts', class: `ev-setup${ready && level !== 'paused' ? ' ev-setup--on' : ' ev-setup--warn'}` }, [
    el('span', { class: 'ev-setup__text' }, [
      el('span', { class: 'ev-setup__title', text: title }),
      el('span', { class: 'ev-setup__note', text: note }),
    ]),
    el('span', { class: 'button button--quiet button--small', text: payout ? (ready ? 'Change' : 'Confirm') : 'Add' }),
  ]);
}

export async function renderMyEvents({ session }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const bar = topBar({ profile, session, admin });
  const title = el('h1', { class: 'title', text: 'My events' });

  if (!isHost(profile)) {
    return [bar, back, title, el('p', { class: 'notice', text: 'Only hosts can post events.' }), el('p', { class: 'link-row' }, [linkTo('#/profile', 'Switch to Host in your profile')])];
  }

  const promote = el('a', { href: '#/new-event', class: 'button button--primary ev-promote', text: '+ Promote an event' });

  // Back from the payment page for a boost: confirm it before listing the events.
  try {
    const waiting = window.sessionStorage.getItem('boost-to-confirm');
    if (waiting) {
      window.sessionStorage.removeItem('boost-to-confirm');
      await verifyBoost(waiting).catch(() => {});
    }
  } catch {
    // Without storage the webhook still switches the boost on.
  }

  let events;
  try {
    events = await listMyEvents(session.user.id);
  } catch (error) {
    return [bar, back, title, promote, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }

  const now = Date.now();
  const over = (event) => event.status === 'cancelled' || Date.parse(event.ends_at ?? event.starts_at) <= now;
  const current = events.filter((event) => !over(event));
  const past = events.filter(over);
  const count = (status) => current.filter((event) => event.status === status).length;
  const sub = el('p', { class: 'lead', text: events.length === 0
    ? 'You have not posted an event yet. Your events and their review status will show here.'
    : [[count('live'), 'live'], [count('in_review'), 'in review'], [count('rejected'), 'sent back'], [past.length, 'past']].filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}`).join(' · ') });

  const head = el('header', { class: 'admin-head' }, [el('div', {}, [title, sub]), promote]);
  const pay = await loadMyPayouts().catch(() => null);
  const payFor = new Map((pay?.events ?? []).map((item) => [item.event_id, item]));
  const setup = el('section', { class: 'ev-setups', 'aria-label': 'Set-up' }, [await payoutCard(session.user.id, pay), await doorDevicesCard(session.user.id)]);
  if (events.length === 0) return [bar, back, head, setup];

  // Filters: all, live, in review, sent back.
  const filters = el('div', { class: 'inbox__tabs', role: 'group', 'aria-label': 'Show' });
  const cards = current.map((event) => ({ event, node: eventCard(event, payFor.get(event.id)) }));
  const list = el('div', { class: 'ev-list' }, cards.map((item) => item.node));
  let filter = 'all';
  const draw = () => {
    for (const item of cards) item.node.hidden = filter !== 'all' && item.event.status !== filter;
    filters.replaceChildren(...[['all', 'All', current.length], ['live', 'Live', count('live')], ['in_review', 'In review', count('in_review')], ['rejected', 'Sent back', count('rejected')]]
      .filter(([id, , n]) => id === 'all' || n > 0)
      .map(([id, name, n]) => {
        const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(filter === id), text: `${name} ${n}` });
        button.addEventListener('click', () => { filter = id; draw(); });
        return button;
      }));
  };
  draw();

  return [
    bar, back, head,
    summaryStrip(events),
    setup,
    ...(current.length > 0 ? [filters, list] : []),
    ...(past.length > 0 ? [el('section', { class: 'rem-section rem-section--past', 'aria-label': 'Past events' }, [
      el('h2', { class: 'rem-section__title', text: 'Past events' }),
      el('div', { class: 'ev-past-grid' }, past.slice(0, 12).map((event) => pastRow(event, payFor.get(event.id)))),
    ])] : []),
  ];
}
