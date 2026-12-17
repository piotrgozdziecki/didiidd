import type { AspectRatioMode } from '../types/project';

export interface ProbedMediaMeta {
  duration: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
  fps: number;
  hasAudio: boolean;
  thumbnailUrl: string;
}

function classifyDimensions(width: number, height: number): {
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
} {
  const ratio = width / Math.max(1, height);
  if (Math.abs(ratio - 1) < 0.12) {
    return { aspectRatio: '1:1', orientation: 'square' };
  }
  if (height > width) {
    return { aspectRatio: '9:16', orientation: 'portrait' };
  }
  if (Math.abs(ratio - 4 / 3) < 0.15) {
    return { aspectRatio: '4:3', orientation: 'landscape' };
  }
  return { aspectRatio: '16:9', orientation: 'landscape' };
}

export async function probeImageMetadata(file: File, objectUrl: string): Promise<ProbedMediaMeta> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1920;
      const height = img.naturalHeight || 1080;
      const { aspectRatio, orientation } = classifyDimensions(width, height);

      let thumbnailUrl = objectUrl;
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 320 / Math.max(width, height));
        canvas.width = Math.max(64, Math.round(width * scale));
        canvas.height = Math.max(64, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          thumbnailUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
      } catch {}

      resolve({
        duration: 4.5,
        width,
        height,
        aspectRatio,
        orientation,
        fps: 30,
        hasAudio: false,
        thumbnailUrl
      });
    };
    img.onerror = () => {
      resolve({
        duration: 4.5,
        width: 1920,
        height: 1080,
        aspectRatio: '16:9',
        orientation: 'landscape',
        fps: 30,
        hasAudio: false,
        thumbnailUrl: objectUrl
      });
    };
    img.src = objectUrl;
  });
}

export async function probeVideoMetadata(_file: File, objectUrl: string): Promise<ProbedMediaMeta> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (meta: ProbedMediaMeta) => {
      if (settled) return;
      settled = true;
      video.onloadedmetadata = null;
      video.ondurationchange = null;
      video.onseeked = null;
      video.onerror = null;
      video.src = '';
      resolve(meta);
    };

    const masterTimeout = setTimeout(() => {
      const safeDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 100) / 100
          : 10;
      const w = video.videoWidth || 1920;
      const h = video.videoHeight || 1080;
      const { aspectRatio, orientation } = classifyDimensions(w, h);
      finish({
        duration: safeDur,
        width: w,
        height: h,
        aspectRatio,
        orientation,
        fps: 30,
        hasAudio: true,
        thumbnailUrl: ''
      });
    }, 15000);

    const captureThumbAndFinish = (duration: number, width: number, height: number) => {
      const { aspectRatio, orientation } = classifyDimensions(width, height);
      const anyVideo = video as HTMLVideoElement & {
        mozHasAudio?: boolean;
        webkitAudioDecodedByteCount?: number;
        audioTracks?: { length: number };
      };
      const hasAudio =
        typeof anyVideo.mozHasAudio === 'boolean'
          ? anyVideo.mozHasAudio
          : typeof anyVideo.audioTracks?.length === 'number'
          ? anyVideo.audioTracks.length > 0
          : true;

      let thumbSettled = false;
      const finishNow = (thumb: string) => {
        if (thumbSettled) return;
        thumbSettled = true;
        clearTimeout(masterTimeout);
        finish({
          duration,
          width,
          height,
          aspectRatio,
          orientation,
          fps: 30,
          hasAudio,
          thumbnailUrl: thumb
        });
      };

      const thumbTimer = setTimeout(() => finishNow(''), 2200);
      const seekTarget = Math.min(0.6, Math.max(0.05, duration * 0.15));

      video.onseeked = () => {
        clearTimeout(thumbTimer);
        let thumbnailUrl = '';
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 360 / Math.max(width, height));
          canvas.width = Math.max(64, Math.round(width * scale));
          canvas.height = Math.max(64, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumbnailUrl = canvas.toDataURL('image/jpeg', 0.78);
          }
        } catch {}
        finishNow(thumbnailUrl);
      };

      try {
        video.currentTime = seekTarget;
      } catch {
        clearTimeout(thumbTimer);
        finishNow('');
      }
    };

    const readResolvedMeta = () => {
      const rawDur = video.duration;
      if (!Number.isFinite(rawDur) || rawDur <= 0) return;
      const duration = Math.round(rawDur * 100) / 100;
      const width = video.videoWidth || 1920;
      const height = video.videoHeight || 1080;
      captureThumbAndFinish(duration, width, height);
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        readResolvedMeta();
      } else {
        // Handle WebM / Chrome streams reporting Infinity duration initially
        video.ondurationchange = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            video.ondurationchange = null;
            readResolvedMeta();
          }
        };
        try {
          video.currentTime = 1e9;
        } catch {
          captureThumbAndFinish(10, video.videoWidth || 1920, video.videoHeight || 1080);
        }
      }
    };

    video.onerror = () => {
      clearTimeout(masterTimeout);
      finish({
        duration: 10,
        width: 1920,
        height: 1080,
        aspectRatio: '16:9',
        orientation: 'landscape',
        fps: 30,
        hasAudio: true,
        thumbnailUrl: ''
      });
    };

    video.src = objectUrl;
  });
}

