// The crop screen (4 Dec 2026), in the manner of a phone's photo editor: the
// picture with a bright frame over it, the rest dimmed. Drag the frame to
// choose the part to keep, drag a corner or use the slider to zoom in, pick a
// shape, Reset, Cancel, Done. For a video, a strip under it moves through the
// clip so the crop can be checked from start to end.

import { showsWhole } from './fit.js';
import { SHAPES, MOST_ZOOM, cropFor, zoomForCorner, isWhole, coverBox, cutSize } from './croprules.js';
import { el } from '../dom.js';

const PHOTO_LONG_SIDE = 1600;

/** The three places the laptop preview shows: name and shape (width / height). */
export const PREVIEWS = [
  { name: 'Discover tile', ratio: 1, width: 104 },
  { name: 'Feed', ratio: 9 / 16, width: 68 },
  { name: 'Event page', ratio: 4 / 5, width: 96 },
];

function loadMedia(kind, url) {
  return new Promise((resolve) => {
    if (kind === 'video') {
      const video = el('video', { class: 'crop-media__picture', muted: '', playsinline: '', loop: '', preload: 'auto' });
      video.muted = true;
      video.addEventListener('loadedmetadata', () => resolve(video.videoWidth > 0 ? { node: video, width: video.videoWidth, height: video.videoHeight } : null), { once: true });
      video.addEventListener('error', () => resolve(null), { once: true });
      video.src = url;
    } else {
      const img = el('img', { class: 'crop-media__picture', alt: '', draggable: 'false' });
      img.addEventListener('load', () => resolve(img.naturalWidth > 0 ? { node: img, width: img.naturalWidth, height: img.naturalHeight } : null), { once: true });
      img.addEventListener('error', () => resolve(null), { once: true });
      img.src = url;
    }
  });
}

/**
 * Open the crop screen for a picked file.
 * @param {{ kind: 'photo' | 'video', file: File, note?: string, next?: string }} options
 *   note: e.g. "Photo 2 of 4"; next: the Done button's words when more follow
 * @returns {Promise<{ x: number, y: number, w: number, h: number } | null>}
 *   the crop, or null when the whole picture is kept (Cancel, no change, or a
 *   file this browser cannot show)
 */
