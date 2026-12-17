import React, { useState, useRef } from 'react';
import {
  X,
  Wand2,
  Type,
  Mic,
  Square,
  Music,
  Upload,
  Plus,
  Trash2,
  Download,
  Zap,
  Bookmark,
  Check
} from 'lucide-react';
import type {
  AudioTrackItem,
  ColorGradePreset,
  ProjectState,
  ProjectTemplate,
  SubtitleStyle,
  TextLayer,
  TimelineItem,
  TransitionType
} from '../../types/project';
import {
  alignTimelineToBpm,
  COLOR_GRADE_PRESETS,
  exportSubtitlesToSrt,
  formatTimeSimple,
  getTotalTimelineDuration,
  parseSrtToTextLayers,
  resequenceTimelineItems,
  slugifyFileName
} from '../../core/timelineEngine';
import {
  BUILTIN_MUSIC_PRESETS,
  probeAudioDuration,
  synthesizeStudioTrackWav
} from '../../core/mediaProber';
import { PROJECT_TEMPLATES } from '../../core/demoProject';
import { studioStorage, urlRegistry } from '../../core/storage';
import { useStudioToast } from '../common/ToastContext';

function ModalFrame({
  title,
  subtitle,
  onClose,
  children
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] bg-[#13151a] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-bold text-white">{title}</h2>
            {subtitle && <p className="text-xs text-zinc-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Zamknij ${title}`}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 custom-scrollbar">{children}</div>
      </div>
    </div>
  );
}

/* 1. AUTO-MONTAŻ MODAL */
export function AutoMontageModal({
  isOpen,
  onClose,
  project,
  onApply
}: {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onApply: (updater: (prev: ProjectState) => ProjectState) => void;
}) {
  const toast = useStudioToast();
  const [pacing, setPacing] = useState<'calm' | 'cinematic' | 'fast'>('cinematic');
  const [transition, setTransition] = useState<TransitionType>('dissolve');
  const [colorPreset, setColorPreset] = useState<ColorGradePreset>('cinematic_warm');
  const [includeIntro, setIncludeIntro] = useState(true);
  const [includeOutro, setIncludeOutro] = useState(true);
  const [introTitle, setIntroTitle] = useState(project.name.toUpperCase());

  if (!isOpen) return null;

  const visualClips = project.mediaLibrary.filter((c) => c.type !== 'audio');

  const handleRun = () => {
    if (visualClips.length === 0) {
      toast.showWarning('Dodaj najpierw filmy lub zdjęcia do biblioteki mediów.');
      return;
    }

    const sortedClips = [...visualClips].sort((a, b) => {
      const ta = new Date(a.capturedAt || a.createdAt).getTime();
      const tb = new Date(b.capturedAt || b.createdAt).getTime();
      if (ta !== tb) return ta - tb;
      return a.name.localeCompare(b.name, 'pl', { numeric: true });
    });

    const targetDur = pacing === 'fast' ? 2.4 : pacing === 'calm' ? 5.5 : 4.0;
    const presetDef = COLOR_GRADE_PRESETS[colorPreset];

    const generated: TimelineItem[] = sortedClips.map((clip, idx) => {
      const dur =
        clip.type === 'video' ? Math.min(clip.duration, targetDur) : targetDur;
      const isFirst = idx === 0;
      const isLast = idx === sortedClips.length - 1;

      return {
        id: `auto_${Date.now()}_${idx}`,
        clipId: clip.id,
        trackId: 'v1',
        sourceStart: 0,
        sourceEnd: dur,
        timelineStart: 0,
        duration: dur,
        speed: 1,
        volume: 1,
        muted: false,
        fitMode: project.settings.fitMode,
        scale: 1,
        rotation: 0,
        transitionIn: isFirst ? 'fade' : transition,
        transitionOut: isLast ? 'dip_black' : 'cut',
        transitionDuration: pacing === 'fast' ? 0.35 : 0.65,
        titleCard:
          isFirst && includeIntro
            ? {
                enabled: true,
                text: introTitle.trim() || project.name.toUpperCase(),
                subtitle: 'Zmontowano w Kapi-Studio',
                duration: Math.min(2.2, dur * 0.6),
                backgroundColor: 'rgba(11, 12, 15, 0.72)'
              }
            : undefined,
        outroCard:
          isLast && includeOutro
            ? {
                enabled: true,
                text: 'KONIEC FILMU',
                subtitle: 'Dziękujemy za oglądanie',
                duration: Math.min(2.0, dur * 0.55),
                backgroundColor: 'rgba(11, 12, 15, 0.84)'
              }
            : undefined
      };
    });

    onApply((prev) => ({
      ...prev,
      timelineItems: resequenceTimelineItems(generated),
      settings: {
        ...prev.settings,
        colorPreset,
        colorGrade: { ...presetDef.adjustments }
      }
    }));

    toast.showSuccess(`Ułożono automatyczny montaż z ${generated.length} ujęć.`);
    onClose();
  };

  return (
    <ModalFrame
      title="Auto-Montaż"
      subtitle="Automatyczne ułożenie chronologiczne ujęć z przejściami, kartami i gradacją barwną."
      onClose={onClose}
    >
      <div className="space-y-5 text-xs">
        <div className="space-y-2">
          <span className="font-semibold text-zinc-200 block">Tempo cięć</span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'calm', label: 'Spokojne (~5.5s)' },
                { id: 'cinematic', label: 'Kinowe (~4.0s)' },
                { id: 'fast', label: 'Dynamiczne (~2.4s)' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPacing(opt.id)}
                className={`py-2.5 px-2 rounded-xl border font-medium cursor-pointer ${
                  pacing === opt.id
                    ? 'bg-[#14b8a6]/15 border-[#14b8a6] text-white font-semibold'
                    : 'bg-[#1a1d24] border-white/[0.08] text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="am-trans" className="font-semibold text-zinc-200 block">
              Styl przejść między ujęciami
            </label>
            <select
              id="am-trans"
              value={transition}
              onChange={(e) => setTransition(e.target.value as TransitionType)}
              className="w-full h-9 px-3 rounded-lg bg-[#0b0c0f] border border-white/10 text-white"
            >
              <option value="dissolve">Przenikanie</option>
              <option value="fade">Płynne wyciemnienie</option>
              <option value="light_leak">Refleks filmowy</option>
              <option value="dip_black">Przejście przez czerń</option>
              <option value="cut">Ostre cięcia (Cut)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="am-color" className="font-semibold text-zinc-200 block">
              Styl kolorystyczny
            </label>
            <select
              id="am-color"
              value={colorPreset}
              onChange={(e) => setColorPreset(e.target.value as ColorGradePreset)}
              className="w-full h-9 px-3 rounded-lg bg-[#0b0c0f] border border-white/10 text-white"
            >
              {(Object.keys(COLOR_GRADE_PRESETS) as ColorGradePreset[]).map((key) => (
                <option key={key} value={key}>
                  {COLOR_GRADE_PRESETS[key].name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
          <label className="flex items-center gap-2.5 cursor-pointer text-zinc-200">
            <input
              type="checkbox"
              checked={includeIntro}
              onChange={(e) => setIncludeIntro(e.target.checked)}
              className="accent-[#14b8a6] w-4 h-4"
            />
            <span>Dodaj planszę tytułową na początku filmu</span>
          </label>
          {includeIntro && (
            <input
              type="text"
              value={introTitle}
              onChange={(e) => setIntroTitle(e.target.value)}
              placeholder="Tytuł otwarcia"
              aria-label="Tytuł planszy otwarcia"
              className="w-full h-9 px-3 rounded-lg bg-[#0b0c0f] border border-white/10 text-white"
            />
          )}
          <label className="flex items-center gap-2.5 cursor-pointer text-zinc-200">
            <input
              type="checkbox"
              checked={includeOutro}
              onChange={(e) => setIncludeOutro(e.target.checked)}
              className="accent-[#14b8a6] w-4 h-4"
            />
            <span>Dodaj napisy końcowe na ostatnim ujęciu</span>
          </label>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
          <span className="text-zinc-400 font-mono">Dostępnych ujęć: {visualClips.length}</span>
          <button
            type="button"
            onClick={handleRun}
            className="px-5 py-2.5 rounded-xl bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] font-bold flex items-center gap-2 cursor-pointer"
          >
            <Wand2 className="w-4 h-4" />
            <span>Zbuduj oś czasu</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 2. NAPISY I SRT MODAL */
export function SubtitlesModal({
  isOpen,
  onClose,
  project,
  onSaveTextLayers
}: {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onSaveTextLayers: (layers: TextLayer[]) => void;
}) {
  const toast = useStudioToast();
  const srtInputRef = useRef<HTMLInputElement>(null);
  const [draftLayers, setDraftLayers] = useState<TextLayer[]>(project.textLayers);
  const [newText, setNewText] = useState('');
  const [newStart, setNewStart] = useState('0.5');
  const [newDuration, setNewDuration] = useState('3.0');
  const [newStyle, setNewStyle] = useState<SubtitleStyle>('cinematic');

  React.useEffect(() => {
    if (isOpen) setDraftLayers(project.textLayers);
  }, [isOpen, project.textLayers]);

  if (!isOpen) return null;

  const totalDur = getTotalTimelineDuration(project.timelineItems);

  const handleAdd = () => {
    const cleaned = newText.trim();
    if (!cleaned) {
      toast.showWarning('Wpisz treść napisu przed dodaniem.');
      return;
    }
    const start = Math.max(0, parseFloat(newStart) || 0);
    const dur = Math.max(0.5, parseFloat(newDuration) || 3);
    const layer: TextLayer = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: cleaned,
      style: newStyle,
      timelineStart: Number(start.toFixed(2)),
      duration: Number(dur.toFixed(2)),
      positionY: 0.86,
      fontSize: 20,
      color: newStyle === 'karaoke' ? '#2dd4bf' : '#ffffff',
      backgroundColor: 'rgba(11, 12, 15, 0.76)'
    };
    const next = [...draftLayers, layer].sort((a, b) => a.timelineStart - b.timelineStart);
    setDraftLayers(next);
    setNewText('');
    setNewStart(Math.min(Math.max(0, totalDur - 1), start + dur + 0.3).toFixed(1));
  };

  const handleExportSrt = () => {
    if (draftLayers.length === 0) {
      toast.showWarning('Brak napisów do wyeksportowania.');
      return;
    }
    const srt = exportSubtitlesToSrt(draftLayers);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFileName(project.name, 'napisy')}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.showSuccess('Wyeksportowano napisy do pliku .srt.');
  };

  const handleImportSrt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseSrtToTextLayers(content);
      if (parsed.length === 0) {
        toast.showWarning('Nie wykryto poprawnych bloków czasowych w pliku SRT.');
        return;
      }
      setDraftLayers(parsed);
      toast.showSuccess(`Zaimportowano ${parsed.length} linii napisów z pliku SRT.`);
    } catch {
      toast.showError('Nie udało się odczytać pliku SRT.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <ModalFrame
      title="Napisy i plik SRT"
      subtitle="Dodawaj czasowane napisy na podglądzie i eksportuj je do formatu SRT."
      onClose={onClose}
    >
      <div className="space-y-5 text-xs">
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt,text/plain"
          onChange={handleImportSrt}
          className="hidden"
        />

        {/* Add Subtitle Form */}
        <div className="p-3.5 rounded-xl bg-[#0b0c0f] border border-white/[0.08] space-y-3">
          <div className="space-y-1">
            <label htmlFor="sub-text-input" className="text-zinc-300 font-medium block">
              Treść nowego napisu
            </label>
            <input
              id="sub-text-input"
              type="text"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAdd();
              }}
              placeholder="np. Witaj na szlaku przez Alpy..."
              className="w-full h-9 px-3 rounded-lg bg-[#13151a] border border-white/10 text-white focus:border-[#14b8a6] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="sub-start" className="text-zinc-400 block mb-1">
                Start (s)
              </label>
              <input
                id="sub-start"
                type="number"
                step="0.1"
                min="0"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-[#13151a] border border-white/10 text-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="sub-dur" className="text-zinc-400 block mb-1">
                Czas (s)
              </label>
              <input
                id="sub-dur"
                type="number"
                step="0.1"
                min="0.5"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-[#13151a] border border-white/10 text-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="sub-style" className="text-zinc-400 block mb-1">
                Styl
              </label>
              <select
                id="sub-style"
                value={newStyle}
                onChange={(e) => setNewStyle(e.target.value as SubtitleStyle)}
                className="w-full h-8 px-2 rounded-lg bg-[#13151a] border border-white/10 text-white"
              >
                <option value="cinematic">Kinowe</option>
                <option value="karaoke">Karaoke (Teal)</option>
                <option value="standard">Standard</option>
                <option value="minimal">Minimalistyczne</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => srtInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-[#1a1d24] hover:bg-[#222630] text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#2dd4bf]" />
                <span>Importuj .srt</span>
              </button>
              <button
                type="button"
                onClick={handleExportSrt}
                className="px-2.5 py-1.5 rounded-lg bg-[#1a1d24] hover:bg-[#222630] text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#2dd4bf]" />
                <span>Eksportuj .srt</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleAdd}
              className="px-3.5 py-1.5 rounded-lg bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Dodaj napis</span>
            </button>
          </div>
        </div>

        {/* List of Subtitles */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-zinc-400">
            <span>Lista napisów ({draftLayers.length})</span>
            <span className="font-mono">Długość filmu: {formatTimeSimple(totalDur)}</span>
          </div>

          {draftLayers.length === 0 ? (
            <div className="py-8 text-center text-zinc-500 rounded-xl bg-[#0b0c0f] border border-white/[0.06]">
              Brak napisów w projekcie.
            </div>
          ) : (
            <div className="space-y-1.5">
              {draftLayers.map((layer) => (
                <div
                  key={layer.id}
                  className="p-2.5 rounded-xl bg-[#1a1d24] border border-white/[0.06] flex items-center gap-2"
                >
                  <span className="text-[11px] font-mono tabular-nums text-[#2dd4bf] shrink-0">
                    {formatTimeSimple(layer.timelineStart)}–
                    {formatTimeSimple(layer.timelineStart + layer.duration)}
                  </span>
                  <input
                    type="text"
                    value={layer.text}
                    aria-label="Edytuj treść napisu"
                    onChange={(e) =>
                      setDraftLayers((prev) =>
                        prev.map((l) => (l.id === layer.id ? { ...l, text: e.target.value } : l))
                      )
                    }
                    className="flex-1 bg-[#0b0c0f] border border-white/[0.08] rounded-lg px-2.5 py-1 text-white focus:border-[#14b8a6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraftLayers((prev) => prev.filter((l) => l.id !== layer.id))
                    }
                    aria-label={`Usuń napis ${layer.text}`}
                    className="p-1.5 text-zinc-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#1a1d24] text-zinc-300 cursor-pointer"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveTextLayers(draftLayers);
              toast.showSuccess(`Zapisano ${draftLayers.length} linii napisów na osi czasu.`);
              onClose();
            }}
            className="px-5 py-2 rounded-lg bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Zastosuj napisy</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 3. AUDIO STUDIO MODAL (Built-in Music Synth + MP3 Upload + Real Mic Voiceover) */
export function AudioStudioModal({
  isOpen,
  onClose,
  onAddAudioTrack
}: {
  isOpen: boolean;
  onClose: () => void;
  onAddAudioTrack: (track: AudioTrackItem) => void;
}) {
  const toast = useStudioToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  if (!isOpen) return null;

  const handleAddBuiltInTrack = async (preset: (typeof BUILTIN_MUSIC_PRESETS)[number]) => {
    const wavBlob = synthesizeStudioTrackWav(preset);
    const id = `music_${Date.now()}`;
    const url = urlRegistry.create(wavBlob);
    await studioStorage.saveMediaBlob(id, wavBlob).catch(() => {});

    onAddAudioTrack({
      id,
      name: preset.name,
      trackType: 'music',
      objectUrl: url,
      duration: preset.durationSec,
      timelineStart: 0,
      volume: 0.8,
      fadeIn: 1.0,
      fadeOut: 1.5,
      muted: false,
      bpm: preset.bpm
    });
    toast.showSuccess(`Dodano podkład „${preset.name}” (${preset.bpm} BPM).`);
    onClose();
  };

  const handleUploadMp3 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const id = `music_${Date.now()}`;
    const url = urlRegistry.create(file);
    const duration = await probeAudioDuration(url);
    await studioStorage.saveMediaBlob(id, file).catch(() => {});

    onAddAudioTrack({
      id,
      name: file.name,
      trackType: 'music',
      objectUrl: url,
      file,
      duration,
      timelineStart: 0,
      volume: 0.85,
      fadeIn: 1.0,
      fadeOut: 1.5,
      muted: false
    });
    toast.showSuccess(`Dodano plik audio „${file.name}”.`);
    e.target.value = '';
    onClose();
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const id = `vo_${Date.now()}`;
        const url = urlRegistry.create(blob);
        const dur = Math.max(1, recSeconds);
        await studioStorage.saveMediaBlob(id, blob).catch(() => {});
        onAddAudioTrack({
          id,
          name: `Lektor (${dur}s)`,
          trackType: 'voiceover',
          objectUrl: url,
          duration: dur,
          timelineStart: 0,
          volume: 1.0,
          fadeIn: 0.2,
          fadeOut: 0.3,
          muted: false
        });
        toast.showSuccess(`Zapisano nagranie lektora (${dur}s).`);
        onClose();
      };
      recorderRef.current = rec;
      rec.start();
      setIsRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      toast.showError('Brak dostępu do mikrofonu w tej przeglądarce.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setIsRecording(false);
    recorderRef.current?.stop();
  };

  return (
    <ModalFrame
      title="Dyktafon i Muzyka"
      subtitle="Dodaj własny podkład MP3/WAV, gotową ścieżkę studyjną lub nagraj głos lektora."
      onClose={onClose}
    >
      <div className="space-y-5 text-xs">
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg"
          onChange={handleUploadMp3}
          className="hidden"
        />

        {/* Built-in Studio Tracks */}
        <div className="space-y-2">
          <h3 className="font-semibold text-zinc-200">Gotowe ścieżki studyjne (bez opłat)</h3>
          <div className="space-y-2">
            {BUILTIN_MUSIC_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="p-3 rounded-xl bg-[#1a1d24] border border-white/[0.08] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Music className="w-4 h-4 text-[#2dd4bf] shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{preset.name}</p>
                    <p className="text-[11px] text-zinc-400 font-mono">
                      {preset.genre} · {preset.bpm} BPM · {preset.durationSec}s
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddBuiltInTrack(preset)}
                  className="px-3 py-1.5 rounded-lg bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] font-bold cursor-pointer whitespace-nowrap"
                >
                  + Dodaj
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Upload Own File & Mic Voiceover */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="p-4 rounded-xl bg-[#0b0c0f] hover:bg-[#1a1d24] border border-white/[0.08] flex flex-col items-center gap-2 text-center cursor-pointer transition-colors"
          >
            <Upload className="w-5 h-5 text-[#2dd4bf]" />
            <span className="font-semibold text-white">Wgraj własny MP3 / WAV</span>
            <span className="text-[11px] text-zinc-400">Z dysku komputera lub telefonu</span>
          </button>

          <div className="p-4 rounded-xl bg-[#0b0c0f] border border-white/[0.08] flex flex-col items-center justify-center gap-2 text-center">
            {isRecording ? (
              <>
                <span className="font-mono text-sm font-bold text-rose-400">
                  Nagrywanie: 00:{recSeconds.toString().padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Zatrzymaj i zapisz</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                className="flex flex-col items-center gap-2 cursor-pointer"
              >
                <Mic className="w-5 h-5 text-emerald-400" />
                <span className="font-semibold text-white">Nagraj głos lektora</span>
                <span className="text-[11px] text-zinc-400">Z automatycznym ściszaniem muzyki</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 4. BEAT-SYNC MODAL */
export function BeatSyncModal({
  isOpen,
  onClose,
  project,
  onApplyBeatSync
}: {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onApplyBeatSync: (items: TimelineItem[]) => void;
}) {
  const toast = useStudioToast();
  const detectedBpm = project.audioTracks.find((t) => t.bpm)?.bpm || 120;
  const [bpm, setBpm] = useState(detectedBpm);
  const [beatsPerCut, setBeatsPerCut] = useState(4);

  if (!isOpen) return null;

  const secPerCut = ((60 / bpm) * beatsPerCut).toFixed(2);

  const handleApply = () => {
    if (project.timelineItems.length === 0) {
      toast.showWarning('Dodaj najpierw ujęcia na oś czasu.');
      return;
    }
    const mediaMap = new Map(project.mediaLibrary.map((c) => [c.id, c]));
    const synced = alignTimelineToBpm(project.timelineItems, mediaMap, bpm, beatsPerCut);
    onApplyBeatSync(synced);
    toast.showSuccess(`Dopasowano cięcia do rytmu ${bpm} BPM (co ${secPerCut}s).`);
    onClose();
  };

  return (
    <ModalFrame
      title="Beat-Sync (Dopasowanie do rytmu)"
      subtitle="Wyrównaj długości wszystkich ujęć na osi czasu do siatki muzycznej BPM."
      onClose={onClose}
    >
      <div className="space-y-5 text-xs">
        <div className="space-y-2">
          <div className="flex justify-between">
            <label htmlFor="bpm-range" className="font-semibold text-zinc-200">
              Tempo utworu (BPM)
            </label>
            <span className="font-mono font-bold text-[#2dd4bf]">{bpm} BPM</span>
          </div>
          <input
            id="bpm-range"
            type="range"
            min={70}
            max={170}
            value={bpm}
            onChange={(e) => setBpm(parseInt(e.target.value, 10))}
            className="w-full accent-[#14b8a6] cursor-pointer"
          />
        </div>

        <div className="space-y-2">
          <span className="font-semibold text-zinc-200 block">Częstotliwość cięcia</span>
          <div className="grid grid-cols-3 gap-2">
            {[
              { beats: 2, label: 'Co 2 bity (Szybkie)' },
              { beats: 4, label: 'Co 4 bity (Takt)' },
              { beats: 8, label: 'Co 8 bitów (Spokojne)' }
            ].map((opt) => (
              <button
                key={opt.beats}
                type="button"
                onClick={() => setBeatsPerCut(opt.beats)}
                className={`py-2.5 px-2 rounded-xl border font-medium cursor-pointer ${
                  beatsPerCut === opt.beats
                    ? 'bg-[#14b8a6]/15 border-[#14b8a6] text-white font-semibold'
                    : 'bg-[#1a1d24] border-white/[0.08] text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#0b0c0f] border border-white/[0.08] flex items-center justify-between">
          <span className="text-zinc-400">Docelowy czas jednego ujęcia</span>
          <span className="font-mono font-bold text-white">{secPerCut} s</span>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#1a1d24] text-zinc-300 cursor-pointer"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="px-5 py-2 rounded-lg bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            <span>Wyrównaj do rytmu</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 5. TEMPLATES MODAL */
export function TemplatesModal({
  isOpen,
  onClose,
  onApplyTemplate
}: {
  isOpen: boolean;
  onClose: () => void;
  onApplyTemplate: (template: ProjectTemplate) => void;
}) {
  if (!isOpen) return null;

  return (
    <ModalFrame
      title="Szablony projektów"
      subtitle="Zastosuj gotowy zestaw proporcji, klatkażu, przejść i kolorystyki jednym kliknięciem."
      onClose={onClose}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        {PROJECT_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            onClick={() => {
              onApplyTemplate(tpl);
              onClose();
            }}
            className="text-left p-4 rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] hover:border-[#14b8a6]/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white">{tpl.title}</span>
              <Bookmark className="w-4 h-4 text-[#2dd4bf] shrink-0" />
            </div>
            <p className="text-zinc-400 leading-relaxed">{tpl.subtitle}</p>
            <p className="font-mono text-[11px] text-[#2dd4bf] pt-1">
              {tpl.aspectRatio} · {tpl.fps} FPS · {COLOR_GRADE_PRESETS[tpl.colorPreset].name}
            </p>
          </button>
        ))}
      </div>
    </ModalFrame>
  );
}
