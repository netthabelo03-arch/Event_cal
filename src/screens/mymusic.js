// My music: an artist's own tracks with their review status, and the way in
// to posting a new one.

import { lazyVideo } from '../media/lazy.js';
import { aboutBox } from '../music/aboutbox.js';
import { isArtist } from '../roles.js';
import { invitesCard } from '../music/socialui.js';
import { listMyTracks } from '../music/api.js';
import { clipUrl } from '../events/api.js';
import { artistShows, followerCount } from '../music/social.js';
import { followersLabel } from '../music/socialui.js';
import { genreTone } from '../music/rules.js';
import { initials } from '../sample.js';
import { displayName } from '../usermenu.js';
import { genreName, formatTime } from '../music/rules.js';
import { likeCounts } from '../music/social.js';
import { artistBadges, tickBadge, GOLD_LISTENERS } from '../music/ticks.js';
import { canDispute, checkReason, disputeStatus, disputeErrorMessage, lodgedMessage, hoursLabel, TURNAROUND_HOURS, fileDispute, listMyDisputes } from '../music/disputes.js';
import { statusOf, formatWhen } from '../events/rules.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, icon, linkTo, whileBusy } from '../dom.js';
import { frameClip } from '../media/frame.js';

const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"></path>';

/**
 * "Wrong track? File a dispute": the artist says what is wrong and is given a
 * ticket number and the time by which they will hear back.
 */
