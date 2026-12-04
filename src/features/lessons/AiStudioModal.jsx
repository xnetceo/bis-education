import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  X,
  BookOpen,
  Gamepad2,
  GraduationCap,
  Mic,
  ClipboardList,
  Loader2,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Check,
  AlertCircle,
  Volume2,
  Eye,
  EyeOff,
  Trash2,
  Pencil,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import {
  generateLibraryContent,
  createHomeworkAssignment,
  requestTtsAudio,
} from '../../services/nvidiaAiService';
import {
  formatCitationsList,
  getExerciseTypeBadge,
  stripLeadingOptionPrefix,
} from '../homework/exerciseRenderUtils';

const STUDIO_MODES = [
  {
    id: 'lesson_plan',
    title: 'Sinf dars rejasi',
    subtitle: 'Bosqichma-bosqich dars ssenariysi, warm-up va jamoaviy mashqlar',
    icon: Gamepad2,
    homeworkType: 'text',
  },
  {
    id: 'homework',
    title: 'Individual uyga vazifa / Test',
    subtitle: "Har bir o'quvchi uchun alohida aralashtiriladigan mashq va test",
    icon: ClipboardList,
    homeworkType: 'test',
  },
  {
    id: 'ielts_test',
    title: 'Chuqurlashtirilgan / IELTS test',
    subtitle: 'Murakkab Reading, Grammar, Vocabulary va akademik savollar',
    icon: GraduationCap,
    homeworkType: 'test',
  },
  {
    id: 'voice_dictation',
    title: 'Speaking & Dictation',
    subtitle: "Audio diktant so'zlari, talaffuz va Speaking Part 1–3 kartalari",
    icon: Mic,
    homeworkType: 'dictation',
  },
];

const DIFFICULTY_TIERS = [
  { id: 'standard', label: 'Standart', hint: 'Asosiy dars darajasi' },
  { id: 'intermediate', label: "O'rtacha", hint: 'Mustahkamlash darajasi' },
  { id: 'ielts_hard', label: 'IELTS / Qiyin', hint: 'Chuqurlashtirilgan imtihon darajasi' },
];

function extractFallbackMarkdown(data) {
  if (!data) return '';
  if (typeof data === 'string') return data;
  if (typeof data.content === 'string' && data.content.trim()) return data.content.trim();
  if (typeof data.markdown === 'string' && data.markdown.trim()) return data.markdown.trim();
  if (typeof data.result === 'string' && data.result.trim()) return data.result.trim();
  if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();
  return '';
}

function speakWithBrowserFallback(text) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text || ''));
    utter.lang = 'en-US';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors
  }
}

