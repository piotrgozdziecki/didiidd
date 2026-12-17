import React, { useState, useEffect } from 'react';
import {
  LayoutGrid,
  Film,
  Scissors,
  Download,
  Settings,
  Undo2,
  Redo2,
  Wand2,
  Type,
  Mic,
  Zap,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Save,
  Search,
  Edit2
} from 'lucide-react';

export type StudioTab = 'project' | 'media' | 'montage' | 'export' | 'settings';

interface StudioLayoutProps {
  children: React.ReactNode;
  activeTab: StudioTab;
  onTabChange: (tab: StudioTab) => void;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  lastSavedAt: string | null;
  onSaveNow: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCommandPalette: () => void;
  onOpenAutoMontage: () => void;
  onOpenSubtitles: () => void;
  onOpenAudioStudio: () => void;
  onOpenBeatSync: () => void;
  onOpenTemplates: () => void;
}

const NAV_ITEMS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'project', label: 'Projekt', icon: LayoutGrid },
  { id: 'media', label: 'Media', icon: Film },
  { id: 'montage', label: 'Montaż', icon: Scissors },
  { id: 'export', label: 'Eksport', icon: Download },
  { id: 'settings', label: 'Ustawienia', icon: Settings }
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
  onOpenCommandPalette,
  onOpenAutoMontage,
  onOpenSubtitles,
  onOpenAudioStudio,
  onOpenBeatSync,
  onOpenTemplates
}: StudioLayoutProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);

  useEffect(() => {
    if (!isEditingName) setDraftName(projectName);
  }, [projectName, isEditingName]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      }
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

  const studioTools = [
    { id: 'auto-montage', label: 'Auto-Montaż', icon: Wand2, action: onOpenAutoMontage },
    { id: 'subtitles', label: 'Napisy i SRT', icon: Type, action: onOpenSubtitles },
    { id: 'audio', label: 'Dyktafon i Muzyka', icon: Mic, action: onOpenAudioStudio },
    { id: 'beatsync', label: 'Beat-Sync (BPM)', icon: Zap, action: onOpenBeatSync },
    { id: 'templates', label: 'Szablony', icon: Bookmark, action: onOpenTemplates }
  ];

  const saveLabel =
    saveStatus === 'saving'
      ? 'Zapisywanie...'
      : saveStatus === 'unsaved'
      ? 'Zapisz zmiany'
      : lastSavedAt
      ? `Zapisano · ${lastSavedAt}`
      : 'Zapisano lokalnie';

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-[#0b0c0f] text-[#f4f5f7]">
      {/* Mobile Tools Drawer — strictly studio tools & save action, zero workspace tab duplication */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex animate-fade-in">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Narzędzia studia"
            className="relative w-[80vw] max-w-xs h-full bg-[#13151a] border-r border-white/[0.08] flex flex-col justify-between p-4 z-10 pt-safe pb-safe"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <span className="font-display font-bold text-base tracking-tight text-white">
                  Kapi-Studio
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white bg-[#1a1d24] cursor-pointer"
                  aria-label="Zamknij panel narzędzi"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                <p className="px-2 pb-1 text-xs font-medium text-zinc-400">Narzędzia montażowe</p>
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
                      className="w-full flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm text-zinc-200 hover:text-white hover:bg-[#1a1d24] transition-colors cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-[#2dd4bf] shrink-0" />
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
                className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-sm font-medium text-zinc-100 cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#2dd4bf]" />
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
        className={`hidden md:flex shrink-0 h-full flex-col justify-between bg-[#13151a] border-r border-white/[0.08] transition-[width] duration-200 ${
          isSidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="h-12 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onTabChange('project')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            title="Przejdź do przeglądu projektu"
          >
            <div className="w-7 h-7 rounded-lg bg-[#14b8a6] text-[#090a0d] flex items-center justify-center shrink-0">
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
              <p className="px-2.5 pb-1.5 text-xs font-medium text-zinc-500">Obszar roboczy</p>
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
                        ? 'bg-[#14b8a6] text-[#090a0d] font-semibold'
                        : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#090a0d]' : 'text-zinc-400'}`}
                    />
                    {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-white/[0.06]">
            {!isSidebarCollapsed && (
              <p className="px-2.5 pb-1.5 text-xs font-medium text-zinc-500">Narzędzia</p>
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
                    <Icon className="w-4 h-4 text-[#2dd4bf] shrink-0" />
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
            } h-9 rounded-xl text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#1a1d24] transition-colors cursor-pointer`}
          >
            <Save className="w-3.5 h-3.5 text-[#2dd4bf] shrink-0" />
            {!isSidebarCollapsed && <span className="truncate">{saveLabel}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Focused Single-Row Top Bar */}
        <header className="h-12 shrink-0 bg-[#13151a] border-b border-white/[0.08] px-2.5 sm:px-4 flex items-center justify-between gap-3 z-30">
          {/* Zone 1: Mobile Tools Trigger + Editable Project Name */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-zinc-200 hover:text-white bg-[#1a1d24] border border-white/[0.08] cursor-pointer shrink-0"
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
                className="bg-[#0b0c0f] border border-[#14b8a6] rounded-lg px-2.5 py-1 text-sm font-medium text-white w-full max-w-[240px] focus:outline-none"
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

          {/* Zone 2: Undo/Redo & Command Palette */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden sm:flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-[#1a1d24] hover:bg-[#222630] border border-white/[0.08] text-xs text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              title="Paleta poleceń (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <span>Polecenia</span>
              <kbd className="font-mono text-[10px] text-zinc-500 ml-0.5">⌘K</kbd>
            </button>

            <div className="flex items-center bg-[#1a1d24] border border-white/[0.08] rounded-lg p-0.5">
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

            {/* Zone 3: Single Primary Action */}
            {activeTab !== 'export' && (
              <button
                type="button"
                onClick={() => onTabChange('export')}
                className="hidden sm:flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#14b8a6] hover:bg-[#2dd4bf] text-[#090a0d] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Eksportuj</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col pb-[60px] md:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Fixed Thumb Zone) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] bg-[#13151a]/95 backdrop-blur-md border-t border-white/[0.08] px-1 pb-safe grid grid-cols-5 items-center"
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
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
                isActive ? 'text-[#2dd4bf] font-semibold' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] leading-none whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
