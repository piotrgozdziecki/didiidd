import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignTimelineToBpm,
  computeColorFilterCss,
  computeTimeRulerTicks,
  computeTransitionVisual,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_PROJECT_SETTINGS,
  editAudioTrackInTimeline,
  findTimelineItemAtTime,
  exportSubtitlesToSrt,
  findAudioSourceClip,
  getAudioTrackFadeGain,
  getResolutionDimensions,
  migrateProjectToLatest,
  parseSrtToTextLayers,
  rehydrateMediaRefs,
  removeMediaClipsFromProject,
  reorderTimelineItems,
  resequenceTimelineItems,
  sanitizeProjectForStorage,
  slugifyFileName,
  splitTimelineItemAtTime,
  switchProjectSequence,
  trimTimelineItemAtEdge,
  syncMediaUsage,
  wrapSubtitleLines
} from './timelineEngine';
import {
  createCanvasCaptureStream,
  getRenderFrameIntervalMs
} from './videoExporter';
import {
  DriveApiError,
  listDriveMediaFiles,
  listKapiDriveProjects,
  mapWithConcurrency,
  saveProjectToGoogleDrive
} from './googleDrive';
import {
  blobToBase64,
  buildSubtitleLayersFromTranscription,
  encodeMonoPcmToWavBlob
} from './audioExtractor';
import type { AudioTrackItem, MediaClip, ProjectState, TimelineItem } from '../types/project';

function makeItem(id: string, clipId: string, start: number, duration: number, speed = 1): TimelineItem {
  return {
    id,
    clipId,
    trackId: 'v1',
    sourceStart: 0,
    sourceEnd: duration * speed,
    timelineStart: start,
    duration,
    speed,
    volume: 1,
    muted: false,
    fitMode: 'fit',
    scale: 1,
    rotation: 0,
    transitionIn: 'cut',
    transitionOut: 'cut',
    transitionDuration: 0.5
  };
}

function makeClip(id: string, duration = 10, type: 'video' | 'image' = 'video'): MediaClip {
  return {
    id,
    name: `${id}.mp4`,
    type,
    duration,
    width: 1920,
    height: 1080,
    aspectRatio: '16:9',
    orientation: 'landscape',
    fps: 30,
    size: 1024,
    category: 'unassigned',
    status: 'unused',
    usageCount: 0,
    isFavorite: false,
    tags: [],
    thumbnailUrl: '',
    objectUrl: 'blob:http://localhost:3000/fake-url',
    hasAudio: type === 'video',
    createdAt: '2026-01-01T00:00:00.000Z'
  };
}

test('project migration adds an independent preview volume without changing export volume', () => {
  const migrated = migrateProjectToLatest({
    name: 'Legacy project',
    settings: { masterVolume: 0.55 },
    mediaLibrary: [],
    timelineItems: [],
    audioTracks: [],
    textLayers: [],
    sequences: []
  });
  assert.ok(migrated);
  assert.equal(migrated.settings.masterVolume, 0.55);
  assert.equal(migrated.settings.previewVolume, DEFAULT_PROJECT_SETTINGS.previewVolume);
  assert.equal(migrated.projectSchemaVersion, 3);
});

test('resequenceTimelineItems eliminates gaps and overlaps deterministically', () => {
  const items = [makeItem('a', 'c1', 0, 4), makeItem('b', 'c2', 12, 3.5), makeItem('c', 'c3', 13, 2)];
  const result = resequenceTimelineItems(items);
  assert.equal(result[0].timelineStart, 0);
  assert.equal(result[1].timelineStart, 4);
  assert.equal(result[2].timelineStart, 7.5);
});

test('findTimelineItemAtTime uses sorted starts and respects exclusive end boundaries', () => {
  const items = [makeItem('a', 'clip-a', 0, 2), makeItem('b', 'clip-b', 2, 3)];

  assert.equal(findTimelineItemAtTime(items, 0)?.id, 'a');
  assert.equal(findTimelineItemAtTime(items, 1.99)?.id, 'a');
  assert.equal(findTimelineItemAtTime(items, 2)?.id, 'b');
  assert.equal(findTimelineItemAtTime(items, 5), undefined);
  assert.equal(findTimelineItemAtTime(items, -1), undefined);
});

