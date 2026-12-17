import React, { useState } from 'react';
import {
  Sliders,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Trash2,
  Copy,
  Volume2,
  VolumeX,
  RotateCcw
} from 'lucide-react';
import type {
  FitMode,
  MediaClip,
  TimelineItem,
  TransitionType
} from '../../types/project';
import { formatTimeSimple } from '../../core/timelineEngine';

interface ClipInspectorProps {
  selectedItem: TimelineItem | null;
  selectedClip: MediaClip | null;
  canMovePrev: boolean;
  canMoveNext: boolean;
  onUpdateItem: (id: string, updates: Partial<TimelineItem>) => void;
  onDeleteItem: (id: string) => void;
  onDuplicateItem: (id: string) => void;
  onMoveOrder: (direction: 'prev' | 'next') => void;
  onApplyDurationToAllImages: (durationSec: number) => void;
}

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'cut', label: 'Brak (Cięcie)' },
  { value: 'fade', label: 'Płynne wejście' },
  { value: 'dissolve', label: 'Przenikanie' },
  { value: 'dip_black', label: 'Przejście przez czerń' },
  { value: 'dip_white', label: 'Błysk bieli' },
  { value: 'light_leak', label: 'Refleks filmowy' }
];

export function ClipInspector({
  selectedItem,
  selectedClip,
  canMovePrev,
  canMoveNext,
  onUpdateItem,
  onDeleteItem,
  onDuplicateItem,
  onMoveOrder,
  onApplyDurationToAllImages
}: ClipInspectorProps) {
  const [section, setSection] = useState<'basic' | 'fx'>('basic');

  if (!selectedItem || !selectedClip) {
    return (
      <div className="h-full bg-[#141823] border border-white/[0.08] rounded-xl p-5 flex flex-col items-center justify-center text-center gap-2">
        <Sliders className="w-5 h-5 text-zinc-500" />
        <p className="text-xs font-medium text-zinc-300">Brak zaznaczonego ujęcia</p>
        <p className="text-[11px] text-zinc-500">
          Kliknij dowolny klip na osi czasu, aby dostosować czas, kadr, przejście lub kartę tytułową.
        </p>
      </div>
    );
  }

  const isImage = selectedClip.type === 'image';
  const speed = selectedItem.speed || 1;
  const fullVideoDuration = Math.max(0.5, Number((selectedClip.duration / speed).toFixed(2)));
  const isTrimmedVideo =
    !isImage &&
    (selectedItem.sourceStart > 0.05 || Math.abs(selectedItem.duration - fullVideoDuration) > 0.15);

  return (
    <div className="h-full bg-[#141823] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
      <div className="h-10 px-2 border-b border-white/[0.08] flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSection('basic')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap min-h-[36px] ${
              section === 'basic'
                ? 'bg-[#1C2230] text-[#91A8FF] font-semibold'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Klip</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('fx')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              section === 'fx'
                ? 'bg-[#1C2230] text-[#91A8FF] font-semibold'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Przejścia i plansze</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onMoveOrder('prev')}
            disabled={!canMovePrev}
            aria-label="Przesuń ujęcie w lewo"
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMoveOrder('next')}
            disabled={!canMoveNext}
            aria-label="Przesuń ujęcie w prawo"
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 custom-scrollbar text-xs">
        <div className="pb-2.5 border-b border-white/[0.06]">
          <p className="font-semibold text-white truncate">{selectedClip.name}</p>
          <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
            {isImage ? 'Zdjęcie' : 'Wideo'} · {selectedClip.width}×{selectedClip.height} ·{' '}
            {formatTimeSimple(selectedItem.duration)}
          </p>
        </div>

        {section === 'basic' ? (
          <div className="space-y-4">
            {/* Duration or Trim */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="inspector-duration" className="text-zinc-300 font-medium">
                  Czas trwania
                </label>
                <span className="font-mono tabular-nums text-[#91A8FF] font-semibold">
                  {formatTimeSimple(selectedItem.duration)} ({selectedItem.duration.toFixed(1)}s)
                </span>
              </div>
              <input
                id="inspector-duration"
                type="range"
                min={0.5}
                max={isImage ? 20 : Math.max(1, Number(((selectedClip.duration - selectedItem.sourceStart) / speed).toFixed(2)))}
                step={0.1}
                value={selectedItem.duration}
                onChange={(e) => {
                  const nextDur = parseFloat(e.target.value);
                  onUpdateItem(selectedItem.id, {
                    duration: nextDur,
                    sourceEnd: Number((selectedItem.sourceStart + nextDur * speed).toFixed(2))
                  });
                }}
                className="w-full accent-[#6685FF] cursor-pointer"
              />
              {isImage && (
                <button
                  type="button"
                  onClick={() => onApplyDurationToAllImages(selectedItem.duration)}
                  className="text-[11px] text-[#91A8FF] hover:underline cursor-pointer"
                >
                  Zastosuj {selectedItem.duration.toFixed(1)}s do wszystkich zdjęć
                </button>
              )}

              {isTrimmedVideo && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateItem(selectedItem.id, {
                      sourceStart: 0,
                      sourceEnd: selectedClip.duration,
                      duration: fullVideoDuration
                    })
                  }
                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#6685FF]/15 hover:bg-[#6685FF]/25 border border-[#6685FF]/40 text-[#91A8FF] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Przywróć pełny czas filmu ({formatTimeSimple(fullVideoDuration)})</span>
                </button>
              )}

              {!isImage && selectedClip.duration > 0.6 && (
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="inspector-trim-in" className="text-zinc-400">
                      Punkt startu klipu (In)
                    </label>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {formatTimeSimple(selectedItem.sourceStart)}
                    </span>
                  </div>
                  <input
                    id="inspector-trim-in"
                    type="range"
                    min={0}
                    max={Math.max(0, Number((selectedClip.duration - 0.4).toFixed(1)))}
                    step={0.1}
                    value={selectedItem.sourceStart}
                    onChange={(e) => {
                      const nextStart = parseFloat(e.target.value);
                      const maxAvail = Math.max(0.2, selectedClip.duration - nextStart);
                      const nextDur = Math.min(selectedItem.duration, maxAvail / speed);
                      onUpdateItem(selectedItem.id, {
                        sourceStart: nextStart,
                        duration: Number(Math.max(0.2, nextDur).toFixed(2)),
                        sourceEnd: Number(
                          Math.min(selectedClip.duration, nextStart + nextDur * speed).toFixed(2)
                        )
                      });
                    }}
                    className="w-full accent-[#6685FF] cursor-pointer"
                  />
                </div>
              )}
            </div>

            {/* Playback Speed for Video */}
            {!isImage && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-300 font-medium">Prędkość odtwarzania</span>
                  <span className="font-mono tabular-nums text-zinc-200">{selectedItem.speed}×</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {[0.5, 0.75, 1, 1.5, 2].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => {
                        const rawSpan = Math.max(0.2, selectedItem.sourceEnd - selectedItem.sourceStart);
                        onUpdateItem(selectedItem.id, {
                          speed: sp,
                          duration: Number((rawSpan / sp).toFixed(2))
                        });
                      }}
                      className={`py-1.5 rounded-lg font-mono text-[11px] cursor-pointer ${
                        selectedItem.speed === sp
                          ? 'bg-[#6685FF] text-[#070B16] font-bold'
                          : 'bg-[#1C2230] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Fit Mode */}
            <div className="space-y-1.5">
              <span className="text-zinc-300 font-medium block">Dopasowanie kadru</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'fit', label: 'Dopasuj' },
                    { id: 'fill', label: 'Wypełnij' },
                    { id: 'blur', label: 'Rozmyte tło' }
                  ] as Array<{ id: FitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateItem(selectedItem.id, { fitMode: mode.id })}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      selectedItem.fitMode === mode.id
                        ? 'bg-[#6685FF] text-[#070B16] font-semibold'
                        : 'bg-[#1C2230] text-zinc-300 hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scale & Rotation */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="inspector-scale" className="text-zinc-300 font-medium">
                  Skala kadru
                </label>
                <span className="font-mono tabular-nums text-zinc-200">
                  {Math.round((selectedItem.scale || 1) * 100)}%
                </span>
              </div>
              <input
                id="inspector-scale"
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={selectedItem.scale || 1}
                onChange={(e) => onUpdateItem(selectedItem.id, { scale: parseFloat(e.target.value) })}
                className="w-full accent-[#6685FF] cursor-pointer"
              />
            </div>

            {/* Volume (for video) */}
            {!isImage && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-300 font-medium">Głośność klipu</span>
                  <button
                    type="button"
                    onClick={() => onUpdateItem(selectedItem.id, { muted: !selectedItem.muted })}
                    className="flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {selectedItem.muted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                        <span>Wyciszony</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#91A8FF]" />
                        <span className="font-mono tabular-nums">
                          {Math.round(selectedItem.volume * 100)}%
                        </span>
                      </>
                    )}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={selectedItem.muted ? 0 : selectedItem.volume}
                  aria-label="Głośność klipu"
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      volume: parseFloat(e.target.value),
                      muted: false
                    })
                  }
                  className="w-full accent-[#6685FF] cursor-pointer"
                />
              </div>
            )}

            {/* Quick Clip Actions */}
            <div className="pt-2 border-t border-white/[0.06] grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const nextRot = (((selectedItem.rotation || 0) + 90) % 360) as 0 | 90 | 180 | 270;
                  onUpdateItem(selectedItem.id, { rotation: nextRot });
                }}
                className="py-2 rounded-lg bg-[#1C2230] hover:bg-[#283247] text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#91A8FF]" />
                <span>{selectedItem.rotation}°</span>
              </button>
              <button
                type="button"
                onClick={() => onDuplicateItem(selectedItem.id)}
                className="py-2 rounded-lg bg-[#1C2230] hover:bg-[#283247] text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#91A8FF]" />
                <span>Klonuj</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteItem(selectedItem.id)}
                className="py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Usuń</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="trans-in" className="text-zinc-300 font-medium block">
                Przejście wejścia
              </label>
              <select
                id="trans-in"
                value={selectedItem.transitionIn}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, { transitionIn: e.target.value as TransitionType })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-zinc-100 focus:border-[#6685FF] focus:outline-none"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="trans-out" className="text-zinc-300 font-medium block">
                Przejście wyjścia
              </label>
              <select
                id="trans-out"
                value={selectedItem.transitionOut}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, { transitionOut: e.target.value as TransitionType })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-zinc-100 focus:border-[#6685FF] focus:outline-none"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Intro Title Card */}
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-medium text-zinc-200">Karta tytułowa (Intro)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedItem.titleCard?.enabled)}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      titleCard: {
                        enabled: e.target.checked,
                        text: selectedItem.titleCard?.text || 'NOWY ROZDZIAŁ',
                        subtitle: selectedItem.titleCard?.subtitle || 'Kapi-Studio',
                        duration: selectedItem.titleCard?.duration || 2.0,
                        backgroundColor: 'rgba(16, 17, 20, 0.72)'
                      }
                    })
                  }
                  className="accent-[#6685FF] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.titleCard?.enabled && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={selectedItem.titleCard.text}
                    placeholder="Główny tytuł"
                    aria-label="Tekst karty tytułowej"
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        titleCard: { ...selectedItem.titleCard!, text: e.target.value }
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-white focus:border-[#6685FF] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={selectedItem.titleCard.subtitle || ''}
                    placeholder="Podtytuł (opcjonalny)"
                    aria-label="Podtytuł karty tytułowej"
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        titleCard: { ...selectedItem.titleCard!, subtitle: e.target.value }
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-zinc-200 focus:border-[#6685FF] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Outro Card */}
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-medium text-zinc-200">Plansza końcowa (Outro)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedItem.outroCard?.enabled)}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      outroCard: {
                        enabled: e.target.checked,
                        text: selectedItem.outroCard?.text || 'KONIEC FILMU',
                        subtitle: selectedItem.outroCard?.subtitle || 'Dziękujemy za oglądanie',
                        duration: selectedItem.outroCard?.duration || 2.0,
                        backgroundColor: 'rgba(16, 17, 20, 0.82)'
                      }
                    })
                  }
                  className="accent-[#6685FF] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.outroCard?.enabled && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={selectedItem.outroCard.text}
                    placeholder="Tytuł końcowy"
                    aria-label="Tekst planszy końcowej"
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        outroCard: { ...selectedItem.outroCard!, text: e.target.value }
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-white focus:border-[#6685FF] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={selectedItem.outroCard.subtitle || ''}
                    placeholder="Podpis końcowy"
                    aria-label="Podpis planszy końcowej"
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        outroCard: { ...selectedItem.outroCard!, subtitle: e.target.value }
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B0D12] border border-white/10 text-zinc-200 focus:border-[#6685FF] focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
