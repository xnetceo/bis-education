import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Eye,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Loader2,
  MonitorPlay,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { createHomeworkAssignment } from '../../services/nvidiaAiService';
import { resolveApiUrl } from '../../shared/utils/apiBase';

const DIFFICULTY_OPTIONS = [
  { id: 'easy', label: 'Oson', tier: 'standard' },
  { id: 'medium', label: "O'rtacha", tier: 'mixed' },
  { id: 'hard', label: 'Qiyin', tier: 'ielts_hard' },
];

const QUESTION_TYPE_LABELS = {
  mcq: 'ABCD test',
  fill_blank: "Bo'sh joy",
  word_bank: "So'z banki",
  error_correction: 'Xato tuzatish',
};

function getAuthHeaders(extra = {}) {
  const token =
    typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

function sanitizeDisplayText(raw) {
  return String(raw || '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/<\/?tool_call>/gi, '')
    .replace(/\[object Object\]/g, '')
    .trim();
}

function getLocalStorageKey(bookId) {
  return `bis_book_page_ai_${String(bookId || 'default').replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function buildPresentationArtifactFromMessage(msg, bookTitle) {
  const pLabel =
    msg.pageEnd && msg.pageEnd > msg.pageStart
      ? `${msg.pageStart}–${msg.pageEnd}-bet`
      : `${msg.pageStart || 1}-bet`;

  const kindMap = {
    explain: { kind: 'explanation', label: 'Dars taxtasi' },
    quiz: { kind: 'exercise', label: 'Sinf testi' },
    warmup_5min: { kind: 'exercise', label: '5 daqiqalik mashq' },
    vocab_list: { kind: 'explanation', label: "So'zlar jadvali" },
    chat: { kind: 'explanation', label: 'Sinf materiali' },
  };
  const meta = kindMap[msg.mode] || kindMap.chat;

  let body = sanitizeDisplayText(msg.presentationContent || msg.content || '');
  if (Array.isArray(msg.questions) && msg.questions.length > 0 && !body.includes('1.')) {
    const renderedQs = msg.questions
      .map((q, idx) => {
        const lines = [`**${idx + 1}.** ${q.prompt}`];
        if (Array.isArray(q.wordBank) && q.wordBank.length > 0) {
          lines.push(`So'z banki: \`${q.wordBank.join(' | ')}\``);
        }
        if (Array.isArray(q.options) && q.options.length > 0) {
          lines.push(q.options.map((o, oi) => `- ${String.fromCharCode(65 + oi)}) ${o}`).join('\n'));
        }
        if (q.erroneousSentence) {
          lines.push(`> *${q.erroneousSentence}*`);
        }
        return lines.join('\n');
      })
      .join('\n\n');
    body = `${body}\n\n${renderedQs}`.trim();
  }

  return {
    id: `pres-${msg.id}`,
    kind: meta.kind,
    kindLabel: meta.label,
    title: msg.presentationTitle || `${bookTitle || 'Darslik'} — ${pLabel}`,
    subtitle: `${bookTitle || 'Kitob'} · ${pLabel}`,
    bookTitle: bookTitle || 'Kitob',
    content: body,
  };
}

