// The buttons and cards for follows, likes and line-ups.

import { goToTickets } from '../gotickets.js';
import { GUEST_ARTIST_LINKS } from '../config.js';
import { isFollowing, follow, unfollow, likedIds, like, unlike, hostLineup, inviteArtist, removeArtist, myInvites, acceptInvite, hostGuests, inviteGuest, removeGuest, guestLink, whatsappInvite } from './social.js';
import { listLiveTracks } from './api.js';
import { artistsFrom } from './rules.js';
import { formatWhen } from '../events/rules.js';
import { friendlyAuthError } from '../auth/errors.js';
import { el, icon, whileBusy } from '../dom.js';
import { askAboutAlerts } from '../alerts/ask.js';

const HEART = '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"></path>';

/** "Followers" wording: "1 follower", "12 followers". */
export function followersLabel(count) {
  return `${count.toLocaleString('en-ZA')} ${count === 1 ? 'follower' : 'followers'}`;
}

/**
 * Follow / Following. Signed-in people only, and never on your own page.
 * @param {(change: number) => void} onChange told +1 or -1 when it flips
 * @param {string} name the artist's name, for the question about alerts
 */
export function followButton(viewerId, artistId, onChange = () => {}, name = '') {
  if (!viewerId || viewerId === artistId) return null;
  const button = el('button', { type: 'button', class: 'follow-button', 'aria-pressed': 'false', text: 'Follow' });
  let on = false;
  const show = () => {
    button.textContent = on ? 'Following' : 'Follow';
    button.setAttribute('aria-pressed', String(on));
  };
  isFollowing(viewerId, artistId).then((yes) => { on = yes; show(); }).catch(() => {});
  button.addEventListener('click', async () => {
    const was = on;
    on = !on;
    show();
    try {
      if (on) await follow(viewerId, artistId);
      else await unfollow(viewerId, artistId);
      onChange(on ? 1 : -1);
      // The first time someone follows: ask before any alert is ever sent (047).
      if (on) askAboutAlerts(viewerId, name).catch(() => {});
    } catch {
      on = was;
      show();
    }
  });
  return button;
}

let likedCache = null;
let likedFor = null;

/** Forget the liked songs loaded (a different person is using the app now). */
export function forgetLikes() {
  likedCache = null;
  likedFor = null;
}

/** The songs this person likes, loaded once per visit. */
export async function myLikes(viewerId) {
  if (!viewerId) return new Set();
  if (likedFor !== viewerId || !likedCache) {
    likedFor = viewerId;
    likedCache = likedIds(viewerId).catch(() => new Set());
  }
  return likedCache;
}

/** The heart beside a song. Signed-in people only. */
export function likeButton(viewerId, track) {
  if (!viewerId || track.status !== 'live') return null;
  const button = el('button', { type: 'button', class: 'like-button', 'aria-pressed': 'false', 'aria-label': `Like ${track.title}` }, [icon(HEART, 24)]);
  let on = false;
  const show = () => {
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', `${on ? 'Unlike' : 'Like'} ${track.title}`);
  };
  myLikes(viewerId).then((ids) => { on = ids.has(track.id); show(); });
  button.addEventListener('click', async () => {
    const was = on;
    on = !on;
    show();
    try {
      if (on) await like(viewerId, track.id);
      else await unlike(viewerId, track.id);
      const ids = await myLikes(viewerId);
      if (on) ids.add(track.id);
      else ids.delete(track.id);
    } catch {
      on = was;
      show();
    }
  });
  return button;
}

/** "Tich hosts" or "See Tich live", by whether the artist is the event's Host. */
export function showLabel(event, artistName) {
  return event.hosting ? `${artistName} hosts` : `See ${artistName} live`;
}

/** How long the Next event line shows each event before the next one. */
export const NEXT_EVENT_TURN_MS = 3500;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function dayAndMonth(iso) {
  const when = new Date(iso);
  const day = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric' }).format(when);
  const month = MONTHS[Number(new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'numeric' }).format(when)) - 1];
  return { day, month };
}

