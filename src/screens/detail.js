// Details of one item (an event, a host or an artist). Only for signed-in people.
// A real event shows its full clip and details. Sample items, and host and
// artist pages, are placeholders until later sprints.

import { getEvent, clipUrl, listHostEvents, recordView } from '../events/api.js';
import { eventGallery } from '../events/photos.js';
import { isBanner } from '../media/fit.js';
import { noteView, upcomingLabel } from '../events/discovery.js';
import { eventCard } from '../events/cards.js';
import { hasReminder, addReminder, removeReminder } from '../reminders/api.js';
import { teamCards } from '../reminders/teamui.js';
import { myTeams, followedTeams } from '../reminders/teams.js';
import { phonePanel } from '../reminders/panel.js';
import { ticketsBox } from '../tickets/box.js';
import { stallBox } from '../stalls/box.js';
import { autoplayFull } from '../events/preview.js';
import { MAX_CLIP_SECONDS } from '../rules/clip.js';
import { CATEGORIES, formatWhenRange, ticketsOnSale, isEventId, statusOf } from '../events/rules.js';
import { durationLabel, mapsLink, dayVenue, priceBadge, eventsCount } from '../events/bits.js';
import { dateTileNode } from '../events/tiles.js';
import { likedEventIds, eventLikeCounts, likeState, shortCount, eventLikesLabel, HEART_ICON } from '../events/likes.js';
import { rotatingPicture } from '../events/rotator.js';
import { countdownLabel, calendarFile } from '../reminders/grid.js';
import { formatRand } from '../tickets/rules.js';
import { friendlyAuthError } from '../auth/errors.js';
import { findSample, initials } from '../sample.js';
import { getTrack, listArtistTracks, listLiveTracks } from '../music/api.js';
import { currentTrack, playTrack, playing } from '../music/deck.js';
import { askToSignIn } from '../gate.js';
import { nowPlayingPage, playNow } from '../music/nowplaying.js';
import { followerCount, artistShows, eventLineup, eventGuestNames } from '../music/social.js';
import { followButton, followersLabel, nextEventLine } from '../music/socialui.js';
import { artistAbout, aboutSentenceParts, adminClearAbout } from '../music/about.js';
import { takeGoToTickets, goToTickets } from '../gotickets.js';
import { artistBadges, tickBadge, listenersLabel, GOLD_LISTENERS } from '../music/ticks.js';
import { reportPanel } from '../reports/panel.js';
import { canReport } from '../reports/reports.js';
import { queueRow } from '../music/cards.js';
import { genreName, genreTone, playsLabel, popularFirst, mainGenre, artistsFrom } from '../music/rules.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon, linkTo, whileBusy } from '../dom.js';
import { NOW } from '../switches.js';

const PLAY_ICON = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const SHARE_ICON = '<path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6"></path>';
const BELL_ICON = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path>';
const TICK_ICON = '<path d="M20 6 9 17l-5-5"></path>';
const CALENDAR_ICON = '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>';
const PIN_ICON = '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"></path><circle cx="12" cy="10" r="3"></circle>';

const KIND_LABEL = { event: 'Event', host: 'Host', artist: 'Artist', track: 'Track' };
const COMING = {
  event: 'The full event page, with its clip, reminders and tickets, arrives in Sprints 3 to 5.',
  host: 'Host pages arrive with the Discover feed in Sprint 3.',
  artist: 'This is a sample artist. Real artists appear here once their music is approved.',
  track: '',
};

const SEEN_KEY = 'event-cal.views';

/** Count a view at most once a day per event on this device. Never blocks the page. */
function countView(eventId) {
  let seen = {};
  try {
    seen = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? '{}');
  } catch {
    seen = {};
  }
  const result = noteView(seen, eventId, Date.now());
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(result.seen));
  } catch {
    // Without storage every visit counts; that is acceptable.
  }
  if (result.count) recordView(eventId).catch(() => {});
}

