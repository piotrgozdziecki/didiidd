import React, { useState, useRef } from 'react';
import {
  X,
  Sparkles,
  Mic,
  Square,
  Upload,
  Plus,
  Trash2,
  Download,
  Bookmark,
  Check,
  Loader2,
  AlertCircle
} from 'lucide-react';
import type {
  AudioTrackItem,
  ProjectState,
  ProjectTemplate,
  SubtitleStyle,
  TextLayer
} from '../../types/project';
import {
  COLOR_GRADE_PRESETS,
  exportSubtitlesToSrt,
  formatTimeSimple,
  getTotalTimelineDuration,
  parseSrtToTextLayers,
  slugifyFileName
} from '../../core/timelineEngine';
import { probeAudioDuration } from '../../core/mediaProber';
import {
  buildSubtitleLayersFromTranscription,
  extractTimelineSpeechAudio
} from '../../core/audioExtractor';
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
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] bg-[#15171B] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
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

/* 1. NAPISY PL (AI Z DŹWIĘKU + EDYTOR SRT) MODAL */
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
  const isStaticPagesHost =
    typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');
  const srtInputRef = useRef<HTMLInputElement>(null);
  const [draftLayers, setDraftLayers] = useState<TextLayer[]>(project.textLayers);
  const [newText, setNewText] = useState('');
  const [newStart, setNewStart] = useState('0.5');
  const [newDuration, setNewDuration] = useState('3.0');
  const [newStyle, setNewStyle] = useState<SubtitleStyle>('cinematic');

  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiError, setAiError] = useState('');

  React.useEffect(() => {
    if (isOpen) {
      setDraftLayers(project.textLayers);
      setAiError('');
      setAiStatus('');
    }
  }, [isOpen, project.textLayers]);

  if (!isOpen) return null;

  const totalDur = getTotalTimelineDuration(project.timelineItems);

  const handleGenerateFromAudio = async () => {
    setAiError('');
    if (isStaticPagesHost) {
      setAiError(
        'Automatyczna transkrypcja wymaga backendu Gemini. Publiczna wersja GitHub Pages jest statyczna i nie udostępnia endpointu API. Import SRT oraz ręczna edycja napisów działają normalnie.'
      );
      return;
    }
    setIsGeneratingAi(true);
    try {
      const audioRes = await extractTimelineSpeechAudio(project, setAiStatus);
      setAiStatus('Rozpoznawanie polskiej mowy (AI)...');

      const response = await fetch('/api/transcribe-subtitles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: audioRes.audioBase64,
          mimeType: audioRes.mimeType,
          totalDurationSec: audioRes.durationSec
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Nie udało się rozpoznać mowy z nagrania.');
      }

      const segments = Array.isArray(data?.segments) ? data.segments : [];
      if (segments.length === 0) {
        toast.showWarning('Nie wykryto wyraźnej mowy w języku polskim w aktywnych materiałach.');
        return;
      }

      const generated = buildSubtitleLayersFromTranscription(
        segments,
        Math.max(totalDur, audioRes.durationSec),
        newStyle
      );
      setDraftLayers(generated);
      toast.showSuccess(`Wygenerowano ${generated.length} linii napisów po polsku.`);
    } catch (err: any) {
      const msg = err?.message || 'Wystąpił błąd podczas generowania napisów.';
      setAiError(msg);
      toast.showError(msg);
    } finally {
      setIsGeneratingAi(false);
      setAiStatus('');
    }
  };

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
      positionY: 0.85,
      fontSize: 22,
      color: newStyle === 'karaoke' ? '#F2F3F5' : '#ffffff',
      backgroundColor: newStyle === 'minimal' ? 'rgba(16, 17, 20, 0.45)' : 'rgba(16, 17, 20, 0.78)'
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
      title="Napisy PL (AI z dźwięku + Edytor SRT)"
      subtitle="Rozpoznaj automatycznie polską mowę z filmów i lektora lub dodaj napisy ręcznie."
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

        {/* AI Polish Speech Transcription Card */}
        <div className="p-4 rounded-xl bg-[#D5D8DE]/10 border border-[#D5D8DE]/35 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                <Sparkles className="w-4 h-4 text-[#F2F3F5]" />
                <span>Automatyczne napisy z dźwięku (PL)</span>
              </div>
              <p className="text-zinc-300 leading-relaxed">
                Analizuje dźwięk z ujęć i lektora, a następnie tworzy segmenty napisów z czasem
                wejścia i wyjścia.
              </p>
              {isStaticPagesHost && (
                <p className="text-[11px] text-amber-200/90 leading-relaxed">
                  Wersja publiczna: wymaga podłączenia backendu Gemini. Ręczne napisy i import SRT są dostępne.
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={isGeneratingAi || isStaticPagesHost}
              onClick={handleGenerateFromAudio}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60 shrink-0"
            >
              {isGeneratingAi ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analizuję dźwięk...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{isStaticPagesHost ? 'Wymaga backendu Gemini' : 'Generuj napisy z dźwięku (PL)'}</span>
                </>
              )}
            </button>
          </div>

          {aiStatus && (
            <p className="text-[11px] font-mono text-[#F2F3F5]">{aiStatus}</p>
          )}

          {aiError && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{aiError}</span>
            </div>
          )}
        </div>

        {/* Manual Add Subtitle Form */}
        <div className="p-3.5 rounded-xl bg-[#090A0C] border border-white/[0.08] space-y-3">
          <div className="space-y-1">
            <label htmlFor="sub-text-input" className="text-zinc-300 font-medium block">
              Dodaj napis ręcznie
            </label>
            <input
              id="sub-text-input"
              type="text"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAdd();
              }}
              placeholder="np. Witaj na naszym kanale..."
              className="w-full h-9 px-3 rounded-lg bg-[#15171B] border border-white/10 text-white focus:border-[#D5D8DE] focus:outline-none"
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
                className="w-full h-8 px-2.5 rounded-lg bg-[#15171B] border border-white/10 text-white font-mono"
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
                className="w-full h-8 px-2.5 rounded-lg bg-[#15171B] border border-white/10 text-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="sub-style" className="text-zinc-400 block mb-1">
                Styl napisów
              </label>
              <select
                id="sub-style"
                value={newStyle}
                onChange={(e) => setNewStyle(e.target.value as SubtitleStyle)}
                className="w-full h-8 px-2 rounded-lg bg-[#15171B] border border-white/10 text-white"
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
                className="px-2.5 py-1.5 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#F2F3F5]" />
                <span>Importuj .srt</span>
              </button>
              <button
                type="button"
                onClick={handleExportSrt}
                className="px-2.5 py-1.5 rounded-lg bg-[#202328] hover:bg-[#2A2D32] text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#F2F3F5]" />
                <span>Eksportuj .srt</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleAdd}
              className="px-3.5 py-1.5 rounded-lg bg-[#202328] hover:bg-[#D5D8DE] hover:text-[#08090B] border border-white/10 text-white font-semibold flex items-center gap-1 cursor-pointer transition-colors"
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
            <div className="flex items-center gap-3">
              {draftLayers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftLayers([])}
                  className="text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  Wyczyść
                </button>
              )}
              <span className="font-mono">Film: {formatTimeSimple(totalDur)}</span>
            </div>
          </div>

          {draftLayers.length === 0 ? (
            <div className="py-7 text-center text-zinc-500 rounded-xl bg-[#090A0C] border border-white/[0.06]">
              Brak napisów w projekcie. Kliknij „Generuj napisy z dźwięku (PL)” lub dodaj własny napis.
            </div>
          ) : (
            <div className="space-y-1.5">
              {draftLayers.map((layer) => (
                <div
                  key={layer.id}
                  className="p-2.5 rounded-xl bg-[#202328] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums text-[#F2F3F5]">
                      {formatTimeSimple(layer.timelineStart)}–
                      {formatTimeSimple(layer.timelineStart + layer.duration)}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={layer.text}
                    aria-label="Edytuj treść napisu"
                    onChange={(e) =>
                      setDraftLayers((prev) =>
                        prev.map((l) => (l.id === layer.id ? { ...l, text: e.target.value } : l))
                      )
                    }
                    className="flex-1 bg-[#090A0C] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-white focus:border-[#D5D8DE] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraftLayers((prev) => prev.filter((l) => l.id !== layer.id))
                    }
                    aria-label={`Usuń napis ${layer.text}`}
                    className="p-1.5 text-zinc-400 hover:text-rose-400 cursor-pointer self-end sm:self-auto"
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
            className="px-4 py-2 rounded-lg bg-[#202328] text-zinc-300 cursor-pointer"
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
            className="px-5 py-2 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Zastosuj napisy</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 2. PROJECT AUDIO: USER FILES + RECORDED VOICEOVER */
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
  const [isAddingAudio, setIsAddingAudio] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);

  if (!isOpen) return null;

  const clearRecordingTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleUploadAudio = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const objectUrl = urlRegistry.create(file);
    setIsAddingAudio(true);
    try {
      const duration = await probeAudioDuration(objectUrl);
      const id = `music_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await studioStorage.saveMediaBlob(id, file).catch(() => {});
      onAddAudioTrack({
        id,
        name: file.name,
        trackType: 'music',
        objectUrl,
        file,
        duration,
        timelineStart: 0,
        volume: 0.85,
        fadeIn: 1,
        fadeOut: 1.5,
        muted: false
      });
      toast.showSuccess(`Dodano własny plik audio „${file.name}”.`);
      onClose();
    } catch (reason) {
      urlRegistry.release(objectUrl);
      toast.showError(reason instanceof Error ? reason.message : 'Nie udało się dodać pliku audio.');
    } finally {
      setIsAddingAudio(false);
      event.target.value = '';
    }
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Ta przeglądarka nie obsługuje nagrywania głosu.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4'
      ].find((candidate) => MediaRecorder.isTypeSupported(candidate));
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      } catch {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('Nie można uruchomić rejestratora dźwięku w tej przeglądarce.');
      }

      chunksRef.current = [];
      recordingStartedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        clearRecordingTimer();
        stream.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        recorderRef.current = null;

        const duration = Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        chunksRef.current = [];
        if (blob.size === 0) {
          toast.showError('Nagranie jest puste. Spróbuj ponownie.');
          return;
        }

        const extension = blob.type.includes('mp4') ? 'm4a' : 'webm';
        const id = `voiceover_${Date.now()}`;
        const file = new File([blob], `Lektor_${new Date().toISOString().replace(/[:.]/g, '-') }.${extension}`, {
          type: blob.type || 'audio/webm'
        });
        const objectUrl = urlRegistry.create(file);
        await studioStorage.saveMediaBlob(id, file).catch(() => {});
        onAddAudioTrack({
          id,
          name: `Lektor (${duration}s)`,
          trackType: 'voiceover',
          objectUrl,
          file,
          duration,
          timelineStart: 0,
          volume: 1,
          fadeIn: 0.2,
          fadeOut: 0.3,
          muted: false
        });
        toast.showSuccess(`Zapisano nagranie lektora (${duration}s).`);
        onClose();
      };

      recorder.onerror = () => {
        clearRecordingTimer();
        stream.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        recorderRef.current = null;
        toast.showError('Nagrywanie zostało przerwane przez przeglądarkę.');
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
      }, 1000);
    } catch (reason) {
      toast.showError(reason instanceof Error ? reason.message : 'Brak dostępu do mikrofonu.');
    }
  };

  const stopRecording = () => {
    clearRecordingTimer();
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleClose = () => {
    if (recorderRef.current?.state === 'recording') {
      stopRecording();
    }
    onClose();
  };

  return (
    <ModalFrame
      title="Dźwięk projektu"
      subtitle="Dodaj własny plik audio lub nagraj lektora. Nie ma tu automatycznych podkładów ani efektów dźwiękowych."
      onClose={handleClose}
    >
      <div className="space-y-4 text-xs">
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
          onChange={handleUploadAudio}
          className="hidden"
        />

        <div className="rounded-xl border border-white/[0.08] bg-[#090A0C] p-4">
          <div className="flex items-start gap-3">
            <Upload className="mt-0.5 h-5 w-5 shrink-0 text-zinc-200" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-white">Własny plik audio</p>
              <p className="mt-1 leading-relaxed text-zinc-400">
                Dodaj wybraną muzykę, narrację lub nagranie z telefonu. Plik trafi na osobną ścieżkę audio.
              </p>
              <button
                type="button"
                disabled={isAddingAudio || isRecording}
                onClick={() => fileRef.current?.click()}
                className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#D5D8DE] px-4 font-bold text-[#08090B] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {isAddingAudio ? 'Wczytuję plik…' : 'Wybierz plik audio'}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#090A0C] p-4">
          <div className="flex items-start gap-3">
            <Mic className="mt-0.5 h-5 w-5 shrink-0 text-zinc-200" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-white">Nagranie lektora</p>
              <p className="mt-1 leading-relaxed text-zinc-400">
                Nagrywanie korzysta z mikrofonu urządzenia. Czas nagrania i plik są zapisywane razem ze ścieżką.
              </p>
              {isRecording ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-bold tabular-nums text-rose-300">
                    REC · {Math.floor(recSeconds / 60).toString().padStart(2, '0')}:{(recSeconds % 60).toString().padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-4 font-bold text-white hover:bg-rose-500"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Zatrzymaj i zapisz
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isAddingAudio}
                  onClick={startRecording}
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 bg-[#202328] px-4 font-semibold text-white hover:bg-[#2A2D32] disabled:opacity-50"
                >
                  <Mic className="h-4 w-4" />
                  Rozpocznij nagrywanie
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

/* 3. TEMPLATES MODAL */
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
      subtitle="Zastosuj gotowy styl proporcji, klatkażu, przejść i kolorystyki jednym kliknięciem."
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
            className="text-left p-4 rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] hover:border-[#D5D8DE]/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white">{tpl.title}</span>
              <Bookmark className="w-4 h-4 text-[#F2F3F5] shrink-0" />
            </div>
            <p className="text-zinc-400 leading-relaxed">{tpl.subtitle}</p>
            <p className="font-mono text-[11px] text-[#F2F3F5] pt-1">
              {tpl.aspectRatio} · {tpl.fps} FPS · {COLOR_GRADE_PRESETS[tpl.colorPreset].name}
            </p>
          </button>
        ))}
      </div>
    </ModalFrame>
  );
}