export async function probeAudioDuration(objectUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const timeout = setTimeout(() => resolve(18), 3000);
    audio.onloadedmetadata = () => {
      clearTimeout(timeout);
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 10) / 10 : 18;
      resolve(dur);
    };
    audio.onerror = () => {
      clearTimeout(timeout);
      resolve(18);
    };
    audio.src = objectUrl;
  });
}

/**
 * Generates a real playable studio soundtrack WAV blob procedurally using pure PCM synthesis
 * so users can test background audio mixing, volume ducking, and Beat-Sync immediately without external audio URLs.
 */
export interface BuiltInMusicPreset {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  durationSec: number;
  chords: number[][];
  pulseStrength: number;
}

export const BUILTIN_MUSIC_PRESETS: BuiltInMusicPreset[] = [
  {
    id: 'alpine_ambient',
    name: 'Poranek w Dolinie (Ambient)',
    genre: 'Kinowy Ambient',
    bpm: 92,
    durationSec: 20,
    chords: [
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
      [164.81, 246.94, 329.63, 392.0]
    ],
    pulseStrength: 0.18
  },
  {
    id: 'horizon_pulse',
    name: 'Horyzont 120 BPM (Podróż)',
    genre: 'Elektroniczny Rytm',
    bpm: 120,
    durationSec: 20,
    chords: [
      [196.0, 246.94, 293.66, 440.0],
      [146.83, 220.0, 293.66, 369.99],
      [164.81, 246.94, 329.63, 392.0],
      [130.81, 196.0, 261.63, 329.63]
    ],
    pulseStrength: 0.42
  },
  {
    id: 'reels_energy',
    name: 'Dynamika Reels (128 BPM)',
    genre: 'Nowoczesny Beat',
    bpm: 128,
    durationSec: 16,
    chords: [
      [261.63, 329.63, 392.0, 523.25],
      [220.0, 261.63, 329.63, 440.0],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0]
    ],
    pulseStrength: 0.55
  }
];

export function synthesizeStudioTrackWav(preset: BuiltInMusicPreset): Blob {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * preset.durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const beatSec = 60 / preset.bpm;
  const chordLenSec = beatSec * 4;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordLenSec) % preset.chords.length;
    const chord = preset.chords[chordIdx];

    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      sample += Math.sin(2 * Math.PI * freq * t) * 0.14;
      sample += Math.sin(2 * Math.PI * freq * 2 * t) * 0.03;
    }

    const beatPhase = (t % beatSec) / beatSec;
    const kickEnv = Math.exp(-beatPhase * 12);
    const kick = Math.sin(2 * Math.PI * (55 + 75 * kickEnv) * t) * kickEnv * preset.pulseStrength;

    const padEnv = 0.72 + 0.28 * Math.sin(2 * Math.PI * (t / (beatSec * 2)));
    const fadeIn = Math.min(1, t / 1.2);
    const fadeOut = Math.min(1, (preset.durationSec - t) / 1.5);

    const mixed = (sample * padEnv + kick) * fadeIn * fadeOut;
    const clamped = Math.max(-0.95, Math.min(0.95, mixed));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
