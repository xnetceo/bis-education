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
  ImagePlus,
  Flag,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import {
  askNvidiaAI,
  fetchAIConversations,
  renameAIConversation,
  deleteAIConversation,
  submitAiFeedback,
  fetchAiFeedbackList,
  readFileAsDataUrl,
} from '../../services/nvidiaAiService';
import {
  AssistantBadgeIcon,
  AiThinkingIndicator,
  AiMessageBlock,
  AiReportIssueModal,
} from './AiMessageBlock';

const PINNED_STORAGE_KEY = 'bis_ai_pinned_convs_v1';
const UNREAD_STORAGE_KEY = 'bis_ai_unread_convs_v1';
const LAST_CONV_STORAGE_KEY = 'bis_ai_last_conv_v1';

function loadLastConvId() {
  try {
    return localStorage.getItem(LAST_CONV_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveLastConvId(id) {
  try {
    if (id) localStorage.setItem(LAST_CONV_STORAGE_KEY, id);
    else localStorage.removeItem(LAST_CONV_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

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

export default function AIAssistantPanel({ hideFloatingTrigger = false }) {
  const {
    aiModalOpen,
    setAiModalOpen,
    activeGroupId,
    groups,
    refreshPlatformState,
    openClassroomReader,
  } = usePlatform();
  const activeGroup = useMemo(
    () => (Array.isArray(groups) ? groups.find((g) => g.id === activeGroupId) || null : null),
    [groups, activeGroupId]
  );

  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState([]);
  const [activeView, setActiveView] = useState('chat'); // 'chat' | 'history' | 'feedback'
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('all'); // 'all' | 'pinned' | 'unread'
  const [pinnedIds, setPinnedIds] = useState(() => loadIdSet(PINNED_STORAGE_KEY));
  const [unreadIds, setUnreadIds] = useState(() => loadIdSet(UNREAD_STORAGE_KEY));
  const [menuConvId, setMenuConvId] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState(null); // { dataUrl, name }
  const [sendingHasImage, setSendingHasImage] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  // Report modal & feedback analytics state
  const [reportTargetMsg, setReportTargetMsg] = useState(null);
  const [feedbackData, setFeedbackData] = useState({
    loading: false,
    items: [],
    summary: { total: 0, likes: 0, dislikes: 0, reports: 0, byModel: {} },
    isAdmin: false,
    filter: 'issues',
  });

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const imageInputRef = useRef(null);
  const sessionTokenRef = useRef(0);
  const activeConvIdRef = useRef('');

  useEffect(() => {
    activeConvIdRef.current = conversationId;
  }, [conversationId]);

  const hasAutoRestoredRef = useRef(false);
  const userInteractedRef = useRef(false);
  const isLoadingRef = useRef(false);
  const messagesLenRef = useRef(0);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  useEffect(() => {
    messagesLenRef.current = messages.length;
  }, [messages.length]);

  const mapConversationMessages = useCallback((conv) => {
    if (!conv || !Array.isArray(conv.messages)) return [];
    return conv.messages.map((m, idx) => ({
      id: m.id || `${conv.id || 'conv'}-${idx}`,
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content || m.text || '',
      userPrompt:
        idx > 0 && conv.messages[idx - 1]?.role === 'user'
          ? conv.messages[idx - 1].content || conv.messages[idx - 1].text || ''
          : '',
      sources: Array.isArray(m.sources) ? m.sources : Array.isArray(m.citations) ? m.citations : [],
      actionsExecuted: Array.isArray(m.actionsExecuted) ? m.actionsExecuted : [],
      thinkingSteps: Array.isArray(m.thinkingSteps) ? m.thinkingSteps : [],
      durationSec: typeof m.durationSec === 'number' ? m.durationSec : undefined,
      thinkingSeconds: typeof m.durationSec === 'number' ? m.durationSec : undefined,
      isFresh: false,
    }));
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await fetchAIConversations();
      const safeList = (Array.isArray(list) ? [...list] : []).sort((a, b) =>
        String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || ''))
      );
      setConversations(safeList);

      // Auto-restore the teacher's last active conversation after page reload,
      // ONLY if the user has not already started a new message or selected a chat.
      if (
        !hasAutoRestoredRef.current &&
        !userInteractedRef.current &&
        !isLoadingRef.current &&
        !activeConvIdRef.current &&
        messagesLenRef.current === 0 &&
        safeList.length > 0
      ) {
        hasAutoRestoredRef.current = true;
        const savedId = loadLastConvId();
        const target =
          (savedId ? safeList.find((c) => c.id === savedId) : null) || safeList[0];
        if (target && Array.isArray(target.messages) && target.messages.length > 0) {
          activeConvIdRef.current = target.id;
          setConversationId(target.id);
          saveLastConvId(target.id);
          setMessages(mapConversationMessages(target));
        }
      }
    } finally {
      setHistoryLoading(false);
    }
  }, [mapConversationMessages]);

  const loadFeedback = useCallback(async (ratingFilter = 'issues') => {
    setFeedbackData((prev) => ({ ...prev, loading: true, filter: ratingFilter }));
    try {
      const res = await fetchAiFeedbackList({ rating: ratingFilter, limit: 80 });
      setFeedbackData({
        loading: false,
        items: Array.isArray(res?.items) ? res.items : [],
        summary: res?.summary || { total: 0, likes: 0, dislikes: 0, reports: 0, byModel: {} },
        isAdmin: Boolean(res?.isAdmin),
        filter: ratingFilter,
      });
    } catch {
      setFeedbackData((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  useEffect(() => {
    if (aiModalOpen) {
      loadHistory();
      setTimeout(() => inputRef.current?.focus(), 80);
    } else {
      setMenuConvId(null);
      setRenamingId(null);
      setReportTargetMsg(null);
    }
  }, [aiModalOpen, loadHistory]);

  useEffect(() => {
    if (activeView === 'feedback' && aiModalOpen) {
      loadFeedback(feedbackData.filter);
    }
  }, [activeView, aiModalOpen, loadFeedback, feedbackData.filter]);

  const prevMessageCountRef = useRef(0);
  useEffect(() => {
    const prev = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    // History loaded or panel reopened: jump to the latest message with no animation.
    // Only a single new message animates smoothly.
    const jump = !aiModalOpen ? false : messages.length - prev > 1 || prev === 0;
    messagesEndRef.current?.scrollIntoView({ behavior: jump ? 'auto' : 'smooth' });
  }, [messages, isLoading, aiModalOpen]);

  useEffect(() => {
    if (aiModalOpen) {
      requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'auto' }));
    }
  }, [aiModalOpen]);

  useEffect(() => {
    if (!aiModalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (reportTargetMsg) {
          setReportTargetMsg(null);
        } else if (menuConvId) {
          setMenuConvId(null);
        } else if (renamingId) {
          setRenamingId(null);
        } else if (activeView !== 'chat') {
          setActiveView('chat');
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
  }, [aiModalOpen, setAiModalOpen, menuConvId, renamingId, activeView, reportTargetMsg]);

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
    sessionTokenRef.current += 1;
    hasAutoRestoredRef.current = true;
    userInteractedRef.current = true;
    activeConvIdRef.current = '';
    setConversationId('');
    saveLastConvId('');
    setMessages([]);
    setInput('');
    setAttachedImage(null);
    setErrorBanner('');
    setIsLoading(false);
    setSendingHasImage(false);
    setActiveView('chat');
    setMenuConvId(null);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleSelectConversation = (conv) => {
    if (!conv) return;
    const isSameActiveConv = Boolean(conv.id && conv.id === activeConvIdRef.current);
    if (isSameActiveConv && (isLoading || messages.length > 0)) {
      setErrorBanner('');
      setActiveView('chat');
      setMenuConvId(null);
      return;
    }
    sessionTokenRef.current += 1;
    hasAutoRestoredRef.current = true;
    activeConvIdRef.current = conv.id || '';
    setConversationId(conv.id || '');
    saveLastConvId(conv.id || '');
    setIsLoading(false);
    setSendingHasImage(false);
    setMessages(mapConversationMessages(conv));
    setErrorBanner('');
    setActiveView('chat');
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
        activeConvIdRef.current = '';
        setConversationId('');
        saveLastConvId('');
        setMessages([]);
      }
    }
  };

  const handlePickImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorBanner('Faqat rasm faylini tanlang');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorBanner("Rasm hajmi 6 MB dan oshmasligi kerak");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setAttachedImage({ dataUrl, name: file.name });
      setErrorBanner('');
    } catch {
      setErrorBanner("Rasmni o'qib bo'lmadi");
    }
  };

  const handleSend = async (customText, customMode = 'chat') => {
    const messageText = (typeof customText === 'string' ? customText : input).trim();
    const currentImage = typeof customText === 'string' ? null : attachedImage;
    if ((!messageText && !currentImage) || isLoading) return;

    const finalPrompt = messageText || "Ushbu rasmni ko'rib chiqib qisqa izoh bering.";
    const userMsgId = `u-${Date.now()}`;

    setInput('');
    setAttachedImage(null);
    setErrorBanner('');
    setActiveView('chat');
    setSendingHasImage(Boolean(currentImage));

    const userMsg = {
      id: userMsgId,
      role: 'user',
      content: finalPrompt,
      imageDataUrl: currentImage?.dataUrl || '',
    };

    const requestToken = sessionTokenRef.current;
    userInteractedRef.current = true;
    hasAutoRestoredRef.current = true;
    const requestConvId = activeConvIdRef.current || conversationId;
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);

    const startedAt = Date.now();
    try {
      const result = await askNvidiaAI({
        prompt: finalPrompt,
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        conversationId: requestConvId,
        mode: customMode,
        imageDataUrl: currentImage?.dataUrl || '',
        groupId: activeGroupId || '',
        unit: activeGroup?.unit || activeGroup?.unitCode || '',
      });
      const elapsedFallbackSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const durationSec =
        typeof result?.durationSec === 'number' && result.durationSec > 0
          ? result.durationSec
          : elapsedFallbackSec;

      const replyText =
        typeof result === 'string'
          ? result.trim()
          : String(result?.reply || '').trim();

      if (!replyText) {
        throw new Error("AI javobi bo'sh qaytdi. Iltimos, qaytadan urinib ko'ring.");
      }

      const actionsExecuted = Array.isArray(result?.actionsExecuted)
        ? result.actionsExecuted
        : [];
      const sources = Array.isArray(result?.sources)
        ? result.sources
        : Array.isArray(result?.citations)
          ? result.citations
          : [];

      const clientActions = Array.isArray(result?.clientActions) ? result.clientActions : [];

      if (actionsExecuted.length > 0 && typeof refreshPlatformState === 'function') {
        refreshPlatformState().catch(() => {});
      }

      const openBookAction = clientActions.find((a) => a && a.type === 'open_book_reader');
      if (openBookAction && typeof openClassroomReader === 'function') {
        openClassroomReader(
          {
            id: openBookAction.bookId || openBookAction.catalogSlug || 'catalog-book',
            title: openBookAction.bookTitle || 'Darslik',
            catalogSlug: openBookAction.catalogSlug || '',
            catalog_slug: openBookAction.catalogSlug || '',
            storagePath: openBookAction.storagePath || '',
            r2_key: openBookAction.storagePath || '',
            fileUrl: openBookAction.fileUrl || '',
            pageOffset: Number(openBookAction.pageOffset || 0),
          },
          {
            initialPage: Math.max(1, Number(openBookAction.page) || 1),
            initialPrintedPage: openBookAction.printedPage || null,
            initialPageOffset: Number(openBookAction.pageOffset || 0),
            catalogSlug: openBookAction.catalogSlug || '',
            initialUnit: openBookAction.unitNumber || null,
            initialUnitTitle: openBookAction.unitTitle || '',
            initialUnitContext: openBookAction.unitContext || null,
          }
        );
        setAiModalOpen(false);
      }

      if (sessionTokenRef.current === requestToken) {
        if (result && typeof result === 'object' && result.conversationId) {
          activeConvIdRef.current = result.conversationId;
          setConversationId(result.conversationId);
          saveLastConvId(result.conversationId);
        }

        const aiMsg = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: replyText,
          userPrompt: finalPrompt,
          actionsExecuted,
          sources,
          thinkingSteps: Array.isArray(result?.thinkingSteps) ? result.thinkingSteps : [],
          durationSec,
          thinkingSeconds: durationSec,
          isFresh: true,
          rating: '',
          reported: false,
        };

        setMessages((prev) => [...prev, aiMsg]);
      }

      fetchAIConversations()
        .then((list) => {
          if (Array.isArray(list)) setConversations(list);
        })
        .catch(() => {});
    } catch (err) {
      if (sessionTokenRef.current === requestToken) {
        setErrorBanner(err?.message || "Javob olishda xatolik yuz berdi. Qaytadan urinib ko'ring.");
      }
    } finally {
      if (sessionTokenRef.current === requestToken) {
        setIsLoading(false);
        setSendingHasImage(false);
      }
    }
  };

  const handleMessageFeedback = async (msg, rating, issueCategory = '', comment = '') => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              rating: rating === 'report' ? m.rating : rating,
              reported: rating === 'report' ? true : m.reported,
            }
          : m
      )
    );
    try {
      await submitAiFeedback({
        messageKey: msg.id,
        modelUsed: 'bis-ai',
        userPrompt: msg.userPrompt || '',
        aiResponse: msg.content || '',
        rating,
        issueCategory,
        comment,
      });
    } catch {
      // Keep UI responsive; silent fallback
    }
  };

  const handleReportSubmit = async (msg, category, comment) => {
    await handleMessageFeedback(msg, 'report', category, comment);
  };

  const hasConversation = messages.length > 0;
  const filterLabels = {
    all: 'Hammasi',
    pinned: 'Qadalganlar',
    unread: "O'qilmagan",
  };

  return (
    <>
      {/* Sleek Minimal Floating Corner AI Orb */}
      {!hideFloatingTrigger && (
        <button
          type="button"
          id="btnFloatingAiAssistant"
          onClick={() => setAiModalOpen(true)}
          className={`fixed bottom-[78px] lg:bottom-6 right-5 z-40 h-12 w-12 sm:w-auto sm:px-4 rounded-2xl bg-[#312E81] dark:bg-indigo-600 text-white flex items-center justify-center gap-2 shadow-[0_12px_28px_rgba(30,27,75,0.28)] hover:bg-[#3730A3] dark:hover:bg-indigo-500 active:scale-95 transition-[transform,opacity,background-color] duration-200 border border-white/15 ${
            aiModalOpen ? 'scale-90 opacity-0 pointer-events-none' : ''
          }`}
          aria-label="Ustoz yordamchisini ochish"
          title="Ustoz yordamchisi"
        >
          <AssistantBadgeIcon className="w-5 h-5 text-indigo-100 dark:text-white" />
          <span className="text-[13px] font-bold tracking-tight max-sm:hidden">Yordamchi</span>
        </button>
      )}

      {/* Right-Side Drawer on Desktop (wide reading canvas); Fullscreen on Mobile */}
      {aiModalOpen && (
        <div
          id="aiAssistantBackdrop"
          role="dialog"
          aria-modal="true"
          aria-label="BIS AI Yordamchi"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAiModalOpen(false);
          }}
          className="fixed inset-0 z-[1550] flex justify-end bg-slate-950/35 md:bg-slate-950/25"
        >
          <div
            id="aiAssistantWindow"
            className="relative w-full h-full md:w-[560px] lg:w-[620px] md:max-w-[94vw] border-l border-slate-200/85 dark:border-white/[0.08] bg-white dark:bg-[#0E1116] shadow-[-16px_0_50px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
          >
            {/* Top Header Bar */}
            <div className="relative z-20 flex items-center justify-between gap-2 px-3 sm:px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0E1116]">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  id="btnAiMobileBack"
                  onClick={() => (activeView !== 'chat' ? setActiveView('chat') : setAiModalOpen(false))}
                  className="md:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  aria-label="Orqaga"
                >
                  <ArrowLeft size={18} />
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                    <AssistantBadgeIcon className="w-5 h-5" />
                  </span>
                  <span className="text-[14px] sm:text-[15px] font-bold tracking-tight text-slate-900 dark:text-white truncate whitespace-nowrap">
                    Ustoz yordamchisi
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  id="btnAiNewChat"
                  onClick={handleStartNewChat}
                  title="Yangi chat"
                  aria-label="Yangi chat"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <SquarePen size={17} />
                </button>

                <button
                  type="button"
                  id="btnAiFeedbackView"
                  onClick={() => setActiveView((v) => (v === 'feedback' ? 'chat' : 'feedback'))}
                  title="Fikr-mulohazalar"
                  aria-label="Fikr-mulohazalar"
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                    activeView === 'feedback'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Flag size={16} />
                </button>

                <button
                  type="button"
                  id="btnAiHistoryToggle"
                  onClick={() => setActiveView((v) => (v === 'history' ? 'chat' : 'history'))}
                  title="Oldingi chatlar"
                  aria-label="Oldingi chatlar"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-bold transition-colors ${
                    activeView === 'history'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <History size={16} />
                  {conversations.length > 0 && (
                    <span className="tabular-nums text-[12px]">{conversations.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  id="btnAiCloseModal"
                  onClick={() => setAiModalOpen(false)}
                  title="Yopish"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  aria-label="Yopish"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body: History | Feedback Review | Active Chat Canvas */}
            <div className="relative z-10 flex-1 flex flex-col min-h-0 overflow-hidden">
              {activeView === 'history' ? (
                <div id="aiHistoryDrawer" className="flex-1 flex flex-col min-h-0 bg-slate-50/60 dark:bg-[#0E1116]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/70 dark:border-white/[0.08]">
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
              ) : activeView === 'feedback' ? (
                <div id="aiFeedbackPanel" className="flex-1 flex flex-col min-h-0 bg-slate-50/50 dark:bg-[#111521]">
                  <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">
                        AI sifat nazorati va fikrlar
                      </h3>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400">
                        {feedbackData.isAdmin
                          ? "Barcha foydalanuvchilarning baholari va shikoyatlari"
                          : "Siz yuborgan baho va shikoyatlar ro'yxati"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {[
                        { id: 'issues', label: 'Muammolar' },
                        { id: 'all', label: 'Barchasi' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => loadFeedback(tab.id)}
                          className={`rounded-lg px-2.5 py-1 text-[12px] font-semibold transition ${
                            feedbackData.filter === tab.id
                              ? 'bg-slate-900 text-white dark:bg-white/15 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Summary metrics */}
                  <div className="grid grid-cols-3 gap-2 px-4 py-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div className="rounded-xl bg-white dark:bg-[#161C2C] border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Yoqdi</div>
                      <div className="mt-0.5 text-[17px] font-bold text-slate-900 dark:text-white tabular-nums">
                        {feedbackData.summary.likes}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#161C2C] border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Yoqmadi</div>
                      <div className="mt-0.5 text-[17px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                        {feedbackData.summary.dislikes}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#161C2C] border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Shikoyat</div>
                      <div className="mt-0.5 text-[17px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        {feedbackData.summary.reports}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {feedbackData.loading ? (
                      <div className="py-10 flex items-center justify-center text-slate-400 gap-2 text-[13px]">
                        <Loader2 size={16} className="animate-spin" />
                        <span>Yuklanmoqda...</span>
                      </div>
                    ) : feedbackData.items.length === 0 ? (
                      <div className="py-12 text-center text-[13px] text-slate-400">
                        Hozircha fikr-mulohazalar qayd etilmagan
                      </div>
                    ) : (
                      feedbackData.items.map((item) => (
                        <div
                          key={item.feedback_id}
                          className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161C2C] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-slate-800 dark:text-slate-100">
                              {item.rating === 'like' ? (
                                <ThumbsUp size={13} className="text-indigo-500" />
                              ) : item.rating === 'dislike' ? (
                                <ThumbsDown size={13} className="text-rose-500" />
                              ) : (
                                <Flag size={13} className="text-amber-500" />
                              )}
                              <span>
                                {item.rating === 'like'
                                  ? 'Yoqdi'
                                  : item.rating === 'dislike'
                                  ? 'Yoqmadi'
                                  : item.issue_category || 'Muammo xabari'}
                              </span>
                            </span>
                          </div>
                          {item.user_prompt && (
                            <div className="text-[12.5px] text-slate-600 dark:text-slate-300">
                              <span className="font-semibold">Savol: </span>
                              {item.user_prompt}
                            </div>
                          )}
                          {item.comment && (
                            <div className="text-[12.5px] text-rose-600 dark:text-rose-300 font-medium">
                              Izoh: {item.comment}
                            </div>
                          )}
                          {item.ai_response && (
                            <div className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-3">
                              {item.ai_response}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0">
                  {!hasConversation ? (
                    <div className="flex-1 flex flex-col items-center justify-center px-5 py-8 overflow-y-auto text-center">
                      <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                        <AssistantBadgeIcon className="w-6 h-6" />
                      </div>
                      <h2 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white">
                        Qanday yordam kerak, ustoz?
                      </h2>
                      <p className="mt-1.5 text-[14px] text-slate-500 dark:text-slate-400 max-w-[350px] leading-relaxed">
                        {activeGroup
                          ? `${activeGroup.name} guruhi, darslik betlari, test tuzish yoki o'quvchilar holati bo'yicha yozing.`
                          : "Guruhlaringiz, darslik sahifalari, davomat yoki mashqlar bo'yicha istalgan savolni yozing."}
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
                      {messages.map((msg) =>
                        msg.role === 'user' ? (
                          <div key={msg.id} className="flex justify-end" data-testid="user-message-bubble">
                            <div className="max-w-[75%] rounded-2xl rounded-tr-sm bg-blue-700 dark:bg-blue-600 px-4 py-2.5 text-[15px] leading-[1.55] text-white whitespace-pre-line">
                              {msg.imageDataUrl && (
                                <img
                                  src={msg.imageDataUrl}
                                  alt="Yuklangan rasm"
                                  className="mb-2 max-h-48 rounded-xl object-cover"
                                />
                              )}
                              <div>{msg.content}</div>
                            </div>
                          </div>
                        ) : (
                          <AiMessageBlock
                            key={msg.id}
                            msg={msg}
                            isFresh={Boolean(msg.isFresh)}
                            onFeedback={handleMessageFeedback}
                            onOpenReport={(target) => setReportTargetMsg(target)}
                          />
                        )
                      )}

                      {isLoading && (
                        <AiThinkingIndicator
                          hasImage={sendingHasImage}
                          groupName={activeGroup?.name || ''}
                          bookTitle={activeGroup?.bookTitle || ''}
                          unitLabel={activeGroup?.unit || activeGroup?.unitCode || ''}
                        />
                      )}

                      <div ref={messagesEndRef} />
                    </div>
                  )}

                  {/* Bottom Composer Area */}
                  <div className="px-4 pb-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.08] bg-white dark:bg-[#0E1116]">
                    {errorBanner && (
                      <div className="mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12.5px] font-semibold text-rose-600 dark:text-rose-400">
                        {errorBanner}
                      </div>
                    )}

                    {attachedImage && (
                      <div className="mb-2 inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#151922] p-1.5 pr-2.5">
                        <img
                          src={attachedImage.dataUrl}
                          alt={attachedImage.name}
                          className="h-10 w-10 rounded-lg object-cover"
                        />
                        <span className="max-w-[180px] truncate text-[12px] font-medium text-slate-700 dark:text-slate-200">
                          {attachedImage.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttachedImage(null)}
                          aria-label="Rasmni olib tashlash"
                          className="text-slate-400 hover:text-rose-500"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}

                    <form
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSend();
                      }}
                      className="flex items-center gap-2 rounded-2xl border border-slate-300/90 dark:border-white/[0.1] bg-white dark:bg-[#151922] px-2.5 py-2 focus-within:border-blue-600 dark:focus-within:border-indigo-400/60 transition-colors"
                    >
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handlePickImage}
                      />
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        disabled={isLoading}
                        aria-label="Rasm yuklash"
                        title="Rasm tahlili uchun yuklash"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-blue-700 dark:hover:text-blue-400 disabled:opacity-40 transition-colors"
                      >
                        <ImagePlus size={18} />
                      </button>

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
                        className="flex-1 bg-transparent text-[14.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 !border-0 !outline-none !ring-0"
                        style={{ outline: 'none', boxShadow: 'none', border: 'none' }}
                        disabled={isLoading}
                      />

                      <button
                        type="submit"
                        id="aiAssistantSendBtn"
                        disabled={(!input.trim() && !attachedImage) || isLoading}
                        className="h-9 w-9 rounded-xl bg-blue-700 text-white flex items-center justify-center hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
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
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Report Issue Modal */}
      <AiReportIssueModal
        msg={reportTargetMsg}
        onClose={() => setReportTargetMsg(null)}
        onSubmit={handleReportSubmit}
      />
    </>
  );
}
