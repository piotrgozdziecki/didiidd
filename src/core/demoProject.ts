import alpineSunriseImg from '../assets/images/sample_alpine_sunrise_1797463464575.jpg';
import coastalRoadImg from '../assets/images/sample_coastal_road_1797463465160.jpg';
import forestCabinImg from '../assets/images/sample_forest_cabin_1797463465443.jpg';
import campfireStarsImg from '../assets/images/sample_campfire_stars_1797463466743.jpg';
import {
  CURRENT_PROJECT_SCHEMA_VERSION,
  type MediaClip,
  type ProjectState,
  type ProjectTemplate,
  type TextLayer,
  type TimelineItem
} from '../types/project';
import { DEFAULT_COLOR_ADJUSTMENTS, DEFAULT_PROJECT_SETTINGS } from './timelineEngine';

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'tpl_cinema_16_9',
    title: 'Film Kinowy 16:9',
    subtitle: 'Ciepła gradacja, płynne przejścia i pasy anamorficzne 2.39:1',
    aspectRatio: '16:9',
    resolution: '1080p',
    fps: 24,
    colorPreset: 'cinematic_warm',
    letterbox: '2.39:1',
    clipDurationSec: 4.5,
    transition: 'dissolve',
    introTitle: 'HISTORIA PODRÓŻY',
    introSubtitle: 'Edycja Kinowa • Kapi-Studio',
    outroTitle: 'KONIEC FILMU'
  },
  {
    id: 'tpl_reels_9_16',
    title: 'Reels / TikTok 9:16',
    subtitle: 'Pionowy kadr pełnoekranowy, szybkie cięcia i żywe kolory 60 FPS',
    aspectRatio: '9:16',
    resolution: 'vertical_1080p',
    fps: 60,
    colorPreset: 'vibrant_pop',
    letterbox: 'none',
    clipDurationSec: 2.5,
    transition: 'light_leak',
    introTitle: 'NAJLEPSZE MOMENTY',
    introSubtitle: 'Pionowy Skrót 9:16',
    outroTitle: 'OBSERWUJ PO WIĘCEJ'
  },
  {
    id: 'tpl_nordic_vlog',
    title: 'Vlog Dokumentalny',
    subtitle: 'Chłodna przejrzystość Nordic Frost, równe tempo i czyste napisy',
    aspectRatio: '16:9',
    resolution: '1080p',
    fps: 30,
    colorPreset: 'nordic_frost',
    letterbox: 'none',
    clipDurationSec: 4.0,
    transition: 'fade',
    introTitle: 'DZIENNIK Z WYPRAWY',
    introSubtitle: 'Rozdział 01',
    outroTitle: 'DZIĘKUJĘ ZA OGLĄDANIE'
  },
  {
    id: 'tpl_square_gallery',
    title: 'Pokaz Zdjęć 1:1',
    subtitle: 'Kwadratowy format do galerii i social mediów z estetyką 35mm',
    aspectRatio: '1:1',
    resolution: '1080p',
    fps: 30,
    colorPreset: 'vintage_35mm',
    letterbox: 'none',
    clipDurationSec: 3.5,
    transition: 'dip_black',
    introTitle: 'WSPOMNIENIA 35MM',
    introSubtitle: 'Wybrane Kadry',
    outroTitle: 'DO ZOBACZENIA'
  }
];

