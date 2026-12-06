// Makes a chosen video smaller before it is uploaded, in the browser, and
// turns .mov files into .mp4. A phone films 10 to 40 MB for a short clip;
// people watching on mobile data need 1 to 3 MB (media review, 6 Dec 2026).
//
// How: the video is played once into a smaller picture, which is recorded
// again at a lower data rate. That takes as long as the clip (30 seconds at
// most). If the browser cannot do it, or anything goes wrong, the original
// file is uploaded as before: shrinking never blocks an upload.

/** An MP4 this small is uploaded as it is. */
export const SMALL_ENOUGH_BYTES = 3 * 1024 * 1024;
/** The longer side of the smaller picture, in pixels. */
export const LONG_SIDE = 960;
/** Data rates of the new recording, in bits per second. About 2.9 MB for 30 seconds. */
export const VIDEO_BITS = 700_000;
export const AUDIO_BITS = 64_000;

/** Whether a file is worth making smaller: anything that is not already a small MP4. */
export function needsShrinking(file) {
  return !(file.type === 'video/mp4' && file.size <= SMALL_ENOUGH_BYTES);
}

/** The picture size to record at: the same shape, the longer side at most LONG_SIDE, never enlarged, even numbers. */
export function targetSize(width, height, longSide = LONG_SIDE) {
  const scale = Math.min(1, longSide / Math.max(width, height));
  const even = (value) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * The only recordings we keep: MP4 holding H.264 video and AAC sound, which
 * every phone and browser plays. A bare "video/mp4" is not asked for, because
 * some browsers then fill the MP4 with VP9 and Opus, which iPhones cannot play.
 * A browser that can record none of these uploads the original file.
 */
export const KINDS = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
];

/**
 * The kind of file this browser can record, or null when it can record none we keep.
 * @param {(kind: string) => boolean} supports
 * @param {string[]} [kinds] the kinds to try, in order
 * @returns {{ recorder: string, type: string, ending: string } | null}
 */
export function recordingKind(supports, kinds = KINDS) {
  const recorder = kinds.find((kind) => { try { return supports(kind); } catch { return false; } });
  if (!recorder) return null;
  const type = recorder.split(';')[0];
  return { recorder, type, ending: type === 'video/mp4' ? 'mp4' : 'webm' };
}

/** "holiday.MOV" recorded as mp4 becomes "holiday.mp4". */
export function renamed(name, ending) {
  const stem = String(name || 'clip').replace(/\.[^.]*$/, '') || 'clip';
  return `${stem}.${ending}`;
}

/** The longest we wait for a recording of this many seconds before giving up and keeping the original. */
export function patienceMs(seconds) {
  return Math.round((Math.max(1, seconds) * 1.5 + 10) * 1000);
}

function once(target, name) {
  return new Promise((resolve) => target.addEventListener(name, resolve, { once: true }));
}

async function record(file, kind, onProgress) {
  const address = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.src = address;
  let sound = null;
  try {
    if (video.readyState < 1) await Promise.race([once(video, 'loadedmetadata'), once(video, 'error').then(() => { throw new Error('unreadable'); })]);
    if (!video.videoWidth || !Number.isFinite(video.duration)) throw new Error('unreadable');
    const { width, height } = targetSize(video.videoWidth, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext('2d');
    const stream = canvas.captureStream(30);

    // The clip's own sound goes into the recording, not out of the speakers.
    const Sound = window.AudioContext ?? window.webkitAudioContext;
    sound = new Sound();
    const out = sound.createMediaStreamDestination();
    sound.createMediaElementSource(video).connect(out);
    if (sound.state === 'suspended') await sound.resume();
    for (const track of out.stream.getAudioTracks()) stream.addTrack(track);

    const recorder = new MediaRecorder(stream, { mimeType: kind.recorder, videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: AUDIO_BITS });
    const parts = [];
    recorder.addEventListener('dataavailable', (event) => { if (event.data.size > 0) parts.push(event.data); });
    const stopped = once(recorder, 'stop');

    let drawing = true;
    const draw = () => {
      if (!drawing) return;
      pen.drawImage(video, 0, 0, width, height);
      onProgress(Math.min(1, video.currentTime / video.duration));
      if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(draw);
      else setTimeout(draw, 33);
    };

    recorder.start(1000);
    await video.play();
    draw();
    const finished = await Promise.race([
      once(video, 'ended').then(() => true),
      once(video, 'error').then(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), patienceMs(video.duration))),
    ]);
    drawing = false;
    recorder.stop();
    await stopped;
    if (!finished || parts.length === 0) throw new Error('unfinished');
    return new File(parts, renamed(file.name, kind.ending), { type: kind.type });
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(address);
    sound?.close().catch(() => {});
  }
}

/**
 * The file to upload: a smaller copy when one could be made, else the original.
 * @param {File} file
 * @param {(share: number) => void} [onProgress] called with 0 to 1 while the copy is made
 * @param {string[]} [kinds] recording kinds to try (tests only; the app uses KINDS)
 * @returns {Promise<{ file: File, shrunk: boolean }>}
 */
export async function smallerClip(file, onProgress = () => {}, kinds = KINDS) {
  if (!needsShrinking(file)) return { file, shrunk: false };
  if (typeof MediaRecorder !== 'function' || typeof HTMLCanvasElement?.prototype.captureStream !== 'function') return { file, shrunk: false };
  const kind = recordingKind((name) => MediaRecorder.isTypeSupported(name), kinds);
  if (!kind) return { file, shrunk: false };
  try {
    const small = await record(file, kind, onProgress);
    // Keep the copy only when it is really smaller.
    return small.size > 0 && small.size < file.size ? { file: small, shrunk: true } : { file, shrunk: false };
  } catch {
    return { file, shrunk: false };
  }
}

/** "33.4 MB", "2.1 MB", "640 KB". */
export function sizeWords(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
