// Review queue: an admin watches each submitted clip and approves or rejects
// the event. Approved events go live in Discover.

import { mostLiked } from '../music/social.js';
import { likesLabel, playsLabel } from '../music/rules.js';
import { adminTodo } from '../admin/tasks.js';
import { listReviewQueue, reviewEvent, clipUrl, listEndRequests, decideEndRequest } from '../events/api.js';
import { eventGallery } from '../events/photos.js';
import { listTrackQueue, reviewTrack, audioUrl } from '../music/api.js';
import { genreName, formatTime, MAX_AUDIO_SECONDS } from '../music/rules.js';
import { listOpenDisputes, resolveDispute, isOverdue, disputeErrorMessage } from '../music/disputes.js';
import { listOpenReports, resolveReport } from '../reports/reports.js';
import { CATEGORIES, formatWhen, formatWhenRange, extensionMessage } from '../events/rules.js';
import { MAX_CLIP_SECONDS } from '../rules/clip.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, whileBusy } from '../dom.js';

/**
 * The same card for an artist's track: shown through the event card by giving
 * it the lines to show and the function that saves the decision.
 */
function trackAsItem(track) {
  return {
    ...track,
    // A track sent back after being rejected still carries the earlier reason.
    lines: [genreName(track.genre), `Posted by ${track.artist_name || 'an artist with no name yet'}`, ...(track.reject_reason ? [`Sent back after: ${track.reject_reason}`] : [])],
    text: track.about || 'No description.',
    who: 'artist',
    decide: (choice) => reviewTrack(track.id, choice),
  };
}

function eventAsItem(event) {
  const categoryName = CATEGORIES.find((item) => item.id === event.category)?.name ?? event.category;
  return {
    ...event,
    lines: [`${formatWhenRange(event.starts_at, event.ends_at)} · ${event.venue} · ${categoryName}`, `Posted by ${event.host_name || 'a host with no name yet'}`],
    text: event.description || 'No description.',
    who: 'host',
    decide: (choice) => reviewEvent(event.id, choice),
  };
}

/** An event or track that people reported: look at it, then take it down or dismiss the reports. */
/**
 * A review card. With a picture, video or audio, on a laptop they sit on the
 * left and the details and buttons on the right; on a phone, one above the other.
 */
function cardWith(media, body) {
  if (media.length === 0) return el('li', { class: 'review-card' }, body);
  return el('li', { class: 'review-card review-card--split' }, [
    el('div', { class: 'review-card__media' }, media),
    el('div', { class: 'review-card__body' }, body),
  ]);
}

async function reportCard(report, onDone) {
  const media = [];
  if (report.clipPath) {
    const video = el('video', { class: 'clip', controls: '', preload: 'metadata', playsinline: '' });
    video.src = await clipUrl(report.clipPath);
    media.push(video);
  }
  if (report.audioPath) {
    const audio = el('audio', { class: 'review-card__audio', controls: '', preload: 'metadata' });
    audio.src = await audioUrl(report.audioPath);
    media.push(audio);
  }
  const error = el('p', { class: 'field__error', role: 'alert' });
  error.hidden = true;
  const dismiss = el('button', { type: 'button', class: 'button button--quiet', text: 'Dismiss' });
  const takeDown = el('button', { type: 'button', class: 'button button--danger', text: 'Take it down' });
  const card = cardWith(media, [
    el('span', { class: 'event-row__title', text: `${report.kind === 'event' ? 'Event' : 'Track'} · ${report.title}` }),
    el('span', { class: 'event-row__meta', text: `${report.by ? `Posted by ${report.by} · ` : ''}${report.count} ${report.count === 1 ? 'report' : 'reports'} · first on ${formatWhen(report.first)}` }),
    el('span', { class: 'event-row__meta', text: `Reported as: ${report.reasons.join(', ')}` }),
    ...report.details.map((text) => el('p', { class: 'review-card__text', text })),
    error,
    el('div', { class: 'field-pair' }, [dismiss, takeDown]),
  ]);
  async function decide(button, busyText, down) {
    error.hidden = true;
    await whileBusy(button, busyText, async () => {
      try {
        await resolveReport(report.reportId, down);
        card.remove();
        onDone();
      } catch {
        error.textContent = 'That did not work. Check the connection and try again.';
        error.hidden = false;
      }
    });
  }
  dismiss.addEventListener('click', () => decide(dismiss, 'Dismissing…', false));
  takeDown.addEventListener('click', () => decide(takeDown, 'Taking down…', true));
  return card;
}

