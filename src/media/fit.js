// Pictures of any shape, shown well in frames of any shape (4 Dec, late):
// a photo close to its frame's shape fills the frame, as before; one that
// would lose a real part of itself (a wide banner in a square tile, a tall
// poster in a wide strip) is shown whole, over a soft blurred copy of itself
// so the frame is still filled edge to edge. Nothing a Host wrote on a poster
// is cut off any more.

/** Filling may cut off this share of a photo; more than this and it is shown whole. */
export const MOST_CUT = 0.12;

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
    const whole = showsWhole(frame.clientWidth, frame.clientHeight, img.naturalWidth, img.naturalHeight);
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