/** A real host's page: their name and upcoming events. */
async function realHost(hostId) {
  let events;
  try {
    events = await listHostEvents(hostId);
  } catch (error) {
    return [el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  if (events.length === 0) {
    return [el('h1', { class: 'title', text: 'No upcoming events' }), el('p', { class: 'lead', text: 'This host has nothing coming up right now.' })];
  }
  const name = events.find((event) => event.host_name)?.host_name || 'A host';
  const cards = await Promise.all(events.map(eventCard));
  return [
    el('div', { class: 'detail detail--host' }, [
      el('span', { class: 'card__art detail__art', 'aria-hidden': 'true', text: initials(name) || 'H' }),
      el('div', { class: 'stack' }, [
        el('p', { class: 'caption', text: 'Host' }),
        el('h1', { class: 'title', text: name }),
        el('p', { class: 'lead', text: upcomingLabel(events.length) }),
      ]),
    ]),
    el('div', { class: 'grid' }, cards.map((card) => card.node)),
  ];
}

/**
 * "Remind me" and, once set, the phone-notification offer. The button is
 * returned apart (`box.button`), so it can sit in the row under the pictures
 * while the message and the phone offer stay in the page's body.
 */
async function reminderBox(userId, eventId, event = null) {
  const box = el('div', { class: 'stack reminder-box' });
  if (!userId) {
    const ask = el('button', { type: 'button', class: 'button button--quiet evp-action' }, [icon(BELL_ICON, 18), 'Remind me']);
    ask.addEventListener('click', () => askToSignIn('reminder', `#/event/${eventId}`));
    box.button = ask;
    box.hidden = true;
    return box;
  }
  let reminded = false;
  try {
    reminded = await hasReminder(userId, eventId);
  } catch {
    reminded = false;
  }
  const button = el('button', { type: 'button', class: 'button evp-action' });
  const message = el('p', { class: 'event-row__meta', role: 'status' });
  let phone = null;

  // A reminder set because they follow one of the teams playing (041).
  let because = [];
  if (event?.teams?.length) {
    try { because = followedTeams(event, await myTeams(userId)); } catch { because = []; }
  }
  async function show() {
    button.className = reminded ? 'button button--quiet evp-action evp-action--on' : 'button button--quiet evp-action';
    button.replaceChildren(icon(reminded ? TICK_ICON : BELL_ICON, 18), reminded ? 'Reminder set' : 'Remind me');
    button.setAttribute('aria-pressed', String(reminded));
    message.textContent = reminded
      ? `Reminder set${because.length ? ` because you follow ${because.join(' and ')}` : ''}. We email you 1 day before and buzz your phone 2 hours before. Press again to remove it.`
      : '';
    box.hidden = !reminded;
    if (reminded && !phone) {
      phone = await phonePanel(userId);
      box.append(phone);
    } else if (!reminded && phone) {
      phone.remove();
      phone = null;
    }
  }

  button.addEventListener('click', async () => {
    let problem = null;
    // whileBusy puts the button's old words back when it finishes,
    // so the new words are set after it, not inside it.
    await whileBusy(button, reminded ? 'Removing…' : 'Setting reminder…', async () => {
      try {
        if (reminded) await removeReminder(userId, eventId);
        else await addReminder(userId, eventId);
        reminded = !reminded;
      } catch (error) {
        problem = error;
      }
    });
    await show();
    if (problem) {
      message.textContent = friendlyAuthError(problem);
      box.hidden = false;
    }
  });

  box.append(message);
  box.button = button;
  await show();
  // Following or unfollowing a team on this page changes the reminder too.
  box.refresh = async (follows) => {
    because = event ? followedTeams(event, follows) : [];
    try { reminded = await hasReminder(userId, eventId); } catch { /* keep what we had */ }
    await show();
  };
  return box;
}

/** The heart and the number of likes (042). Everyone sees the number; liking asks a signed-out person to log in. */
async function likeButton(event, viewerId) {
  const [liked, counts] = await Promise.all([
    likedEventIds(viewerId).catch(() => new Set()),
    eventLikeCounts([event.id]).catch(() => new Map()),
  ]);
  const button = el('button', { type: 'button', class: 'button button--quiet evp-action evp-like' });
  const likes = likeState({
    userId: viewerId,
    eventId: event.id,
    on: liked.has(event.id),
    count: counts.get(event.id) ?? 0,
    draw: ({ on, count }) => {
      button.replaceChildren(icon(HEART_ICON, 18), count > 0 ? shortCount(count) : 'Like');
      button.classList.toggle('evp-like--on', on);
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', `${on ? 'Unlike' : 'Like'} ${event.title} · ${eventLikesLabel(count)}`);
    },
    askToSignIn: () => askToSignIn('like', `#/event/${event.id}`),
  });
  button.addEventListener('click', () => likes.toggle());
  return button;
}

/** "Share": the phone's share sheet, or the link copied. */
function shareButton(title, hash) {
  const button = el('button', { type: 'button', class: 'button button--quiet evp-action' }, [icon(SHARE_ICON, 18), 'Share']);
  button.addEventListener('click', async () => {
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        button.replaceChildren(icon(TICK_ICON, 18), 'Link copied');
        setTimeout(() => button.replaceChildren(icon(SHARE_ICON, 18), 'Share'), 2000);
      }
    } catch {
      // Share sheet closed.
    }
  });
  return button;
}