/**
 * "Next event: Mon 14 Dec · Amapiano Sundays": one line under the artist's
 * info. With one coming event it opens that event at its tickets. With more,
 * it opens a list of all of them (the ones the artist hosts and the ones they
 * accepted an invite to play at); each opens its own event at its tickets.
 * @param {object[]} shows the artist's coming events, soonest first (artistShows)
 * @param {string} artistName
 */
export function nextEventLine(shows, artistName = 'the artist') {
  const [first] = shows;
  const text = el('span', { class: 'next-event__text', text: `Next event: ${formatWhen(first.starts_at).split(' · ')[0]} · ${first.title}` });
  const dot = el('span', { class: 'live-banner__dot', 'aria-hidden': 'true' });
  if (shows.length === 1) {
    return ticketsLink(first, 'next-event', `Next event: ${first.title}, ${formatWhen(first.starts_at)}. Get tickets`, [
      dot, text, el('span', { class: 'next-event__cta', text: 'Get tickets ›' }),
    ]);
  }
  const panelId = `artist-events-${Math.random().toString(36).slice(2, 8)}`;
  const button = el('button', { type: 'button', class: 'next-event', 'aria-expanded': 'false', 'aria-controls': panelId, 'aria-label': `${artistName}'s ${shows.length} coming events` }, [
    dot, text, el('span', { class: 'next-event__cta', text: `All ${shows.length} events ›` }),
  ]);
  const panel = el('div', { class: 'artist-events', id: panelId, role: 'region', 'aria-label': `${artistName}'s coming events` }, [
    el('p', { class: 'artist-events__head', text: `${shows.length} coming events` }),
    el('ul', { class: 'artist-events__list' }, shows.map((event) => {
      const { day, month } = dayAndMonth(event.starts_at);
      return el('li', {}, [ticketsLink(event, 'artist-events__row', `${event.title}, ${formatWhen(event.starts_at)}, ${event.venue}. Get tickets`, [
        el('span', { class: 'artist-events__date', 'aria-hidden': 'true' }, [el('span', { class: 'artist-events__month', text: month }), el('span', { class: 'artist-events__day', text: day })]),
        el('span', { class: 'artist-events__text' }, [
          el('span', { class: 'artist-events__label', text: event.hosting ? `${artistName} hosts` : `${artistName} plays` }),
          el('span', { class: 'artist-events__title', text: event.title }),
          el('span', { class: 'artist-events__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}` }),
        ]),
        el('span', { class: 'artist-events__go', 'aria-hidden': 'true', text: '›' }),
      ])]);
    })),
  ]);
  panel.hidden = true;
  const wrap = el('div', { class: 'next-events' }, [button, panel]);

  // The line takes turns showing each coming event, a few seconds each,
  // resting while the pointer is on it or the list is open.
  let turn = 0;
  let resting = false;
  button.addEventListener('pointerenter', () => { resting = true; });
  button.addEventListener('pointerleave', () => { resting = false; });
  const timer = setInterval(() => {
    if (!wrap.isConnected) {
      clearInterval(timer);
      return;
    }
    if (resting || !panel.hidden) return;
    turn = (turn + 1) % shows.length;
    const event = shows[turn];
    text.classList.add('next-event__text--out');
    setTimeout(() => {
      text.textContent = `${turn === 0 ? 'Next event' : 'Coming up'}: ${formatWhen(event.starts_at).split(' · ')[0]} · ${event.title}`;
      text.classList.remove('next-event__text--out');
    }, 250);
  }, NEXT_EVENT_TURN_MS);
  const setOpen = (open) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(panel.hidden));
  wrap.addEventListener('keydown', (keyEvent) => {
    if (keyEvent.key === 'Escape' && !panel.hidden) {
      setOpen(false);
      button.focus();
    }
  });
  document.addEventListener('click', (click) => {
    if (!panel.hidden && !wrap.contains(click.target)) setOpen(false);
  });
  return wrap;
}

/** A link that opens the event straight at its ticket box. */
function ticketsLink(event, className, label, children) {
  const link = el('a', { href: `#/event/${event.id}`, class: className, 'aria-label': label }, children);
  link.addEventListener('click', () => goToTickets(event.id));
  return link;
}

/**
 * On a Host's event: the artists playing (or invited), with Remove, and a way
 * to invite an artist who has music on plusespot. The artist must accept
 * before their name shows on the event.
 */
export function lineupPanel(event) {
  const list = el('ul', { class: 'lineup__list' });
  const choose = el('select', { class: 'input lineup__choose', 'aria-label': 'Artist to invite' });
  const invite = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Invite' });
  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  let artists = [];

  async function load() {
    const [rows, tracks] = await Promise.all([hostLineup(event.id), listLiveTracks(200)]);
    artists = artistsFrom(tracks);
    const nameOf = (id) => artists.find((artist) => artist.id === id)?.name ?? 'An artist';
    const taken = new Set(rows.map((row) => row.artist_id));
    list.replaceChildren(...rows.map((row) => {
      const remove = el('button', { type: 'button', class: 'text-link', text: 'Remove' });
      remove.addEventListener('click', () => whileBusy(remove, 'Removing…', async () => {
        try {
          await removeArtist(event.id, row.artist_id);
          await load();
        } catch (error) {
          problem.textContent = friendlyAuthError(error);
          problem.hidden = false;
        }
      }));
      return el('li', { class: 'lineup__row' }, [
        el('span', { class: 'lineup__name', text: nameOf(row.artist_id) }),
        el('span', { class: `chip chip--${row.status === 'confirmed' ? 'good' : 'waiting'}`, text: row.status === 'confirmed' ? 'Playing' : 'Invited' }),
        remove,
      ]);
    }));
    const free = artists.filter((artist) => !taken.has(artist.id));
    choose.replaceChildren(
      el('option', { value: '', text: free.length > 0 ? 'Choose an artist' : 'No other artists with music yet' }),
      ...free.map((artist) => el('option', { value: artist.id, text: artist.name })),
    );
    invite.disabled = free.length === 0;
  }

  invite.addEventListener('click', () => {
    if (!choose.value) {
      problem.textContent = 'Choose an artist first.';
      problem.hidden = false;
      return;
    }
    problem.hidden = true;
    return whileBusy(invite, 'Inviting…', async () => {
      try {
        await inviteArtist(event.id, choose.value);
        await load();
      } catch (error) {
        problem.textContent = friendlyAuthError(error);
        problem.hidden = false;
      }
    });
  });
  load().catch((error) => {
    problem.textContent = friendlyAuthError(error);
    problem.hidden = false;
  });
  return el('div', { class: 'refund-rule lineup' }, [
    el('span', { class: 'field__label', text: 'Artists playing' }),
    el('p', { class: 'field__hint', text: 'Invite artists who have music on plusespot. Their name shows on the event, and the event on their page, once they accept.' }),
    list,
    el('div', { class: 'field-pair' }, [choose, invite]),
    problem,
    ...(GUEST_ARTIST_LINKS ? [guestPart(event)] : []),
  ]);
}

/** On an artist's My music page: invites to play, with Accept and No thanks; shows they accepted, with Step out. */
export async function invitesCard(artistId) {
  let rows;
  try {
    rows = await myInvites(artistId);
  } catch {
    return null;
  }
  const upcoming = rows.filter((row) => Date.parse(row.events.ends_at ?? row.events.starts_at) > Date.now());
  if (upcoming.length === 0) return null;
  const list = el('ul', { class: 'event-list' });
  const draw = () => {
    list.replaceChildren(...upcoming.map((row) => {
      const event = row.events;
      const actions = [];
      if (row.status === 'invited') {
        const accept = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Accept' });
        accept.addEventListener('click', () => whileBusy(accept, 'Accepting…', async () => {
          try {
            await acceptInvite(event.id, artistId);
            row.status = 'confirmed';
            draw();
          } catch { /* stays as it was */ }
        }));
        actions.push(accept);
      }
      const leave = el('button', { type: 'button', class: 'text-link', text: row.status === 'invited' ? 'No thanks' : 'Step out' });
      leave.addEventListener('click', () => whileBusy(leave, 'Saving…', async () => {
        try {
          await removeArtist(event.id, artistId);
          upcoming.splice(upcoming.indexOf(row), 1);
          draw();
        } catch { /* stays as it was */ }
      }));
      actions.push(leave);
      return el('li', { class: 'event-row' }, [
        el('span', { class: 'event-row__title', text: event.title }),
        el('span', { class: 'event-row__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}${event.host_name ? ` · by ${event.host_name}` : ''}` }),
        el('span', { class: `chip chip--${row.status === 'confirmed' ? 'good' : 'waiting'}`, text: row.status === 'confirmed' ? 'You are playing' : 'Invited' }),
        el('div', { class: 'confirm-row' }, actions),
      ]);
    }));
  };
  draw();
  return el('section', { class: 'section' }, [el('h2', { class: 'section__title', text: 'Invites to play' }), list]);
}

/**
 * For artists without a plusespot account: the Host types the name (and an
 * email if they have it) and gets a private link to send, on WhatsApp for
 * example. The artist confirms with no account. The link is shown once.
 */
function guestPart(event) {
  const list = el('ul', { class: 'lineup__list' });
  const name = el('input', { type: 'text', class: 'input', maxlength: '60', placeholder: 'Artist name', 'aria-label': 'Artist name' });
  const email = el('input', { type: 'email', class: 'input', maxlength: '254', placeholder: 'Email (optional)', 'aria-label': 'Artist email, optional', autocomplete: 'off' });
  const create = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Create invite link' });
  const fresh = el('div', { class: 'stack lineup__fresh' });
  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  const fail = (error) => {
    const code = String(error?.message ?? '');
    problem.textContent = code.includes('bad_email') ? 'Check the email address.' : code.includes('too_many') ? 'An event can have up to 20 invite links.' : friendlyAuthError(error);
    problem.hidden = false;
  };

  async function load() {
    const rows = await hostGuests(event.id);
    list.replaceChildren(...rows.map((row) => {
      const remove = el('button', { type: 'button', class: 'text-link', text: 'Remove' });
      remove.addEventListener('click', () => whileBusy(remove, 'Removing…', async () => {
        try {
          await removeGuest(row.id);
          await load();
        } catch (error) {
          fail(error);
        }
      }));
      const state = row.status === 'confirmed' ? ['good', 'Playing'] : row.emailed_at ? ['waiting', 'Emailed, waiting'] : ['waiting', 'Link sent, waiting'];
      return el('li', { class: 'lineup__row' }, [
        el('span', { class: 'lineup__name', text: row.name }),
        el('span', { class: `chip chip--${state[0]}`, text: state[1] }),
        remove,
      ]);
    }));
  }

  create.addEventListener('click', () => {
    problem.hidden = true;
    if (!name.value.trim()) {
      problem.textContent = 'Type the artist\'s name first.';
      problem.hidden = false;
      return;
    }
    return whileBusy(create, 'Creating…', async () => {
      try {
        const artist = name.value.trim();
        const token = await inviteGuest(event.id, artist, email.value.trim());
        const link = guestLink(token);
        const copy = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Copy link' });
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(link);
            copy.textContent = 'Copied';
          } catch {
            copy.textContent = 'Select the link to copy it';
          }
        });
        fresh.replaceChildren(
          el('p', { class: 'field__hint', text: `Send this link to ${artist}. It is shown only now.${email.value.trim() ? ' We will also email it once email is switched on.' : ''}` }),
          el('input', { type: 'text', class: 'input', readonly: '', value: link, 'aria-label': 'Invite link' }),
          el('div', { class: 'confirm-row' }, [
            el('a', { href: whatsappInvite(artist, event.title, link), class: 'button button--primary button--small', target: '_blank', rel: 'noopener', text: 'Send on WhatsApp' }),
            copy,
          ]),
        );
        name.value = '';
        email.value = '';
        await load();
      } catch (error) {
        fail(error);
      }
    });
  });
  load().catch(fail);
  return el('div', { class: 'stack lineup__guests' }, [
    el('span', { class: 'field__label', text: 'Artist not on plusespot?' }),
    el('p', { class: 'field__hint', text: 'Create a private link and send it to them. They confirm with no account, and their name shows once they say yes.' }),
    list,
    el('div', { class: 'field-pair' }, [name, email]),
    create,
    fresh,
    problem,
  ]);
}
