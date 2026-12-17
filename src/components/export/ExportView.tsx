import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GoogleDriveUser } from '../../core/googleDriveAuth';
import {
  Download,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Cloud,
  ExternalLink,
  LoaderCircle,
  X,
  Film,
  Smartphone,
  Sparkles,
  Play,
  UploadCloud
} from 'lucide-react';
import type {
  ExportHistoryItem,
  ExportQuality,
  ExportResolution,
  LetterboxMode,
  ProjectSettings,
  ProjectState
} from '../../types/project';
import {
  formatTimeSimple,
  getResolutionDimensions,
  getTotalTimelineDuration,
  slugifyFileName
} from '../../core/timelineEngine';
import { renderProjectToVideo } from '../../core/videoExporter';
import {
  DriveApiError,
  findExportedVideoInDrive,
  uploadExportedVideoToDrive,
  type DriveExportUploadResult
} from '../../core/googleDrive';
import {
  googleSignIn,
  initAuth,
  invalidateAccessToken,
  loadGoogleIdentityScript
} from '../../core/googleDriveAuth';
import { ConfirmModal } from '../common/ConfirmModal';
import { useStudioToast } from '../common/ToastContext';

interface ExportViewProps {
  project: ProjectState;
  exportHistory: ExportHistoryItem[];
  onExportComplete: (item: ExportHistoryItem) => void;
  onUpdateSettings: (updates: Partial<ProjectSettings>) => void;
  onNavigateMontage: () => void;
}

type PresetId = 'fast_720' | 'balanced_1080' | 'smooth_60' | 'reels_9_16' | 'master_4k';