/** A dispute an artist filed: listen to the track, then take it down or keep it. */
async function disputeCard(dispute, onDone) {
  const track = dispute.tracks ?? {};
  const media = [];
  if (track.clip_path) {
    const video = el('video', { class: 'clip', controls: '', preload: 'metadata', playsinline: '' });
    video.src = await clipUrl(track.clip_path);
    media.push(video);
  }
  if (track.audio_path) {
    const audio = el('audio', { class: 'review-card__audio', controls: '', preload: 'metadata' });
    audio.src = await audioUrl(track.audio_path);
    media.push(audio);
  }
  const overdue = isOverdue(dispute);
  const note = el('input', { id: `note-${dispute.id}`, type: 'text', class: 'input', maxlength: '300' });
  const error = el('p', { class: 'field__error', role: 'alert' });
  error.hidden = true;
  const keep = el('button', { type: 'button', class: 'button button--quiet', text: 'Keep the track' });
  const takeDown = el('button', { type: 'button', class: 'button button--danger', text: 'Take the track down' });
  const card = cardWith(media, [
    el('span', { class: 'event-row__title', text: `${dispute.ref} · ${track.title ?? 'A track'}` }),
    el('span', { class: 'event-row__meta', text: `${genreName(track.genre)} · by ${track.artist_name || 'an artist'} · ${track.status === 'live' ? 'live' : 'in review'}` }),
    el('span', { class: overdue ? 'field__error' : 'event-row__meta', text: `${overdue ? 'Overdue: reply was due' : 'Reply by'} ${formatWhen(dispute.due_at)}` }),
    el('p', { class: 'review-card__text', text: dispute.reason }),
    el('div', { class: 'field' }, [
      el('label', { for: note.id, class: 'field__label', text: 'Note to the artist (needed if you keep the track)' }),
      note,
    ]),
    error,
    el('div', { class: 'field-pair' }, [keep, takeDown]),
  ]);
  async function decide(button, busyText, down) {
    error.hidden = true;
    if (!down && note.value.trim().length === 0) {
      error.textContent = 'Tell the artist why the track is being kept.';
      error.hidden = false;
      return;
    }
    await whileBusy(button, busyText, async () => {
      try {
        await resolveDispute(dispute.id, { takeDown: down, note: note.value });
        card.remove();
        onDone();
      } catch (problem) {
        error.textContent = disputeErrorMessage(problem);
        error.hidden = false;
      }
    });
  }
  keep.addEventListener('click', () => decide(keep, 'Saving…', false));
  takeDown.addEventListener('click', () => decide(takeDown, 'Taking down…', true));
  return card;
}

