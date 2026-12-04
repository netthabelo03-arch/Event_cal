// My reminders: the events this person asked to be reminded about, as a grid.
// The next one is big at the top; the rest sit under their month; the ones
// that already happened go grey at the bottom.

import { listMyReminders, removeReminder, clearReminder } from '../reminders/api.js';
import { phonePanel } from '../reminders/panel.js';
import { alertsBox } from '../alerts/box.js';
import { myTeamsBox, becauseChip } from '../reminders/teamui.js';
import { myTeams } from '../reminders/teams.js';
import { countdownLabel, dateTile, reminderWhen, fromPrice, groupReminders, calendarFile } from '../reminders/grid.js';
import { clipUrl } from '../events/api.js';
import { eventPicture } from '../events/photos.js';
import { formatWhen, formatWhenRange } from '../events/rules.js';
import { eventSales, eventSalesLabel, salesTone } from '../tickets/rules.js';
import { goToTickets } from '../gotickets.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon, linkTo, whileBusy } from '../dom.js';

const TICKET = '<path d="M3 8a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 0 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z"></path>';
const TICK = '<path d="M20 6 9 17l-5-5"></path>';
const CROSS = '<path d="M18 6 6 18M6 6l12 12"></path>';
const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';

function chips(event, follows = []) {
  const out = [];
  const because = becauseChip(event, follows);
  if (because) out.push(because);
  if (event.status !== 'live') out.push(el('span', { class: 'chip chip--bad', text: 'No longer available' }));
  const sales = eventSales(event.ticket_types);
  const label = eventSalesLabel(sales);
  if (label) out.push(el('span', { class: `chip chip--${salesTone(sales)}`, text: label }));
  const price = fromPrice(event.ticket_types);
  if (price) out.push(el('span', { class: 'chip', text: price }));
  return out;
}

/** The event's picture with the date tile and countdown over it. */
async function art(event, big) {
  const { node, video } = await eventPicture(event, 'rem-card__picture', clipUrl);
  const tile = dateTile(event.starts_at);
  const link = el('a', { href: `#/event/${event.id}`, class: 'rem-card__art', 'aria-label': `Open ${event.title}` }, [
    node,
    el('span', { class: 'rem-card__date', 'aria-hidden': 'true' }, [el('span', { class: 'rem-card__month', text: tile.month }), el('span', { class: 'rem-card__day', text: tile.day })]),
    el('span', { class: 'rem-card__when', text: countdownLabel(event.starts_at) }),
    ...(video ? [el('span', { class: 'rem-card__play', 'aria-hidden': 'true' }, [icon(PLAY, big ? 22 : 16)])] : []),
  ]);
  return link;
}

function ticketsButton(event, big) {
  const open = event.status === 'live' && !eventSales(event.ticket_types)?.soldOut && (event.ticket_types?.length ?? 0) > 0;
  const button = el('a', { href: `#/event/${event.id}`, class: `button ${open ? 'button--primary' : 'button--quiet'}${big ? '' : ' button--small'}` }, open ? [icon(TICKET, 16), 'Get tickets'] : ['View event']);
  if (open) button.addEventListener('click', () => goToTickets(event.id));
  return button;
}

function removeButton(userId, event, card, onRemoved, { big = false, clear = false } = {}) {
  const button = big || clear
    ? el('button', { type: 'button', class: 'button button--quiet button--small rem-card__remove', text: clear ? 'Clear' : 'Remove' })
    : el('button', { type: 'button', class: 'rem-card__x', 'aria-label': `Remove reminder for ${event.title}` }, [icon(CROSS, 16)]);
  button.addEventListener('click', () => whileBusy(button, clear ? 'Clearing…' : 'Removing…', async () => {
    try {
      await (clear ? clearReminder : removeReminder)(userId, event.id);
      card.remove();
      onRemoved();
    } catch (problem) {
      button.textContent = friendlyAuthError(problem);
    }
  }));
  return button;
}