/** "Calendar": downloads an .ics file for the event. */
function calendarButton(event) {
  const link = `${window.location.origin}${window.location.pathname}#/event/${event.id}`;
  const button = el('a', { class: 'button button--quiet evp-action', download: `${event.title.replace(/[^\p{L}\p{N} ]+/gu, '').trim() || 'event'}.ics` }, [icon(CALENDAR_ICON, 18), 'Calendar']);
  button.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(calendarFile(event, link))}`;
  return button;
}

/** The host's picture (their initials) and name, with how many events they have coming up. */
function hostRow(event, count) {
  return el('a', { class: 'evp-host', href: `#/host/${event.host_id}` }, [
    el('span', { class: 'evp-host__photo', 'aria-hidden': 'true', text: initials(event.host_name || '') || 'H' }),
    el('span', { class: 'evp-host__text' }, [
      el('span', { class: 'evp-host__name', text: `Hosted by ${event.host_name || 'a host'}` }),
      ...(count > 0 ? [el('span', { class: 'evp-host__count', text: `${eventsCount(count)} coming up` })] : []),
    ]),
  ]);
}

/** When and where: the day and times, how long it runs, the venue and a Maps link. */
function factsBox(event) {
  const duration = durationLabel(event.starts_at, event.ends_at);
  const maps = el('a', { class: 'text-link', href: mapsLink(event.venue, event.city), target: '_blank', rel: 'noopener', text: 'Open in Maps' });
  return el('div', { class: 'evp-facts' }, [
    el('div', { class: 'evp-fact' }, [
      el('span', { class: 'evp-fact__icon', 'aria-hidden': 'true' }, [icon(CALENDAR_ICON, 20)]),
      el('span', { class: 'evp-fact__text' }, [
        el('span', { class: 'evp-fact__main', text: formatWhenRange(event.starts_at, event.ends_at) }),
        ...(duration ? [el('span', { class: 'evp-fact__note', text: `${countdownLabel(event.starts_at)} · ${duration}` })] : [el('span', { class: 'evp-fact__note', text: countdownLabel(event.starts_at) })]),
      ]),
    ]),
    el('div', { class: 'evp-fact' }, [
      el('span', { class: 'evp-fact__icon', 'aria-hidden': 'true' }, [icon(PIN_ICON, 20)]),
      el('span', { class: 'evp-fact__text' }, [
        el('span', { class: 'evp-fact__main', text: event.venue }),
        el('span', { class: 'evp-fact__note' }, [`${event.city} · `, maps]),
      ]),
    ]),
  ]);
}