async function reviewCard(event, onDone) {
  // The Admin sees every photo and the video, as Goers will (038).
  const gallery = await eventGallery(event, clipUrl);
  const video = gallery.video ?? el('video');

  // Show the clip's true length once the browser has read it, so the admin
  // does not have to trust the length the host's device reported.
  const length = el('span', { class: 'event-row__meta', text: `Reported length: ${event.clip_seconds}s` });
  video.addEventListener('loadedmetadata', () => {
    if (!Number.isFinite(video.duration)) return;
    const over = video.duration > MAX_CLIP_SECONDS + 0.5;
    length.textContent = `Actual length: ${video.duration.toFixed(1)}s${over ? ` — over the ${MAX_CLIP_SECONDS}s limit` : ''}`;
    length.className = over ? 'field__error' : 'event-row__meta';
  });

  // A track with audio: the admin listens to the whole thing here.
  const audioParts = [];
  if (event.audio_path) {
    const audio = el('audio', { class: 'review-card__audio', controls: '', preload: 'metadata' });
    audio.src = await audioUrl(event.audio_path);
    const audioLength = el('span', { class: 'event-row__meta', text: `Audio, reported length: ${formatTime(event.audio_seconds)}` });
    audio.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(audio.duration)) return;
      const over = audio.duration > MAX_AUDIO_SECONDS + 1;
      audioLength.textContent = `Audio, actual length: ${formatTime(audio.duration)}${over ? ' — over the 10-minute limit' : ''}`;
      audioLength.className = over ? 'field__error' : 'event-row__meta';
    });
    audioParts.push(el('span', { class: 'field__label', text: 'The track (audio)' }), audio, audioLength);
  }

  const reason = el('input', { id: `reason-${event.id}`, type: 'text', class: 'input', maxlength: '300' });
  const error = el('p', { class: 'field__error', role: 'alert' });
  error.hidden = true;
  const reject = el('button', { type: 'button', class: 'button button--danger', text: 'Reject' });
  const approve = el('button', { type: 'button', class: 'button button--primary', text: 'Approve' });

  const card = cardWith([gallery.node, ...audioParts], [
    el('span', { class: 'event-row__title', text: event.title }),
    ...event.lines.map((line) => el('span', { class: 'event-row__meta', text: line })),
    ...(gallery.video ? [length] : [el('span', { class: 'event-row__meta', text: `Photos only (${(event.photo_paths ?? []).length})` })]),
    el('p', { class: 'review-card__text', text: event.text }),
    el('div', { class: 'field' }, [
      el('label', { for: reason.id, class: 'field__label', text: `Reason, if rejecting (the ${event.who} sees this)` }),
      reason,
    ]),
    error,
    el('div', { class: 'field-pair' }, [reject, approve]),
  ]);

  async function decide(button, busyText, approveIt) {
    error.hidden = true;
    if (!approveIt && reason.value.trim().length === 0) {
      error.textContent = `Give the ${event.who} a reason for rejecting.`;
      error.hidden = false;
      return;
    }
    await whileBusy(button, busyText, async () => {
      try {
        await event.decide({ approve: approveIt, reason: reason.value });
        video.pause();
        card.remove();
        onDone();
      } catch (problem) {
        error.textContent = friendlyAuthError(problem);
        error.hidden = false;
      }
    });
  }
  approve.addEventListener('click', () => decide(approve, 'Approving…', true));
  reject.addEventListener('click', () => decide(reject, 'Rejecting…', false));

  return card;
}

/** A Host's request to extend an event: approve (the end moves) or decline with a note. */
function extensionCard(request, onDone) {
  const event = request.events ?? {};
  const note = el('input', { id: `ext-note-${request.id}`, type: 'text', class: 'input', maxlength: '300' });
  const error = el('p', { class: 'field__error', role: 'alert' });
  error.hidden = true;
  const approve = el('button', { type: 'button', class: 'button button--primary', text: 'Approve' });
  const decline = el('button', { type: 'button', class: 'button button--quiet', text: 'Decline' });
  const card = el('li', { class: 'review-card' }, [
    el('span', { class: 'event-row__title', text: event.title ?? 'An event' }),
    el('span', { class: 'event-row__meta', text: `${event.host_name || 'A host'} · ${event.venue ?? ''}` }),
    el('span', { class: 'event-row__meta', text: `Now: ${formatWhenRange(event.starts_at, event.ends_at)}` }),
    el('span', { class: 'event-row__meta', text: `Asks to end: ${formatWhen(request.requested_ends_at)}` }),
    el('p', { class: 'review-card__text', text: request.reason }),
    el('div', { class: 'field' }, [
      el('label', { for: note.id, class: 'field__label', text: 'Note to the host (needed if you decline)' }),
      note,
    ]),
    error,
    el('div', { class: 'field-pair' }, [approve, decline]),
  ]);
  async function decide(button, busyText, yes) {
    error.hidden = true;
    if (!yes && note.value.trim().length === 0) {
      error.textContent = 'Tell the host why the request is declined.';
      error.hidden = false;
      return;
    }
    await whileBusy(button, busyText, async () => {
      try {
        await decideEndRequest(request.id, { approve: yes, note: note.value });
        card.remove();
        onDone();
      } catch (problem) {
        error.textContent = extensionMessage(problem);
        error.hidden = false;
      }
    });
  }
  approve.addEventListener('click', () => decide(approve, 'Approving…', true));
  decline.addEventListener('click', () => decide(decline, 'Declining…', false));
  return card;
}

