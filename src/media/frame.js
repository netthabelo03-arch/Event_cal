// Shows a clip the way its Host or Artist cropped it (see croprules.js): the
// crop is read from the clip's path and the video is framed to it, in whatever
// box the video sits in. A clip without a crop is left alone.

import { cropOf, viewBox, coverBox } from './croprules.js';

const hasViewBox = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('object-view-box', 'inset(0)');

/**
 * @param {HTMLVideoElement} video  styled to fill its box (object-fit: cover)
 * @param {string} path             the clip's storage path
 */
export function frameClip(video, path) {
  const crop = cropOf(path);
  if (!crop) return;
  // Where the browser can do it, one line: show only this part of the picture.
  if (hasViewBox) {
    video.style.objectViewBox = viewBox(crop);
    return;
  }
  // Elsewhere (iPhones): size and place the whole video so the crop fills the
  // box. Only for videos laid over their box; others keep the whole picture.
  const place = () => {
    const box = video.parentElement;
    if (!box || !video.videoWidth || getComputedStyle(video).position !== 'absolute') return;
    const { width, height, left, top } = coverBox(box.clientWidth, box.clientHeight, video.videoWidth, video.videoHeight, crop);
    if (!(width > 0 && height > 0)) return;
    box.style.overflow = 'hidden';
    Object.assign(video.style, { inset: 'auto', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, maxWidth: 'none', objectFit: 'fill' });
    // The browser's own controls would sit outside the box: a tap plays and pauses instead.
    if (video.controls) {
      video.controls = false;
      video.addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));
    }
  };
  video.addEventListener('loadedmetadata', place);
  if (typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(place);
    // The box is known once the video is on the page.
    let tries = 0;
    const start = () => {
      if (video.parentElement) watch.observe(video.parentElement);
      else if ((tries += 1) < 25) setTimeout(start, 200);
    };
    start();
  }
}
