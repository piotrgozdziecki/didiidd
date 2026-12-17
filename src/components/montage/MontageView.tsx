import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  Square,
  Scissors,
  Volume2,
  VolumeX,
  Trash2,
  Film,
  Layers,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Palette,
  Music,
  Sparkles,
  Plus,
  Copy,
  Sliders,
  X,
  Mic
} from 'lucide-react';
import type {
  AspectRatioMode,
  AudioTrackItem,
  ColorAdjustments,
  ColorGradePreset,
  MediaClip,
  ProjectState,
  TimelineItem
} from '../../types/project';
import {
  COLOR_GRADE_PRESETS,
  computeColorFilterCss,
  computeTimeRulerTicks,
  computeTransitionVisual,
  editAudioTrackInTimeline,
  formatTimePrecise,
  formatTimeSimple,
  getAudioTrackFadeGain,
  getTotalTimelineDuration,
  resequenceTimelineItems,
  trimTimelineItemAtEdge,
  type TimelineTrimEdge,
  type AudioTrackEditMode,
  wrapSubtitleLines
} from '../../core/timelineEngine';
import { ResourceBrowser } from './ResourceBrowser';
import { ClipInspector } from './ClipInspector';
import { useStudioToast } from '../common/ToastContext';

interface MontageViewProps {
  project: ProjectState;
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onUpdateTimelineItem: (id: string, updates: Partial<TimelineItem>) => void;
  onReplaceTimelineItems: (items: TimelineItem[]) => void;
  onDeleteTimelineItem: (id: string) => void;
  onDuplicateTimelineItem: (id: string) => void;
  onMoveTimelineItemOrder: (fromIndex: number, toIndex: number) => void;
  onSplitTimelineItem: (id: string, timelineTimeSec: number) => boolean;
  onAddClipsToTimeline: (clips: MediaClip[]) => void;
  onUpdateAudioTrack: (id: string, updates: Partial<AudioTrackItem>) => void;
  onRemoveAudioTrack: (id: string) => void;
  onSelectColorPreset: (preset: ColorGradePreset) => void;
  onUpdateColorGrade: (updates: Partial<ColorAdjustments>) => void;
  onChangeAspectRatio: (ratio: AspectRatioMode) => void;
  onCreateSequence: (name: string, aspectRatio: AspectRatioMode) => void;
  onSwitchSequence: (sequenceId: string) => void;
  onOpenSubtitles: () => void;
  onOpenAudioStudio: () => void;
  onUpdatePreviewVolume: (volume: number) => void;
}

type MobileDockTab = 'preview' | 'timeline' | 'inspector' | 'resources';

interface TrimDragState {
  item: TimelineItem;
  clip: MediaClip;
  edge: TimelineTrimEdge;
  startX: number;
  secondsPerPixel: number;
}

interface TrimPreviewState {
  itemId: string;
  updates: Pick<TimelineItem, 'sourceStart' | 'sourceEnd' | 'duration'>;
}

interface AudioDragState {
  track: AudioTrackItem;
  mode: AudioTrackEditMode;
  startX: number;
  secondsPerPixel: number;
}

interface AudioPreviewState {
  trackId: string;
  updates: Pick<AudioTrackItem, 'timelineStart' | 'duration' | 'sourceDuration'>;
}

