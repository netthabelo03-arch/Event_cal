// My tickets: the next event big at the top with its QR code ready to show at
// the door, the other coming events as rows, then past events and refunds
// under their own tabs. Tickets for different events never get mixed up.

import { lazyVideo } from '../media/lazy.js';
import { listMyTickets, listMyRefunds, requestRefund } from '../tickets/api.js';
import { canAskRefund, refundCents, refundPercent, nextRefundDrop, refundStatusLabel } from '../rules/fees.js';
import { qrSvg } from '../tickets/qr.js';
import { formatRand, moneyErrorMessage } from '../tickets/rules.js';
import { formatWhen } from '../events/rules.js';
import { clipUrl } from '../events/api.js';
import { photoUrl } from '../events/photos.js';
import { showsWhole } from '../media/fit.js';
import { dateTileNode } from '../events/tiles.js';
import { dayVenue } from '../events/bits.js';
import { countdownLabel, calendarFile } from '../reminders/grid.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, icon, whileBusy } from '../dom.js';

const CALENDAR_ICON = '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>';

/** An event's tickets stay in "coming up" until 6 hours after it starts. */
const STILL_ON_MS = 6 * 60 * 60 * 1000;

/**
 * Group tickets into one folder per event, soonest event first; each folder's
 * tickets in a steady order (by ticket type, then code).
 * @returns {{ event: object, tickets: object[] }[]}
 */
export function ticketFolders(tickets) {
  const byEvent = new Map();
  for (const ticket of tickets) {
    const folder = byEvent.get(ticket.events.id) ?? { event: ticket.events, tickets: [] };
    folder.tickets.push(ticket);
    byEvent.set(ticket.events.id, folder);
  }
  const folders = [...byEvent.values()];
  for (const folder of folders) {
    folder.tickets.sort((a, b) => (a.ticket_types?.name ?? '').localeCompare(b.ticket_types?.name ?? '') || a.code.localeCompare(b.code));
  }
  return folders.sort((a, b) => Date.parse(a.event.starts_at) - Date.parse(b.event.starts_at));
}

/** "2 tickets · 1 used", "1 ticket" */
export function folderCount(tickets) {
  const used = tickets.filter((ticket) => ticket.checked_in_at).length;
  return `${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'}${used ? ` · ${used} used` : ''}`;
}

/** "2 × General, 1 × VIP" — the tickets by type. */
export function typeCounts(tickets) {
  const counts = new Map();
  for (const ticket of tickets) {
    const name = ticket.ticket_types?.name ?? 'Ticket';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => `${count} × ${name}`).join(', ');
}

/** "Paid R310.76 · 4 Dec", "Free", or '' when the orders are unknown. */
export function paidLabel(tickets) {
  const orders = new Map();
  for (const ticket of tickets) if (ticket.orders) orders.set(ticket.orders.id, ticket.orders);
  if (orders.size === 0) return '';
  const cents = [...orders.values()].reduce((sum, order) => sum + (Number(order.total_cents) || 0), 0);
  if (cents === 0) return 'Free';
  const when = [...orders.values()].map((order) => order.paid_at ?? order.created_at).filter(Boolean).sort()[0];
  const day = when ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short' }).format(new Date(when)) : '';
  return `Paid ${formatRand(cents)}${day ? ` · ${day}` : ''}`;
}

/** "3 Dec · 2 tickets · went", "not used" when nobody was scanned in. */
export function pastLabel(event, tickets) {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short' }).format(new Date(event.starts_at));
  const went = tickets.some((ticket) => ticket.checked_in_at);
  return `${day} · ${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'} · ${went ? 'went' : 'not used'}`;
}

/**
 * The orders in a folder that the buyer may still cancel for their money back.
 * @returns {{ order: object, tickets: object[] }[]}
 */
export function refundableOrders(event, tickets, now = Date.now()) {
  const byOrder = new Map();
  for (const ticket of tickets) {
    if (!ticket.orders) continue;
    const entry = byOrder.get(ticket.orders.id) ?? { order: ticket.orders, tickets: [] };
    entry.tickets.push(ticket);
    byOrder.set(ticket.orders.id, entry);
  }
  return [...byOrder.values()].filter((entry) => canAskRefund({ ...entry.order, tickets: entry.tickets }, event, now));
}

const DEADLINE = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' });
const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short' });