/** The artists playing, as chips: those with music on plusespot link to it. */
function lineupChips(artists, guests) {
  const chips = [
    // While Music is switched off the names show without a link to listen.
    ...artists.map((artist) => (NOW.music ? el('a', { class: 'lineup-chip', href: `#/artist/${artist.id}` }, [
      el('span', { class: 'lineup-chip__photo', 'aria-hidden': 'true', text: initials(artist.name) || 'A' }),
      el('span', { class: 'lineup-chip__name', text: artist.name }),
      el('span', { class: 'lineup-chip__listen', text: '▶ listen' }),
    ]) : el('span', { class: 'lineup-chip lineup-chip--plain' }, [
      el('span', { class: 'lineup-chip__photo', 'aria-hidden': 'true', text: initials(artist.name) || 'A' }),
      el('span', { class: 'lineup-chip__name', text: artist.name }),
    ]))),
    ...guests.map((name) => el('span', { class: 'lineup-chip lineup-chip--plain' }, [
      el('span', { class: 'lineup-chip__photo', 'aria-hidden': 'true', text: initials(name) || 'A' }),
      el('span', { class: 'lineup-chip__name', text: name }),
    ])),
  ];
  return el('section', { class: 'evp-section', 'aria-label': 'Playing' }, [
    el('h2', { class: 'evp-section__title', text: 'Playing' }),
    el('div', { class: 'lineup-chips' }, chips),
  ]);
}

/** The host's other coming events, as small rows. */
function moreFromHost(event, others) {
  const rows = others.slice(0, 3).map((other) => {
    const picture = rotatingPicture(other, clipUrl, 'more-row__picture', { still: true });
    const bits = [dayVenue(other), priceBadge(other.ticket_types).replace('Free', 'free')].filter(Boolean);
    return el('a', { class: 'more-row', href: `#/event/${other.id}` }, [
      el('span', { class: 'more-row__art' }, [picture.node]),
      el('span', { class: 'more-row__text' }, [
        el('span', { class: 'more-row__title', text: other.title }),
        el('span', { class: 'more-row__meta', text: bits.join(' · ') }),
      ]),
      el('span', { class: 'more-row__go', 'aria-hidden': 'true', text: '›' }),
    ]);
  });
  return el('section', { class: 'evp-section', 'aria-label': `More from ${event.host_name}` }, [
    el('h2', { class: 'evp-section__title', text: `More from ${event.host_name || 'this host'}` }),
    el('div', { class: 'more-rows' }, rows),
  ]);
}

/**
 * The phone's sticky bar: the basket's count and total, and "Pay now", which
 * presses the ticket box's own button. Hidden until a ticket is chosen, and
 * on a laptop (where the box stays in view).
 */
function payBar(tickets) {
  const count = el('span', { class: 'pay-bar__count' });
  const total = el('span', { class: 'pay-bar__total' });
  const pay = el('button', { type: 'button', class: 'button button--primary pay-bar__button', text: 'Pay now' });
  pay.addEventListener('click', () => tickets.buy.click());
  const bar = el('div', { class: 'pay-bar' }, [el('span', { class: 'pay-bar__text' }, [count, total]), pay]);
  bar.hidden = true;
  bar.update = ({ count: n, totalCents }) => {
    bar.hidden = n === 0;
    count.textContent = `${n} ${n === 1 ? 'ticket' : 'tickets'}${totalCents > 0 ? ' · incl. fee' : ''}`;
    total.textContent = totalCents === 0 ? 'Free' : formatRand(totalCents);
    pay.textContent = totalCents === 0 ? 'Get tickets' : 'Pay now';
  };
  return bar;
}