export default function AiStudioModal({
  open,
  book,
  books = [],
  activeGroup,
  defaultScopeMode = 'unit',
  defaultCategory = 'course_lesson',
  defaultUnitNumber = 1,
  frozenKit = null,
  unitKits = [],
  initialMode = 'homework',
  allowedModes = null,
  compatibleTestTypes = null,
  onClose,
  onHomeworkAssigned,
}) {
  const visibleModes = useMemo(() => {
    if (Array.isArray(allowedModes) && allowedModes.length > 0) {
      const filtered = STUDIO_MODES.filter((m) => allowedModes.includes(m.id));
      if (filtered.length > 0) return filtered;
    }
    return STUDIO_MODES;
  }, [allowedModes]);

  const isLessonPlanOnly =
    visibleModes.length === 1 && visibleModes[0].id === 'lesson_plan';

  const availableBooks = useMemo(() => {
    const map = new Map();
    if (book?.id) map.set(book.id, book);
    (Array.isArray(books) ? books : []).forEach((b) => {
      if (b?.id && !map.has(b.id)) map.set(b.id, b);
    });
    return Array.from(map.values());
  }, [book, books]);

  const [selectedBookId, setSelectedBookId] = useState(book?.id || availableBooks[0]?.id || '');
  const selectedBook = useMemo(
    () => availableBooks.find((b) => b.id === selectedBookId) || book || availableBooks[0] || null,
    [availableBooks, selectedBookId, book]
  );

  const totalUnits = Math.max(1, Number(selectedBook?.totalUnits) || 12);

  const [scopeMode, setScopeMode] = useState(defaultScopeMode === 'pages' ? 'pages' : 'unit'); // 'unit' | 'pages'
  const [selectedUnit, setSelectedUnit] = useState(
    Math.min(totalUnits, Math.max(1, Number(defaultUnitNumber) || 1))
  );
  const [pageStart, setPageStart] = useState(1);
  const [pageEnd, setPageEnd] = useState(10);
  const [studioMode, setStudioMode] = useState(() =>
    visibleModes.some((m) => m.id === initialMode) ? initialMode : visibleModes[0].id
  );
  const [difficulty, setDifficulty] = useState('intermediate');
  const [extraNote, setExtraNote] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedData, setGeneratedData] = useState(null);
  const [editedQuestions, setEditedQuestions] = useState([]);
  const [editingIdx, setEditingIdx] = useState(-1);
  const [showAnswerKey, setShowAnswerKey] = useState(false);
  const [playingWordKey, setPlayingWordKey] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [assigningHw, setAssigningHw] = useState(false);
  const [hwAssignedSuccess, setHwAssignedSuccess] = useState(false);
  const [copied, setCopied] = useState(false);

  const resolvedUnitKit = useMemo(() => {
    if (Array.isArray(unitKits) && unitKits.length > 0) {
      const byUnit = unitKits.find((k) => Number(k?.unit_number) === Number(selectedUnit));
      if (byUnit) return byUnit;
    }
    if (frozenKit && Number(frozenKit.unit_number) === Number(selectedUnit)) {
      return frozenKit;
    }
    return frozenKit || null;
  }, [unitKits, frozenKit, selectedUnit]);

  useEffect(() => {
    if (open) {
      setSelectedBookId(book?.id || availableBooks[0]?.id || '');
      setScopeMode(defaultScopeMode === 'pages' ? 'pages' : 'unit');
      setSelectedUnit(Math.max(1, Number(defaultUnitNumber) || 1));
      const nextMode = visibleModes.some((m) => m.id === initialMode)
        ? initialMode
        : visibleModes[0].id;
      setStudioMode(nextMode);
      setHwAssignedSuccess(false);
      setErrorMsg('');
    }
  }, [open, book?.id, defaultScopeMode, defaultUnitNumber, initialMode, availableBooks, visibleModes]);

  // 0ms instant frozen Sinf dars rejasi preview when cached kit exists
  useEffect(() => {
    if (!open || !isLessonPlanOnly || scopeMode !== 'unit') return;
    const lp = resolvedUnitKit?.frozen_homework_json?.lesson_plan;
    if (lp && Array.isArray(lp.lesson_sections) && lp.lesson_sections.length > 0) {
      setGeneratedData({
        title:
          lp.title ||
          `${selectedBook?.title || 'Darslik'} · Unit ${selectedUnit}: Sinf dars rejasi`,
        summary_uz: lp.summary_uz || resolvedUnitKit?.summary_uz || '',
        source_book: selectedBook?.title || '',
        unit_or_pages: resolvedUnitKit?.page_range
          ? `Unit ${selectedUnit} (${resolvedUnitKit.page_range}-bet)`
          : `Unit ${selectedUnit}`,
        shuffle_per_student: false,
        lesson_sections: lp.lesson_sections,
        vocab_items: Array.isArray(resolvedUnitKit?.frozen_vocab_json)
          ? resolvedUnitKit.frozen_vocab_json
          : [],
        speaking_parts: [],
        answer_key: [],
        citations: resolvedUnitKit?.page_range ? [`${resolvedUnitKit.page_range}-bet`] : [],
        content: '',
      });
      setEditedQuestions([]);
    }
  }, [open, isLessonPlanOnly, scopeMode, resolvedUnitKit, selectedBook?.title, selectedUnit]);

  const activeModeMeta = useMemo(
    () => visibleModes.find((m) => m.id === studioMode) || visibleModes[0] || STUDIO_MODES[0],
    [visibleModes, studioMode]
  );

  if (!open) return null;

  const scopeLabel =
    scopeMode === 'pages'
      ? `${Math.min(pageStart, pageEnd)}–${Math.max(pageStart, pageEnd)}-betlar`
      : `Unit ${selectedUnit}`;

  const handleGenerate = async () => {
    if (isGenerating) return;
    if (!selectedBook) {
      setErrorMsg('Avval kitob tanlang');
      return;
    }
    setIsGenerating(true);
    setErrorMsg('');
    setHwAssignedSuccess(false);
    setEditingIdx(-1);

    try {
      const safeStart = Math.max(1, Number(pageStart) || 1);
      const safeEnd = Math.max(safeStart, Number(pageEnd) || safeStart);
      const data = await generateLibraryContent({
        bookId: selectedBook.id,
        bookTitle: selectedBook.title,
        groupId: activeGroup?.id || selectedBook.groupId || '',
        groupName: activeGroup?.name || '',
        scopeMode,
        unit: scopeMode === 'unit' ? `Unit ${selectedUnit}` : scopeLabel,
        unitNumber: scopeMode === 'unit' ? selectedUnit : undefined,
        pageStart: scopeMode === 'pages' ? safeStart : undefined,
        pageEnd: scopeMode === 'pages' ? safeEnd : undefined,
        mode: studioMode,
        type: studioMode,
        difficulty,
        instructions: extraNote.trim(),
      });

      const questionsList = Array.isArray(data?.questions) ? data.questions : [];
      const vocabList = Array.isArray(data?.vocab_items) ? data.vocab_items : [];
      const speakingList = Array.isArray(data?.speaking_parts) ? data.speaking_parts : [];
      const lessonSections = Array.isArray(data?.lesson_sections) ? data.lesson_sections : [];
      const fallbackText = extractFallbackMarkdown(data);

      if (
        questionsList.length === 0 &&
        vocabList.length === 0 &&
        speakingList.length === 0 &&
        lessonSections.length === 0 &&
        !fallbackText
      ) {
        throw new Error("Natija bo'sh qaytdi. Iltimos, qaytadan urinib ko'ring.");
      }

      setGeneratedData({
        ...data,
        title:
          data?.title || `${selectedBook.title} · ${scopeLabel}: ${activeModeMeta.title}`,
        summary_uz: data?.summary_uz || '',
        source_book: data?.source_book || selectedBook.title,
        unit_or_pages: data?.unit_or_pages || scopeLabel,
        shuffle_per_student:
          typeof data?.shuffle_per_student === 'boolean'
            ? data.shuffle_per_student
            : studioMode === 'homework' || studioMode === 'ielts_test',
        lesson_sections: lessonSections,
        vocab_items: vocabList,
        speaking_parts: speakingList,
        answer_key: Array.isArray(data?.answer_key) ? data.answer_key : [],
        citations: Array.isArray(data?.citations) ? data.citations : [],
        content: fallbackText,
      });
      setEditedQuestions(questionsList);
    } catch (err) {
      setErrorMsg(err?.message || "Material yaratib bo'lmadi");
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePlayWordAudio = async (key, text) => {
    const clean = String(text || '').trim();
    if (!clean || playingWordKey) return;
    setPlayingWordKey(key);
    try {
      const tts = await requestTtsAudio(clean);
      if (tts.ok && tts.audioDataUrl) {
        const audio = new Audio(tts.audioDataUrl);
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(() => {
            speakWithBrowserFallback(clean);
            resolve();
          });
        });
      } else {
        speakWithBrowserFallback(clean);
      }
    } finally {
      setPlayingWordKey('');
    }
  };

  const handleUpdateQuestion = (idx, patch) => {
    setEditedQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const handleDeleteQuestion = (idx) => {
    setEditedQuestions((prev) => prev.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(-1);
  };

  const buildPlainSummaryText = () => {
    if (!generatedData) return '';
    const lines = [generatedData.title];
    if (generatedData.summary_uz) lines.push(generatedData.summary_uz);
    if (generatedData.lesson_sections?.length > 0) {
      generatedData.lesson_sections.forEach((sec, idx) => {
        lines.push(`\n${idx + 1}. ${sec.stage || sec.title} (${sec.duration_min || 10} daq)`);
        if (sec.teacher_script_uz) lines.push(sec.teacher_script_uz);
        if (sec.activity) lines.push(sec.activity);
      });
    }
    if (editedQuestions.length > 0) {
      lines.push('');
      editedQuestions.forEach((q, idx) => {
        lines.push(`${idx + 1}. ${q.prompt || q.question}`);
        if (Array.isArray(q.options)) {
          q.options.forEach((o, i) => lines.push(`   ${String.fromCharCode(65 + i)}) ${o}`));
        }
      });
    }
    if (generatedData.vocab_items?.length > 0) {
      lines.push("\nLug'at va Dictation:");
      generatedData.vocab_items.forEach((v, idx) => {
        lines.push(`${idx + 1}. ${v.word}${v.translation_uz ? ` — ${v.translation_uz}` : ''}`);
      });
    }
    if (generatedData.speaking_parts?.length > 0) {
      lines.push('\nSpeaking savollari:');
      generatedData.speaking_parts.forEach((sp) => {
        lines.push(`- ${sp.part || 'Part'}: ${sp.prompt || sp.topic}`);
      });
    }
    if (lines.length <= 2 && generatedData.content) {
      return generatedData.content;
    }
    return lines.join('\n').trim();
  };

  const handleAssignAsHomework = async () => {
    if (!generatedData || assigningHw) return;
    setAssigningHw(true);
    setErrorMsg('');

    try {
      const dueAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
      const targetVocab = (generatedData.vocab_items || [])
        .map((v) => v?.word)
        .filter(Boolean);
      const descriptionText = buildPlainSummaryText();

      await createHomeworkAssignment({
        groupId: activeGroup?.id || selectedBook?.groupId || '',
        bookId: selectedBook?.id || '',
        sourceBookId: selectedBook?.id || '',
        sourceBookTitle: selectedBook?.title || generatedData.source_book || '',
        bookTitle: selectedBook?.title || generatedData.source_book || '',
        unitLabel: scopeLabel,
        pageStart: scopeMode === 'pages' ? Number(pageStart) || 1 : null,
        pageEnd: scopeMode === 'pages' ? Number(pageEnd) || Number(pageStart) || 1 : null,
        pageRange: scopeMode === 'pages' ? `${pageStart}-${pageEnd}` : '',
        category: defaultCategory === 'extra_library' ? 'extra_library' : 'course_lesson',
        title: generatedData.title,
        description: descriptionText,
        type: activeModeMeta.homeworkType,
        dueAt,
        questionsJson: editedQuestions,
        contentJson: {
          category: defaultCategory === 'extra_library' ? 'extra_library' : 'course_lesson',
          mode: studioMode,
          difficulty,
          source_book_id: selectedBook?.id || '',
          source_book: selectedBook?.title || generatedData.source_book || '',
          unit_or_pages: scopeLabel,
          page_start: scopeMode === 'pages' ? Number(pageStart) || 1 : null,
          page_end: scopeMode === 'pages' ? Number(pageEnd) || Number(pageStart) || 1 : null,
          pageRange: scopeMode === 'pages' ? `${pageStart}-${pageEnd}` : '',
          shuffle_per_student: Boolean(generatedData.shuffle_per_student),
          summary_uz: generatedData.summary_uz || '',
          lesson_sections: generatedData.lesson_sections || [],
          questions: editedQuestions,
          vocab_items: generatedData.vocab_items || [],
          target_vocab: targetVocab,
          speaking_parts: generatedData.speaking_parts || [],
          answer_key: generatedData.answer_key || [],
          citations: generatedData.citations || [],
        },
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
    const txt = buildPlainSummaryText();
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1480] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isLessonPlanOnly ? 'Sinf dars rejasi' : 'Test, Uyga vazifa va Dictation studiyasi'}
      data-testid="material-studio-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
              <SlidersHorizontal size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white truncate">
                {isLessonPlanOnly ? 'Sinf dars rejasi' : 'Test, Uyga vazifa va Dictation studiyasi'}
              </h2>
              <div className="flex items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400 truncate">
                <BookOpen size={12} />
                <span className="truncate">{selectedBook?.title || 'Kitob tanlang'}</span>
                {activeGroup?.name && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-indigo-700 dark:text-indigo-300">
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
            className="h-8 w-8 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {Array.isArray(compatibleTestTypes) && compatibleTestTypes.length > 0 && !isLessonPlanOnly && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10 px-4 py-2.5 text-[12.5px] text-emerald-800 dark:text-emerald-200 flex items-center gap-2 flex-wrap">
              <CheckCircle2 size={14} className="shrink-0" />
              <span className="font-semibold">Ushbu kitobga mos test formatlari:</span>
              <span>{compatibleTestTypes.join(' · ')}</span>
            </div>
          )}

          {/* Studio Modes (hidden when focused on single mode such as Sinf dars rejasi) */}
          {visibleModes.length > 1 && (
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                visibleModes.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
              } gap-2.5`}
            >
              {visibleModes.map((m) => {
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
                    className={`text-left rounded-2xl border p-3.5 transition cursor-pointer ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-500/15 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Icon size={14} />
                      </span>
                      <span className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                        {m.title}
                      </span>
                    </div>
                    <p className="mt-2 text-[12px] leading-snug text-slate-500 dark:text-slate-400">
                      {m.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {/* Book + Scope (Unit vs Page Range) + Difficulty Controls */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Book selector */}
              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Qaysi kitobdan
                </label>
                <select
                  value={selectedBook?.id || ''}
                  onChange={(e) => setSelectedBookId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                >
                  {availableBooks.length === 0 && (
                    <option value="">Kitob topilmadi</option>
                  )}
                  {availableBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Scope switcher + Unit or Page Range */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
                    Manba qamrovi
                  </label>
                  <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-[11.5px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setScopeMode('unit')}
                      className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                        scopeMode === 'unit'
                          ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Unit bo&apos;yicha
                    </button>
                    <button
                      type="button"
                      onClick={() => setScopeMode('pages')}
                      className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                        scopeMode === 'pages'
                          ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Betlar oralig&apos;i
                    </button>
                  </div>
                </div>

                {scopeMode === 'unit' ? (
                  <select
                    value={selectedUnit}
                    onChange={(e) => setSelectedUnit(Number(e.target.value) || 1)}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  >
                    {Array.from({ length: totalUnits }).map((_, i) => (
                      <option key={i + 1} value={i + 1}>
                        Unit {i + 1}
                        {selectedBook?.unitTitles?.[i] ? `: ${selectedBook.unitTitles[i]}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        value={pageStart}
                        onChange={(e) => setPageStart(Math.max(1, Number(e.target.value) || 1))}
                        aria-label="Dan-bet"
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] pl-3 pr-14 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11.5px] font-semibold text-slate-400">
                        dan-bet
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min={pageStart}
                        value={pageEnd}
                        onChange={(e) =>
                          setPageEnd(Math.max(pageStart, Number(e.target.value) || pageStart))
                        }
                        aria-label="Gacha-bet"
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] pl-3 pr-16 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11.5px] font-semibold text-slate-400">
                        gacha-bet
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 3 Difficulty Tiers + Extra Note */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isLessonPlanOnly ? 'Dars murakkabligi' : 'Murakkablik darajasi (3 bosqich)'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {DIFFICULTY_TIERS.map((tier) => {
                    const active = difficulty === tier.id;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setDifficulty(tier.id)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                        }`}
                      >
                        <div className="text-[12px] font-bold leading-tight truncate">
                          {tier.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Ustoz eslatmasi (ixtiyoriy)
                </label>
                <input
                  type="text"
                  value={extraNote}
                  onChange={(e) => setExtraNote(e.target.value)}
                  placeholder={
                    isLessonPlanOnly
                      ? "Masalan: 90 daqiqalik dars, juftlikda speaking mashqi bilan"
                      : "Masalan: 12 ta savol, Past Continuous va lug'atga urg'u"
                  }
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  id="btnGenerateStudioMaterial"
                  disabled={isGenerating || !selectedBook}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-[13.5px] font-semibold text-white disabled:opacity-50 transition cursor-pointer shadow-sm"
                >
                  {isGenerating ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <SlidersHorizontal size={15} />
                  )}
                  <span>
                    {isGenerating
                      ? isLessonPlanOnly
                        ? 'Dars rejasi tuzilmoqda...'
                        : 'Topshiriq tayyorlanmoqda...'
                      : isLessonPlanOnly
                        ? generatedData
                          ? 'Dars rejasini qayta tuzish'
                          : 'Dars rejasini tuzish'
                        : 'Test va topshiriqni tayyorlash'}
                  </span>
                </button>

                {generatedData && (
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                  >
                    {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    <span>{copied ? 'Nusxalandi' : 'Nusxa olish'}</span>
                  </button>
                )}
              </div>

              {(studioMode === 'homework' || studioMode === 'ielts_test') && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <Shuffle size={12} />
                  Har bir o&apos;quvchi uchun alohida aralashtiriladi
                </span>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[13px] font-medium text-rose-600 dark:text-rose-400">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Teacher Preview Canvas */}
          {generatedData && (
            <div
              data-testid="studio-preview-panel"
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1117] p-5 space-y-5"
            >
              {/* Preview Header + Assign CTA */}
              <div className="flex items-start justify-between gap-3 flex-wrap border-b border-slate-200/80 dark:border-slate-800 pb-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">
                    <span>{generatedData.source_book}</span>
                    <span>·</span>
                    <span>{generatedData.unit_or_pages}</span>
                    {formatCitationsList(generatedData.citations, 3) && (
                      <>
                        <span>·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          Manba: {formatCitationsList(generatedData.citations, 3)}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-[16.5px] font-bold text-slate-900 dark:text-white">
                    {generatedData.title}
                  </h3>
                  {generatedData.summary_uz && (
                    <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {generatedData.summary_uz}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {editedQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAnswerKey((p) => !p)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                    >
                      {showAnswerKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      <span>{showAnswerKey ? 'Kalitni yashirish' : 'Javob kaliti'}</span>
                    </button>
                  )}

                  {!isLessonPlanOnly && (
                    hwAssignedSuccess ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 px-3.5 py-2 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 size={15} />
                        <span>Guruhga uyga vazifa sifatida yuborildi</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        id="btnAssignGeneratedHomework"
                        disabled={assigningHw}
                        onClick={handleAssignAsHomework}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-[12.5px] font-semibold text-white disabled:opacity-50 transition cursor-pointer"
                      >
                        {assigningHw ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <ClipboardCheck size={14} />
                        )}
                        <span>Tanlangan guruhga uyga vazifa sifatida yuborish</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* 1. Lesson Plan Sections */}
              {generatedData.lesson_sections?.length > 0 && (
                <div className="space-y-3">
                  <div className="text-[13px] font-bold text-slate-800 dark:text-slate-200">
                    Dars bosqichlari ({generatedData.lesson_sections.length} ta)
                  </div>
                  <div className="space-y-2.5">
                    {generatedData.lesson_sections.map((sec, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-bold text-slate-900 dark:text-white">
                            {idx + 1}. {sec.stage || sec.title}
                          </span>
                          {sec.duration_min && (
                            <span className="rounded-full bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-0.5 text-[11.5px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                              {sec.duration_min} daqiqa
                            </span>
                          )}
                        </div>
                        {sec.objective && (
                          <div className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                            Maqsad: {sec.objective}
                          </div>
                        )}
                        {sec.teacher_script_uz && (
                          <p className="text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
                            {sec.teacher_script_uz}
                          </p>
                        )}
                        {sec.activity && (
                          <div className="text-[12.5px] text-slate-600 dark:text-slate-400">
                            Mashq: {sec.activity}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Editable Question Cards */}
              {editedQuestions.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-bold text-slate-800 dark:text-slate-200">
                      Savollar ({editedQuestions.length} ta)
                    </span>
                    <span className="text-[12px] text-slate-500 dark:text-slate-400">
                      Istalgan savolni tahrirlash yoki olib tashlash mumkin
                    </span>
                  </div>

                  <div className="space-y-3">
                    {editedQuestions.map((q, idx) => {
                      const isEditing = editingIdx === idx;
                      const typeBadge = getExerciseTypeBadge(q.type);
                      const cleanOptions = Array.isArray(q.options)
                        ? q.options.map(stripLeadingOptionPrefix).filter(Boolean)
                        : [];
                      const answerVal = String(q.correct_answer || q.answer || '').trim();
                      return (
                        <div
                          key={q.id || idx}
                          className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-bold ${typeBadge.cls}`}
                                >
                                  {typeBadge.label}
                                </span>
                                {(q.page_ref || q.source_page) && (
                                  <span className="rounded-md bg-slate-200/80 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                    {q.page_ref || `${q.source_page}-bet`}
                                  </span>
                                )}
                              </div>
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={q.prompt || q.question || ''}
                                  onChange={(e) =>
                                    handleUpdateQuestion(idx, {
                                      prompt: e.target.value,
                                      question: e.target.value,
                                    })
                                  }
                                  className="w-full h-9 rounded-lg border border-indigo-400 bg-white dark:bg-[#0D1117] px-2.5 text-[13.5px] font-semibold text-slate-900 dark:text-white outline-none"
                                />
                              ) : (
                                <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug">
                                  {idx + 1}. {q.prompt || q.question}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditingIdx(isEditing ? -1 : idx)}
                                title="Tahrirlash"
                                aria-label="Savolni tahrirlash"
                                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {isEditing ? <Check size={14} /> : <Pencil size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteQuestion(idx)}
                                title="O'chirish"
                                aria-label="Savolni o'chirish"
                                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          {/* Word Bank chips */}
                          {Array.isArray(q.word_bank) && q.word_bank.length > 0 && (
                            <div className="flex items-center flex-wrap gap-1.5 rounded-lg border border-teal-200/70 dark:border-teal-500/25 bg-teal-50/50 dark:bg-teal-500/[0.06] px-3 py-2">
                              <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300 mr-1">
                                So&apos;zlar banki:
                              </span>
                              {q.word_bank.map((w, wi) => (
                                <span
                                  key={wi}
                                  className="rounded-md border border-teal-300/70 dark:border-teal-500/35 bg-white dark:bg-[#0D1117] px-2 py-0.5 text-[12px] font-semibold text-slate-800 dark:text-slate-100"
                                >
                                  {w}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Matching pairs */}
                          {Array.isArray(q.pairs) && q.pairs.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {q.pairs.map((p, pi) => (
                                <div
                                  key={pi}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0D1117] px-3 py-1.5 text-[12.5px]"
                                >
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {pi + 1}. {p.left}
                                  </span>
                                  <span className="text-slate-400">↔</span>
                                  <span className="text-slate-700 dark:text-slate-300">{p.right}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Sentence reorder scrambled words */}
                          {Array.isArray(q.scrambled_words) && q.scrambled_words.length > 0 && (
                            <div className="flex items-center flex-wrap gap-1.5">
                              {q.scrambled_words.map((w, wi) => (
                                <span
                                  key={wi}
                                  className="rounded-lg border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-2.5 py-1 text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
                                >
                                  {w}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Error correction incorrect sentence */}
                          {q.incorrect_sentence && (
                            <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-2 text-[13px] font-medium text-rose-800 dark:text-rose-200">
                              Xato gap: <span className="italic">{q.incorrect_sentence}</span>
                            </div>
                          )}

                          {/* Vocab / Audio dictation player */}
                          {q.audio_text && (
                            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/50 dark:bg-emerald-500/[0.07] px-3 py-2">
                              <button
                                type="button"
                                onClick={() => handlePlayWordAudio(`q-audio-${idx}`, q.audio_text)}
                                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer"
                              >
                                <Volume2 size={12} />
                                <span>Tinglash</span>
                              </button>
                              <span className="text-[12px] text-slate-600 dark:text-slate-300 truncate">
                                {showAnswerKey ? q.audio_text : 'Audio diktant matni (tinglash uchun bosing)'}
                              </span>
                            </div>
                          )}

                          {/* Clean MCQ / TFNG options (ZERO A) A) duplication) */}
                          {cleanOptions.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {cleanOptions.map((opt, oIdx) => {
                                const letter = String.fromCharCode(65 + oIdx);
                                const isTfng = q.type === 'tfng';
                                const isAns =
                                  showAnswerKey &&
                                  (answerVal.toUpperCase() === letter ||
                                    answerVal.toLowerCase() === opt.toLowerCase());
                                return (
                                  <div
                                    key={oIdx}
                                    className={`rounded-lg border px-3 py-1.5 text-[13px] ${
                                      isAns
                                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-bold'
                                        : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {isTfng ? opt : `${letter}) ${opt}`}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {showAnswerKey && (
                            <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 px-3 py-2 text-[12.5px] space-y-1">
                              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                                To&apos;g&apos;ri javob: {answerVal || 'Kitob asosida'}
                              </div>
                              {q.explanation_uz && (
                                <div className="text-slate-700 dark:text-slate-300">
                                  Izoh: {q.explanation_uz}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Dictation & Vocabulary with Audio Playback */}
              {generatedData.vocab_items?.length > 0 && (
                <div className="space-y-3">
                  <div className="text-[13px] font-bold text-slate-800 dark:text-slate-200">
                    Dictation va faol lug&apos;at ({generatedData.vocab_items.length} ta so&apos;z)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {generatedData.vocab_items.map((item, idx) => {
                      const wordKey = `vocab-${idx}`;
                      const isPlaying = playingWordKey === wordKey;
                      return (
                        <div
                          key={wordKey}
                          className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[14.5px] font-extrabold text-slate-900 dark:text-white">
                                {item.word}
                              </span>
                              {item.ipa && (
                                <span className="text-[12px] text-slate-500 dark:text-slate-400">
                                  {item.ipa}
                                </span>
                              )}
                            </div>
                            {item.translation_uz && (
                              <div className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                                {item.translation_uz}
                              </div>
                            )}
                            {item.example && (
                              <div className="text-[12px] text-slate-600 dark:text-slate-400 leading-snug">
                                {item.example}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handlePlayWordAudio(
                                wordKey,
                                item.dictation_sentence || item.example || item.word
                              )
                            }
                            disabled={Boolean(playingWordKey)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[12px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50 shrink-0 cursor-pointer"
                          >
                            {isPlaying ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Volume2 size={13} />
                            )}
                            <span>Tinglash</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. Speaking Part 1/2/3 Cards */}
              {generatedData.speaking_parts?.length > 0 && (
                <div className="space-y-3">
                  <div className="text-[13px] font-bold text-slate-800 dark:text-slate-200">
                    Speaking mashg&apos;ulotlari
                  </div>
                  <div className="space-y-2.5">
                    {generatedData.speaking_parts.map((sp, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-500/15 px-2.5 py-0.5 text-[11.5px] font-bold text-amber-700 dark:text-amber-300">
                            <Mic size={11} />
                            {sp.part || `Part ${idx + 1}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handlePlayWordAudio(`sp-${idx}`, sp.prompt || sp.topic)}
                            disabled={Boolean(playingWordKey)}
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                          >
                            <Volume2 size={13} />
                            <span>O&apos;qib berish</span>
                          </button>
                        </div>
                        <div className="text-[14px] font-bold text-slate-900 dark:text-white">
                          {sp.prompt || sp.topic}
                        </div>
                        {Array.isArray(sp.bullets) && sp.bullets.length > 0 && (
                          <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-600 dark:text-slate-300">
                            {sp.bullets.map((b, bIdx) => (
                              <li key={bIdx}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Markdown fallback if only prose content was returned */}
              {editedQuestions.length === 0 &&
                !generatedData.lesson_sections?.length &&
                !generatedData.vocab_items?.length &&
                !generatedData.speaking_parts?.length &&
                generatedData.content && (
                  <div className="bis-ai-markdown max-h-[360px] overflow-y-auto pr-1 text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {generatedData.content}
                    </ReactMarkdown>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