/** "Cancel · R300 back · until 7 Dec", with a second tap to confirm. */
function refundButton(event, entry, hero) {
  const percent = refundPercent(event.starts_at, event.refund_days);
  const back = refundCents(entry.order, 'buyer', percent);
  const count = entry.tickets.length;
  const area = el('div', { class: 'stack refund tk-refund' });
  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  const drop = nextRefundDrop(event.starts_at, event.refund_days);
  const until = drop === null ? '' : ` · until ${SHORT_DAY.format(drop.at)}`;
  const ask = el('button', { type: 'button', class: 'button button--quiet button--small', text: `Cancel${count === 1 ? '' : ` ${count} tickets`} · ${formatRand(back)} back${until}` });
  // The refund shrinks as the event gets close (028): say what it is now and when it drops.
  const later = drop === null ? '' : drop.percent > 0 ? ` It drops to ${drop.percent}% on ${DEADLINE.format(drop.at)}.` : ` You can cancel until ${DEADLINE.format(drop.at)}.`;
  const note = el('p', { class: 'event-row__meta', text: `That is ${percent}% of the ticket price.${later} The booking fee is not refunded.` });
  note.hidden = true;
  ask.addEventListener('click', () => {
    const sure = el('button', { type: 'button', class: 'button button--danger button--small', text: `Yes, cancel and refund ${formatRand(back)}` });
    const keep = el('button', { type: 'button', class: 'text-link', text: 'Keep my tickets' });
    keep.addEventListener('click', () => { note.hidden = true; area.replaceChildren(ask, note); });
    sure.addEventListener('click', async () => {
      problem.hidden = true;
      let result = null;
      await whileBusy(sure, 'Cancelling…', async () => {
        try {
          result = await requestRefund(entry.order.id);
        } catch (error) {
          problem.textContent = moneyErrorMessage(error?.code);
          problem.hidden = false;
        }
      });
      if (!result) return;
      for (const node of hero.querySelectorAll(`[data-order="${entry.order.id}"]`)) node.remove();
      hero.refreshQr?.();
      area.replaceChildren(el('p', { class: 'event-row__meta', role: 'status', text: `Cancelled. ${refundStatusLabel(result.status === 'processed' ? 'processed' : 'pending')}` }));
    });
    note.hidden = false;
    area.replaceChildren(note, el('p', { class: 'event-row__meta', text: `Your ${count === 1 ? 'ticket stops' : 'tickets stop'} working straight away and go back on sale.` }), problem, el('div', { class: 'link-row' }, [sure, keep]));
  });
  area.replaceChildren(ask, note);
  return area;
}

