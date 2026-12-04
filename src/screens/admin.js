// The Admin overview: the key numbers for a period, what needs the Admin now,
// ticket sales by day, the events selling best, and on the side the launch
// to-do list and the most liked songs. Admins only (the numbers come from
// admin_overview, 039, which refuses anyone else).

import { getClient } from '../auth/client.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar, displayName } from '../usermenu.js';
import { el, linkTo } from '../dom.js';
import { loadQueue, inboxEntries, rand, changeLabel } from '../admin/queue.js';
import { adminTodo } from '../admin/tasks.js';
import { mostLiked } from '../music/social.js';
import { likesLabel, playsLabel } from '../music/rules.js';
import { formatWhen } from '../events/rules.js';
import { mostLikedEvents, eventLikesLabel } from '../events/likes.js';

export const PERIODS = [
  { days: 1, name: 'Today' },
  { days: 7, name: '7 days' },
  { days: 28, name: '28 days' },
];

export async function adminOverview(days) {
  const client = await getClient();
  const { data, error } = await client.rpc('admin_overview', { p_days: days });
  if (error) throw error;
  return data;
}

/** "Good afternoon" by the Johannesburg hour. */
export function greetingFor(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function joburgHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: 'numeric', hourCycle: 'h23' }).format(now));
}

function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'long', day: 'numeric', month: 'long' }).format(now);
}

function dayName(iso, short) {
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', ...(short ? { day: 'numeric' } : { weekday: 'short' }) }).format(new Date(`${iso}T00:00:00Z`));
}

function stat(label, value, note, tone = '') {
  return el('div', { class: `admin-stat${tone ? ` admin-stat--${tone}` : ''}` }, [
    el('span', { class: 'admin-stat__label', text: label }),
    el('span', { class: 'admin-stat__value', text: value }),
    el('span', { class: 'admin-stat__note', text: note }),
  ]);
}

function stats(numbers, waiting, overdue) {
  const people = Number(numbers.new_people) || 0;
  const wait = el('a', { href: '#/review', class: 'admin-stat admin-stat--waiting' }, [
    el('span', { class: 'admin-stat__label', text: 'Waiting for you' }),
    el('span', { class: 'admin-stat__value', text: String(waiting) }),
    el('span', { class: 'admin-stat__note', text: `${overdue > 0 ? `${overdue} overdue · ` : ''}open inbox ›` }),
  ]);
  return el('section', { class: 'admin-stats', 'aria-label': 'Key numbers' }, [
    stat('Ticket sales', rand(numbers.sales_cents), changeLabel(Number(numbers.sales_cents), Number(numbers.prev_sales_cents)) || `plusespot fee ${rand(numbers.fee_cents)}`, Number(numbers.sales_cents) >= Number(numbers.prev_sales_cents) ? 'up' : ''),
    stat('Tickets sold', Number(numbers.tickets_sold).toLocaleString('en-US'), `${numbers.live_events} live ${Number(numbers.live_events) === 1 ? 'event' : 'events'}`),
    stat('Listeners', Number(numbers.listeners).toLocaleString('en-US'), `${Number(numbers.plays_total).toLocaleString('en-US')} plays in all`, 'music'),
    stat('New people', people.toLocaleString('en-US'), `${numbers.new_hosts} hosts · ${numbers.new_artists} artists · ${numbers.new_goers} goers`),
    wait,
  ]);
}

function needsYou(entries) {
  const top = entries.filter((entry) => ['dispute', 'report', 'time'].includes(entry.kind)).slice(0, 3);
  const events = entries.filter((entry) => entry.kind === 'event').length;
  const songs = entries.filter((entry) => entry.kind === 'music').length;
  const row = (entry) => el('a', { href: '#/review', class: `admin-need${entry.urgent ? ' admin-need--urgent' : ''}` }, [
    el('span', { class: `admin-need__tag admin-need__tag--${entry.kind}`, text: entry.urgent ? 'Overdue' : entry.label.split(' · ')[0] }),
    el('span', { class: 'admin-need__text' }, [el('span', { class: 'admin-need__title', text: entry.title }), el('span', { class: 'admin-need__sub', text: entry.sub })]),
    el('span', { class: 'admin-need__go', text: entry.urgent ? 'Decide' : 'Look' }),
  ]);
  const tile = (kind, n, word) => el('a', { href: '#/review', class: `admin-tile admin-tile--${kind}` }, [
    el('span', { class: 'admin-tile__count', text: `${n} ${word}${n === 1 ? '' : 's'}` }),
    el('span', { class: 'admin-tile__sub', text: n === 0 ? 'all done' : 'to review' }),
  ]);
  return el('section', { class: 'admin-card', 'aria-labelledby': 'admin-now' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'admin-now', class: 'admin-card__title', text: 'Needs you now' }),
      ...(entries.length > 0 ? [linkTo('#/review', `See all ${entries.length} ›`)] : []),
    ]),
    ...(entries.length === 0 ? [el('p', { class: 'event-row__meta', text: 'Nothing is waiting. Well done.' })] : top.map(row)),
    el('div', { class: 'admin-tiles' }, [tile('event', events, 'event'), tile('music', songs, 'song')]),
  ]);
}

