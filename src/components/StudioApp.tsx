import React, { useState, useCallback, useEffect } from 'react';
import { StudioLayout, type StudioTab } from './layout/StudioLayout';
import { MediaManager } from './media/MediaManager';
import { MontageView } from './montage/MontageView';
import { ExportView } from './export/ExportView';
import { SettingsView } from './settings/SettingsView';
import {
  AudioStudioModal,
  SubtitlesModal,
  TemplatesModal
} from './modals/StudioModals';
import { GoogleDriveModal } from './modals/GoogleDriveModal';
import { useStudioToast } from './common/ToastContext';
import { useProject } from '../hooks/useProject';
import { probeAudioDuration, probeImageMetadata, probeVideoMetadata } from '../core/mediaProber';
import { studioStorage, urlRegistry } from '../core/storage';
import { COLOR_GRADE_PRESETS, resequenceTimelineItems } from '../core/timelineEngine';
import type {
  AudioTrackItem,
  ExportHistoryItem,
  MediaClip,
  ProjectTemplate,
  TimelineItem
} from '../types/project';

export function StudioApp() {
  const toast = useStudioToast();
  const {
    project,
    saveStatus,
    lastSavedAt,
    canUndo,
    canRedo,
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
    replaceEntireProject,
    resetProject,
    commitState
  } = useProject();

  const [activeTab, setActiveTab] = useState<StudioTab>('montage');
  const [isImporting, setIsImporting] = useState(false);
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>([]);

  const [isSubtitlesOpen, setIsSubtitlesOpen] = useState(false);
  const [isAudioStudioOpen, setIsAudioStudioOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isGoogleDriveOpen, setIsGoogleDriveOpen] = useState(false);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow().then((saved) => {
          if (saved) toast.showSuccess('Zapisano projekt w pamięci przeglądarki.');
          else toast.showError('Nie udało się zapisać projektu. Sprawdź wolne miejsce w pamięci przeglądarki.');
        });
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (canUndo) undo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        if (canRedo) redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUndo, canRedo, undo, redo, saveNow, toast]);

  // Universal multi-format importer (Video with full duration, Image, Audio)
  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setIsImporting(true);

      const newClips: MediaClip[] = [];
      const newTimelineItems: TimelineItem[] = [];
      const newAudioTracks: AudioTrackItem[] = [];

      let cursor = project.timelineItems.reduce(
        (max, item) => Math.max(max, item.timelineStart + item.duration),
        0
      );

      try {
        for (let i = 0; i < list.length; i++) {
          const file = list[i];
          let objectUrl: string | undefined;
          let savedMediaId: string | undefined;
          let addedToProject = false;

          try {
            const isAudio =
              file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
            const isImage =
              file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
            const isVideo =
              file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi|wmv|3gp)$/i.test(file.name);

            if (!isAudio && !isImage && !isVideo) {
              throw new Error('Nieobsługiwany format. Wybierz plik wideo, zdjęcie lub plik audio.');
            }

            const id = `clip_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`;
            objectUrl = urlRegistry.create(file);
            savedMediaId = id;
            await studioStorage.saveMediaBlob(id, file);

            if (isAudio) {
              const duration = await probeAudioDuration(objectUrl);
              newClips.push({
                id,
                name: file.name,
                type: 'audio',
                mimeType: file.type || 'audio/webm',
                duration,
                width: 0,
                height: 0,
                aspectRatio: '16:9',
                orientation: 'landscape',
                fps: 0,
                size: file.size,
                category: 'unassigned',
                status: 'used',
                usageCount: 1,
                isFavorite: false,
                tags: ['audio'],
                thumbnailUrl: '',
                objectUrl,
                hasAudio: true,
                createdAt: new Date().toISOString(),
                file
              });
              newAudioTracks.push({
                id: `au_${id}`,
                name: file.name,
                trackType: 'music',
                objectUrl,
                file,
                mediaClipId: id,
                duration,
                timelineStart: 0,
                volume: 0.85,
                fadeIn: 1,
                fadeOut: 1.5,
                muted: false
              });
            } else if (isImage) {
              const meta = await probeImageMetadata(file, objectUrl);
              newClips.push({
                id,
                name: file.name,
                type: 'image',
                mimeType: file.type || 'image/jpeg',
                duration: meta.duration,
                width: meta.width,
                height: meta.height,
                aspectRatio: meta.aspectRatio,
                orientation: meta.orientation,
                fps: meta.fps,
                size: file.size,
                category: 'unassigned',
                status: 'used',
                usageCount: 1,
                isFavorite: false,
                tags: ['zdjęcie'],
                thumbnailUrl: meta.thumbnailUrl,
                objectUrl,
                hasAudio: false,
                createdAt: new Date().toISOString(),
                file
              });
              newTimelineItems.push({
                id: `ti_${id}`,
                clipId: id,
                trackId: 'v1',
                sourceStart: 0,
                sourceEnd: meta.duration,
                timelineStart: cursor,
                duration: meta.duration,
                speed: 1,
                volume: 1,
                muted: false,
                fitMode: project.settings.fitMode,
                scale: 1,
                rotation: 0,
                transitionIn: 'cut',
                transitionOut: 'cut',
                transitionDuration: 0.5
              });
              cursor += meta.duration;
            } else {
              const meta = await probeVideoMetadata(file, objectUrl);
              newClips.push({
                id,
                name: file.name,
                type: 'video',
                mimeType: file.type || 'video/mp4',
                duration: meta.duration,
                width: meta.width,
                height: meta.height,
                aspectRatio: meta.aspectRatio,
                orientation: meta.orientation,
                fps: meta.fps,
                size: file.size,
                category: 'unassigned',
                status: 'used',
                usageCount: 1,
                isFavorite: false,
                tags: ['wideo'],
                thumbnailUrl: meta.thumbnailUrl,
                objectUrl,
                hasAudio: meta.hasAudio,
                createdAt: new Date().toISOString(),
                file
              });
              newTimelineItems.push({
                id: `ti_${id}`,
                clipId: id,
                trackId: 'v1',
                sourceStart: 0,
                sourceEnd: meta.duration,
                timelineStart: cursor,
                duration: meta.duration,
                speed: 1,
                volume: 1,
                muted: false,
                fitMode: project.settings.fitMode,
                scale: 1,
                rotation: 0,
                transitionIn: 'cut',
                transitionOut: 'cut',
                transitionDuration: 0.5
              });
              cursor += meta.duration;
            }
            addedToProject = true;
          } catch (reason) {
            if (objectUrl) urlRegistry.release(objectUrl);
            if (savedMediaId) void studioStorage.deleteMediaBlob(savedMediaId);
            toast.showError(
              reason instanceof Error
                ? `${file.name}: ${reason.message}`
                : `Nie udało się wczytać pliku „${file.name}”.`
            );
          }

          if (!addedToProject) continue;
        }

        if (newClips.length > 0) {
          addMediaAndTimeline(newClips, newTimelineItems, newAudioTracks);
          toast.showSuccess(`Dodano ${newClips.length} plik(i) do projektu.`);
          setActiveTab('montage');
        }
      } finally {
        setIsImporting(false);
      }
    },
    [project.timelineItems, project.settings.fitMode, addMediaAndTimeline, toast]
  );

  const handleApplyTemplate = useCallback(
    (tpl: ProjectTemplate) => {
      const preset = COLOR_GRADE_PRESETS[tpl.colorPreset];
      commitState((prev) => {
        const updatedItems = resequenceTimelineItems(
          prev.timelineItems.map((it, idx) => ({
            ...it,
            fitMode: tpl.aspectRatio === '9:16' ? 'fill' : 'fit',
            transitionIn: idx === 0 ? 'fade' : tpl.transition,
            titleCard:
              idx === 0
                ? {
                    enabled: true,
                    text: tpl.introTitle,
                    subtitle: tpl.introSubtitle,
                    duration: 2.0,
                    backgroundColor: 'rgba(16, 17, 20, 0.72)'
                  }
                : it.titleCard,
            outroCard:
              idx === prev.timelineItems.length - 1
                ? {
                    enabled: true,
                    text: tpl.outroTitle,
                    subtitle: 'Kapi-Studio',
                    duration: 1.8,
                    backgroundColor: 'rgba(16, 17, 20, 0.84)'
                  }
                : it.outroCard
          }))
        );
        return {
          ...prev,
          timelineItems: updatedItems,
          settings: {
            ...prev.settings,
            aspectRatio: tpl.aspectRatio,
            targetResolution: tpl.resolution,
            targetFps: tpl.fps,
            fitMode: tpl.aspectRatio === '9:16' ? 'fill' : 'fit',
            colorPreset: tpl.colorPreset,
            colorGrade: { ...preset.adjustments },
            letterbox: tpl.letterbox
          }
        };
      });
      toast.showSuccess(`Zastosowano szablon „${tpl.title}”.`);
      setActiveTab('montage');
    },
    [commitState, toast]
  );

  return (
    <>
      <StudioLayout
        activeTab={activeTab}
        onTabChange={setActiveTab}
        projectName={project.name}
        onProjectNameChange={setProjectName}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        onSaveNow={async () => {
          const saved = await saveNow();
          if (saved) toast.showSuccess('Zapisano stan projektu lokalnie.');
          else toast.showError('Nie udało się zapisać projektu. Sprawdź wolne miejsce w pamięci przeglądarki.');
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onOpenSubtitles={() => setIsSubtitlesOpen(true)}
        onOpenAudioStudio={() => setIsAudioStudioOpen(true)}
        onOpenTemplates={() => setIsTemplatesOpen(true)}
        onOpenDrive={() => setIsGoogleDriveOpen(true)}
      >
        {activeTab === 'montage' && (
          <MontageView
            project={project}
            isImporting={isImporting}
            onImportFiles={handleImportFiles}
            onUpdateTimelineItem={updateTimelineItem}
            onReplaceTimelineItems={replaceTimelineItems}
            onDeleteTimelineItem={deleteTimelineItem}
            onDuplicateTimelineItem={duplicateTimelineItem}
            onMoveTimelineItemOrder={moveTimelineItemOrder}
            onSplitTimelineItem={splitTimelineItem}
            onAddClipsToTimeline={addClipsToTimeline}
            onUpdateAudioTrack={updateAudioTrack}
            onRemoveAudioTrack={removeAudioTrack}
            onSelectColorPreset={applyColorPreset}
            onUpdateColorGrade={updateColorGrade}
            onChangeAspectRatio={(ratio) => updateSettings({ aspectRatio: ratio })}
            onCreateSequence={createSequence}
            onSwitchSequence={switchSequence}
            onOpenSubtitles={() => setIsSubtitlesOpen(true)}
            onOpenAudioStudio={() => setIsAudioStudioOpen(true)}
            onUpdatePreviewVolume={(previewVolume) => updateSettings({ previewVolume })}
          />
        )}

        {activeTab === 'media' && (
          <MediaManager
            clips={project.mediaLibrary}
            isImporting={isImporting}
            onImportFiles={handleImportFiles}
            onAddClipsToTimeline={(selected) => {
              addClipsToTimeline(selected);
              toast.showSuccess(`Dodano ${selected.length} element(ów) na oś czasu.`);
              setActiveTab('montage');
            }}
            onUpdateClip={updateMediaClip}
            onRemoveClips={removeMediaClips}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            project={project}
            exportHistory={exportHistory}
            onExportComplete={(item) => setExportHistory((prev) => {
              const next = [item, ...prev].slice(0, 5);
              const retainedUrls = new Set(next.map((entry) => entry.blobUrl));
              prev.forEach((entry) => {
                if (!retainedUrls.has(entry.blobUrl)) {
                  URL.revokeObjectURL(entry.blobUrl);
                }
              });
              return next;
            })}
            onUpdateSettings={updateSettings}
            onNavigateMontage={() => setActiveTab('montage')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            project={project}
            onUpdateSettings={updateSettings}
            onImportProjectJson={replaceEntireProject}
            onResetProject={resetProject}
          />
        )}
      </StudioLayout>

      <SubtitlesModal
        isOpen={isSubtitlesOpen}
        onClose={() => setIsSubtitlesOpen(false)}
        project={project}
        onSaveTextLayers={setTextLayers}
      />

      <AudioStudioModal
        isOpen={isAudioStudioOpen}
        onClose={() => setIsAudioStudioOpen(false)}
        onAddAudioTrack={addAudioTrack}
      />

      <TemplatesModal
        isOpen={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        onApplyTemplate={handleApplyTemplate}
      />

      <GoogleDriveModal
        isOpen={isGoogleDriveOpen}
        onClose={() => setIsGoogleDriveOpen(false)}
        project={project}
        onImportProject={async (loadedProject) => {
          await replaceEntireProject(loadedProject);
          toast.showSuccess(`Wczytano projekt „${loadedProject.name}” z Dysku Google oraz zapisano jego pliki lokalnie.`);
        }}
        onImportMediaFiles={handleImportFiles}
      />
    </>
  );
}
