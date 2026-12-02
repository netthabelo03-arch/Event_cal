// The short video a person shares outside plusespot, with sound.
//
// A song with its own audio file keeps its music apart from its video: the
// video is a silent picture that loops while the music plays. To share it with
// sound, the browser plays the picture and the start of the song together for
// the clip's length (at most 30 seconds) and records them into one video file.
// This takes as long as the clip; nothing is uploaded, and the person hears
// nothing while it records.
//
// Start it straight from a tap: phones only let sound start after a tap.

export const SHARE_MAX_SECONDS = 30;

/** The video formats to try, best for sharing first (MP4 works everywhere; WebM is the fallback). */
export const RECORD_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

/** The first format this browser can record, or null if it cannot record video with sound. */
export function recordType(supports = (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
  return RECORD_TYPES.find((type) => supports(type)) ?? null;
}

/** How long the shared video is: the clip's length, at most 30 seconds. */
export function shareSeconds(clipSeconds, audioSeconds) {
  const clip = Number(clipSeconds) > 0 ? Number(clipSeconds) : SHARE_MAX_SECONDS;
  const audio = Number(audioSeconds) > 0 ? Number(audioSeconds) : SHARE_MAX_SECONDS;
  return Math.max(1, Math.min(SHARE_MAX_SECONDS, clip, audio));
}

function waitFor(media, event) {
  return new Promise((resolve, reject) => {
    media.addEventListener(event, resolve, { once: true });
    media.addEventListener('error', () => reject(new Error('media_failed')), { once: true });
  });
}

/**
 * Record the video's picture with the song's sound.
 * Call it from a tap. Resolves to { blob, type }.
 * @param {{ videoSrc: string, audioSrc: string, seconds: number, onProgress?: (left: number) => void }} options
 */
export function recordClipWithSound({ videoSrc, audioSrc, seconds, onProgress = () => {} }) {
  const type = recordType();
  if (!type || typeof AudioContext === 'undefined') return Promise.reject(new Error('cannot_record'));

  // Everything that needs the tap starts now, before anything is awaited.
  const sound = new AudioContext();
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.src = videoSrc;
  const audio = new Audio();
  audio.crossOrigin = 'anonymous';
  audio.src = audioSrc;
  const out = sound.createMediaStreamDestination();
  sound.createMediaElementSource(audio).connect(out); // to the recording only, not the speakers
  const started = Promise.all([video.play(), audio.play(), sound.resume()]);

  return (async () => {
    try {
      await Promise.all([started, video.readyState >= 1 ? null : waitFor(video, 'loadedmetadata')]);
      const width = video.videoWidth || 720;
      const height = video.videoHeight || 1280;
      const scale = Math.min(1, 1280 / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round((width * scale) / 2) * 2;
      canvas.height = Math.round((height * scale) / 2) * 2;
      const paint = canvas.getContext('2d');

      // Start both at the beginning together.
      video.currentTime = 0;
      audio.currentTime = 0;
      const stream = canvas.captureStream(30);
      for (const track of out.stream.getAudioTracks()) stream.addTrack(track);
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
      const chunks = [];
      recorder.addEventListener('dataavailable', (event) => { if (event.data.size > 0) chunks.push(event.data); });
      const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));

      let drawing = true;
      const draw = () => {
        if (!drawing) return;
        paint.drawImage(video, 0, 0, canvas.width, canvas.height);
        requestAnimationFrame(draw);
      };
      draw();
      recorder.start(1000);
      const startedAt = performance.now();
      await new Promise((resolve) => {
        const tick = setInterval(() => {
          const left = Math.max(0, Math.ceil(seconds - (performance.now() - startedAt) / 1000));
          onProgress(left);
          if (left <= 0) {
            clearInterval(tick);
            resolve();
          }
        }, 250);
      });
      recorder.stop();
      await stopped;
      drawing = false;
      return { blob: new Blob(chunks, { type: type.split(';')[0] }), type: type.split(';')[0] };
    } finally {
      video.pause();
      audio.pause();
      video.removeAttribute('src');
      audio.removeAttribute('src');
      sound.close().catch(() => {});
    }
  })();
}
