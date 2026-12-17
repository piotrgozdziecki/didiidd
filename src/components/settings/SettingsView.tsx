import React, { useEffect, useRef, useState } from 'react';
import { Download, Upload, Sparkles, Trash2 } from 'lucide-react';
import type {
  AspectRatioMode,
  ExportResolution,
  FitMode,
  LetterboxMode,
  ProjectSettings,
  ProjectState
} from '../../types/project';
import {
  migrateProjectToLatest,
  sanitizeProjectForStorage,
  slugifyFileName
} from '../../core/timelineEngine';
import { ConfirmModal } from '../common/ConfirmModal';
import { useStudioToast } from '../common/ToastContext';
import {
  getBrowserStorageInfo,
  requestPersistentStorage,
  type BrowserStorageInfo
} from '../../core/storage';

function formatStorageBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return 'Brak danych';
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

interface SettingsViewProps {
  project: ProjectState;
  onUpdateSettings: (updates: Partial<ProjectSettings>) => void;
  onImportProjectJson: (project: ProjectState) => Promise<void>;
  onResetProject: (mode: 'empty' | 'demo') => Promise<void>;
}

export function SettingsView({
  project,
  onUpdateSettings,
  onImportProjectJson,
  onResetProject
}: SettingsViewProps) {
  const toast = useStudioToast();
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [confirmMode, setConfirmMode] = useState<'empty' | 'demo' | null>(null);
  const [browserStorageInfo, setBrowserStorageInfo] = useState<BrowserStorageInfo | null>(null);
  const [isRequestingPersistence, setIsRequestingPersistence] = useState(false);

  useEffect(() => {
    let active = true;
    getBrowserStorageInfo()
      .then((info) => {
        if (active) setBrowserStorageInfo(info);
      })
      .catch(() => {
        if (active) {
          setBrowserStorageInfo({
            supported: false,
            persistent: false,
            usageBytes: null,
            quotaBytes: null
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleProtectLocalStorage = async () => {
    setIsRequestingPersistence(true);
    try {
      const granted = await requestPersistentStorage(true);
      const info = await getBrowserStorageInfo();
      setBrowserStorageInfo(info);
      if (granted || info.persistent) {
        toast.showSuccess('Przeglądarka przyznała trwałą ochronę lokalnym danym Kapi-Studio.');
      } else {
        toast.showInfo(
          'Przeglądarka nie przyznała trwałej ochrony. Projekt działa dalej, ale zachowaj dodatkową kopię na Dysku Google.'
        );
      }
    } catch (reason) {
      toast.showError(
        reason instanceof Error ? reason.message : 'Nie udało się sprawdzić ochrony pamięci przeglądarki.'
      );
    } finally {
      setIsRequestingPersistence(false);
    }
  };

  const handleDownloadJson = () => {
    const clean = sanitizeProjectForStorage(project);
    const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFileName(project.name, 'projekt')}_kapi_studio.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.showSuccess('Pobrano kopię zapasową projektu (.json).');
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const migrated = migrateProjectToLatest(parsed);
      if (!migrated) {
        toast.showError('Wybrany plik nie jest poprawnym projektem Kapi-Studio.');
        return;
      }
      await onImportProjectJson(migrated);
      toast.showSuccess(`Wczytano projekt „${migrated.name}” wraz z dostępnymi materiałami.`);
    } catch (reason) {
      toast.showError(reason instanceof Error ? reason.message : 'Nie udało się odczytać pliku JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
      <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">Ustawienia projektu</h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Domyślne parametry osi czasu, miksowania dźwięku oraz kopia zapasowa projektu.
          </p>
        </div>

        {/* Timeline & Canvas Defaults */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] p-5 space-y-4">
          <h2 className="text-sm font-bold text-white">Format i parametry osi czasu</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="set-aspect" className="text-zinc-300 font-medium block">
                Proporcje obrazu
              </label>
              <select
                id="set-aspect"
                value={project.settings.aspectRatio}
                onChange={(e) => onUpdateSettings({ aspectRatio: e.target.value as AspectRatioMode })}
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
              >
                <option value="16:9">16:9 (YouTube / TV)</option>
                <option value="9:16">9:16 (Reels / TikTok)</option>
                <option value="1:1">1:1 (Kwadrat)</option>
                <option value="4:3">4:3 (Klasyczny)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-res" className="text-zinc-300 font-medium block">
                Docelowa rozdzielczość
              </label>
              <select
                id="set-res"
                value={project.settings.targetResolution}
                onChange={(e) =>
                  onUpdateSettings({ targetResolution: e.target.value as ExportResolution })
                }
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
              >
                <option value="720p">HD 720p</option>
                <option value="1080p">Full HD 1080p</option>
                <option value="vertical_1080p">Pionowe 1080×1920</option>
                <option value="4k">Ultra HD 4K</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-fps" className="text-zinc-300 font-medium block">
                Klatkaż (FPS)
              </label>
              <select
                id="set-fps"
                value={project.settings.targetFps}
                onChange={(e) =>
                  onUpdateSettings({ targetFps: parseInt(e.target.value, 10) as 24 | 30 | 60 })
                }
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
              >
                <option value={24}>24 FPS (Kinowy)</option>
                <option value={30}>30 FPS (Standard)</option>
                <option value={60}>60 FPS (Płynny)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-fit" className="text-zinc-300 font-medium block">
                Domyślne kadrowanie
              </label>
              <select
                id="set-fit"
                value={project.settings.fitMode}
                onChange={(e) => onUpdateSettings({ fitMode: e.target.value as FitMode })}
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
              >
                <option value="fit">Dopasuj cały kadr</option>
                <option value="fill">Wypełnij ekran</option>
                <option value="blur">Rozmyte tło po bokach</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <div className="space-y-1.5">
              <label htmlFor="set-letterbox" className="text-zinc-300 font-medium block">
                Pasy kinowe (Letterbox)
              </label>
              <select
                id="set-letterbox"
                value={project.settings.letterbox}
                onChange={(e) => onUpdateSettings({ letterbox: e.target.value as LetterboxMode })}
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
              >
                <option value="none">Brak pasów (pełny kadr)</option>
                <option value="1.85:1">Kinowy 1.85:1</option>
                <option value="2.39:1">Anamorficzny 2.39:1</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-watermark" className="text-zinc-300 font-medium block">
                Znak wodny projektu
              </label>
              <input
                id="set-watermark"
                type="text"
                value={project.settings.watermarkText}
                placeholder="np. © Kapi-Studio"
                onChange={(e) => onUpdateSettings({ watermarkText: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white placeholder:text-zinc-600 focus:border-[#D5D8DE] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Audio & Playback Preferences */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] p-5 space-y-4">
          <h2 className="text-sm font-bold text-white">Miksowanie dźwięku</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#090A0C] border border-white/[0.06] cursor-pointer">
              <div>
                <span className="font-semibold text-zinc-100 block">
                  Automatyczne ściszanie muzyki (Ducking)
                </span>
                <span className="text-zinc-400">
                  Ścisza podkład muzyczny podczas mówienia lektora
                </span>
              </div>
              <input
                type="checkbox"
                checked={project.settings.audioDucking}
                onChange={(e) => onUpdateSettings({ audioDucking: e.target.checked })}
                className="accent-[#D5D8DE] w-4 h-4 shrink-0 cursor-pointer"
              />
            </label>

            <div className="p-3 rounded-xl bg-[#090A0C] border border-white/[0.06] space-y-2">
              <div className="flex justify-between">
                <span className="font-semibold text-zinc-100">Siła ściszania (Ducking)</span>
                <span className="font-mono tabular-nums text-[#F2F3F5]">
                  {project.settings.duckingIntensity}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={90}
                value={project.settings.duckingIntensity}
                aria-label="Siła automatycznego ściszania muzyki"
                onChange={(e) =>
                  onUpdateSettings({ duckingIntensity: parseInt(e.target.value, 10) })
                }
                className="w-full accent-[#D5D8DE] cursor-pointer"
              />
            </div>

            <div className="p-3 rounded-xl bg-[#090A0C] border border-white/[0.06] space-y-2">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-zinc-100">Głośność odsłuchu podglądu</span>
                <span className="font-mono tabular-nums text-[#F2F3F5]">
                  {Math.round((project.settings.previewVolume ?? 0.9) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round((project.settings.previewVolume ?? 0.9) * 100)}
                aria-label="Głośność odsłuchu podglądu"
                onChange={(e) =>
                  onUpdateSettings({ previewVolume: parseInt(e.target.value, 10) / 100 })
                }
                className="w-full accent-[#D5D8DE] cursor-pointer"
              />
              <p className="text-[11px] leading-relaxed text-zinc-500">
                Wpływa wyłącznie na odsłuch w edytorze. Nie zmienia głośności gotowego filmu.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#090A0C] border border-white/[0.06] space-y-2">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-zinc-100">Poziom wyjściowy eksportu</span>
                <span className="font-mono tabular-nums text-[#F2F3F5]">
                  {Math.round((project.settings.masterVolume ?? 0.9) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round((project.settings.masterVolume ?? 0.9) * 100)}
                aria-label="Poziom wyjściowy dźwięku w eksporcie"
                onChange={(e) =>
                  onUpdateSettings({ masterVolume: parseInt(e.target.value, 10) / 100 })
                }
                className="w-full accent-[#D5D8DE] cursor-pointer"
              />
              <p className="text-[11px] leading-relaxed text-zinc-500">
                Ten poziom wpływa wyłącznie na miks dźwięku w renderowanym pliku wideo.
              </p>
            </div>
          </div>
        </section>

        {/* Backup & Restore */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white">Kopia zapasowa i przenoszenie</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Projekt zapisuje się automatycznie w pamięci przeglądarki (IndexedDB). Plik JSON
              przenosi układ, ustawienia i napisy, ale nie osadza plików wideo, zdjęć ani audio.
              Pełną kopię materiałów źródłowych wykonaj przez Dysk Google.
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#090A0C] p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-zinc-100">Pamięć lokalna przeglądarki</span>
                {browserStorageInfo?.persistent ? (
                  <span className="rounded-full bg-white/[0.1] px-2 py-0.5 text-[10px] font-semibold text-zinc-100">
                    Ochrona przyznana
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    Ochrona nieaktywna
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                Zajętość: {formatStorageBytes(browserStorageInfo?.usageBytes ?? null)}
                {' / '}
                {formatStorageBytes(browserStorageInfo?.quotaBytes ?? null)}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                {browserStorageInfo?.persistent
                  ? 'Przeglądarka zadeklarowała, że nie będzie automatycznie usuwać tych danych pod presją miejsca.'
                  : browserStorageInfo?.supported
                    ? 'Możesz poprosić przeglądarkę o ochronę przed automatycznym czyszczeniem. Decyzja należy do przeglądarki.'
                    : 'Ta przeglądarka nie udostępnia funkcji trwałej ochrony pamięci. Kopia na Dysku Google nadal jest zalecana.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleProtectLocalStorage}
              disabled={!browserStorageInfo?.supported || browserStorageInfo.persistent || isRequestingPersistence}
              className="min-h-10 shrink-0 rounded-lg border border-white/10 bg-[#202328] px-3 text-xs font-semibold text-zinc-100 hover:bg-[#2A2D32] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isRequestingPersistence
                ? 'Sprawdzam…'
                : browserStorageInfo?.persistent
                  ? 'Dane chronione'
                  : 'Chroń lokalne dane'}
            </button>
          </div>

          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleUploadJson}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-xs sm:text-sm font-medium text-white flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#F2F3F5]" />
              <span>Zapisz strukturę (.json)</span>
            </button>

            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-xs sm:text-sm font-medium text-white flex items-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#F2F3F5]" />
              <span>Wczytaj strukturę (.json)</span>
            </button>
          </div>
        </section>

        {/* Reset Zone */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white">Zarządzanie projektem</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Przywróć przykładowy projekt demonstracyjny lub rozpocznij od pustej osi czasu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmMode('demo')}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-xs sm:text-sm font-medium text-zinc-100 flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F2F3F5]" />
              <span>Przywróć projekt demo</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmMode('empty')}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs sm:text-sm font-medium text-rose-300 flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Wyczyść i zacznij od zera</span>
            </button>
          </div>
        </section>

        <ConfirmModal
          isOpen={confirmMode !== null}
          title={
            confirmMode === 'demo'
              ? 'Przywrócić projekt demonstracyjny?'
              : 'Wyczyścić cały bieżący projekt?'
          }
          message={
            confirmMode === 'demo'
              ? 'Obecne zmiany na osi czasu zostaną zastąpione przykładowym projektem „Podróż przez Alpy”.'
              : 'Wszystkie lokalne pliki, napisy i ścieżki z bieżącego projektu zostaną usunięte.'
          }
          confirmLabel={confirmMode === 'demo' ? 'Przywróć demo' : 'Wyczyść projekt'}
          destructive={confirmMode === 'empty'}
          onConfirm={async () => {
            const mode = confirmMode;
            setConfirmMode(null);
            if (mode) {
              await onResetProject(mode);
              toast.showSuccess(
                mode === 'demo'
                  ? 'Przywrócono projekt demonstracyjny.'
                  : 'Utworzono czysty, pusty projekt.'
              );
            }
          }}
          onCancel={() => setConfirmMode(null)}
        />
      </div>
    </div>
  );
}
