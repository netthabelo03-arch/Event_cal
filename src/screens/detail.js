// Details of one item (an event, a host or an artist). Only for signed-in people.
// A real event shows its full clip and details. Sample items, and host and
// artist pages, are placeholders until later sprints.

import { getEvent, clipUrl, listHostEvents, recordView } from '../events/api.js';
import { eventGallery } from '../events/photos.js';
import { noteView, upcomingLabel } from '../events/discovery.js';
import { eventCard } from '../events/cards.js';
import { hasReminder, addReminder, removeReminder } from '../reminders/api.js';
import { teamCards } from '../reminders/teamui.js';
import { myTeams, followedTeams } from '../reminders/teams.js';
import { phonePanel } from '../reminders/panel.js';
import { ticketsBox } from '../tickets/box.js';
import { autoplayFull } from '../events/preview.js';
import { MAX_CLIP_SECONDS } from '../rules/clip.js';
import { CATEGORIES, formatWhen, formatWhenRange, ticketsOnSale, isEventId, statusOf } from '../events/rules.js';
import { friendlyAuthError } from '../auth/errors.js';
import { findSample, initials } from '../sample.js';
import { getTrack, listArtistTracks, listLiveTracks } from '../music/api.js';
import { currentTrack, playTrack, playing } from '../music/deck.js';
import { askToSignIn } from '../gate.js';
import { nowPlayingPage, playNow } from '../music/nowplaying.js';
import { followerCount, artistShows, eventLineup, eventGuestNames } from '../music/social.js';
import { followButton, followersLabel, nextEventLine } from '../music/socialui.js';
import { takeGoToTickets } from '../gotickets.js';
import { artistBadges, tickBadge, listenersLabel, GOLD_LISTENERS } from '../music/ticks.js';
import { reportPanel } from '../reports/panel.js';
import { canReport } from '../reports/reports.js';
import { queueRow } from '../music/cards.js';
import { genreName, genreTone, playsLabel, popularFirst, mainGenre, artistsFrom } from '../music/rules.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon, linkTo, whileBusy } from '../dom.js';

const PLAY_ICON = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';
const SHARE_ICON = '<path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6"></path>';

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

/** "Remind me" and, once set, the phone-notification offer. */
async function reminderBox(userId, eventId, event = null) {
  if (!userId) {
    const ask = el('button', { type: 'button', class: 'button', text: 'Remind me' });
    ask.addEventListener('click', () => askToSignIn('reminder', `#/event/${eventId}`));
    return el('div', { class: 'stack reminder-box' }, [ask]);
  }
  let reminded = false;
  try {
    reminded = await hasReminder(userId, eventId);
  } catch {
    reminded = false;
  }
  const box = el('div', { class: 'stack reminder-box' });
  const button = el('button', { type: 'button', class: 'button' });
  const message = el('p', { class: 'event-row__meta', role: 'status' });
  let phone = null;

  // A reminder set because they follow one of the teams playing (041).
  let because = [];
  if (event?.teams?.length) {
    try { because = followedTeams(event, await myTeams(userId)); } catch { because = []; }
  }
  async function show() {
    button.className = reminded ? 'button button--quiet' : 'button button--primary';
    button.textContent = reminded ? 'Remove reminder' : 'Remind me';
    message.textContent = reminded
      ? `Reminder set${because.length ? ` because you follow ${because.join(' and ')}` : ''}. We email you 1 day before and buzz your phone 2 hours before.`
      : '';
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
    if (problem) message.textContent = friendlyAuthError(problem);
  });

  box.append(button, message);
  await show();
  // Following or unfollowing a team on this page changes the reminder too.
  box.refresh = async (follows) => {
    because = event ? followedTeams(event, follows) : [];
    try { reminded = await hasReminder(userId, eventId); } catch { /* keep what we had */ }
    await show();
  };
  return box;
}