const EXPORT_PRESETS: Array<{
  id: PresetId;
  title: string;
  spec: string;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  aspectRatio?: '16:9' | '9:16';
}> = [
  {
    id: 'fast_720',
    title: 'Szybki podgląd',
    spec: '720p · 30 FPS',
    resolution: '720p',
    fps: 30,
    quality: 'standard'
  },
  {
    id: 'balanced_1080',
    title: 'Full HD 1080p',
    spec: '1080p · 30 FPS',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    aspectRatio: '16:9'
  },
  {
    id: 'smooth_60',
    title: 'Płynne 60 FPS',
    spec: '1080p · 60 FPS',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    aspectRatio: '16:9'
  },
  {
    id: 'reels_9_16',
    title: 'Reels / TikTok',
    spec: '9:16 · 60 FPS',
    resolution: 'vertical_1080p',
    fps: 60,
    quality: 'high',
    aspectRatio: '9:16'
  },
  {
    id: 'master_4k',
    title: 'Master 4K UHD',
    spec: '4K · 60 FPS',
    resolution: '4k',
    fps: 60,
    quality: 'maximum',
    aspectRatio: '16:9'
  }
];

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExportView({
  project,
  exportHistory,
  onExportComplete,
  onUpdateSettings,
  onNavigateMontage
}: ExportViewProps) {
  const toast = useStudioToast();
  const [resolution, setResolution] = useState<ExportResolution>(project.settings.targetResolution);
  const [fps, setFps] = useState<24 | 30 | 60>(project.settings.targetFps);
  const [quality, setQuality] = useState<ExportQuality>(
    project.settings.targetResolution === '4k' ? 'maximum' : 'high'
  );
  const selectedPreset =
    EXPORT_PRESETS.find(
      (preset) =>
        preset.resolution === resolution &&
        preset.fps === fps &&
        preset.quality === quality &&
        (!preset.aspectRatio || preset.aspectRatio === project.settings.aspectRatio)
    )?.id ?? null;
  const [includeSubtitles, setIncludeSubtitles] = useState(true);
  const [includeLetterbox, setIncludeLetterbox] = useState(project.settings.letterbox !== 'none');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [isRendering, setIsRendering] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [latestOutput, setLatestOutput] = useState<ExportHistoryItem | null>(
    exportHistory[0] || null
  );

  // Google Drive export state (access token stored strictly in memory via googleDriveAuth)
  const [driveUser, setDriveUser] = useState<GoogleDriveUser | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isGoogleIdentityReady, setIsGoogleIdentityReady] = useState(false);
  const [isGoogleIdentityLoading, setIsGoogleIdentityLoading] = useState(true);
  const [googleIdentityError, setGoogleIdentityError] = useState<string | null>(null);
  const [isSigningInDrive, setIsSigningInDrive] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveUploadPct, setDriveUploadPct] = useState(0);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [driveUploadsById, setDriveUploadsById] = useState<Record<string, DriveExportUploadResult>>({});
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    item: ExportHistoryItem;
    blob: Blob;
    existingFileId: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const prepareGoogleIdentity = useCallback(async () => {
    setIsGoogleIdentityLoading(true);
    setGoogleIdentityError(null);
    try {
      await loadGoogleIdentityScript();
      setIsGoogleIdentityReady(true);
    } catch (reason) {
      setIsGoogleIdentityReady(false);
      setGoogleIdentityError(
        reason instanceof Error
          ? reason.message
          : 'Nie udało się załadować logowania Google. Sprawdź połączenie z internetem.'
      );
    } finally {
      setIsGoogleIdentityLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setDriveUser(user);
        setDriveToken(token);
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
      }
    );
    void prepareGoogleIdentity();
    return unsubscribe;
  }, [prepareGoogleIdentity]);

  const totalDuration = useMemo(
    () => getTotalTimelineDuration(project.timelineItems),
    [project.timelineItems]
  );

  const dims = useMemo(
    () => getResolutionDimensions(resolution, project.settings.aspectRatio),
    [resolution, project.settings.aspectRatio]
  );

  const estimatedMb = useMemo(() => {
    const baseBitrateMbps: Record<ExportQuality, number> = {
      standard: 4,
      high: 8,
      maximum: 16
    };
    const pixelScale = Math.max(1, (dims.width * dims.height) / (1920 * 1080));
    const targetBitrateMbps = Math.min(48, baseBitrateMbps[quality] * Math.min(3, pixelScale));
    return Math.max(0.4, (totalDuration * targetBitrateMbps) / 8);
  }, [totalDuration, quality, dims.width, dims.height]);

  const applyPreset = (preset: (typeof EXPORT_PRESETS)[number]) => {
    setResolution(preset.resolution);
    setFps(preset.fps);
    setQuality(preset.quality);
    if (preset.aspectRatio) {
      onUpdateSettings({
        aspectRatio: preset.aspectRatio,
        targetResolution: preset.resolution,
        targetFps: preset.fps,
        fitMode: preset.aspectRatio === '9:16' ? 'fill' : project.settings.fitMode
      });
    } else {
      onUpdateSettings({ targetResolution: preset.resolution, targetFps: preset.fps });
    }
  };

  const ensureDriveSession = async (): Promise<string | null> => {
    if (driveToken) return driveToken;
    if (!isGoogleIdentityReady) {
      toast.showError(
        googleIdentityError || 'Logowanie Google jest jeszcze uruchamiane. Spróbuj ponownie za chwilę.'
      );
      return null;
    }
    setIsSigningInDrive(true);
    try {
      const result = await googleSignIn();
      setDriveUser(result.user);
      setDriveToken(result.accessToken);
      return result.accessToken;
    } catch (reason: any) {
      toast.showError(
        reason?.message || 'Logowanie przez Google zostało anulowane lub zablokowane.'
      );
      return null;
    } finally {
      setIsSigningInDrive(false);
    }
  };

  const resolveBlobForExportItem = async (item: ExportHistoryItem): Promise<Blob> => {
    if (item.blob && item.blob.size > 0) return item.blob;
    const response = await fetch(item.blobUrl);
    if (!response.ok) {
      throw new Error('Nie udało się odczytać wyrenderowanego pliku wideo z pamięci.');
    }
    const blob = await response.blob();
    if (blob.size === 0) {
      throw new Error('Wyrenderowany plik wideo jest pusty.');
    }
    return blob;
  };

  const performDriveUpload = async (
    item: ExportHistoryItem,
    blob: Blob,
    token: string,
    existingFileId?: string
  ) => {
    setIsUploadingDrive(true);
    setUploadingItemId(item.id);
    setDriveUploadPct(2);
    try {
      const uploaded = await uploadExportedVideoToDrive({
        blob,
        fileName: item.fileName,
        mimeType: item.mimeType,
        projectName: project.name,
        accessToken: token,
        existingFileId,
        onProgress: setDriveUploadPct
      });
      setDriveUploadsById((prev) => ({ ...prev, [item.id]: uploaded }));
      toast.showSuccess(
        `Wysłano „${uploaded.fileName}” do folderu „${uploaded.folderName}” na Dysku Google.`
      );
    } catch (reason: any) {
      if (reason instanceof DriveApiError && reason.status === 401) {
        invalidateAccessToken();
        setDriveToken(null);
        toast.showError('Sesja Google wygasła. Kliknij ponownie eksport na Dysk, aby się zalogować.');
        return;
      }
      toast.showError(reason?.message || 'Nie udało się przesłać wideo na Dysk Google.');
    } finally {
      setIsUploadingDrive(false);
      setUploadingItemId(null);
      setDriveUploadPct(0);
    }
  };

  const handleUploadExportItemToDrive = async (
    item: ExportHistoryItem,
    overrideToken?: string
  ) => {
    const token = overrideToken || (await ensureDriveSession());
    if (!token) return;

    setIsUploadingDrive(true);
    setUploadingItemId(item.id);
    setDriveUploadPct(1);
    try {
      const blob = await resolveBlobForExportItem(item);
      const existing = await findExportedVideoInDrive(item.fileName, token);
      if (existing) {
        setIsUploadingDrive(false);
        setUploadingItemId(null);
        setDriveUploadPct(0);
        setPendingOverwrite({ item, blob, existingFileId: existing.id });
        return;
      }
      await performDriveUpload(item, blob, token);
    } catch (reason: any) {
      setIsUploadingDrive(false);
      setUploadingItemId(null);
      setDriveUploadPct(0);
      if (reason instanceof DriveApiError && reason.status === 401) {
        invalidateAccessToken();
        setDriveToken(null);
        toast.showError('Sesja Google wygasła. Zaloguj się ponownie do Dysku Google.');
        return;
      }
      toast.showError(reason?.message || 'Nie udało się przygotować wysyłki na Dysk Google.');
    }
  };

  const runExport = async (alsoUploadToDrive: boolean) => {
    if (project.timelineItems.length === 0) {
      toast.showWarning('Dodaj najpierw ujęcia na oś czasu, zanim uruchomisz eksport.');
      return;
    }

    let tokenForDrive: string | undefined;
    if (alsoUploadToDrive) {
      const token = await ensureDriveSession();
      if (!token) return;
      tokenForDrive = token;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRendering(true);
    setProgressPct(2);
    setStatusLabel('Inicjalizacja silnika renderowania...');

    try {
      const result = await renderProjectToVideo(project, {
        resolution,
        fps,
        quality,
        includeSubtitles,
        includeLetterbox,
        signal: controller.signal,
        onProgress: (pct, label) => {
          setProgressPct(pct);
          setStatusLabel(label);
        }
      });

      const safeSlug = slugifyFileName(project.name, 'kapi_studio_film');
      const fileName = `${safeSlug}_${resolution}.${result.fileExtension}`;

      const record: ExportHistoryItem = {
        id: `exp_${Date.now()}`,
        fileName,
        resolutionLabel: `${result.width}×${result.height}`,
        aspectRatio: project.settings.aspectRatio,
        fps,
        durationSec: result.durationSec,
        sizeBytes: result.blob.size,
        createdAt: new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }),
        blobUrl: result.blobUrl,
        mimeType: result.mimeType,
        blob: result.blob
      };

      setLatestOutput(record);
      onExportComplete(record);

      if (alsoUploadToDrive && tokenForDrive) {
        setIsRendering(false);
        abortRef.current = null;
        await handleUploadExportItemToDrive(record, tokenForDrive);
      } else {
        toast.showSuccess(`Wyeksportowano plik ${fileName} (${formatSize(result.blob.size)}).`);
      }
    } catch (err: any) {
      if (err?.message?.includes('anulowany')) {
        toast.showInfo('Eksport został zatrzymany.');
      } else {
        toast.showError(err?.message || 'Nie udało się wyrenderować wideo.');
      }
    } finally {
      setIsRendering(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const latestDriveUpload = latestOutput ? driveUploadsById[latestOutput.id] : undefined;
  const isBusyAny = isRendering || isUploadingDrive || isSigningInDrive;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
      <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white">Eksport wideo</h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              Wybierz profil jakości, wyrenderuj plik lub wyślij gotowe wideo bezpośrednio na Dysk Google.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-zinc-400">
            {project.timelineItems.length} ujęć · {formatTimeSimple(totalDuration)} · {dims.width}×
            {dims.height} · ~{estimatedMb.toFixed(1)} MB
          </div>
        </div>

        {/* Preset Selector Grid */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-200">Wybierz profil eksportu</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {EXPORT_PRESETS.map((preset) => {
              const isSelected = selectedPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isBusyAny}
                  onClick={() => applyPreset(preset)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'bg-[#D5D8DE]/15 border-[#D5D8DE] text-white'
                      : 'bg-[#15171B] border-white/[0.08] hover:border-white/20 text-zinc-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    {preset.id === 'reels_9_16' ? (
                      <Smartphone className="w-4 h-4 text-[#F2F3F5]" />
                    ) : preset.id === 'master_4k' ? (
                      <Sparkles className="w-4 h-4 text-[#F2F3F5]" />
                    ) : (
                      <Film className="w-4 h-4 text-[#F2F3F5]" />
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold truncate">{preset.title}</div>
                  <div className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5">
                    {preset.spec}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Profil Master 4K renderuje pełne 3840×2160 na komputerach z odpowiednimi zasobami.
            Na telefonach i urządzeniach z ograniczoną pamięcią rozdzielczość jest automatycznie
            obniżana do bezpiecznego limitu 2560 px na dłuższym boku.
          </p>
        </section>

        {/* Collapsible Advanced Options */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            aria-expanded={showAdvanced}
            className="w-full px-5 py-3.5 flex items-center justify-between text-sm font-semibold text-zinc-200 hover:bg-white/[0.02] cursor-pointer"
          >
            <span>Opcje zaawansowane (jakość, pasy kinowe, znak wodny)</span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-zinc-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            )}
          </button>

          {showAdvanced && (
            <div className="px-5 pb-5 pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="exp-quality" className="text-zinc-300 font-medium block">
                  Bitrate i kompresja
                </label>
                <select
                  id="exp-quality"
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as ExportQuality)}
                  className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
                >
                  <option value="standard">Standardowy (mniejszy plik)</option>
                  <option value="high">Wysoki (zalecany na YouTube / Social)</option>
                  <option value="maximum">Maksymalny (archiwizacja Master)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-letterbox" className="text-zinc-300 font-medium block">
                  Pasy kinowe (Letterbox)
                </label>
                <select
                  id="exp-letterbox"
                  value={project.settings.letterbox}
                  onChange={(e) => {
                    const lb = e.target.value as LetterboxMode;
                    onUpdateSettings({ letterbox: lb });
                    setIncludeLetterbox(lb !== 'none');
                  }}
                  className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
                >
                  <option value="none">Brak pasów (pełny kadr)</option>
                  <option value="1.85:1">Kinowy 1.85:1 (subtelne pasy)</option>
                  <option value="2.39:1">Anamorficzny 2.39:1 (szeroki ekran)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-watermark" className="text-zinc-300 font-medium block">
                  Znak wodny w rogu (opcjonalny)
                </label>
                <input
                  id="exp-watermark"
                  type="text"
                  value={project.settings.watermarkText}
                  placeholder="np. © Kapi-Studio"
                  onChange={(e) => onUpdateSettings({ watermarkText: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#090A0C] border border-white/10 text-white placeholder:text-zinc-600 focus:border-[#D5D8DE] focus:outline-none"
                />
              </div>

              <div className="flex flex-col justify-end gap-2">
                <label className="flex items-center gap-2.5 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    checked={includeSubtitles}
                    onChange={(e) => setIncludeSubtitles(e.target.checked)}
                    className="accent-[#D5D8DE] w-4 h-4 cursor-pointer"
                  />
                  <span>Wypal napisy bezpośrednio w obrazie wideo</span>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Primary Export CTA Card */}
        <section className="rounded-2xl bg-[#15171B] border border-white/[0.08] p-5 sm:p-6 space-y-4">
          {project.timelineItems.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Brak ujęć do wyrenderowania</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Dodaj przynajmniej jedno wideo lub zdjęcie na oś czasu, aby rozpocząć eksport.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateMontage}
                className="px-4 py-2.5 rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                Wróć do montażu
              </button>
            </div>
          ) : isRendering ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-white">{statusLabel}</span>
                <span className="text-sm font-mono tabular-nums font-bold text-[#F2F3F5]">
                  {progressPct}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#090A0C] overflow-hidden">
                <div
                  className="h-full bg-[#D5D8DE] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-3.5 py-2 rounded-lg bg-[#202328] hover:bg-rose-600/20 text-xs font-medium text-rose-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Anuluj renderowanie</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">Gotowy do renderowania</p>
                <p className="text-xs text-zinc-400 font-mono tabular-nums">
                  {project.name} · {dims.width}×{dims.height} · {fps} FPS ·{' '}
                  {formatTimeSimple(totalDuration)}
                </p>
                {driveUser?.email && driveToken && (
                  <p className="text-[11px] text-zinc-400 flex items-center gap-1.5 pt-0.5">
                    <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Połączono z Dyskiem Google: {driveUser.email}</span>
                  </p>
                )}
                {!isGoogleIdentityReady && !driveToken && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-zinc-400">
                    <span>
                      {isGoogleIdentityLoading
                        ? 'Ładowanie logowania Google...'
                        : googleIdentityError || 'Logowanie Google jest niedostępne.'}
                    </span>
                    {!isGoogleIdentityLoading && (
                      <button
                        type="button"
                        onClick={() => void prepareGoogleIdentity()}
                        className="min-h-7 rounded-md border border-white/10 px-2 text-zinc-300 hover:bg-white/[0.05] hover:text-white cursor-pointer"
                      >
                        Ponów
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void runExport(true)}
                  disabled={isBusyAny || (!driveToken && !isGoogleIdentityReady)}
                  className="px-4 py-3 min-h-[46px] rounded-xl border border-white/15 bg-[#202328] hover:bg-[#2A2D32] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isSigningInDrive || (isUploadingDrive && !uploadingItemId) ? (
                    <LoaderCircle className="w-4 h-4 animate-spin" />
                  ) : (
                    <Cloud className="w-4 h-4 text-[#F2F3F5]" />
                  )}
                  <span>
                    {driveToken ? 'Renderuj i wyślij na Dysk' : 'Eksportuj na Dysk Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void runExport(false)}
                  disabled={isBusyAny}
                  className="px-6 py-3 min-h-[46px] rounded-xl bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  <span>Rozpocznij eksport</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Latest Rendered Output Preview, Local Download & Direct Google Drive Export */}
        {latestOutput && (
          <section className="rounded-2xl bg-[#15171B] border border-emerald-500/35 p-5 space-y-4 animate-fade-in">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{latestOutput.fileName}</p>
                  <p className="text-xs text-zinc-400 font-mono tabular-nums">
                    {latestOutput.resolutionLabel} · cel {latestOutput.fps} FPS ·{' '}
                    {formatSize(latestOutput.sizeBytes)} · {latestOutput.createdAt}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                {latestDriveUpload ? (
                  <a
                    href={latestDriveUpload.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 min-h-[42px] rounded-xl border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>Otwórz na Dysku Google</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isBusyAny || (!driveToken && !isGoogleIdentityReady)}
                    onClick={() => void handleUploadExportItemToDrive(latestOutput)}
                    className="px-4 py-2.5 min-h-[42px] rounded-xl border border-white/15 bg-[#202328] hover:bg-[#2A2D32] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingDrive && uploadingItemId === latestOutput.id ? (
                      <>
                        <LoaderCircle className="w-4 h-4 animate-spin" />
                        <span>Wysyłanie na Dysk ({driveUploadPct}%)</span>
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-4 h-4" />
                        <span>Wyślij na Dysk Google</span>
                      </>
                    )}
                  </button>
                )}

                <a
                  href={latestOutput.blobUrl}
                  download={latestOutput.fileName}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#08090B] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  <span>Pobierz wideo na dysk</span>
                </a>
              </div>
            </div>

            {isUploadingDrive && uploadingItemId === latestOutput.id && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Przesyłanie ukończonego wideo na Dysk Google…</span>
                  <span className="font-mono tabular-nums font-semibold">{driveUploadPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#090A0C] overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${driveUploadPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="rounded-xl overflow-hidden bg-black border border-white/10 max-h-72 flex items-center justify-center">
              <video
                src={latestOutput.blobUrl}
                controls
                playsInline
                className="max-h-72 w-full object-contain"
              />
            </div>
          </section>
        )}

        {/* Export History */}
        {exportHistory.length > 1 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-zinc-200">
              Historia ostatnich eksportów ({exportHistory.length})
            </h2>
            <div className="rounded-xl bg-[#15171B] border border-white/[0.08] divide-y divide-white/[0.06]">
              {exportHistory.map((item) => {
                const uploaded = driveUploadsById[item.id];
                const isUploadingThis = isUploadingDrive && uploadingItemId === item.id;
                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">{item.fileName}</p>
                      <p className="text-zinc-400 font-mono tabular-nums">
                        {item.resolutionLabel} · {formatSize(item.sizeBytes)} · {item.createdAt}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setLatestOutput(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-zinc-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 text-[#F2F3F5]" />
                        <span>Podgląd</span>
                      </button>

                      {uploaded ? (
                        <a
                          href={uploaded.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-semibold flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Dysk Google</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusyAny || (!driveToken && !isGoogleIdentityReady)}
                          onClick={() => void handleUploadExportItemToDrive(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-zinc-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {isUploadingThis ? (
                            <LoaderCircle className="w-3 h-3 animate-spin" />
                          ) : (
                            <Cloud className="w-3 h-3" />
                          )}
                          <span>{isUploadingThis ? `${driveUploadPct}%` : 'Na Dysk'}</span>
                        </button>
                      )}

                      <a
                        href={item.blobUrl}
                        download={item.fileName}
                        className="px-2.5 py-1.5 rounded-lg bg-[#D5D8DE]/15 hover:bg-[#D5D8DE]/25 text-[#F2F3F5] font-semibold"
                      >
                        Pobierz
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <ConfirmModal
        isOpen={pendingOverwrite !== null}
        title="Nadpisać wideo na Dysku Google?"
        message={
          pendingOverwrite
            ? `W folderze „Kapi-Studio — Eksporty” na Twoim Dysku Google istnieje już plik „${pendingOverwrite.item.fileName}”. Czy zastąpić go nowo wyeksportowanym filmem?`
            : ''
        }
        confirmLabel="Nadpisz na Dysku"
        onCancel={() => setPendingOverwrite(null)}
        onConfirm={() => {
          const target = pendingOverwrite;
          setPendingOverwrite(null);
          if (!target) return;
          void (async () => {
            const token = driveToken || (await ensureDriveSession());
            if (!token) return;
            await performDriveUpload(
              target.item,
              target.blob,
              token,
              target.existingFileId
            );
          })();
        }}
      />
    </div>
  );
}
