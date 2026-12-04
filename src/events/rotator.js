// A picture that takes turns showing an event's video and photos (038): the
// video plays for PREVIEW_SECONDS, each photo shows for PHOTO_SECONDS, then
// the next, round and round while the picture is on screen. Asked for a still
// picture, it shows the photos only.

import { eventMedia, photoUrl } from './photos.js';
import { PREVIEW_SECONDS } from '../rules/clip.js';
import { el } from '../dom.js';
import { frameClip } from '../media/frame.js';
import { fitPhoto } from '../media/fit.js';

export const PHOTO_SECONDS = 4;

/** Which item comes next, and for how long (seconds). Pure, for tests. */
export function nextTurn(items, index) {
  if (items.length === 0) return null;
  const next = (index + 1) % items.length;
  return { index: next, seconds: items[next].kind === 'video' ? PREVIEW_SECONDS : PHOTO_SECONDS };
}

/**
 * What a still picture shows (4 Dec): the photos taking turns, no video. An
 * event with only a video shows that video's first moment, without playing it
 * (the browser fetches a small part of the file, not the whole clip). Pure, for tests.
 */
export function stillMedia(items) {
  const photos = items.filter((item) => item.kind === 'photo');
  if (photos.length > 0) return photos;
  return items.filter((item) => item.kind === 'video').slice(0, 1).map((item) => ({ ...item, still: true }));
}

/**
 * @param {object} event with clip_path and photo_paths
 * @param {(path: string) => Promise<string>} clipUrl
 * @param {string} className for the frame
 * @param {{ still?: boolean }} options  still: photos only, never a playing video
 *   (Discover's tiles: several videos starting together made the screen heavy)
 * @returns {{ node: HTMLElement, stop: () => void }}
 */
export function rotatingPicture(event, clipUrl, className, { still = false } = {}) {
  const items = still ? stillMedia(eventMedia(event)) : eventMedia(event);
  const frame = el('div', { class: `rotator ${className}`.trim(), 'aria-hidden': 'true' });
  const slides = items.map((item) => {
    const node = item.kind === 'video'
      ? el('video', { class: 'rotator__slide', muted: '', playsinline: '', loop: '', preload: 'metadata' })
      : el('img', { class: 'rotator__slide', alt: '', loading: 'lazy', decoding: 'async' });
    if (node.tagName === 'VIDEO') node.muted = true;
    else fitPhoto(node);
    frame.append(node);
    return node;
  });
  const dots = items.length > 1 ? el('span', { class: 'rotator__dots' }, items.map(() => el('span', { class: 'rotator__dot' }))) : null;
  if (dots) frame.append(dots);
  let index = -1;
  let timer = null;
  let stopped = false;

  async function load(i) {
    const item = items[i];
    const node = slides[i];
    if (node.src) return;
    if (item.kind === 'video') frameClip(node, item.path);
    try {
      // "#t=0.1" asks for the picture a moment into the clip, so a still video is not a black frame.
      node.src = item.kind === 'video' ? `${await clipUrl(item.path)}${item.still ? '#t=0.1' : ''}` : await photoUrl(item.path);
    } catch {
      // Leaves a dark frame for this slide.
    }
  }
  function show(i) {
    index = i;
    slides.forEach((node, k) => {
      node.classList.toggle('is-on', k === i);
      if (node.tagName === 'VIDEO' && !items[k].still) {
        if (k === i) node.play().catch(() => {});
        else node.pause();
      }
    });
    dots?.querySelectorAll('.rotator__dot').forEach((dot, k) => dot.classList.toggle('is-on', k === i));
  }
  async function turn() {
    if (stopped || items.length === 0) return;
    const next = nextTurn(items, index);
    await load(next.index);
    if (stopped) return;
    show(next.index);
    if (items.length > 1) {
      load(nextTurn(items, next.index).index);
      timer = setTimeout(turn, next.seconds * 1000);
    }
  }
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    slides.forEach((node) => { if (node.tagName === 'VIDEO') node.pause(); });
  };
  // Start when it comes into view; stop when it leaves the page.
  if (typeof IntersectionObserver === 'function') {
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        watcher.disconnect();
        turn();
      }
    }, { threshold: 0, rootMargin: '300px 0px' });
    watcher.observe(frame);
  } else {
    turn();
  }
  return { node: frame, stop };
}
