import React, { useRef } from 'react';
import {
  Plus,
  Scissors,
  Download,
  Wand2,
  Bookmark,
  Film,
  ArrowRight,
  Music
} from 'lucide-react';
import type { ProjectState } from '../../types/project';
import type { StudioTab } from '../layout/StudioLayout';
import { formatTimeSimple, getTotalTimelineDuration } from '../../core/timelineEngine';

interface ProjectOverviewViewProps {
  project: ProjectState;
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onNavigateTab: (tab: StudioTab) => void;
  onOpenAutoMontage: () => void;
  onOpenTemplates: () => void;
  onLoadDemoProject: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function ProjectOverviewView({
  project,
  isImporting,
  onImportFiles,
  onNavigateTab,
  onOpenAutoMontage,
  onOpenTemplates,
  onLoadDemoProject
}: ProjectOverviewViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const clips = project.mediaLibrary;
  const totalTimelineSec = getTotalTimelineDuration(project.timelineItems);
  const totalBytes = clips.reduce((acc, c) => acc + (c.size || 0), 0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*,audio/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Hero Summary Section */}
        <section className="rounded-2xl bg-[#13151a] border border-white/[0.08] p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <p className="text-xs font-medium text-[#2dd4bf]">
              Kapi-Studio · Przegląd projektu
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
              {project.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-zinc-400 font-mono tabular-nums">
              <span>{clips.length} plików w bibliotece</span>
              <span aria-hidden="true">·</span>
              <span>Oś czasu: {formatTimeSimple(totalTimelineSec)}</span>
              <span aria-hidden="true">·</span>
              <span>{project.settings.aspectRatio} · {project.settings.targetFps} FPS</span>
              {totalBytes > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(totalBytes)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>{isImporting ? 'Wczytywanie...' : 'Dodaj wideo, zdjęcia lub MP3'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenTemplates}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bookmark className="w-4 h-4 text-[#2dd4bf]" />
              <span>Szablony</span>
            </button>

            {clips.length > 0 && (
              <button
                type="button"
                onClick={onOpenAutoMontage}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-4 h-4 text-[#2dd4bf]" />
                <span>Auto-Montaż</span>
              </button>
            )}
          </div>
        </section>

        {/* Empty State vs Populated Library */}
        {clips.length === 0 ? (
          <section className="space-y-6">
            <div className="rounded-2xl bg-[#13151a] border border-white/[0.08] p-8 sm:p-12 text-center flex flex-col items-center gap-5">
              <div className="w-14 h-14 rounded-2xl bg-[#1a1d24] border border-white/[0.08] flex items-center justify-center text-[#2dd4bf]">
                <Film className="w-7 h-7" />
              </div>
              <div className="max-w-md space-y-2">
                <h2 className="text-xl font-bold text-white">
                  Rozpocznij montaż w trzech prostych krokach
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Wgraj własne nagrania z telefonu lub aparatu albo załaduj przykładowy projekt
                  demonstracyjny, aby od razu przetestować wszystkie narzędzia.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] text-sm font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Wybierz pliki z urządzenia</span>
                </button>
                <button
                  type="button"
                  onClick={onLoadDemoProject}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-zinc-200 text-sm font-medium cursor-pointer"
                >
                  Załaduj projekt demo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                {
                  index: '01.',
                  title: 'Dodaj materiały',
                  desc: 'Wgraj wideo MP4/MOV/WebM, zdjęcia JPG/PNG oraz podkłady MP3/WAV bezpośrednio z telefonu lub komputera.'
                },
                {
                  index: '02.',
                  title: 'Zmontuj na osi czasu',
                  desc: 'Rozcinaj klipy, zmieniaj kolejność przeciąganiem, dopasuj cięcia do BPM, dodaj napisy i korekcję kolorów.'
                },
                {
                  index: '03.',
                  title: 'Wyeksportuj gotowy plik',
                  desc: 'Zrenderuj film w formacie 16:9, Reels 9:16 lub 1:1 i zapisz go od razu na dysk urządzenia.'
                }
              ].map((step) => (
                <div
                  key={step.index}
                  className="rounded-2xl bg-[#13151a] border border-white/[0.08] p-5 space-y-2"
                >
                  <h3 className="text-sm font-bold text-white">
                    <span className="text-[#2dd4bf] font-mono mr-1.5">{step.index}</span>
                    {step.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-white">
                Materiały w projekcie ({clips.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('montage')}
                className="text-xs sm:text-sm font-semibold text-[#2dd4bf] hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>Otwórz oś montażu</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-4 gap-4">
              {clips.map((clip, idx) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onNavigateTab('montage')}
                  className="group text-left rounded-xl overflow-hidden bg-[#13151a] border border-white/[0.08] hover:border-[#14b8a6]/60 transition-colors flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-video w-full bg-[#090a0d] overflow-hidden flex items-center justify-center">
                    {clip.thumbnailUrl ? (
                      <img
                        src={clip.thumbnailUrl}
                        alt={clip.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-zinc-500">
                        {clip.type === 'audio' ? (
                          <Music className="w-6 h-6 text-[#2dd4bf]" />
                        ) : (
                          <Film className="w-6 h-6" />
                        )}
                        <span className="text-xs font-mono">
                          {clip.type === 'audio' ? 'Audio' : 'Wideo'}
                        </span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-200">
                      <span>#{idx + 1}</span>
                      <span>{formatTimeSimple(clip.duration)}</span>
                    </div>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <p className="text-sm font-medium text-zinc-100 group-hover:text-white truncate">
                      {clip.name}
                    </p>
                    <p className="text-xs text-zinc-400 font-mono tabular-nums truncate">
                      {clip.type === 'audio'
                        ? `Audio · ${formatTimeSimple(clip.duration)}`
                        : `${clip.width}×${clip.height} · ${clip.aspectRatio} · ${
                            clip.usageCount > 0 ? `Na osi (${clip.usageCount})` : 'Nieużyty'
                          }`}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {/* Bottom Summary Action Strip */}
            <div className="rounded-2xl bg-[#13151a] border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-white">Projekt gotowy do edycji i eksportu</p>
                <p className="text-xs text-zinc-400 font-mono tabular-nums">
                  {project.timelineItems.length} ujęć na osi · {project.textLayers.length} napisów ·{' '}
                  {project.audioTracks.length} ścieżek audio · {project.sequences.length} sekwencje
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigateTab('montage')}
                  className="flex-1 sm:flex-none px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-zinc-100 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Scissors className="w-4 h-4 text-[#2dd4bf]" />
                  <span>Przejdź do montażu</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('export')}
                  className="flex-1 sm:flex-none px-4 py-2.5 min-h-[42px] rounded-xl bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4 stroke-[2.4]" />
                  <span>Eksportuj wideo</span>
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