function calendarButton(event) {
  const button = el('button', { type: 'button', class: 'button button--quiet', text: 'Add to calendar' });
  button.addEventListener('click', () => {
    const blob = new Blob([calendarFile(event, `${location.origin}${location.pathname}#/event/${event.id}`)], { type: 'text/calendar' });
    const link = el('a', { href: URL.createObjectURL(blob), download: `${event.title.replace(/[^\w\s-]/g, '').trim() || 'event'}.ics` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  return button;
}

/** The next event: big, with everything. */
async function heroCard(userId, event, onRemoved, follows) {
  const card = el('article', { class: 'rem-hero' });
  card.append(
    await art(event, true),
    el('div', { class: 'rem-hero__body' }, [
      el('div', { class: 'rem-hero__head' }, [
        linkTo(`#/event/${event.id}`, event.title),
        el('span', { class: 'rem-hero__time', text: formatWhenRange(event.starts_at, event.ends_at) }),
        el('span', { class: 'event-row__meta', text: `${event.venue}${event.city ? `, ${event.city}` : ''}${event.host_name ? ` · by ${event.host_name}` : ''}` }),
      ]),
      el('div', { class: 'rem-chips' }, chips(event, follows)),
      el('div', { class: 'rem-hero__reminder' }, [
        el('span', { class: 'rem-label', text: 'Reminder' }),
        el('span', { class: 'rem-sent' }, [icon(TICK, 14), reminderWhen(event.starts_at)]),
      ]),
      el('div', { class: 'rem-hero__actions' }, [ticketsButton(event, true), calendarButton(event), removeButton(userId, event, card, onRemoved, { big: true })]),
    ]),
  );
  card.querySelector('.rem-hero__head a').className = 'rem-hero__title';
  return card;
}

/** One event in the grid. */
async function gridCard(userId, event, onRemoved, follows) {
  const card = el('article', { class: 'rem-card' });
  card.append(
    await art(event, false),
    el('div', { class: 'rem-card__body' }, [
      el('a', { href: `#/event/${event.id}`, class: 'rem-card__title', text: event.title }),
      el('span', { class: 'event-row__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}` }),
      el('div', { class: 'rem-chips' }, chips(event, follows)),
      el('span', { class: 'rem-sent', title: reminderWhen(event.starts_at) }, [icon(TICK, 13), reminderWhen(event.starts_at)]),
      el('div', { class: 'rem-card__actions' }, [ticketsButton(event, false), removeButton(userId, event, card, onRemoved)]),
    ]),
  );
  return card;
}

/** An event that already happened: small and grey, with Clear. */
async function pastCard(userId, event, onRemoved) {
  const card = el('article', { class: 'rem-past' });
  const { node } = await eventPicture(event, 'rem-past__picture', clipUrl);
  card.append(
    node,
    el('div', { class: 'rem-past__text' }, [
      el('span', { class: 'rem-past__title', text: event.title }),
      el('span', { class: 'event-row__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}${event.emailSent || event.pushSent ? ' · reminder sent' : ''}` }),
    ]),
    removeButton(userId, event, card, onRemoved, { clear: true }),
  );
  return card;
}

function section(title, children, className = '') {
  return el('section', { class: `rem-section ${className}`.trim(), 'aria-label': title }, [el('h2', { class: 'rem-section__title', text: title }), ...children]);
}

export async function renderReminders({ session }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const bar = topBar({ profile, session, admin });
  const userId = session.user.id;

  let events;
  let follows = [];
  try {
    [events, follows] = await Promise.all([listMyReminders(userId), myTeams(userId).catch(() => [])]);
  } catch (error) {
    return [bar, back, el('h1', { class: 'title', text: 'My reminders' }), el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }

  const alerts = await alertsBox(userId);
  const { next, groups, past } = groupReminders(events);
  let count = (next ? 1 : 0) + groups.reduce((sum, group) => sum + group.events.length, 0);
  const intro = el('p', { class: 'lead' });
  const update = () => {
    intro.textContent = count === 0
      ? 'No reminders yet. Tap "Remind me" on any event and it shows here.'
      : `${count} ${count === 1 ? 'event' : 'events'} coming up · we email you the day before, and buzz your phone 2 hours before.`;
  };
  update();
  const gone = () => { count -= 1; update(); };

  const parts = [];
  if (next) parts.push(section('Next up', [await heroCard(userId, next, gone, follows)]));
  for (const group of groups) {
    parts.push(section(group.title, [el('div', { class: 'rem-grid' }, await Promise.all(group.events.map((event) => gridCard(userId, event, gone, follows))))]));
  }
  if (count === 0) {
    parts.push(el('a', { href: '#/', class: 'rem-empty' }, [
      el('span', { class: 'rem-empty__title', text: 'Want something here?' }),
      el('span', { class: 'event-row__meta', text: 'Tap "Remind me" on any event in Discover.' }),
    ]));
  }
  if (past.length > 0) parts.push(section('Already happened', await Promise.all(past.slice(0, 10).map((event) => pastCard(userId, event, () => {}))), 'rem-section--past'));

  return [
    bar,
    back,
    el('header', { class: 'rem-head' }, [
      el('div', {}, [el('h1', { class: 'title rem-head__title', text: 'My reminders' }), intro]),
      el('div', { class: 'rem-phone' }, [await phonePanel(userId)]),
    ]),
    // Following a team may add reminders: draw the page again so they show.
    await myTeamsBox(userId, () => { location.reload(); }),
    // The switches for what plusespot may send (047).
    ...(alerts ? [alerts] : []),
    ...parts,
  ];
}
