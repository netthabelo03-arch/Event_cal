// The full-screen feed: one clip at a time. Each clip plays muted for
// FEED_SECONDS, then the feed moves on to the next by itself. Scrolling
// by hand works too: whichever clip is on screen plays. The feed has more
// than one section (Events, Music); only the section on screen plays.

import { loadNow } from '../media/lazy.js';
import { FEED_SECONDS } from '../rules/clip.js';
import { nextIndex, mayAutoplay } from './preview.js';
import { clipColours, colourStyles, coloursChanged } from './palette.js';

function deviceAllowsAutoplay() {
  const reducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return mayAutoplay({ reducedMotion, saveData: navigator.connection?.saveData === true });
}

/**
 * @param {HTMLElement} container the scrolling element
 * @param {{ node: HTMLElement, video: HTMLVideoElement }[]} slides in order
 * @param {{ active?: boolean, onPlay?: (index: number) => void, onStop?: () => void }} options
 *   active: whether this section is on screen at the start;
 *   onPlay / onStop: told when a slide starts and when playing stops (the Music section plays the sound)
 * @returns {{ setActive: (on: boolean) => void } | null} null when the feed does not play by itself on this device
 */
export function startFeed(container, slides, { active = true, onPlay = () => {}, onStop = () => {} } = {}) {
  if (slides.length === 0 || !deviceAllowsAutoplay() || typeof IntersectionObserver !== 'function') return null;
  let current = -1;
  let timer = null;
  let on = active;

  function stop() {
    clearTimeout(timer);
    for (const slide of slides) slide.video.pause();
    onStop();
  }

  function activate(index) {
    if (!container.isConnected) {
      stop();
      return;
    }
    current = index;
    if (!on) return;
    slides.forEach((slide, i) => {
      if (i !== index) slide.video.pause();
    });
    const video = slides[index].video;
    loadNow(video);
    video.currentTime = 0;
    video.play().catch(() => {});
    onPlay(index);
    clearTimeout(timer);
    timer = setTimeout(advance, FEED_SECONDS * 1000);
  }

  function advance() {
    if (!container.isConnected) {
      stop();
      return;
    }
    const next = nextIndex(current, slides.length);
    if (next === current) {
      // Only one clip: replay its preview.
      activate(current);
      return;
    }
    // Jump back to the top without a long scroll; glide to the next otherwise.
    slides[next].node.scrollIntoView({ behavior: next === 0 ? 'auto' : 'smooth', block: 'start' });
  }

  const observer = new IntersectionObserver((entries) => {
    if (!container.isConnected) {
      observer.disconnect();
      stop();
      return;
    }
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const index = slides.findIndex((slide) => slide.node === entry.target);
      if (index !== -1 && index !== current) activate(index);
    }
  }, { root: container, threshold: 0.6 });
  for (const slide of slides) observer.observe(slide.node);
  return {
    setActive(value) {
      if (value === on) return;
      on = value;
      if (on) activate(current === -1 ? 0 : current);
      else stop();
    },
  };
}

/**
 * The source rectangle of a video frame that fills a target of the given
 * shape without stretching (the middle part, trimmed at the sides or top).
 * @returns {{ sx: number, sy: number, sw: number, sh: number } | null}
 */
export function coverCrop(videoWidth, videoHeight, targetWidth, targetHeight) {
  if (!(videoWidth > 0 && videoHeight > 0 && targetWidth > 0 && targetHeight > 0)) return null;
  const videoRatio = videoWidth / videoHeight;
  const targetRatio = targetWidth / targetHeight;
  if (videoRatio > targetRatio) {
    const sw = videoHeight * targetRatio;
    return { sx: (videoWidth - sw) / 2, sy: 0, sw, sh: videoHeight };
  }
  const sh = videoWidth / targetRatio;
  return { sx: 0, sy: (videoHeight - sh) / 2, sw: videoWidth, sh };
}

/**
 * Paint a tiny copy of the video onto a canvas, which the page blurs and
 * stretches behind the clip. It repaints about ten times a second while the
 * clip plays and stops when it pauses. The canvas is small, so this is cheap.
 *
 * With `colourTarget`, about once a second it also takes the clip's colours
 * from that tiny copy and sets them on the element (see palette.js), so the
 * words over the clip match it. The video must be loaded with
 * crossOrigin="anonymous" for this; otherwise the colours stay as they are.
 */
export function attachBackdrop(video, canvas, { colourTarget = null } = {}) {
  const context = canvas.getContext?.('2d', { willReadFrequently: Boolean(colourTarget) });
  if (!context) return;
  let painting = false;
  let last = 0;
  let lastColours = 0;
  let shown = null;
  let canRead = Boolean(colourTarget);

  function takeColours(time) {
    if (!canRead || time - lastColours < 900) return;
    lastColours = time;
    try {
      const frame = context.getImageData(0, 0, canvas.width, canvas.height);
      const colours = clipColours(frame.data, canvas.width, canvas.height);
      if (!coloursChanged(shown, colours)) return;
      shown = colours;
      for (const [name, value] of Object.entries(colourStyles(colours))) colourTarget.style.setProperty(name, value);
      colourTarget.classList.add('has-clip-colours');
    } catch {
      // The video's server did not allow reading its pixels: keep the house colours.
      canRead = false;
    }
  }

  function paint(time = performance.now()) {
    const crop = coverCrop(video.videoWidth, video.videoHeight, canvas.width, canvas.height);
    if (!crop) return;
    try {
      context.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
    } catch {
      // A frame that is not ready yet: try again on the next tick.
      return;
    }
    takeColours(time);
  }

  function loop(time) {
    if (!painting) return;
    if (time - last > 100) {
      paint(time);
      last = time;
    }
    requestAnimationFrame(loop);
  }

  // The first frame, so a clip that is not playing yet still has its backdrop (and colours).
  video.addEventListener('loadeddata', () => {
    lastColours = -Infinity;
    paint();
  });
  video.addEventListener('play', () => {
    if (painting) return;
    painting = true;
    requestAnimationFrame(loop);
  });
  video.addEventListener('pause', () => {
    painting = false;
    paint();
  });
  // A new clip in the same player: take its colours straight away.
  video.addEventListener('emptied', () => {
    shown = null;
    lastColours = -Infinity;
  });
}