function salesChart(numbers) {
  const daily = numbers.daily ?? [];
  const most = Math.max(1, ...daily.map((day) => Number(day.cents)));
  const many = daily.length > 7;
  const best = daily.reduce((top, day) => (Number(day.cents) > Number(top?.cents ?? -1) ? day : top), null);
  const bars = el('div', { class: `admin-chart${many ? ' admin-chart--many' : ''}`, role: 'img', 'aria-label': best && Number(best.cents) > 0 ? `Ticket sales by day. Best day ${dayName(best.day)} ${best.day}: ${rand(best.cents)}` : 'No ticket sales in this period' },
    daily.map((day) => {
      const cents = Number(day.cents);
      return el('div', { class: 'admin-chart__col' }, [
        ...(many ? [] : [el('span', { class: 'admin-chart__value', text: cents > 0 ? rand(cents) : '' })]),
        el('span', { class: `admin-chart__bar${day === best && cents > 0 ? ' admin-chart__bar--best' : ''}`, style: `height:${Math.max(cents > 0 ? 4 : 1, Math.round((cents / most) * 100))}%`, title: `${day.day}: ${rand(cents)}` }),
        el('span', { class: 'admin-chart__day', text: many ? dayName(day.day, true) : dayName(day.day) }),
      ]);
    }));
  return el('section', { class: 'admin-card', 'aria-labelledby': 'admin-sales' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'admin-sales', class: 'admin-card__title', text: daily.length === 1 ? 'Ticket sales today' : `Ticket sales, last ${daily.length} days` }),
      el('span', { class: 'event-row__meta', text: `plusespot fee earned: ${rand(numbers.fee_cents)}` }),
    ]),
    bars,
  ]);
}

function sellingBest(numbers) {
  const events = numbers.top_events ?? [];
  return el('section', { class: 'admin-card', 'aria-labelledby': 'admin-best' }, [
    el('div', { class: 'admin-card__head' }, [el('h2', { id: 'admin-best', class: 'admin-card__title', text: 'Selling best' })]),
    events.length === 0
      ? el('p', { class: 'event-row__meta', text: 'No live events coming up.' })
      : el('div', { class: 'admin-table-box' }, [el('table', { class: 'admin-table' }, [
        el('thead', {}, [el('tr', {}, ['Event', 'Host', 'Sold', 'Sales'].map((name) => el('th', { scope: 'col', text: name })))]),
        el('tbody', {}, events.map((event) => {
          const pct = event.capacity > 0 ? Math.min(100, Math.round((event.sold / event.capacity) * 100)) : 0;
          return el('tr', {}, [
            el('td', {}, [el('a', { href: `#/event/${event.id}`, class: 'admin-table__title', text: event.title }), el('span', { class: 'admin-table__sub', text: `${formatWhen(event.starts_at)} · ${event.venue}` })]),
            el('td', { text: event.host_name || '—' }),
            el('td', {}, [el('span', { class: 'admin-meter' }, [
              el('span', { class: 'sold-meter', role: 'img', 'aria-label': `${pct}% sold` }, [el('span', { class: 'sold-meter__fill', style: `width:${pct}%` })]),
              el('span', { text: `${event.sold}/${event.capacity}` }),
            ])]),
            el('td', { class: 'admin-table__money', text: rand(event.sales_cents) }),
          ]);
        })),
      ])]),
  ]);
}

