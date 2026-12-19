import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  Compass,
  ShieldAlert,
  ClipboardCheck,
  MessageSquare,
  ArrowUpRight,
  ShieldCheck,
  Pencil,
  RotateCcw,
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
  prompt = '',
  detectedMode = 'chat',
  detectedIntent = '',
  modeLabel = '',
  hasImage = false,
  groupName = '',
  bookTitle = '',
  unitLabel = '',
}) {
  const [elapsedSec, setElapsedSec] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const [typedWordCount, setTypedWordCount] = useState(1);

  const liveLines = buildLiveThinkingLines({
    prompt,
    detectedMode,
    detectedIntent,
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
  }, [prompt, detectedMode, detectedIntent, hasImage, groupName, bookTitle, unitLabel]);

  const activeIdx = Math.min(liveLines.length - 1, Math.floor((elapsedSec - 1) / 2));
  const currentLine = liveLines[activeIdx] || 'O‘ylamoqda...';
  const visibleTrail = liveLines.slice(0, activeIdx + 1);
  const words = currentLine.split(/\s+/).filter(Boolean);

  // Word-by-word Gemini-style reveal of the active thinking line
  useEffect(() => {
    setTypedWordCount(1);
    if (words.length <= 1) return;
    const timer = setInterval(() => {
      setTypedWordCount((prev) => {
        if (prev >= words.length) {
          clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, 110);
    return () => clearInterval(timer);
  }, [currentLine, words.length]);

  const displayedThinkingText = words.slice(0, Math.max(1, typedWordCount)).join(' ');
  void modeLabel;

  return (
    <div
      className="w-full max-w-3xl select-none"
      role="status"
      aria-live="polite"
      data-testid="ai-thinking-indicator"
    >
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-[#1B2130] text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-white/[0.08]"
          aria-hidden="true"
        >
          <Loader2 size={14} className="animate-spin" />
        </span>

        <div className="min-w-0 flex-1 pt-0.5">
          <button
            type="button"
            onClick={() => setExpanded((p) => !p)}
            aria-expanded={expanded}
            className="group/think inline-flex max-w-full items-center gap-1.5 rounded-lg py-0.5 text-left text-[13.5px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span className="font-medium leading-snug">{displayedThinkingText}</span>
            <ChevronDown
              size={14}
              data-testid="ai-thinking-chevron"
              className={`shrink-0 text-slate-500 dark:text-slate-400 transition-all duration-150 ${
                expanded
                  ? 'opacity-100 rotate-180'
                  : 'opacity-0 group-hover/think:opacity-100 focus-visible:opacity-100'
              }`}
            />
          </button>

          {expanded && (
            <div className="mt-1.5 pl-3 border-l-2 border-slate-200 dark:border-white/[0.1] space-y-1.5">
              {visibleTrail.map((line, idx) => {
                const isLatest = idx === visibleTrail.length - 1;
                return (
                  <div
                    key={`${idx}-${line}`}
                    className={`text-[12.5px] leading-snug ${
                      isLatest
                        ? 'font-medium text-slate-800 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {line}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function UserMessageBlock({
  msg,
  disabled = false,
  onEditSubmit,
  onResend,
}) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content || '');
  const [ctxMenu, setCtxMenu] = useState(null); // { x, y } | null
  const editAreaRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!editing) {
      setDraft(msg.content || '');
    } else {
      requestAnimationFrame(() => {
        if (editAreaRef.current) {
          editAreaRef.current.focus();
          const len = editAreaRef.current.value.length;
          editAreaRef.current.setSelectionRange(len, len);
        }
      });
    }
  }, [editing, msg.content]);

  useEffect(() => {
    if (!ctxMenu) return;
    const handleClose = (e) => {
      if (menuRef.current && menuRef.current.contains(e.target)) return;
      setCtxMenu(null);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('mousedown', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKey);
    };
  }, [ctxMenu]);

  const openMenuAt = (clientX, clientY) => {
    const menuW = 176;
    const menuH = 132;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const x = Math.max(12, Math.min(clientX, vw - menuW - 12));
    const y = Math.max(12, Math.min(clientY, vh - menuH - 12));
    setCtxMenu({ x, y });
  };

  const handleCopyUser = async () => {
    const text = String(msg.content || '');
    setCtxMenu(null);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const handleSaveEdit = () => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    setEditing(false);
    if (typeof onEditSubmit === 'function') {
      onEditSubmit(msg.id, trimmed);
    }
  };

  if (editing) {
    return (
      <div className="flex flex-col items-end w-full" data-testid="user-message-bubble">
        <div className="w-full max-w-[92%] rounded-2xl border border-indigo-300 dark:border-indigo-400/50 bg-slate-50 dark:bg-[#141822] p-3 space-y-2.5">
          <textarea
            ref={editAreaRef}
            data-testid="user-edit-textarea"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditing(false);
                setDraft(msg.content || '');
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSaveEdit();
              }
            }}
            className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0E1116] px-3 py-2 text-[14px] leading-relaxed text-slate-900 dark:text-white outline-none focus:border-[#4F46E5] dark:focus:border-[#5E6AD2]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setDraft(msg.content || '');
              }}
              className="rounded-full border border-slate-200 dark:border-white/[0.12] px-3 py-1.5 text-[12px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="button"
              data-testid="btn-user-edit-save"
              disabled={disabled || !draft.trim()}
              onClick={handleSaveEdit}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#4F46E5] dark:bg-[#5E6AD2] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#4338CA] dark:hover:bg-[#6B77DF] disabled:opacity-50 cursor-pointer"
            >
              <Send size={12} />
              <span>Saqlash va yuborish</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col items-end gap-1.5" data-testid="user-message-bubble">
      <div
        data-testid="user-msg-bubble"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openMenuAt(e.clientX, e.clientY);
        }}
        onClick={(e) => {
          const sel = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
          if (sel) return;
          if (ctxMenu) {
            setCtxMenu(null);
            return;
          }
          openMenuAt(e.clientX, e.clientY);
        }}
        title="Amallar uchun bosing yoki o‘ng tugmani bosing"
        className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#4F46E5] dark:bg-[#5E6AD2] px-4 py-2.5 text-[14.5px] leading-[1.55] text-white whitespace-pre-line cursor-pointer select-text"
      >
        {msg.imageDataUrl && (
          <img
            src={msg.imageDataUrl}
            alt="Yuklangan rasm"
            className="mb-2 max-h-48 rounded-xl object-cover"
          />
        )}
        <div>{msg.content}</div>
      </div>

      {copied && (
        <span className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400 pr-1">
          Nusxalandi
        </span>
      )}

      {/* Direct retry button appears ONLY when this message failed */}
      {msg.failed && typeof onResend === 'function' && (
        <button
          type="button"
          data-testid="btn-user-retry-failed"
          disabled={disabled}
          onClick={() => onResend(msg.id)}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3 py-1 text-[12px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-40 transition-colors cursor-pointer"
        >
          <RotateCcw size={12.5} />
          <span>Qaytadan</span>
        </button>
      )}

      {/* Right-click / tap context menu rendered via portal for Copy, Edit, Resend */}
      {ctxMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid="user-msg-context-menu"
            style={{ position: 'fixed', left: ctxMenu.x, top: ctxMenu.y, zIndex: 2500 }}
            className="w-44 rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#171B26] p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
          >
            <button
              type="button"
              role="menuitem"
              data-testid="btn-user-copy"
              onClick={handleCopyUser}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Copy size={14} />
              <span>Nusxa</span>
            </button>

            {typeof onEditSubmit === 'function' && (
              <button
                type="button"
                role="menuitem"
                data-testid="btn-user-edit"
                disabled={disabled}
                onClick={() => {
                  setCtxMenu(null);
                  setEditing(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Pencil size={14} />
                <span>Tahrirlash</span>
              </button>
            )}

            {typeof onResend === 'function' && (
              <button
                type="button"
                role="menuitem"
                data-testid="btn-user-resend"
                disabled={disabled}
                onClick={() => {
                  setCtxMenu(null);
                  onResend(msg.id);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Qayta</span>
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

export function AiMessageBlock({
  msg,
  isFresh,
  onFeedback,
  onOpenReport,
  onConfirmApproval,
  onCancelApproval,
  onSelectFollowUp,
  onRegenerate,
  showFollowUps = false,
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
    const stepSize = tokens.length > 100 ? 6 : 4;
    setVisibleText('');
    setIsRevealing(true);

    const timer = setInterval(() => {
      idx = Math.min(tokens.length, idx + stepSize);
      setVisibleText(tokens.slice(0, idx).join(''));
      if (idx >= tokens.length) {
        clearInterval(timer);
        setIsRevealing(false);
      }
    }, 14);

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
  void formatThinkingDurationUz;
  void stepsExpanded;
  void setStepsExpanded;

  return (
    <div className="w-full max-w-3xl" data-testid="ai-response-block">
      {/* Borderless, shadowless, flush AI prose on canvas */}
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-[#1B2130] text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-white/[0.08]"
          aria-hidden="true"
        >
          <AssistantBadgeIcon className="w-4 h-4" />
        </span>

        <div className="min-w-0 flex-1">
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
                const toolName = String(act?.tool || '');
                const iconClass = `mt-0.5 shrink-0 ${
                  failed ? 'text-rose-500' : 'text-indigo-600 dark:text-indigo-400'
                }`;
                const renderActionIcon = () => {
                  if (toolName === 'navigate_workspace') return <Compass size={14} className={iconClass} />;
                  if (toolName === 'analyze_group_risks_and_debtors') return <ShieldAlert size={14} className={iconClass} />;
                  if (toolName === 'create_homework_assignment_draft') return <ClipboardCheck size={14} className={iconClass} />;
                  if (toolName === 'open_messenger_chat' || toolName === 'send_message_to_chat' || toolName === 'inspect_student_absence_context') {
                    return <MessageSquare size={14} className={iconClass} />;
                  }
                  if (toolName === 'open_book_in_reader' || toolName === 'search_all_books_rag') {
                    return <BookOpen size={14} className={iconClass} />;
                  }
                  if (toolName === 'escalate_to_ceo') return <BellRing size={14} className={iconClass} />;
                  return <Wrench size={14} className={iconClass} />;
                };
                return (
                  <div
                    key={act?.id || idx}
                    className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-[13px] ${
                      failed
                        ? 'border-rose-500/25 bg-rose-500/[0.06] text-rose-700 dark:text-rose-300'
                        : 'border-slate-200/85 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#151922] text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {renderActionIcon()}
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

          {/* Interactive Human-in-the-Loop Pending Approval Cards */}
          {!isRevealing && Array.isArray(msg.pendingApprovals) && msg.pendingApprovals.length > 0 && (
            <div className="mt-3 space-y-2.5" data-testid="ai-pending-approvals">
              {msg.pendingApprovals.map((appr) => {
                const st = appr.status || 'pending'; // 'pending' | 'executing' | 'approved' | 'cancelled' | 'error'
                return (
                  <div
                    key={appr.id}
                    className="rounded-2xl border border-amber-300/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/[0.08] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck size={16} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
                          {appr.title}
                        </div>
                        {appr.detail && (
                          <div className="text-[12px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {appr.detail}
                          </div>
                        )}
                      </div>
                    </div>

                    {appr.previewText && (
                      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#111520] px-3 py-2 text-[12.5px] leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                        {appr.previewText}
                      </div>
                    )}

                    {st === 'approved' ? (
                      <div className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <Check size={14} />
                        <span>{appr.resultSummary || 'Tasdiqlandi va bajarildi'}</span>
                      </div>
                    ) : st === 'cancelled' ? (
                      <div className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400">
                        Bekor qilindi
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {st === 'error' && appr.errorText && (
                          <div className="text-[12px] font-medium text-rose-600 dark:text-rose-400">
                            {appr.errorText}
                          </div>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={st === 'executing'}
                            onClick={() => onConfirmApproval && onConfirmApproval(msg.id, appr)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#4F46E5] dark:bg-[#5E6AD2] px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[#4338CA] dark:hover:bg-[#6B77DF] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            {st === 'executing' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Check size={13} />
                            )}
                            <span>Tasdiqlash va yuborish</span>
                          </button>
                          <button
                            type="button"
                            disabled={st === 'executing'}
                            onClick={() => onCancelApproval && onCancelApproval(msg.id, appr.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-white/15 bg-white dark:bg-transparent px-3 py-1.5 text-[12.5px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <span>Bekor qilish</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Contextual Multi-Step Next Actions */}
          {!isRevealing &&
            showFollowUps &&
            typeof onSelectFollowUp === 'function' &&
            Array.isArray(msg.suggestedFollowUps) &&
            msg.suggestedFollowUps.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5" data-testid="ai-followup-actions">
                {msg.suggestedFollowUps.map((promptText, idx) => (
                  <button
                    key={`${idx}-${promptText}`}
                    type="button"
                    onClick={() => onSelectFollowUp(promptText)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50/90 dark:bg-[#151922] px-3 py-1.5 text-[12px] font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 dark:hover:border-indigo-400/50 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                  >
                    <span>{promptText}</span>
                    <ArrowUpRight size={12} className="shrink-0 opacity-70" />
                  </button>
                ))}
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
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[12px] font-medium transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer ${
                  copied ? 'text-emerald-600 dark:text-emerald-400' : ''
                }`}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied && <span>Nusxalandi</span>}
              </button>

              {typeof onRegenerate === 'function' && (
                <button
                  type="button"
                  data-testid="btn-ai-regenerate"
                  onClick={() => onRegenerate(msg)}
                  aria-label="Qayta javob berish"
                  title="Qayta javob berish"
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[12px] font-medium transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
                >
                  <RotateCcw size={13.5} />
                  <span>Qaytadan</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleShare}
                aria-label="Ulashish"
                title="Ulashish"
                className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[12px] font-medium transition-colors hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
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

  useEffect(() => {
    setCategory(REPORT_ISSUE_CATEGORIES[0]);
    setComment('');
  }, [msg?.id]);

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
