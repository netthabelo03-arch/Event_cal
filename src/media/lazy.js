// A video is fetched only when it is on the screen, or about to be. Until
// then nothing of it is downloaded: its frame shows a still picture when one
// is known (the event's first photo), otherwise the frame's own background.
// Before this every card fetched the start of its video as soon as the page
// opened, seen or not (media review, 6 Dec 2026).

/** How far below or above the screen a video may be when its download starts. */
export const NEAR_SCREEN = '300px';

let watcher = null;
const waiting = new WeakMap();

function load(video) {
  const address = waiting.get(video);
  if (!address) return;
  waiting.delete(video);
  watcher?.unobserve(video);
  video.preload = 'metadata';
  video.src = address;
}

/**
 * Give a video its address, but only fetch it once it nears the screen.
 * @param {HTMLVideoElement} video
 * @param {string} address
 * @param {{ poster?: string | null }} [options] a still picture to show until the video arrives
 */
export function lazyVideo(video, address, { poster = null } = {}) {
  if (poster) video.poster = poster;
  if (typeof IntersectionObserver !== 'function') {
    video.src = address;
    return;
  }
  video.preload = 'none';
  waiting.set(video, address);
  watcher ??= new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) load(entry.target);
  }, { rootMargin: NEAR_SCREEN });
  watcher.observe(video);
}

/** Fetch a waiting video now (for one that is about to be played). */
export function loadNow(video) {
  load(video);
}