/** "Add to calendar": an .ics file for the event. */
function calendarButton(event) {
  const link = `${window.location.origin}${window.location.pathname}#/event/${event.id}`;
  const button = el('a', { class: 'button button--quiet button--small', download: `${String(event.title).replace(/[^\p{L}\p{N} ]+/gu, '').trim() || 'event'}.ics` }, [icon(CALENDAR_ICON, 16), 'Add to calendar']);
  button.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(calendarFile(event, link))}`;
  return button;
}

/**
 * "Show at the door": one QR code at a time, big and on white, with ‹ and ›
 * to move between the tickets of this event.
 */
async function qrPanel(tickets) {
  const slides = await Promise.all(tickets.map(async (ticket, index) => {
    const svg = await qrSvg(ticket.code);
    const qr = el('div', { class: 'tk-qr__code', role: 'img', 'aria-label': `QR code for ticket ${ticket.code}` });
    // The SVG is drawn by the QR library from the ticket code, which is only letters and numbers.
    if (svg) qr.innerHTML = svg;
    return el('div', { class: `tk-qr__slide${ticket.checked_in_at ? ' tk-qr__slide--used' : ''}`, 'data-order': ticket.order_id ?? '', 'data-index': String(index) }, [
      qr,
      el('span', { class: 'tk-qr__text', text: ticket.code }),
      el('span', { class: 'tk-qr__label', text: `${ticket.ticket_types?.name ?? 'Ticket'}${ticket.checked_in_at ? ' · used at the door' : ''}` }),
    ]);
  }));
  const wrap = el('div', { class: 'tk-qr__slides' }, slides);
  const count = el('span', { class: 'tk-qr__count', 'aria-live': 'polite' });
  const prev = el('button', { type: 'button', class: 'tk-qr__arrow', 'aria-label': 'Previous ticket', text: '‹' });
  const next = el('button', { type: 'button', class: 'tk-qr__arrow', 'aria-label': 'Next ticket', text: '›' });
  let current = 0;
  function show(index) {
    const live = [...wrap.querySelectorAll('.tk-qr__slide')];
    if (live.length === 0) {
      count.textContent = 'No tickets left';
      prev.hidden = next.hidden = true;
      return;
    }
    current = Math.max(0, Math.min(live.length - 1, index));
    live.forEach((slide, i) => { slide.hidden = i !== current; });
    count.textContent = `Ticket ${current + 1} of ${live.length}`;
    prev.hidden = next.hidden = live.length < 2;
    prev.disabled = current === 0;
    next.disabled = current === live.length - 1;
  }
  prev.addEventListener('click', () => show(current - 1));
  next.addEventListener('click', () => show(current + 1));
  show(0);
  const panel = el('div', { class: 'tk-qr' }, [
    el('span', { class: 'tk-qr__title', text: 'Show at the door' }),
    wrap,
    el('div', { class: 'tk-qr__nav' }, [prev, count, next]),
  ]);
  panel.refresh = () => show(current);
  return panel;
}

/**
 * The event's uploaded picture for the round spot: its first photo, never a
 * playing video. An event with only a video shows that video's first moment,
 * still; one with neither shows its date.
 */
/**
 * How a picture is shown in the round spot. One close to square simply fills
 * it. A wide banner or a tall poster cannot fit a circle whole, so it glides
 * slowly from one side to the other and back: over a few seconds the whole
 * picture passes through the circle. Pure, for tests.
 * @returns {'still' | 'across' | 'down'}
 */
export function circleMotion(width, height) {
  if (!(width > 0 && height > 0)) return 'still';
  if (!showsWhole(1, 1, width, height)) return 'still';
  return width > height ? 'across' : 'down';
}

function sweep(node, width, height) {
  const motion = circleMotion(width, height);
  if (motion !== 'still') node.classList.add(`tk-hero__circle-picture--${motion}`);
}

/** How full the ring around the picture is: empty a month before the event, full on the day. Pure, for tests. */
export function ringShare(startsAt, now = Date.now()) {
  const days = (Date.parse(startsAt) - now) / (24 * 60 * 60 * 1000);
  if (!Number.isFinite(days)) return 0;
  return Math.max(0, Math.min(1, 1 - days / 30));
}

async function circlePicture(event) {
  const first = event.photo_paths?.[0];
  if (first) {
    const img = el('img', { class: 'tk-hero__circle-picture', alt: '', decoding: 'async' });
    img.addEventListener('load', () => sweep(img, img.naturalWidth, img.naturalHeight), { once: true });
    photoUrl(first).then((url) => { img.src = url; }).catch(() => {});
    return img;
  }
  if (event.clip_path) {
    const video = el('video', { class: 'tk-hero__circle-picture', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
    video.muted = true;
    // "#t=0.1": the picture a moment in, so it is not a black frame. It never plays.
    video.addEventListener('loadedmetadata', () => sweep(video, video.videoWidth, video.videoHeight), { once: true });
    clipUrl(event.clip_path).then((url) => { lazyVideo(video, `${url}#t=0.1`); }).catch(() => {});
    return video;
  }
  return dateTileNode(event.starts_at);
}

