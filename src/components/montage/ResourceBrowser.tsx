import React, { useState } from 'react';
import { Film, Palette, Plus, Music, Sparkles, Mic } from 'lucide-react';
import type { ColorGradePreset, MediaClip, ProjectState } from '../../types/project';
import { COLOR_GRADE_PRESETS, formatTimeSimple } from '../../core/timelineEngine';

interface ResourceBrowserProps {
  project: ProjectState;
  onAddClipToTimeline: (clip: MediaClip) => void;
  onImportClick: () => void;
  onSelectColorPreset: (preset: ColorGradePreset) => void;
  onOpenSubtitles: () => void;
  onOpenAudioStudio: () => void;
}

export function ResourceBrowser({
  project,
  onAddClipToTimeline,
  onImportClick,
  onSelectColorPreset,
  onOpenSubtitles,
  onOpenAudioStudio
}: ResourceBrowserProps) {
  const [tab, setTab] = useState<'media' | 'filters'>('media');

  return (
    <div className="h-full bg-[#15171B] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
      <div className="h-10 px-2 border-b border-white/[0.08] flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('media')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'media' ? 'bg-[#202328] text-[#F2F3F5] font-semibold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Biblioteka</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('filters')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'filters' ? 'bg-[#202328] text-[#F2F3F5] font-semibold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Kolory</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onImportClick}
          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#D5D8DE]/15 hover:bg-[#D5D8DE]/25 text-[#F2F3F5] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          title="Dodaj filmy, zdjęcia lub audio z urządzenia"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Dodaj plik</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 custom-scrollbar space-y-3">
        {tab === 'media' ? (
          <>
            {project.mediaLibrary.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-zinc-400">Brak plików w bibliotece</p>
                <button
                  type="button"
                  onClick={onImportClick}
                  className="px-3.5 py-2 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-xs font-bold cursor-pointer"
                >
                  Dodaj film lub zdjęcie
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {project.mediaLibrary.map((clip) => (
                  <button
                    key={clip.id}
                    type="button"
                    onClick={() => onAddClipToTimeline(clip)}
                    title={`Dodaj „${clip.name}” na oś czasu`}
                    className="group text-left rounded-lg overflow-hidden bg-[#202328] border border-white/[0.06] hover:border-[#D5D8DE]/60 transition-colors cursor-pointer"
                  >
                    <div className="relative aspect-video bg-[#08090B] flex items-center justify-center overflow-hidden">
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      ) : clip.type === 'audio' ? (
                        <Music className="w-5 h-5 text-[#F2F3F5]" />
                      ) : (
                        <Film className="w-5 h-5 text-zinc-500" />
                      )}
                      <span className="absolute bottom-1 right-1 px-1 rounded bg-black/75 text-[10px] font-mono tabular-nums text-white">
                        {formatTimeSimple(clip.duration)}
                      </span>
                    </div>
                    <div className="px-2 py-1.5">
                      <p className="text-[11px] font-medium text-zinc-200 truncate">{clip.name}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onOpenAudioStudio}
                className="py-2 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.06] text-xs text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5 text-[#F2F3F5]" />
                <span>Audio</span>
              </button>
              <button
                type="button"
                onClick={onOpenSubtitles}
                className="py-2 px-2 rounded-lg bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.06] text-xs text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F2F3F5]" />
                <span>Napisy PL</span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-1.5">
            {(Object.keys(COLOR_GRADE_PRESETS) as ColorGradePreset[]).map((key) => {
              const preset = COLOR_GRADE_PRESETS[key];
              const isActive = project.settings.colorPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectColorPreset(key)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#D5D8DE]/15 border-[#D5D8DE] text-white'
                      : 'bg-[#202328] border-white/[0.06] hover:border-white/15 text-zinc-200'
                  }`}
                >
                  <div className="text-xs font-semibold">{preset.name}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                    {preset.description}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
