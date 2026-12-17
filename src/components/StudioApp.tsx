import React, { useState, useCallback, useEffect } from 'react';
import {
  LayoutGrid,
  Film,
  Scissors,
  Download,
  Settings,
  Wand2,
  Type,
  Mic,
  Zap,
  Bookmark,
  RotateCcw,
  RotateCw,
  Save
} from 'lucide-react';
import { StudioLayout, type StudioTab } from './layout/StudioLayout';
import { ProjectOverviewView } from './project/ProjectOverviewView';
import { MediaManager } from './media/MediaManager';
import { MontageView } from './montage/MontageView';
import { ExportView } from './export/ExportView';
import { SettingsView } from './settings/SettingsView';
import {
  AutoMontageModal,
  AudioStudioModal,
  BeatSyncModal,
  SubtitlesModal,
  TemplatesModal
} from './modals/StudioModals';
import { CommandPalette, type CommandAction } from './common/CommandPalette';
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
    duplicateSequenceAsReels,
    replaceEntireProject,
    resetProject,
    commitState
  } = useProject();

  const [activeTab, setActiveTab] = useState<StudioTab>('montage');
  const [isImporting, setIsImporting] = useState(false);
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>([]);

  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isAutoMontageOpen, setIsAutoMontageOpen] = useState(false);
  const [isSubtitlesOpen, setIsSubtitlesOpen] = useState(false);
  const [isAudioStudioOpen, setIsAudioStudioOpen] = useState(false);
  const [isBeatSyncOpen, setIsBeatSyncOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen((p) => !p);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveNow();
        toast.showSuccess('Zapisano projekt w pamięci przeglądarki.');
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

  // Universal multi-format importer (Video, Image, Audio)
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

      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        try {
          const isAudio =
            file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
          const isImage =
            file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
          const id = `clip_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`;
          const objectUrl = urlRegistry.create(file);

          await studioStorage.saveMediaBlob(id, file).catch(() => {});

          if (isAudio) {
            const dur = await probeAudioDuration(objectUrl);
            newClips.push({
              id,
              name: file.name,
              type: 'audio',
              mimeType: file.type || 'audio/mp3',
              duration: dur,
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
              duration: dur,
              timelineStart: 0,
              volume: 0.85,
              fadeIn: 1.0,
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
        } catch {
          toast.showError(`Nie udało się wczytać pliku „${file.name}”.`);
        }
      }

      if (newClips.length > 0) {
        addMediaAndTimeline(newClips, newTimelineItems, newAudioTracks);
        toast.showSuccess(`Dodano ${newClips.length} plik(i) do projektu.`);
        setActiveTab('montage');
      }

      setIsImporting(false);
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
                    backgroundColor: 'rgba(11, 12, 15, 0.72)'
                  }
                : it.titleCard,
            outroCard:
              idx === prev.timelineItems.length - 1
                ? {
                    enabled: true,
                    text: tpl.outroTitle,
                    subtitle: 'Kapi-Studio',
                    duration: 1.8,
                    backgroundColor: 'rgba(11, 12, 15, 0.84)'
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

  const commands: CommandAction[] = [
    {
      id: 'nav-project',
      category: 'Widoki',
      title: 'Przegląd projektu',
      icon: LayoutGrid,
      action: () => setActiveTab('project')
    },
    {
      id: 'nav-media',
      category: 'Widoki',
      title: 'Biblioteka mediów',
      icon: Film,
      action: () => setActiveTab('media')
    },
    {
      id: 'nav-montage',
      category: 'Widoki',
      title: 'Montaż i oś czasu',
      icon: Scissors,
      action: () => setActiveTab('montage')
    },
    {
      id: 'nav-export',
      category: 'Widoki',
      title: 'Eksport wideo',
      icon: Download,
      action: () => setActiveTab('export')
    },
    {
      id: 'nav-settings',
      category: 'Widoki',
      title: 'Ustawienia projektu',
      icon: Settings,
      action: () => setActiveTab('settings')
    },
    {
      id: 'tool-auto',
      category: 'Narzędzia',
      title: 'Auto-Montaż chronologiczny',
      subtitle: 'Ułóż klipy, przejścia i kolory jednym kliknięciem',
      icon: Wand2,
      action: () => setIsAutoMontageOpen(true)
    },
    {
      id: 'tool-subs',
      category: 'Narzędzia',
      title: 'Edytor napisów i SRT',
      icon: Type,
      action: () => setIsSubtitlesOpen(true)
    },
    {
      id: 'tool-audio',
      category: 'Narzędzia',
      title: 'Dyktafon i Muzyka w tle',
      icon: Mic,
      action: () => setIsAudioStudioOpen(true)
    },
    {
      id: 'tool-beat',
      category: 'Narzędzia',
      title: 'Beat-Sync (Dopasowanie do BPM)',
      icon: Zap,
      action: () => setIsBeatSyncOpen(true)
    },
    {
      id: 'tool-tpl',
      category: 'Narzędzia',
      title: 'Galeria szablonów wideo',
      icon: Bookmark,
      action: () => setIsTemplatesOpen(true)
    },
    {
      id: 'act-save',
      category: 'Projekt',
      title: 'Zapisz projekt teraz',
      shortcut: 'Ctrl+S',
      icon: Save,
      action: () => {
        saveNow();
        toast.showSuccess('Zapisano projekt.');
      }
    },
    {
      id: 'act-undo',
      category: 'Historia',
      title: 'Cofnij ostatnią zmianę',
      shortcut: 'Ctrl+Z',
      icon: RotateCcw,
      action: () => {
        if (canUndo) undo();
      }
    },
    {
      id: 'act-redo',
      category: 'Historia',
      title: 'Ponów cofniętą zmianę',
      shortcut: 'Ctrl+Y',
      icon: RotateCw,
      action: () => {
        if (canRedo) redo();
      }
    }
  ];

  return (
    <>
      <StudioLayout
        activeTab={activeTab}
        onTabChange={setActiveTab}
        projectName={project.name}
        onProjectNameChange={setProjectName}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        onSaveNow={() => {
          saveNow();
          toast.showSuccess('Zapisano stan projektu lokalnie.');
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onOpenCommandPalette={() => setIsCommandOpen(true)}
        onOpenAutoMontage={() => setIsAutoMontageOpen(true)}
        onOpenSubtitles={() => setIsSubtitlesOpen(true)}
        onOpenAudioStudio={() => setIsAudioStudioOpen(true)}
        onOpenBeatSync={() => setIsBeatSyncOpen(true)}
        onOpenTemplates={() => setIsTemplatesOpen(true)}
      >
        {activeTab === 'project' && (
          <ProjectOverviewView
            project={project}
            isImporting={isImporting}
            onImportFiles={handleImportFiles}
            onNavigateTab={setActiveTab}
            onOpenAutoMontage={() => setIsAutoMontageOpen(true)}
            onOpenTemplates={() => setIsTemplatesOpen(true)}
            onLoadDemoProject={() => {
              resetProject('demo');
              toast.showSuccess('Załadowano projekt demonstracyjny.');
            }}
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
            onOpenAutoMontage={() => setIsAutoMontageOpen(true)}
          />
        )}

        {activeTab === 'montage' && (
          <MontageView
            project={project}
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
            onDuplicateSequenceAsReels={duplicateSequenceAsReels}
            onNavigateMedia={() => setActiveTab('media')}
            onOpenSubtitles={() => setIsSubtitlesOpen(true)}
            onOpenAudioStudio={() => setIsAudioStudioOpen(true)}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            project={project}
            exportHistory={exportHistory}
            onExportComplete={(item) => setExportHistory((prev) => [item, ...prev])}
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

      <CommandPalette
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        commands={commands}
      />

      <AutoMontageModal
        isOpen={isAutoMontageOpen}
        onClose={() => setIsAutoMontageOpen(false)}
        project={project}
        onApply={commitState}
      />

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

      <BeatSyncModal
        isOpen={isBeatSyncOpen}
        onClose={() => setIsBeatSyncOpen(false)}
        project={project}
        onApplyBeatSync={replaceTimelineItems}
      />

      <TemplatesModal
        isOpen={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        onApplyTemplate={handleApplyTemplate}
      />
    </>
  );
}
