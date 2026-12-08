// Discover's headline changes every few seconds: 70 short lines, each shown
// in one of five type styles, so the top of the screen works like a small
// advert. "Find your next event" always comes first; the rest are shuffled,
// and "chieftown to the world 👶 Masigwena" comes back after every five lines.

import { pageMoving, onScreen } from '../steady.js';

import { shownHeadlines } from '../switches.js';

export const HEADLINES = [
  // Finding events
  'Find your next event',
  'Tonight starts here.',
  'Your weekend, sorted.',
  "See what's on near you",
  'Something good is on tonight',
  'Plans made easy',
  "Never miss what's on",
  'The city is calling',
  'Go out more',
  'Find it. Book it. Be there.',
  'What are you doing Saturday?',
  'Good times, close by',
  'From stadiums to rooftops',
  'Big nights, small nights, all here',
  'chieftown to the world 👶 Masigwena',
  "Don't hear about it on Monday",
  'Be where it happens',
  'Your next story starts here',
  'Make this weekend count',
  "There's always something on",
  // Tickets
  'Tickets in two taps',
  'Book in seconds',
  'Your ticket, on your phone',
  'Skip the queue',
  'Scan in at the door',
  'No printing. Just show up.',
  'Clear prices before you pay',
  'Bring the whole crew',
  'Free events, too',
  'Seats are going fast',
  'Book early, relax later',
  "One QR code. You're in.",
  'All your tickets in one wallet',
  'Secure checkout',
  // Reminders and teams
  "We'll remind you",
  'Set a reminder, never forget',
  'Follow your team',
  'Every match, on your calendar',
  'Never miss kick-off',
  'A nudge before the doors open',
  'Save the date in one tap',
  'Your events, on time',
  // More to go to (these replaced the lines about music and the feed, 6 Dec)
  'See the clip before you go',
  'New events, every week',
  'Discover local events',
  'Tap in to something new',
  'The city, right now',
  'From the couch to the crowd',
  'Follow hosts you love',
  'Every event, one place',
  'Like it, then be there',
  'Fresh plans, close to home',
  'Events from your city',
  'Install plusespot in one tap',
  // For hosts
  'Hosting? Sell out your show.',
  'Put your event on the map',
  'Sell tickets today',
  'Fill the room',
  'Promote your event here',
  'See your sales as they happen',
  'Scan guests in with your phone',
  'Your event, in front of the right people',
  'From first ticket to full house',
  'List your event in minutes',
  // For sellers
  'Sellers: book your stall',
  'Sell at the next market',
  'Apply for a stall in a tap',
  'Grow your customers',
  'Your stall, their crowd',
  'Set up where the people are',
];

/** Each line stays this long. */
export const HEADLINE_SECONDS = 3.5;

/**
 * The five type styles that take turns. `phone` and `laptop` are the largest
 * sizes; `width` is roughly how wide one letter is, as a share of the size
 * (capitals are wider), used to shrink long lines onto one line.
 */
export const HEADLINE_STYLES = [
  { id: 'bold', phone: 26, laptop: 32, width: 0.54 },
  { id: 'italic', phone: 30, laptop: 38, width: 0.47 },
  { id: 'caps', phone: 21, laptop: 26, width: 0.7 },
  { id: 'serif', phone: 29, laptop: 36, width: 0.5 },
  { id: 'medium', phone: 22, laptop: 28, width: 0.53 },
];

/** The line that comes back again and again. */
export const REPEATED_HEADLINE = 'chieftown to the world 👶 Masigwena';

/** It shows after every this many other lines. */
export const REPEAT_AFTER = 5;

/**
 * Five lines that always come together and in this order, after every ten
 * other lines (owner's wording, 8 Dec 2026). They are not among the 70.
 */
export const STORY_HEADLINES = [
  "For the next event you're looking for",
  'Taki bought the ticket',
  'Hope also bought the ticket',
  'Your friends already bought tickets',
  'What are you waiting for?',
];

/** The five lines come back after every this many other lines. */
export const STORY_AFTER = 10;

/** Where a headline carries its picture: this mark in the text is swapped for the drawing below. */
export const HEADLINE_PICTURE = '👶';

/**
 * A baby wrapped in a blanket, drawn in the line's own colour so it blends
 * with the words in every type style, light and dark (phones have no such
 * emoji; theirs is a bare baby's face).
 */
