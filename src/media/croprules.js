// The sums behind the crop tool (4 Dec 2026). A crop is the part of a photo or
// video to keep: { x, y, w, h }, each a share (0 to 1) of the picture's width
// or height. Pure, for tests.
//
// A photo is really cut to its crop before it uploads. A video is not cut (a
// phone cannot re-cut a video file reliably): its crop is written into the
// file's name, e.g. "…/3f2a….c120-0-560-1000.mp4" (thousandths: x, y, w, h),
// so the crop goes wherever the clip goes and every screen can show just that part.

/** The shapes the tool offers. `ratio` is width / height; null keeps the picture's own shape. */
export const SHAPES = [
  { id: 'original', name: 'Original', ratio: null },
  { id: 'square', name: 'Square', ratio: 1 },
  { id: '4x5', name: '4:5', ratio: 4 / 5 },
  { id: '16x9', name: '16:9', ratio: 16 / 9 },
  { id: '9x16', name: '9:16', ratio: 9 / 16 },
];

export const MOST_ZOOM = 5;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** The biggest crop of a shape that fits the picture: its size as shares of the picture. */
export function biggest(mediaWidth, mediaHeight, ratio) {
  if (!ratio || !(mediaWidth > 0 && mediaHeight > 0)) return { w: 1, h: 1 };
  const mediaRatio = mediaWidth / mediaHeight;
  return ratio > mediaRatio ? { w: 1, h: mediaRatio / ratio } : { w: ratio / mediaRatio, h: 1 };
}

/**
 * The crop for where the frame is: its middle (cx, cy), how far it is zoomed
 * in (1 = the biggest that fits), and its shape. The frame never leaves the picture.
 */
export function cropFor({ cx = 0.5, cy = 0.5, zoom = 1, ratio = null }, mediaWidth, mediaHeight) {
  const most = biggest(mediaWidth, mediaHeight, ratio);
  const z = clamp(zoom, 1, MOST_ZOOM);
  const w = most.w / z;
  const h = most.h / z;
  const x = clamp(cx - w / 2, 0, 1 - w);
  const y = clamp(cy - h / 2, 0, 1 - h);
  return { x, y, w, h };
}

/** How far in the frame is zoomed when one of its corners is dragged to (px, py), shares of the picture. */
export function zoomForCorner({ cx, cy, ratio }, px, py, mediaWidth, mediaHeight) {
  const most = biggest(mediaWidth, mediaHeight, ratio);
  const halfW = Math.abs(px - cx);
  const halfH = Math.abs(py - cy);
  // Whichever side asks for the bigger frame wins, so the corner follows the finger.
  const byWidth = halfW > 0 ? most.w / (2 * halfW) : MOST_ZOOM;
  const byHeight = halfH > 0 ? most.h / (2 * halfH) : MOST_ZOOM;
  return clamp(Math.min(byWidth, byHeight), 1, MOST_ZOOM);
}

/** Whether a crop keeps (as good as) the whole picture. */
export function isWhole(crop) {
  return !crop || (crop.w >= 0.995 && crop.h >= 0.995);
}

/** ".c120-0-560-1000" for a file name, or '' when the whole picture is kept. */
export function cropSuffix(crop) {
  if (isWhole(crop)) return '';
  const part = (value) => String(clamp(Math.round(value * 1000), 0, 1000));
  return `.c${part(crop.x)}-${part(crop.y)}-${part(crop.w)}-${part(crop.h)}`;
}

/** The crop written in a clip's path, or null (no crop, or not a sensible one). */
export function cropOf(path) {
  const found = /\.c(\d{1,4})-(\d{1,4})-(\d{1,4})-(\d{1,4})\.[a-z0-9]+$/i.exec(String(path ?? ''));
  if (!found) return null;
  const [x, y, w, h] = found.slice(1).map((part) => Number(part) / 1000);
  if (!(w >= 0.05 && h >= 0.05) || x + w > 1.001 || y + h > 1.001) return null;
  const crop = { x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) };
  return isWhole(crop) ? null : crop;
}

/** "inset(top right bottom left)" in percent, for CSS object-view-box. */
export function viewBox(crop) {
  const pct = (value) => `${Math.round(value * 10000) / 100}%`;
  return `inset(${pct(crop.y)} ${pct(1 - crop.x - crop.w)} ${pct(1 - crop.y - crop.h)} ${pct(crop.x)})`;
}

/**
 * Where to put the whole picture inside a frame so that its crop fills the
 * frame (cropped from the crop's middle where the shapes differ), in px.
 * For browsers without object-view-box.
 */
export function coverBox(frameWidth, frameHeight, mediaWidth, mediaHeight, crop) {
  const cropWidth = crop.w * mediaWidth;
  const cropHeight = crop.h * mediaHeight;
  const scale = Math.max(frameWidth / cropWidth, frameHeight / cropHeight);
  const width = mediaWidth * scale;
  const height = mediaHeight * scale;
  // The crop's middle goes to the frame's middle; the picture still covers the frame.
  const left = clamp(frameWidth / 2 - (crop.x + crop.w / 2) * width, frameWidth - width, 0);
  const top = clamp(frameHeight / 2 - (crop.y + crop.h / 2) * height, frameHeight - height, 0);
  return { width, height, left, top };
}

/** The size, in px, a cut photo is drawn at: the crop's own size, at most `longSide` on its long side. */
export function cutSize(mediaWidth, mediaHeight, crop, longSide) {
  const width = crop.w * mediaWidth;
  const height = crop.h * mediaHeight;
  const scale = Math.min(1, longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