/** The next event, big: a small round picture, what was bought, the QR code and what can be done. */
async function heroNode({ event, tickets }, past) {
  // A small round picture beside the name (5 Dec: the large video took the space the ticket needs).
  // Round it a ring that fills as the day comes closer.
  const circle = el('a', { class: 'tk-hero__ring', href: `#/event/${event.id}`, 'aria-label': `Open ${event.title}`, style: `--ring:${past ? 1 : ringShare(event.starts_at).toFixed(3)}` }, [
    el('span', { class: 'tk-hero__circle' }, [await circlePicture(event)]),
  ]);
  const paid = paidLabel(tickets);
  const codes = el('ul', { class: 'tk-codes' }, tickets.map((ticket, index) => el('li', { class: `tk-code${ticket.checked_in_at ? ' tk-code--used' : ''}`, 'data-order': ticket.order_id ?? '' }, [
    el('span', { class: 'tk-code__n', text: `Ticket ${index + 1} of ${tickets.length}` }),
    el('span', { class: 'tk-code__code', text: ticket.code }),
    ...(ticket.checked_in_at ? [el('span', { class: 'chip chip--good', text: 'Used' })] : []),
  ])));
  const details = linkTo(`#/event/${event.id}`, 'Event details');
  details.className = 'button button--quiet button--small';
  const actions = el('div', { class: 'tk-hero__actions' }, [details, ...(past ? [] : [calendarButton(event)])]);
  // Its own block, so that on a phone the name comes first, then the QR code, then the rest.
  const head = el('div', { class: 'tk-hero__head' }, [
    circle,
    el('div', { class: 'tk-hero__headtext' }, [
      el('span', { class: 'caption', text: past ? 'Past event' : `Next up · ${countdownLabel(event.starts_at).toLowerCase()}` }),
      el('a', { class: 'tk-hero__title', href: `#/event/${event.id}`, text: event.title }),
      el('span', { class: 'tk-hero__time', text: `${formatWhen(event.starts_at)} · ${event.venue}, ${event.city}` }),
    ]),
  ]);
  const body = el('div', { class: 'tk-hero__body' }, [
    el('div', { class: 'tk-hero__chips' }, [
      el('span', { class: 'chip chip--good', text: typeCounts(tickets) }),
      ...(paid ? [el('span', { class: 'chip', text: paid })] : []),
      ...(event.status !== 'live' ? [el('span', { class: 'chip chip--bad', text: 'Event no longer listed' })] : []),
    ]),
    codes,
    actions,
  ]);
  const hero = el('section', { class: `tk-hero${past ? ' tk-hero--past' : ''}`, 'aria-label': past ? event.title : 'Next up', id: `folder-${event.id}` }, [el('div', { class: 'tk-hero__left' }, [head, body])]);
  if (!past) {
    const qr = await qrPanel(tickets);
    hero.append(qr);
    hero.refreshQr = qr.refresh;
    for (const entry of refundableOrders(event, tickets)) actions.append(refundButton(event, entry, hero));
  }
  return hero;
}

/** One of the other coming events, as a row that opens it big at the top. */
function comingRow({ event, tickets }) {
  const used = tickets.filter((ticket) => ticket.checked_in_at).length;
  return el('a', { class: 'tk-row', href: `#/tickets/${event.id}` }, [
    el('span', { class: 'tk-row__tile' }, [dateTileNode(event.starts_at)]),
    el('span', { class: 'tk-row__text' }, [
      el('span', { class: 'tk-row__title', text: event.title }),
      el('span', { class: 'tk-row__meta', text: `${dayVenue(event)}` }),
      el('span', { class: 'tk-row__meta' }, [`${typeCounts(tickets)} · ${countdownLabel(event.starts_at)}`, ...(used ? [' · ', el('span', { class: 'tk-row__used', text: `${used} used` })] : [])]),
    ]),
    el('span', { class: 'tk-row__go', text: `Open ${tickets.length === 1 ? 'ticket' : 'tickets'} ›` }),
  ]);
}

/** A past event: just its name and whether the tickets were used. */
function pastRow({ event, tickets }) {
  return el('a', { class: 'tk-past', href: `#/tickets/${event.id}` }, [
    el('span', { class: 'tk-past__title', text: event.title }),
    el('span', { class: 'tk-past__meta', text: pastLabel(event, tickets) }),
  ]);
}

function refundRow(order) {
  return el('li', { class: 'tk-past tk-past--refund' }, [
    el('span', { class: 'tk-past__title', text: order.events?.title ?? 'Event' }),
    el('span', { class: 'tk-past__meta', text: `${formatRand(order.refund_cents ?? 0)} · ${order.refund_reason === 'cancelled' ? 'the Host cancelled the event' : 'you cancelled'}` }),
    el('span', { class: `chip chip--${order.refund_status === 'failed' ? 'bad' : order.refund_status === 'processed' ? 'good' : 'waiting'}`, text: { pending: 'On its way', processed: 'Refunded', failed: 'Problem' }[order.refund_status] ?? '' }),
    el('span', { class: 'tk-past__meta', text: refundStatusLabel(order.refund_status) }),
  ]);
}