export async function openCropper({ kind, file, note = '', next = '' }) {
  const url = URL.createObjectURL(file);
  const media = await loadMedia(kind, url);
  if (!media) {
    // The browser cannot show this file (some phone formats): it uploads whole.
    URL.revokeObjectURL(url);
    return null;
  }

  return new Promise((resolve) => {
    const state = { cx: 0.5, cy: 0.5, zoom: 1, ratio: null };
    let shapeId = 'original';

    const frame = el('div', { class: 'crop-frame' }, [
      el('span', { class: 'crop-frame__line crop-frame__line--v1' }), el('span', { class: 'crop-frame__line crop-frame__line--v2' }),
      el('span', { class: 'crop-frame__line crop-frame__line--h1' }), el('span', { class: 'crop-frame__line crop-frame__line--h2' }),
      ...['tl', 'tr', 'bl', 'br'].map((corner) => el('span', { class: `crop-frame__corner crop-frame__corner--${corner}`, 'data-corner': corner })),
    ]);
    const box = el('div', { class: 'crop-media' }, [media.node, frame]);
    const stage = el('div', { class: 'crop-stage' }, [box]);

    const slider = el('input', { type: 'range', class: 'crop-zoom__slider', min: '1', max: String(MOST_ZOOM), step: '0.01', value: '1', 'aria-label': 'Zoom' });
    const zoomText = el('span', { class: 'crop-zoom__value', text: '1×' });
    const chips = SHAPES.map((shape) => {
      const chip = el('button', { type: 'button', class: 'crop-shape', 'aria-pressed': 'false', text: shape.name });
      chip.addEventListener('click', () => {
        shapeId = shape.id;
        state.ratio = shape.ratio;
        state.zoom = 1;
        draw();
      });
      return chip;
    });

    // Laptop: how the crop will look in three places.
    const previews = PREVIEWS.map((item) => {
      const picture = kind === 'photo' ? el('img', { class: 'crop-preview__picture', alt: '', src: url }) : null;
      // Behind a photo shown whole: a soft blurred copy of it (see fit.js).
      const back = picture ? el('img', { class: 'crop-preview__back', alt: '', src: url }) : null;
      const node = el('div', { class: 'crop-preview' }, [
        el('span', { class: 'crop-preview__box', style: `width:${item.width}px;height:${Math.round(item.width / item.ratio)}px` }, picture ? [back, picture] : []),
        el('span', { class: 'crop-preview__name', text: item.name }),
      ]);
      return { ...item, node, picture, back };
    });

    function fit() {
      // The whole picture, as large as the stage allows.
      const room = { width: Math.max(160, stage.clientWidth), height: Math.max(160, stage.clientHeight) };
      const scale = Math.min(room.width / media.width, room.height / media.height);
      box.style.width = `${Math.round(media.width * scale)}px`;
      box.style.height = `${Math.round(media.height * scale)}px`;
    }

    function draw() {
      const crop = cropFor(state, media.width, media.height);
      // Keep the middle where the frame really is (it stops at the picture's edges).
      state.cx = crop.x + crop.w / 2;
      state.cy = crop.y + crop.h / 2;
      Object.assign(frame.style, { left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` });
      slider.value = String(state.zoom);
      zoomText.textContent = `${Math.round(state.zoom * 10) / 10}×`;
      chips.forEach((chip, index) => chip.setAttribute('aria-pressed', String(SHAPES[index].id === shapeId)));
      for (const preview of previews) {
        if (!preview.picture) continue;
        const height = Math.round(preview.width / preview.ratio);
        // The app's own rule: a part that fits the frame closely fills it; otherwise it is shown whole.
        const partWidth = crop.w * media.width;
        const partHeight = crop.h * media.height;
        const whole = showsWhole(preview.width, height, partWidth, partHeight);
        preview.back.hidden = !whole;
        if (!whole) {
          const placed = coverBox(preview.width, height, media.width, media.height, crop);
          Object.assign(preview.picture.style, { width: `${placed.width}px`, height: `${placed.height}px`, left: `${placed.left}px`, top: `${placed.top}px`, clipPath: 'none' });
          continue;
        }
        const scale = Math.min(preview.width / partWidth, height / partHeight);
        Object.assign(preview.picture.style, {
          width: `${media.width * scale}px`,
          height: `${media.height * scale}px`,
          left: `${(preview.width - partWidth * scale) / 2 - crop.x * media.width * scale}px`,
          top: `${(height - partHeight * scale) / 2 - crop.y * media.height * scale}px`,
          // Only the chosen part shows.
          clipPath: `inset(${crop.y * 100}% ${(1 - crop.x - crop.w) * 100}% ${(1 - crop.y - crop.h) * 100}% ${crop.x * 100}%)`,
        });
      }
    }

    // Dragging: the frame moves; a corner zooms.
    let drag = null;
    const point = (event) => {
      const rect = box.getBoundingClientRect();
      return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    };
    frame.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      frame.setPointerCapture(event.pointerId);
      const at = point(event);
      drag = event.target.dataset?.corner ? { corner: true } : { dx: at.x - state.cx, dy: at.y - state.cy };
    });
    frame.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const at = point(event);
      if (drag.corner) state.zoom = zoomForCorner(state, at.x, at.y, media.width, media.height);
      else {
        state.cx = at.x - drag.dx;
        state.cy = at.y - drag.dy;
      }
      draw();
    });
    const endDrag = () => { drag = null; };
    frame.addEventListener('pointerup', endDrag);
    frame.addEventListener('pointercancel', endDrag);
    slider.addEventListener('input', () => { state.zoom = Number(slider.value); draw(); });
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      state.zoom = Math.min(MOST_ZOOM, Math.max(1, state.zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08)));
      draw();
    }, { passive: false });

    const cancel = el('button', { type: 'button', class: 'crop-bar__cancel', text: 'Cancel' });
    const done = el('button', { type: 'button', class: 'crop-bar__done', text: next || 'Done' });
    const reset = el('button', { type: 'button', class: 'crop-reset', text: 'Reset' });
    reset.addEventListener('click', () => {
      Object.assign(state, { cx: 0.5, cy: 0.5, zoom: 1, ratio: null });
      shapeId = 'original';
      draw();
    });

    // A video: play it muted, with a strip to move through it.
    let scrub = null;
    if (kind === 'video') {
      const video = media.node;
      const strip = el('input', { type: 'range', class: 'crop-scrub__slider', min: '0', max: String(Math.max(0.1, video.duration || 0.1)), step: '0.05', value: '0', 'aria-label': 'Move through the clip' });
      const time = el('span', { class: 'crop-scrub__time', text: '0:00' });
      const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
      strip.addEventListener('input', () => { video.currentTime = Number(strip.value); });
      video.addEventListener('timeupdate', () => {
        strip.value = String(video.currentTime);
        time.textContent = `${clock(video.currentTime)} of ${clock(video.duration || 0)}`;
      });
      video.play().catch(() => {});
      scrub = el('div', { class: 'crop-scrub' }, [strip, el('div', { class: 'crop-scrub__row' }, [time, el('span', { text: 'Move through the clip to check the crop' })])]);
    }

    const words = kind === 'video'
      ? 'Drag the frame over the part people should see. Drag a corner or use the slider to zoom in.'
      : 'Original keeps the whole picture, and the app fits it on every screen. To cut it, drag the frame over the part to keep; drag a corner or use the slider to zoom in.';
    const screen = el('div', { class: 'crop dark-island', role: 'dialog', 'aria-modal': 'true', 'aria-label': kind === 'video' ? 'Crop video' : 'Crop photo', tabindex: '-1' }, [
      el('div', { class: 'crop-panel' }, [
        el('header', { class: 'crop-bar' }, [cancel, el('span', { class: 'crop-bar__title', text: kind === 'video' ? 'Crop video' : 'Crop photo' }), done]),
        el('div', { class: 'crop-body' }, [
          el('div', { class: 'crop-main' }, [
            stage,
            el('p', { class: 'crop-words', text: words }),
            el('div', { class: 'crop-shapes', role: 'group', 'aria-label': 'Shape' }, chips),
            el('div', { class: 'crop-zoom' }, [el('span', { class: 'crop-zoom__label', text: 'Zoom' }), slider, zoomText]),
            ...(scrub ? [scrub] : []),
            el('div', { class: 'crop-foot' }, [reset, el('span', { class: 'crop-foot__note', text: note })]),
          ]),
          el('aside', { class: 'crop-side' }, [
            el('span', { class: 'crop-side__label', text: 'How it will look' }),
            el('div', { class: 'crop-previews' }, previews.map((preview) => preview.node)),
            el('p', { class: 'crop-side__note', text: kind === 'video' ? 'The frame you choose is the part of the video people see everywhere in the app.' : 'Arrow keys move the frame. The mouse wheel zooms.' }),
          ]),
        ]),
      ]),
    ]);
    if (kind === 'video') screen.classList.add('crop--video');

    const onKey = (event) => {
      const step = event.shiftKey ? 0.05 : 0.01;
      if (event.key === 'Escape') finish(null);
      else if (event.key === 'ArrowLeft') { state.cx -= step; draw(); }
      else if (event.key === 'ArrowRight') { state.cx += step; draw(); }
      else if (event.key === 'ArrowUp') { state.cy -= step; draw(); }
      else if (event.key === 'ArrowDown') { state.cy += step; draw(); }
      else return;
      // The page behind must not scroll, and a slider must not also move.
      if (event.target !== slider && !event.target.classList?.contains('crop-scrub__slider')) event.preventDefault();
    };
    const onResize = () => { fit(); draw(); };

    function finish(crop) {
      window.removeEventListener('resize', onResize);
      screen.removeEventListener('keydown', onKey);
      if (kind === 'video') media.node.pause();
      screen.remove();
      document.body.classList.remove('is-cropping');
      // The photo's address is still needed to cut it; the caller's file stays.
      URL.revokeObjectURL(url);
      resolve(crop && !isWhole(crop) ? crop : null);
    }
    cancel.addEventListener('click', () => finish(null));
    done.addEventListener('click', () => finish(cropFor(state, media.width, media.height)));
    screen.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    document.body.classList.add('is-cropping');
    document.body.append(screen);
    fit();
    draw();
    done.focus();
  });
}

/**
 * Cut a photo to its crop, at most 1600 px on the long side, as a JPEG file.
 * Falls back to the original when the browser cannot read the photo.
 */
export async function cutPhoto(file, crop) {
  if (!crop) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const size = cutSize(bitmap.width, bitmap.height, crop, PHOTO_LONG_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext('2d').drawImage(bitmap, crop.x * bitmap.width, crop.y * bitmap.height, crop.w * bitmap.width, crop.h * bitmap.height, 0, 0, size.width, size.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