export function createDemoProject(): ProjectState {
  const now = new Date().toISOString();

  const mediaLibrary: MediaClip[] = [
    {
      id: 'demo_clip_1',
      name: '01_Wschod_Nad_Alpami.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      duration: 4.5,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      orientation: 'landscape',
      fps: 30,
      size: 2_480_000,
      category: 'opening',
      status: 'used',
      usageCount: 1,
      isFavorite: true,
      tags: ['góry', 'wschód', 'otwarcie'],
      thumbnailUrl: alpineSunriseImg,
      objectUrl: alpineSunriseImg,
      hasAudio: false,
      createdAt: now,
      capturedAt: '2026-09-12T06:14:00.000Z',
      isSample: true
    },
    {
      id: 'demo_clip_2',
      name: '02_Przelecz_Gorska_Dron.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      duration: 4.0,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      orientation: 'landscape',
      fps: 30,
      size: 2_190_000,
      category: 'main',
      status: 'used',
      usageCount: 1,
      isFavorite: true,
      tags: ['droga', 'dron', 'podróż'],
      thumbnailUrl: coastalRoadImg,
      objectUrl: coastalRoadImg,
      hasAudio: false,
      createdAt: now,
      capturedAt: '2026-09-12T17:40:00.000Z',
      isSample: true
    },
    {
      id: 'demo_clip_3',
      name: '03_Schronisko_Zmierzch.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      duration: 4.0,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      orientation: 'landscape',
      fps: 30,
      size: 1_940_000,
      category: 'broll',
      status: 'used',
      usageCount: 1,
      isFavorite: false,
      tags: ['las', 'chata', 'wieczór'],
      thumbnailUrl: forestCabinImg,
      objectUrl: forestCabinImg,
      hasAudio: false,
      createdAt: now,
      capturedAt: '2026-09-12T19:15:00.000Z',
      isSample: true
    },
    {
      id: 'demo_clip_4',
      name: '04_Ognisko_Nad_Jeziorem.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      duration: 4.5,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      orientation: 'landscape',
      fps: 30,
      size: 2_310_000,
      category: 'ending',
      status: 'used',
      usageCount: 1,
      isFavorite: true,
      tags: ['jezioro', 'ognisko', 'finał'],
      thumbnailUrl: campfireStarsImg,
      objectUrl: campfireStarsImg,
      hasAudio: false,
      createdAt: now,
      capturedAt: '2026-09-12T21:05:00.000Z',
      isSample: true
    }
  ];

  const masterTimeline: TimelineItem[] = [
    {
      id: 'demo_ti_1',
      clipId: 'demo_clip_1',
      trackId: 'v1',
      sourceStart: 0,
      sourceEnd: 4.5,
      timelineStart: 0,
      duration: 4.5,
      speed: 1,
      volume: 1,
      muted: false,
      fitMode: 'fit',
      scale: 1,
      rotation: 0,
      transitionIn: 'cut',
      transitionOut: 'dissolve',
      transitionDuration: 0.7,
      titleCard: {
        enabled: true,
        text: 'PODRÓŻ PRZEZ ALPY',
        subtitle: 'Wschód słońca · Złota godzina',
        duration: 2.2,
        backgroundColor: 'rgba(11, 12, 15, 0.38)'
      }
    },
    {
      id: 'demo_ti_2',
      clipId: 'demo_clip_2',
      trackId: 'v1',
      sourceStart: 0,
      sourceEnd: 4.0,
      timelineStart: 4.5,
      duration: 4.0,
      speed: 1,
      volume: 1,
      muted: false,
      fitMode: 'fit',
      scale: 1,
      rotation: 0,
      transitionIn: 'dissolve',
      transitionOut: 'cut',
      transitionDuration: 0.6
    },
    {
      id: 'demo_ti_3',
      clipId: 'demo_clip_3',
      trackId: 'v1',
      sourceStart: 0,
      sourceEnd: 4.0,
      timelineStart: 8.5,
      duration: 4.0,
      speed: 1,
      volume: 1,
      muted: false,
      fitMode: 'fit',
      scale: 1,
      rotation: 0,
      transitionIn: 'light_leak',
      transitionOut: 'dissolve',
      transitionDuration: 0.6
    },
    {
      id: 'demo_ti_4',
      clipId: 'demo_clip_4',
      trackId: 'v1',
      sourceStart: 0,
      sourceEnd: 4.5,
      timelineStart: 12.5,
      duration: 4.5,
      speed: 1,
      volume: 1,
      muted: false,
      fitMode: 'fit',
      scale: 1,
      rotation: 0,
      transitionIn: 'dissolve',
      transitionOut: 'dip_black',
      transitionDuration: 0.8,
      outroCard: {
        enabled: true,
        text: 'KONIEC WYPRAWY',
        subtitle: 'Zmontowano w Kapi-Studio',
        duration: 1.8,
        backgroundColor: 'rgba(11, 12, 15, 0.82)'
      }
    }
  ];

  const masterTextLayers: TextLayer[] = [
    {
      id: 'demo_sub_1',
      text: 'Pierwsze promienie słońca przebijają się przez mgłę w dolinie.',
      style: 'cinematic',
      timelineStart: 4.8,
      duration: 3.4,
      positionY: 0.86,
      fontSize: 20,
      color: '#f4f5f7',
      backgroundColor: 'rgba(11, 12, 15, 0.72)'
    },
    {
      id: 'demo_sub_2',
      text: 'Cisza górskiego zmierzchu i ciepłe światło schroniska.',
      style: 'cinematic',
      timelineStart: 9.0,
      duration: 3.2,
      positionY: 0.86,
      fontSize: 20,
      color: '#f4f5f7',
      backgroundColor: 'rgba(11, 12, 15, 0.72)'
    }
  ];

  const reelsTimeline: TimelineItem[] = masterTimeline.map((item, idx) => ({
    ...item,
    id: `reels_ti_${idx + 1}`,
    fitMode: 'fill',
    duration: 2.8,
    sourceEnd: 2.8,
    timelineStart: Number((idx * 2.8).toFixed(2))
  }));

  return {
    projectSchemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: 'main-project',
    name: 'Podróż przez Alpy',
    createdAt: now,
    updatedAt: now,
    settings: {
      ...DEFAULT_PROJECT_SETTINGS,
      colorPreset: 'cinematic_warm',
      colorGrade: {
        ...DEFAULT_COLOR_ADJUSTMENTS,
        brightness: 103,
        contrast: 108,
        saturation: 112,
        warmth: 12,
        vignette: 16,
        glow: 12
      }
    },
    mediaLibrary,
    timelineItems: masterTimeline,
    audioTracks: [],
    textLayers: masterTextLayers,
    activeSequenceId: 'seq_master',
    sequences: [
      {
        id: 'seq_master',
        name: 'Master 16:9',
        aspectRatio: '16:9',
        targetResolution: '1080p',
        targetFps: 30,
        timelineItems: masterTimeline,
        audioTracks: [],
        textLayers: masterTextLayers,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'seq_reels',
        name: 'Reels / TikTok 9:16',
        aspectRatio: '9:16',
        targetResolution: 'vertical_1080p',
        targetFps: 60,
        timelineItems: reelsTimeline,
        audioTracks: [],
        textLayers: [],
        createdAt: now,
        updatedAt: now
      }
    ]
  };
}

export function createEmptyProject(): ProjectState {
  const now = new Date().toISOString();
  return {
    projectSchemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: 'main-project',
    name: 'Nowy Projekt Wideo',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_PROJECT_SETTINGS },
    mediaLibrary: [],
    timelineItems: [],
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
        timelineItems: [],
        audioTracks: [],
        textLayers: [],
        createdAt: now,
        updatedAt: now
      }
    ]
  };
}
