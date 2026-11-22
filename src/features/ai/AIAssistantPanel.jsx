import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import {
  X,
  Send,
  History,
  SquarePen,
  Trash2,
  Loader2,
  ArrowLeft,
  MoreVertical,
  Pin,
  Pencil,
  MailOpen,
  Filter,
  Check,
} from 'lucide-react';
import {
  askNvidiaAI,
  fetchAIConversations,
  renameAIConversation,
  deleteAIConversation,
} from '../../services/nvidiaAiService';

const QUICK_SUGGESTIONS = [
  "Oxirgi chat xabarlarida muhim nima yozildi?",
  "O'quvchilarning test natijalari va xatolarini tahlil qil",
  "Pre-Intermediate darsi uchun reja va mashqlar tuz",
];

const PINNED_STORAGE_KEY = 'bis_ai_pinned_convs_v1';
const UNREAD_STORAGE_KEY = 'bis_ai_unread_convs_v1';

function loadIdSet(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveIdSet(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function FourPointSparkle({ className = 'w-6 h-6', stroke = false }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
      <path
        d="M15 4C15.7 10.7 18.8 13.8 25.5 14.5C18.8 15.2 15.7 18.3 15 25C14.3 18.3 11.2 15.2 4.5 14.5C11.2 13.8 14.3 10.7 15 4Z"
        fill={stroke ? 'none' : 'currentColor'}
        stroke={stroke ? 'currentColor' : 'none'}
        strokeWidth={stroke ? '1.8' : undefined}
        strokeLinejoin="round"
      />
      <path
        d="M26.5 19.5C26.9 22.7 28.4 24.2 31.6 24.6C28.4 25 26.9 26.5 26.5 29.7C26.1 26.5 24.6 25 21.4 24.6C24.6 24.2 26.1 22.7 26.5 19.5Z"
        fill={stroke ? 'none' : 'currentColor'}
        stroke={stroke ? 'currentColor' : 'none'}
        strokeWidth={stroke ? '1.6' : undefined}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function AIAssistantPanel({ hideFloatingTrigger = false }) {
  const { aiModalOpen, setAiModalOpen } = usePlatform();

  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('all'); // 'all' | 'pinned' | 'unread'
  const [pinnedIds, setPinnedIds] = useState(() => loadIdSet(PINNED_STORAGE_KEY));
  const [unreadIds, setUnreadIds] = useState(() => loadIdSet(UNREAD_STORAGE_KEY));
  const [menuConvId, setMenuConvId] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await fetchAIConversations();
      setConversations(Array.isArray(list) ? list : []);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (aiModalOpen) {
      loadHistory();
      setTimeout(() => inputRef.current?.focus(), 80);
    } else {
      setMenuConvId(null);
      setRenamingId(null);
    }
  }, [aiModalOpen, loadHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  useEffect(() => {
    if (!aiModalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (menuConvId) {
          setMenuConvId(null);
        } else if (renamingId) {
          setRenamingId(null);
        } else if (historyOpen) {
          setHistoryOpen(false);
        } else {
          setAiModalOpen(false);
        }
      }
    };
    const onDocClick = () => setMenuConvId(null);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onDocClick);
    };
  }, [aiModalOpen, setAiModalOpen, menuConvId, renamingId, historyOpen]);

  const sortedFilteredConversations = useMemo(() => {
    const list = Array.isArray(conversations) ? [...conversations] : [];
    const filtered = list.filter((c) => {
      if (historyFilter === 'pinned') return pinnedIds.includes(c.id);
      if (historyFilter === 'unread') return unreadIds.includes(c.id);
      return true;
    });
    filtered.sort((a, b) => {
      const aPin = pinnedIds.includes(a.id) ? 1 : 0;
      const bPin = pinnedIds.includes(b.id) ? 1 : 0;
      return bPin - aPin;
    });
    return filtered;
  }, [conversations, historyFilter, pinnedIds, unreadIds]);

  const handleStartNewChat = () => {
    setConversationId('');
    setMessages([]);
    setInput('');
    setErrorBanner('');
    setHistoryOpen(false);
    setMenuConvId(null);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleSelectConversation = (conv) => {
    if (!conv) return;
    setConversationId(conv.id || '');
    const loadedMsgs = Array.isArray(conv.messages)
      ? conv.messages.map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content || '',
        }))
      : [];
    setMessages(loadedMsgs);
    setErrorBanner('');
    setHistoryOpen(false);
    setMenuConvId(null);
    if (unreadIds.includes(conv.id)) {
      const next = unreadIds.filter((id) => id !== conv.id);
      setUnreadIds(next);
      saveIdSet(UNREAD_STORAGE_KEY, next);
    }
  };

  const handleTogglePin = (e, id) => {
    e.stopPropagation();
    const next = pinnedIds.includes(id)
      ? pinnedIds.filter((x) => x !== id)
      : [id, ...pinnedIds];
    setPinnedIds(next);
    saveIdSet(PINNED_STORAGE_KEY, next);
    setMenuConvId(null);
  };

  const handleToggleUnread = (e, id) => {
    e.stopPropagation();
    const next = unreadIds.includes(id)
      ? unreadIds.filter((x) => x !== id)
      : [id, ...unreadIds];
    setUnreadIds(next);
    saveIdSet(UNREAD_STORAGE_KEY, next);
    setMenuConvId(null);
  };

  const handleStartRename = (e, conv) => {
    e.stopPropagation();
    setRenamingId(conv.id);
    setRenameDraft(conv.title || 'Yangi suhbat');
    setMenuConvId(null);
  };

  const handleCommitRename = async (id) => {
    const clean = renameDraft.trim();
    setRenamingId(null);
    if (!clean) return;
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: clean } : c))
    );
    await renameAIConversation(id, clean).catch(() => {});
  };

  const handleDeleteConversation = async (e, id) => {
    e.stopPropagation();
    setMenuConvId(null);
    if (!id) return;
    const ok = await deleteAIConversation(id);
    if (ok) {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationId === id) {
        setConversationId('');
        setMessages([]);
      }
    }
  };

  const handleSend = async (customText) => {
    const messageText = (typeof customText === 'string' ? customText : input).trim();
    if (!messageText || isLoading) return;

    setInput('');
    setErrorBanner('');
    setHistoryOpen(false);
    const nextHistory = [...messages, { role: 'user', content: messageText }];
    setMessages(nextHistory);
    setIsLoading(true);

    try {
      const result = await askNvidiaAI({
        prompt: messageText,
        messages: nextHistory,
        conversationId,
      });

      const replyText =
        typeof result === 'string'
          ? result
          : result?.reply || "Savolingiz qabul qilindi. Yana qanday yordam bera olaman?";

      if (result && typeof result === 'object' && result.conversationId) {
        setConversationId(result.conversationId);
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: replyText }]);

      fetchAIConversations()
        .then((list) => {
          if (Array.isArray(list)) setConversations(list);
        })
        .catch(() => {});
    } catch (err) {
      setErrorBanner(err?.message || 'Qaytadan urining');
    } finally {
      setIsLoading(false);
    }
  };

  const hasConversation = messages.length > 0;
  const filterLabels = {
    all: 'Hammasi',
    pinned: 'Qadalganlar',
    unread: "O'qilmagan",
  };

  return (
    <>
      {/* Sleek Minimal Floating Corner AI Orb (Zero external logos) */}
      {!hideFloatingTrigger && (
        <button
          type="button"
          id="btnFloatingAiAssistant"
          onClick={() => setAiModalOpen(true)}
          className={`fixed bottom-20 lg:bottom-6 right-5 z-40 h-12 w-12 sm:w-auto sm:px-4 rounded-2xl bg-[#111722] dark:bg-indigo-600 text-white flex items-center justify-center gap-2 shadow-[0_12px_30px_rgba(15,23,42,0.34)] hover:bg-[#1E293B] dark:hover:bg-indigo-500 active:scale-95 transition-all duration-200 border border-white/15 ${
            aiModalOpen ? 'scale-90 opacity-0 pointer-events-none' : ''
          }`}
          aria-label="BIS AI Yordamchini ochish"
          title="BIS AI Yordamchi"
        >
          <FourPointSparkle className="w-5 h-5 text-indigo-300 dark:text-white" />
          <span className="text-[13px] font-bold tracking-tight hidden sm:inline">BIS AI</span>
        </button>
      )}

      {/* Right-Side Full-Height Drawer on Desktop; Fullscreen with Back Button on Mobile */}
      {aiModalOpen && (
        <div
          id="aiAssistantBackdrop"
          role="dialog"
          aria-modal="true"
          aria-label="BIS AI Yordamchi"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAiModalOpen(false);
          }}
          className="fixed inset-0 z-[1550] flex justify-end bg-slate-950/35 md:bg-slate-950/25 backdrop-blur-[2px]"
        >
          <div
            id="aiAssistantWindow"
            className="relative w-full h-full md:w-[440px] md:max-w-[92vw] border-l border-slate-200/85 dark:border-slate-800 bg-white dark:bg-[#0D111C] shadow-[-16px_0_50px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
          >
            {/* Subtle ambient bottom glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] transition-opacity duration-500"
              style={{
                opacity: hasConversation ? 0.5 : 0.35,
                background:
                  'radial-gradient(70% 85% at 30% 100%, rgba(167, 139, 250, 0.25) 0%, rgba(167, 139, 250, 0) 70%), radial-gradient(65% 85% at 75% 100%, rgba(99, 102, 241, 0.22) 0%, rgba(99, 102, 241, 0) 72%)',
              }}
            />

            {/* Top Header Bar (Mobile Back Button + Sparkle + Compose + History + Close) */}
            <div className="relative z-20 flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/90 bg-white/90 dark:bg-[#0D111C]/95 backdrop-blur-md">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  id="btnAiMobileBack"
                  onClick={() => (historyOpen ? setHistoryOpen(false) : setAiModalOpen(false))}
                  className="md:hidden inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[13px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Orqaga"
                >
                  <ArrowLeft size={18} />
                  <span>Orqaga</span>
                </button>

                <div className="flex items-center gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
                    <FourPointSparkle className="w-5 h-5" />
                  </span>
                  <span className="text-[14.5px] font-extrabold tracking-tight text-slate-900 dark:text-white">
                    BIS AI
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  id="btnAiNewChat"
                  onClick={handleStartNewChat}
                  title="Yangi chat"
                  aria-label="Yangi chat"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <SquarePen size={17} />
                </button>

                <button
                  type="button"
                  id="btnAiHistoryToggle"
                  onClick={() => setHistoryOpen((prev) => !prev)}
                  title="Oldingi chatlar"
                  aria-label="Oldingi chatlar"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-bold transition ${
                    historyOpen
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <History size={16} />
                  {conversations.length > 0 && (
                    <span className="tabular-nums text-[11px]">{conversations.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  id="btnAiCloseModal"
                  onClick={() => setAiModalOpen(false)}
                  className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  aria-label="Yopish"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body: Either History List (Images 2-4) OR Active Chat Canvas */}
            <div className="relative z-10 flex-1 flex flex-col min-h-0 overflow-hidden">
              {historyOpen ? (
                <div id="aiHistoryDrawer" className="flex-1 flex flex-col min-h-0 bg-slate-50/60 dark:bg-[#111521]">
                  {/* Filter bar matching Image 2 ("Hammasi" + filter toggle) */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      {(['all', 'pinned', 'unread']).map((fkey) => (
                        <button
                          key={fkey}
                          type="button"
                          onClick={() => setHistoryFilter(fkey)}
                          className={`rounded-lg px-2.5 py-1 text-[12px] font-semibold transition ${
                            historyFilter === fkey
                              ? 'bg-slate-900 text-white dark:bg-white/15 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                          }`}
                        >
                          {filterLabels[fkey]}
                        </button>
                      ))}
                    </div>
                    <span className="text-slate-400" title="Saralash">
                      {historyLoading ? (
                        <Loader2 size={14} className="animate-spin text-indigo-500" />
                      ) : (
                        <Filter size={14} />
                      )}
                    </span>
                  </div>

                  {/* Conversation rows with hover 3-dot menu (Image 3) */}
                  <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {sortedFilteredConversations.length === 0 ? (
                      <div className="px-4 py-12 text-center text-[13px] text-slate-400">
                        Hozircha suhbatlar yo&apos;q
                      </div>
                    ) : (
                      sortedFilteredConversations.map((conv) => {
                        const isSelected = conv.id === conversationId;
                        const isPinned = pinnedIds.includes(conv.id);
                        const isUnread = unreadIds.includes(conv.id);
                        const isRenaming = renamingId === conv.id;
                        const isMenuOpen = menuConvId === conv.id;

                        return (
                          <div
                            key={conv.id}
                            className={`group relative flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 transition ${
                              isSelected
                                ? 'bg-indigo-50 dark:bg-white/10 text-indigo-700 dark:text-white'
                                : 'hover:bg-slate-200/60 dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {isRenaming ? (
                              <form
                                className="flex items-center gap-1.5 flex-1 min-w-0"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleCommitRename(conv.id);
                                }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  autoFocus
                                  className="min-w-0 flex-1 rounded-lg border border-indigo-400 px-2 py-1 text-[13px] outline-none"
                                />
                                <button
                                  type="submit"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white"
                                  aria-label="Saqlash"
                                >
                                  <Check size={14} />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSelectConversation(conv)}
                                className="flex items-center gap-2 min-w-0 flex-1 text-left"
                              >
                                {isUnread && (
                                  <span className="h-2 w-2 rounded-full bg-indigo-500 shrink-0" />
                                )}
                                {isPinned && (
                                  <Pin size={12} className="shrink-0 text-amber-500" />
                                )}
                                <span className="truncate text-[13.5px] font-medium">
                                  {conv.title || 'Yangi suhbat'}
                                </span>
                              </button>
                            )}

                            {!isRenaming && (
                              <button
                                type="button"
                                aria-label="Suhbat menyusi"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMenuConvId(isMenuOpen ? null : conv.id);
                                }}
                                className={`h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-300/60 dark:hover:bg-white/10 hover:text-slate-700 dark:hover:text-white transition ${
                                  isMenuOpen ? 'opacity-100 bg-white/10' : 'opacity-60 group-hover:opacity-100'
                                }`}
                              >
                                <MoreVertical size={15} />
                              </button>
                            )}

                            {/* 4-action popup menu matching Image 3 */}
                            {isMenuOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-3 top-10 z-40 w-52 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#1E2028] p-1.5 shadow-2xl"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => handleTogglePin(e, conv.id)}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Pin size={15} />
                                  <span>{isPinned ? 'Qadashdan olish' : 'Qadash'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleStartRename(e, conv)}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Pencil size={15} />
                                  <span>Qayta nomlash</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleUnread(e, conv.id)}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <MailOpen size={15} />
                                  <span>
                                    {isUnread
                                      ? "O'qilgan deb belgilash"
                                      : "O'qilmagan deb belgilash"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteConversation(e, conv.id)}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                                >
                                  <Trash2 size={15} />
                                  <span>O&apos;chirish</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0 px-4 pb-4">
                  {!hasConversation ? (
                    <div className="flex-1 flex flex-col justify-between py-6 overflow-y-auto">
                      <div className="flex flex-col items-center text-center pt-6">
                        <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
                          <FourPointSparkle className="w-7 h-7" />
                        </div>
                        <h2 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white">
                          Qanday yordam bera olaman?
                        </h2>
                        <p className="mt-1.5 text-[12.5px] text-slate-500 dark:text-slate-400 max-w-[300px]">
                          Guruhlar, test natijalari, chat xabarlari yoki dars rejasi bo&apos;yicha savol bering
                        </p>
                      </div>

                      <div className="space-y-2 pt-6">
                        {QUICK_SUGGESTIONS.map((topic, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSend(topic)}
                            className="w-full text-left rounded-xl bg-slate-50/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3.5 py-3 text-[13px] leading-snug font-medium text-slate-800 dark:text-slate-100 hover:border-indigo-400 dark:hover:border-indigo-500/60 transition"
                          >
                            {topic}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto py-4 space-y-4">
                      {messages.map((msg, idx) =>
                        msg.role === 'user' ? (
                          <div key={idx} className="flex justify-end">
                            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-indigo-600 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-white shadow-sm whitespace-pre-line">
                              {msg.content}
                            </div>
                          </div>
                        ) : (
                          <div key={idx} className="flex justify-start">
                            <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 px-4 py-3 text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-line">
                              {msg.content}
                            </div>
                          </div>
                        )
                      )}

                      {isLoading && (
                        <div className="flex justify-start">
                          <div className="rounded-2xl bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center gap-2.5 text-slate-500 dark:text-slate-300">
                            <Loader2 size={15} className="animate-spin text-indigo-500" />
                            <span className="text-[13px] font-medium">Javob yozmoqda...</span>
                          </div>
                        </div>
                      )}

                      <div ref={messagesEndRef} />
                    </div>
                  )}

                  {errorBanner && (
                    <div className="mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] font-semibold text-rose-600 dark:text-rose-400">
                      {errorBanner}
                    </div>
                  )}

                  {/* Clean Text Chat Input */}
                  <form
                    autoComplete="off"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSend();
                    }}
                    className="mt-2 flex items-center gap-2 rounded-2xl border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 shadow-sm focus-within:border-indigo-500 transition"
                  >
                    <input
                      ref={inputRef}
                      type="text"
                      id="aiAssistantInput"
                      name="bis_ai_prompt_field"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-transparent-input="true"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder="Savolingizni yozing..."
                      className="flex-1 bg-transparent text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 !border-0 !outline-none !ring-0"
                      style={{ outline: 'none', boxShadow: 'none', border: 'none' }}
                      disabled={isLoading}
                    />
                    <button
                      type="submit"
                      id="aiAssistantSendBtn"
                      disabled={!input.trim() || isLoading}
                      className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
                      aria-label="Yuborish"
                    >
                      {isLoading ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Send size={16} strokeWidth={2.2} />
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
