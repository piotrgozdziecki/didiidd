import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Cloud, Download, FolderOpen, LoaderCircle, LogIn, LogOut, RefreshCw, ShieldCheck, UploadCloud, X } from 'lucide-react';
import type { ProjectState } from '../../types/project';
import {
  fetchGoogleIdentity,
  GOOGLE_OAUTH_GOOGLE_OAUTH_CLIENT_ID,
  isGoogleDriveConfigured,
  listKapiDriveProjects,
  loadGoogleIdentityScript,
  loadProjectFromGoogleDrive,
  requestGoogleDriveAccessToken,
  saveProjectToGoogleDrive,
  type GoogleDriveProject,
  type GoogleIdentity
} from '../../core/googleDrive';

interface GoogleDriveModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onImportProject: (project: ProjectState) => void;
}

type BusyAction = 'connect' | 'save' | 'refresh' | 'load' | null;


function formatDate(value?: string): string {
  if (!value) return 'Data nieznana';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Data nieznana'
    : date.toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });
}

export function GoogleDriveModal({
  isOpen,
  onClose,
  project,
  onImportProject
}: GoogleDriveModalProps) {
  const configured = useMemo(() => isGoogleDriveConfigured(), []);
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptError, setScriptError] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [tokenExpiresAt, setTokenExpiresAt] = useState(0);
  const [identity, setIdentity] = useState<GoogleIdentity | null>(null);
  const [savedProjects, setSavedProjects] = useState<GoogleDriveProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isOpen || !configured) return;
    let active = true;
    setScriptReady(false);
    setScriptError('');
    loadGoogleIdentityScript()
      .then(() => {
        if (active) setScriptReady(true);
      })
      .catch((reason: unknown) => {
        if (active) setScriptError(reason instanceof Error ? reason.message : 'Nie udało się przygotować logowania Google.');
      });
    return () => {
      active = false;
    };
  }, [isOpen, configured]);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setNotice('');
  }, [isOpen]);

  const requireValidToken = (): string => {
    if (!accessToken || Date.now() >= tokenExpiresAt) {
      setAccessToken('');
      setIdentity(null);
      throw new Error('Sesja Google wygasła. Połącz konto ponownie.');
    }
    return accessToken;
  };

  const refreshProjects = async (token = requireValidToken()) => {
    const projects = await listKapiDriveProjects(token);
    setSavedProjects(projects);
    setSelectedProjectId((current) =>
      current && projects.some((entry) => entry.id === current)
        ? current
        : projects[0]?.id || ''
    );
    return projects;
  };

  const handleConnect = async () => {
    if (!GOOGLE_OAUTH_CLIENT_ID || !scriptReady) return;
    setBusy('connect');
    setError('');
    setNotice('');
    try {
      const session = await requestGoogleDriveAccessToken(GOOGLE_OAUTH_CLIENT_ID);
      setAccessToken(session.accessToken);
      setTokenExpiresAt(session.expiresAt);
      let account: GoogleIdentity | null = null;
      try {
        account = await fetchGoogleIdentity(session.accessToken);
      } catch {
        // Drive access can still work if profile information is temporarily unavailable.
      }
      setIdentity(account);
      const projects = await listKapiDriveProjects(session.accessToken);
      setSavedProjects(projects);
      setSelectedProjectId(projects[0]?.id || '');
      setNotice('Konto Google zostało połączone. Możesz teraz zapisywać i otwierać projekty.');
    } catch (reason) {
      setAccessToken('');
      setIdentity(null);
      setError(reason instanceof Error ? reason.message : 'Nie udało się połączyć z Dyskiem Google.');
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = () => {
    // Revoke the current grant where the Google Identity Services runtime supports it.
    if (accessToken) {
      try {
        window.google?.accounts.oauth2.revoke?.(accessToken, () => {});
      } catch {
        // Clearing the in-memory session still disconnects this app instance.
      }
    }
    // Access tokens live only in component memory and are never written to browser storage.
    setAccessToken('');
    setTokenExpiresAt(0);
    setIdentity(null);
    setSavedProjects([]);
    setSelectedProjectId('');
    setNotice('Odłączono konto Google w tej sesji.');
    setError('');
  };

  const handleSave = async () => {
    setBusy('save');
    setError('');
    setNotice('');
    try {
      const token = requireValidToken();
      const saved = await saveProjectToGoogleDrive(project, token);
      await refreshProjects(token);
      setSelectedProjectId(saved.id);
      setNotice(`Zapisano „${project.name}” wraz z powiązanymi plikami multimedialnymi.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nie udało się zapisać projektu na Dysku Google.');
    } finally {
      setBusy(null);
    }
  };

  const handleRefresh = async () => {
    setBusy('refresh');
    setError('');
    setNotice('');
    try {
      await refreshProjects();
      setNotice('Lista projektów została odświeżona.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać listy projektów.');
    } finally {
      setBusy(null);
    }
  };

  const handleLoad = async () => {
    if (!selectedProjectId) return;
    const selected = savedProjects.find((entry) => entry.id === selectedProjectId);
    setBusy('load');
    setError('');
    setNotice('');
    try {
      const token = requireValidToken();
      const loaded = await loadProjectFromGoogleDrive(selectedProjectId, token);
      onImportProject(loaded);
      setNotice(`Wczytano „${loaded.name}”. Bieżący projekt został zastąpiony w edytorze.`);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nie udało się wczytać projektu z Dysku Google.');
    } finally {
      setBusy(null);
    }
  };

  if (!isOpen) return null;

  const connected = Boolean(accessToken && Date.now() < tokenExpiresAt);
  const isBusy = busy !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Połączenie z Dyskiem Google"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[min(88dvh,780px)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#15171B] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D5D8DE]/15 text-[#F2F3F5]">
              <Cloud className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-white">Dysk Google</h2>
              <p className="text-xs text-zinc-400">Kopie projektów i przywracanie materiałów</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij okno Dysku Google"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {!configured ? (
            <section className="space-y-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Wymagana konfiguracja OAuth</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    Integracja jest przygotowana, ale publiczna strona nie ma jeszcze identyfikatora klienta Google. Bez niego Google nie pozwoli na logowanie.
                  </p>
                </div>
              </div>
              <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-zinc-300">
                <li>W Google Cloud utwórz projekt i włącz Google Drive API.</li>
                <li>Skonfiguruj ekran zgody OAuth i utwórz klienta typu „Aplikacja internetowa”.</li>
                <li>Dodaj do autoryzowanych źródeł JavaScript: <code className="rounded bg-black/30 px-1">https://piotrgozdziecki.github.io</code>.</li>
                <li>W repozytorium GitHub dodaj zmienną Actions <code className="rounded bg-black/30 px-1">VITE_GOOGLE_GOOGLE_OAUTH_CLIENT_ID</code> z otrzymanym Client ID i uruchom ponowne wdrożenie.</li>
              </ol>
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-9 items-center rounded-lg border border-white/10 bg-[#202328] px-3 text-xs font-semibold text-[#F2F3F5] hover:bg-[#2A2D32]"
              >
                Otwórz Google Cloud Console
              </a>
            </section>
          ) : (
            <>
              <section className="rounded-xl border border-white/[0.08] bg-[#090A0C] p-4">
                {connected ? (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#D5D8DE]/15 text-[#F2F3F5]">
                        <ShieldCheck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">Połączono z Google</p>
                        <p className="truncate text-[11px] text-zinc-400">{identity?.email || 'Konto Google'}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      disabled={isBusy}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Odłącz
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">Połącz swoje konto Google</p>
                      <p className="mt-1 text-xs text-zinc-400">Autoryzacja odbywa się w oficjalnym oknie Google.</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnect}
                      disabled={!scriptReady || isBusy}
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#D5D8DE] px-4 text-xs font-bold text-[#08090B] hover:bg-[#F2F3F5] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === 'connect' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                      {scriptReady ? 'Zaloguj przez Google' : 'Przygotowuję logowanie…'}
                    </button>
                  </div>
                )}
                {scriptError && <p className="mt-2 text-xs text-rose-300">{scriptError}</p>}
              </section>

              {connected && (
                <>
                  <section className="space-y-2 rounded-xl border border-white/[0.08] bg-[#090A0C] p-4">
                    <div className="flex items-start gap-3">
                      <UploadCloud className="mt-0.5 h-5 w-5 shrink-0 text-[#F2F3F5]" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-white">Zapisz bieżący projekt</h3>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                          Zapis obejmuje strukturę osi czasu, napisy, ustawienia oraz multimedia projektu. Kolejne zapisy aktualizują tę samą kopię.
                        </p>
                        <p className="mt-2 truncate text-[11px] text-zinc-500">Projekt: {project.name}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isBusy}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D5D8DE] px-4 text-xs font-bold text-[#08090B] hover:bg-[#F2F3F5] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === 'save' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                      Zapisz projekt na Dysku
                    </button>
                  </section>

                  <section className="space-y-2 rounded-xl border border-white/[0.08] bg-[#090A0C] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FolderOpen className="h-4 w-4 text-[#F2F3F5]" />
                        <h3 className="text-sm font-semibold text-white">Projekty Kapi-Studio</h3>
                      </div>
                      <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={isBusy}
                        aria-label="Odśwież listę projektów"
                        title="Odśwież"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                      >
                        {busy === 'refresh' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                      </button>
                    </div>

                    {savedProjects.length === 0 ? (
                      <p className="py-4 text-center text-xs text-zinc-500">Brak zapisanych projektów. Zapisz bieżący, aby pojawił się na liście.</p>
                    ) : (
                      <div className="max-h-52 space-y-1.5 overflow-y-auto">
                        {savedProjects.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => setSelectedProjectId(entry.id)}
                            aria-pressed={selectedProjectId === entry.id}
                            className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                              selectedProjectId === entry.id
                                ? 'border-[#D5D8DE]/70 bg-[#D5D8DE]/10'
                                : 'border-white/[0.06] bg-[#15171B] hover:bg-[#202328]'
                            }`}
                          >
                            <span className="block truncate text-xs font-semibold text-white">{entry.name.replace(/^Kapi-Studio — /, '')}</span>
                            <span className="mt-0.5 block text-[10px] text-zinc-500">{formatDate(entry.modifiedTime)}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleLoad}
                      disabled={!selectedProjectId || isBusy}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#D5D8DE]/40 bg-[#D5D8DE]/10 px-4 text-xs font-semibold text-white hover:bg-[#D5D8DE]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {busy === 'load' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      Wczytaj wybrany projekt
                    </button>
                  </section>
                </>
              )}
            </>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-500/25 bg-rose-500/[0.08] p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <p role="status" className="rounded-lg border border-[#D5D8DE]/20 bg-[#D5D8DE]/[0.07] p-3 text-xs text-[#D5D8DE]">
              {notice}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-zinc-500">
            Kapi-Studio korzysta z ograniczonego zakresu Google Drive (<code>drive.file</code>). Dostęp dotyczy plików utworzonych przez tę aplikację. Token dostępu jest przechowywany tylko w pamięci bieżącej sesji i nie trafia do localStorage ani do plików projektu.
          </p>
        </div>

        <footer className="flex shrink-0 justify-end border-t border-white/[0.08] px-4 py-3 sm:px-5">
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-4 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06] hover:text-white">
            Zamknij
          </button>
        </footer>
      </div>
    </div>
  );
}