test('splitTimelineItemAtTime splits respecting playback speed and guards edge margins', () => {
  const items = [makeItem('a', 'c1', 0, 6, 2)];
  const tooClose = splitTimelineItemAtTime(items, 'a', 0.05);
  assert.equal(tooClose.didSplit, false);
  assert.equal(tooClose.items.length, 1);

  const split = splitTimelineItemAtTime(items, 'a', 2.5, () => 'a_part2');
  assert.equal(split.didSplit, true);
  assert.equal(split.items.length, 2);
  assert.equal(split.items[0].duration, 2.5);
  assert.equal(split.items[0].sourceEnd, 5); // 2.5s * 2x speed
  assert.equal(split.items[1].id, 'a_part2');
  assert.equal(split.items[1].sourceStart, 5);
  assert.equal(split.items[1].timelineStart, 2.5);
  assert.equal(split.items[1].duration, 3.5);
});

test('trimTimelineItemAtEdge respects speed, media bounds, and the minimum duration', () => {
  const clip = makeClip('clip', 10);
  const item = makeItem('item', clip.id, 0, 4, 2);

  assert.deepEqual(trimTimelineItemAtEdge(item, clip, 'start', 0.5), {
    sourceStart: 1,
    sourceEnd: 8,
    duration: 3.5
  });
  assert.deepEqual(trimTimelineItemAtEdge(item, clip, 'start', -1), {
    sourceStart: 0,
    sourceEnd: 8,
    duration: 4
  });
  assert.deepEqual(trimTimelineItemAtEdge(item, clip, 'end', 2), {
    sourceStart: 0,
    sourceEnd: 10,
    duration: 5
  });
  assert.deepEqual(trimTimelineItemAtEdge(item, clip, 'end', -10), {
    sourceStart: 0,
    sourceEnd: 0.4,
    duration: 0.2
  });

  const image = makeClip('still', 5, 'image');
  const imageItem = makeItem('still-item', image.id, 0, 4);
  assert.deepEqual(trimTimelineItemAtEdge(imageItem, image, 'end', 1), {
    sourceStart: 0,
    sourceEnd: 5,
    duration: 5
  });
  assert.deepEqual(trimTimelineItemAtEdge(imageItem, image, 'end', -10), {
    sourceStart: 0,
    sourceEnd: 0.2,
    duration: 0.2
  });
});

