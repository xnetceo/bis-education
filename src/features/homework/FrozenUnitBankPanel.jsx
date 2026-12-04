import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Shuffle,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  createHomeworkAssignment,
  fetchBookUnitKits,
  fetchGroupUnitProgress,
  requestTtsAudio,
} from '../../services/nvidiaAiService';
import { normalizeAssignment, shuffleQuestionsForStudent } from './homeworkUtils';
import { getExerciseTypeBadge, stripLeadingOptionPrefix } from './exerciseRenderUtils';

const TIERS = [
  { id: 'standard', label: 'Standart', hint: 'Asosiy mustahkamlash' },
  { id: 'intermediate', label: "O'rtacha", hint: 'Amaliy va grammatik mashqlar' },
  { id: 'ielts_hard', label: 'Chuqurlashtirilgan / IELTS', hint: 'Akademik va murakkab savollar' },
];

// Module-level cache so switching units/tiers takes 0ms and uses 0 AI tokens
const frozenKitsCache = new Map();

function normalizeBankQuestion(q, fallbackId) {
  const rawOpts = Array.isArray(q?.options)
    ? q.options.map(stripLeadingOptionPrefix).filter(Boolean)
    : [];
  const rawAns = String(q?.answer ?? q?.correct_answer ?? '').trim();
  const isSingleLetter = /^[a-d]$/i.test(rawAns);
  return {
    ...q,
    id: q?.id || fallbackId,
    type: q?.type || (rawOpts.length > 0 ? 'mcq' : 'fill_blank'),
    prompt: q?.prompt || q?.question || '',
    options: rawOpts,
    answer: isSingleLetter ? rawAns.toUpperCase() : rawAns,
  };
}

function extractTierQuestions(kit, tierId) {
  const hw = kit?.frozen_homework_json || {};
  const tiers = hw?.tiers && typeof hw.tiers === 'object' ? hw.tiers : null;
  const tierEntry = tiers ? tiers[tierId] : null;
  const tierQuestions = Array.isArray(tierEntry?.questions)
    ? tierEntry.questions
    : Array.isArray(tierEntry)
      ? tierEntry
      : null;
  if (tierQuestions && tierQuestions.length > 0) {
    return tierQuestions.map((q, idx) =>
      normalizeBankQuestion(q, `u${kit.unit_number}-${tierId}-${idx + 1}`)
    );
  }
  if (Array.isArray(hw.questions) && hw.questions.length > 0) {
    return hw.questions.map((q, idx) =>
      normalizeBankQuestion(q, `u${kit.unit_number}-q-${idx + 1}`)
    );
  }
  return [];
}