/** Admins only: the most liked live songs, with likes and plays. */
export async function mostLikedSection(limit = 5) {
  let songs;
  try {
    songs = await mostLiked(limit);
  } catch (error) {
    return el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) });
  }
  return el('section', { class: 'admin-card', 'aria-labelledby': 'admin-liked' }, [
    el('h2', { id: 'admin-liked', class: 'admin-card__title', text: 'Most liked songs' }),
    songs.length === 0
      ? el('p', { class: 'event-row__meta', text: 'No likes yet.' })
      : el('ol', { class: 'admin-liked' }, songs.map((song, index) => el('li', { class: 'admin-liked__row' }, [
        el('span', { class: 'admin-liked__rank', text: String(index + 1) }),
        el('span', { class: 'admin-liked__text' }, [
          linkTo(`#/track/${song.track_id}`, song.title),
          el('span', { class: 'event-row__meta', text: `${song.artist_name || 'An artist'} · ${playsLabel(song.plays)}` }),
        ]),
        el('span', { class: 'admin-liked__likes', text: likesLabel(song.likes) }),
      ]))),
  ]);
}

/** Admins only: the most liked live events (042), with likes and views. */
export async function mostLikedEventsSection(limit = 5) {
  let events;
  try {
    events = await mostLikedEvents(limit);
  } catch (error) {
    return el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) });
  }
  return el('section', { class: 'admin-card', 'aria-labelledby': 'admin-liked-events' }, [
    el('h2', { id: 'admin-liked-events', class: 'admin-card__title', text: 'Most liked events' }),
    events.length === 0
      ? el('p', { class: 'event-row__meta', text: 'No likes yet.' })
      : el('ol', { class: 'admin-liked' }, events.map((event, index) => el('li', { class: 'admin-liked__row' }, [
        el('span', { class: 'admin-liked__rank', text: String(index + 1) }),
        el('span', { class: 'admin-liked__text' }, [
          linkTo(`#/event/${event.event_id}`, event.title),
          el('span', { class: 'event-row__meta', text: `${event.host_name || 'A host'} · ${formatWhen(event.starts_at)} · ${event.views.toLocaleString('en-US')} views` }),
        ]),
        el('span', { class: 'admin-liked__likes', text: eventLikesLabel(event.likes) }),
      ]))),
  ]);
}

export async function renderAdmin({ session }) {
  const { profile, admin } = await loadViewer(session);
  const bar = topBar({ profile, session, admin });
  if (!admin) return [bar, el('h1', { class: 'title', text: 'Admin' }), el('p', { class: 'notice', text: 'This page is for admins only.' })];

  let days = 7;
  try {
    days = Number(sessionStorage.getItem('plusespot.admin-days')) || 7;
  } catch {
    days = 7;
  }
  const name = displayName(profile, session).split(' ')[0];
  const periods = el('div', { class: 'admin-periods', role: 'group', 'aria-label': 'Period' });
  const numbersSpot = el('div', { class: 'admin-numbers' });
  const main = el('div', { class: 'admin-main' });
  const side = el('aside', { class: 'admin-side', 'aria-label': 'To-do and songs' });

  let queue;
  try {
    queue = await loadQueue();
  } catch (error) {
    return [bar, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  const entries = inboxEntries(queue);
  const overdue = entries.filter((entry) => entry.urgent).length;

  async function draw() {
    periods.replaceChildren(...PERIODS.map((period) => {
      const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(period.days === days), text: period.name });
      button.addEventListener('click', () => {
        days = period.days;
        try { sessionStorage.setItem('plusespot.admin-days', String(days)); } catch { /* private mode */ }
        draw();
      });
      return button;
    }));
    let numbers;
    try {
      numbers = await adminOverview(days);
    } catch (error) {
      numbersSpot.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) }));
      main.replaceChildren(needsYou(entries));
      return;
    }
    numbersSpot.replaceChildren(stats(numbers, entries.length, overdue));
    main.replaceChildren(needsYou(entries), salesChart(numbers), sellingBest(numbers));
  }

  const [, liked, likedEvents, todo] = await Promise.all([draw(), mostLikedSection(), mostLikedEventsSection(), adminTodo(session.user.id)]);
  side.append(todo, likedEvents, liked);

  return [
    bar,
    el('header', { class: 'admin-head' }, [
      el('div', {}, [
        el('p', { class: 'admin-head__date', text: today() }),
        el('h1', { class: 'title admin-head__title', text: `${greetingFor(joburgHour())}, ${name}` }),
      ]),
      periods,
    ]),
    numbersSpot,
    el('div', { class: 'admin-layout' }, [main, side]),
  ];
}
