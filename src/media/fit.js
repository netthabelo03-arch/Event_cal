// Pictures of any shape, shown well in frames of any shape (4 Dec, late):
// a photo close to its frame's shape fills the frame, as before; one that
// would lose a real part of itself (a wide banner in a square tile, a tall
// poster in a wide strip) is shown whole, over a soft blurred copy of itself
// so the frame is still filled edge to edge. Nothing a Host wrote on a poster
// is cut off any more.

import { cropOf } from './croprules.js';

/** Filling may cut off this share of a photo; more than this and it is shown whole. */
export const MOST_CUT = 0.12;
/** Thumbnails narrower than this (px) always fill their frame: a whole picture in them would be too small to read. */
export const SMALLEST_FITTED = 100;

/**
 * The share of a picture that is lost when it fills a frame (0 to 1).
 * Pure, for tests.
 */
export function cutShare(frameWidth, frameHeight, pictureWidth, pictureHeight) {
  if (!(frameWidth > 0 && frameHeight > 0 && pictureWidth > 0 && pictureHeight > 0)) return 0;
  const frame = frameWidth / frameHeight;
  const picture = pictureWidth / pictureHeight;
  return 1 - Math.min(frame / picture, picture / frame);
}

/** Whether a picture is shown whole in this frame, not cut to fill it. Pure, for tests. */
export function showsWhole(frameWidth, frameHeight, pictureWidth, pictureHeight) {
  return cutShare(frameWidth, frameHeight, pictureWidth, pictureHeight) > MOST_CUT;
}

/**
 * Keep a photo well fitted in its frame, whatever shape either has, also when
 * the frame changes size (turning the phone, a wider window).
 * @param {HTMLImageElement} img  styled to fill its frame (object-fit: cover)
 */
export function fitPhoto(img) {
  let back = null;
  const fit = () => {
    const frame = img.parentElement;
    if (!frame || !img.naturalWidth) return;
    // The frame's own size: the photo may be laid over it or simply fill it.
    const whole = frame.clientWidth >= SMALLEST_FITTED && showsWhole(frame.clientWidth, frame.clientHeight, img.naturalWidth, img.naturalHeight);
    img.classList.toggle('is-whole', whole);
    if (whole && !back) {
      back = document.createElement('img');
      back.className = 'fit-back';
      back.alt = '';
      back.setAttribute('aria-hidden', 'true');
      back.decoding = 'async';
      frame.classList.add('fit-box');
      // Straight after the photo, so that a photo taking turns with others brings its own backdrop.
      img.after(back);
    }
    if (back) {
      back.hidden = !whole;
      if (whole && back.src !== img.currentSrc) back.src = img.currentSrc || img.src;
    }
  };
  img.addEventListener('load', fit);
  if (typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(fit);
    let tries = 0;
    const start = () => {
      if (img.parentElement) watch.observe(img.parentElement);
      else if ((tries += 1) < 25) setTimeout(start, 200);
    };
    start();
  }
  if (img.complete) fit();
}

/**
 * The same for a video shown as an event's picture (cards, My tickets, My
 * reminders): one that would lose a real part of itself is shown whole, over
 * a soft blurred still of itself.
 * @param {HTMLVideoElement} video  styled to fill its frame (object-fit: cover)
 * @param {string} path             the clip's storage path (it carries the Host's crop)
 */
export function fitVideo(video, path) {
  const crop = cropOf(path);
  // A cropped clip on a browser that cannot show a part of a video by itself
  // (iPhones) is placed by frame.js; it keeps filling its frame.
  if (crop && !(typeof CSS !== 'undefined' && CSS.supports?.('object-view-box', 'inset(0)'))) return;
  const part = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  let back = null;
  const paint = () => {
    if (!back || back.hidden || !video.videoWidth) return;
    try {
      back.width = 64;
      back.height = Math.max(1, Math.round(64 * (video.videoHeight * part.h) / (video.videoWidth * part.w)));
      back.getContext('2d').drawImage(video, part.x * video.videoWidth, part.y * video.videoHeight, part.w * video.videoWidth, part.h * video.videoHeight, 0, 0, back.width, back.height);
    } catch {
      // No still could be drawn: the frame's own dark background shows.
    }
  };
  const fit = () => {
    const frame = video.parentElement;
    if (!frame || !video.videoWidth) return;
    const whole = frame.clientWidth >= SMALLEST_FITTED && showsWhole(frame.clientWidth, frame.clientHeight, video.videoWidth * part.w, video.videoHeight * part.h);
    video.classList.toggle('is-whole', whole);
    if (whole && !back) {
      back = document.createElement('canvas');
      back.className = 'fit-back';
      back.setAttribute('aria-hidden', 'true');
      frame.classList.add('fit-box');
      video.after(back);
    }
    if (back) back.hidden = !whole;
    paint();
  };
  video.addEventListener('loadedmetadata', fit);
  // The still is taken once a picture is there, and again shortly after playing starts.
  video.addEventListener('loadeddata', paint);
  video.addEventListener('playing', () => setTimeout(paint, 400), { once: true });
  if (typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(fit);
    let tries = 0;
    const start = () => {
      if (video.parentElement) watch.observe(video.parentElement);
      else if ((tries += 1) < 25) setTimeout(start, 200);
    };
    start();
  }
}

// ---------- the event page's picture takes the picture's own shape ----------
// Ticket sites show an event's banner at the banner's own shape, across the
// top of the page (Quicket 3:1, Eventbrite and Humanitix 2:1). Here the frame
// follows whatever the Host uploaded, between a 4:5 poster and a 3:1 banner.

/** The tallest and the widest the event page's picture frame goes (width / height). */
export const TALLEST_FRAME = 4 / 5;
export const WIDEST_FRAME = 3;
export const WIDEST_PHONE_FRAME = 16 / 9;
/** From this shape on, a laptop shows the picture as a banner across the top. */
export const BANNER_FROM = 1.6;

/**
 * The height of the event page's picture frame, in px, for a frame `width` px
 * wide showing a picture of shape `ratio` (width / height) in a window
 * `windowHeight` px tall. Pure, for tests.
 */
export function frameHeight(width, ratio, windowHeight) {
  // On a phone the frame goes no flatter than 16:9, so the date and the countdown over it do not crowd a thin strip.
  const shape = Math.max(TALLEST_FRAME, Math.min(width < 600 ? WIDEST_PHONE_FRAME : WIDEST_FRAME, ratio));
  const most = Math.min(720, Math.max(240, windowHeight * 0.78));
  return Math.round(Math.max(140, Math.min(width / shape, most)));
}

/** Whether a picture of this shape is shown as a banner across the top on a laptop. Pure, for tests. */
export function isBanner(ratio) {
  return ratio >= BANNER_FROM;
}