/** Admins only: the most liked live songs, with likes and plays. */
async function mostLikedSection() {
  let songs;
  try {
    songs = await mostLiked(20);
  } catch (error) {
    return el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) });
  }
  return el('section', { class: 'section' }, [
    el('h2', { class: 'section__title', text: 'Most liked songs' }),
    songs.length === 0
      ? el('p', { class: 'event-row__meta', text: 'No likes yet.' })
      : el('ol', { class: 'event-list' }, songs.map((song) => el('li', { class: 'event-row' }, [
        linkTo(`#/track/${song.track_id}`, song.title),
        el('span', { class: 'event-row__meta', text: `${song.artist_name || 'An artist'} · ${likesLabel(song.likes)} · ${playsLabel(song.plays)}` }),
      ]))),
  ]);
}

export async function renderReview({ session }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const head = [topBar({ profile, session, admin }), back, el('h1', { class: 'title', text: 'Review queue' })];

  if (!admin) return [...head, el('p', { class: 'notice', text: 'This page is for admins only.' })];

  const count = el('p', { class: 'lead', role: 'status' });
  const body = el('div', { class: 'stack' });
  let waiting = 0;
  const update = () => {
    count.textContent = waiting === 0 ? 'Nothing is waiting for review.' : `${waiting} ${waiting === 1 ? 'item is' : 'items are'} waiting.`;
  };

  /**
   * Read what is waiting from the database and draw it. Run again after a
   * dispute is actioned, so the dispute and everything about that track leave
   * the screen at once (a track taken down while it was still in review also
   * had a card under Music).
   */
  async function fill() {
    const events = await listReviewQueue();
    // Before the Sprint 8 database scripts are run these tables are not there yet.
    const tracks = await listTrackQueue().catch(() => []);
    const disputes = await listOpenDisputes().catch(() => []);
    const reports = await listOpenReports().catch(() => []);
    const extensions = await listEndRequests().catch(() => []);
    waiting = events.length + tracks.length + disputes.length + reports.length + extensions.length;
    update();

    const parts = [];
    // A section is its heading and its list; the heading goes when the last card does.
    const section = async (title, items, makeCard) => {
      if (items.length === 0) return;
      const heading = el('h2', { class: 'section__title', text: title });
      const list = el('ul', { class: 'event-list' });
      let left = items.length;
      const done = () => {
        waiting = Math.max(0, waiting - 1);
        update();
        left -= 1;
        if (left <= 0) {
          heading.remove();
          list.remove();
        }
      };
      const cards = await Promise.all(items.map((item) => makeCard(item, done)));
      list.append(...cards);
      parts.push(heading, list);
    };
    // Disputes come first: each has a time by which the artist was promised an answer.
    await section('Disputes', disputes, (dispute, done) => disputeCard(dispute, () => {
      done();
      // The database is now the truth: draw the queue again without this dispute.
      fill().catch(() => {});
    }));
    // A reported item may also be waiting below, so draw the queue again once it is actioned.
    await section('Reports', reports, (report, done) => reportCard(report, () => {
      done();
      fill().catch(() => {});
    }));
    // Hosts asking for more time: the event may be on soon, so these come before new posts.
    await section('End time requests', extensions, (request, done) => extensionCard(request, done));
    await section('Events', events, (event, done) => reviewCard(eventAsItem(event), done));
    await section('Music', tracks, (track, done) => reviewCard(trackAsItem(track), done));
    body.replaceChildren(...parts);
  }

  try {
    await fill();
  } catch (error) {
    return [...head, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  // On a laptop: the queue on the left; most liked and the to-do list in a column on the right.
  const [liked, todo] = await Promise.all([mostLikedSection(), adminTodo(session.user.id)]);
  return [
    ...head,
    el('div', { class: 'review-layout' }, [
      el('div', { class: 'review-layout__main' }, [count, body]),
      el('aside', { class: 'review-layout__side', 'aria-label': 'Admin notes' }, [liked, todo]),
    ]),
  ];
}
