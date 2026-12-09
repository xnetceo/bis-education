import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Copy,
  Check,
  Share2,
  ThumbsUp,
  ThumbsDown,
  MoreVertical,
  Flag,
  X,
  Send,
  Loader2,
  BookOpen,
  GraduationCap,
  ChevronDown,
  Lightbulb,
  FileText,
  Bookmark,
  Wrench,
  BellRing,
} from 'lucide-react';
import { buildLiveThinkingLines, formatThinkingDurationUz } from './aiUxUtils';

export const REPORT_ISSUE_CATEGORIES = [
  "O'zbek tili xato / Tushunarsiz",
  "Ma'lumot noto'g'ri",
  "Juda uzun / Mavzudan tashqari",
  'Boshqa',
];

export function AssistantBadgeIcon({ className = 'w-5 h-5' }) {
  return <GraduationCap className={className} strokeWidth={2.1} aria-hidden="true" />;
}

function normalizeDisplayText(raw) {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, '')
    .replace(/<function=[^>]*>[\s\S]*?(?:<\/function>|$)/gi, '')
    .replace(/<\/?(?:tool_call|function|parameter)[^>]*>/gi, '')
    .replace(/[„“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(
      /\b(?:nvidia|mistralai|deepseek-ai|google|moonshotai|z-ai)\/[a-z0-9._-]+\b/gi,
      'Blue AI'
    )
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function AiThinkingIndicator({
  hasImage = false,
  groupName = '',
  bookTitle = '',
  unitLabel = '',
}) {
  const [elapsedSec, setElapsedSec] = useState(1);
  const [expanded, setExpanded] = useState(false);

  const liveLines = buildLiveThinkingLines({
    hasImage,
    groupName,
    bookTitle,
    unitLabel,
  });

  useEffect(() => {
    setElapsedSec(1);
    const interval = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [hasImage, groupName, bookTitle, unitLabel]);

  const activeIdx = Math.min(liveLines.length - 1, Math.floor((elapsedSec - 1) / 2));
  const currentLine = liveLines[activeIdx] || 'O‘ylamoqda...';
  const visibleTrail = liveLines.slice(0, activeIdx + 1);

  return (
    <div
      className="w-full max-w-2xl select-none"
      role="status"
      aria-live="polite"
      data-testid="ai-thinking-indicator"
    >
      <div
        className={`rounded-xl transition-colors duration-200 ${
          expanded
            ? 'border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#151922]'
            : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          aria-expanded={expanded}
          className="group/think flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-500 dark:bg-indigo-400" />
            </span>
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
              {currentLine}
            </span>
            <span className="text-[12px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
              {elapsedSec}s
            </span>
          </span>
          <ChevronDown
            size={14}
            className={`shrink-0 text-slate-400 dark:text-slate-500 transition-all duration-200 ${
              expanded
                ? 'rotate-180 opacity-100'
                : 'opacity-0 group-hover/think:opacity-100 group-focus-visible/think:opacity-100'
            }`}
          />
        </button>

        {expanded && (
          <div className="border-t border-slate-200/70 dark:border-white/[0.08] px-3.5 py-2.5 space-y-2">
            {visibleTrail.map((line, idx) => {
              const isLatest = idx === visibleTrail.length - 1;
              return (
                <div
                  key={`${idx}-${line}`}
                  className="flex items-start gap-2.5 text-[12.5px] leading-relaxed"
                >
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      isLatest
                        ? 'bg-indigo-500 dark:bg-indigo-400 animate-pulse'
                        : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                  <span
                    className={
                      isLatest
                        ? 'font-medium text-slate-800 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {line}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function AiMessageBlock({
  msg,
  isFresh,
  onFeedback,
  onOpenReport,
}) {
  const cleanFullText = normalizeDisplayText(msg.content);
  const [visibleText, setVisibleText] = useState(isFresh ? '' : cleanFullText);
  const [isRevealing, setIsRevealing] = useState(Boolean(isFresh));

  const [copied, setCopied] = useState(false);
  const [sharedToast, setSharedToast] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [feedbackBoxMode, setFeedbackBoxMode] = useState(null); // null | 'like' | 'dislike'
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackSending, setFeedbackSending] = useState(false);
  const [feedbackSavedNote, setFeedbackSavedNote] = useState(false);
  const [stepsExpanded, setStepsExpanded] = useState(false);

  const moreMenuRef = useRef(null);

  // Smooth word-by-word reveal for newly arriving AI responses
  useEffect(() => {
    if (!isFresh) {
      setVisibleText(cleanFullText);
      setIsRevealing(false);
      return;
    }
    const tokens = cleanFullText.split(/(\s+)/);
    if (tokens.length <= 2) {
      setVisibleText(cleanFullText);
      setIsRevealing(false);
      return;
    }
    let idx = 0;
    const stepSize = tokens.length > 140 ? 4 : 2;
    setVisibleText('');
    setIsRevealing(true);

    const timer = setInterval(() => {
      idx = Math.min(tokens.length, idx + stepSize);
      setVisibleText(tokens.slice(0, idx).join(''));
      if (idx >= tokens.length) {
        clearInterval(timer);
        setIsRevealing(false);
      }
    }, 22);

    return () => clearInterval(timer);
  }, [cleanFullText, isFresh]);

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [moreOpen]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cleanFullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = cleanFullText;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Blue AI javobi',
          text: cleanFullText,
        });
        return;
      } catch {
        // user cancelled or unsupported in iframe -> fall back to copy
      }
    }
    await handleCopy();
    setSharedToast(true);
    setTimeout(() => setSharedToast(false), 2000);
  };

  const handleLikeClick = async () => {
    setFeedbackBoxMode('like');
    setFeedbackSavedNote(false);
    await onFeedback(msg, 'like');
  };

  const handleDislikeClick = async () => {
    setFeedbackBoxMode('dislike');
    setFeedbackSavedNote(false);
    await onFeedback(msg, 'dislike');
  };

  const handleSubmitFeedbackComment = async (e) => {
    e.preventDefault();
    if (feedbackSending || !feedbackBoxMode) return;
    setFeedbackSending(true);
    try {
      await onFeedback(msg, feedbackBoxMode, '', feedbackComment.trim());
      setFeedbackSavedNote(true);
      setFeedbackComment('');
      setTimeout(() => {
        setFeedbackBoxMode(null);
      }, 1400);
    } finally {
      setFeedbackSending(false);
    }
  };

  const activeRating = msg.rating || '';
  const durationVal = msg.durationSec || msg.thinkingSeconds || 0;
  const hasTrace = Array.isArray(msg.thinkingSteps) && msg.thinkingSteps.length > 0;
  const traceSummaryLabel = durationVal
    ? `${formatThinkingDurationUz(durationVal)} · Harakatlar tarixi`
    : 'Harakatlar tarixi';

  const renderStepIcon = (step) => {
    const kind = step?.kind || '';
    if (kind === 'book') return <BookOpen size={13.5} className="mt-0.5 shrink-0 text-slate-400 dark:text-slate-500" />;
    if (kind === 'tool') return <Wrench size={13.5} className="mt-0.5 shrink-0 text-slate-400 dark:text-slate-500" />;
    if (kind === 'memory') return <Bookmark size={13.5} className="mt-0.5 shrink-0 text-slate-400 dark:text-slate-500" />;
    return <FileText size={13.5} className="mt-0.5 shrink-0 text-slate-400 dark:text-slate-500" />;
  };

  return (
    <div className="w-full max-w-3xl" data-testid="ai-response-block">
      {/* Borderless, shadowless, flush AI prose on canvas */}
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-[#1B2130] text-indigo-700 dark:text-indigo-300 border border-indigo-100/80 dark:border-white/[0.08]"
          aria-hidden="true"
        >
          <AssistantBadgeIcon className="w-4 h-4" />
        </span>

        <div className="min-w-0 flex-1">
          {hasTrace && (
            <div className="mb-2.5" data-testid="ai-thinking-trace">
              <div
                className={`rounded-xl transition-all duration-200 ${
                  stepsExpanded
                    ? 'border border-slate-200/85 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#151922]'
                    : 'inline-block max-w-full'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setStepsExpanded((prev) => !prev)}
                  aria-expanded={stepsExpanded}
                  className={`group/think flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100/90 dark:hover:bg-white/[0.05] hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer ${
                    stepsExpanded ? 'w-full' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Lightbulb size={13.5} className="shrink-0 text-slate-400 dark:text-slate-500" />
                    <span className="truncate">{traceSummaryLabel}</span>
                  </span>
                  <ChevronDown
                    size={14}
                    className={`shrink-0 text-slate-400 dark:text-slate-500 transition-all duration-200 ${
                      stepsExpanded
                        ? 'rotate-180 opacity-100'
                        : 'opacity-0 group-hover/think:opacity-100 group-focus-visible/think:opacity-100'
                    }`}
                  />
                </button>

                {stepsExpanded && (
                  <div className="border-t border-slate-200/75 dark:border-white/[0.08] px-3.5 py-3 space-y-2.5">
                    {durationVal > 0 && (
                      <div className="flex items-start gap-2.5 text-[12.5px]">
                        <Lightbulb
                          size={13.5}
                          className="mt-0.5 shrink-0 text-slate-400 dark:text-slate-500"
                        />
                        <div className="font-medium text-slate-700 dark:text-slate-200">
                          {formatThinkingDurationUz(durationVal)}
                        </div>
                      </div>
                    )}
                    {msg.thinkingSteps.map((step, idx) => (
                      <div key={idx} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
                        {renderStepIcon(step)}
                        <div className="min-w-0">
                          <div className="font-medium text-slate-700 dark:text-slate-200">
                            {step.label}
                          </div>
                          {step.detail && (
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                              {step.detail}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="bis-ai-markdown">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                hr: () => null,
                a: ({ node: _node, ...props }) => (
                  <a
                    {...props}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-700 dark:text-blue-400 underline underline-offset-2"
                  />
                ),
              }}
            >
              {visibleText}
            </ReactMarkdown>
          </div>

          {/* Agent Action Confirmation Cards (clean subtle surface, no garish checkmark banners) */}
          {!isRevealing && Array.isArray(msg.actionsExecuted) && msg.actionsExecuted.length > 0 && (
            <div className="mt-3 space-y-2" data-testid="ai-actions-executed">
              {msg.actionsExecuted.map((act, idx) => {
                const title =
                  act?.title ||
                  act?.label ||
                  act?.summary ||
                  act?.action ||
                  'Amal bajarildi';
                const detail =
                  act?.detail ||
                  act?.description ||
                  [act?.studentName || act?.student, act?.groupName || act?.group, act?.status]
                    .filter(Boolean)
                    .join(' · ');
                const failed = act?.ok === false || act?.status === 'failed';
                const receptionCount = Number(act?.receptionNotifiedCount || 0);
                return (
                  <div
                    key={act?.id || idx}
                    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] ${
                      failed
                        ? 'border-rose-500/25 bg-rose-500/[0.06] text-rose-700 dark:text-rose-300'
                        : 'border-slate-200/85 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#151922] text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <Wrench
                      size={14}
                      className={`mt-0.5 shrink-0 ${
                        failed ? 'text-rose-500' : 'text-indigo-600 dark:text-indigo-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-semibold leading-snug">{title}</span>
                        {receptionCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/12 dark:bg-sky-400/15 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                            <BellRing size={11} />
                            <span>Reception xabardor qilindi</span>
                          </span>
                        )}
                      </div>
                      {detail && (
                        <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400 leading-snug">{detail}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Compact NotebookLM-style RAG Source Citations */}
          {!isRevealing && (() => {
            const sourceList =
              Array.isArray(msg.sources) && msg.sources.length > 0
                ? msg.sources
                : Array.isArray(msg.citations)
                  ? msg.citations
                  : [];
            if (sourceList.length === 0) return null;
            return (
            <div
              className="mt-2.5 flex flex-wrap items-center gap-1.5"
              data-testid="ai-rag-sources"
            >
              {sourceList.map((src, idx) => {
                const isObj = src && typeof src === 'object';
                const bookTitle = isObj ? src.bookTitle || src.title || src.book || '' : '';
                const unitText = isObj
                  ? src.unit || (src.unitNumber ? `Unit ${src.unitNumber}` : '')
                  : '';
                const pageText = isObj
                  ? src.page
                    ? `${src.page}-bet`
                    : src.pageRange
                      ? `${src.pageRange}-bet`
                      : ''
                  : '';
                const label = isObj
                  ? [bookTitle, [unitText, pageText].filter(Boolean).join(', ')]
                      .filter(Boolean)
                      .join(' · ') || src.label || 'Kitob manbasi'
                  : String(src);
                return (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-[11.5px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    <BookOpen size={12} className="shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="truncate max-w-[260px]">{label}</span>
                  </span>
                );
              })}
            </div>
            );
          })()}

          {/* Minimalist Flush Action Bar (No border box, quiet icons directly under text) */}
          {!isRevealing && (
            <div className="mt-2 flex items-center gap-0.5 flex-wrap text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Nusxa olish"
                title="Nusxa olish"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100 ${
                  copied ? 'text-emerald-600 dark:text-emerald-400' : ''
                }`}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied && <span>Nusxalandi</span>}
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label="Ulashish"
                title="Ulashish"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100"
              >
                <Share2 size={14} />
                {sharedToast && <span>Ulashish uchun nusxalandi</span>}
              </button>

              <button
                type="button"
                onClick={handleLikeClick}
                aria-label="Yoqdi"
                aria-pressed={activeRating === 'like'}
                title="Yaxshi javob"
                className={`inline-flex items-center justify-center rounded-lg p-1.5 transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] ${
                  activeRating === 'like'
                    ? 'text-blue-700 dark:text-blue-400'
                    : 'hover:text-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <ThumbsUp
                  size={14}
                  fill={activeRating === 'like' ? 'currentColor' : 'none'}
                />
              </button>

              <button
                type="button"
                onClick={handleDislikeClick}
                aria-label="Yoqmadi"
                aria-pressed={activeRating === 'dislike'}
                title="Javob yoqmadi"
                className={`inline-flex items-center justify-center rounded-lg p-1.5 transition hover:bg-slate-200/70 dark:hover:bg-white/[0.08] ${
                  activeRating === 'dislike'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'hover:text-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <ThumbsDown
                  size={14}
                  fill={activeRating === 'dislike' ? 'currentColor' : 'none'}
                />
              </button>

              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((p) => !p)}
                  aria-label="Boshqa amallar"
                  aria-expanded={moreOpen}
                  title="Boshqa amallar"
                  className="inline-flex items-center justify-center rounded-lg p-1.5 transition hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100"
                >
                  <MoreVertical size={14} />
                </button>

                {moreOpen && (
                  <div className="absolute left-0 bottom-8 z-30 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161C2C] p-1 shadow-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenReport(msg);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <Flag size={14} className="text-rose-500" />
                      <span>Muammo haqida xabar berish</span>
                    </button>
                  </div>
                )}
              </div>

              {msg.reported && (
                <span className="ml-1 text-[11.5px] font-medium text-slate-400 dark:text-slate-500">
                  Xabar yuborildi
                </span>
              )}
            </div>
          )}

          {/* Compact inline optional note for both ThumbsUp and ThumbsDown -> saved to ai_feedback_lessons */}
          {feedbackBoxMode && (
            <form
              onSubmit={handleSubmitFeedbackComment}
              data-testid="ai-feedback-comment-form"
              className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50 dark:bg-[#151922] px-2.5 py-1.5"
            >
              <input
                type="text"
                value={feedbackComment}
                onChange={(e) => setFeedbackComment(e.target.value)}
                data-transparent-input="true"
                placeholder={
                  feedbackBoxMode === 'like'
                    ? 'Qaysi jihati foydali bo‘ldi? (ixtiyoriy)'
                    : 'Nima noto‘g‘ri yoki qanday yaxshilash kerak?'
                }
                className="flex-1 bg-transparent text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 !border-0 !outline-none !ring-0"
              />
              {feedbackSavedNote ? (
                <span className="text-[12px] font-medium text-emerald-600 dark:text-emerald-400 px-1 whitespace-nowrap">
                  Fikr saqlandi — keyingi javoblarda inobatga olinadi
                </span>
              ) : (
                <>
                  <button
                    type="submit"
                    disabled={feedbackSending}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-[#252B3B] border border-transparent dark:border-white/[0.1] px-2.5 py-1 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {feedbackSending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                    <span>Saqlash</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedbackBoxMode(null)}
                    aria-label="Izohni yopish"
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X size={14} />
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function AiReportIssueModal({ msg, onClose, onSubmit }) {
  const [category, setCategory] = useState(REPORT_ISSUE_CATEGORIES[0]);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!msg) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(msg, category, comment.trim());
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1650] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Muammo haqida xabar berish"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Flag size={16} className="text-rose-500" />
            <h3 className="text-[15.5px] font-bold text-slate-900 dark:text-white">
              Muammo haqida xabar berish
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-300">
              Muammo turini tanlang
            </div>
            {REPORT_ISSUE_CATEGORIES.map((cat) => (
              <label
                key={cat}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13.5px] font-medium cursor-pointer transition-colors ${
                  category === cat
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-500/15 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                }`}
              >
                <input
                  type="radio"
                  name="ai_issue_category"
                  value={cat}
                  checked={category === cat}
                  onChange={() => setCategory(cat)}
                  className="accent-blue-700"
                />
                <span>{cat}</span>
              </label>
            ))}
          </div>

          <div>
            <label
              htmlFor="aiReportCommentField"
              className="block text-[13px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Qo&apos;shimcha izoh
            </label>
            <textarea
              id="aiReportCommentField"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Qaysi qismida xatolik borligini yozing..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171F2E] px-3 py-2 text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-[13px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {submitting && <Loader2 size={14} className="animate-spin" />}
              <span>Yuborish</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
