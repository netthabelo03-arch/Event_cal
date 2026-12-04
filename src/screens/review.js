// Review inbox: an admin looks at each waiting item (new events and songs,
// disputes, reports, end time requests) and decides. Approved events go live in Discover.

import { loadQueue, inboxEntries, KINDS } from '../admin/queue.js';
import { reviewEvent, clipUrl, decideEndRequest } from '../events/api.js';
import { eventGallery } from '../events/photos.js';
import { reviewTrack, audioUrl } from '../music/api.js';
import { genreName, formatTime, MAX_AUDIO_SECONDS } from '../music/rules.js';
import { resolveDispute, isOverdue, disputeErrorMessage } from '../music/disputes.js';
import { resolveReport } from '../reports/reports.js';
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

/** The card for one waiting item, by its kind. */
function cardFor(entry, queue, onDone) {
  if (entry.kind === 'dispute') return disputeCard(queue.disputes[entry.index], onDone);
  if (entry.kind === 'report') return reportCard(queue.reports[entry.index], onDone);
  if (entry.kind === 'time') return extensionCard(queue.extensions[entry.index], onDone);
  if (entry.kind === 'event') return reviewCard(eventAsItem(queue.events[entry.index]), onDone);
  return reviewCard(trackAsItem(queue.tracks[entry.index]), onDone);
}

/**
 * The Review inbox. On a laptop: the waiting items in a list on the left, the
 * open one on the right; after a decision the next one opens. On a phone: the
 * cards one under the other. Filters by kind on top.
 */
export async function renderReview({ session }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/admin', 'Back to Admin overview');
  back.className = 'text-link';
  const title = el('h1', { class: 'title', text: 'Review inbox' });
  const head = [topBar({ profile, session, admin }), back];

  if (!admin) return [...head, title, el('p', { class: 'notice', text: 'This page is for admins only.' })];

  const count = el('p', { class: 'lead inbox__count', role: 'status' });
  const tabs = el('div', { class: 'inbox__tabs', role: 'group', 'aria-label': 'Show' });
  const list = el('ul', { class: 'inbox__list', 'aria-label': 'Waiting' });
  const cards = el('ul', { class: 'event-list inbox__cards' });
  const empty = el('p', { class: 'notice inbox__empty', text: 'Nothing is waiting for review.' });
  const inbox = el('div', { class: 'inbox' }, [list, cards]);
  let rows = [];
  let filter = 'all';
  let current = null;

  const visible = () => rows.filter((row) => filter === 'all' || row.entry.kind === filter);
  function show() {
    const shown = visible();
    for (const row of rows) {
      const on = shown.includes(row);
      row.item.hidden = !on;
      row.card.classList.toggle('is-filtered', !on);
    }
    if (!shown.includes(current)) current = shown[0] ?? null;
    for (const row of rows) {
      const isCurrent = row === current;
      row.card.classList.toggle('is-current', isCurrent);
      row.button.setAttribute('aria-current', isCurrent ? 'true' : 'false');
    }
    count.textContent = rows.length === 0 ? 'Nothing is waiting for review.' : `${rows.length} waiting · most urgent first`;
    empty.hidden = rows.length > 0;
    inbox.hidden = rows.length === 0;
    tabs.replaceChildren(...[{ id: 'all', name: 'All' }, ...KINDS].map((kind) => {
      const n = kind.id === 'all' ? rows.length : rows.filter((row) => row.entry.kind === kind.id).length;
      if (kind.id !== 'all' && n === 0) return null;
      const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(filter === kind.id), text: `${kind.name} ${n}` });
      button.addEventListener('click', () => { filter = kind.id; show(); });
      return button;
    }).filter(Boolean));
  }

  /**
   * Read what is waiting and draw it. Run again after a dispute or report is
   * actioned, so everything about that item leaves the screen at once.
   */
  async function fill() {
    const queue = await loadQueue();
    const entries = inboxEntries(queue);
    rows = await Promise.all(entries.map(async (entry) => {
      const row = { entry };
      const done = () => {
        const order = visible();
        const next = order[order.indexOf(row) + 1] ?? order[order.indexOf(row) - 1] ?? null;
        rows = rows.filter((other) => other !== row);
        row.item.remove();
        row.card.remove();
        if (current === row) current = next;
        show();
        if (entry.kind === 'dispute' || entry.kind === 'report') fill().catch(() => {});
      };
      row.card = await cardFor(entry, queue, done);
      row.button = el('button', { type: 'button', class: `inbox__item inbox__item--${entry.kind}${entry.urgent ? ' inbox__item--urgent' : ''}` }, [
        el('span', { class: 'inbox__label', text: entry.label }),
        el('span', { class: 'inbox__title', text: entry.title }),
        el('span', { class: 'inbox__sub', text: entry.sub }),
      ]);
      row.button.addEventListener('click', () => {
        current = row;
        show();
        if (!window.matchMedia('(min-width: 1024px)').matches) row.card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      row.item = el('li', {}, [row.button]);
      return row;
    }));
    if (current) current = rows.find((row) => row.entry.key === current.entry.key) ?? null;
    list.replaceChildren(...rows.map((row) => row.item));
    cards.replaceChildren(...rows.map((row) => row.card));
    show();
  }

  try {
    await fill();
  } catch (error) {
    return [...head, title, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
  }
  return [...head, el('div', { class: 'inbox__head' }, [el('div', {}, [title, count]), tabs]), empty, inbox];
}
