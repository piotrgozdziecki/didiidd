import React, { useState, useEffect } from 'react';
import {
  Film,
  Scissors,
  Download,
  Settings,
  Undo2,
  Redo2,
  Sparkles,
  Mic,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Save,
  Edit2,
  Cloud,
  Smartphone,
  Check
} from 'lucide-react';

export type StudioTab = 'montage' | 'media' | 'export' | 'settings';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface StudioLayoutProps {
  children: React.ReactNode;
  activeTab: StudioTab;
  onTabChange: (tab: StudioTab) => void;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  saveStatus: 'saved' | 'saving' | 'unsaved' | 'error';
  lastSavedAt: string | null;
  onSaveNow: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSubtitles: () => void;
  onOpenAudioStudio: () => void;
  onOpenTemplates: () => void;
  onOpenDrive: () => void;
}

const NAV_ITEMS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'montage', label: 'Edytor', icon: Scissors },
  { id: 'media', label: 'Biblioteka', icon: Film },
  { id: 'export', label: 'Eksport', icon: Download },
  { id: 'settings', label: 'Projekt', icon: Settings }
];

export function StudioLayout({
  children,
  activeTab,
  onTabChange,
  projectName,
  onProjectNameChange,
  saveStatus,
  lastSavedAt,
  onSaveNow,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenSubtitles,
  onOpenAudioStudio,
  onOpenTemplates,
  onOpenDrive
}: StudioLayoutProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [appInstalled, setAppInstalled] = useState(
    typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );

  useEffect(() => {
    if (!isEditingName) setDraftName(projectName);
  }, [projectName, isEditingName]);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setAppInstalled(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      }
      if (e.key === 'Escape') setIsMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const commitName = () => {
    setIsEditingName(false);
    const cleaned = draftName.trim();
    if (cleaned && cleaned !== projectName) {
      onProjectNameChange(cleaned);
    } else {
      setDraftName(projectName);
    }
  };

  const handleInstallApp = async () => {
    if (appInstalled) return;
    if (!installPrompt) {
      setInstallHelpOpen(true);
      return;
    }
    try {
      await installPrompt.prompt();
      const result = await installPrompt.userChoice;
      if (result.outcome === 'accepted') setAppInstalled(true);
    } finally {
      setInstallPrompt(null);
    }
  };

  const studioTools = [
    { id: 'subtitles', label: 'Napisy PL / SRT', icon: Sparkles, action: onOpenSubtitles },
    { id: 'audio', label: 'Własne audio / lektor', icon: Mic, action: onOpenAudioStudio },
    { id: 'templates', label: 'Szablony', icon: Bookmark, action: onOpenTemplates },
    { id: 'drive', label: 'Dysk Google', icon: Cloud, action: onOpenDrive },
    { id: 'install', label: appInstalled ? 'Aplikacja zainstalowana' : 'Zainstaluj aplikację', icon: Smartphone, action: handleInstallApp }
  ];

  const saveLabel =
    saveStatus === 'saving'
      ? 'Zapisywanie...'
      : saveStatus === 'error'
      ? 'Błąd zapisu · sprawdź pamięć'
      : saveStatus === 'unsaved'
      ? 'Zapisz zmiany'
      : lastSavedAt
      ? `Zapisano · ${lastSavedAt}`
      : 'Zapisano lokalnie';

  return (
    <div className="studio-shell h-[100dvh] w-full flex overflow-hidden bg-[#090A0C] text-[#f4f5f7]">
      {/* Mobile Tools Drawer */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex animate-fade-in">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Narzędzia studia"
            className="relative w-[80vw] max-w-xs h-full bg-[#15171B] border-r border-white/[0.08] flex flex-col justify-between p-4 z-10 pt-safe pb-safe"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#D5D8DE] text-[#08090B] flex items-center justify-center shrink-0">
                    <Scissors className="w-4 h-4 stroke-[2.4]" />
                  </div>
                  <span className="font-display font-bold text-base tracking-tight text-white">
                    Kapi-Studio
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white bg-[#202328] cursor-pointer"
                  aria-label="Zamknij panel narzędzi"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                <p className="px-2 pb-1 text-xs font-medium text-zinc-400">Narzędzia studia</p>
                {studioTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setIsMobileDrawerOpen(false);
                        tool.action();
                      }}
                      className="w-full flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm text-zinc-200 hover:text-white hover:bg-[#202328] transition-colors cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-[#F2F3F5] shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08] space-y-2">
              <button
                type="button"
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  onSaveNow();
                }}
                className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[#202328] hover:bg-[#2A2D32] border border-white/[0.08] text-sm font-medium text-zinc-100 cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#F2F3F5]" />
                <span>Zapisz projekt teraz</span>
              </button>
              <p className="text-center text-xs text-zinc-500">{saveLabel}</p>
            </div>
          </div>
        </div>
      )}

      {/* Desktop Collapsible Navigation Rail */}
      <aside
        aria-label="Nawigacja główna"
        className={`hidden lg:flex shrink-0 h-full flex-col justify-between bg-[#15171B] border-r border-white/[0.08] transition-[width] duration-200 ${
          isSidebarCollapsed ? 'w-16' : 'w-56'
        }`}
      >
        <div className="h-12 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onTabChange('montage')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            title="Przejdź do montażu"
          >
            <div className="w-7 h-7 rounded-lg bg-[#D5D8DE] text-[#08090B] flex items-center justify-center shrink-0">
              <Scissors className="w-4 h-4 stroke-[2.4]" />
            </div>
            {!isSidebarCollapsed && (
              <span className="font-display font-bold text-sm tracking-tight text-white whitespace-nowrap truncate">
                Kapi-Studio
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
            aria-label={isSidebarCollapsed ? 'Rozwiń pasek boczny' : 'Zwiń pasek boczny'}
            title={isSidebarCollapsed ? 'Rozwiń pasek (Ctrl+B)' : 'Zwiń pasek (Ctrl+B)'}
          >
            {isSidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-4 space-y-6 custom-scrollbar">
          <div>
            {!isSidebarCollapsed && (
              <p className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-500">Obszar roboczy</p>
            )}
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTabChange(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={isSidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center ${
                      isSidebarCollapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
                    } h-10 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#D5D8DE] text-[#08090B] font-semibold'
                        : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#08090B]' : 'text-zinc-400'}`}
                    />
                    {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-white/[0.06]">
            {!isSidebarCollapsed && (
              <p className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-500">Narzędzia</p>
            )}
            <div className="space-y-1">
              {studioTools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={tool.action}
                    title={isSidebarCollapsed ? tool.label : undefined}
                    className={`w-full flex items-center ${
                      isSidebarCollapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
                    } h-9 rounded-xl text-sm text-zinc-300 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap`}
                  >
                    <Icon className="w-4 h-4 text-[#F2F3F5] shrink-0" />
                    {!isSidebarCollapsed && <span className="truncate">{tool.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-2.5 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onSaveNow}
            title="Zapisz projekt (Ctrl+S)"
            className={`w-full flex items-center ${
              isSidebarCollapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
            } h-9 rounded-xl text-xs font-medium ${saveStatus === 'error' ? 'text-rose-300 hover:text-rose-200' : 'text-zinc-300 hover:text-white'} hover:bg-[#202328] transition-colors cursor-pointer`}
          >
            <Save className="w-3.5 h-3.5 text-[#F2F3F5] shrink-0" />
            {!isSidebarCollapsed && <span className="truncate">{saveLabel}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Focused Single-Row Top Bar */}
        <header className="h-12 shrink-0 bg-[#15171B] border-b border-white/[0.08] px-2.5 sm:px-4 flex items-center justify-between gap-2.5 z-30">
          {/* Zone 1: Mobile Tools Trigger + Editable Project Name */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-zinc-200 hover:text-white bg-[#202328] border border-white/[0.08] cursor-pointer shrink-0"
              aria-label="Otwórz narzędzia studia"
            >
              <Menu className="w-4 h-4" />
            </button>

            {isEditingName ? (
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitName();
                  if (e.key === 'Escape') {
                    setDraftName(projectName);
                    setIsEditingName(false);
                  }
                }}
                aria-label="Nazwa projektu"
                autoFocus
                className="bg-[#090A0C] border border-[#D5D8DE] rounded-lg px-2.5 py-1 text-sm font-medium text-white w-full max-w-[240px] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingName(true)}
                className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-white/[0.05] text-left min-w-0 max-w-[260px] cursor-pointer group"
                title="Kliknij, aby zmienić nazwę projektu"
              >
                <span className="font-display font-semibold text-sm text-white truncate">
                  {projectName}
                </span>
                <Edit2 className="w-3 h-3 text-zinc-500 group-hover:text-zinc-300 shrink-0" />
              </button>
            )}
          </div>

          {/* Zone 2: Undo/Redo + Primary Export Action */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center bg-[#202328] border border-white/[0.08] rounded-lg p-0.5">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="w-8 h-7 flex items-center justify-center rounded-md text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer transition-colors"
                aria-label="Cofnij"
                title="Cofnij (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                className="w-8 h-7 flex items-center justify-center rounded-md text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer transition-colors"
                aria-label="Ponów"
                title="Ponów (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenDrive}
              aria-label="Otwórz Dysk Google"
              title="Dysk Google"
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#202328] text-[#F2F3F5] transition-colors hover:bg-[#2A2D32] hover:text-white"
            >
              <Cloud className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleInstallApp}
              aria-label={appInstalled ? 'Aplikacja zainstalowana' : 'Zainstaluj Kapi-Studio'}
              title={appInstalled ? 'Aplikacja zainstalowana' : 'Zainstaluj Kapi-Studio'}
              disabled={appInstalled}
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#202328] text-[#F2F3F5] transition-colors hover:bg-[#2A2D32] hover:text-white disabled:text-[#F2F3F5]"
            >
              {appInstalled ? <Check className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onSaveNow}
              aria-label={saveLabel}
              title={saveLabel}
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#202328] border border-white/[0.08] text-[#F2F3F5] hover:text-white hover:bg-[#2A2D32] cursor-pointer transition-colors"
            >
              <Save className="w-4 h-4" />
            </button>

            {activeTab !== 'export' && (
              <button
                type="button"
                onClick={() => onTabChange('export')}
                className="hidden md:flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#D5D8DE] hover:bg-[#F2F3F5] text-[#08090B] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Eksportuj</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col pb-[calc(58px+env(safe-area-inset-bottom))] lg:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (4 Focused Views) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(58px+env(safe-area-inset-bottom))] bg-[#15171B]/95 backdrop-blur-md border-t border-white/[0.08] px-2 pb-safe grid grid-cols-4 items-center"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
                isActive ? 'bg-white/[0.08] text-white font-semibold' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {installHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Instalacja Kapi-Studio"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setInstallHelpOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-[#15171B] p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Zainstaluj Kapi-Studio</h2>
                <p className="mt-1 text-xs text-zinc-400">Aplikacja uruchomi się w osobnym oknie i zachowa lokalne projekty.</p>
              </div>
              <button type="button" onClick={() => setInstallHelpOpen(false)} aria-label="Zamknij" className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-zinc-300">
              <div className="rounded-xl bg-[#090A0C] p-3">
                <p className="font-semibold text-white">Android / Chrome</p>
                <p className="mt-1">Otwórz menu ⋮ przeglądarki i wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.</p>
              </div>
              <div className="rounded-xl bg-[#090A0C] p-3">
                <p className="font-semibold text-white">iPhone / iPad</p>
                <p className="mt-1">Otwórz stronę w Safari, wybierz „Udostępnij”, a następnie „Do ekranu początkowego”.</p>
              </div>
              <div className="rounded-xl bg-[#090A0C] p-3">
                <p className="font-semibold text-white">Komputer / Chrome / Edge</p>
                <p className="mt-1">Użyj ikony instalacji w pasku adresu lub wybierz instalację z menu przeglądarki.</p>
              </div>
            </div>
            <button type="button" onClick={() => setInstallHelpOpen(false)} className="h-10 w-full rounded-lg bg-[#D5D8DE] text-xs font-bold text-[#08090B] hover:bg-[#F2F3F5]">Gotowe</button>
          </div>
        </div>
      )}
    </div>
  );
}
