import React, { useState, useRef, useEffect, useCallback } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import {
  X,
  Send,
  History,
  Plus,
  Trash2,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import {
  askNvidiaAI,
  fetchAIConversations,
  deleteAIConversation,
} from '../../services/nvidiaAiService';

const QUICK_SUGGESTIONS = [
  "Oxirgi chat xabarlarida muhim nima yozildi?",
  "Qaysi o'quvchilarga ko'proq e'tibor berishim kerak?",
  "Pre-Intermediate darsi uchun reja va mashqlar tuz",
];

function FourPointSparkle({ className = 'w-8 h-8', stroke = false }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M14.5 4.5C15.1 10.6 17.9 13.4 24 14C17.9 14.6 15.1 17.4 14.5 23.5C13.9 17.4 11.1 14.6 5 14C11.1 13.4 13.9 10.6 14.5 4.5Z"
        fill={stroke ? 'none' : 'currentColor'}
        stroke={stroke ? 'currentColor' : 'none'}
        strokeWidth={stroke ? '1.8' : undefined}
        strokeLinejoin="round"
      />
      <path
        d="M26 18.5C26.4 22.1 28 23.7 31.5 24.1C28 24.5 26.4 26.1 26 29.6C25.6 26.1 24 24.5 20.5 24.1C24 23.7 25.6 22.1 26 18.5Z"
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
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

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
    }
  }, [aiModalOpen, loadHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  useEffect(() => {
    if (!aiModalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setAiModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aiModalOpen, setAiModalOpen]);

  const handleStartNewChat = () => {
    setConversationId('');
    setMessages([]);
    setInput('');
    setHistoryOpen(false);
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
    setHistoryOpen(false);
  };

  const handleDeleteConversation = async (e, id) => {
    e.stopPropagation();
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

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: replyText,
        },
      ]);

      // Refresh saved threads quietly in background
      fetchAIConversations()
        .then((list) => {
          if (Array.isArray(list)) setConversations(list);
        })
        .catch(() => {});
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: "Javob olishda uzilish bo'ldi. Qayta urinib ko'ring.",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const hasConversation = messages.length > 0;

  return (
    <>
      {!hideFloatingTrigger && (
        <button
          type="button"
          id="btnFloatingAiAssistant"
          onClick={() => setAiModalOpen(true)}
          className={`fixed bottom-20 lg:bottom-6 right-6 z-40 h-12 px-4 rounded-full bg-[#0F172A] dark:bg-indigo-600 text-white flex items-center gap-2 shadow-xl hover:bg-[#1E293B] dark:hover:bg-indigo-500 active:scale-95 transition-all duration-200 border border-white/10 ${
            aiModalOpen ? 'scale-90 opacity-0 pointer-events-none' : ''
          }`}
          aria-label="BIS AI Yordamchini ochish"
          title="BIS AI Yordamchi"
        >
          <FourPointSparkle className="w-5 h-5" />
          <span className="text-[13px] font-bold tracking-tight hidden sm:inline">BIS AI</span>
        </button>
      )}

      {aiModalOpen && (
        <div
          id="aiAssistantBackdrop"
          role="dialog"
          aria-modal="true"
          aria-label="BIS AI Yordamchi"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAiModalOpen(false);
          }}
          className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-3 sm:p-6"
        >
          <div
            id="aiAssistantWindow"
            className="relative w-full max-w-[960px] h-[84vh] min-h-[540px] max-h-[820px] rounded-[28px] overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B0F1A] shadow-[0_30px_90px_rgba(15,23,42,0.28)] flex flex-col"
          >
            {/* Soft bottom lavender/pink/indigo aurora glow matching reference prototype */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[56%] transition-opacity duration-500"
              style={{
                opacity: hasConversation ? 0.92 : 0.45,
                background:
                  'radial-gradient(62% 85% at 32% 100%, rgba(244, 180, 232, 0.58) 0%, rgba(244, 180, 232, 0) 70%), radial-gradient(58% 85% at 68% 100%, rgba(165, 180, 252, 0.62) 0%, rgba(165, 180, 252, 0) 72%)',
              }}
            />

            {/* Top Utility Bar */}
            <div className="relative z-20 flex items-center justify-between px-5 sm:px-7 pt-4 pb-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  id="btnAiHistoryToggle"
                  onClick={() => setHistoryOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold transition border ${
                    historyOpen
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                      : 'bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <History size={14} />
                  <span>Oldingi chatlar</span>
                  {conversations.length > 0 && (
                    <span className="ml-0.5 rounded-md bg-slate-200/80 dark:bg-slate-700 px-1.5 py-0.2 text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-100">
                      {conversations.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  id="btnAiNewChat"
                  onClick={handleStartNewChat}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <Plus size={14} />
                  <span>Yangi chat</span>
                </button>
              </div>

              <button
                type="button"
                id="btnAiCloseModal"
                onClick={() => setAiModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition"
                aria-label="Yopish"
              >
                <X size={17} />
              </button>
            </div>

            {/* Main Body with Optional Collapsible Previous Chats Sidebar */}
            <div className="relative z-10 flex flex-1 min-h-0 overflow-hidden">
              {historyOpen && (
                <aside
                  id="aiHistoryDrawer"
                  className="w-[265px] shrink-0 border-r border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#0F1422]/95 backdrop-blur-md flex flex-col overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Oldingi suhbatlar
                    </span>
                    {historyLoading && <Loader2 size={13} className="animate-spin text-indigo-500" />}
                  </div>
                  <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                    {conversations.length === 0 ? (
                      <div className="px-3 py-8 text-center text-[12.5px] text-slate-400">
                        Hozircha saqlangan chatlar yo&apos;q
                      </div>
                    ) : (
                      conversations.map((conv) => {
                        const isSelected = conv.id === conversationId;
                        return (
                          <div
                            key={conv.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSelectConversation(conv)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectConversation(conv);
                              }
                            }}
                            className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left cursor-pointer transition ${
                              isSelected
                                ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200'
                                : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <MessageSquare size={14} className="shrink-0 opacity-60" />
                              <span className="truncate text-[12.5px] font-semibold">
                                {conv.title || 'Yangi suhbat'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteConversation(e, conv.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition"
                              aria-label="Suhbatni o'chirish"
                              title="O'chirish"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </aside>
              )}

              {/* Center Canvas */}
              <div className="flex-1 flex flex-col min-w-0 px-5 sm:px-14 pb-6 sm:pb-8">
                {/* Centered Sparkle & Heading (Present in both Empty & Active states like prototypes) */}
                <div
                  className={`flex flex-col items-center text-center transition-all duration-300 ${
                    hasConversation ? 'pt-3 pb-4' : 'pt-10 sm:pt-14 pb-6'
                  }`}
                >
                  <div className="text-slate-900 dark:text-white mb-3">
                    <FourPointSparkle className={hasConversation ? 'w-7 h-7' : 'w-9 h-9'} />
                  </div>
                  <h2
                    className={`font-medium tracking-tight text-slate-900 dark:text-white ${
                      hasConversation ? 'text-[20px] sm:text-[22px]' : 'text-[24px] sm:text-[28px]'
                    }`}
                  >
                    BIS AI — Istalgan savol bering
                  </h2>
                </div>

                {/* Conversation Area OR Bottom-Anchored Suggestions */}
                {!hasConversation ? (
                  <div className="flex-1 flex flex-col justify-end pb-5">
                    <div className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-400 mb-3 px-0.5">
                      Nimalar haqida so&apos;rashingiz mumkin
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {QUICK_SUGGESTIONS.map((topic, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSend(topic)}
                          className="text-left rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-700/80 px-4 py-3.5 text-[13px] leading-snug font-medium text-slate-800 dark:text-slate-100 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:border-indigo-300 dark:hover:border-indigo-500/60 hover:shadow-md transition"
                        >
                          {topic}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto py-2 pr-1 space-y-5">
                    {messages.map((msg, idx) =>
                      msg.role === 'user' ? (
                        <div key={idx} className="flex flex-col items-start max-w-[78%]">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 pl-1">
                            MEN
                          </span>
                          <div className="rounded-2xl bg-white/95 dark:bg-slate-800/95 border border-white/80 dark:border-slate-700/80 px-4 py-3 text-[13.5px] leading-relaxed text-slate-900 dark:text-slate-100 shadow-[0_4px_20px_rgba(15,23,42,0.05)] whitespace-pre-line">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        <div key={idx} className="flex flex-col items-end w-full">
                          <div className="w-full max-w-[72%]">
                            <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 pl-1">
                              BIS AI
                            </span>
                            <div className="rounded-2xl bg-white/75 dark:bg-slate-900/80 backdrop-blur-md border border-white/90 dark:border-slate-700/80 px-5 py-4 text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100 shadow-[0_6px_26px_rgba(99,102,241,0.08)] whitespace-pre-line">
                              {msg.content}
                            </div>
                          </div>
                        </div>
                      )
                    )}

                    {isLoading && (
                      <div className="flex flex-col items-end w-full">
                        <div className="w-full max-w-[72%]">
                          <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 pl-1">
                            BIS AI
                          </span>
                          <div className="rounded-2xl bg-white/55 dark:bg-slate-900/65 backdrop-blur-md border border-white/80 dark:border-slate-700/70 px-5 py-4 flex items-center gap-3 text-slate-500 dark:text-slate-300 shadow-[0_6px_26px_rgba(99,102,241,0.08)]">
                            <FourPointSparkle className="w-5 h-5 text-white drop-shadow animate-pulse" stroke />
                            <span className="text-[13px] font-medium opacity-80">
                              O&apos;ylamoqda...
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}

                {/* Wide Rounded Input Bar matching reference prototype */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="mt-3 flex items-center gap-2 rounded-2xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-4 py-2.5 shadow-[0_6px_24px_rgba(15,23,42,0.06)] focus-within:border-indigo-400 dark:focus-within:border-indigo-500 transition"
                >
                  <input
                    ref={inputRef}
                    type="text"
                    id="aiAssistantInput"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Istalgan savolingizni yozing (chatlar, dars, matematika, o'quvchilar)..."
                    className="flex-1 bg-transparent text-[14px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                    disabled={isLoading}
                  />
                  <button
                    type="submit"
                    id="aiAssistantSendBtn"
                    disabled={!input.trim() || isLoading}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
                    aria-label="Yuborish"
                  >
                    {isLoading ? (
                      <Loader2 size={18} className="animate-spin text-indigo-500" />
                    ) : (
                      <Send size={19} strokeWidth={1.9} />
                    )}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
