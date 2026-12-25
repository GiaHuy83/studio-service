import { AnimatePresence, motion } from 'framer-motion';
import { FolderPlus, Loader2, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../i18n';

interface Props {
  open: boolean;
  locale: Locale;
  projectCount: number;
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
}

const PRESET_NAMES: Record<Locale, string[]> = {
  en: ['E-Commerce Store', 'SaaS Dashboard', 'Booking Portal', 'AI Helpdesk'],
  vi: ['Cửa hàng Online', 'Dashboard SaaS', 'Đặt lịch dịch vụ', 'Trợ lý AI CSKH'],
};

function previewSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'project'}-xxxx`;
}

export function CreateProjectModal({ open, locale, projectCount, onClose, onCreate }: Props) {
  const isVi = locale === 'vi';
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(isVi ? 'Vui lòng nhập tên dự án.' : 'Please enter a project name.');
      inputRef.current?.focus();
      return;
    }
    if (trimmed.length > 60) {
      setError(isVi ? 'Tên dự án tối đa 60 ký tự.' : 'Project name must be 60 characters or fewer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : isVi ? 'Không thể tạo dự án.' : 'Failed to create project.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={() => {
            if (!busy) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
            className="w-full max-w-md overflow-hidden border border-neutral-200 bg-white text-sm shadow-2xl"
          >
            {/* Top Swiss crimson accent strip */}
            <div className="h-1 w-full bg-[#E10613]" />

            <div className="p-6">
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-neutral-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 bg-[#E10613]" />
                    <h2 id="create-project-title" className="text-base font-bold tracking-tight text-[#0a0a0b]">
                      {isVi ? 'Tạo dự án mới' : 'Create New Project'}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">
                    {isVi
                      ? 'Mỗi dự án có không gian làm việc, sandbox và token MCP tách biệt hoàn toàn.'
                      : 'Each project gets its own isolated workspace, sandbox data, and MCP tokens.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  aria-label="Close"
                  className="p-1 text-neutral-400 transition hover:text-[#0a0a0b] disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
                {/* Input */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="new-project-name"
                      className="font-mono text-[11px] font-semibold uppercase tracking-wider text-neutral-600"
                    >
                      {isVi ? 'Tên dự án' : 'Project Name'}
                    </label>
                    <span className="font-mono text-[10px] text-neutral-400">{name.trim().length}/60</span>
                  </div>
                  <input
                    ref={inputRef}
                    id="new-project-name"
                    type="text"
                    maxLength={60}
                    disabled={busy}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={isVi ? 'VD: Coffee Shop POS' : 'e.g. Coffee Shop POS'}
                    className="w-full border border-neutral-300 bg-white px-3 py-2.5 text-sm font-medium text-[#0a0a0b] placeholder:text-neutral-400 focus:border-[#0a0a0b] focus:outline-none disabled:bg-neutral-50"
                  />
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-neutral-400">
                    <span>
                      {isVi ? 'Slug:' : 'Slug:'}{' '}
                      <span className="text-neutral-600">{previewSlug(name)}</span>
                    </span>
                    <span>
                      {projectCount}/20 {isVi ? 'dự án' : 'projects'}
                    </span>
                  </div>
                </div>

                {/* Quick Starter Presets */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    <Sparkles className="h-3 w-3 text-[#E10613]" />
                    {isVi ? 'Gợi ý nhanh' : 'Quick ideas'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_NAMES[locale].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setName(preset);
                          setError(null);
                          inputRef.current?.focus();
                        }}
                        className="border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] font-medium text-neutral-700 transition hover:border-[#0a0a0b] hover:bg-white hover:text-[#0a0a0b] disabled:opacity-50"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Error Alert */}
                {error && (
                  <div className="border-l-2 border-[#E10613] bg-red-50 px-3 py-2 text-xs text-[#b0000d]">
                    {error}
                  </div>
                )}

                {/* Footer Actions */}
                <div className="flex items-center justify-end gap-2 border-t border-neutral-100 pt-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onClose}
                    className="border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 transition hover:border-[#0a0a0b] hover:text-[#0a0a0b] disabled:opacity-50"
                  >
                    {isVi ? 'Hủy' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !name.trim()}
                    className="flex items-center gap-1.5 bg-[#0a0a0b] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-[#E10613] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderPlus className="h-3.5 w-3.5" />
                    )}
                    {busy ? (isVi ? 'Đang tạo...' : 'Creating...') : isVi ? 'Tạo dự án' : 'Create Project'}
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