export const WRAPPED_BABY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
  // The blanket, with the face left open.
  + '<path fill="currentColor" fill-rule="evenodd" d="M12 1.6c-3.9 0-6.9 2.900-6.900 6.600 0 1 .2 2 .7 2.900-1 1.700-1.500 3.500-1.500 5.200 0 3.900 3.400 6.300 7.700 6.300s7.700-2.400 7.700-6.300c0-1.700-.5-3.500-1.500-5.200.5-.9.7-1.900.7-2.900 0-3.700-3-6.600-6.900-6.600zm0 3.300a3.700 3.700 0 1 1 0 7.400 3.700 3.700 0 0 1 0-7.400z"/>'
  // The folds of the blanket, crossing over the chest.
  + '<path fill="none" stroke="var(--color-ground)" stroke-width="1.300" stroke-linecap="round" d="M6.300 13.200c2.500 3.300 6 5.600 10.200 6.700M17.700 13.200c-1.500 2-3.300 3.500-5.300 4.500"/>'
  // The sleeping face.
  + '<path fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" d="M10 8.300c.4.4.9.4 1.300 0M12.700 8.300c.4.4.9.4 1.300 0M11.200 10.100c.5.300 1.100.300 1.600 0"/>'
  + '</svg>';

/**
 * One round of lines: "Find your next event" first, the others shuffled, and
 * the repeated line after every five of them.
 */
export function headlineOrder(lines = HEADLINES, random = Math.random) {
  const rest = lines.slice(1).filter((line) => line !== REPEATED_HEADLINE);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const others = [lines[0], ...rest];
  if (!lines.includes(REPEATED_HEADLINE)) return others;
  const order = [];
  others.forEach((line, index) => {
    order.push(line);
    if ((index + 1) % REPEAT_AFTER === 0) order.push(REPEATED_HEADLINE);
  });
  return order;
}

/**
 * A round with the five story lines put in, together and in order, after every
 * tenth line (the returning "chieftown" line counts as a line).
 */
export function withStory(order, story = STORY_HEADLINES, after = STORY_AFTER) {
  if (story.length === 0) return [...order];
  const out = [];
  order.forEach((line, index) => {
    out.push(line);
    if ((index + 1) % after === 0) out.push(...story);
  });
  // A round that does not end on a tenth line still ends with them, so they
  // also come ten lines after the last time when the round starts again.
  if (order.length % after !== 0) out.push(...story);
  return out;
}

/** The type size, in px, that keeps `text` on one line `room` px wide. */
export function headlineSize(text, style, room, wide = false) {
  const most = wide ? style.laptop : style.phone;
  const fits = Math.floor(room / (Math.max(1, text.length) * style.width));
  return Math.max(14, Math.min(most, fits));
}

/**
 * The changing headline. Screen readers hear "Find your next event" once, not
 * every change. It stops by itself when the screen is left.
 * @param {typeof document.createElement} make  el() from dom.js
 */
export function headline(make) {
  const lines = withStory(headlineOrder(shownHeadlines(HEADLINES)));
  const line = make('span', { class: 'dsc-headline__line', 'aria-hidden': 'true' });
  const node = make('h1', { class: 'dsc-headline', 'aria-label': HEADLINES[0] }, [line]);
  let index = 0;
  function show() {
    const text = lines[index % lines.length];
    const style = HEADLINE_STYLES[index % HEADLINE_STYLES.length];
    const wide = typeof window === 'object' && window.innerWidth >= 1024;
    const room = node.clientWidth || (wide ? 560 : 340);
    line.className = `dsc-headline__line dsc-headline__line--${style.id}`;
    line.style.fontSize = `${headlineSize(style.id === 'caps' ? text.toUpperCase() : text, style, room, wide)}px`;
    // A picture in a line (the baby in "chieftown to the world 👶 Masigwena") sits upright and a touch smaller, so it reads as part of the line in every type style.
    const parts = text.split(HEADLINE_PICTURE);
    line.replaceChildren(...parts.flatMap((part, at) => {
      if (at === 0) return [part];
      const picture = document.createElement('span');
      picture.className = 'dsc-headline__picture';
      picture.innerHTML = WRAPPED_BABY;
      return [picture, part];
    }));
  }
  show();
  let seen = false;
  let misses = 0;
  const timer = setInterval(() => {
    if (!node.isConnected) {
      // The screen was left (or never shown): stop.
      misses += 1;
      if (seen || misses > 3) clearInterval(timer);
      return;
    }
    seen = true;
    // Not in the middle of a scroll, and not while out of sight (see src/steady.js).
    if (pageMoving() || !onScreen(node)) return;
    line.classList.add('is-leaving');
    setTimeout(() => {
      index += 1;
      show();
    }, 250);
  }, HEADLINE_SECONDS * 1000);
  return node;
}