async function realEvent(id, viewerId, navigate, profile = null) {
  let event;
  try {
    event = await getEvent(id);
  } catch (error) {
    return [el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  if (event === null) {
    return [el('h1', { class: 'title', text: 'Not found' }), el('p', { class: 'lead', text: 'This event is no longer available.' })];
  }
  // The host's other coming events: their count under the host's name, and "More from" at the end.
  const hostEvents = listHostEvents(event.host_id).catch(() => []);

  // The video and photos, swiped sideways (038).
  // A wide first picture is shown as a banner across the top on a laptop, as ticket sites do.
  let layout = null;
  let banner = false;
  const gallery = await eventGallery(event, clipUrl, {
    onShape: (shape) => {
      banner = isBanner(shape);
      layout?.classList.toggle('event-layout--banner', banner);
    },
    onVideo: (video) => {
      // Never play past the 30-second limit, even if a longer clip got through.
      video.addEventListener('timeupdate', () => {
        if (video.currentTime >= MAX_CLIP_SECONDS) video.pause();
      });
      // Start as soon as the screen is shown.
      setTimeout(() => autoplayFull(video), 0);
    },
  });
  const categoryName = CATEGORIES.find((item) => item.id === event.category)?.name ?? '';
  const live = event.status === 'live';
  const coming = Date.parse(event.starts_at) > Date.now();

  // The pictures, with the date tile and the countdown over them.
  const media = el('div', { class: 'evp-media' }, [
    gallery.node,
    dateTileNode(event.starts_at),
    ...(event.promoted ? [el('span', { class: 'evp-tag', text: 'Promoted' })] : []),
    ...(coming ? [el('span', { class: 'evp-when', text: countdownLabel(event.starts_at) })] : []),
  ]);

  const info = [];
  // The host (and admins) can open an event that is not live yet; say so.
  if (!live) {
    const status = statusOf(event.status);
    info.push(el('span', { class: `chip chip--${status.tone}`, text: event.host_id === viewerId ? `${status.label} — only you can see this` : status.label }));
  }
  info.push(el('div', { class: 'evp-head' }, [
    el('p', { class: 'caption', text: categoryName ? `Event · ${categoryName}` : 'Event' }),
    el('h1', { class: 'title evp-title', text: event.title }),
  ]));
  const others = (await hostEvents).filter((other) => other.id !== event.id);
  info.push(hostRow(event, others.length + (live ? 1 : 0)));
  info.push(factsBox(event));

  // Remind me, Calendar and Share, in one row under the pictures.
  let reminder = null;
  const actions = [];
  // A reminder only makes sense before the event starts.
  if (live && coming) {
    reminder = await reminderBox(viewerId, event.id, event);
    actions.push(reminder.button);
  }
  if (live) actions.unshift(await likeButton(event, viewerId));
  actions.push(calendarButton(event), shareButton(event.title, `#/event/${event.id}`));
  const actionRow = el('div', { class: 'evp-actions' }, actions);

  // Tickets are on sale until the event ends (a festival keeps selling while it
  // runs). The ticket box comes right after the details, so a buyer can still
  // swipe the photos just above it (on a laptop the photos stay on the left).
  let bar = null;
  if (live && ticketsOnSale(event, Date.now()) && event.host_id === viewerId) {
    // The Host's own event (046): no ticket box. The database refuses the order too.
    info.push(el('section', { class: 'own-event', 'aria-label': 'Tickets' }, [
      el('h2', { class: 'own-event__title', text: 'Tickets' }),
      el('p', { class: 'own-event__text', text: 'This is your own event, so you cannot buy tickets to it. Your sales are in My events.' }),
      linkTo('#/my-events', 'Open My events'),
      linkTo(`#/sellers/${event.id}`, 'Sellers at this event'),
    ]));
  } else if (live && ticketsOnSale(event, Date.now())) {
    let tickets = null;
    tickets = await ticketsBox(event, navigate, Boolean(viewerId), { onChange: (cart) => bar?.update(cart) });
    if (tickets) {
      tickets.id = 'tickets';
      info.push(tickets);
      bar = payBar(tickets);
      // No need for the bar while the box's own button is on the screen.
      if (typeof IntersectionObserver === 'function') {
        new IntersectionObserver((entries) => { bar.classList.toggle('pay-bar--away', entries.some((entry) => entry.isIntersecting)); }).observe(tickets.buy);
      }
      // Came from "Get tickets": bring the ticket box into view, photos above it where they fit.
      if (takeGoToTickets(event.id)) {
        setTimeout(() => tickets.scrollIntoView({ behavior: 'smooth', block: window.innerWidth >= 1024 ? 'start' : 'end' }), 300);
      }
    }
  }
  // Stalls (050): a registered seller, and nobody else, gets the stall box under the tickets.
  if (live && ticketsOnSale(event, Date.now())) {
    const stall = await stallBox(event, viewerId, profile);
    if (stall) info.push(stall);
  }
  if (live && coming && reminder) {
    // A sport match: the two teams, each with Follow team (041).
    const teams = await teamCards(event, viewerId, (follows) => reminder.refresh?.(follows));
    if (teams) info.push(teams);
    // What the reminder does, and the phone offer, once one is set.
    info.push(reminder);
  }
  if (event.description) {
    info.push(el('section', { class: 'evp-section', 'aria-label': 'About' }, [
      el('h2', { class: 'evp-section__title', text: 'About' }),
      el('p', { class: 'detail__text', text: event.description }),
    ]));
  }
  // Artists who accepted the Host's invite, each linking to their music.
  try {
    const [playing, guests] = await Promise.all([eventLineup(event.id), eventGuestNames(event.id).catch(() => [])]);
    const artists = playing.length > 0 ? artistsFrom(await listLiveTracks(200)).filter((artist) => playing.includes(artist.id)) : [];
    // Artists with music on plusespot link to their page; artists without an account are just named.
    if (artists.length + guests.length > 0) info.push(lineupChips(artists, guests));
  } catch {
    // No line-up shown; the event still opens.
  }
  if (others.length > 0) info.push(moreFromHost(event, others));
  if (viewerId && canReport(event, event.host_id, viewerId)) {
    info.push(reportPanel('event', event.id));
  }
  // Count the view, except the host's own visits and visits not yet live.
  if (live && event.host_id !== viewerId) countView(event.id);
  // Phone: one column. Laptop: the photos and video on the left, staying in view.
  layout = el('div', { class: `event-layout evp${banner ? ' event-layout--banner' : ''}` }, [
    el('div', { class: 'event-layout__media evp-side' }, [media, actionRow]),
    el('div', { class: 'event-layout__info stack' }, info),
  ]);
  return [layout, ...(bar ? [bar] : [])];
}

/** A titled list of songs: each row opens its song, its button plays it here. */
function songList(title, tracks, { numbered = false, meta = null, viewerId = null } = {}) {
  return el('section', { class: 'queue', 'aria-label': title }, [
    el('h2', { class: 'section__title', text: title }),
    el('ol', { class: 'queue__list' }, tracks.map((track, index) => queueRow(track, {
      onPlay: () => playNow(track, tracks, viewerId),
      number: numbered ? index + 1 : null,
      meta: meta ? meta(track) : null,
    }))),
  ]);
}

/**
 * A song's page is the Now Playing screen. Opening it puts the song on the
 * deck (or shows it, if it is already playing) and plays it.
 */
async function realTrack(id, viewerId) {
  let track = currentTrack()?.id === id ? currentTrack() : null;
  if (!track) {
    try {
      track = await getTrack(id);
    } catch (error) {
      return [el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
    }
    if (track === null) {
      return [el('h1', { class: 'title', text: 'Not found' }), el('p', { class: 'lead', text: 'This track is no longer available.' })];
    }
    playTrack(track, { viewerId });
  }

  const extra = [];
  if (track.status !== 'live') {
    const status = statusOf(track.status);
    extra.push(el('span', { class: `chip chip--${status.tone}`, text: track.artist_id === viewerId ? `${status.label} — only you can see this` : status.label }));
  }
  const about = [el('p', { class: 'event-row__meta', text: playsLabel(track.play_count) })];
  if (track.about) about.push(el('p', { class: 'detail__text', text: track.about }));
  // About the artist (048): their own approved words, when they have any.
  const artistWords = el('div', { class: 'stack' });
  artistAbout(track.artist_id).then((text) => {
    if (text) artistWords.append(el('h3', { class: 'about-artist__title', text: `About ${track.artist_name || 'the artist'}` }), el('p', { class: 'detail__text', text }));
  }).catch(() => {});
  about.push(artistWords);
  if (viewerId && canReport(track, track.artist_id, viewerId)) about.push(reportPanel('track', track.id));
  return [nowPlayingPage(track, { extra, about, viewerId })];
}

/**
 * A real artist's page: a big coloured top with their round picture and name,
 * a play button for all their songs, then their songs, most played first.
 */
async function realArtist(artistId, viewerId, admin = false) {
  let tracks;
  try {
    tracks = await listArtistTracks(artistId);
  } catch (error) {
    return [el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  if (tracks.length === 0) {
    return [el('h1', { class: 'title', text: 'No music yet' }), el('p', { class: 'lead', text: 'This artist has no tracks live right now.' })];
  }
  const name = tracks.find((track) => track.artist_name)?.artist_name || 'An artist';
  const popular = popularFirst(tracks);
  const genre = mainGenre(tracks);
  const play = el('button', { type: 'button', class: 'artist-hero__play', 'aria-label': `Play ${name}` }, [icon(PLAY_ICON, 24)]);
  play.addEventListener('click', () => playNow(popular[0], popular, viewerId));
  const share = el('button', { type: 'button', class: 'artist-hero__share', 'aria-label': `Share ${name}` }, [icon(SHARE_ICON, 20)]);
  share.addEventListener('click', async () => {
    const url = `${window.location.origin}${window.location.pathname}#/artist/${artistId}`;
    try {
      if (navigator.share) await navigator.share({ title: name, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      // Share sheet closed.
    }
  });
  const meta = el('p', { class: 'artist-hero__meta', text: `${genreName(genre)} · ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}` });
  const listeners = el('p', { class: 'artist-hero__listeners' });
  listeners.hidden = true;
  let followers = null;
  const showMeta = () => {
    meta.textContent = `${genreName(genre)} · ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}${followers === null ? '' : ` · ${followersLabel(followers)}`}`;
  };
  const nameLine = el('h1', { class: 'artist-hero__name', text: name });
  // The tick, and monthly listeners (everyone sees them from 1,000; the artist always).
  artistBadges([artistId], { fresh: artistId === viewerId }).then((badges) => {
    const badge = badges.get(artistId);
    const tick = tickBadge(badge.tick, 26);
    if (tick) nameLine.append(tick);
    if (badge.listeners !== null) {
      listeners.textContent = artistId === viewerId && badge.listeners < GOLD_LISTENERS
        ? `${listenersLabel(badge.listeners)} · only you see this until you reach 1,000`
        : listenersLabel(badge.listeners);
      listeners.hidden = false;
    }
  }).catch(() => {});
  followerCount(artistId).then((count) => { followers = count; showMeta(); }).catch(() => {});
  const followNode = followButton(viewerId, artistId, (change) => {
    if (followers !== null) followers = Math.max(0, followers + change);
    showMeta();
  }, name);
  // Coming shows (hosted or playing): only the next one, as a small line.
  let shows = [];
  try {
    shows = await artistShows(artistId);
  } catch {
    shows = [];
  }
  // Their next event shows on one small line under genre, songs and
  // followers, opening the event at its tickets.
  const next = shows.length > 0 ? nextEventLine(shows, name) : null;
  const metaSpot = el('div', { class: 'artist-hero__spot' }, [meta, ...(next ? [next] : [])]);
  const hero = el('div', { class: 'artist-hero', style: `--artist-tone:${genreTone(genre)}` }, [
    el('span', { class: 'artist-chip__photo artist-hero__photo', 'aria-hidden': 'true', text: initials(name) || 'A' }),
    nameLine,
    listeners,
    metaSpot,
    el('div', { class: 'artist-hero__buttons' }, [...(followNode ? [followNode] : []), play, share]),
  ]);
  // About (048), under their songs: plusespot's own numbers for this artist, then the artist's approved words.
  const numbers = { songs: tracks.length, plays: tracks.reduce((sum, track) => sum + Number(track.play_count || 0), 0), followers: null, listeners: null, events: shows.length };
  // Written out as a sentence, not as tiles (asked for 5 Dec).
  const statsNode = el('p', { class: 'detail__text about-artist__numbers' });
  const drawStats = () => {
    const parts = aboutSentenceParts(name, numbers);
    if (!parts.events) { statsNode.textContent = parts.before; return; }
    // The coming events are a link to where the tickets are bought: one event opens at its
    // ticket box; several open the list under the artist's name, each row going to its tickets.
    const link = el('a', { href: `#/event/${shows[0].id}`, class: 'about-artist__events', text: parts.events });
    link.addEventListener('click', (click) => {
      const opener = next?.matches?.('.next-events') ? next.querySelector('button.next-event') : null;
      if (shows.length > 1 && opener) {
        click.preventDefault();
        opener.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (opener.getAttribute('aria-expanded') !== 'true') setTimeout(() => opener.click(), 0);
        return;
      }
      goToTickets(shows[0].id);
    });
    statsNode.replaceChildren(parts.before, link, parts.after);
  };
  drawStats();
  followerCount(artistId).then((count) => { numbers.followers = count; drawStats(); }).catch(() => {});
  // Monthly listeners only once everyone may see them (from 1,000; the artist always).
  artistBadges([artistId], { fresh: artistId === viewerId }).then((badges) => { numbers.listeners = badges.get(artistId)?.listeners ?? null; drawStats(); }).catch(() => {});
  const words = el('div', { class: 'stack' });
  const aboutSection = el('section', { class: 'about-artist', 'aria-label': `About ${name}` }, [
    el('h2', { class: 'section__title', text: 'About' }),
    words,
    statsNode,
  ]);
  artistAbout(artistId).then((text) => {
    if (!text) return;
    words.append(el('p', { class: 'detail__text about-artist__text', text }));
    // An Admin can take an About down: two presses, so it is never by accident.
    if (admin) {
      const remove = el('button', { type: 'button', class: 'text-link about-artist__remove', text: 'Admin: remove this About' });
      let sure = false;
      remove.addEventListener('click', async () => {
        if (!sure) { sure = true; remove.textContent = 'Press again to remove it for everyone'; return; }
        try {
          await adminClearAbout(artistId);
          words.replaceChildren(el('p', { class: 'event-row__meta', text: 'About removed.' }));
          remove.remove();
        } catch (error) {
          remove.textContent = friendlyAuthError(error);
        }
      });
      // Last, under the numbers.
      aboutSection.append(remove);
    }
  }).catch(() => {});
  return [
    hero,
    songList('Popular', popular, { numbered: true, meta: (track) => playsLabel(track.play_count), viewerId }),
    aboutSection,
  ];
}

export async function renderDetail({ session, kind, id, navigate }) {
  // Open to everyone; some actions (tickets, reminders, a fourth song) ask a signed-out person to log in.
  const viewerId = session?.user?.id ?? null;
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const bar = topBar({ profile, session, admin });

  if (kind === 'event' && isEventId(id)) {
    return [bar, back, ...(await realEvent(id, viewerId, navigate, profile))];
  }
  if (kind === 'host' && isEventId(id)) {
    return [bar, back, ...(await realHost(id))];
  }
  if (kind === 'track' && isEventId(id)) {
    return [bar, ...(await realTrack(id, viewerId))];
  }
  if (kind === 'artist' && isEventId(id)) {
    return [bar, ...(await realArtist(id, viewerId, admin))];
  }

  const item = findSample(kind, id);
  if (!item) {
    return [bar, back, el('h1', { class: 'title', text: 'Not found' }), el('p', { class: 'lead', text: 'This item is no longer available.' })];
  }

  return [
    bar,
    back,
    el('div', { class: `detail detail--${kind}` }, [
      el('span', { class: 'card__art detail__art', 'aria-hidden': 'true', text: initials(item.title) }),
      el('div', { class: 'stack' }, [
        el('p', { class: 'caption', text: KIND_LABEL[kind] }),
        el('h1', { class: 'title', text: item.title }),
        el('p', { class: 'lead', text: item.meta }),
      ]),
    ]),
    el('p', { class: 'notice', text: COMING[kind] }),
  ];
}
