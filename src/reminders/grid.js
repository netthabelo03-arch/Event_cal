// My reminders as a grid: which event is next, the rest grouped by month,
// and the ones that already happened. Pure helpers, for tests.

import { formatWhen } from '../events/rules.js';

const DAY = 86400000;

function joburgDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date(ms));
}

/** "Today", "Tomorrow", "In 3 days", "In 2 weeks", "In 3 months". */
export function countdownLabel(startsAt, now = Date.now()) {
  const start = Date.parse(startsAt);
  if (start <= now) return 'Now';
  const days = Math.round((Date.parse(`${joburgDate(start)}T00:00:00Z`) - Date.parse(`${joburgDate(now)}T00:00:00Z`)) / DAY);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return `In ${days} days`;
  if (days < 60) return `In ${Math.round(days / 7)} weeks`;
  return `In ${Math.round(days / 30)} months`;
}

/** The month tile: { month: 'DEC', day: '14' }. */
export function dateTile(startsAt) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'short', day: 'numeric' }).formatToParts(new Date(startsAt)).map((part) => [part.type, part.value]));
  return { month: parts.month.toUpperCase().replace('.', ''), day: String(Number(parts.day)) };
}

/** "December 2026", the heading a group of events sits under. */
export function monthName(startsAt) {
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'long', year: 'numeric' }).format(new Date(startsAt));
}

/** When the reminders go out: the email the day before, the phone 2 hours before. */
export function reminderWhen(startsAt) {
  const emailDay = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.parse(startsAt) - DAY));
  return `Email ${emailDay.replace(',', '')} · phone 2 h before`;
}

/** "From R150", "Free entry", or '' with no ticket types. */
export function fromPrice(types) {
  if (!types || types.length === 0) return '';
  const cents = Math.min(...types.map((type) => Number(type.price_cents) || 0));
  return cents === 0 ? 'Free entry' : `From R${Math.round(cents / 100).toLocaleString('en-US')}`;
}

/**
 * Split the reminders: the next event, the rest in groups by month, and past
 * ones (ended, or started with no end) newest first. Soonest first within a group.
 */
export function groupReminders(events, now = Date.now()) {
  const sorted = events.slice().sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const over = (event) => Date.parse(event.ends_at ?? event.starts_at) <= now;
  const coming = sorted.filter((event) => !over(event));
  const past = sorted.filter(over).reverse();
  const [next, ...rest] = coming;
  const groups = [];
  for (const event of rest) {
    const title = monthName(event.starts_at);
    const group = groups.find((item) => item.title === title) ?? (groups.push({ title, events: [] }), groups.at(-1));
    group.events.push(event);
  }
  return { next: next ?? null, groups, past };
}

/** An .ics calendar file for the event (what "Add to calendar" downloads). */
export function calendarFile(event, link) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (text) => String(text ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);
  const start = Date.parse(event.starts_at);
  const end = event.ends_at ? Date.parse(event.ends_at) : start + 3 * 3600000;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//plusespot//Reminders//EN', 'BEGIN:VEVENT',
    `UID:${event.id}@plusespot`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(event.title)}`, `LOCATION:${esc([event.venue, event.city].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${esc(`${formatWhen(event.starts_at)} · tickets and details: ${link}`)}`, `URL:${link}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
