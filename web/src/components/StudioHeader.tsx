import { Check, ChevronDown, Download, FolderPlus, Lock, LogOut, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ModuleManifestSummary, UserProjectSummary } from '../api/studioApi';
import type { Locale } from '../i18n';
import { getDict } from '../i18n';
import { CreateProjectModal } from './CreateProjectModal';

interface Props {
  projectId: string;
  projectName: string;
  projectSlug: string;
  projects: UserProjectSummary[];
  userEmail: string;
  modules: ModuleManifestSummary[];
  locale: Locale;
  onLocaleChange: (loc: Locale) => void;
  targetBackend: string;
  exportUnlocked: boolean;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string) => Promise<void>;
  onOpenExport: () => void;
  onSignOut: () => void;
}

export function StudioHeader({
  projectId,
  projectName,
  projects,
  userEmail,
  locale,
  onLocaleChange,
  exportUnlocked,
  onSelectProject,
  onCreateProject,
  onOpenExport,
  onSignOut,
}: Props) {
  const t = getDict(locale);
  const isVi = locale === 'vi';
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeProject = projects.find((p) => p.project_id === projectId);
  const displayName = activeProject?.project_name || projectName;
  const userInitial = (userEmail.trim()[0] ?? 'U').toUpperCase();

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-white px-3 py-2.5 sm:px-5 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#E10613] text-xs font-black text-white">
            C
          </div>

          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {/* Custom Swiss-Editorial Project Switcher */}
            {projects.length > 0 ? (
              <div ref={menuRef} className="relative min-w-0">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((o) => !o)}
                  className={`flex max-w-[180px] items-center gap-2 border px-2.5 py-1 text-left transition sm:max-w-[260px] ${
                    menuOpen
                      ? 'border-[#0a0a0b] bg-neutral-50'
                      : 'border-neutral-200 bg-white hover:border-[#0a0a0b]'
                  }`}
                >
                  <span className="truncate text-sm font-bold tracking-tight text-[#0a0a0b]">
                    {displayName}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-neutral-500 transition-transform ${
                      menuOpen ? 'rotate-180 text-[#0a0a0b]' : ''
                    }`}
                  />
                </button>

                {menuOpen && (
                  <div
                    role="listbox"
                    aria-label={isVi ? 'Chọn dự án' : 'Select project'}
                    className="absolute left-0 top-full z-50 mt-1.5 w-72 border border-neutral-200 bg-white shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-neutral-100 bg-neutral-50 px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                      <span>{isVi ? 'Dự án của bạn' : 'Your Workspaces'}</span>
                      <span>{projects.length}</span>
                    </div>

                    <div className="max-h-64 overflow-y-auto py-1">
                      {projects.map((p) => {
                        const isActive = p.project_id === projectId;
                        return (
                          <button
                            key={p.project_id}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onClick={() => {
                              setMenuOpen(false);
                              onSelectProject(p.project_id);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                              isActive
                                ? 'bg-neutral-50 text-[#0a0a0b]'
                                : 'text-neutral-700 hover:bg-neutral-50 hover:text-[#0a0a0b]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {isActive && <span className="h-1.5 w-1.5 shrink-0 bg-[#E10613]" />}
                                <span className="truncate text-xs font-bold">{p.project_name}</span>
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-neutral-400">
                                {p.project_slug} · v{p.version}
                              </div>
                            </div>
                            {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[#E10613]" />}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setCreateOpen(true);
                      }}
                      className="flex w-full items-center gap-2 border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 text-xs font-semibold text-[#0a0a0b] transition hover:bg-[#0a0a0b] hover:text-white"
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-[#E10613]" />
                      {isVi ? 'Tạo dự án mới' : 'Create New Project'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <h1 className="truncate text-sm font-bold tracking-tight text-[#0a0a0b]">{projectName}</h1>
            )}

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              title={isVi ? 'Tạo dự án mới' : 'Create new project'}
              className="flex shrink-0 items-center gap-1 border border-neutral-200 bg-white px-2 py-1 text-[11px] font-semibold text-neutral-700 transition hover:border-[#0a0a0b] hover:bg-[#0a0a0b] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isVi ? 'Mới' : 'New'}</span>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {userEmail && (
            <div
              title={userEmail}
              className="hidden items-center gap-1.5 border border-neutral-200 bg-neutral-50 py-0.5 pl-1 pr-2.5 md:flex"
            >
              <span className="flex h-5 w-5 items-center justify-center bg-[#0a0a0b] font-mono text-[10px] font-bold text-white">
                {userInitial}
              </span>
              <span className="max-w-[160px] truncate font-mono text-[11px] text-neutral-600">
                {userEmail}
              </span>
            </div>
          )}

          <div className="flex border border-neutral-200 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => onLocaleChange('en')}
              className={`px-2 py-1 transition ${locale === 'en' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onLocaleChange('vi')}
              className={`px-2 py-1 transition ${locale === 'vi' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
            >
              VI
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenExport}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white transition sm:px-3.5 ${
              exportUnlocked ? 'bg-[#0a0a0b] hover:bg-[#E10613]' : 'bg-[#E10613] hover:bg-[#c10510]'
            }`}
          >
            {exportUnlocked ? <Download className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{exportUnlocked ? t.exportProject : t.unlockAndExport}</span>
            <span className="sm:hidden">Export</span>
          </button>

          <button
            type="button"
            title={isVi ? 'Đăng xuất' : 'Sign Out'}
            onClick={onSignOut}
            className="border border-neutral-200 bg-white p-1.5 text-neutral-600 transition hover:border-[#0a0a0b] hover:text-[#0a0a0b]"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <CreateProjectModal
        open={createOpen}
        locale={locale}
        projectCount={projects.length}
        onClose={() => setCreateOpen(false)}
        onCreate={onCreateProject}
      />
    </>
  );
}