function QuizMessageBlock({
  msg,
  material,
  activeGroup,
  onOpenPresentation,
  onHomeworkAssigned,
}) {
  const [showAnswers, setShowAnswers] = useState(false);
  const [sendingHw, setSendingHw] = useState(false);
  const [hwSentState, setHwSentState] = useState('');
  const [hwError, setHwError] = useState('');

  const questions = Array.isArray(msg.questions) ? msg.questions : [];
  const pLabel =
    msg.pageEnd && msg.pageEnd > msg.pageStart
      ? `${msg.pageStart}–${msg.pageEnd}-bet`
      : `${msg.pageStart || 1}-bet`;

  const handleAssignHomework = async () => {
    if (sendingHw || !questions.length) return;
    if (!activeGroup?.id) {
      setHwError("Uyga vazifa yuborish uchun guruh tanlangan bo'lishi kerak.");
      return;
    }
    setSendingHw(true);
    setHwError('');
    try {
      const diffOpt =
        DIFFICULTY_OPTIONS.find((d) => d.id === msg.difficulty) || DIFFICULTY_OPTIONS[1];
      const dueDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const title = `${material?.title || 'Darslik'} (${pLabel}) — ${diffOpt.label} mashqlar`;

      await createHomeworkAssignment({
        groupId: activeGroup.id,
        bookId: material?.id || undefined,
        title,
        instructions: `${material?.title || 'Darslik'} kitobining ${pLabel} mavzusi bo'yicha tuzilgan mashqlarni bajaring.`,
        dueDate,
        difficultyTier: diffOpt.tier,
        category: material?.isLibraryExtra ? 'extra_library' : 'course_lesson',
        pageStart: msg.pageStart || 1,
        pageEnd: msg.pageEnd || msg.pageStart || 1,
        questionsJson: questions,
      });

      setHwSentState(`${activeGroup.name || 'Guruh'}ga uyga vazifa yuborildi`);
      onHomeworkAssigned?.({ groupId: activeGroup.id, title });
    } catch (err) {
      setHwError(err?.message || "Uyga vazifani yuborib bo'lmadi.");
    } finally {
      setSendingHw(false);
    }
  };

  return (
    <div className="space-y-2.5 mt-2">
      <div className="space-y-2">
        {questions.map((q, idx) => (
          <div
            key={q.id || idx}
            className="rounded-lg border border-white/[0.08] bg-[#0F141D] p-2.5 space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-[12.5px] font-semibold text-slate-100 leading-snug">
                {idx + 1}. {q.prompt}
              </div>
              <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                {QUESTION_TYPE_LABELS[q.type] || 'Savol'}
              </span>
            </div>

            {Array.isArray(q.wordBank) && q.wordBank.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {q.wordBank.map((w, wi) => (
                  <span
                    key={wi}
                    className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-indigo-200"
                  >
                    {w}
                  </span>
                ))}
              </div>
            )}

            {q.erroneousSentence && (
              <div className="rounded bg-rose-500/10 px-2 py-1 text-[11.5px] text-rose-200">
                {q.erroneousSentence}
              </div>
            )}

            {Array.isArray(q.options) && q.options.length > 0 && (
              <div className="grid grid-cols-1 gap-1 pt-0.5">
                {q.options.map((opt, oi) => (
                  <div
                    key={oi}
                    className="rounded bg-white/[0.04] px-2 py-1 text-[12px] text-slate-200"
                  >
                    <span className="font-semibold text-indigo-300 mr-1.5">
                      {String.fromCharCode(65 + oi)})
                    </span>
                    <span>{opt}</span>
                  </div>
                ))}
              </div>
            )}

            {showAnswers && (
              <div className="pt-1.5 mt-1 border-t border-white/[0.07] text-[11.5px] space-y-0.5">
                <div className="text-emerald-300 font-semibold">
                  Javob: {q.correctAnswer}
                </div>
                {q.explanationUz && (
                  <div className="text-slate-400 leading-snug">{q.explanationUz}</div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Answer Key Toggle + Actions */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => setShowAnswers((prev) => !prev)}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09] text-[11.5px] font-semibold text-slate-200 cursor-pointer"
        >
          <Eye size={12} />
          <span>{showAnswers ? 'Javob kalitini yashirish' : 'Javob kaliti'}</span>
          {showAnswers ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>

        <button
          type="button"
          onClick={() =>
            onOpenPresentation?.(buildPresentationArtifactFromMessage(msg, material?.title))
          }
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-indigo-600/25 border border-indigo-400/35 hover:bg-indigo-600/40 text-[11.5px] font-semibold text-indigo-100 cursor-pointer"
        >
          <MonitorPlay size={12} />
          <span>Sinfga katta ekranda ko&apos;rsatish</span>
        </button>

        <button
          type="button"
          data-testid="btn-assign-page-quiz-homework"
          disabled={sendingHw || Boolean(hwSentState)}
          onClick={handleAssignHomework}
          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer disabled:opacity-60 ${
            hwSentState
              ? 'bg-emerald-600/25 border border-emerald-400/40 text-emerald-200'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
          }`}
        >
          {sendingHw ? (
            <Loader2 size={12} className="animate-spin" />
          ) : hwSentState ? (
            <CheckCircle2 size={12} />
          ) : (
            <ClipboardList size={12} />
          )}
          <span>{hwSentState ? 'Yuborildi' : 'Guruhga uyga vazifa yuborish'}</span>
        </button>
      </div>

      {hwSentState && (
        <div className="text-[11.5px] text-emerald-300 flex items-center gap-1.5">
          <Check size={12} />
          <span>{hwSentState}</span>
        </div>
      )}
      {hwError && <div className="text-[11.5px] text-rose-300">{hwError}</div>}
    </div>
  );
}

export default function BookAiSidePanel({
  material,
  activeGroup,
  page = 1,
  printedPage = null,
  totalPages = 1,
  pageMode = 'single',
  storagePath = '',
  pageTextHint = '',
  unitContext = null,
  onOpenPresentation,
  onLatestArtifactChange,
  onGenerateVisual,
  visualLoading = false,
  onClose,
  onHomeworkAssigned,
}) {
  const [messages, setMessages] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loadingMode, setLoadingMode] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [difficulty, setDifficulty] = useState('medium');

  // Live open page context + optional page range
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeStart, setRangeStart] = useState(page);
  const [rangeEnd, setRangeEnd] = useState(page);
  const [errorMsg, setErrorMsg] = useState('');

  const messagesEndRef = useRef(null);
  const bookId = String(material?.id || '').trim();

  // Keep page range synchronized automatically whenever user turns pages (unless manual range is active)
  useEffect(() => {
    const safeTotal = Math.max(1, Number(totalPages) || 1);
    const clampedPage = Math.max(1, Math.min(safeTotal, Number(page) || 1));
    if (!rangeMode) {
      setRangeStart(clampedPage);
      setRangeEnd(
        pageMode === 'double' && clampedPage + 1 <= safeTotal ? clampedPage + 1 : clampedPage
      );
    } else {
      setRangeStart((prev) => Math.max(1, Math.min(safeTotal, Number(prev) || clampedPage)));
      setRangeEnd((prev) => Math.max(1, Math.min(safeTotal, Number(prev) || clampedPage)));
    }
  }, [page, totalPages, pageMode, rangeMode]);

  const effectivePageStart = useMemo(() => {
    const safeTotal = Math.max(1, Number(totalPages) || 1);
    const a = Math.max(1, Math.min(safeTotal, Number(rangeStart) || page));
    const b = Math.max(1, Math.min(safeTotal, Number(rangeEnd) || page));
    return rangeMode ? Math.min(a, b) : Math.max(1, Math.min(safeTotal, page));
  }, [rangeMode, rangeStart, rangeEnd, page, totalPages]);

  const effectivePageEnd = useMemo(() => {
    const safeTotal = Math.max(1, Number(totalPages) || 1);
    if (!rangeMode) {
      return pageMode === 'double' && page + 1 <= safeTotal ? page + 1 : effectivePageStart;
    }
    const a = Math.max(1, Math.min(safeTotal, Number(rangeStart) || page));
    const b = Math.max(1, Math.min(safeTotal, Number(rangeEnd) || page));
    return Math.min(Math.max(a, b), Math.min(a, b) + 9);
  }, [rangeMode, rangeStart, rangeEnd, page, pageMode, totalPages, effectivePageStart]);

  // Load persisted per-book per-teacher chat history
  useEffect(() => {
    if (!bookId) {
      setMessages([]);
      return undefined;
    }
    let active = true;
    setErrorMsg('');

    // Fast hydrate from localStorage while fetching server history
    try {
      const cachedRaw = window.localStorage.getItem(getLocalStorageKey(bookId));
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed) && active) {
          setMessages(parsed);
        }
      } else if (active) {
        setMessages([]);
      }
    } catch {
      if (active) setMessages([]);
    }

    setHistoryLoading(true);
    fetch(resolveApiUrl(`/api/books/${encodeURIComponent(bookId)}/page-ai/history`), {
      headers: getAuthHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok || !Array.isArray(data.messages)) return;
        if (data.messages.length > 0) {
          setMessages(data.messages);
          try {
            window.localStorage.setItem(
              getLocalStorageKey(bookId),
              JSON.stringify(data.messages.slice(-40))
            );
          } catch {
            // ignore quota errors
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loadingMode]);

  useEffect(() => {
    if (typeof onLatestArtifactChange !== 'function') return;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.role === 'assistant' && (m.content || (Array.isArray(m.questions) && m.questions.length > 0))) {
        onLatestArtifactChange(buildPresentationArtifactFromMessage(m, material?.title));
        return;
      }
    }
  }, [messages, material?.title, onLatestArtifactChange]);

  const persistLocalHistory = useCallback(
    (nextList) => {
      if (!bookId) return;
      try {
        window.localStorage.setItem(
          getLocalStorageKey(bookId),
          JSON.stringify(nextList.slice(-40))
        );
      } catch {
        // ignore
      }
    },
    [bookId]
  );

  const handleClearHistory = async () => {
    setMessages([]);
    setErrorMsg('');
    if (!bookId) return;
    try {
      window.localStorage.removeItem(getLocalStorageKey(bookId));
    } catch {
      // ignore
    }
    fetch(resolveApiUrl(`/api/books/${encodeURIComponent(bookId)}/page-ai/history`), {
      method: 'DELETE',
      headers: getAuthHeaders(),
    }).catch(() => {});
  };

  const runPageAiAction = async ({ mode = 'chat', customPrompt = '', overrideDifficulty = null }) => {
    if (loadingMode) return;
    const chosenDifficulty = overrideDifficulty || difficulty;
    const promptText = String(customPrompt || (mode === 'chat' ? inputValue : '')).trim();
    if (mode === 'chat' && !promptText) return;

    const pStart = effectivePageStart;
    const pEnd = effectivePageEnd;
    const rangeLabel = pEnd > pStart ? `${pStart}–${pEnd}-bet` : `${pStart}-bet`;

    const actionLabels = {
      explain: `${rangeLabel}ni tushuntirib ber`,
      quiz: `${rangeLabel}dan test tuz (${DIFFICULTY_OPTIONS.find((d) => d.id === chosenDifficulty)?.label || "O'rtacha"})`,
      warmup_5min: `${rangeLabel} uchun 5 daqiqalik sinf mashqi`,
      vocab_list: `${rangeLabel}dagi so'zlar ro'yxati`,
      chat: promptText,
    };

    const optimisticUser = {
      id: `u-${Date.now()}`,
      role: 'user',
      mode,
      pageStart: pStart,
      pageEnd: pEnd,
      content: actionLabels[mode] || promptText,
      createdAt: new Date().toISOString(),
    };

    if (mode === 'chat') setInputValue('');
    setErrorMsg('');
    setLoadingMode(mode);
    setMessages((prev) => {
      const next = [...prev, optimisticUser];
      persistLocalHistory(next);
      return next;
    });

    try {
      const targetBookId = bookId || 'active-book';
      const resp = await fetch(
        resolveApiUrl(`/api/books/${encodeURIComponent(targetBookId)}/page-ai`),
        {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            pageStart: pStart,
            pageEnd: pEnd,
            mode,
            prompt: promptText,
            difficulty: chosenDifficulty,
            groupId: activeGroup?.id || '',
            bookTitle: material?.title || 'Darslik',
            storagePath,
            pageTextHint,
            unitContext: unitContext || undefined,
          }),
        }
      );

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data?.ok === false) {
        throw new Error(data?.error || "Yordamchidan javob olib bo'lmadi.");
      }

      const assistantEntry = {
        id: data?.message?.id || `a-${Date.now()}`,
        role: 'assistant',
        mode: data?.mode || mode,
        pageStart: Number(data?.pageStart) || pStart,
        pageEnd: Number(data?.pageEnd) || pEnd,
        content: sanitizeDisplayText(data?.reply || data?.message?.content || ''),
        presentationContent: sanitizeDisplayText(
          data?.presentationContent || data?.message?.presentationContent || data?.reply || ''
        ),
        presentationTitle:
          data?.presentationTitle ||
          data?.message?.presentationTitle ||
          `${material?.title || 'Darslik'} — ${rangeLabel}`,
        questions: Array.isArray(data?.questions) ? data.questions : [],
        vocabTable: Array.isArray(data?.vocabTable) ? data.vocabTable : [],
        difficulty: chosenDifficulty,
        ocrUsed: Boolean(data?.ocrUsed),
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => {
        const next = [...prev, assistantEntry];
        persistLocalHistory(next);
        return next;
      });
      if (typeof onLatestArtifactChange === 'function') {
        onLatestArtifactChange(
          buildPresentationArtifactFromMessage(assistantEntry, material?.title)
        );
      }
    } catch (err) {
      const msg = err?.message || "So'rovni bajarib bo'lmadi. Qayta urinib ko'ring.";
      setErrorMsg(msg);
      setMessages((prev) => {
        const next = [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            mode: 'chat',
            pageStart: pStart,
            pageEnd: pEnd,
            content: msg,
            createdAt: new Date().toISOString(),
          },
        ];
        persistLocalHistory(next);
        return next;
      });
    } finally {
      setLoadingMode('');
    }
  };

  const contextLabel =
    effectivePageEnd > effectivePageStart
      ? `${effectivePageStart}–${effectivePageEnd}-bet`
      : `${effectivePageStart}-bet`;

  return (
    <aside
      data-testid="book-ai-side-panel"
      className="fixed inset-0 z-50 w-full md:static md:z-auto md:w-[380px] lg:w-[400px] shrink-0 border-l border-white/[0.08] bg-[#141923] flex flex-col min-h-0 select-text"
    >
      {/* Clean Header */}
      <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-indigo-500/20 border border-indigo-400/25 flex items-center justify-center text-indigo-300 shrink-0">
            <GraduationCap size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold text-white truncate">Kitob yordamchisi</div>
            <div className="text-[11.5px] text-slate-400 truncate">
              {material?.title || 'Darslik'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              title="Suhbat tarixini tozalash"
              aria-label="Suhbat tarixini tozalash"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-rose-300 cursor-pointer"
            >
              <Trash2 size={13.5} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Yordamchi panelini yopish"
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Live Context Bar: Ochiq: X-bet + Optional Range Toggle */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.08] bg-[#10151E] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div
            data-testid="book-ai-live-page-context"
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-indigo-200 tabular-nums"
          >
            <BookOpen size={13} className="text-indigo-400 shrink-0" />
            <span>
              {rangeMode
                ? `Oraliq: ${effectivePageStart} — ${effectivePageEnd}-bet`
                : printedPage && printedPage !== page
                  ? `Bosma: ${printedPage}-bet (PDF ${contextLabel})`
                  : `Ochiq: ${contextLabel}`}
            </span>
          </div>

          <button
            type="button"
            data-testid="btn-toggle-page-range"
            onClick={() => {
              setRangeMode((prev) => {
                const next = !prev;
                if (next) {
                  setRangeStart(page);
                  setRangeEnd(Math.min(Math.max(1, totalPages), page + 1));
                }
                return next;
              });
            }}
            className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-semibold transition cursor-pointer ${
              rangeMode
                ? 'bg-indigo-600 text-white'
                : 'border border-white/[0.12] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            <Layers size={11} />
            <span>{rangeMode ? 'Joriy betga qaytish' : 'Oraliq tanlash'}</span>
          </button>
        </div>

        {rangeMode && (
          <div className="flex items-center gap-2 text-[11.5px] text-slate-300">
            <span className="text-slate-400">Oraliq:</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, totalPages)}
              value={rangeStart}
              onChange={(e) => setRangeStart(Math.max(1, parseInt(e.target.value, 10) || 1))}
              aria-label="Boshlanish beti"
              className="w-14 h-7 rounded-md border border-white/[0.14] bg-[#0B0F17] px-2 text-center text-[12px] font-semibold text-white outline-none focus:border-indigo-400 tabular-nums"
            />
            <span className="text-slate-500">—</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, totalPages)}
              value={rangeEnd}
              onChange={(e) => setRangeEnd(Math.max(1, parseInt(e.target.value, 10) || 1))}
              aria-label="Tugash beti"
              className="w-14 h-7 rounded-md border border-white/[0.14] bg-[#0B0F17] px-2 text-center text-[12px] font-semibold text-white outline-none focus:border-indigo-400 tabular-nums"
            />
            <span className="text-slate-400">-bet (maks. 10 bet)</span>
          </div>
        )}

        {unitContext?.unitTitle && (
          <div
            data-testid="book-ai-unit-context-strip"
            className="rounded-lg border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] leading-snug space-y-0.5"
          >
            <div className="font-semibold text-indigo-100 truncate">
              {unitContext.unitTitle}
              {unitContext.printedPageStart
                ? ` · ${unitContext.printedPageStart}${
                    unitContext.printedPageEnd &&
                    unitContext.printedPageEnd !== unitContext.printedPageStart
                      ? `–${unitContext.printedPageEnd}`
                      : ''
                  }-bet`
                : ''}
            </div>
            {unitContext.homeworkText && (
              <div className="text-slate-300 line-clamp-2">
                Uyga vazifa: {unitContext.homeworkText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Chat Messages Area */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 min-h-0">
        {historyLoading && messages.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[12.5px] text-slate-400">
            <Loader2 size={15} className="animate-spin text-indigo-400" />
            <span>Suhbat yuklanmoqda...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-4 space-y-2 text-[12.5px] text-slate-300 leading-relaxed">
            <p className="font-semibold text-white">
              Hozirgi ochiq sahifa ({contextLabel}) tahlilga tayyor.
            </p>
            <p className="text-slate-400">
              Pastdagi tezkor tugmalardan birini tanlang yoki shu bet bo&apos;yicha istalgan
              savolingizni yozing. Sahifani almashtirganingizda kontekst avtomatik yangilanadi.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const pTag =
              msg.pageEnd && msg.pageEnd > msg.pageStart
                ? `${msg.pageStart}–${msg.pageEnd}-bet`
                : `${msg.pageStart || page}-bet`;
            const hasQuiz = Array.isArray(msg.questions) && msg.questions.length > 0;

            return (
              <div
                key={msg.id}
                data-testid={msg.role === 'assistant' ? 'book-ai-assistant-msg' : 'book-ai-user-msg'}
                className={`rounded-xl px-3.5 py-2.5 text-[12.8px] leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-indigo-600 text-white ml-8'
                    : 'bg-white/[0.04] border border-white/[0.08] text-slate-100'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="space-y-0.5">
                    <div>{msg.content}</div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-400 font-medium tabular-nums">
                      <span>{pTag}</span>
                      {msg.ocrUsed && <span>Skaner matni o&apos;qildi</span>}
                    </div>

                    {msg.content && (
                      <div className="prose prose-invert prose-sm max-w-none prose-p:my-1.5 prose-headings:my-2 prose-table:text-[11.5px] prose-th:bg-white/[0.06] prose-th:px-2 prose-th:py-1 prose-td:px-2 prose-td:py-1">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    )}

                    {hasQuiz ? (
                      <QuizMessageBlock
                        msg={msg}
                        material={material}
                        activeGroup={activeGroup}
                        onOpenPresentation={onOpenPresentation}
                        onHomeworkAssigned={onHomeworkAssigned}
                      />
                    ) : (
                      msg.content &&
                      msg.content.length >= 60 && (
                        <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPresentation?.(
                                buildPresentationArtifactFromMessage(msg, material?.title)
                              )
                            }
                            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-indigo-600/25 border border-indigo-400/35 hover:bg-indigo-600/40 text-[11.5px] font-semibold text-indigo-100 cursor-pointer"
                          >
                            <MonitorPlay size={12} />
                            <span>Sinfga katta ekranda ko&apos;rsatish</span>
                          </button>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {loadingMode && (
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-[12px] text-slate-300">
            <Loader2 size={14} className="animate-spin text-indigo-400 shrink-0" />
            <span>
              {loadingMode === 'quiz'
                ? `${contextLabel} asosida mashqlar tuzilmoqda...`
                : loadingMode === 'explain'
                  ? `${contextLabel} qoidasi va misollari tayyorlanmoqda...`
                  : loadingMode === 'vocab_list'
                    ? `${contextLabel}dagi so'zlar ajratilmoqda...`
                    : loadingMode === 'warmup_5min'
                      ? `${contextLabel} bo'yicha 5 daqiqalik mashq tayyorlanmoqda...`
                      : `${contextLabel} o'rganilmoqda...`}
            </span>
          </div>
        )}

        {errorMsg && !loadingMode && (
          <div className="text-[11.5px] text-rose-300 px-1">{errorMsg}</div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 4 One-Click Teacher Action Buttons + Difficulty Selector (Directly Above Input) */}
      <div className="px-3 pt-2.5 pb-2 border-t border-white/[0.08] bg-[#10151E] space-y-2 shrink-0">
        {/* Quiz Difficulty Segmented Row */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-400">Test darajasi:</span>
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0F17] p-0.5">
            {DIFFICULTY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDifficulty(opt.id)}
                className={`h-6 px-2 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                  difficulty === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4 Core One-Click Action Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="btn-page-ai-explain"
            disabled={Boolean(loadingMode)}
            onClick={() => runPageAiAction({ mode: 'explain' })}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-indigo-600/25 hover:border-indigo-400/40 text-[12px] font-semibold text-slate-100 disabled:opacity-45 transition cursor-pointer"
          >
            <BookOpen size={13} className="text-indigo-300 shrink-0" />
            <span className="truncate">Tushuntirib ber</span>
          </button>

          <button
            type="button"
            data-testid="btn-page-ai-quiz"
            disabled={Boolean(loadingMode)}
            onClick={() => runPageAiAction({ mode: 'quiz' })}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-emerald-600/25 hover:border-emerald-400/40 text-[12px] font-semibold text-slate-100 disabled:opacity-45 transition cursor-pointer"
          >
            <ListChecks size={13} className="text-emerald-300 shrink-0" />
            <span className="truncate">Shu betdan test tuz</span>
          </button>

          <button
            type="button"
            data-testid="btn-page-ai-warmup"
            disabled={Boolean(loadingMode)}
            onClick={() => runPageAiAction({ mode: 'warmup_5min' })}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-amber-500/20 hover:border-amber-400/40 text-[12px] font-semibold text-slate-100 disabled:opacity-45 transition cursor-pointer"
          >
            <Clock size={13} className="text-amber-300 shrink-0" />
            <span className="truncate">5 daq sinf mashqi</span>
          </button>

          <button
            type="button"
            data-testid="btn-page-ai-vocab"
            disabled={Boolean(loadingMode)}
            onClick={() => runPageAiAction({ mode: 'vocab_list' })}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-sky-500/20 hover:border-sky-400/40 text-[12px] font-semibold text-slate-100 disabled:opacity-45 transition cursor-pointer"
          >
            <GraduationCap size={13} className="text-sky-300 shrink-0" />
            <span className="truncate">So&apos;zlar ro&apos;yxati</span>
          </button>
        </div>

        {/* Optional Single-Click Visual Diagram Button */}
        {typeof onGenerateVisual === 'function' && (
          <button
            type="button"
            disabled={visualLoading || Boolean(loadingMode)}
            onClick={() =>
              onGenerateVisual(`${material?.title || 'Dars mavzusi'} (${contextLabel})`, 'diagram')
            }
            className="w-full inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-lg border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.07] text-[11.5px] font-medium text-slate-300 disabled:opacity-45 transition cursor-pointer"
          >
            {visualLoading ? (
              <Loader2 size={12} className="animate-spin text-indigo-400" />
            ) : (
              <ImageIcon size={12} className="text-slate-400" />
            )}
            <span>Shu bet bo&apos;yicha sinf sxemasini chizish</span>
          </button>
        )}

        {/* Free-Form Question Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPageAiAction({ mode: 'chat' });
          }}
          className="flex items-center gap-2 pt-0.5"
        >
          <input
            type="text"
            data-testid="book-ai-chat-input"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={`${contextLabel} bo'yicha savol yozing...`}
            disabled={Boolean(loadingMode)}
            className="flex-1 h-9 rounded-lg border border-white/[0.12] bg-[#0B0F17] px-3 text-[12.8px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            data-testid="book-ai-chat-send"
            disabled={Boolean(loadingMode) || !inputValue.trim()}
            aria-label="Yuborish"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send size={14} />
          </button>
        </form>
      </div>
    </aside>
  );
}
