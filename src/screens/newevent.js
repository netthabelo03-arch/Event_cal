// Promote an event: a host uploads a clip of at most 30 seconds and fills in
// the event's details. The event then waits for an admin to approve it.
// The same form, opened with an event's id (#/edit-event/<id>), edits an event
// that was not approved and sends it back for review.

import { smallerClip, sizeWords } from '../media/shrink.js';
import { isHost } from '../roles.js';
import { MAX_CLIP_SECONDS, FEED_SECONDS } from '../rules/clip.js';
import { CATEGORIES, CLIP_TYPES, checkClip, checkEvent, johannesburgParts, MAX_EVENT_DAYS, startsAtIso } from '../events/rules.js';
import { createEvent, getEvent, resubmitEvent } from '../events/api.js';
import { startClipUpload, uploadLabel, percentDone } from '../events/upload.js';
import { MAX_PHOTOS, checkPhoto, uploadPhotos } from '../events/photos.js';
import { openCropper, cutPhoto } from '../media/cropper.js';
import { addTicketTypes, listTicketTypes } from '../tickets/api.js';
import { ticketEditor } from '../tickets/editor.js';
import { stallFields } from '../stalls/hostfields.js';
import { saveEventStalls } from '../stalls/api.js';
import { REFUND_CHOICES, refundRuleWarning } from '../rules/fees.js';
import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, field, messageBox, linkTo, whileBusy } from '../dom.js';
import { checkTeams, teamsPlaying } from '../reminders/teams.js';

/** Ask the browser how long a video file is. Resolves to null if it cannot tell. */
function readDuration(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (seconds) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    video.preload = 'metadata';
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finish(null);
    setTimeout(() => finish(null), 10000);
    video.src = url;
  });
}

function errorLine() {
  const node = el('p', { class: 'field__error' });
  node.hidden = true;
  return {
    node,
    set(message) {
      node.textContent = message ?? '';
      node.hidden = !message;
    },
  };
}

/** Plain words for what can go wrong when sending an event back. */
export function resubmitMessage(error) {
  const text = `${error?.message ?? ''} ${error?.code ?? ''}`;
  if (text.includes('not_rejected')) return 'This event is no longer waiting for changes. Open My events to see where it stands.';
  if (text.includes('start_in_past')) return 'The event must start in the future.';
  if (text.includes('end_before_start')) return 'The event must end after it starts.';
  if (text.includes('too_long')) return `An event can run for at most ${MAX_EVENT_DAYS} days.`;
  if (text.includes('has_orders')) return 'Tickets were already ordered for this event, so it cannot be changed here. Ask an admin for help.';
  if (text.includes('not_your_event')) return 'This event is not yours to edit.';
  return friendlyAuthError(error);
}

/** Ticket types as the editor shows them: price in rands. */
function editorRows(types) {
  return types.map((type) => ({
    name: type.name,
    price: type.price_cents === 0 ? '0' : String(type.price_cents / 100),
    quantity: String(type.quantity),
  }));
}

