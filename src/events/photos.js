// Event photos (038): up to 4 per event, with or without a video. An event
// needs at least one photo or a video. Photos are shrunk on the phone before
// upload (at most 1600 px on the long side, JPEG), so they upload fast.

import { lazyVideo } from '../media/lazy.js';
import { fitPhoto, fitVideo, frameHeight } from '../media/fit.js';
import { cropOf } from '../media/croprules.js';
import { getClient } from '../auth/client.js';
import { el } from '../dom.js';
import { frameClip } from '../media/frame.js';
import { KEEP_SECONDS } from '../media/keep.js';

export const MAX_PHOTOS = 4;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const BUCKET = 'photos';
const LONG_SIDE = 1600;

/** The public address of a photo. */
export async function photoUrl(path) {
  const client = await getClient();
  return client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Whether a picked file can be an event photo. Returns a reason, or null. */
export function checkPhoto(file) {
  if (!file) return 'Choose a photo.';
  if (!PHOTO_TYPES.includes(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) return `${file.name} is not a photo (JPEG, PNG or WebP).`;
  if (file.size > 25 * 1024 * 1024) return `${file.name} is larger than 25 MB.`;
  return null;
}

/** The photos and video an event shows, video first. Pure, for tests. */
export function eventMedia(event) {
  return [
    ...(event?.clip_path ? [{ kind: 'video', path: event.clip_path }] : []),
    ...(event?.photo_paths ?? []).slice(0, MAX_PHOTOS).map((path) => ({ kind: 'photo', path })),
  ];
}

/** Whether an event has at least one photo or video once these choices are saved. Pure. */
export function hasMedia({ clip = false, photos = 0 }) {
  return clip || photos >= 1;
}

/** Shrink a photo to at most 1600 px on its long side, as JPEG. Falls back to the original. */
export async function shrinkPhoto(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

/** Upload photos into the Host's own folder. Returns their paths, in order. */
export async function uploadPhotos(userId, files, onEach = () => {}) {
  const client = await getClient();
  const paths = [];
  for (const [index, file] of files.entries()) {
    const body = await shrinkPhoto(file);
    const type = body.type && PHOTO_TYPES.includes(body.type) ? body.type : 'image/jpeg';
    const path = `${userId}/${crypto.randomUUID()}.${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}`;
    const { error } = await client.storage.from(BUCKET).upload(path, body, { contentType: type, upsert: false, cacheControl: KEEP_SECONDS });
    if (error) throw error;
    paths.push(path);
    onEach(index + 1, files.length);
  }
  return paths;
}

/**
 * An event's picture where a card or a carousel needs one: its video if it has
 * one, otherwise its first photo.
 * @returns {Promise<{ node: HTMLElement, video: HTMLVideoElement | null }>}
 */
export async function eventPicture(event, className, clipUrl) {
  if (event.clip_path) {
    // The frame takes the place's own shape; the video sits in it, fitted like a photo (see media/fit.js).
    const video = el('video', { class: 'event-photo', muted: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true' });
    video.muted = true;
    // Shown the way the Host cropped it.
    frameClip(video, event.clip_path);
    fitVideo(video, event.clip_path);
    try {
      lazyVideo(video, await clipUrl(event.clip_path));
    } catch {
      // No clip: the dark frame stays.
    }
    return { node: el('span', { class: `${className} photo-frame` }, [video]), video };
  }
  const first = event.photo_paths?.[0];
  // The frame takes the place's own shape; the photo sits in it, fitted (see media/fit.js).
  const img = el('img', { class: 'event-photo', alt: '', loading: 'lazy', decoding: 'async' });
  fitPhoto(img);
  if (first) img.src = await photoUrl(first);
  return { node: el('span', { class: `${className} photo-frame` }, [img]), video: null };
}

/**
 * The event page's gallery: the video and photos side by side, swiped
 * sideways (arrows on a laptop), with dots and "2 / 5". Each photo or video
 * shows whole.
 * @returns {Promise<{ node: HTMLElement, video: HTMLVideoElement | null }>}
 */
export async function eventGallery(event, clipUrl, { onVideo = () => {}, onShape = () => {} } = {}) {
  const items = eventMedia(event);
  let video = null;
  // The frame takes the first picture's own shape (see fit.js); the others are fitted into it.
  let shape = null;
  let size = () => {};
  const firstShape = (width, height) => {
    if (!(width > 0 && height > 0)) return;
    shape = width / height;
    size();
    onShape(shape);
  };
  const slides = await Promise.all(items.map(async (item, index) => {
    if (item.kind === 'video') {
      video = el('video', { class: 'gallery__media', controls: '', preload: 'auto', playsinline: '' });
      video.src = await clipUrl(item.path);
      frameClip(video, item.path);
      if (index === 0) {
        const clip = video;
        // A cropped clip shows only its chosen part: that part's shape counts.
        const part = cropOf(item.path) ?? { w: 1, h: 1 };
        clip.addEventListener('loadedmetadata', () => firstShape(clip.videoWidth * part.w, clip.videoHeight * part.h), { once: true });
      }
      onVideo(video);
      return el('div', { class: 'gallery__slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': `${index + 1} of ${items.length}: video` }, [video]);
    }
    const img = el('img', { class: 'gallery__media', alt: `${event.title}, photo ${index + (items[0]?.kind === 'video' ? 0 : 1)}`, decoding: 'async', loading: index === 0 ? 'eager' : 'lazy' });
    fitPhoto(img);
    if (index === 0) img.addEventListener('load', () => firstShape(img.naturalWidth, img.naturalHeight), { once: true });
    img.src = await photoUrl(item.path);
    return el('div', { class: 'gallery__slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': `${index + 1} of ${items.length}: photo` }, [img]);
  }));
  const track = el('div', { class: 'gallery__track', tabindex: '0', 'aria-label': `${event.title}: photos and video, swipe to see more` }, slides);
  const count = el('span', { class: 'gallery__count', 'aria-hidden': 'true' });
  const dots = el('div', { class: 'gallery__dots', 'aria-hidden': 'true' }, slides.map(() => el('span', { class: 'gallery__dot' })));
  const prev = el('button', { type: 'button', class: 'gallery__arrow gallery__arrow--prev', 'aria-label': 'Previous photo', text: '‹' });
  const next = el('button', { type: 'button', class: 'gallery__arrow gallery__arrow--next', 'aria-label': 'Next photo', text: '›' });
  const at = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const go = (index) => track.scrollTo({ left: Math.max(0, Math.min(slides.length - 1, index)) * track.clientWidth, behavior: 'smooth' });
  prev.addEventListener('click', () => go(at() - 1));
  next.addEventListener('click', () => go(at() + 1));
  const show = () => {
    const current = at();
    count.textContent = `${current + 1} / ${slides.length}`;
    [...dots.children].forEach((dot, index) => dot.classList.toggle('gallery__dot--on', index === current));
    prev.disabled = current === 0;
    next.disabled = current >= slides.length - 1;
    // A video that is swiped away pauses.
    if (video && items[current]?.kind !== 'video' && !video.paused) video.pause();
  };
  track.addEventListener('scroll', () => requestAnimationFrame(show), { passive: true });
  setTimeout(show, 0);
  const node = el('div', { class: `gallery${slides.length === 1 ? ' gallery--single' : ''}` }, [track, ...(slides.length > 1 ? [prev, next, dots, count] : [])]);
  size = () => {
    if (!shape || !track.clientWidth) return;
    node.style.setProperty('--gallery-height', `${frameHeight(track.clientWidth, shape, window.innerHeight)}px`);
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(size).observe(track);
  return { node, video };
}
