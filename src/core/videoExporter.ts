import type { ExportQuality, ExportResolution, ProjectState } from '../types/project';
import {
  computeColorFilterCss,
  computeTransitionVisual,
  getResolutionDimensions,
  getTotalTimelineDuration
} from './timelineEngine';

export interface RenderExportOptions {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  includeSubtitles: boolean;
  includeLetterbox: boolean;
  onProgress: (pct: number, statusLabel: string) => void;
  signal?: AbortSignal;
}

export interface RenderExportResult {
  blob: Blob;
  blobUrl: string;
  mimeType: string;
  fileExtension: string;
  durationSec: number;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const timeout = setTimeout(() => resolve(null), 5000);
    video.onloadeddata = () => {
      clearTimeout(timeout);
      resolve(video);
    };
    video.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
    video.src = src;
  });
}

function pickSupportedMimeType(withAudio: boolean): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  const candidates = withAudio
    ? [
        { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' }
      ]
    : [
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' }
      ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

/**
 * Renders the project's timeline onto an offscreen canvas with transitions, color grading,
 * subtle Ken Burns motion on photos, title/outro cards, subtitles, letterbox bars, and
 * WebAudio mixed music/voiceover tracks (with automatic ducking) into a downloadable video file.
 */
export async function renderProjectToVideo(
  project: ProjectState,
  options: RenderExportOptions
): Promise<RenderExportResult> {
  const sortedItems = [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart);
  const totalDuration = getTotalTimelineDuration(sortedItems);

  if (sortedItems.length === 0 || totalDuration <= 0) {
    throw new Error('Oś czasu jest pusta. Dodaj przynajmniej jedno ujęcie przed eksportem.');
  }

  options.onProgress(4, 'Przygotowywanie materiałów źródłowych...');

  const rawDims = getResolutionDimensions(options.resolution, project.settings.aspectRatio);
  const maxDim = options.resolution === '4k' ? 1920 : options.resolution === '720p' ? 960 : 1280;
  const scaleFactor = Math.min(1, maxDim / Math.max(rawDims.width, rawDims.height));
  const width = Math.max(360, Math.round((rawDims.width * scaleFactor) / 2) * 2);
  const height = Math.max(360, Math.round((rawDims.height * scaleFactor) / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Nie można zainicjalizować kontekstu Canvas 2D.');

  const clipMap = new Map(project.mediaLibrary.map((c) => [c.id, c]));
  const imageCache = new Map<string, HTMLImageElement>();
  const videoCache = new Map<string, HTMLVideoElement>();

  for (const item of sortedItems) {
    const clip = clipMap.get(item.clipId);
    if (!clip) continue;
    const src = clip.objectUrl || clip.thumbnailUrl;
    if (!src) continue;
    if (clip.type === 'image' && !imageCache.has(clip.id)) {
      const img = await loadImage(src);
      if (img) imageCache.set(clip.id, img);
    } else if (clip.type === 'video' && !videoCache.has(clip.id)) {
      const vid = await loadVideo(src);
      if (vid) videoCache.set(clip.id, vid);
    }
  }

  if (options.signal?.aborted) {
    throw new Error('Eksport został anulowany.');
  }

  // Prepare mixed audio track if unmuted audio tracks exist
  const activeAudioTracks = project.audioTracks.filter((t) => !t.muted && t.objectUrl);
  let audioCtx: AudioContext | null = null;
  const audioSources: AudioBufferSourceNode[] = [];
  const combinedTracks: MediaStreamTrack[] = [];

  const renderFps = Math.min(30, options.fps);
  const manualStream = canvas.captureStream(0);
  const manualTrack = manualStream.getVideoTracks()[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;
  const supportsManualFrame = typeof manualTrack?.requestFrame === 'function';
  const videoStream = supportsManualFrame ? manualStream : canvas.captureStream(renderFps);
  if (!supportsManualFrame) {
    manualStream.getTracks().forEach((tr) => tr.stop());
  }
  const activeVideoTrack = videoStream.getVideoTracks()[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;
  videoStream.getVideoTracks().forEach((tr) => combinedTracks.push(tr));

  let hasMixedAudio = false;
  if (activeAudioTracks.length > 0 && typeof AudioContext !== 'undefined') {
    try {
      options.onProgress(8, 'Miksowanie ścieżek dźwiękowych...');
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      const masterGain = audioCtx.createGain();
      masterGain.gain.value = Math.max(0, Math.min(1.5, project.settings.masterVolume ?? 0.9));
      masterGain.connect(dest);

      const voiceovers = activeAudioTracks.filter((t) => t.trackType === 'voiceover');
      const baseStartTime = audioCtx.currentTime + 0.08;

      for (const track of activeAudioTracks) {
        try {
          const resp = await fetch(track.objectUrl);
          const arrBuf = await resp.arrayBuffer();
          const audioBuf = await audioCtx.decodeAudioData(arrBuf);
          const srcNode = audioCtx.createBufferSource();
          srcNode.buffer = audioBuf;

          const trackGain = audioCtx.createGain();
          const baseVol = Math.max(0, Math.min(1.5, track.volume ?? 0.85));
          const startAt = baseStartTime + Math.max(0, track.timelineStart);
          const trackPlayDur = Math.min(
            Math.max(0.1, track.duration),
            Math.max(0.1, totalDuration - track.timelineStart)
          );

          if (trackPlayDur <= 0.05) continue;

          trackGain.gain.setValueAtTime(baseVol, startAt);

          // Apply smooth fade-in and fade-out
          if (track.fadeIn > 0.05) {
            trackGain.gain.setValueAtTime(0.001, startAt);
            trackGain.gain.linearRampToValueAtTime(
              baseVol,
              startAt + Math.min(track.fadeIn, trackPlayDur * 0.4)
            );
          }
          if (track.fadeOut > 0.05 && trackPlayDur > track.fadeOut) {
            const fadeStart = startAt + trackPlayDur - track.fadeOut;
            trackGain.gain.setValueAtTime(baseVol, fadeStart);
            trackGain.gain.linearRampToValueAtTime(0.001, startAt + trackPlayDur);
          }

          // Automatic music ducking during voiceovers
          if (project.settings.audioDucking && track.trackType === 'music' && voiceovers.length > 0) {
            const duckVol = baseVol * Math.max(0.2, 1 - project.settings.duckingIntensity / 120);
            for (const vo of voiceovers) {
              const voStart = baseStartTime + vo.timelineStart;
              const voEnd = voStart + vo.duration;
              trackGain.gain.setValueAtTime(baseVol, Math.max(startAt, voStart - 0.15));
              trackGain.gain.linearRampToValueAtTime(duckVol, voStart + 0.15);
              trackGain.gain.setValueAtTime(duckVol, Math.max(voStart + 0.15, voEnd - 0.15));
              trackGain.gain.linearRampToValueAtTime(baseVol, voEnd + 0.2);
            }
          }

          srcNode.connect(trackGain);
          trackGain.connect(masterGain);
          srcNode.start(startAt, 0, trackPlayDur);
          audioSources.push(srcNode);
          hasMixedAudio = true;
        } catch {
          // Skip unreadable individual audio track without breaking export
        }
      }

      if (hasMixedAudio) {
        dest.stream.getAudioTracks().forEach((tr) => combinedTracks.push(tr));
      } else {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    } catch {
      if (audioCtx) await audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  const finalStream = new MediaStream(combinedTracks);
  const { mimeType, ext } = pickSupportedMimeType(hasMixedAudio);
  const bitrateMap: Record<ExportQuality, number> = {
    standard: 3_500_000,
    high: 6_500_000,
    maximum: 10_000_000
  };

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(finalStream, {
    mimeType: MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined,
    videoBitsPerSecond: bitrateMap[options.quality],
    ...(hasMixedAudio ? { audioBitsPerSecond: 128_000 } : {})
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.onerror = () => {
      reject(new Error('Błąd kodera wideo podczas zapisu strumienia.'));
    };
  });

  const drawFrameAt = async (t: number) => {
    ctx.save();
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 0, width, height);

    const activeItem =
      sortedItems.find((i) => t >= i.timelineStart && t < i.timelineStart + i.duration) ||
      sortedItems[sortedItems.length - 1];
    const clip = activeItem ? clipMap.get(activeItem.clipId) : undefined;

    if (activeItem && clip) {
      const itemOffset = Math.max(0, t - activeItem.timelineStart);
      const itemProgress = Math.min(1, itemOffset / Math.max(0.1, activeItem.duration));
      const filterCss = computeColorFilterCss(project.settings.colorGrade, activeItem.colorAdjustments);

      let sourceEl: HTMLImageElement | HTMLVideoElement | undefined;
      let srcW = width;
      let srcH = height;

      if (clip.type === 'image') {
        const img = imageCache.get(clip.id);
        if (img) {
          sourceEl = img;
          srcW = img.naturalWidth || width;
          srcH = img.naturalHeight || height;
        }
      } else if (clip.type === 'video') {
        const vid = videoCache.get(clip.id);
        if (vid) {
          const targetSourceTime = activeItem.sourceStart + itemOffset * (activeItem.speed || 1);
          if (Math.abs(vid.currentTime - targetSourceTime) > 0.09 && Number.isFinite(targetSourceTime)) {
            await new Promise<void>((res) => {
              const done = () => res();
              vid.addEventListener('seeked', done, { once: true });
              try {
                vid.currentTime = Math.min(vid.duration || targetSourceTime, targetSourceTime);
              } catch {
                res();
              }
              setTimeout(done, 100);
            });
          }
          sourceEl = vid;
          srcW = vid.videoWidth || width;
          srcH = vid.videoHeight || height;
        }
      }

      if (sourceEl) {
        const fitMode = activeItem.fitMode || project.settings.fitMode;

        if (fitMode === 'blur') {
          ctx.save();
          ctx.filter = 'blur(26px) brightness(0.55)';
          const coverScale = Math.max(width / srcW, height / srcH) * 1.15;
          const bw = srcW * coverScale;
          const bh = srcH * coverScale;
          ctx.drawImage(sourceEl, (width - bw) / 2, (height - bh) / 2, bw, bh);
          ctx.restore();
        }

        ctx.save();
        ctx.filter = filterCss;
        ctx.translate(width / 2, height / 2);
        if (activeItem.rotation) {
          ctx.rotate((activeItem.rotation * Math.PI) / 180);
        }

        const kenBurns = clip.type === 'image' ? 1 + itemProgress * 0.045 : 1;
        const userScale = (activeItem.scale || 1) * kenBurns;

        const baseScale =
          fitMode === 'fill'
            ? Math.max(width / srcW, height / srcH)
            : Math.min(width / srcW, height / srcH);
        const dw = srcW * baseScale * userScale;
        const dh = srcH * baseScale * userScale;
        ctx.drawImage(sourceEl, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }

      if (project.settings.colorGrade.vignette > 0) {
        const vAlpha = (project.settings.colorGrade.vignette / 100) * 0.78;
        const grad = ctx.createRadialGradient(
          width / 2,
          height / 2,
          Math.min(width, height) * 0.28,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.72
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${vAlpha.toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      const trans = computeTransitionVisual(activeItem, t);
      if (trans.overlayColor) {
        ctx.fillStyle = trans.overlayColor.startsWith('radial') ? 'rgba(251,191,36,0.35)' : trans.overlayColor;
        ctx.fillRect(0, 0, width, height);
      }

      if (activeItem.titleCard?.enabled && itemOffset < activeItem.titleCard.duration) {
        ctx.fillStyle = activeItem.titleCard.backgroundColor || 'rgba(11,12,15,0.42)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(height * 0.058)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(activeItem.titleCard.text, width / 2, height * 0.48);
        if (activeItem.titleCard.subtitle) {
          ctx.fillStyle = '#2dd4bf';
          ctx.font = `500 ${Math.round(height * 0.026)}px "DM Sans", sans-serif`;
          ctx.fillText(activeItem.titleCard.subtitle, width / 2, height * 0.55);
        }
      }

      if (
        activeItem.outroCard?.enabled &&
        itemOffset >= Math.max(0, activeItem.duration - activeItem.outroCard.duration)
      ) {
        ctx.fillStyle = activeItem.outroCard.backgroundColor || 'rgba(11,12,15,0.68)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(height * 0.055)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(activeItem.outroCard.text, width / 2, height * 0.48);
        if (activeItem.outroCard.subtitle) {
          ctx.fillStyle = '#2dd4bf';
          ctx.font = `500 ${Math.round(height * 0.025)}px "DM Sans", sans-serif`;
          ctx.fillText(activeItem.outroCard.subtitle, width / 2, height * 0.55);
        }
      }
    }

    if (options.includeSubtitles) {
      const activeSubs = project.textLayers.filter(
        (tl) => t >= tl.timelineStart && t < tl.timelineStart + tl.duration
      );
      for (const sub of activeSubs) {
        const fontPx = Math.round(height * 0.032);
        ctx.font = `600 ${fontPx}px "DM Sans", sans-serif`;
        ctx.textAlign = 'center';
        const metrics = ctx.measureText(sub.text);
        const padX = Math.round(fontPx * 0.7);
        const padY = Math.round(fontPx * 0.42);
        const boxW = Math.min(width * 0.88, metrics.width + padX * 2);
        const boxH = fontPx + padY * 2;
        const cy = Math.round(height * sub.positionY);

        ctx.fillStyle = sub.backgroundColor || 'rgba(11, 12, 15, 0.76)';
        ctx.beginPath();
        ctx.roundRect((width - boxW) / 2, cy - boxH / 2, boxW, boxH, 8);
        ctx.fill();

        ctx.fillStyle = sub.color || '#ffffff';
        ctx.fillText(sub.text, width / 2, cy + fontPx * 0.34, width * 0.84);
      }
    }

    if (options.includeLetterbox && project.settings.letterbox !== 'none') {
      const barRatio = project.settings.letterbox === '2.39:1' ? 0.12 : 0.06;
      const barH = Math.round(height * barRatio);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    }

    if (project.settings.watermarkText?.trim()) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(height * 0.022)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(project.settings.watermarkText.trim(), width - 24, 34);
    }

    ctx.restore();
  };

  try {
    // Draw frame 0 before starting MediaRecorder so first frame is crisp immediately
    await drawFrameAt(0);
    recorder.start(250);
    activeVideoTrack?.requestFrame?.();
    options.onProgress(12, 'Renderowanie wideo...');

    const frameIntervalMs = 1000 / renderFps;
    const renderStartWall = performance.now();

    while (true) {
      if (options.signal?.aborted) {
        if (recorder.state === 'recording') recorder.stop();
        throw new Error('Eksport został anulowany.');
      }

      const elapsedSec = (performance.now() - renderStartWall) / 1000;
      const simTime = Math.min(totalDuration, elapsedSec);

      await drawFrameAt(simTime);
      activeVideoTrack?.requestFrame?.();

      const pct = Math.min(96, Math.round(12 + (simTime / totalDuration) * 84));
      options.onProgress(
        pct,
        `Renderowanie ${simTime.toFixed(1)}s / ${totalDuration.toFixed(1)}s`
      );

      if (elapsedSec >= totalDuration) break;
      await new Promise((r) => setTimeout(r, Math.min(frameIntervalMs, (totalDuration - elapsedSec) * 1000 + 8)));
    }

    await new Promise((r) => setTimeout(r, Math.max(40, frameIntervalMs)));
    options.onProgress(98, 'Finalizacja pliku wideo...');
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // requestData is optional across implementations
      }
      recorder.stop();
    }
    const blob = await stopPromise;
    const blobUrl = URL.createObjectURL(blob);
    options.onProgress(100, 'Eksport zakończony pomyślnie');

    return {
      blob,
      blobUrl,
      mimeType,
      fileExtension: ext,
      durationSec: totalDuration,
      width,
      height
    };
  } finally {
    audioSources.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    combinedTracks.forEach((t) => t.stop());
  }
}
