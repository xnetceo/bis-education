import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  Copy,
  FileText,
  Gamepad2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';

function getKindIcon(kind) {
  if (kind === 'game') return Gamepad2;
  if (kind === 'examples') return Sparkles;
  if (kind === 'exercise') return BookOpen;
  return FileText;
}

/**
 * Compact clickable Artifact Card rendered inside the narrow In-Book AI sidebar
 * instead of dumping a long wall of text into a 340px panel.
 */
export function ReaderArtifactCard({ artifact, isActive, onOpenSplit, onOpenPresentation }) {
  if (!artifact) return null;
  const KindIcon = getKindIcon(artifact.kind);

  return (
    <div
      data-testid="reader-artifact-card"
      className={`mt-2.5 rounded-xl border transition-colors ${
        isActive
          ? 'border-indigo-400/50 bg-[#1B2130]'
          : 'border-white/[0.1] bg-[#151922] hover:border-white/[0.18]'
      } p-3`}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-400/20">
          <KindIcon size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-semibold text-white leading-snug line-clamp-2">
            {artifact.title}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 truncate">
            {artifact.subtitle || artifact.kindLabel}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onOpenSplit(artifact)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.12] text-[12px] font-semibold text-slate-100 transition cursor-pointer"
        >
          <FileText size={13} />
          <span>Ochish</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenPresentation(artifact)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[12px] font-semibold text-white transition cursor-pointer"
        >
          <Maximize2 size={13} />
          <span>To&apos;liq ekran</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Wide side-by-side Reading Panel OR Fullscreen Classroom Presentation Mode
 * for teacher-facing explanations, examples, exercises, and classroom games.
 */
export function ReaderArtifactViewer({
  artifact,
  mode = 'split', // 'split' | 'presentation'
  onModeChange,
  onClose,
}) {
  const [fontScale, setFontScale] = useState(mode === 'presentation' ? 120 : 100);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setFontScale(mode === 'presentation' ? 125 : 100);
  }, [mode, artifact?.id]);

  useEffect(() => {
    if (!artifact) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (mode === 'presentation') {
          onModeChange('split');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [artifact, mode, onModeChange, onClose]);

  if (!artifact) return null;

  const KindIcon = getKindIcon(artifact.kind);
  const isPresentation = mode === 'presentation';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors inside restricted iframe
    }
  };

  const bodyFontSizePx = Math.round((isPresentation ? 18 : 15) * (fontScale / 100));

  const headerBar = (
    <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08] bg-[#151922] shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-400/20">
          <KindIcon size={16} />
        </span>
        <div className="min-w-0">
          <div className="text-[14px] font-bold text-white truncate">{artifact.title}</div>
          <div className="text-[11.5px] text-slate-400 truncate">
            {artifact.subtitle || artifact.bookTitle}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {/* Classroom font size controls */}
        <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5">
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.max(85, s - 10))}
            aria-label="Matnni kichiklashtirish"
            title="Matnni kichiklashtirish"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <Minus size={13} />
          </button>
          <span className="px-1.5 text-[11px] font-semibold tabular-nums text-slate-300 min-w-[36px] text-center">
            A
          </span>
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.min(170, s + 10))}
            aria-label="Matnni kattalashtirish"
            title="Matnni kattalashtirish"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <Plus size={13} />
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="Nusxa olish"
          title="Nusxa olish"
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[12px] font-medium text-slate-200 transition cursor-pointer"
        >
          {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
          <span className="hidden sm:inline">{copied ? 'Nusxalandi' : 'Nusxa'}</span>
        </button>

        <button
          type="button"
          onClick={() => onModeChange(isPresentation ? 'split' : 'presentation')}
          aria-label={isPresentation ? 'Yon panelga qaytish' : 'To‘liq ekran taqdimot'}
          title={isPresentation ? 'Yon panelga qaytish' : 'To‘liq ekran taqdimot'}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[12px] font-semibold text-white transition cursor-pointer"
        >
          {isPresentation ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span>{isPresentation ? 'Yon panel' : 'To‘liq ekran'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Materialni yopish"
          title="Yopish"
          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );

  const markdownBody = (
    <div
      className={`flex-1 overflow-y-auto ${
        isPresentation ? 'px-6 sm:px-12 lg:px-20 py-8' : 'px-6 py-6'
      }`}
    >
      <div
        className={`mx-auto ${isPresentation ? 'max-w-4xl' : 'max-w-2xl'} prose prose-invert prose-slate max-w-none leading-relaxed`}
        style={{ fontSize: `${bodyFontSizePx}px`, lineHeight: 1.72 }}
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.content}</ReactMarkdown>
      </div>
    </div>
  );

  if (isPresentation) {
    return (
      <div
        data-testid="reader-artifact-presentation"
        role="dialog"
        aria-modal="true"
        aria-label={artifact.title}
        className="fixed inset-0 z-[1750] flex flex-col bg-[#0E1116] text-slate-100"
      >
        {headerBar}
        {markdownBody}
      </div>
    );
  }

  return (
    <section
      data-testid="reader-artifact-split"
      aria-label={artifact.title}
      className="w-[460px] lg:w-[560px] xl:w-[620px] max-w-[54vw] shrink-0 border-l border-white/[0.08] bg-[#0E1116] text-slate-100 flex flex-col min-h-0"
    >
      {headerBar}
      {markdownBody}
    </section>
  );
}
