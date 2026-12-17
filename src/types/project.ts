export const CURRENT_PROJECT_SCHEMA_VERSION = 3;

export type MediaType = 'video' | 'image' | 'audio';
export type AspectRatioMode = '16:9' | '9:16' | '1:1' | '4:3';
export type FitMode = 'fit' | 'fill' | 'blur';
export type TransitionType = 'cut' | 'fade' | 'dissolve' | 'dip_black' | 'dip_white' | 'light_leak';
export type ClipCategory = 'opening' | 'main' | 'broll' | 'action' | 'climax' | 'ending' | 'unassigned';
export type SubtitleStyle = 'standard' | 'cinematic' | 'karaoke' | 'minimal';
export type LetterboxMode = 'none' | '2.39:1' | '1.85:1';
export type ExportResolution = '720p' | '1080p' | '4k' | 'vertical_1080p';
export type ExportQuality = 'standard' | 'high' | 'maximum';

export type ColorGradePreset =
  | 'none'
  | 'cinematic_warm'
  | 'teal_orange'
  | 'beauty_glow'
  | 'nordic_frost'
  | 'vintage_35mm'
  | 'moody_noir'
  | 'vibrant_pop';

export interface ColorAdjustments {
  brightness: number; // 50..150 (100 neutral)
  contrast: number;   // 50..160 (100 neutral)
  saturation: number; // 0..200 (100 neutral)
  warmth: number;     // -50..50 (0 neutral)
  vignette: number;   // 0..100 (0 neutral)
  glow: number;       // 0..100 (0 neutral)
}

export interface MediaClip {
  id: string;
  name: string;
  type: MediaType;
  mimeType?: string;
  duration: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
  fps: number;
  size: number;
  category: ClipCategory;
  status: 'used' | 'unused';
  usageCount: number;
  isFavorite: boolean;
  tags: string[];
  thumbnailUrl: string;
  objectUrl: string;
  hasAudio: boolean;
  createdAt: string;
  capturedAt?: string;
  file?: File;
  isSample?: boolean;
}

export interface CardOverlay {
  enabled: boolean;
  text: string;
  subtitle?: string;
  duration: number;
  backgroundColor?: string;
}

export interface TimelineItem {
  id: string;
  clipId: string;
  trackId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  duration: number;
  speed: number;
  volume: number;
  muted: boolean;
  fitMode: FitMode;
  scale: number;
  rotation: 0 | 90 | 180 | 270;
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionDuration: number;
  colorAdjustments?: Partial<ColorAdjustments>;
  titleCard?: CardOverlay;
  outroCard?: CardOverlay;
}

export interface AudioTrackItem {
  id: string;
  name: string;
  trackType: 'music' | 'voiceover';
  objectUrl: string;
  duration: number;
  sourceDuration?: number;
  /** Optional link to an audio asset in the media library for reliable restore and cleanup. */
  mediaClipId?: string;
  timelineStart: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  bpm?: number;
  file?: File;
}

export interface TextLayer {
  id: string;
  text: string;
  style: SubtitleStyle;
  timelineStart: number;
  duration: number;
  positionY: number; // 0.1..0.92
  fontSize: number;
  color: string;
  backgroundColor: string;
}

export interface ProjectSequence {
  id: string;
  name: string;
  aspectRatio: AspectRatioMode;
  targetResolution: ExportResolution;
  targetFps: 24 | 30 | 60;
  timelineItems: TimelineItem[];
  audioTracks: AudioTrackItem[];
  textLayers: TextLayer[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSettings {
  aspectRatio: AspectRatioMode;
  targetResolution: ExportResolution;
  targetFps: 24 | 30 | 60;
  fitMode: FitMode;
  colorPreset: ColorGradePreset;
  colorGrade: ColorAdjustments;
  letterbox: LetterboxMode;
  audioDucking: boolean;
  duckingIntensity: number; // 0..100
  masterVolume: number;     // 0..1, export mix
  previewVolume: number;    // 0..1, editor monitoring only
  watermarkText: string;
}

export interface ProjectState {
  projectSchemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: ProjectSettings;
  mediaLibrary: MediaClip[];
  timelineItems: TimelineItem[];
  audioTracks: AudioTrackItem[];
  textLayers: TextLayer[];
  sequences: ProjectSequence[];
  activeSequenceId: string;
}

export interface ProjectTemplate {
  id: string;
  title: string;
  subtitle: string;
  aspectRatio: AspectRatioMode;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  colorPreset: ColorGradePreset;
  letterbox: LetterboxMode;
  clipDurationSec: number;
  transition: TransitionType;
  introTitle: string;
  introSubtitle: string;
  outroTitle: string;
}

export interface ExportHistoryItem {
  id: string;
  fileName: string;
  resolutionLabel: string;
  aspectRatio: AspectRatioMode;
  fps: number;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
  blobUrl: string;
  mimeType: string;
  blob?: Blob;
}