async function realEvent(id, viewerId, navigate) {
  let event;
  try {
    event = await getEvent(id);
  } catch (error) {
    return [el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  if (event === null) {
    return [el('h1', { class: 'title', text: 'Not found' }), el('p', { class: 'lead', text: 'This event is no longer available.' })];
  }

  // The video and photos, swiped sideways (038).
  const gallery = await eventGallery(event, clipUrl, {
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

  const parts = [gallery.node];
  // The host (and admins) can open an event that is not live yet; say so.
  if (event.status !== 'live') {
    const status = statusOf(event.status);
    parts.push(el('span', { class: `chip chip--${status.tone}`, text: event.host_id === viewerId ? `${status.label} — only you can see this` : status.label }));
  }
  parts.push(
    el('div', { class: 'stack' }, [
      el('p', { class: 'caption', text: categoryName ? `Event · ${categoryName}` : 'Event' }),
      el('h1', { class: 'title', text: event.title }),
      el('p', { class: 'lead', text: `${formatWhenRange(event.starts_at, event.ends_at)} · ${event.venue}, ${event.city}` }),
      el('p', { class: 'event-row__meta' }, ['Hosted by ', linkTo(`#/host/${event.host_id}`, event.host_name || 'a host')]),
    ]),
  );
  // Artists who accepted the Host's invite, each linking to their music.
  try {
    const [playing, guests] = await Promise.all([eventLineup(event.id), eventGuestNames(event.id).catch(() => [])]);
    const artists = playing.length > 0 ? artistsFrom(await listLiveTracks(200)).filter((artist) => playing.includes(artist.id)) : [];
    // Artists with music on plusespot link to their page; artists without an account are just named.
    const names = [...artists.map((artist) => linkTo(`#/artist/${artist.id}`, artist.name)), ...guests];
    if (names.length > 0) {
      parts.push(el('p', { class: 'event-row__meta event-lineup' }, ['Playing: ', ...names.flatMap((name, index) => [...(index > 0 ? [', '] : []), name])]));
    }
  } catch {
    // No line-up shown; the event still opens.
  }
  // Tickets are on sale until the event ends (a festival keeps selling while it
  // runs). The ticket box comes right after the details, so a buyer can still
  // swipe the photos just above it (on a laptop the photos stay on the left).
  if (event.status === 'live' && ticketsOnSale(event, Date.now())) {
    const tickets = await ticketsBox(event, navigate, Boolean(viewerId));
    if (tickets) {
      tickets.id = 'tickets';
      parts.push(tickets);
      // Came from "Get tickets": bring the ticket box into view, photos above it where they fit.
      if (takeGoToTickets(event.id)) {
        setTimeout(() => tickets.scrollIntoView({ behavior: 'smooth', block: window.innerWidth >= 1024 ? 'start' : 'end' }), 300);
      }
    }
  }
  if (event.description) parts.push(el('p', { class: 'detail__text', text: event.description }));
  // A reminder only makes sense before the event starts.
  if (event.status === 'live' && Date.parse(event.starts_at) > Date.now()) {
    const reminder = await reminderBox(viewerId, event.id, event);
    // A sport match: the two teams, each with Follow team (041).
    const teams = await teamCards(event, viewerId, (follows) => reminder.refresh?.(follows));
    if (teams) parts.push(teams);
    parts.push(reminder);
  }
  if (viewerId && canReport(event, event.host_id, viewerId)) {
    parts.push(reportPanel('event', event.id));
  }
  // Count the view, except the host's own visits and visits not yet live.
  if (event.status === 'live' && event.host_id !== viewerId) countView(event.id);
  // Phone: one column. Laptop: the photos and video on the left, staying in view.
  const [media, ...info] = parts;
  return [el('div', { class: 'event-layout' }, [el('div', { class: 'event-layout__media' }, [media]), el('div', { class: 'event-layout__info stack' }, info)])];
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
  if (viewerId && canReport(track, track.artist_id, viewerId)) about.push(reportPanel('track', track.id));
  return [nowPlayingPage(track, { extra, about, viewerId })];
}

/**
 * A real artist's page: a big coloured top with their round picture and name,
 * a play button for all their songs, then their songs, most played first.
 */
async function realArtist(artistId, viewerId) {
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
  });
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
  return [
    hero,
    songList('Popular', popular, { numbered: true, meta: (track) => playsLabel(track.play_count), viewerId }),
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
    return [bar, back, ...(await realEvent(id, viewerId, navigate))];
  }
  if (kind === 'host' && isEventId(id)) {
    return [bar, back, ...(await realHost(id))];
  }
  if (kind === 'track' && isEventId(id)) {
    return [bar, ...(await realTrack(id, viewerId))];
  }
  if (kind === 'artist' && isEventId(id)) {
    return [bar, ...(await realArtist(id, viewerId))];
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