test('audio fade envelope is identical at preview/export boundaries and honors short clips', () => {
  const assertNear = (actual: number, expected: number) => {
    assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${actual} to be near ${expected}`);
  };
  const track: AudioTrackItem = {
    id: 'fade-audio',
    name: 'music.wav',
    trackType: 'music',
    objectUrl: '',
    duration: 10,
    timelineStart: 0,
    volume: 1,
    fadeIn: 2,
    fadeOut: 2,
    muted: false
  };

  assert.equal(getAudioTrackFadeGain(track, -0.1), 0);
  assert.equal(getAudioTrackFadeGain(track, 0), 0);
  assertNear(getAudioTrackFadeGain(track, 1), 0.5);
  assert.equal(getAudioTrackFadeGain(track, 5), 1);
  assertNear(getAudioTrackFadeGain(track, 9), 0.5);
  assert.equal(getAudioTrackFadeGain(track, 10), 0);

  const shortTrack = { ...track, duration: 1, fadeIn: 2, fadeOut: 2 };
  assertNear(getAudioTrackFadeGain(shortTrack, 0.2), 0.5);
  assert.equal(getAudioTrackFadeGain(shortTrack, 0.5), 1);
  assertNear(getAudioTrackFadeGain(shortTrack, 0.8), 0.5);
});

test('editAudioTrackInTimeline clamps movement and preserves source duration while trimming', () => {
  const track = {
    id: 'audio',
    name: 'music.wav',
    trackType: 'music' as const,
    objectUrl: '',
    duration: 8,
    sourceDuration: 12,
    timelineStart: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };

  assert.equal(editAudioTrackInTimeline(track, 'move', 8, 10).timelineStart, 2);
  assert.deepEqual(editAudioTrackInTimeline(track, 'trim', 8, 10), {
    timelineStart: 1,
    duration: 12,
    sourceDuration: 12
  });
  assert.deepEqual(editAudioTrackInTimeline(track, 'trim', -20, 10), {
    timelineStart: 1,
    duration: 0.2,
    sourceDuration: 12
  });
});

test('reorderTimelineItems moves clips and recalculates timelineStart', () => {
  const items = [makeItem('a', 'c1', 0, 3), makeItem('b', 'c2', 3, 5), makeItem('c', 'c3', 8, 2)];
  const reordered = reorderTimelineItems(items, 2, 0);
  assert.deepEqual(
    reordered.map((i) => i.id),
    ['c', 'a', 'b']
  );
  assert.deepEqual(
    reordered.map((i) => i.timelineStart),
    [0, 2, 5]
  );
});

test('sanitizeProjectForStorage strips blob URLs while rehydrateMediaRefs restores live handles for Undo', () => {
  const clip = makeClip('clip_1', 8);
  const project: ProjectState = {
    projectSchemaVersion: 2,
    id: 'p1',
    name: 'Test',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    settings: { ...DEFAULT_PROJECT_SETTINGS, watermarkText: 'Kapi' },
    mediaLibrary: [clip],
    timelineItems: [makeItem('ti_1', 'clip_1', 0, 8)],
    audioTracks: [
      {
        id: 'au_1',
        name: 'Track',
        trackType: 'music',
        objectUrl: 'blob:http://localhost:3000/music-1',
        duration: 15,
        timelineStart: 0,
        volume: 0.8,
        fadeIn: 1,
        fadeOut: 1,
        muted: false
      }
    ],
    textLayers: [],
    sequences: [],
    activeSequenceId: 'seq_1'
  };

  const sanitized = sanitizeProjectForStorage(project);
  assert.equal(sanitized.mediaLibrary[0].objectUrl, '');
  assert.equal(sanitized.audioTracks[0].objectUrl, '');
  assert.equal(sanitized.settings.watermarkText, 'Kapi');

  const liveMedia = new Map([['clip_1', { objectUrl: 'blob:http://localhost:3000/fake-url' }]]);
  const liveAudio = new Map([['au_1', { objectUrl: 'blob:http://localhost:3000/music-1' }]]);
  const restored = rehydrateMediaRefs(sanitized, liveMedia, liveAudio);
  assert.equal(restored.mediaLibrary[0].objectUrl, 'blob:http://localhost:3000/fake-url');
  assert.equal(restored.audioTracks[0].objectUrl, 'blob:http://localhost:3000/music-1');

  // Audio tracks that belong to an inactive sequence must also survive undo/redo.
  const sequenceOnlyTrack = {
    ...project.audioTracks[0],
    id: 'sequence-only-audio',
    objectUrl: ''
  };
  const sequenceSnapshot: ProjectState = {
    ...sanitized,
    audioTracks: [],
    sequences: [{
      id: 'seq_reels',
      name: 'Reels',
      aspectRatio: '9:16',
      targetResolution: 'vertical_1080p',
      targetFps: 60,
      timelineItems: [],
      audioTracks: [sequenceOnlyTrack],
      textLayers: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }]
  };
  const restoredSequence = rehydrateMediaRefs(
    sequenceSnapshot,
    liveMedia,
    new Map([['sequence-only-audio', { objectUrl: 'blob:http://localhost:3000/sequence-audio' }]])
  );
  assert.equal(
    restoredSequence.sequences[0].audioTracks[0].objectUrl,
    'blob:http://localhost:3000/sequence-audio'
  );
});

test('switchProjectSequence flushes active edits before switching and restores them on return', () => {
  const baseItem = makeItem('ti_1', 'c1', 0, 4);
  const editedItem = makeItem('ti_2', 'c1', 4, 3);
  const project: ProjectState = {
    projectSchemaVersion: 2,
    id: 'p1',
    name: 'MultiSeq',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    settings: { ...DEFAULT_PROJECT_SETTINGS, aspectRatio: '16:9' },
    mediaLibrary: [makeClip('c1', 10)],
    timelineItems: [baseItem, editedItem],
    audioTracks: [],
    textLayers: [],
    activeSequenceId: 'seq_master',
    sequences: [
      {
        id: 'seq_master',
        name: 'Master 16:9',
        aspectRatio: '16:9',
        targetResolution: '1080p',
        targetFps: 30,
        timelineItems: [baseItem],
        audioTracks: [],
        textLayers: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'seq_reels',
        name: 'Reels 9:16',
        aspectRatio: '9:16',
        targetResolution: 'vertical_1080p',
        targetFps: 60,
        timelineItems: [],
        audioTracks: [],
        textLayers: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ]
  };

  const onReels = switchProjectSequence(project, 'seq_reels');
  assert.equal(onReels.activeSequenceId, 'seq_reels');
  assert.equal(onReels.settings.aspectRatio, '9:16');
  assert.equal(onReels.timelineItems.length, 0);

  const backToMaster = switchProjectSequence(onReels, 'seq_master');
  assert.equal(backToMaster.timelineItems.length, 2);
  assert.equal(backToMaster.settings.aspectRatio, '16:9');
});

test('syncMediaUsage, alignTimelineToBpm, SRT roundtrip, color CSS & transitions work accurately', () => {
  const clips = [makeClip('c1', 12, 'video'), makeClip('c2', 5, 'image')];
  const items = [makeItem('i1', 'c1', 0, 6), makeItem('i2', 'c2', 6, 5)];
  const synced = syncMediaUsage(clips, items);
  assert.equal(synced[0].usageCount, 1);
  assert.equal(synced[0].status, 'used');

  const aligned = alignTimelineToBpm(items, new Map(clips.map((c) => [c.id, c])), 120, 4);
  assert.equal(aligned[0].duration, 2); // 4 beats at 120 BPM = 2.0s
  assert.equal(aligned[1].timelineStart, 2);
  assert.equal(aligned[1].duration, 2);

  const srt = exportSubtitlesToSrt([
    {
      id: 't1',
      text: 'Witaj w Kapi-Studio',
      style: 'cinematic',
      timelineStart: 1.5,
      duration: 3.25,
      positionY: 0.85,
      fontSize: 22,
      color: '#ffffff',
      backgroundColor: 'rgba(0,0,0,0.7)'
    }
  ]);
  assert.match(srt, /00:00:01,500 --> 00:00:04,750/);
  const parsed = parseSrtToTextLayers(srt);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].text, 'Witaj w Kapi-Studio');
  assert.equal(parsed[0].timelineStart, 1.5);

  const css = computeColorFilterCss({ ...DEFAULT_COLOR_ADJUSTMENTS, contrast: 120, warmth: 20 });
  assert.match(css, /contrast\(1\.20\)/);
  assert.match(css, /sepia\(/);

  const fadeItem: TimelineItem = { ...items[0], transitionIn: 'fade', transitionDuration: 1.0 };
  const visual = computeTransitionVisual(fadeItem, 0.2);
  assert.ok(visual.overlayColor?.startsWith('rgba(0, 0, 0,'));

  const ticks = computeTimeRulerTicks(30, 100);
  assert.ok(ticks.length >= 4 && ticks[0] === 0);

  const zoomedTicks = computeTimeRulerTicks(10, 250);
  assert.ok(zoomedTicks.length >= 5);

  const dims169 = getResolutionDimensions('1080p', '16:9');
  assert.deepEqual(dims169, { width: 1920, height: 1080 });

  const dims916 = getResolutionDimensions('vertical_1080p', '9:16');
  assert.deepEqual(dims916, { width: 1080, height: 1920 });

  const dims11 = getResolutionDimensions('1080p', '1:1');
  assert.deepEqual(dims11, { width: 1080, height: 1080 });

  assert.equal(slugifyFileName('Podróż przez Alpy (Łódź)'), 'podroz_przez_alpy_lodz');
});

test('wrapSubtitleLines wraps long Polish text cleanly without breaking words', () => {
  const lines = wrapSubtitleLines('Pierwsze promienie słońca przebijają się przez gęstą mgłę w dolinie.', 28);
  assert.ok(lines.length >= 2);
  lines.forEach((line) => assert.ok(line.length <= 28));
  assert.equal(lines.join(' '), 'Pierwsze promienie słońca przebijają się przez gęstą mgłę w dolinie.');
});

test('encodeMonoPcmToWavBlob generates valid RIFF WAV header and expected byte length', async () => {
  const samples = new Float32Array([0, 0.5, -0.5, 0.25]);
  const blob = encodeMonoPcmToWavBlob(samples, 16000);
  assert.equal(blob.type, 'audio/wav');
  assert.equal(blob.size, 44 + samples.length * 2);

  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), 'RIFF');
  assert.equal(String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]), 'WAVE');
});

test('blobToBase64 encodes binary blobs in valid base64', async () => {
  const blob = new Blob([Uint8Array.of(0, 1, 2, 253, 254, 255).buffer]);
  assert.equal(await blobToBase64(blob), 'AAEC/f7/');
});

test('buildSubtitleLayersFromTranscription sorts, prevents overlaps, and preserves Polish diacritics', () => {
  const layers = buildSubtitleLayersFromTranscription(
    [
      { startSec: 4.0, endSec: 7.2, text: 'Żółć i gęś w Łodzi.' },
      { startSec: 0.5, endSec: 4.4, text: 'Cześć, witam na naszym kanale!' }
    ],
    10,
    'karaoke'
  );

  assert.equal(layers.length, 2);
  assert.equal(layers[0].text, 'Cześć, witam na naszym kanale!');
  assert.equal(layers[0].style, 'karaoke');
  assert.equal(layers[0].color, '#D5D8DE');
  assert.ok(layers[1].timelineStart >= layers[0].timelineStart + layers[0].duration);
  assert.equal(layers[1].text, 'Żółć i gęś w Łodzi.');
});


test('video export preserves the selected 24, 30 and 60 FPS frame cadence', () => {
  assert.equal(getRenderFrameIntervalMs(24), 1000 / 24);
  assert.equal(getRenderFrameIntervalMs(30), 1000 / 30);
  assert.equal(getRenderFrameIntervalMs(60), 1000 / 60);
  assert.ok(getRenderFrameIntervalMs(60) < getRenderFrameIntervalMs(30));
});

test('video exporter falls back to timed canvas capture when requestFrame is unavailable', () => {
  const captureRates: number[] = [];
  let manualTrackStops = 0;
  let automaticTrackStops = 0;

  const manualTrack = {
    stop: () => { manualTrackStops += 1; }
  } as unknown as MediaStreamTrack;
  const automaticTrack = {
    stop: () => { automaticTrackStops += 1; }
  } as unknown as MediaStreamTrack;

  const manualStream = {
    getVideoTracks: () => [manualTrack],
    getTracks: () => [manualTrack]
  } as unknown as MediaStream;
  const automaticStream = {
    getVideoTracks: () => [automaticTrack],
    getTracks: () => [automaticTrack]
  } as unknown as MediaStream;

  const canvas = {
    captureStream: (fps?: number) => {
      captureRates.push(fps ?? -1);
      return captureRates.length === 1 ? manualStream : automaticStream;
    }
  } as unknown as HTMLCanvasElement;

  const result = createCanvasCaptureStream(canvas, 30);

  assert.deepEqual(captureRates, [0, 30]);
  assert.equal(manualTrackStops, 1);
  assert.equal(automaticTrackStops, 0);
  assert.equal(result.stream, automaticStream);
  assert.equal(result.videoTrack, automaticTrack);
  assert.equal(result.manualFrameCapture, false);
});

test('video exporter keeps zero-rate capture when requestFrame is supported', () => {
  const captureRates: number[] = [];
  const videoTrack = {
    requestFrame: () => {},
    stop: () => {}
  } as unknown as MediaStreamTrack;
  const manualStream = {
    getVideoTracks: () => [videoTrack],
    getTracks: () => [videoTrack]
  } as unknown as MediaStream;

  const canvas = {
    captureStream: (fps?: number) => {
      captureRates.push(fps ?? -1);
      return manualStream;
    }
  } as unknown as HTMLCanvasElement;

  const result = createCanvasCaptureStream(canvas, 60);

  assert.deepEqual(captureRates, [0]);
  assert.equal(result.stream, manualStream);
  assert.equal(result.videoTrack, videoTrack);
  assert.equal(result.manualFrameCapture, true);
});

test('video exporter uses automatic capture when captureStream(0) is rejected', () => {
  const captureRates: number[] = [];
  const videoTrack = {
    stop: () => {}
  } as unknown as MediaStreamTrack;
  const automaticStream = {
    getVideoTracks: () => [videoTrack],
    getTracks: () => [videoTrack]
  } as unknown as MediaStream;

  const canvas = {
    captureStream: (fps?: number) => {
      captureRates.push(fps ?? -1);
      if (fps === 0) throw new Error('manual canvas capture is unsupported');
      return automaticStream;
    }
  } as unknown as HTMLCanvasElement;

  const result = createCanvasCaptureStream(canvas, 24);

  assert.deepEqual(captureRates, [0, 24]);
  assert.equal(result.stream, automaticStream);
  assert.equal(result.manualFrameCapture, false);
});

test('Google Drive media worker limits parallel downloads and preserves result order', async () => {
  let active = 0;
  let maximumActive = 0;
  const results = await mapWithConcurrency(
    Array.from({ length: 12 }, (_, index) => index),
    3,
    async (value) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return value * 2;
    }
  );

  assert.equal(maximumActive, 3);
  assert.deepEqual(results, Array.from({ length: 12 }, (_, index) => index * 2));
});

test('Google Drive media worker waits for in-flight downloads before rejecting', async () => {
  let completedInFlight = 0;
  await assert.rejects(
    mapWithConcurrency([0, 1, 2, 3], 2, async (value) => {
      if (value === 0) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        throw new Error('download failed');
      }
      await new Promise((resolve) => setTimeout(resolve, 8));
      completedInFlight += 1;
      return value;
    }),
    /download failed/
  );
  assert.equal(completedInFlight, 1);
});

test('Google Drive project listing follows every page of results', async () => {
  const originalFetch = globalThis.fetch;
  const requestedPages: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const requestUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const url = new URL(requestUrl);
    requestedPages.push(url.searchParams.get('pageToken') || 'first');

    const payload = requestedPages.length === 1
      ? {
          files: [{ id: 'folder-1', name: 'Kapi-Studio — Projekt 1' }],
          nextPageToken: 'next-page'
        }
      : {
          files: [{ id: 'folder-2', name: 'Kapi-Studio — Projekt 2' }]
        };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }) as typeof fetch;

  try {
    const projects = await listKapiDriveProjects('test-access-token');
    assert.deepEqual(projects.map((project) => project.id), ['folder-1', 'folder-2']);
    assert.deepEqual(requestedPages, ['first', 'next-page']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('Google Drive media browser requests and exposes the next page', async () => {
  const originalFetch = globalThis.fetch;
  const requestedPages: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const requestUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const url = new URL(requestUrl);
    requestedPages.push(url.searchParams.get('pageToken') || 'first');

    const payload = requestedPages.length === 1
      ? {
          files: [{ id: 'media-1', name: 'first.mp4', mimeType: 'video/mp4', size: '12' }],
          nextPageToken: 'media-page-2'
        }
      : {
          files: [{ id: 'media-2', name: 'second.mp4', mimeType: 'video/mp4', size: '24' }]
        };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }) as typeof fetch;

  try {
    const first = await listDriveMediaFiles('test-access-token', 'trip');
    const second = await listDriveMediaFiles('test-access-token', 'trip', first.nextPageToken);

    assert.deepEqual(first.files.map((file) => file.id), ['media-1']);
    assert.equal(first.nextPageToken, 'media-page-2');
    assert.deepEqual(second.files.map((file) => file.id), ['media-2']);
    assert.equal(second.nextPageToken, undefined);
    assert.deepEqual(requestedPages, ['first', 'media-page-2']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Google Drive save trashes only obsolete Kapi-Studio assets after manifest upload', async () => {
  const originalFetch = globalThis.fetch;
  const trashedIds: string[] = [];
  const uploadOrder: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const url = new URL(requestUrl);
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET' && url.searchParams.has('q')) {
      const query = url.searchParams.get('q') || '';
      if (query.includes('kapiProjectId')) {
        return new Response(JSON.stringify({
          files: [{ id: 'project-folder', name: 'Kapi-Studio — Cleanup test' }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (query.includes("'project-folder' in parents")) {
        return new Response(JSON.stringify({
          files: [
            {
              id: 'active-file',
              name: 'live.mp4',
              mimeType: 'video/mp4',
              appProperties: { kapiStudio: 'asset', kapiAssetKey: 'clip:live' }
            },
            {
              id: 'orphan-file',
              name: 'deleted.mp4',
              mimeType: 'video/mp4',
              appProperties: { kapiStudio: 'asset', kapiAssetKey: 'clip:deleted' }
            },
            {
              id: 'foreign-file',
              name: 'other.bin',
              mimeType: 'application/octet-stream',
              appProperties: { owner: 'user-created' }
            },
            {
              id: 'manifest-file',
              name: 'kapi-studio-project.json',
              mimeType: 'application/json',
              appProperties: { kapiStudio: 'asset', kapiAssetKey: 'project' }
            }
          ]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    }

    if (url.pathname.includes('/upload/drive/v3/files')) {
      uploadOrder.push('manifest-or-live-asset');
      const fileId = url.pathname.endsWith('/active-file') ? 'active-file' : 'manifest-file';
      return new Response(JSON.stringify({
        id: fileId,
        name: fileId === 'active-file' ? 'live.mp4' : 'kapi-studio-project.json',
        mimeType: fileId === 'active-file' ? 'video/mp4' : 'application/json',
        modifiedTime: '2026-12-17T06:00:00.000Z',
        appProperties: { kapiStudio: 'asset' }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname.endsWith('/drive/v3/files/project-folder') && method === 'PATCH') {
      return new Response(JSON.stringify({ id: 'project-folder', name: 'Kapi-Studio — Cleanup test' }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }

    if (url.pathname.endsWith('/drive/v3/files/orphan-file') && method === 'PATCH') {
      trashedIds.push('orphan-file');
      return new Response(JSON.stringify({ id: 'orphan-file' }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }

    if (url.pathname.endsWith('/drive/v3/files/active-file') || url.pathname.endsWith('/drive/v3/files/foreign-file')) {
      throw new Error('A retained or user-owned file must not be trashed.');
    }

    throw new Error(`Unexpected Google Drive request: ${method} ${url.toString()}`);
  }) as typeof fetch;

  const mediaBlob = new Blob(['live-media-source'], { type: 'video/mp4' });
  const project = {
    projectSchemaVersion: 3,
    id: 'cleanup-project',
    name: 'Cleanup test',
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    settings: { ...DEFAULT_PROJECT_SETTINGS },
    mediaLibrary: [{
      ...makeClip('live'),
      name: 'live.mp4',
      mimeType: 'video/mp4',
      file: mediaBlob
    }],
    timelineItems: [],
    audioTracks: [],
    textLayers: [],
    sequences: [],
    activeSequenceId: 'sequence-master'
  } as unknown as ProjectState;

  try {
    const saved = await saveProjectToGoogleDrive(project, 'test-access-token');
    assert.equal(saved.id, 'project-folder');
    assert.deepEqual(trashedIds, ['orphan-file']);
    assert.equal(uploadOrder.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Google Drive 403 errors preserve actionable API diagnostics', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(
    JSON.stringify({ error: { message: 'Google Drive API has not been used in this project' } }),
    { status: 403, headers: { 'Content-Type': 'application/json' } }
  )) as typeof fetch;

  try {
    await assert.rejects(
      listKapiDriveProjects('test-access-token'),
      (error: unknown) =>
        error instanceof DriveApiError &&
        error.status === 403 &&
        error.message.includes('Google Drive API nie jest włączone') &&
        !error.message.includes('drive.file')
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Google Drive media upload keeps 401 as DriveApiError for session recovery', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const requestUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const url = new URL(requestUrl);

    if (url.pathname.endsWith('/drive/v3/files') && url.searchParams.has('q')) {
      const query = url.searchParams.get('q') || '';
      if (query.includes('kapiProjectId')) {
        return new Response(JSON.stringify({
          files: [{ id: 'project-folder', name: 'Kapi-Studio — Test' }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ files: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (url.pathname.includes('/upload/drive/v3/files')) {
      return new Response(JSON.stringify({ error: { message: 'Access token expired' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    throw new Error(`Unexpected Google Drive request: ${url.toString()}`);
  }) as typeof fetch;

  const mediaBlob = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'video/mp4' });
  const project = {
    id: 'project-upload-401',
    name: 'Upload recovery test',
    mediaLibrary: [{
      id: 'clip-1',
      name: 'source.mp4',
      mimeType: 'video/mp4',
      file: mediaBlob
    }],
    sequences: [],
    audioTracks: [],
    timelineItems: [],
    textLayers: []
  } as unknown as ProjectState;

  try {
    await assert.rejects(
      saveProjectToGoogleDrive(project, 'expired-token'),
      (error: unknown) => error instanceof DriveApiError && error.status === 401
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('audio tracks retain their source link and are removed with deleted library audio', () => {
  const audioClipOne: MediaClip = {
    ...makeClip('audio1', 12),
    type: 'audio',
    name: 'music-one.wav',
    hasAudio: true
  };
  const audioClipTwo: MediaClip = {
    ...makeClip('audio2', 9),
    type: 'audio',
    name: 'music-two.wav',
    hasAudio: true
  };
  const videoClip = makeClip('video1', 8);
  const linkedTrack: AudioTrackItem = {
    id: 'track-linked',
    name: audioClipOne.name,
    trackType: 'music',
    objectUrl: '',
    mediaClipId: audioClipOne.id,
    duration: 12,
    timelineStart: 0,
    volume: 0.8,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };
  const legacyTrack: AudioTrackItem = {
    id: 'au_audio2',
    name: audioClipTwo.name,
    trackType: 'music',
    objectUrl: '',
    duration: 9,
    timelineStart: 0,
    volume: 0.8,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };
  const sequenceOnlyTrack: AudioTrackItem = {
    id: 'sequence-only-track',
    name: audioClipOne.name,
    trackType: 'music',
    objectUrl: '',
    mediaClipId: audioClipOne.id,
    duration: 12,
    timelineStart: 0,
    volume: 0.8,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };
  const independentVoiceover: AudioTrackItem = {
    id: 'voiceover-independent',
    name: 'Narration.webm',
    trackType: 'voiceover',
    objectUrl: '',
    duration: 5,
    timelineStart: 2,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };

  assert.equal(findAudioSourceClip(linkedTrack, [audioClipOne, audioClipTwo]), audioClipOne);
  assert.equal(findAudioSourceClip(legacyTrack, [audioClipOne, audioClipTwo]), audioClipTwo);

  const project: ProjectState = {
    projectSchemaVersion: 2,
    id: 'audio-cleanup-project',
    name: 'Audio cleanup',
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    settings: { ...DEFAULT_PROJECT_SETTINGS },
    mediaLibrary: [audioClipOne, audioClipTwo, videoClip],
    timelineItems: [makeItem('video-item', 'video1', 0, 8)],
    audioTracks: [linkedTrack, legacyTrack, independentVoiceover],
    textLayers: [],
    activeSequenceId: 'sequence-1',
    sequences: [{
      id: 'sequence-1',
      name: 'Master',
      aspectRatio: '16:9',
      targetResolution: '1080p',
      targetFps: 30,
      timelineItems: [makeItem('audio-item', 'audio1', 0, 12), makeItem('video-item', 'video1', 0, 8)],
      audioTracks: [linkedTrack, legacyTrack, sequenceOnlyTrack, independentVoiceover],
      textLayers: [],
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z'
    }]
  };

  const cleaned = removeMediaClipsFromProject(project, ['audio1', 'audio2']);
  assert.deepEqual(cleaned.mediaLibrary.map((clip) => clip.id), ['video1']);
  assert.deepEqual(cleaned.audioTracks.map((track) => track.id), ['voiceover-independent']);
  assert.deepEqual(cleaned.sequences[0].audioTracks.map((track) => track.id), ['voiceover-independent']);
  assert.deepEqual(cleaned.sequences[0].timelineItems.map((item) => item.clipId), ['video1']);
  assert.equal(cleaned.timelineItems.length, 1);
});