/** Coming up | Past | Refunds, each with its count; one panel shows at a time. */
function tabs(panels, openId) {
  const buttons = panels.map((panel) => el('button', { type: 'button', role: 'tab', class: 'tk-tab', id: `tk-tab-${panel.id}` }, [panel.title, el('span', { class: 'tk-tab__count', text: String(panel.count) })]));
  function show(id) {
    panels.forEach((panel, index) => {
      const on = panel.id === id;
      buttons[index].setAttribute('aria-selected', String(on));
      buttons[index].tabIndex = on ? 0 : -1;
      panel.node.hidden = !on;
    });
  }
  buttons.forEach((button, index) => button.addEventListener('click', () => show(panels[index].id)));
  show(openId);
  return el('div', { class: 'tk-tabs', role: 'tablist', 'aria-label': 'My tickets' }, buttons);
}

export async function renderTickets({ session, id }) {
  const { profile, admin } = await loadViewer(session);
  const head = [topBar({ profile, session, admin }), el('h1', { class: 'title', text: 'My tickets' })];

  let tickets;
  let refunds;
  try {
    [tickets, refunds] = await Promise.all([listMyTickets(session.user.id), listMyRefunds(session.user.id).catch(() => [])]);
  } catch (error) {
    return [...head, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }

  const now = Date.now();
  const folders = ticketFolders(tickets);
  const upcoming = folders.filter((folder) => Date.parse(folder.event.starts_at) > now - STILL_ON_MS);
  const past = folders.filter((folder) => !upcoming.includes(folder));
  // Open the event they came for (from "See my tickets" after buying, or a row), else the next event.
  const wanted = id ? folders.find((folder) => folder.event.id === id) : null;
  const first = wanted && upcoming.includes(wanted) ? wanted : upcoming[0] ?? null;

  const lead = el('p', { class: 'lead', text: upcoming.length === 0
    ? (tickets.length === 0 ? 'No tickets yet. Tickets you buy or get for free show here.' : 'Nothing coming up. Your past tickets are below.')
    : `${upcoming.length} ${upcoming.length === 1 ? 'event' : 'events'} coming up · show the QR code at the door; the code under it works too` });

  const comingPanel = el('div', { class: 'tk-panel', role: 'tabpanel', 'aria-labelledby': 'tk-tab-coming' });
  if (first) {
    comingPanel.append(await heroNode(first, false));
    const others = upcoming.filter((folder) => folder !== first);
    if (others.length > 0) {
      comingPanel.append(el('section', { class: 'dsc-section', 'aria-label': 'Also coming up' }, [
        el('h2', { class: 'dsc-section__title', text: 'Also coming up' }),
        el('div', { class: 'tk-rows' }, others.map(comingRow)),
      ]));
    }
  } else {
    comingPanel.append(el('p', { class: 'event-row__meta', text: 'Nothing coming up.' }), ((link) => { link.className = 'button button--primary button--small'; return link; })(linkTo('#/events', 'Find an event')));
  }

  const pastPanel = el('div', { class: 'tk-panel', role: 'tabpanel', 'aria-labelledby': 'tk-tab-past' });
  if (past.length > 0) {
    // A past event opened from a row (or after buying) shows big, without a QR code.
    if (wanted && past.includes(wanted)) pastPanel.append(await heroNode(wanted, true));
    pastPanel.append(el('div', { class: 'tk-past-grid' }, past.map(pastRow)));
  } else {
    pastPanel.append(el('p', { class: 'event-row__meta', text: 'No past events yet.' }));
  }

  const refundPanel = el('div', { class: 'tk-panel', role: 'tabpanel', 'aria-labelledby': 'tk-tab-refunds' }, refunds.length === 0
    ? [el('p', { class: 'event-row__meta', text: 'No refunds.' })]
    : [el('ul', { class: 'tk-past-grid tk-refunds' }, refunds.map(refundRow))]);

  const panels = [
    { id: 'coming', title: 'Coming up', count: upcoming.length, node: comingPanel },
    { id: 'past', title: 'Past', count: past.length, node: pastPanel },
    { id: 'refunds', title: 'Refunds', count: refunds.length, node: refundPanel },
  ];
  const open = wanted && past.includes(wanted) ? 'past' : upcoming.length === 0 && past.length > 0 ? 'past' : 'coming';
  return [...head, lead, tabs(panels, open), comingPanel, pastPanel, refundPanel];
}
