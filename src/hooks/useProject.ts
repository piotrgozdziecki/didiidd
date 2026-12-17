import { useState, useCallback, useRef, useEffect } from 'react';
import type {
  AspectRatioMode,
  AudioTrackItem,
  ColorAdjustments,
  ColorGradePreset,
  MediaClip,
  ProjectSettings,
  ProjectState,
  TextLayer,
  TimelineItem
} from '../types/project';
import {
  COLOR_GRADE_PRESETS,
  flushActiveSequence,
  findAudioSourceClip,
  migrateProjectToLatest,
  rehydrateMediaRefs,
  reorderTimelineItems,
  removeMediaClipsFromProject,
  resequenceTimelineItems,
  sanitizeProjectForStorage,
  splitTimelineItemAtTime,
  switchProjectSequence,
  syncMediaUsage,
  type LiveAudioHandle,
  type LiveClipHandle
} from '../core/timelineEngine';
import { createDemoProject, createEmptyProject } from '../core/demoProject';
import { studioStorage, urlRegistry } from '../core/storage';
import { collectProjectMediaBlobs } from '../core/projectMediaPersistence';
import { useStudioToast } from '../components/common/ToastContext';

export function useProject() {
  const { showError } = useStudioToast();
  const [project, setProject] = useState<ProjectState>(() => createDemoProject());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const liveMediaRef = useRef<Map<string, LiveClipHandle>>(new Map());
  const liveAudioRef = useRef<Map<string, LiveAudioHandle>>(new Map());
  const historyRef = useRef<ProjectState[]>([sanitizeProjectForStorage(project)]);
  const pointerRef = useRef<number>(0);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const cacheLiveRefs = useCallback((state: ProjectState) => {
    for (const clip of state.mediaLibrary) {
      const prev = liveMediaRef.current.get(clip.id) || {};
      const next: LiveClipHandle = {
        file: clip.file || prev.file,
        objectUrl:
          clip.objectUrl && urlRegistry.isAlive(clip.objectUrl) ? clip.objectUrl : prev.objectUrl,
        thumbnailUrl: clip.thumbnailUrl || prev.thumbnailUrl
      };
      if (!next.objectUrl && next.file) {
        try {
          next.objectUrl = urlRegistry.create(next.file);
        } catch {}
      }
      liveMediaRef.current.set(clip.id, next);
    }

    const allAudioTracks = Array.from(
      new Map(
        [...state.audioTracks, ...state.sequences.flatMap((sequence) => sequence.audioTracks)]
          .map((track) => [track.id, track])
      ).values()
    );

    for (const track of allAudioTracks) {
      const prev = liveAudioRef.current.get(track.id) || {};
      const next: LiveAudioHandle = {
        file: track.file || prev.file,
        objectUrl:
          track.objectUrl && urlRegistry.isAlive(track.objectUrl)
            ? track.objectUrl
            : prev.objectUrl
      };
      if (!next.objectUrl && next.file) {
        try {
          next.objectUrl = urlRegistry.create(next.file);
        } catch {}
      }
      liveAudioRef.current.set(track.id, next);
    }
  }, []);

  // Keep deleted assets alive while any undo/redo snapshot can still restore them.
  const pruneHistoryAssets = useCallback((snapshots: ProjectState[]) => {
    const retainedClipIds = new Set<string>();
    const retainedAudioTrackIds = new Set<string>();

    snapshots.forEach((snapshot) => {
      snapshot.mediaLibrary.forEach((clip) => retainedClipIds.add(clip.id));
      snapshot.audioTracks.forEach((track) => retainedAudioTrackIds.add(track.id));
      snapshot.sequences.forEach((sequence) =>
        sequence.audioTracks.forEach((track) => retainedAudioTrackIds.add(track.id))
      );
    });

    const retainedUrls = new Set<string>();
    retainedClipIds.forEach((id) => {
      const url = liveMediaRef.current.get(id)?.objectUrl;
      if (url) retainedUrls.add(url);
    });
    retainedAudioTrackIds.forEach((id) => {
      const url = liveAudioRef.current.get(id)?.objectUrl;
      if (url) retainedUrls.add(url);
    });

    liveMediaRef.current.forEach((handle, id) => {
      if (retainedClipIds.has(id)) return;
      if (handle.objectUrl && !retainedUrls.has(handle.objectUrl)) {
        urlRegistry.release(handle.objectUrl);
      }
      liveMediaRef.current.delete(id);
      void studioStorage.deleteMediaBlob(id);
    });

    liveAudioRef.current.forEach((handle, id) => {
      if (retainedAudioTrackIds.has(id)) return;
      if (handle.objectUrl && !retainedUrls.has(handle.objectUrl)) {
        urlRegistry.release(handle.objectUrl);
      }
      liveAudioRef.current.delete(id);
      void studioStorage.deleteMediaBlob(id);
    });
  }, []);

  // Load saved IndexedDB draft on first mount & restore media blobs
  useEffect(() => {
    let active = true;
    studioStorage.loadProjectDraft().then(async (saved) => {
      if (!active) return;
      if (saved) {
        const migrated = migrateProjectToLatest(saved);
        if (migrated) {
          const restoredClips = await Promise.all(
            migrated.mediaLibrary.map(async (clip) => {
              if (clip.objectUrl && urlRegistry.isAlive(clip.objectUrl)) return clip;
              const blob = await studioStorage.getMediaBlob(clip.id);
              if (blob && blob.size > 0) {
                const file = new File([blob], clip.name, {
                  type: blob.type || clip.mimeType || 'video/mp4'
                });
                const freshUrl = urlRegistry.create(file);
                return {
                  ...clip,
                  file,
                  objectUrl: freshUrl,
                  thumbnailUrl: clip.thumbnailUrl || (clip.type === 'image' ? freshUrl : '')
                };
              }
              return clip;
            })
          );

          const allAudioTracks = Array.from(
            new Map(
              [...migrated.audioTracks, ...migrated.sequences.flatMap((sequence) => sequence.audioTracks)]
                .map((track) => [track.id, track])
            ).values()
          );
          const restoredAllAudio = await Promise.all(
            allAudioTracks.map(async (track) => {
              const sourceClip = findAudioSourceClip(track, restoredClips);
              if (sourceClip?.objectUrl) {
                return {
                  ...track,
                  mediaClipId: sourceClip.id,
                  file: sourceClip.file,
                  objectUrl: sourceClip.objectUrl
                };
              }
              if (track.objectUrl && urlRegistry.isAlive(track.objectUrl)) return track;
              const blob = await studioStorage.getMediaBlob(track.id);
              if (blob && blob.size > 0) {
                const file = new File([blob], track.name, { type: blob.type || 'audio/webm' });
                const freshUrl = urlRegistry.create(file);
                return { ...track, file, objectUrl: freshUrl };
              }
              return track;
            })
          );
          const audioById = new Map(restoredAllAudio.map((track) => [track.id, track]));
          const restoredAudio = migrated.audioTracks.map((track) => audioById.get(track.id) || track);

          const hydrated: ProjectState = {
            ...migrated,
            mediaLibrary: syncMediaUsage(restoredClips, migrated.timelineItems),
            audioTracks: restoredAudio,
            sequences: migrated.sequences.map((sequence) => ({
              ...sequence,
              audioTracks: sequence.audioTracks.map((track) => audioById.get(track.id) || track)
            }))
          };

          if (active) {
            cacheLiveRefs(hydrated);
            setProject(hydrated);
            historyRef.current = [sanitizeProjectForStorage(hydrated)];
            pointerRef.current = 0;
            setHistoryMeta({ canUndo: false, canRedo: false });
          }
        }
      }
    }).catch((reason) => {
      if (!active) return;
      console.error('Kapi-Studio could not restore the local project:', reason);
      setSaveStatus('error');
      showError(
        reason instanceof Error
          ? reason.message
          : 'Nie udało się odczytać lokalnego projektu. Nie zapisano projektu demonstracyjnego.'
      );
    }).finally(() => {
      if (active) setIsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [cacheLiveRefs, showError]);

  const commitState = useCallback(
    (updater: (prev: ProjectState) => ProjectState) => {
      setProject((prev) => {
        cacheLiveRefs(prev);
        const rawNext = updater(prev);
        cacheLiveRefs(rawNext);

        const syncedLibrary = syncMediaUsage(rawNext.mediaLibrary, rawNext.timelineItems);
        const flushedSequences = flushActiveSequence({
          ...rawNext,
          mediaLibrary: syncedLibrary
        });

        const nextState = rehydrateMediaRefs(
          {
            ...rawNext,
            mediaLibrary: syncedLibrary,
            sequences: flushedSequences,
            updatedAt: new Date().toISOString()
          },
          liveMediaRef.current,
          liveAudioRef.current
        );

        const sanitized = sanitizeProjectForStorage(nextState);
        const branch = historyRef.current.slice(0, pointerRef.current + 1);
        branch.push(sanitized);
        if (branch.length > 50) branch.shift();
        historyRef.current = branch;
        pointerRef.current = branch.length - 1;
        pruneHistoryAssets(branch);
        setHistoryMeta({
          canUndo: pointerRef.current > 0,
          canRedo: pointerRef.current < historyRef.current.length - 1
        });
        setSaveStatus('unsaved');
        return nextState;
      });
    },
    [cacheLiveRefs, pruneHistoryAssets]
  );

  const saveNow = useCallback(async (): Promise<boolean> => {
    setSaveStatus('saving');
    try {
      await studioStorage.saveProjectDraft(sanitizeProjectForStorage(project));
      setLastSavedAt(
        new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
      );
      setSaveStatus('saved');
      return true;
    } catch {
      setSaveStatus('error');
      return false;
    }
  }, [project]);

  // Gentle debounced auto-save after changes
  useEffect(() => {
    if (!isHydrated || saveStatus !== 'unsaved') return;
    const timer = setTimeout(() => {
      saveNow();
    }, 1800);
    return () => clearTimeout(timer);
  }, [isHydrated, saveStatus, saveNow]);

  const undo = useCallback(() => {
    if (pointerRef.current <= 0) return;
    pointerRef.current -= 1;
    const snap = historyRef.current[pointerRef.current];
    const restored = rehydrateMediaRefs(snap, liveMediaRef.current, liveAudioRef.current);
    setProject(restored);
    setHistoryMeta({
      canUndo: pointerRef.current > 0,
      canRedo: pointerRef.current < historyRef.current.length - 1
    });
    setSaveStatus('unsaved');
  }, []);

  const redo = useCallback(() => {
    if (pointerRef.current >= historyRef.current.length - 1) return;
    pointerRef.current += 1;
    const snap = historyRef.current[pointerRef.current];
    const restored = rehydrateMediaRefs(snap, liveMediaRef.current, liveAudioRef.current);
    setProject(restored);
    setHistoryMeta({
      canUndo: pointerRef.current > 0,
      canRedo: pointerRef.current < historyRef.current.length - 1
    });
    setSaveStatus('unsaved');
  }, []);

  const setProjectName = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      commitState((prev) => ({ ...prev, name: trimmed }));
    },
    [commitState]
  );

  const updateSettings = useCallback(
    (updates: Partial<ProjectSettings>) => {
      commitState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...updates,
          colorGrade: updates.colorGrade
            ? { ...prev.settings.colorGrade, ...updates.colorGrade }
            : prev.settings.colorGrade
        }
      }));
    },
    [commitState]
  );

  const applyColorPreset = useCallback(
    (preset: ColorGradePreset) => {
      const def = COLOR_GRADE_PRESETS[preset];
      if (!def) return;
      commitState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          colorPreset: preset,
          colorGrade: { ...def.adjustments }
        }
      }));
    },
    [commitState]
  );

  const updateColorGrade = useCallback(
    (updates: Partial<ColorAdjustments>) => {
      commitState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          colorGrade: {
            ...prev.settings.colorGrade,
            ...updates
          }
        }
      }));
    },
    [commitState]
  );

  const addMediaAndTimeline = useCallback(
    (newClips: MediaClip[], newTimelineItems: TimelineItem[], newAudioTracks: AudioTrackItem[] = []) => {
      commitState((prev) => ({
        ...prev,
        mediaLibrary: [...prev.mediaLibrary, ...newClips],
        timelineItems: resequenceTimelineItems([...prev.timelineItems, ...newTimelineItems]),
        audioTracks: [...prev.audioTracks, ...newAudioTracks]
      }));
    },
    [commitState]
  );

  const updateMediaClip = useCallback(
    (clipId: string, updates: Partial<MediaClip>) => {
      commitState((prev) => ({
        ...prev,
        mediaLibrary: prev.mediaLibrary.map((c) => (c.id === clipId ? { ...c, ...updates } : c))
      }));
    },
    [commitState]
  );

  const removeMediaClips = useCallback(
    (clipIds: string[]) => {
      if (clipIds.length === 0) return;
      // Asset cleanup is deferred until the undo/redo history no longer references these IDs.
      commitState((prev) => removeMediaClipsFromProject(prev, clipIds));
    },
    [commitState]
  );

  const addClipsToTimeline = useCallback(
    (clips: MediaClip[]) => {
      if (clips.length === 0) return;
      commitState((prev) => {
        let cursor = prev.timelineItems.reduce(
          (max, item) => Math.max(max, item.timelineStart + item.duration),
          0
        );
        const visualAdditions: TimelineItem[] = [];
        const audioAdditions: AudioTrackItem[] = [];

        clips.forEach((clip, idx) => {
          if (clip.type === 'audio') {
            audioAdditions.push({
              id: `au_${Date.now()}_${idx}`,
              name: clip.name,
              trackType: 'music',
              objectUrl: clip.objectUrl,
              file: clip.file,
              mediaClipId: clip.id,
              duration: clip.duration,
              timelineStart: 0,
              volume: 0.8,
              fadeIn: 1.0,
              fadeOut: 1.5,
              muted: false
            });
          } else {
            const dur = Math.max(0.5, clip.duration);
            visualAdditions.push({
              id: `ti_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              clipId: clip.id,
              trackId: 'v1',
              sourceStart: 0,
              sourceEnd: dur,
              timelineStart: cursor,
              duration: dur,
              speed: 1,
              volume: 1,
              muted: false,
              fitMode: prev.settings.fitMode,
              scale: 1,
              rotation: 0,
              transitionIn: 'cut',
              transitionOut: 'cut',
              transitionDuration: 0.5
            });
            cursor += dur;
          }
        });

        return {
          ...prev,
          timelineItems: resequenceTimelineItems([...prev.timelineItems, ...visualAdditions]),
          audioTracks: [...prev.audioTracks, ...audioAdditions]
        };
      });
    },
    [commitState]
  );

  const updateTimelineItem = useCallback(
    (id: string, updates: Partial<TimelineItem>) => {
      commitState((prev) => {
        const mapped = prev.timelineItems.map((it) => (it.id === id ? { ...it, ...updates } : it));
        const needsRipple =
          updates.duration !== undefined ||
          updates.sourceStart !== undefined ||
          updates.sourceEnd !== undefined ||
          updates.speed !== undefined;
        return {
          ...prev,
          timelineItems: needsRipple ? resequenceTimelineItems(mapped) : mapped
        };
      });
    },
    [commitState]
  );

  const replaceTimelineItems = useCallback(
    (items: TimelineItem[]) => {
      commitState((prev) => ({
        ...prev,
        timelineItems: resequenceTimelineItems(items)
      }));
    },
    [commitState]
  );

  const deleteTimelineItem = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        timelineItems: resequenceTimelineItems(prev.timelineItems.filter((i) => i.id !== id))
      }));
    },
    [commitState]
  );

  const duplicateTimelineItem = useCallback(
    (id: string) => {
      commitState((prev) => {
        const sorted = resequenceTimelineItems(prev.timelineItems);
        const idx = sorted.findIndex((i) => i.id === id);
        if (idx === -1) return prev;
        const copy: TimelineItem = {
          ...sorted[idx],
          id: `ti_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          titleCard: undefined,
          outroCard: undefined
        };
        sorted.splice(idx + 1, 0, copy);
        return {
          ...prev,
          timelineItems: resequenceTimelineItems(sorted, true)
        };
      });
    },
    [commitState]
  );

  const moveTimelineItemOrder = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitState((prev) => ({
        ...prev,
        timelineItems: reorderTimelineItems(prev.timelineItems, fromIndex, toIndex)
      }));
    },
    [commitState]
  );

  const splitTimelineItem = useCallback(
    (id: string, timelineTimeSec: number): boolean => {
      // Calculate the result synchronously so the UI gets a reliable success value.
      // React may defer the updater passed to setProject, so mutating a local flag
      // from inside that updater is not a safe way to report whether the split worked.
      const preview = splitTimelineItemAtTime(project.timelineItems, id, timelineTimeSec);
      if (!preview.didSplit) return false;

      commitState((prev) => {
        const result = splitTimelineItemAtTime(prev.timelineItems, id, timelineTimeSec);
        return result.didSplit
          ? { ...prev, timelineItems: result.items }
          : prev;
      });
      return true;
    },
    [commitState, project.timelineItems]
  );

  const addAudioTrack = useCallback(
    (track: AudioTrackItem) => {
      commitState((prev) => ({
        ...prev,
        audioTracks: [...prev.audioTracks, track]
      }));
    },
    [commitState]
  );

  const updateAudioTrack = useCallback(
    (id: string, updates: Partial<AudioTrackItem>) => {
      commitState((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.map((t) => (t.id === id ? { ...t, ...updates } : t))
      }));
    },
    [commitState]
  );

  const removeAudioTrack = useCallback(
    (id: string) => {
      // Preserve source handles until this deletion has aged out of undo/redo history.
      commitState((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.filter((track) => track.id !== id)
      }));
    },
    [commitState]
  );

  const setTextLayers = useCallback(
    (layers: TextLayer[]) => {
      commitState((prev) => ({
        ...prev,
        textLayers: layers
      }));
    },
    [commitState]
  );

  const createSequence = useCallback(
    (name: string, aspectRatio: AspectRatioMode) => {
      commitState((prev) => {
        const flushed = flushActiveSequence(prev);
        const seqId = `seq_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        const now = new Date().toISOString();
        const newSeq = {
          id: seqId,
          name: name.trim() || `Sekwencja ${flushed.length + 1}`,
          aspectRatio,
          targetResolution: aspectRatio === '9:16' ? ('vertical_1080p' as const) : ('1080p' as const),
          targetFps: aspectRatio === '9:16' ? (60 as const) : (30 as const),
          timelineItems: [],
          audioTracks: [],
          textLayers: [],
          createdAt: now,
          updatedAt: now
        };
        return {
          ...prev,
          sequences: [...flushed, newSeq],
          activeSequenceId: seqId,
          timelineItems: [],
          audioTracks: [],
          textLayers: [],
          settings: {
            ...prev.settings,
            aspectRatio,
            targetResolution: newSeq.targetResolution,
            targetFps: newSeq.targetFps
          }
        };
      });
    },
    [commitState]
  );

  const switchSequence = useCallback(
    (sequenceId: string) => {
      commitState((prev) => switchProjectSequence(prev, sequenceId));
    },
    [commitState]
  );

  const duplicateSequenceAsReels = useCallback(() => {
    commitState((prev) => {
      const flushed = flushActiveSequence(prev);
      const current = flushed.find((s) => s.id === prev.activeSequenceId) || flushed[0];
      const seqId = `seq_reels_${Date.now()}`;
      const now = new Date().toISOString();
      const reelsItems = resequenceTimelineItems(
        (current?.timelineItems || prev.timelineItems).map((item, idx) => ({
          ...item,
          id: `ti_r_${Date.now()}_${idx}`,
          fitMode: 'fill'
        }))
      );
      const newSeq = {
        id: seqId,
        name: 'Reels / TikTok 9:16',
        aspectRatio: '9:16' as const,
        targetResolution: 'vertical_1080p' as const,
        targetFps: 60 as const,
        timelineItems: reelsItems,
        audioTracks: prev.audioTracks,
        textLayers: prev.textLayers,
        createdAt: now,
        updatedAt: now
      };
      return {
        ...prev,
        sequences: [...flushed, newSeq],
        activeSequenceId: seqId,
        timelineItems: reelsItems,
        settings: {
          ...prev.settings,
          aspectRatio: '9:16',
          targetResolution: 'vertical_1080p',
          targetFps: 60,
          fitMode: 'fill'
        }
      };
    });
  }, [commitState]);

  const replaceEntireProject = useCallback(
    async (next: ProjectState): Promise<void> => {
      const migrated = migrateProjectToLatest(next);
      if (!migrated) {
        throw new Error('Nie udało się odczytać struktury projektu.');
      }

      setSaveStatus('saving');
      try {
        const mediaEntries = await collectProjectMediaBlobs(migrated);
        await studioStorage.saveProjectWithMedia(
          sanitizeProjectForStorage(migrated),
          mediaEntries
        );

        cacheLiveRefs(migrated);
        setProject(migrated);
        historyRef.current = [sanitizeProjectForStorage(migrated)];
        pointerRef.current = 0;
        pruneHistoryAssets(historyRef.current);
        setHistoryMeta({ canUndo: false, canRedo: false });
        setLastSavedAt(
          new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
        );
        setSaveStatus('saved');
      } catch (reason) {
        // A failed cloud/JSON restore must not leave newly-created Blob URLs alive.
        const currentUrls = new Set<string>();
        const collectCurrentUrl = (url?: string) => {
          if (url?.startsWith('blob:')) currentUrls.add(url);
        };
        project.mediaLibrary.forEach((clip) => collectCurrentUrl(clip.objectUrl));
        project.audioTracks.forEach((track) => collectCurrentUrl(track.objectUrl));
        project.sequences.forEach((sequence) =>
          sequence.audioTracks.forEach((track) => collectCurrentUrl(track.objectUrl))
        );

        const importedUrls = new Set<string>();
        const collectImportedUrl = (url?: string) => {
          if (url?.startsWith('blob:')) importedUrls.add(url);
        };
        migrated.mediaLibrary.forEach((clip) => collectImportedUrl(clip.objectUrl));
        migrated.audioTracks.forEach((track) => collectImportedUrl(track.objectUrl));
        migrated.sequences.forEach((sequence) =>
          sequence.audioTracks.forEach((track) => collectImportedUrl(track.objectUrl))
        );

        importedUrls.forEach((url) => {
          if (!currentUrls.has(url)) urlRegistry.release(url);
        });
        setSaveStatus('error');
        throw reason instanceof Error
          ? reason
          : new Error('Nie udało się zapisać projektu i materiałów do pamięci lokalnej.');
      }
    },
    [cacheLiveRefs, pruneHistoryAssets, project]
  );

  const resetProject = useCallback(
    async (mode: 'empty' | 'demo') => {
      urlRegistry.releaseAll();
      liveMediaRef.current.clear();
      liveAudioRef.current.clear();
      await studioStorage.clearAllBlobs();
      await studioStorage.deleteProjectDraft();

      const fresh = mode === 'demo' ? createDemoProject() : createEmptyProject();
      setProject(fresh);
      historyRef.current = [sanitizeProjectForStorage(fresh)];
      pointerRef.current = 0;
      setHistoryMeta({ canUndo: false, canRedo: false });
      setSaveStatus('saved');
      await studioStorage.saveProjectDraft(sanitizeProjectForStorage(fresh));
    },
    []
  );

  return {
    project,
    saveStatus,
    lastSavedAt,
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    saveNow,
    undo,
    redo,
    setProjectName,
    updateSettings,
    applyColorPreset,
    updateColorGrade,
    addMediaAndTimeline,
    updateMediaClip,
    removeMediaClips,
    addClipsToTimeline,
    updateTimelineItem,
    replaceTimelineItems,
    deleteTimelineItem,
    duplicateTimelineItem,
    moveTimelineItemOrder,
    splitTimelineItem,
    addAudioTrack,
    updateAudioTrack,
    removeAudioTrack,
    setTextLayers,
    createSequence,
    switchSequence,
    duplicateSequenceAsReels,
    replaceEntireProject,
    resetProject,
    commitState
  };
}