export async function renderNewEvent({ session, id = null }) {
  const { profile, admin } = await loadViewer(session);
  const back = linkTo('#/my-events', 'Back to my events');
  back.className = 'text-link';
  const bar = topBar({ profile, session, admin });
  const heading = el('h1', { class: 'title', text: 'Promote an event' });

  if (!isHost(profile)) {
    return [bar, back, heading, el('p', { class: 'notice', text: 'Only hosts can post events.' }),
      el('p', { class: 'link-row' }, [linkTo('#/profile', 'Switch to Host in your profile')])];
  }

  // Editing: only the Host's own event, only while it is not approved.
  let editing = null;
  let editingTypes = [];
  if (id) {
    try {
      editing = await getEvent(id);
      if (editing) editingTypes = await listTicketTypes(id);
    } catch (error) {
      return [bar, back, heading, el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) })];
    }
    if (!editing || editing.host_id !== session.user.id) {
      return [bar, back, heading, el('p', { class: 'notice', text: 'This event is not yours to edit.' })];
    }
    if (editing.status !== 'rejected') {
      return [bar, back, heading, el('p', { class: 'notice', text: editing.status === 'live' ? 'This event is live. Only events that were not approved can be edited.' : 'This event is already waiting for review.' })];
    }
    heading.textContent = 'Edit and send back';
  }

  // Clip
  let clipFile = null;
  let clipSeconds = null;
  const clipInput = el('input', { id: 'clip', type: 'file', accept: Object.keys(CLIP_TYPES).join(','), class: 'file-input' });
  const clipStatus = el('p', { class: 'field__hint', text: editing ? 'Your current clip is kept unless you choose a new one.' : `The first ${FEED_SECONDS} seconds is what people see in the feed. Put your hook there.` });
  const shapeHint = el('p', { class: 'field__hint', text: 'Tip: film upright (portrait), like a normal phone video, so your clip fills the whole screen in the feed. After you choose a video, the crop screen opens so you can pick the part people see.' });
  const clipError = errorLine();

  // The clip starts uploading as soon as it passes the check, so it is
  // usually finished by the time the host has filled in the details.
  let upload = null;
  let lastStatus = null;
  const progressBar = el('progress', { class: 'upload__bar', max: '100', value: '0' });
  const uploadText = el('p', { class: 'upload__text', role: 'status', 'aria-live': 'polite' });
  const retryButton = el('button', { type: 'button', class: 'button button--quiet upload__retry', text: 'Try the upload again' });
  const uploadBox = el('div', { class: 'upload' }, [progressBar, uploadText, retryButton]);
  uploadBox.hidden = true;
  retryButton.hidden = true;

  const showUpload = (status) => {
    lastStatus = status;
    uploadBox.hidden = false;
    uploadBox.dataset.state = status.state;
    progressBar.value = status.state === 'done' ? 100 : percentDone(status.loaded ?? 0, status.total ?? 0);
    uploadText.textContent = status.state === 'failed' && status.message ? status.message : uploadLabel(status);
    retryButton.hidden = status.state !== 'failed';
    if (submitWaiting) submitWaiting(status);
  };
  retryButton.addEventListener('click', () => { upload?.retry(); });

  const stopUpload = () => {
    upload?.cancel();
    upload = null;
    lastStatus = null;
    uploadBox.hidden = true;
  };

  let clipCrop = null;
  // Settles when a chosen clip has been made smaller; sending the form waits for it.
  let shrinking = Promise.resolve();
  clipInput.addEventListener('change', async () => {
    stopUpload();
    clipFile = clipInput.files[0] ?? null;
    clipSeconds = null;
    clipCrop = null;
    clipError.set(null);
    if (!clipFile) {
      if (editing) clipStatus.textContent = 'Your current clip is kept unless you choose a new one.';
      return;
    }
    const picked = clipFile;
    clipStatus.textContent = 'Checking the clip…';
    clipSeconds = await readDuration(picked);
    if (picked !== clipFile) return; // another clip was chosen meanwhile
    const problem = checkClip(picked, clipSeconds);
    clipError.set(problem);
    clipStatus.textContent = problem
      ? picked.name
      : `${picked.name} · ${Math.round(clipSeconds)}s, within the ${MAX_CLIP_SECONDS}s limit`;
    if (problem) return;
    // Crop first (the crop goes into the file's name), then the upload starts.
    clipCrop = await openCropper({ kind: 'video', file: picked });
    if (picked !== clipFile) return;
    if (clipCrop) clipStatus.textContent += ' · cropped';
    // Make it smaller first (and .mov into .mp4), then the upload starts. See src/media/shrink.js.
    const words = clipStatus.textContent;
    let finished = () => {};
    shrinking = new Promise((resolve) => { finished = resolve; });
    const small = await smallerClip(picked, (share) => {
      if (picked === clipFile) clipStatus.textContent = `${words} · making it smaller for mobile data, ${Math.round(share * 100)}%`;
    });
    finished();
    if (picked !== clipFile) return;
    clipFile = small.file;
    clipStatus.textContent = small.shrunk ? `${words} · made smaller: ${sizeWords(picked.size)} to ${sizeWords(small.file.size)}` : words;
    upload = startClipUpload(session.user.id, small.file, showUpload, clipCrop);
  });

  // Photos (038): up to 4, with or without the video; at least 1 photo or a video.
  let photos = [];
  const photoInput = el('input', { id: 'photos', type: 'file', accept: 'image/jpeg,image/png,image/webp,image/heic,image/heif', multiple: '', class: 'file-input' });
  const photoList = el('div', { class: 'photo-picks' });
  const photoHint = el('p', { class: 'field__hint' });
  const photoError = errorLine();
  function drawPhotos() {
    for (const node of photoList.querySelectorAll('img')) URL.revokeObjectURL(node.src);
    photoList.replaceChildren(...photos.map((file, index) => {
      const remove = el('button', { type: 'button', class: 'photo-pick__remove', 'aria-label': `Remove photo ${index + 1}`, text: '×' });
      remove.addEventListener('click', () => {
        photos.splice(index, 1);
        drawPhotos();
      });
      return el('div', { class: 'photo-pick' }, [el('img', { src: URL.createObjectURL(file), alt: `Photo ${index + 1}` }), remove]);
    }));
    photoInput.disabled = photos.length >= MAX_PHOTOS;
    photoHint.textContent = editing && photos.length === 0
      ? `Your current photos are kept unless you choose new ones (up to ${MAX_PHOTOS}).`
      : `${photos.length} of ${MAX_PHOTOS} photos. People swipe through your video and photos on the event page.`;
  }
  photoInput.addEventListener('change', async () => {
    photoError.set(null);
    const problems = [];
    const picked = [];
    for (const file of photoInput.files) {
      const problem = checkPhoto(file);
      if (problem) problems.push(problem);
      else if (photos.length + picked.length < MAX_PHOTOS) picked.push(file);
      else problems.push(`Only ${MAX_PHOTOS} photos fit.`);
    }
    photoInput.value = '';
    photoError.set(problems[0] ?? null);
    // Each photo opens in the crop screen, one after the other; Cancel keeps it whole.
    for (const [index, file] of picked.entries()) {
      const more = index < picked.length - 1;
      const crop = await openCropper({ kind: 'photo', file, note: picked.length > 1 ? `Photo ${index + 1} of ${picked.length}` : '', next: more ? 'Next photo' : '' });
      if (photos.length < MAX_PHOTOS) photos.push(await cutPhoto(file, crop));
      drawPhotos();
    }
    drawPhotos();
  });
  drawPhotos();

  // While the form is being sent, the button shows how much of the clip is left.
  let submitWaiting = null;
  async function uploadedPath() {
    if (!upload) return null;
    if (lastStatus?.state === 'failed') upload.retry();
    const current = upload;
    return current.done.then(() => current.path);
  }

  // Details
  const title = field({ id: 'title', label: 'Event name' });
  const date = field({ id: 'date', label: 'Start date', type: 'date' });
  const time = field({ id: 'time', label: 'Start time', type: 'time' });
  const startError = errorLine();
  const endDate = field({ id: 'end-date', label: 'End date', type: 'date' });
  const endTime = field({ id: 'end-time', label: 'End time', type: 'time' });
  const endError = errorLine();
  const endHint = el('p', { class: 'field__hint', text: `The event leaves Discover, search and the feed at this time. For a festival or conference over several days, choose the last day (up to ${MAX_EVENT_DAYS} days).` });
  // A one-day event is the usual case: the end date follows the start date until the host changes it.
  let endDateTouched = false;
  endDate.input.addEventListener('input', () => { endDateTouched = true; });
  date.input.addEventListener('change', () => {
    if (!endDateTouched || !endDate.input.value || endDate.input.value < date.input.value) endDate.input.value = date.input.value;
  });
  const venue = field({ id: 'venue', label: 'Venue' });

  let category = null;
  const categoryError = errorLine();
  // Sport: the two teams playing, so Goers can follow a team (041). Names
  // already on plusespot are offered, so the same team is spelt the same way.
  const teamList = el('datalist', { id: 'teams-known' });
  const home = field({ id: 'team-home', label: 'Home team' });
  const away = field({ id: 'team-away', label: 'Away team' });
  home.input.setAttribute('list', 'teams-known');
  away.input.setAttribute('list', 'teams-known');
  home.input.maxLength = 40;
  away.input.maxLength = 40;
  const teamsBox = el('div', { class: 'field teams-field' }, [
    el('span', { class: 'field__label', text: 'Teams playing (optional)' }),
    el('p', { class: 'field__hint', text: 'Goers who follow a team get a reminder for every match it plays on plusespot.' }),
    el('div', { class: 'field-pair' }, [home.node, away.node]),
    teamList,
  ]);
  teamsBox.hidden = true;
  teamsPlaying().then((teams) => teamList.replaceChildren(...teams.map((team) => el('option', { value: team.team_name })))).catch(() => {});
  const showTeams = () => { teamsBox.hidden = category !== 'sport'; };
  const categoryButtons = CATEGORIES.map((item) => {
    const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': 'false', text: item.name });
    button.addEventListener('click', () => {
      category = item.id;
      for (const other of categoryButtons) other.setAttribute('aria-pressed', String(other === button));
      showTeams();
    });
    return button;
  });

  const description = el('textarea', { id: 'description', class: 'input input--area', rows: '4' });
  const descriptionError = errorLine();

  const tickets = ticketEditor(editing ? { initial: editorRows(editingTypes) } : {});
  // Stalls for sellers (050): off unless the Host switches them on.
  const stalls = stallFields(null, 'stall');

  // Refunds: the Host decides, per event, until when buyers can cancel.
  let refundDays = null;
  const refundButtons = REFUND_CHOICES.map((choice) => {
    const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(choice.days === null), text: choice.label });
    button.addEventListener('click', () => {
      refundDays = choice.days;
      for (const other of refundButtons) other.setAttribute('aria-pressed', String(other === button));
      showRefundWarning();
    });
    return button;
  });
  // Warn when the chosen rule is already closed for the chosen start.
  const refundWarning = el('p', { class: 'field__error', role: 'status' });
  refundWarning.hidden = true;
  function showRefundWarning() {
    const warning = refundRuleWarning(startsAtIso(date.input.value, time.input.value), refundDays);
    refundWarning.textContent = warning ?? '';
    refundWarning.hidden = !warning;
  }
  date.input.addEventListener('change', showRefundWarning);
  time.input.addEventListener('change', showRefundWarning);
  const refunds = el('div', { class: 'field' }, [
    el('span', { class: 'field__label', id: 'refund-label', text: 'Refunds' }),
    el('p', { class: 'field__hint', text: 'Until when can buyers cancel? What they get back: 50% of the ticket price 14 or more days before the event, 25% from 14 to 7 days before, and nothing in the last 7 days (or earlier, if the day you choose here comes first). The booking fee is never refunded; what is not refunded stays yours. If you cancel the event, everyone gets everything back, and as the Host you are responsible for paying them back, not plusespot, including the card fees on the refunds. You can change this until the first ticket is sold.' }),
    el('p', { class: 'field__hint', text: 'When you are paid: your share of the ticket money (less plusespot\'s 5%) is paid to your bank after the event ends, never before. New Hosts are paid 3 days after the end; after your first 2 events, 80% comes about an hour after the end and the rest 3 days after.' }),
    el('div', { class: 'pills', role: 'group', 'aria-labelledby': 'refund-label' }, refundButtons),
    refundWarning,
  ]);

  const message = messageBox();
  const submit = el('button', { type: 'submit', class: 'button button--primary', text: editing ? 'Send back for review' : 'Submit for review' });

  // Editing: fill in what the event has now.
  if (editing) {
    const when = johannesburgParts(editing.starts_at);
    title.input.value = editing.title;
    date.input.value = when.date;
    time.input.value = when.time;
    if (editing.ends_at) {
      const until = johannesburgParts(editing.ends_at);
      endDate.input.value = until.date;
      endTime.input.value = until.time;
      endDateTouched = until.date !== when.date;
    }
    venue.input.value = editing.venue;
    description.value = editing.description ?? '';
    category = editing.category;
    categoryButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(CATEGORIES[i].id === category)));
    [home.input.value, away.input.value] = [editing.teams?.[0] ?? '', editing.teams?.[1] ?? ''];
    showTeams();
    refundDays = editing.refund_days ?? null;
    refundButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(REFUND_CHOICES[i].days === refundDays)));
    showRefundWarning();
  }

  const form = el('form', { class: 'form ne-form', novalidate: '' }, [
    ...(editing ? [el('p', { class: 'message message--error', text: editing.reject_reason ? `Not approved: ${editing.reject_reason}` : 'This event was not approved.' })] : []),
    el('section', { class: 'ne-part ne-part--media', 'aria-label': 'Photos and video' }, [
    el('p', { class: 'field__label media-title', text: 'Photos and video' }),
    el('p', { class: 'field__hint', text: `Add up to ${MAX_PHOTOS} photos and/or a video. At least 1 photo or a video is needed.` }),
    el('div', { class: 'field' }, [
      el('label', { for: 'photos', class: 'field__label', text: editing ? `New photos (optional, up to ${MAX_PHOTOS})` : `Photos (up to ${MAX_PHOTOS})` }),
      photoInput, photoList, photoHint, photoError.node,
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: 'clip', class: 'field__label', text: editing ? `New promo video (optional, at most ${MAX_CLIP_SECONDS} seconds)` : `Promo video (optional with photos, at most ${MAX_CLIP_SECONDS} seconds)` }),
      shapeHint, clipInput, clipStatus, clipError.node, uploadBox,
    ]),
    ]),
    el('section', { class: 'ne-part ne-part--about', 'aria-label': 'About the event' }, [
    el('h2', { class: 'ne-part__title', text: 'About the event' }),
    title.node,
    el('div', { class: 'field-pair' }, [date.node, time.node]),
    startError.node,
    el('div', { class: 'field-pair' }, [endDate.node, endTime.node]),
    endHint,
    endError.node,
    venue.node,
    el('div', { class: 'field' }, [
      el('span', { class: 'field__label', id: 'category-label', text: 'Category' }),
      el('div', { class: 'pills', role: 'group', 'aria-labelledby': 'category-label' }, categoryButtons),
      categoryError.node,
    ]),
    teamsBox,
    el('div', { class: 'field' }, [
      el('label', { for: 'description', class: 'field__label', text: 'Description (optional)' }),
      description, descriptionError.node,
    ]),
    ]),
    el('section', { class: 'ne-part ne-part--sell', 'aria-label': 'Tickets and sellers' }, [
    el('h2', { class: 'ne-part__title', text: 'Tickets and sellers' }),
    tickets.node,
    stalls.node,
    refunds,
    ]),
    message.node,
    el('div', { class: 'push-down ne-submit' }, [submit]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    await shrinking;
    message.clear();
    const values = {
      title: title.input.value,
      date: date.input.value,
      time: time.input.value,
      endDate: endDate.input.value,
      endTime: endTime.input.value,
      venue: venue.input.value,
      category,
      description: description.value,
      clipFile,
      clipCrop,
      clipSeconds,
      photoCount: photos.length,
      refundDays,
    };
    const { ok, errors } = checkEvent(values, Date.now(), { clipOptional: editing !== null });
    const teamCheck = checkTeams(category, home.input.value, away.input.value);
    values.teams = teamCheck.teams;
    away.setError(teamCheck.error);
    clipError.set(errors.clip ?? null);
    title.setError(errors.title ?? null);
    startError.set(errors.start ?? null);
    endError.set(errors.end ?? null);
    venue.setError(errors.venue ?? null);
    categoryError.set(errors.category ?? null);
    descriptionError.set(errors.description ?? null);
    const ticketCheck = tickets.check();
    const stallCheck = stalls.check();
    if (!ok || !ticketCheck.ok || !stallCheck.ok || teamCheck.error) {
      message.show('Fix the highlighted fields and try again.');
      return;
    }

    const busyText = clipFile && lastStatus?.state !== 'done' ? 'Finishing the clip upload…' : 'Sending…';
    await whileBusy(submit, busyText, async () => {
      submitWaiting = (status) => {
        if (status.state === 'uploading') submit.textContent = `Finishing the clip upload… ${percentDone(status.loaded ?? 0, status.total ?? 0)}%`;
        if (status.state === 'done') submit.textContent = 'Sending…';
      };
      try {
        values.clipPath = await uploadedPath();
      } catch (error) {
        submitWaiting = null;
        if (!error?.cancelled) message.show(lastStatus?.message ?? 'The clip could not be uploaded. Check your connection, then tap “Try the upload again”.');
        return;
      }
      submitWaiting = null;
      if (photos.length > 0) {
        try {
          submit.textContent = `Uploading photos… 0 of ${photos.length}`;
          values.photoPaths = await uploadPhotos(session.user.id, photos, (done, total) => { submit.textContent = `Uploading photos… ${done} of ${total}`; });
          submit.textContent = 'Sending…';
        } catch {
          message.show('The photos could not be uploaded. Check your connection and try again.');
          return;
        }
      }
      if (editing) {
        try {
          await resubmitEvent(session.user.id, editing.id, values, ticketCheck.types);
          // Sending an event back starts its tickets afresh, and its stalls with them.
          if (stallCheck.on) await saveEventStalls(editing.id, { on: true, ...stallCheck.values }).catch(() => {});
          heading.textContent = 'Your event is sent back for review';
          form.replaceWith(
            el('div', { class: 'stack' }, [
              el('p', { class: 'lead', text: 'We will look at it again, then it goes live in Discover. You can follow its status in My events.' }),
              el('a', { href: '#/my-events', class: 'button button--primary', text: 'Go to my events' }),
            ]),
          );
        } catch (error) {
          message.show(resubmitMessage(error));
        }
        return;
      }
      try {
        const saved = await createEvent(session.user.id, profile.full_name, values);
        let ticketNote = '';
        try {
          await addTicketTypes(saved.id, ticketCheck.types);
        } catch {
          ticketNote = ' Your ticket types could not be saved; ask an admin for help before the event goes live.';
        }
        if (stallCheck.on) {
          try {
            await saveEventStalls(saved.id, { on: true, ...stallCheck.values });
          } catch {
            ticketNote += ' The stalls for sellers could not be saved; set them under Sellers in My events.';
          }
        }
        heading.textContent = 'Your event is submitted';
        form.replaceWith(
          el('div', { class: 'stack' }, [
            el('p', { class: 'lead', text: `We will check the clip, then it goes live in Discover. You can follow its status in My events.${ticketNote}` }),
            el('a', { href: '#/my-events', class: 'button button--primary', text: 'Go to my events' }),
          ]),
        );
      } catch (error) {
        message.show(friendlyAuthError(error));
      }
    });
  });

  return [bar, back, heading, form];
}