function disputePanel(track) {
  const open = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Wrong track? File a dispute' });
  const panel = el('div', { class: 'stack dispute' }, [open]);
  open.addEventListener('click', () => {
    const reason = el('textarea', { id: `dispute-${track.id}`, class: 'input input--area', rows: '3', maxlength: '500' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const send = el('button', { type: 'button', class: 'button button--primary', text: 'File dispute' });
    const cancel = el('button', { type: 'button', class: 'text-link', text: 'Cancel' });
    cancel.addEventListener('click', () => panel.replaceChildren(open));
    send.addEventListener('click', async () => {
      const wrong = checkReason(reason.value);
      problem.textContent = wrong ?? '';
      problem.hidden = !wrong;
      if (wrong) return;
      let lodged = null;
      await whileBusy(send, 'Filing…', async () => {
        try {
          lodged = await fileDispute(track.id, reason.value);
        } catch (error) {
          problem.textContent = disputeErrorMessage(error);
          problem.hidden = false;
        }
      });
      if (lodged) {
        panel.replaceChildren(
          el('p', { class: 'message message--success', role: 'status', text: lodgedMessage(lodged) }),
          el('p', { class: 'event-row__meta', text: `Keep the ticket number ${lodged.ref}. The answer will show here in My music.` }),
        );
      }
    });
    panel.replaceChildren(
      el('label', { for: reason.id, class: 'field__label', text: 'What is wrong with this track?' }),
      reason,
      el('p', { class: 'field__hint', text: `For example: the wrong song or video was uploaded. You get a ticket number and an answer within ${hoursLabel(TURNAROUND_HOURS)}. If we take the track down, you can correct it and send it back.` }),
      problem,
      el('div', { class: 'link-row' }, [send, cancel]),
    );
    reason.focus?.();
  });
  return panel;
}

/** How far to the next tick: gold needs listeners, platinum and diamond need plays. */
export function tickProgress(badge) {
  const listeners = Number(badge?.listeners) || 0;
  const plays = Number(badge?.plays) || 0;
  if (listeners < GOLD_LISTENERS) return { have: 'No tick yet', next: `Gold at ${GOLD_LISTENERS.toLocaleString('en-US')} monthly listeners`, value: listeners, goal: GOLD_LISTENERS, unit: 'listeners' };
  if (plays < 100_000) return { have: 'Gold tick', next: 'Platinum at 100,000 plays', value: plays, goal: 100_000, unit: 'plays' };
  if (plays < 1_000_000) return { have: 'Platinum tick', next: 'Diamond at 1,000,000 plays', value: plays, goal: 1_000_000, unit: 'plays' };
  return { have: 'Diamond tick', next: 'The top tick', value: plays, goal: plays, unit: 'plays' };
}

function tickCard(badge) {
  const p = tickProgress(badge);
  const pct = Math.min(100, (p.value / p.goal) * 100);
  return el('section', { class: 'admin-card mm-tick', 'aria-label': 'Your tick' }, [
    el('div', { class: 'admin-card__head' }, [
      el('span', { class: 'mm-tick__have' }, [...[tickBadge(badge.tick, 18)].filter(Boolean), `${p.have}${badge.tick ? ' · everyone sees your listeners' : ''}`]),
      el('span', { class: 'event-row__meta', text: p.next }),
    ]),
    el('div', { class: 'mm-tick__bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.goal), 'aria-valuenow': String(p.value), 'aria-label': `${p.unit} toward the next tick` }, [el('span', { style: `width:${pct}%` })]),
    el('span', { class: 'event-row__meta', text: `${p.value.toLocaleString('en-US')} of ${p.goal.toLocaleString('en-US')} ${p.unit}${badge.tick ? ' · keep 1,000+ listeners' : ' · logged-in people who played your songs in the last 28 days, each once. Only you see this for now.'}` }),
  ]);
}

/** One song as a card: its video, status, plays and likes, Edit, and any dispute. */
function songCard(track, disputes, likes = null) {
  const status = statusOf(track.status);
  const art = el('a', { href: `#/track/${track.id}`, class: 'mm-card__art', 'aria-label': `Open ${track.title}` });
  const video = el('video', { class: 'mm-card__video', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
  video.muted = true;
  clipUrl(track.clip_path).then((url) => { lazyVideo(video, url); }).catch(() => {});
  frameClip(video, track.clip_path);
  art.append(
    video,
    el('span', { class: `ev-badge ev-badge--${status.tone}`, text: track.status === 'rejected' ? 'Sent back' : status.label }),
    ...(track.audio_seconds ? [el('span', { class: 'mm-card__length', text: formatTime(track.audio_seconds) }) ] : []),
    el('span', { class: 'rem-card__play', 'aria-hidden': 'true' }, [icon(PLAY, 18)]),
  );
  art.addEventListener('mouseenter', () => video.play().catch(() => {}));
  art.addEventListener('mouseleave', () => video.pause());

  const lines = [
    el('span', { class: 'mm-card__title', text: track.title }),
    el('span', { class: 'event-row__meta', text: `${genreName(track.genre)} · ${track.audio_path ? 'audio with video' : 'video only'}` }),
  ];
  if (track.status === 'live') {
    lines.push(el('span', { class: 'mm-card__counts' }, [
      el('span', {}, [el('strong', { text: Number(track.play_count || 0).toLocaleString('en-US') }), ' plays']),
      ...(likes === null ? [] : [el('span', {}, [el('strong', { text: String(likes) }), ` ${likes === 1 ? 'like' : 'likes'}`])]),
    ]));
  }
  if (track.status === 'in_review') lines.push(el('span', { class: 'ev-card__note ev-card__note--waiting', text: 'An admin is checking it · usually within a day' }));
  if (track.status === 'rejected' && track.reject_reason) lines.push(el('p', { class: 'ev-card__reason' }, [el('strong', { text: 'Reason: ' }), track.reject_reason]));
  for (const dispute of disputes) {
    const state = disputeStatus(dispute);
    lines.push(el('span', { class: `mm-card__dispute mm-card__dispute--${state.tone}` }, [el('strong', { text: `${dispute.ref} · ` }), state.text, ...(state.note ? [el('span', { class: 'event-row__meta', text: ` Our answer: ${state.note}` })] : [])]));
  }
  const actions = el('div', { class: 'mm-card__actions' }, [
    el('a', { href: `#/edit-track/${track.id}`, class: `button button--small ${track.status === 'rejected' ? 'button--primary' : 'button--quiet'}`, text: track.status === 'rejected' ? 'Edit and send back' : 'Edit' }),
  ]);
  if (canDispute(track, disputes)) actions.append(disputePanel(track));
  lines.push(actions);
  return el('article', { class: 'mm-card' }, [art, el('div', { class: 'mm-card__body' }, lines)]);
}

/** The shows the artist plays at or hosts, soonest first. */
function showsSection(shows) {
  if (shows.length === 0) return null;
  const tile = (iso) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'short', day: 'numeric' }).formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
    return el('span', { class: 'artist-events__date', 'aria-hidden': 'true' }, [el('span', { class: 'artist-events__month', text: parts.month.toUpperCase().replace('.', '') }), el('span', { class: 'artist-events__day', text: parts.day })]);
  };
  return el('section', { class: 'rem-section', 'aria-label': "Where you're playing" }, [
    el('h2', { class: 'rem-section__title', text: "Where you're playing" }),
    el('div', { class: 'mm-shows' }, shows.slice(0, 6).map((event) => el('a', { href: `#/event/${event.id}`, class: 'mm-show' }, [
      tile(event.starts_at),
      el('span', { class: 'mm-show__text' }, [el('span', { class: 'mm-show__title', text: event.title }), el('span', { class: 'event-row__meta', text: `${formatWhen(event.starts_at)} · ${event.venue}` })]),
      el('span', { class: `mm-show__tag${event.hosting ? ' mm-show__tag--host' : ''}`, text: event.hosting ? 'You host' : 'Playing' }),
    ]))),
  ]);
}

export async function renderMyMusic({ session }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const bar = topBar({ profile, session, admin });
  const userId = session.user.id;

  if (!isArtist(profile)) {
    return [bar, back, el('h1', { class: 'title', text: 'My music' }), el('p', { class: 'notice', text: 'Only artists can post music.' }), el('p', { class: 'link-row' }, [linkTo('#/profile', 'Switch to Artist in your profile')])];
  }

  let tracks;
  try {
    tracks = await listMyTracks(userId);
  } catch (error) {
    return [bar, back, el('h1', { class: 'title', text: 'My music' }), el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  const live = tracks.filter((track) => track.status === 'live');
  const [invites, disputes, badge, shows, followers] = await Promise.all([
    invitesCard(userId),
    listMyDisputes(userId).catch(() => []),
    artistBadges([userId], { fresh: true }).then((map) => map.get(userId)).catch(() => null),
    artistShows(userId).catch(() => []),
    followerCount(userId).catch(() => null),
  ]);
  let likes = null;
  try {
    likes = live.length ? await likeCounts(live.map((track) => track.id)) : new Map();
  } catch {
    likes = null;
  }
  const name = tracks.find((track) => track.artist_name)?.artist_name || displayName(profile, session);
  const genre = live[0]?.genre ?? tracks[0]?.genre;
  const plays = tracks.reduce((sum, track) => sum + Number(track.play_count || 0), 0);
  const totalLikes = likes ? [...likes.values()].reduce((sum, n) => sum + n, 0) : null;

  // The purple header: picture, name and tick, genre · songs · followers, the public page.
  const hero = el('header', { class: 'mm-hero', style: `--artist-tone:${genreTone(genre)}` }, [
    el('div', { class: 'mm-hero__who' }, [
      el('span', { class: 'artist-chip__photo mm-hero__photo', 'aria-hidden': 'true', text: initials(name) || 'A' }),
      el('div', { class: 'mm-hero__text' }, [
        el('h1', { class: 'title mm-hero__name' }, [name, ...[badge ? tickBadge(badge.tick, 22) : null].filter(Boolean)]),
        el('span', { class: 'mm-hero__meta' }, [
          `${genre ? `${genreName(genre)} · ` : ''}${live.length} ${live.length === 1 ? 'song' : 'songs'}${followers === null ? '' : ` · ${followersLabel(followers)}`} · `,
          linkTo(`#/artist/${userId}`, 'see your public page'),
        ]),
      ]),
    ]),
    el('a', { href: '#/new-track', class: 'button button--primary mm-hero__post', text: '+ Post your music' }),
  ]);

  const stat = (label, value, note, tone = '') => el('div', { class: `admin-stat${tone ? ` admin-stat--${tone}` : ''}` }, [el('span', { class: 'admin-stat__label', text: label }), el('span', { class: 'admin-stat__value', text: value }), el('span', { class: 'admin-stat__note', text: note })]);
  const next = shows[0];
  const stats = el('section', { class: 'admin-stats mm-stats', 'aria-label': 'Your numbers' }, [
    stat('Monthly listeners', badge && badge.listeners !== null ? Number(badge.listeners).toLocaleString('en-US') : '—', 'logged in, 28 days, each once'),
    stat('Plays', plays.toLocaleString('en-US'), 'all your songs, all time', 'music'),
    stat('Likes', totalLikes === null ? '—' : totalLikes.toLocaleString('en-US'), 'only you see this'),
    stat('Next event', next ? formatWhen(next.starts_at).split(' · ')[0] : 'None yet', next ? `${next.title} · ${next.hosting ? 'you host' : 'playing'}` : 'Hosts invite you from their events'),
  ]);

  if (tracks.length === 0) {
    return [bar, back, hero, el('p', { class: 'lead', text: 'Nothing posted yet. Share a clip of up to 30 seconds of your music.' }), ...(invites ? [invites] : [])];
  }
  // About you (048): the artist's own words, or a draft from their record that they approve first.
  const about = await aboutBox(userId, {
    name, genre,
    titles: [...live].sort((x, y) => Number(y.play_count || 0) - Number(x.play_count || 0)).map((track) => track.title),
    plays,
    listeners: badge?.listeners ?? null,
    tick: badge?.tick ?? null,
    followers,
    shows,
  });
  const cards = tracks.map((track) => songCard(track, disputes.filter((dispute) => dispute.track_id === track.id), likes ? likes.get(track.id) ?? 0 : null));
  const inReview = tracks.filter((track) => track.status === 'in_review').length;
  return [
    bar, back, hero, stats,
    ...(about ? [about] : []),
    el('div', { class: 'mm-row' }, [...(badge ? [tickCard(badge)] : []), ...(invites ? [invites] : [])]),
    el('section', { class: 'rem-section', 'aria-label': 'Your songs' }, [
      el('div', { class: 'admin-card__head' }, [el('h2', { class: 'admin-card__title', text: 'Your songs' }), el('span', { class: 'event-row__meta', text: [[live.length, 'live'], [inReview, 'in review'], [tracks.length - live.length - inReview, 'sent back']].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`).join(' · ') })]),
      el('div', { class: 'mm-grid' }, cards),
    ]),
    ...[showsSection(shows)].filter(Boolean),
  ];
}