export default function FrozenUnitBankPanel({
  activeGroup,
  books = [],
  groupStudents = [],
  onAssigned,
  showToast,
}) {
  const [selectedBookId, setSelectedBookId] = useState('');
  const [selectedUnit, setSelectedUnit] = useState(1);
  const [selectedTier, setSelectedTier] = useState('standard');
  const [kits, setKits] = useState([]);
  const [loadingKits, setLoadingKits] = useState(false);

  const [questions, setQuestions] = useState([]);
  const [editingIdx, setEditingIdx] = useState(-1);
  const [showAnswerKey, setShowAnswerKey] = useState(false);
  const [shufflePerStudent, setShufflePerStudent] = useState(true);
  const [previewStudentId, setPreviewStudentId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [playingWord, setPlayingWord] = useState('');
  const [expanded, setExpanded] = useState(true);

  // Sync default book & current unit from active group's progress
  useEffect(() => {
    if (!activeGroup?.id) return;
    let cancelled = false;
    fetchGroupUnitProgress(activeGroup.id)
      .then((prog) => {
        if (cancelled) return;
        const preferredBook =
          books.find((b) => b.id === prog?.book_id) ||
          books.find((b) => b.groupId === activeGroup.id) ||
          books[0] ||
          null;
        if (preferredBook?.id) {
          setSelectedBookId(preferredBook.id);
        }
        if (prog?.current_unit) {
          setSelectedUnit(Math.max(1, Number(prog.current_unit) || 1));
        }
      })
      .catch(() => {
        if (!cancelled && books[0]?.id) {
          setSelectedBookId((prev) => prev || books[0].id);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeGroup?.id, books]);

  // Fallback book selection if books loaded after progress
  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      const groupFirst = books.find((b) => b.groupId === activeGroup?.id) || books[0];
      if (groupFirst?.id) setSelectedBookId(groupFirst.id);
    }
  }, [books, selectedBookId, activeGroup?.id]);

  // Load frozen book_unit_kits ONCE per book (0 AI tokens)
  useEffect(() => {
    if (!selectedBookId) {
      setKits([]);
      return;
    }
    const cached = frozenKitsCache.get(selectedBookId);
    if (Array.isArray(cached) && cached.length > 0) {
      setKits(cached);
      setLoadingKits(false);
      return;
    }
    let cancelled = false;
    setLoadingKits(true);
    fetchBookUnitKits(selectedBookId)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.kits) ? res.kits : [];
        if (list.length > 0) {
          frozenKitsCache.set(selectedBookId, list);
        }
        setKits(list);
      })
      .catch(() => {
        if (!cancelled) setKits([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingKits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBookId]);

  const activeBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) || books[0] || null,
    [books, selectedBookId]
  );

  const activeKit = useMemo(() => {
    if (!Array.isArray(kits) || kits.length === 0) return null;
    return (
      kits.find((k) => Number(k.unit_number) === Number(selectedUnit)) || kits[0] || null
    );
  }, [kits, selectedUnit]);

  // Hydrate editable questions list instantaneously whenever Unit or Tier changes (0ms)
  useEffect(() => {
    setEditingIdx(-1);
    setPreviewStudentId('');
    if (!activeKit) {
      setQuestions([]);
      return;
    }
    setQuestions(extractTierQuestions(activeKit, selectedTier));
  }, [activeKit, selectedTier]);

  const displayedQuestions = useMemo(() => {
    if (!shufflePerStudent || !previewStudentId) return questions;
    return shuffleQuestionsForStudent(
      questions,
      previewStudentId,
      `${selectedBookId}-u${selectedUnit}-${selectedTier}`
    );
  }, [questions, shufflePerStudent, previewStudentId, selectedBookId, selectedUnit, selectedTier]);

  const vocabItems = useMemo(
    () => (Array.isArray(activeKit?.frozen_vocab_json) ? activeKit.frozen_vocab_json : []),
    [activeKit]
  );

  const handleUpdateQuestion = (idx, patch) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const handleUpdateOption = (qIdx, optIdx, val) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = Array.isArray(q.options) ? [...q.options] : ['', '', '', ''];
        nextOpts[optIdx] = val;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleDeleteQuestion = (idx) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(-1);
  };

  const handleAddManualQuestion = () => {
    const nextIdx = questions.length;
    setQuestions((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}`,
        type: 'mcq',
        prompt: '',
        options: ['', '', '', ''],
        answer: 'A',
        explanation_uz: '',
        page_ref: activeKit?.page_range ? `${activeKit.page_range}-bet` : '',
      },
    ]);
    setEditingIdx(nextIdx);
  };

  const handleSpeak = async (word) => {
    const clean = String(word || '').trim();
    if (!clean || playingWord) return;
    setPlayingWord(clean);
    try {
      const tts = await requestTtsAudio(clean);
      if (tts.ok && tts.audioDataUrl) {
        const audio = new Audio(tts.audioDataUrl);
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(resolve);
        });
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'en-US';
        window.speechSynthesis.speak(u);
      }
    } finally {
      setPlayingWord('');
    }
  };

  const handleAssignFrozenBank = async () => {
    if (!activeGroup?.id || assigning) return;
    const validQuestions = questions
      .map((q) => ({
        ...q,
        prompt: String(q.prompt || q.question || '').trim(),
        options: Array.isArray(q.options)
          ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
          : [],
      }))
      .filter((q) => q.prompt.length > 0);

    if (validQuestions.length === 0) {
      showToast("Kamida 1 ta savol kiriting yoki tanlang", 'error');
      return;
    }

    const tierMeta = TIERS.find((t) => t.id === selectedTier) || TIERS[0];
    const unitNum = Number(activeKit?.unit_number || selectedUnit || 1);
    const unitTitle = activeKit?.unit_title || `Unit ${unitNum}`;
    const dueAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

    setAssigning(true);
    try {
      const res = await createHomeworkAssignment({
        groupId: activeGroup.id,
        bookId: activeBook?.id || '',
        bookTitle: activeBook?.title || '',
        unitLabel: `Unit ${unitNum}`,
        pageRange: activeKit?.page_range || '',
        title: `${activeBook?.title || 'Darslik'} · Unit ${unitNum} (${tierMeta.label})`,
        description:
          activeKit?.summary_uz ||
          `${unitTitle} bo'yicha ${tierMeta.label.toLowerCase()} darajadagi uyga vazifa va mashqlar (${validQuestions.length} ta savol).`,
        type: selectedTier === 'ielts_hard' ? 'ielts_test' : 'test',
        dueAt,
        contentJson: {
          source_mode: 'frozen_unit_bank',
          difficulty: selectedTier,
          tier_label: tierMeta.label,
          source_book: activeBook?.title || '',
          unit_or_pages: activeKit?.page_range
            ? `Unit ${unitNum} (${activeKit.page_range}-bet)`
            : `Unit ${unitNum}`,
          unit_title: unitTitle,
          shuffle_per_student: Boolean(shufflePerStudent),
          questions: validQuestions,
          vocab_items: vocabItems,
          target_vocab: vocabItems.map((v) => v?.word).filter(Boolean),
        },
      });
      const created = normalizeAssignment(res?.assignment || res?.data || res);
      onAssigned?.(created);
      showToast(
        `${activeGroup.name} guruhiga ${validQuestions.length} ta savoldan iborat vazifa yuborildi`,
        'success'
      );
    } catch (err) {
      showToast(err?.message || "Vazifani yuborib bo'lmadi", 'error');
    } finally {
      setAssigning(false);
    }
  };

  if (!activeGroup || books.length === 0) return null;

  return (
    <div
      className="card-box p-5 mb-5 space-y-4"
      data-testid="frozen-unit-bank-panel"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
            <Layers size={18} />
          </div>
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
              Tayyor Unit vazifalari banki
            </h3>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
              Darslik, Unit va darajani tanlang — tayyor mashqlar 1 soniyada ochiladi, tahrirlash va
              har bir o&apos;quvchiga aralashtirib berish mumkin
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 transition cursor-pointer"
        >
          {expanded ? 'Yig\'ish' : 'Ochish'}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4">
          {/* Book + Unit + 3-Tier Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="frozen-bank-book"
                className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Darslik
              </label>
              <select
                id="frozen-bank-book"
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13px] font-semibold text-slate-900 dark:text-white outline-none focus:border-indigo-500"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="frozen-bank-unit"
                className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Unit ({kits.length || activeBook?.totalUnits || 1} ta)
              </label>
              <select
                id="frozen-bank-unit"
                value={selectedUnit}
                onChange={(e) => setSelectedUnit(Number(e.target.value) || 1)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13px] font-semibold text-slate-900 dark:text-white outline-none focus:border-indigo-500"
              >
                {(kits.length > 0
                  ? kits
                  : Array.from({ length: Math.max(1, Number(activeBook?.totalUnits) || 1) }, (_, i) => ({
                      unit_number: i + 1,
                      unit_title: `Unit ${i + 1}`,
                    }))
                ).map((k) => {
                  const n = Number(k.unit_number);
                  const titleClean = String(k.unit_title || '')
                    .replace(new RegExp(`^unit\\s*${n}\\s*[:—–-]?\\s*`, 'i'), '')
                    .trim();
                  return (
                    <option key={n} value={n}>
                      Unit {n}
                      {titleClean && titleClean.toLowerCase() !== `unit ${n}`
                        ? `: ${titleClean}`
                        : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <span className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Murakkablik darajasi (3 bosqich)
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900 p-1">
                {TIERS.map((tier) => {
                  const active = selectedTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      data-testid={`frozen-tier-${tier.id}`}
                      onClick={() => setSelectedTier(tier.id)}
                      className={`h-8 rounded-lg px-1.5 text-[11.5px] font-bold transition cursor-pointer truncate ${
                        active
                          ? 'bg-[#3730A3] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                      title={tier.label}
                    >
                      {tier.id === 'ielts_hard' ? 'IELTS / Qiyin' : tier.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Ready Bank Body */}
          {loadingKits ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 flex items-center justify-center gap-2 text-[13px] text-slate-500">
              <Loader2 size={16} className="animate-spin text-indigo-600" />
              <span>Unit banki yuklanmoqda...</span>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Toolbar: Shuffle toggle + Student Shuffle Preview + Answer Key + Manual Add */}
              <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
                <div className="flex items-center flex-wrap gap-3">
                  <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shufflePerStudent}
                      onChange={(e) => {
                        setShufflePerStudent(e.target.checked);
                        if (!e.target.checked) setPreviewStudentId('');
                      }}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <Shuffle size={13} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Har bir o&apos;quvchi uchun aralashtirish</span>
                  </label>

                  {shufflePerStudent && groupStudents.length > 0 && (
                    <select
                      aria-label="O'quvchi variantini ko'rish"
                      value={previewStudentId}
                      onChange={(e) => setPreviewStudentId(e.target.value)}
                      className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-2.5 text-[12px] font-semibold text-slate-700 dark:text-slate-200 outline-none"
                    >
                      <option value="">Asl tartib ({questions.length} savol)</option>
                      {groupStudents.slice(0, 15).map((st) => (
                        <option key={st.id} value={st.id}>
                          Variant: {st.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowAnswerKey((p) => !p)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                  >
                    {showAnswerKey ? <EyeOff size={13} /> : <Eye size={13} />}
                    <span>{showAnswerKey ? 'Kalitni yashirish' : 'Javob kaliti'}</span>
                  </button>

                  <button
                    type="button"
                    id="btnAddManualBankQuestion"
                    onClick={handleAddManualQuestion}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-500/35 bg-indigo-50/80 dark:bg-indigo-500/15 text-[12px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Qo&apos;lda savol qo&apos;shish</span>
                  </button>
                </div>
              </div>

              {/* Questions List */}
              {displayedQuestions.length > 0 ? (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {displayedQuestions.map((q, idx) => {
                    const isEditing = !previewStudentId && editingIdx === idx;
                    const typeBadge = getExerciseTypeBadge(q.type);
                    const cleanOptions = Array.isArray(q.options)
                      ? q.options.map(stripLeadingOptionPrefix).filter(Boolean)
                      : [];
                    return (
                      <div
                        key={q.id || idx}
                        className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1117] p-3.5 space-y-2.5"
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
                                <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                  {q.page_ref || `${q.source_page}-bet`}
                                </span>
                              )}
                            </div>
                            {isEditing ? (
                              <input
                                type="text"
                                value={q.prompt || ''}
                                onChange={(e) =>
                                  handleUpdateQuestion(idx, {
                                    prompt: e.target.value,
                                    question: e.target.value,
                                  })
                                }
                                placeholder="Savol matnini kiriting..."
                                className="w-full h-9 rounded-lg border border-indigo-400 bg-slate-50 dark:bg-slate-900 px-2.5 text-[13px] font-semibold text-slate-900 dark:text-white outline-none"
                              />
                            ) : (
                              <div className="text-[13.5px] font-bold text-slate-900 dark:text-white leading-snug">
                                {idx + 1}. {q.prompt || 'Savol matni kiritilmagan'}
                              </div>
                            )}
                          </div>

                          {!previewStudentId && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditingIdx(isEditing ? -1 : idx)}
                                aria-label={`Savol ${idx + 1} ni tahrirlash`}
                                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {isEditing ? <Check size={14} /> : <Pencil size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteQuestion(idx)}
                                aria-label={`Savol ${idx + 1} ni o'chirish`}
                                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Word bank chips */}
                        {Array.isArray(q.word_bank) && q.word_bank.length > 0 && (
                          <div className="flex items-center flex-wrap gap-1.5 rounded-lg border border-teal-200/70 dark:border-teal-500/25 bg-teal-50/50 dark:bg-teal-500/[0.06] px-2.5 py-1.5">
                            <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300">
                              So&apos;zlar:
                            </span>
                            {q.word_bank.map((w, wi) => (
                              <span
                                key={wi}
                                className="rounded-md border border-teal-300/60 dark:border-teal-500/30 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100"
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
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-1.5 text-[12px]"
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

                        {/* Sentence reorder chips */}
                        {Array.isArray(q.scrambled_words) && q.scrambled_words.length > 0 && (
                          <div className="flex items-center flex-wrap gap-1.5">
                            {q.scrambled_words.map((w, wi) => (
                              <span
                                key={wi}
                                className="rounded-md border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-2 py-0.5 text-[12px] font-semibold text-slate-800 dark:text-slate-100"
                              >
                                {w}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Error correction sentence */}
                        {q.incorrect_sentence && (
                          <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1.5 text-[12.5px] text-rose-800 dark:text-rose-200">
                            Xato gap: <span className="italic font-medium">{q.incorrect_sentence}</span>
                          </div>
                        )}

                        {/* Audio / Dictation sentence */}
                        {q.audio_text && (
                          <div className="flex items-center gap-2 rounded-lg border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/50 dark:bg-emerald-500/[0.06] px-2.5 py-1.5">
                            <button
                              type="button"
                              onClick={() => handleSpeak(q.audio_text)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer"
                            >
                              <Volume2 size={12} />
                              <span>Tinglash</span>
                            </button>
                            <span className="text-[12px] text-slate-600 dark:text-slate-300 truncate">
                              {showAnswerKey ? q.audio_text : 'Audio diktant (tinglash uchun bosing)'}
                            </span>
                          </div>
                        )}

                        {/* MCQ / TFNG options (ZERO A) A) duplication) */}
                        {cleanOptions.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {cleanOptions.map((opt, oIdx) => {
                              const letter = String.fromCharCode(65 + oIdx);
                              const isTfng = q.type === 'tfng';
                              const isCorrect =
                                showAnswerKey &&
                                (String(q.answer || '').trim().toUpperCase() === letter ||
                                  String(q.answer || '').trim().toLowerCase() === opt.toLowerCase());
                              if (isEditing) {
                                return (
                                  <div key={oIdx} className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateQuestion(idx, { answer: letter })}
                                      title="To'g'ri javob sifatida belgilash"
                                      className={`h-8 w-8 shrink-0 rounded-lg text-[12px] font-bold cursor-pointer ${
                                        String(q.answer || '').toUpperCase() === letter
                                          ? 'bg-emerald-600 text-white'
                                          : 'border border-slate-200 dark:border-slate-700 text-slate-500'
                                      }`}
                                    >
                                      {letter}
                                    </button>
                                    <input
                                      type="text"
                                      value={opt}
                                      onChange={(e) =>
                                        handleUpdateOption(idx, oIdx, e.target.value)
                                      }
                                      placeholder={`${letter} varianti`}
                                      className="flex-1 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-[12.5px] text-slate-900 dark:text-white outline-none"
                                    />
                                  </div>
                                );
                              }
                              return (
                                <div
                                  key={oIdx}
                                  className={`rounded-lg border px-3 py-1.5 text-[12.5px] ${
                                    isCorrect
                                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-bold'
                                      : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {isTfng ? opt : `${letter}) ${opt}`}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {showAnswerKey && (
                          <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 px-3 py-1.5 text-[12px] space-y-0.5">
                            <div className="font-bold text-emerald-800 dark:text-emerald-300">
                              Javob: {q.answer || 'Kitob asosida'}
                            </div>
                            {q.explanation_uz && (
                              <div className="text-slate-700 dark:text-slate-300">
                                {q.explanation_uz}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center text-[13px] text-slate-500">
                  Bu Unit uchun savollar topilmadi. Yuqoridagi &quot;Qo&apos;lda savol qo&apos;shish&quot;
                  tugmasi orqali o&apos;zingiz savol kiritishingiz mumkin.
                </div>
              )}

              {/* Dictation & Vocabulary Preview + 1-Click Assign */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                  {vocabItems.length > 0 && (
                    <>
                      <span className="text-[12px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                        Dictation ({vocabItems.length}):
                      </span>
                      {vocabItems.slice(0, 5).map((v, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleSpeak(v.word || String(v))}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                        >
                          <Volume2 size={11} className="text-indigo-600 dark:text-indigo-400" />
                          <span>{v.word || String(v)}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  id="btnAssignFrozenBankHomework"
                  onClick={handleAssignFrozenBank}
                  disabled={assigning || questions.length === 0}
                  className="shrink-0 inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold disabled:opacity-50 transition cursor-pointer shadow-sm"
                >
                  {assigning ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <ClipboardCheck size={15} />
                  )}
                  <span>
                    {assigning
                      ? 'Yuborilmoqda...'
                      : `${activeGroup.name} guruhiga yuborish (${questions.length} savol)`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