export function MontageView({
  project,
  isImporting,
  onImportFiles,
  onUpdateTimelineItem,
  onReplaceTimelineItems,
  onDeleteTimelineItem,
  onDuplicateTimelineItem,
  onMoveTimelineItemOrder,
  onSplitTimelineItem,
  onAddClipsToTimeline,
  onUpdateAudioTrack,
  onRemoveAudioTrack,
  onSelectColorPreset,
  onUpdateColorGrade,
  onChangeAspectRatio,
  onCreateSequence,
  onSwitchSequence,
  onOpenSubtitles,
  onOpenAudioStudio,
  onUpdatePreviewVolume
}: MontageViewProps) {
  const toast = useStudioToast();

  const clipMap = useMemo(
    () => new Map<string, MediaClip>(project.mediaLibrary.map((c) => [c.id, c])),
    [project.mediaLibrary]
  );

  const sortedItems = useMemo(
    () => [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart),
    [project.timelineItems]
  );

  const totalDuration = useMemo(() => getTotalTimelineDuration(sortedItems), [sortedItems]);

  const [trimPreview, setTrimPreview] = useState<TrimPreviewState | null>(null);
  const [audioPreview, setAudioPreview] = useState<AudioPreviewState | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(sortedItems[0]?.id || null);
  const [mobileDockTab, setMobileDockTab] = useState<MobileDockTab>('preview');
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(project.settings.previewVolume ?? 0.9);
  const [isMuted, setIsMuted] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isColorDrawerOpen, setIsColorDrawerOpen] = useState(false);
  const [isNewSeqOpen, setIsNewSeqOpen] = useState(false);
  const [newSeqName, setNewSeqName] = useState('');
  const [newSeqAspect, setNewSeqAspect] = useState<AspectRatioMode>('16:9');
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [isScrubbingRuler, setIsScrubbingRuler] = useState(false);

  const quickImportRef = useRef<HTMLInputElement>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const videoTrackRef = useRef<HTMLDivElement>(null);
  const audioTrackLaneRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trimDragRef = useRef<TrimDragState | null>(null);
  const audioDragRef = useRef<AudioDragState | null>(null);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const lastUiTickRef = useRef<number>(0);
  const playbackTimeRef = useRef(0);
  const lastActiveItemIdRef = useRef<string | null>(null);
  const lastLoadedSrcRef = useRef<string>('');
  const pendingSeekRef = useRef<number | null>(null);

  const aspectMode = project.settings.aspectRatio;
  const targetFps = project.settings.targetFps || 30;

  useEffect(() => {
    setVolume(project.settings.previewVolume ?? 0.9);
  }, [project.settings.previewVolume]);

  // Keep selectedItemId valid
  useEffect(() => {
    if (sortedItems.length === 0) {
      if (selectedItemId !== null) setSelectedItemId(null);
    } else if (!selectedItemId || !sortedItems.some((i) => i.id === selectedItemId)) {
      setSelectedItemId(sortedItems[0].id);
    }
  }, [sortedItems, selectedItemId]);

  // Clamp playhead when timeline shrinks
  useEffect(() => {
    if (totalDuration === 0) {
      setCurrentTime(0);
      setIsPlaying(false);
    } else if (currentTime > totalDuration) {
      setCurrentTime(Math.max(0, totalDuration - 0.05));
    }
  }, [totalDuration, currentTime]);

  const selectedItem = sortedItems.find((i) => i.id === selectedItemId) || null;
  const selectedClip = selectedItem ? clipMap.get(selectedItem.clipId) || null : null;

  const displayItems = useMemo(() => {
    if (!trimPreview) return sortedItems;
    return resequenceTimelineItems(
      sortedItems.map((item) =>
        item.id === trimPreview.itemId ? { ...item, ...trimPreview.updates } : item
      ),
      true
    );
  }, [sortedItems, trimPreview]);
  const displayDuration = useMemo(
    () => getTotalTimelineDuration(displayItems),
    [displayItems]
  );
  const displayCurrentTime = Math.min(currentTime, displayDuration);
  const displayAudioTracks = useMemo(
    () =>
      project.audioTracks.map((track) =>
        track.id === audioPreview?.trackId ? { ...track, ...audioPreview.updates } : track
      ),
    [project.audioTracks, audioPreview]
  );

  const activeItem = useMemo(() => {
    if (sortedItems.length === 0) return undefined;
    return (
      sortedItems.find(
        (item) => currentTime >= item.timelineStart && currentTime < item.timelineStart + item.duration
      ) || sortedItems[sortedItems.length - 1]
    );
  }, [sortedItems, currentTime]);

  const activeClip = activeItem ? clipMap.get(activeItem.clipId) : undefined;
  const activeSourceUrl = activeClip ? activeClip.objectUrl || activeClip.thumbnailUrl : '';

  const activeSubs = useMemo(
    () =>
      project.textLayers.filter(
        (tl) => currentTime >= tl.timelineStart && currentTime < tl.timelineStart + tl.duration
      ),
    [project.textLayers, currentTime]
  );

  const activeTitleCard = useMemo(() => {
    if (!activeItem?.titleCard?.enabled) return null;
    const offset = currentTime - activeItem.timelineStart;
    return offset >= 0 && offset < activeItem.titleCard.duration ? activeItem.titleCard : null;
  }, [activeItem, currentTime]);

  const activeOutroCard = useMemo(() => {
    if (!activeItem?.outroCard?.enabled) return null;
    const offset = currentTime - activeItem.timelineStart;
    return offset >= Math.max(0, activeItem.duration - activeItem.outroCard.duration)
      ? activeItem.outroCard
      : null;
  }, [activeItem, currentTime]);

  const transitionVisual = useMemo(
    () => computeTransitionVisual(activeItem, currentTime),
    [activeItem, currentTime]
  );

  const combinedFilterCss = useMemo(
    () => computeColorFilterCss(project.settings.colorGrade, activeItem?.colorAdjustments),
    [project.settings.colorGrade, activeItem?.colorAdjustments]
  );

  const timeRulerTicks = useMemo(
    () => computeTimeRulerTicks(displayDuration, timelineZoom),
    [displayDuration, timelineZoom]
  );

  // Keep the playhead UI at 30 Hz; media elements continue playing at native frame rate.
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      playbackTimeRef.current = currentTime;
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      audioElsRef.current.forEach((el) => {
        if (!el.paused) el.pause();
      });
      return;
    }

    lastTickRef.current = performance.now();
    lastUiTickRef.current = lastTickRef.current;
    playbackTimeRef.current = currentTime;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      playbackTimeRef.current += dt;
      if (playbackTimeRef.current >= totalDuration) {
        playbackTimeRef.current = 0;
        setCurrentTime(0);
        setIsPlaying(false);
        lastActiveItemIdRef.current = null;
        return;
      }
      if (now - lastUiTickRef.current >= 1000 / 30) {
        lastUiTickRef.current = now;
        setCurrentTime(playbackTimeRef.current);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, totalDuration]);

  // Sync HTML5 video accurately across split clips & pause cleanly when switching to images
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    if (!activeItem || !activeClip || activeClip.type !== 'video') {
      if (!vid.paused) {
        try {
          vid.pause();
        } catch {}
      }
      lastActiveItemIdRef.current = null;
      return;
    }

    const offset = Math.max(0, currentTime - activeItem.timelineStart);
    const speed = activeItem.speed || 1;
    const rawTarget = activeItem.sourceStart + offset * speed;
    const targetSrcTime =
      Number.isFinite(vid.duration) && vid.duration > 0
        ? Math.max(0, Math.min(vid.duration - 0.03, rawTarget))
        : Math.max(0, rawTarget);

    const sourceChanged = Boolean(activeSourceUrl && lastLoadedSrcRef.current !== activeSourceUrl);
    if (sourceChanged) {
      lastLoadedSrcRef.current = activeSourceUrl;
      pendingSeekRef.current = targetSrcTime;
      vid.src = activeSourceUrl;
      vid.load();
    }

    const itemChanged = lastActiveItemIdRef.current !== activeItem.id;
    if (itemChanged) {
      lastActiveItemIdRef.current = activeItem.id;
    }

    if (vid.readyState >= 1) {
      const drift = Math.abs(vid.currentTime - targetSrcTime);
      const shouldSeek = itemChanged ? drift > 0.05 : !isPlaying ? drift > 0.06 : drift > 0.45;
      if (shouldSeek && Number.isFinite(targetSrcTime)) {
        try {
          vid.currentTime = targetSrcTime;
        } catch {
          pendingSeekRef.current = targetSrcTime;
        }
      }
    } else {
      pendingSeekRef.current = targetSrcTime;
    }

    const mutedNow = isMuted || activeItem.muted;
    vid.muted = mutedNow;
    vid.volume = mutedNow ? 0 : Math.max(0, Math.min(1, volume * activeItem.volume));
    vid.playbackRate = speed;

    if (isPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [activeItem, activeClip, activeSourceUrl, currentTime, isPlaying, isMuted, volume]);

  // Sync external/synthesized audio tracks cleanly
  useEffect(() => {
    const currentIds = new Set(project.audioTracks.map((t) => t.id));
    audioElsRef.current.forEach((el, id) => {
      if (!currentIds.has(id)) {
        el.pause();
        el.src = '';
        audioElsRef.current.delete(id);
      }
    });

    project.audioTracks.forEach((track) => {
      if (!track.objectUrl) return;
      let el = audioElsRef.current.get(track.id);
      if (!el) {
        el = new Audio(track.objectUrl);
        el.preload = 'auto';
        audioElsRef.current.set(track.id, el);
      } else if (el.src !== track.objectUrl) {
        el.src = track.objectUrl;
      }

      const inRange =
        currentTime >= track.timelineStart && currentTime < track.timelineStart + track.duration;
      const trackTime = Math.max(0, currentTime - track.timelineStart);
      const duckFactor =
        project.settings.audioDucking &&
        track.trackType === 'music' &&
        project.audioTracks.some(
          (vo) =>
            vo.trackType === 'voiceover' &&
            !vo.muted &&
            currentTime >= vo.timelineStart &&
            currentTime < vo.timelineStart + vo.duration
        )
          ? Math.max(0.2, 1 - project.settings.duckingIntensity / 120)
          : 1;

      const fadeGain = getAudioTrackFadeGain(track, trackTime);
      el.muted = isMuted || track.muted;
      el.volume = el.muted
        ? 0
        : Math.max(0, Math.min(1, volume * track.volume * duckFactor * fadeGain));

      if (isPlaying && inRange) {
        if (Math.abs(el.currentTime - trackTime) > 0.55) {
          try {
            el.currentTime = trackTime;
          } catch {}
        }
        if (el.paused) el.play().catch(() => {});
      } else if (!el.paused) {
        el.pause();
      }
    });
  }, [
    project.audioTracks,
    project.settings.audioDucking,
    project.settings.duckingIntensity,
    currentTime,
    isPlaying,
    isMuted,
    volume
  ]);

  useEffect(() => {
    return () => {
      audioElsRef.current.forEach((el) => {
        el.pause();
        el.src = '';
      });
      audioElsRef.current.clear();
    };
  }, []);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const nextTime = Math.max(0, Math.min(totalDuration, timeSec));
      playbackTimeRef.current = nextTime;
      setCurrentTime(nextTime);
    },
    [totalDuration]
  );

  const handlePlayToggle = useCallback(() => {
    if (totalDuration <= 0) return;
    if (currentTime >= totalDuration - 0.05) {
      playbackTimeRef.current = 0;
      setCurrentTime(0);
      lastActiveItemIdRef.current = null;
    }
    setIsPlaying((prev) => !prev);
  }, [totalDuration, currentTime]);

  const handleStop = useCallback(() => {
    setIsPlaying(false);
    playbackTimeRef.current = 0;
    setCurrentTime(0);
    lastActiveItemIdRef.current = null;
  }, []);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!activeItem) {
      toast.showWarning('Ustaw kursor czasu na ujęciu, które chcesz rozciąć.');
      return;
    }
    let splitTargetTime = currentTime;
    const localOffset = currentTime - activeItem.timelineStart;
    if (localOffset < 0.2 || localOffset > activeItem.duration - 0.2) {
      splitTargetTime = activeItem.timelineStart + activeItem.duration / 2;
    }
    const ok = onSplitTimelineItem(activeItem.id, splitTargetTime);
    if (ok) {
      toast.showSuccess(`Rozcięto ujęcie w punkcie ${formatTimeSimple(splitTargetTime)}.`);
    } else {
      toast.showWarning('Ujęcie jest zbyt krótkie, aby je rozciąć.');
    }
  }, [activeItem, currentTime, onSplitTimelineItem, toast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.isContentEditable ||
        target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      const hasModifier = e.ctrlKey || e.metaKey;
      if (hasModifier && key === 'k') {
        e.preventDefault();
        handleSplitAtPlayhead();
        return;
      }
      if (hasModifier && key === 'd' && selectedItemId) {
        e.preventDefault();
        onDuplicateTimelineItem(selectedItemId);
        toast.showSuccess('Zduplikowano zaznaczone ujęcie.');
        return;
      }
      if (target.closest('button, a[href], [role="button"]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayToggle();
      } else if (!hasModifier && key === 'b') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTime - (e.shiftKey ? 1 : 1 / targetFps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTime + (e.shiftKey ? 1 : 1 / targetFps));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItemId) {
        e.preventDefault();
        onDeleteTimelineItem(selectedItemId);
        toast.showInfo('Usunięto ujęcie z osi czasu.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    handlePlayToggle,
    handleSplitAtPlayhead,
    handleSeek,
    currentTime,
    targetFps,
    selectedItemId,
    onDuplicateTimelineItem,
    onDeleteTimelineItem,
    toast
  ]);

  const handleTrackPointerSeek = (clientX: number, rect: DOMRect) => {
    if (totalDuration <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    handleSeek(ratio * totalDuration);
  };

  const beginTimelineTrim = (
    event: React.PointerEvent<HTMLDivElement>,
    item: TimelineItem,
    clip: MediaClip,
    edge: TimelineTrimEdge
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const trackWidth = videoTrackRef.current?.getBoundingClientRect().width || 0;
    if (trackWidth <= 0 || displayDuration <= 0) return;

    trimDragRef.current = {
      item,
      clip,
      edge,
      startX: event.clientX,
      secondsPerPixel: displayDuration / trackWidth
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedItemId(item.id);
  };

  const previewTimelineTrim = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = trimDragRef.current;
    if (!drag) return;
    setTrimPreview({
      itemId: drag.item.id,
      updates: trimTimelineItemAtEdge(
        drag.item,
        drag.clip,
        drag.edge,
        (event.clientX - drag.startX) * drag.secondsPerPixel
      )
    });
  };

  const finishTimelineTrim = (
    event: React.PointerEvent<HTMLDivElement>,
    commit: boolean
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = trimDragRef.current;
    if (!drag) return;

    const delta = (event.clientX - drag.startX) * drag.secondsPerPixel;
    if (commit && Math.abs(delta) >= 0.01) {
      onUpdateTimelineItem(
        drag.item.id,
        trimTimelineItemAtEdge(drag.item, drag.clip, drag.edge, delta)
      );
    }
    trimDragRef.current = null;
    setTrimPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const nudgeTimelineTrim = (
    event: React.KeyboardEvent<HTMLDivElement>,
    item: TimelineItem,
    clip: MediaClip,
    edge: TimelineTrimEdge
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const step = direction * (event.shiftKey ? 1 : 1 / targetFps);
    onUpdateTimelineItem(item.id, trimTimelineItemAtEdge(item, clip, edge, step));
  };

  const beginAudioEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    track: AudioTrackItem,
    mode: AudioTrackEditMode
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const laneWidth = audioTrackLaneRef.current?.getBoundingClientRect().width || 0;
    if (laneWidth <= 0 || displayDuration <= 0) return;

    audioDragRef.current = {
      track,
      mode,
      startX: event.clientX,
      secondsPerPixel: displayDuration / laneWidth
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const previewAudioEdit = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = audioDragRef.current;
    if (!drag) return;
    setAudioPreview({
      trackId: drag.track.id,
      updates: editAudioTrackInTimeline(
        drag.track,
        drag.mode,
        (event.clientX - drag.startX) * drag.secondsPerPixel,
        displayDuration
      )
    });
  };

  const finishAudioEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    commit: boolean
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = audioDragRef.current;
    if (!drag) return;

    const delta = (event.clientX - drag.startX) * drag.secondsPerPixel;
    if (commit && Math.abs(delta) >= 0.01) {
      onUpdateAudioTrack(
        drag.track.id,
        editAudioTrackInTimeline(drag.track, drag.mode, delta, displayDuration)
      );
    }
    audioDragRef.current = null;
    setAudioPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const nudgeAudioTrack = (
    event: React.KeyboardEvent<HTMLDivElement>,
    track: AudioTrackItem,
    mode: AudioTrackEditMode
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const step = direction * (event.shiftKey ? 1 : 1 / targetFps);
    onUpdateAudioTrack(track.id, editAudioTrackInTimeline(track, mode, step, displayDuration));
  };

  useEffect(() => {
    if (!isNewSeqOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsNewSeqOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNewSeqOpen]);

  const handleApplyDurationToAllImages = (dur: number) => {
    const imageIds = new Set(project.mediaLibrary.filter((m) => m.type === 'image').map((m) => m.id));
    const updated = sortedItems.map((it) =>
      imageIds.has(it.clipId)
        ? { ...it, duration: dur, sourceEnd: Number((it.sourceStart + dur).toFixed(2)) }
        : it
    );
    onReplaceTimelineItems(updated);
    toast.showSuccess(`Ustawiono ${dur.toFixed(1)}s dla wszystkich zdjęć na osi.`);
  };

  const toggleFullscreen = () => {
    if (!playerBoxRef.current) return;
    if (!document.fullscreenElement && !isFullscreen) {
      playerBoxRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const triggerQuickImport = () => quickImportRef.current?.click();

  const trackMinWidthPx = Math.max(320, displayItems.length * 80);
  const progressPct = totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

  const resourceNode = (
    <ResourceBrowser
      project={project}
      onAddClipToTimeline={(clip) => {
        onAddClipsToTimeline([clip]);
        toast.showSuccess(`Dodano „${clip.name}” na oś czasu.`);
      }}
      onImportClick={triggerQuickImport}
      onSelectColorPreset={(preset) => {
        onSelectColorPreset(preset);
        toast.showSuccess(`Zastosowano filtr: ${COLOR_GRADE_PRESETS[preset].name}`);
      }}
      onOpenSubtitles={onOpenSubtitles}
      onOpenAudioStudio={onOpenAudioStudio}
    />
  );

  const inspectorNode = (
    <ClipInspector
      selectedItem={selectedItem}
      selectedClip={selectedClip}
      canMovePrev={Boolean(selectedItem && sortedItems.findIndex((i) => i.id === selectedItem.id) > 0)}
      canMoveNext={Boolean(
        selectedItem &&
          sortedItems.findIndex((i) => i.id === selectedItem.id) < sortedItems.length - 1
      )}
      onUpdateItem={onUpdateTimelineItem}
      onDeleteItem={(id) => {
        onDeleteTimelineItem(id);
        toast.showInfo('Usunięto ujęcie z osi czasu.');
      }}
      onDuplicateItem={(id) => {
        onDuplicateTimelineItem(id);
        toast.showSuccess('Zduplikowano ujęcie na osi.');
      }}
      onMoveOrder={(dir) => {
        if (!selectedItem) return;
        const idx = sortedItems.findIndex((i) => i.id === selectedItem.id);
        const target = dir === 'prev' ? idx - 1 : idx + 1;
        if (target >= 0 && target < sortedItems.length) {
          onMoveTimelineItemOrder(idx, target);
        }
      }}
      onApplyDurationToAllImages={handleApplyDurationToAllImages}
    />
  );

  const timelineNode = (
    <div className="bg-[#15171B] border border-white/[0.08] rounded-xl p-2.5 sm:p-3 space-y-2">
      {/* Timeline Toolbar: Direct Import + Sequence + Primary Cut Actions + Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={isImporting}
            onClick={triggerQuickImport}
            className="h-8 px-2.5 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isImporting ? 'Wczytywanie...' : 'Dodaj plik'}</span>
          </button>

          <div className="flex items-center gap-1.5 bg-[#090A0C] border border-white/[0.08] rounded-lg px-2 h-8">
            <Film className="w-3.5 h-3.5 text-[#F2F3F5] shrink-0" />
            <select
              aria-label="Aktywna sekwencja"
              value={project.activeSequenceId}
              onChange={(e) => onSwitchSequence(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none max-w-[130px] cursor-pointer"
            >
              {project.sequences.map((seq) => (
                <option key={seq.id} value={seq.id} className="bg-[#15171B] text-white">
                  {seq.name} ({seq.aspectRatio})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setNewSeqName(`Sekwencja ${project.sequences.length + 1}`);
              setNewSeqAspect(aspectMode);
              setIsNewSeqOpen(true);
            }}
            className="h-8 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-zinc-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Utwórz nową sekwencję"
          >
            <Plus className="w-3.5 h-3.5 text-[#F2F3F5]" />
            <span className="hidden sm:inline">Sekwencja</span>
          </button>

          <div className="h-4 w-px bg-white/10 hidden sm:block mx-0.5" />

          <button
            type="button"
            onClick={handleSplitAtPlayhead}
            disabled={!activeItem}
            className="h-8 px-2.5 rounded-lg bg-[#202328] hover:bg-[#D5D8DE] hover:text-[#08090B] border border-white/[0.08] text-zinc-100 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors"
            title="Rozetnij ujęcie w miejscu kursora (Ctrl+K lub B)"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Rozetnij</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!selectedItem) return;
              onDuplicateTimelineItem(selectedItem.id);
              toast.showSuccess('Zduplikowano zaznaczone ujęcie.');
            }}
            disabled={!selectedItem}
            title="Klonuj ujęcie (Ctrl+D)"
            className="h-8 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-zinc-200 flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5 text-[#F2F3F5]" />
            <span className="hidden sm:inline">Klonuj</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!selectedItem) return;
              onDeleteTimelineItem(selectedItem.id);
              toast.showInfo('Usunięto ujęcie z osi.');
            }}
            disabled={!selectedItem}
            aria-label="Usuń zaznaczone ujęcie"
            className="h-8 px-2 rounded-lg bg-[#202328] hover:bg-rose-600 hover:text-white border border-white/[0.08] text-rose-300 flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Usuń</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="timeline-clip-count"
            className="text-[11px] font-mono tabular-nums text-zinc-400"
          >
            {displayItems.length} ujęć · {formatTimeSimple(displayDuration)}
          </span>
          <div className="flex items-center bg-[#090A0C] border border-white/[0.08] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.max(50, z - 25))}
              aria-label="Pomniejsz oś czasu"
              className="p-1 text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTimelineZoom(100)}
              aria-label="Dopasuj oś czasu do szerokości panelu"
              title="Dopasuj do panelu"
              className="p-1 text-zinc-400 hover:text-[#F2F3F5] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-mono tabular-nums text-zinc-200 min-w-[38px] text-center">
              {timelineZoom}%
            </span>
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.min(250, z + 25))}
              aria-label="Powiększ oś czasu"
              className="p-1 text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontally Scrollable Multi-Track Area */}
      <div className="w-full overflow-x-auto overflow-y-hidden custom-scrollbar pb-1 space-y-1.5 select-none">
        {displayDuration > 0 && (
          <div
            role="slider"
            tabIndex={0}
            aria-label="Kursor czasu na osi montażu"
            aria-valuemin={0}
            aria-valuemax={Number(displayDuration.toFixed(2))}
            aria-valuenow={Number(displayCurrentTime.toFixed(2))}
            style={{ width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setIsScrubbingRuler(true);
              handleTrackPointerSeek(e.clientX, e.currentTarget.getBoundingClientRect());
            }}
            onPointerMove={(e) => {
              if (!isScrubbingRuler) return;
              handleTrackPointerSeek(e.clientX, e.currentTarget.getBoundingClientRect());
            }}
            onPointerUp={(e) => {
              if (isScrubbingRuler) {
                e.currentTarget.releasePointerCapture?.(e.pointerId);
                setIsScrubbingRuler(false);
              }
            }}
            onPointerCancel={() => setIsScrubbingRuler(false)}
            className="relative h-6 bg-[#090A0C] rounded-md border border-white/[0.06] cursor-ew-resize overflow-hidden touch-none"
          >
            {timeRulerTicks.map((t) => (
              <div
                key={t}
                style={{ left: `${(t / displayDuration) * 100}%` }}
                className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
              >
                <span className="text-[9px] font-mono tabular-nums text-zinc-400 pl-1 pt-0.5 leading-none">
                  {formatTimeSimple(t)}
                </span>
                <span className="w-px h-1.5 bg-zinc-600" />
              </div>
            ))}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[#F2F3F5] pointer-events-none"
              style={{ left: `${(displayCurrentTime / displayDuration) * 100}%` }}
            >
              <span className="block w-2.5 h-2 -ml-[4px] bg-[#F2F3F5] rounded-b-sm" />
            </div>
          </div>
        )}

        {/* TRACK 1: VIDEO & PHOTOS */}
        <div
          data-testid="video-timeline-track"
          ref={videoTrackRef}
          style={{ width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }}
          onClick={(e) => handleTrackPointerSeek(e.clientX, e.currentTarget.getBoundingClientRect())}
          onTouchStart={(e) => {
            if (e.touches[0]) {
              handleTrackPointerSeek(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              handleTrackPointerSeek(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }
          }}
          className="relative h-16 sm:h-[72px] bg-[#090A0C] rounded-xl border border-white/[0.08] overflow-hidden flex cursor-pointer touch-none"
        >
          {displayItems.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
              Brak ujęć na osi czasu — kliknij „+ Dodaj plik” powyżej
            </div>
          ) : (
            displayItems.map((item, idx) => {
              const clip = clipMap.get(item.clipId);
              const widthPct =
                displayDuration > 0 ? (item.duration / displayDuration) * 100 : 100 / displayItems.length;
              const isSelected = item.id === selectedItemId;
              const isTrimming = trimDragRef.current?.item.id === item.id;
              const trimEdges: TimelineTrimEdge[] =
                clip?.type === 'video' ? ['start', 'end'] : clip?.type === 'image' ? ['end'] : [];

              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDraggedIdx(idx);
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIdx !== idx) setDragOverIdx(idx);
                  }}
                  onDragLeave={() => setDragOverIdx(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const from = Number(e.dataTransfer.getData('text/plain'));
                    setDraggedIdx(null);
                    setDragOverIdx(null);
                    if (!Number.isNaN(from) && from !== idx) {
                      onMoveTimelineItemOrder(from, idx);
                      toast.showSuccess(`Przeniesiono ujęcie na pozycję #${idx + 1}.`);
                    }
                  }}
                  style={{ width: `${widthPct}%`, minWidth: '58px' }}
                  className={`h-full shrink-0 relative border-r border-black/60 overflow-hidden transition-colors ${
                    draggedIdx === idx ? 'opacity-40' : ''
                  } ${
                    dragOverIdx === idx ? 'ring-2 ring-inset ring-amber-400' : ''
                  } ${
                    isSelected
                      ? 'ring-2 ring-inset ring-[#D5D8DE] z-10'
                      : 'bg-[#202328]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedItemId(item.id);
                      handleSeek(item.timelineStart);
                    }}
                    className={`absolute inset-0 w-full h-full text-left p-1.5 flex flex-col justify-between overflow-hidden cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected ? 'bg-[#202328]/70' : 'bg-[#202328]/20 hover:bg-[#2A2D32]/50'
                    }`}
                    aria-label={`Ujęcie ${idx + 1}: ${clip?.name || 'Ujęcie'}, ${formatTimeSimple(item.duration)}`}
                  >
                    {clip?.thumbnailUrl && (
                      <div
                        className="absolute inset-0 bg-cover bg-center opacity-35 pointer-events-none"
                        style={{ backgroundImage: `url(${clip.thumbnailUrl})` }}
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/60 pointer-events-none" />

                    <div className="relative z-10 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                      <span className="text-zinc-200 font-semibold flex items-center gap-1">
                        <span>#{idx + 1}</span>
                        {(item.transitionIn !== 'cut' || item.titleCard?.enabled || item.outroCard?.enabled) && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#F2F3F5]"
                            title={`Przejście: ${item.transitionIn}`}
                          />
                        )}
                      </span>
                      <span className="text-[#F2F3F5] font-semibold">{formatTimeSimple(item.duration)}</span>
                    </div>

                    <p className="relative z-10 text-[11px] font-medium text-white truncate">
                      {clip?.name || 'Ujęcie'}
                    </p>
                  </button>

                  {clip &&
                    trimEdges.map((edge) => (
                      <div
                        key={edge}
                        role="slider"
                        tabIndex={0}
                        aria-label={`Przytnij ${edge === 'start' ? 'początek' : 'koniec'} ${clip.type === 'image' ? 'zdjęcia' : 'klipu'} ${clip.name}`}
                        aria-valuemin={0}
                        aria-valuemax={clip.type === 'image' ? 20 : clip.duration}
                        aria-valuenow={edge === 'start' ? item.sourceStart : item.sourceEnd}
                        title={`Przeciągnij, aby przyciąć ${edge === 'start' ? 'początek' : 'koniec'} klipu`}
                        onPointerDown={(event) => beginTimelineTrim(event, item, clip, edge)}
                        onPointerMove={previewTimelineTrim}
                        onPointerUp={(event) => finishTimelineTrim(event, true)}
                        onPointerCancel={(event) => finishTimelineTrim(event, false)}
                        onLostPointerCapture={(event) => {
                          if (trimDragRef.current?.item.id === item.id) {
                            finishTimelineTrim(event, false);
                          }
                        }}
                        onKeyDown={(event) => nudgeTimelineTrim(event, item, clip, edge)}
                        onClick={(event) => event.stopPropagation()}
                        className={`absolute top-0 bottom-0 z-30 w-3 cursor-ew-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white ${
                          edge === 'start' ? 'left-0' : 'right-0'
                        } ${
                          isTrimming
                            ? 'bg-[#F2F3F5]/60'
                            : isSelected
                              ? 'bg-[#F2F3F5]/50'
                              : 'bg-transparent hover:bg-[#F2F3F5]/45'
                        }`}
                      />
                    ))}
                </div>
              );
            })
          )}

          {totalDuration > 0 && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[#F2F3F5] pointer-events-none z-20"
              style={{ left: `${(displayCurrentTime / displayDuration) * 100}%` }}
            />
          )}
        </div>

        {/* TRACK 2: AUDIO & VOICEOVER */}
        <section className="space-y-1" aria-label="Ścieżki audio na osi czasu">
          <div className="h-6 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <Music className="w-3.5 h-3.5 text-[#F2F3F5]" />
              <span className="font-medium text-zinc-300">Audio ({displayAudioTracks.length})</span>
              <span className="hidden sm:inline text-[10px] text-zinc-500">
                Przeciągnij klip, aby przesunąć · uchwyt, aby przyciąć
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenAudioStudio}
              className="text-[11px] font-semibold text-[#F2F3F5] hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
            >
              + Audio
            </button>
          </div>

          {displayAudioTracks.length === 0 ? (
            <button
              type="button"
              onClick={onOpenAudioStudio}
              className="w-full h-8 rounded-lg border border-dashed border-white/[0.08] text-[11px] text-zinc-400 hover:text-[#F2F3F5] cursor-pointer"
            >
              Dodaj podkład muzyczny lub nagraj lektora
            </button>
          ) : (
            <div
              ref={audioTrackLaneRef}
              style={{ width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }}
              className="space-y-1"
            >
              {displayAudioTracks.map((track) => {
                const sourceDuration = track.sourceDuration || track.duration;
                const leftPct =
                  displayDuration > 0 ? (track.timelineStart / displayDuration) * 100 : 0;
                const widthPct =
                  displayDuration > 0 ? (track.duration / displayDuration) * 100 : 100;
                const maxStart = Math.max(0, displayDuration - track.duration);

                return (
                  <div
                    key={track.id}
                    className="h-8 relative rounded-lg border border-white/[0.06] bg-[#090A0C] overflow-hidden"
                  >
                    <div
                      style={{
                        left: `${leftPct}%`,
                        width: `max(${widthPct}%, 76px)`
                      }}
                      className={`absolute inset-y-0 rounded-md border ${
                        track.trackType === 'voiceover'
                          ? 'bg-amber-950/70 border-amber-500/40 text-amber-100'
                          : 'bg-[#202328]/90 border-white/15 text-zinc-100'
                      } ${track.muted ? 'opacity-50' : ''}`}
                    >
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label={`Przesuń ścieżkę audio ${track.name}`}
                        aria-valuemin={0}
                        aria-valuemax={maxStart}
                        aria-valuenow={track.timelineStart}
                        title={`Przesuń ${track.name} (strzałki: klatka, Shift+strzałka: sekunda)`}
                        onPointerDown={(event) => beginAudioEdit(event, track, 'move')}
                        onPointerMove={previewAudioEdit}
                        onPointerUp={(event) => finishAudioEdit(event, true)}
                        onPointerCancel={(event) => finishAudioEdit(event, false)}
                        onLostPointerCapture={(event) => {
                          if (audioDragRef.current?.track.id === track.id) {
                            finishAudioEdit(event, false);
                          }
                        }}
                        onKeyDown={(event) => nudgeAudioTrack(event, track, 'move')}
                        className="absolute inset-y-0 left-0 right-[42px] flex items-center gap-1.5 px-2 cursor-grab active:cursor-grabbing touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                      >
                        {track.trackType === 'voiceover' ? (
                          <Mic className="w-3 h-3 text-amber-300 shrink-0" />
                        ) : (
                          <Music className="w-3 h-3 text-[#F2F3F5] shrink-0" />
                        )}
                        <span className="truncate text-[10px] font-medium">{track.name}</span>
                        <span className="hidden sm:inline shrink-0 text-[9px] font-mono tabular-nums opacity-70">
                          {formatTimeSimple(track.timelineStart)} · {formatTimeSimple(track.duration)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          onUpdateAudioTrack(track.id, { muted: !track.muted });
                        }}
                        aria-label={track.muted ? `Odcisz ${track.name}` : `Wycisz ${track.name}`}
                        className="absolute right-7 top-0 h-full w-4 flex items-center justify-center hover:text-white"
                      >
                        {track.muted ? (
                          <VolumeX className="w-3 h-3 text-rose-300" />
                        ) : (
                          <Volume2 className="w-3 h-3 text-[#F2F3F5]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          onRemoveAudioTrack(track.id);
                        }}
                        aria-label={`Usuń ścieżkę ${track.name}`}
                        className="absolute right-3.5 top-0 h-full w-3.5 flex items-center justify-center text-rose-300 hover:text-rose-200"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label={`Przytnij koniec ścieżki audio ${track.name}`}
                        aria-valuemin={Math.min(0.2, sourceDuration)}
                        aria-valuemax={sourceDuration}
                        aria-valuenow={track.duration}
                        title="Przeciągnij, aby skrócić lub wydłużyć klip audio"
                        onPointerDown={(event) => beginAudioEdit(event, track, 'trim')}
                        onPointerMove={previewAudioEdit}
                        onPointerUp={(event) => finishAudioEdit(event, true)}
                        onPointerCancel={(event) => finishAudioEdit(event, false)}
                        onLostPointerCapture={(event) => {
                          if (audioDragRef.current?.track.id === track.id) {
                            finishAudioEdit(event, false);
                          }
                        }}
                        onKeyDown={(event) => nudgeAudioTrack(event, track, 'trim')}
                        className="absolute top-0 bottom-0 right-0 z-10 w-3 cursor-ew-resize touch-none bg-transparent hover:bg-white/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* TRACK 3: TIMED SUBTITLE SEGMENTS */}
        <section className="space-y-1" aria-label="Ścieżka napisów na osi czasu">
          <div className="h-5 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <Sparkles className="w-3.5 h-3.5 text-[#D0D3DA]" />
              <span className="font-medium text-zinc-300">Napisy ({project.textLayers.length})</span>
            </div>
            <button
              type="button"
              onClick={onOpenSubtitles}
              className="text-[11px] font-semibold text-[#D0D3DA] hover:text-white cursor-pointer shrink-0"
            >
              Edytuj napisy
            </button>
          </div>

          <div
            style={{ width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }}
            className="relative h-9 bg-[#090A0C] rounded-lg border border-white/[0.06] overflow-hidden"
          >
            {project.textLayers.length === 0 ? (
              <button
                type="button"
                onClick={onOpenSubtitles}
                className="w-full h-full px-3 flex items-center justify-center text-[11px] text-zinc-500 hover:text-[#D0D3DA] cursor-pointer"
              >
                Brak segmentów — dodaj napisy ręcznie, zaimportuj SRT lub użyj AI
              </button>
            ) : (
              project.textLayers.map((tl) => {
                const leftPct = displayDuration > 0
                  ? Math.max(0, Math.min(100, (tl.timelineStart / displayDuration) * 100))
                  : 0;
                const widthPct = displayDuration > 0
                  ? Math.max(0, Math.min(100 - leftPct, (tl.duration / displayDuration) * 100))
                  : 8;
                const isActive = currentTime >= tl.timelineStart && currentTime < tl.timelineStart + tl.duration;
                return (
                  <button
                    key={tl.id}
                    type="button"
                    title={`${formatTimeSimple(tl.timelineStart)} · ${formatTimeSimple(tl.duration)} — ${tl.text}`}
                    aria-label={`Przejdź do napisu: ${tl.text}`}
                    aria-pressed={isActive}
                    onClick={() => {
                      handleSeek(tl.timelineStart);
                      onOpenSubtitles();
                    }}
                    style={{
                      left: `${leftPct}%`,
                      width: `max(${widthPct}%, 54px)`
                    }}
                    className={`absolute top-1 bottom-1 z-10 px-2 rounded-md border text-[10px] text-left truncate cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#D0D3DA]/30 border-[#D0D3DA] text-white'
                        : 'bg-[#D0D3DA]/12 border-[#D0D3DA]/35 text-zinc-100 hover:bg-[#D0D3DA]/25'
                    }`}
                  >
                    {tl.text}
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#090A0C] p-1.5 sm:p-2 gap-1.5 sm:gap-2">
      <input
        ref={quickImportRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* TOP AREA: Desktop 3-Column / Mobile Sticky Player */}
      <div className={`flex-1 min-h-0 ${mobileDockTab === 'inspector' || mobileDockTab === 'resources' ? 'hidden' : 'flex'} lg:flex flex-col lg:flex-row gap-2 overflow-hidden`}>
        <div className="hidden lg:block w-[220px] 2xl:w-[260px] shrink-0 h-full overflow-hidden">
          {resourceNode}
        </div>

        {/* Center Monitor */}
        <div
          ref={playerBoxRef}
          className={`flex-1 min-w-0 min-h-[clamp(128px,30dvh,250px)] lg:min-h-0 bg-[#15171B] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden ${
            isFullscreen ? 'fixed inset-0 z-[70] rounded-none border-none bg-black' : ''
          }`}
        >
          {/* Compact Monitor Top Strip */}
          <div className="h-8 px-3 border-b border-white/[0.08] flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-medium text-zinc-200 truncate">
                {activeClip ? activeClip.name : 'Podgląd montażu'}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {(['16:9', '9:16', '1:1'] as AspectRatioMode[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onChangeAspectRatio(ratio)}
                  className={`min-h-7 min-w-8 px-2 py-1 rounded-md font-mono text-[11px] cursor-pointer transition-colors ${
                    aspectMode === ratio
                      ? 'bg-[#D5D8DE] text-[#08090B] font-bold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          {/* Preview Stage */}
          <div className="flex-1 min-h-0 w-full bg-[#090A0C] flex items-center justify-center p-2 sm:p-3 overflow-hidden relative">
            <div
              data-testid="preview-canvas-stage"
              className={`relative max-h-full max-w-full bg-black overflow-hidden rounded-lg border border-white/10 shadow-2xl flex items-center justify-center ${
                aspectMode === '9:16'
                  ? 'aspect-[9/16] h-full'
                  : aspectMode === '1:1'
                  ? 'aspect-square h-full'
                  : aspectMode === '4:3'
                  ? 'aspect-[4/3] h-full'
                  : 'aspect-video w-full'
              }`}
            >
              {/* Blurred Background when fitMode === 'blur' */}
              {activeItem?.fitMode === 'blur' && (
                activeClip?.thumbnailUrl || (activeClip?.type === 'image' && activeSourceUrl) ? (
                  <img
                    src={activeClip?.thumbnailUrl || activeSourceUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-45 scale-[1.15] pointer-events-none"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-br from-[#D5D8DE]/20 via-[#15171B] to-black pointer-events-none"
                  />
                )
              )}

              <video
                ref={videoRef}
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  if (pendingSeekRef.current !== null && Number.isFinite(pendingSeekRef.current)) {
                    const target = pendingSeekRef.current;
                    pendingSeekRef.current = null;
                    try {
                      vid.currentTime =
                        Number.isFinite(vid.duration) && vid.duration > 0
                          ? Math.min(vid.duration - 0.03, target)
                          : target;
                    } catch {}
                  }
                }}
                onLoadedData={(e) => {
                  const vid = e.currentTarget;
                  if (isPlaying && vid.paused) {
                    vid.play().catch(() => {});
                  }
                }}
                style={{
                  filter: combinedFilterCss,
                  transform: `scale(${activeItem?.scale || 1}) rotate(${activeItem?.rotation || 0}deg)`
                }}
                className={`relative z-10 w-full h-full pointer-events-none ${
                  activeClip?.type === 'video' ? 'block' : 'hidden'
                } ${activeItem?.fitMode === 'fill' ? 'object-cover' : 'object-contain'}`}
              />

              {activeClip?.type === 'image' && activeSourceUrl && (
                <img
                  src={activeSourceUrl}
                  alt={activeClip.name}
                  referrerPolicy="no-referrer"
                  style={{
                    filter: combinedFilterCss,
                    transform: `scale(${
                      (activeItem?.scale || 1) *
                      (activeItem
                        ? 1 +
                          Math.min(
                            1,
                            Math.max(0, currentTime - activeItem.timelineStart) /
                              Math.max(0.1, activeItem.duration)
                          ) *
                            0.045
                        : 1)
                    }) rotate(${activeItem?.rotation || 0}deg)`
                  }}
                  className={`relative z-10 w-full h-full pointer-events-none ${
                    activeItem?.fitMode === 'fill' ? 'object-cover' : 'object-contain'
                  }`}
                />
              )}

              {!activeClip && (
                <div className="relative z-10 text-center px-5 space-y-3">
                  <p className="text-sm font-semibold text-zinc-200">Oś czasu jest pusta</p>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={triggerQuickImport}
                    className="px-4 py-2 rounded-xl bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-xs font-bold cursor-pointer"
                  >
                    Dodaj film lub zdjęcie
                  </button>
                </div>
              )}

              {/* Vignette */}
              {project.settings.colorGrade.vignette > 0 && (
                <div
                  className="absolute inset-0 z-20 pointer-events-none"
                  style={{
                    background: `radial-gradient(circle, transparent ${Math.max(
                      25,
                      95 - project.settings.colorGrade.vignette * 0.65
                    )}%, rgba(0,0,0,${(project.settings.colorGrade.vignette / 100) * 0.8}) 100%)`
                  }}
                />
              )}

              {/* Transition Overlay */}
              {transitionVisual.overlayColor && (
                <div
                  className="absolute inset-0 z-20 pointer-events-none"
                  style={{ background: transitionVisual.overlayColor }}
                />
              )}

              {/* Letterbox Bars */}
              {project.settings.letterbox !== 'none' && (
                <>
                  <div
                    className="absolute top-0 inset-x-0 bg-black z-20 pointer-events-none"
                    style={{ height: project.settings.letterbox === '2.39:1' ? '12%' : '6%' }}
                  />
                  <div
                    className="absolute bottom-0 inset-x-0 bg-black z-20 pointer-events-none"
                    style={{ height: project.settings.letterbox === '2.39:1' ? '12%' : '6%' }}
                  />
                </>
              )}

              {/* Title Card */}
              {activeTitleCard && (
                <div
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center pointer-events-none"
                  style={{ backgroundColor: activeTitleCard.backgroundColor || 'rgba(16,17,20,0.42)' }}
                >
                  <h3 className="text-lg sm:text-2xl font-bold tracking-wide text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                    {activeTitleCard.text}
                  </h3>
                  {activeTitleCard.subtitle && (
                    <p className="text-xs sm:text-sm text-[#F2F3F5] font-medium mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                      {activeTitleCard.subtitle}
                    </p>
                  )}
                </div>
              )}

              {/* Outro Card */}
              {activeOutroCard && (
                <div
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center pointer-events-none"
                  style={{ backgroundColor: activeOutroCard.backgroundColor || 'rgba(16,17,20,0.68)' }}
                >
                  <h3 className="text-lg sm:text-2xl font-bold tracking-wide text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                    {activeOutroCard.text}
                  </h3>
                  {activeOutroCard.subtitle && (
                    <p className="text-xs sm:text-sm text-[#F2F3F5] font-medium mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                      {activeOutroCard.subtitle}
                    </p>
                  )}
                </div>
              )}

              {/* Live Wrapped Polish Subtitles */}
              {activeSubs.map((sub) => {
                const wrappedLines = wrapSubtitleLines(sub.text, aspectMode === '9:16' ? 26 : 42);
                return (
                  <div
                    key={sub.id}
                    style={{ top: `${Math.max(10, Math.min(90, sub.positionY * 100))}%` }}
                    className="absolute inset-x-4 -translate-y-1/2 z-30 text-center pointer-events-none"
                  >
                    <span
                      style={{
                        color: sub.color,
                        backgroundColor: sub.backgroundColor
                      }}
                      className={`inline-block px-3 py-1 rounded-lg text-xs sm:text-sm font-semibold leading-snug ${
                        sub.style === 'karaoke' ? 'border border-[#F2F3F5]/60' : ''
                      }`}
                    >
                      {wrappedLines.map((line, lineIdx) => (
                        <React.Fragment key={lineIdx}>
                          {lineIdx > 0 && <br />}
                          {line}
                        </React.Fragment>
                      ))}
                    </span>
                  </div>
                );
              })}

              {/* Watermark Preview */}
              {project.settings.watermarkText?.trim() && (
                <div className="absolute top-3 right-3.5 z-30 pointer-events-none text-[11px] font-semibold text-white/55 drop-shadow">
                  {project.settings.watermarkText.trim()}
                </div>
              )}
            </div>
          </div>

          {/* Direct Player Progress Scrubber + Transport Controls */}
          <div className="border-t border-white/[0.08] bg-[#15171B] shrink-0">
            <div className="px-3 pt-2 pb-1 flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={Math.max(0.1, totalDuration)}
                step={0.02}
                disabled={totalDuration <= 0}
                value={Math.min(totalDuration, currentTime)}
                aria-label="Suwak postępu odtwarzania"
                onChange={(e) => handleSeek(parseFloat(e.target.value))}
                style={{
                  background: `linear-gradient(to right, #D5D8DE ${progressPct}%, rgba(255,255,255,0.12) ${progressPct}%)`
                }}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#F2F3F5] disabled:opacity-40"
              />
            </div>

            <div className="px-2.5 pb-2 pt-0.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label="Zatrzymaj i wróć na początek"
                  className="w-8 h-8 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>

                <button
                  type="button"
                  disabled={totalDuration === 0}
                  onClick={() => handleSeek(currentTime - 1)}
                  aria-label="Cofnij o 1 sekundę"
                  className="h-8 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer disabled:opacity-40"
                >
                  -1s
                </button>

                <button
                  type="button"
                  onClick={handlePlayToggle}
                  disabled={totalDuration === 0}
                  aria-label={isPlaying ? 'Pauza' : 'Odtwórz'}
                  className="h-8 px-3.5 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 fill-current" />
                      <span>Pauza</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Odtwórz</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={totalDuration === 0}
                  onClick={() => handleSeek(currentTime + 1)}
                  aria-label="Przewiń o 1 sekundę"
                  className="h-8 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer disabled:opacity-40"
                >
                  +1s
                </button>

                <span
                  data-testid="player-timecode"
                  className="font-mono text-xs tabular-nums text-zinc-200 px-1.5"
                >
                  <span className="text-[#F2F3F5] font-semibold">{formatTimePrecise(currentTime)}</span>
                  <span className="text-zinc-500 mx-1">/</span>
                  <span className="text-zinc-400">{formatTimePrecise(totalDuration)}</span>
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsColorDrawerOpen((p) => !p)}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isColorDrawerOpen
                      ? 'bg-[#D5D8DE]/15 border-[#D5D8DE] text-[#F2F3F5]'
                      : 'bg-[#202328] border-white/[0.08] text-zinc-200 hover:text-white'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Kolory</span>
                </button>

                <div className="hidden sm:flex items-center gap-1.5 bg-[#202328] border border-white/[0.08] rounded-lg px-2 h-8">
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted ? 'Odcisz podgląd' : 'Wycisz podgląd'}
                    className="text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-[#F2F3F5]" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    aria-label="Głośność podglądu"
                    onChange={(e) => {
                      setVolume(parseFloat(e.target.value));
                      if (isMuted) setIsMuted(false);
                    }}
                    onPointerUp={(e) => onUpdatePreviewVolume(parseFloat(e.currentTarget.value))}
                    onKeyUp={(e) => onUpdatePreviewVolume(parseFloat(e.currentTarget.value))}
                    className="w-16 accent-[#D5D8DE] cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'Zamknij pełny ekran' : 'Pełny ekran'}
                  className="w-8 h-8 rounded-lg bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Right Inspector */}
        <div className="hidden lg:block w-[220px] 2xl:w-[260px] shrink-0 h-full overflow-hidden">
          {inspectorNode}
        </div>
      </div>

      {/* Collapsible Color Grading Drawer */}
      {isColorDrawerOpen && (
        <div className="bg-[#15171B] border border-white/[0.08] rounded-xl p-3 space-y-3 shrink-0 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Korekcja barwna projektu</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectColorPreset('none')}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Resetuj
              </button>
              <button
                type="button"
                onClick={() => setIsColorDrawerOpen(false)}
                aria-label="Zamknij korekcję kolorów"
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
            {(
              [
                { key: 'brightness', label: 'Jasność', min: 70, max: 135, suffix: '%' },
                { key: 'contrast', label: 'Kontrast', min: 70, max: 150, suffix: '%' },
                { key: 'saturation', label: 'Nasycenie', min: 0, max: 180, suffix: '%' },
                { key: 'warmth', label: 'Temperatura', min: -40, max: 40, suffix: '' },
                { key: 'vignette', label: 'Winieta', min: 0, max: 90, suffix: '%' }
              ] as const
            ).map((ctrl) => (
              <div key={ctrl.key} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-300">{ctrl.label}</span>
                  <span className="font-mono tabular-nums text-[#F2F3F5]">
                    {project.settings.colorGrade[ctrl.key]}
                    {ctrl.suffix}
                  </span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  value={project.settings.colorGrade[ctrl.key]}
                  aria-label={ctrl.label}
                  onChange={(e) =>
                    onUpdateColorGrade({ [ctrl.key]: parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-[#D5D8DE] cursor-pointer"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mobile workspace modes: full-screen preview, timeline, clip inspector or media. */}
      <div className={`lg:hidden flex flex-col gap-1.5 mobile-workspace-dock ${
        mobileDockTab === 'timeline' ? 'shrink-0 max-h-[46dvh]' :
        mobileDockTab === 'preview' ? 'shrink-0' : 'flex-1 min-h-0 mobile-workspace-dock--expanded'
      }`}>
        <div className="grid grid-cols-4 gap-1 bg-[#15171B] p-1 rounded-xl border border-white/[0.08] shrink-0">
          {(
            [
              { id: 'preview', label: 'Podgląd', icon: Play },
              { id: 'timeline', label: 'Oś czasu', icon: Layers },
              { id: 'inspector', label: 'Klip', icon: Sliders },
              { id: 'resources', label: 'Media', icon: Palette }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mobileDockTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileDockTab(tab.id)}
                aria-pressed={active}
                className={`min-h-[44px] px-1.5 rounded-lg text-[11px] font-medium flex flex-col items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  active ? 'bg-[#D5D8DE] text-[#08090B] font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate dock-tab-label">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {mobileDockTab !== 'preview' && (
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {mobileDockTab === 'timeline' && timelineNode}
            {mobileDockTab === 'inspector' && <div className="h-full min-h-[220px]">{inspectorNode}</div>}
            {mobileDockTab === 'resources' && <div className="h-full min-h-[220px]">{resourceNode}</div>}
          </div>
        )}
      </div>

      {/* DESKTOP TIMELINE (md+) */}
      <div className="hidden lg:block shrink-0">{timelineNode}</div>

      {/* New Sequence Modal */}
      {isNewSeqOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nowa sekwencja"
          className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsNewSeqOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#15171B] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Nowa sekwencja montażowa</h2>
              <button
                type="button"
                onClick={() => setIsNewSeqOpen(false)}
                aria-label="Zamknij"
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="seq-name" className="block text-zinc-400 mb-1">
                  Nazwa sekwencji
                </label>
                <input
                  id="seq-name"
                  type="text"
                  value={newSeqName}
                  onChange={(e) => setNewSeqName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
                />
              </div>
              <div>
                <span className="block text-zinc-400 mb-1">Proporcje</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['16:9', '9:16', '1:1'] as AspectRatioMode[]).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => setNewSeqAspect(ar)}
                      className={`py-2 rounded-lg font-mono font-semibold cursor-pointer ${
                        newSeqAspect === ar
                          ? 'bg-[#D5D8DE] text-[#08090B]'
                          : 'bg-[#202328] text-zinc-300'
                      }`}
                    >
                      {ar}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setIsNewSeqOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[#202328] text-zinc-300 text-xs cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  onCreateSequence(newSeqName, newSeqAspect);
                  setIsNewSeqOpen(false);
                  toast.showSuccess(`Utworzono sekwencję „${newSeqName}” (${newSeqAspect}).`);
                }}
                className="px-4 py-2 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-xs font-bold cursor-pointer"
              >
                Utwórz
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
