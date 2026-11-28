import React, { useState, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  X,
  Sparkles,
  BookOpen,
  Gamepad2,
  GraduationCap,
  Mic,
  Loader2,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  generateLibraryContent,
  createHomeworkAssignment,
} from '../../services/nvidiaAiService';

const STUDIO_MODES = [
  {
    id: 'lesson_plan',
    title: "Dars rejasi va o'yinlar",
    subtitle: 'Qiziqarli bosqichlar, jamoaviy mashqlar va warm-up faoliyatlari',
    icon: Gamepad2,
    homeworkType: 'text',
  },
  {
    id: 'ielts_test',
    title: 'IELTS darajadagi test',
    subtitle: 'Murakkab Reading, Grammar va Vocabulary savollari hamda kalitlar',
    icon: GraduationCap,
    homeworkType: 'test',
  },
  {
    id: 'voice_vocab_test',
    title: "Ovozli va so'z yodlash testi",
    subtitle: "Speaking savollari, talaffuz va faol lug'at tekshiruvi",
    icon: Mic,
    homeworkType: 'voice',
  },
];

function extractGeneratedText(data) {
  if (!data) return '';
  if (typeof data === 'string') return data;
  if (typeof data.content === 'string' && data.content.trim()) return data.content.trim();
  if (typeof data.markdown === 'string' && data.markdown.trim()) return data.markdown.trim();
  if (typeof data.result === 'string' && data.result.trim()) return data.result.trim();
  if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();
  if (Array.isArray(data.questions) && data.questions.length > 0) {
    return data.questions
      .map((q, idx) => {
        const opts = Array.isArray(q.options)
          ? q.options.map((o, i) => `   ${String.fromCharCode(65 + i)}) ${o}`).join('\n')
          : '';
        return `${idx + 1}. **${q.question || q.prompt}**\n${opts}`;
      })
      .join('\n\n');
  }
  return '';
}

export default function AiStudioModal({
  open,
  book,
  activeGroup,
  defaultUnitNumber = 1,
  onClose,
  onHomeworkAssigned,
}) {
  const totalUnits = Math.max(1, Number(book?.totalUnits) || 12);
  const [selectedUnit, setSelectedUnit] = useState(
    Math.min(totalUnits, Math.max(1, Number(defaultUnitNumber) || 1))
  );
  const [studioMode, setStudioMode] = useState('lesson_plan');
  const [difficulty, setDifficulty] = useState('high');
  const [extraNote, setExtraNote] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedText, setGeneratedText] = useState('');
  const [generatedTitle, setGeneratedTitle] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [assigningHw, setAssigningHw] = useState(false);
  const [hwAssignedSuccess, setHwAssignedSuccess] = useState(false);
  const [copied, setCopied] = useState(false);

  const activeModeMeta = useMemo(
    () => STUDIO_MODES.find((m) => m.id === studioMode) || STUDIO_MODES[0],
    [studioMode]
  );

  if (!open || !book) return null;

  const handleGenerate = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setErrorMsg('');
    setHwAssignedSuccess(false);

    try {
      const data = await generateLibraryContent({
        bookId: book.id,
        bookTitle: book.title,
        groupId: activeGroup?.id || book.groupId || '',
        groupName: activeGroup?.name || '',
        unit: `Unit ${selectedUnit}`,
        unitNumber: selectedUnit,
        mode: studioMode,
        type: studioMode,
        difficulty,
        instructions: extraNote.trim(),
      });

      const content = extractGeneratedText(data);
      if (!content) {
        throw new Error("AI bo'sh natija qaytardi. Qayta urinib ko'ring.");
      }
      setGeneratedText(content);
      setGeneratedTitle(
        data?.title || `${book.title} · Unit ${selectedUnit}: ${activeModeMeta.title}`
      );
    } catch (err) {
      setErrorMsg(err?.message || "Material yaratib bo'lmadi");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAssignAsHomework = async () => {
    if (!generatedText || assigningHw) return;
    setAssigningHw(true);
    setErrorMsg('');

    try {
      const tomorrow = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
      await createHomeworkAssignment({
        groupId: activeGroup?.id || book.groupId || '',
        bookId: book.id,
        bookTitle: book.title,
        unitLabel: `Unit ${selectedUnit}`,
        title: generatedTitle || `Unit ${selectedUnit}: ${activeModeMeta.title}`,
        description: generatedText,
        type: activeModeMeta.homeworkType,
        dueAt: tomorrow,
      });
      setHwAssignedSuccess(true);
      onHomeworkAssigned?.();
    } catch (err) {
      setErrorMsg(err?.message || "Uyga vazifa sifatida biriktirib bo'lmadi");
    } finally {
      setAssigningHw(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedText) return;
    try {
      await navigator.clipboard.writeText(generatedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1480] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI Dars va Test Studiyasi"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#111722] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600/10 text-blue-700 dark:text-blue-400">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-white truncate">
                AI Dars va Test Studiyasi
              </h2>
              <div className="flex items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400 truncate">
                <BookOpen size={12} />
                <span className="truncate">{book.title}</span>
                {activeGroup?.name && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {activeGroup.name}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {STUDIO_MODES.map((m) => {
              const Icon = m.icon;
              const active = studioMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setStudioMode(m.id);
                    setHwAssignedSuccess(false);
                  }}
                  className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-500/15'
                      : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] hover:border-slate-300 dark:hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      size={16}
                      className={
                        active
                          ? 'text-blue-700 dark:text-blue-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    />
                    <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                      {m.title}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-snug text-slate-500 dark:text-slate-400">
                    {m.subtitle}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Unit & Difficulty Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Qaysi Unit asosida
              </label>
              <select
                value={selectedUnit}
                onChange={(e) => setSelectedUnit(Number(e.target.value) || 1)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-blue-600"
              >
                {Array.from({ length: totalUnits }).map((_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Unit {i + 1}
                    {book.unitTitles?.[i] ? `: ${book.unitTitles[i]}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Murakkablik darajasi
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-blue-600"
              >
                <option value="standard">Standart dars darajasi</option>
                <option value="high">Yuqori IELTS darajasi</option>
                <option value="challenge">Chuqurlashtirilgan imtihon</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Qo&apos;shimcha talab
              </label>
              <input
                type="text"
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                placeholder="Masalan: 15 ta savol va javob kaliti"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-blue-700 text-[13.5px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Sparkles size={15} />
              )}
              <span>{isGenerating ? 'Tayyorlanmoqda...' : 'AI bilan yaratish'}</span>
            </button>

            {generatedText && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.12] text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                <span>{copied ? 'Nusxalandi' : 'Nusxa olish'}</span>
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[13px] font-medium text-rose-600 dark:text-rose-400">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Generated Result Preview */}
          {generatedText && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/70 dark:bg-[#0D1322] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/80 dark:border-white/[0.08] pb-3">
                <div className="text-[14px] font-bold text-slate-900 dark:text-white">
                  {generatedTitle}
                </div>
                {hwAssignedSuccess ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={15} />
                    <span>Guruhga uyga vazifa sifatida biriktirildi</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={assigningHw}
                    onClick={handleAssignAsHomework}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition cursor-pointer"
                  >
                    {assigningHw ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <ClipboardCheck size={14} />
                    )}
                    <span>Uyga vazifa sifatida biriktirish</span>
                  </button>
                )}
              </div>

              <div className="bis-ai-markdown max-h-[340px] overflow-y-auto pr-1 text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{generatedText}</ReactMarkdown>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
