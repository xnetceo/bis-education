import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';
import { runAiCursorActions } from '../../shared/components/ai/AiAgentCursor';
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
  Sparkles,
  Compass,
  ShieldAlert,
  MessageSquare,
  ClipboardCheck,
  BookOpen,
  Calendar,
  Wallet,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import {
  askNvidiaAI,
  confirmAgentAction,
  fetchAIConversations,
  renameAIConversation,
  deleteAIConversation,
  submitAiFeedback,
  readFileAsDataUrl,
} from '../../services/nvidiaAiService';
import {
  AssistantBadgeIcon,
  AiThinkingIndicator,
  UserMessageBlock,
  AiMessageBlock,
  AiReportIssueModal,
} from './AiMessageBlock';
import {
  buildRouteAgentMissions,
  classifyAutoAgentMode,
} from './aiAgentUtils';

const PINNED_STORAGE_KEY = 'bis_ai_pinned_convs_v1';
const UNREAD_STORAGE_KEY = 'bis_ai_unread_convs_v1';
const LAST_CONV_STORAGE_KEY = 'bis_ai_last_conv_v1';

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

export default function AIAssistantPanel({
  hideFloatingTrigger: _hideFloatingTrigger = true,
  sidebarExpanded = false,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    aiModalOpen,
    setAiModalOpen,
    activeGroupId,
    setActiveGroupId,
    groups,
    refreshPlatformState,
    openClassroomReader,
    openChatInMessenger,
  } = usePlatform();
  const activeGroup = useMemo(
    () => (Array.isArray(groups) ? groups.find((g) => g.id === activeGroupId) || null : null),
    [groups, activeGroupId]
  );

  const safeConfirmEnabled = true;
  const [pendingThinking, setPendingThinking] = useState({
    prompt: '',
    mode: 'chat',
    intent: '',
    labelUz: 'Suhbat',
  });
  const [lastSubmittedPrompt, setLastSubmittedPrompt] = useState('');

  const routeMissions = useMemo(
    () => buildRouteAgentMissions(location.pathname, activeGroup),
    [location.pathname, activeGroup]
  );

  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState([]);
  const [activeView, setActiveView] = useState('chat'); // 'chat' | 'history'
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

  // Report modal state (feedback is persisted and automatically learned from on backend)
  const [reportTargetMsg, setReportTargetMsg] = useState(null);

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
    return conv.messages.map((m, idx) => {
      const rawContent = String(m.content || m.text || '');
      const imgMatch = rawContent.match(/^\[\[BIS_IMG:([^\]]+)\]\]\s*\n?/);
      const imageDataUrl = imgMatch ? imgMatch[1].trim() : m.imageDataUrl || undefined;
      const content = imgMatch ? rawContent.slice(imgMatch[0].length) : rawContent;
      return {
        id: m.id || `${conv.id || 'conv'}-${idx}`,
        role: m.role === 'user' ? 'user' : 'assistant',
        content,
        imageDataUrl,
        userPrompt:
          idx > 0 && conv.messages[idx - 1]?.role === 'user'
            ? String(conv.messages[idx - 1].content || conv.messages[idx - 1].text || '').replace(/^\[\[BIS_IMG:[^\]]+\]\]\s*\n?/, '')
            : '',
        sources: Array.isArray(m.sources) ? m.sources : Array.isArray(m.citations) ? m.citations : [],
        actionsExecuted: Array.isArray(m.actionsExecuted) ? m.actionsExecuted : [],
        thinkingSteps: Array.isArray(m.thinkingSteps) ? m.thinkingSteps : [],
        durationSec: typeof m.durationSec === 'number' ? m.durationSec : undefined,
        thinkingSeconds: typeof m.durationSec === 'number' ? m.durationSec : undefined,
        isFresh: false,
      };
    });
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await fetchAIConversations();
      const safeList = (Array.isArray(list) ? [...list] : []).sort((a, b) =>
        String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || ''))
      );
      setConversations(safeList);
      if (!hasAutoRestoredRef.current && !activeConvIdRef.current && !userInteractedRef.current && safeList.length > 0) {
        let lastConvId = '';
        try {
          lastConvId = localStorage.getItem(LAST_CONV_STORAGE_KEY) || '';
        } catch {}
        const match =
          (lastConvId ? safeList.find((c) => c.id === lastConvId) : null) ||
          safeList.find((c) => Array.isArray(c?.messages) && c.messages.length > 0) ||
          null;
        if (match && Array.isArray(match.messages) && match.messages.length > 0) {
          setConversationId(match.id);
          setMessages(mapConversationMessages(match));
        }
      }
      hasAutoRestoredRef.current = true;
    } finally {
      setHistoryLoading(false);
    }
  }, [mapConversationMessages]);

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
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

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

  const handleSend = async (customText, customMode = 'chat', options = {}) => {
    const messageText = (typeof customText === 'string' ? customText : input).trim();
    const currentImage =
      options.imageDataUrl !== undefined
        ? options.imageDataUrl
          ? { dataUrl: options.imageDataUrl, name: 'Rasm' }
          : null
        : typeof customText === 'string'
          ? null
          : attachedImage;
    if ((!messageText && !currentImage) || isLoading) return;

    const finalPrompt = messageText || "Ushbu rasmni ko'rib chiqib qisqa izoh bering.";
    const userMsgId = options.reuseUserMsgId || `u-${Date.now()}`;
    const autoDecision = classifyAutoAgentMode(finalPrompt, Boolean(currentImage));

    if (typeof customText !== 'string') {
      setInput('');
      setAttachedImage(null);
    }
    setErrorBanner('');
    setActiveView('chat');
    setSendingHasImage(Boolean(currentImage));
    setLastSubmittedPrompt(finalPrompt);
    setPendingThinking({
      prompt: finalPrompt,
      mode: autoDecision.mode,
      intent: autoDecision.intent,
      labelUz: autoDecision.labelUz,
    });

    const userMsg = {
      id: userMsgId,
      role: 'user',
      content: finalPrompt,
      imageDataUrl: currentImage?.dataUrl || '',
      failed: false,
    };

    const requestToken = sessionTokenRef.current;
    userInteractedRef.current = true;
    hasAutoRestoredRef.current = true;
    const requestConvId = activeConvIdRef.current || conversationId;
    const baseHistory = Array.isArray(options.baseHistory) ? options.baseHistory : messages;
    const nextHistory = [...baseHistory, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);

    const startedAt = Date.now();
    try {
      const result = await askNvidiaAI({
        prompt: finalPrompt,
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        conversationId: requestConvId,
        mode: customMode,
        agentMode: 'auto',
        currentRoute: location.pathname,
        requireApprovalForExternal: safeConfirmEnabled,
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
      const pendingApprovals = Array.isArray(result?.pendingApprovals)
        ? result.pendingApprovals.map((a) => ({ ...a, status: 'pending' }))
        : [];
      const suggestedFollowUps = Array.isArray(result?.suggestedFollowUps)
        ? result.suggestedFollowUps
        : [];

      if (actionsExecuted.length > 0 && typeof refreshPlatformState === 'function') {
        refreshPlatformState().catch(() => {});
      }

      // Execute autonomous UI clientActions with animated visual AI Cursor ("AI mishkasi")
      if (clientActions.length > 0) {
        runAiCursorActions(clientActions, {
          navigate: (path) => {
            const grpAct = clientActions.find((a) => a.type === 'navigate_route' && a.path === path && a.groupQuery);
            if (grpAct?.groupQuery && Array.isArray(groups) && typeof setActiveGroupId === 'function') {
              const qLow = String(grpAct.groupQuery).toLowerCase();
              const matchedGrp = groups.find(
                (g) =>
                  String(g.id || '').toLowerCase() === qLow ||
                  String(g.name || '').toLowerCase().includes(qLow)
              );
              if (matchedGrp) setActiveGroupId(matchedGrp.id);
            }
            navigate(path);
          },
          onOpenChat: (targetId, tab) => {
            if (typeof openChatInMessenger === 'function' && targetId) {
              openChatInMessenger(targetId, tab);
            } else {
              navigate('/app/messages');
            }
          },
          onOpenBook: (act) => {
            if (typeof openClassroomReader === 'function') {
              openClassroomReader(
                {
                  id: act.bookId || act.catalogSlug || 'catalog-book',
                  title: act.bookTitle || 'Darslik',
                  catalogSlug: act.catalogSlug || '',
                  catalog_slug: act.catalogSlug || '',
                  storagePath: act.storagePath || '',
                  r2_key: act.storagePath || '',
                  fileUrl: act.fileUrl || '',
                  pageOffset: Number(act.pageOffset || 0),
                },
                {
                  initialPage: Math.max(1, Number(act.page) || 1),
                  printedPage: act.printedPage || null,
                  pageOffset: Number(act.pageOffset || 0),
                  catalogSlug: act.catalogSlug || '',
                  unitNumber: act.unitNumber || null,
                  unitTitle: act.unitTitle || '',
                  unitContext: act.unitContext || null,
                }
              );
              setAiModalOpen(false);
            }
          },
        }).catch(() => {});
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
          pendingApprovals,
          suggestedFollowUps,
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
        setMessages((prev) =>
          prev.map((m) => (m.id === userMsgId ? { ...m, failed: true } : m))
        );
        setErrorBanner(err?.message || "Javob olishda xatolik yuz berdi. Qaytadan urinib ko'ring.");
      }
    } finally {
      if (sessionTokenRef.current === requestToken) {
        setIsLoading(false);
        setSendingHasImage(false);
      }
    }
  };

  const handleEditUserMessage = (userMsgId, editedText) => {
    const clean = String(editedText || '').trim();
    if (!clean || isLoading) return;
    const idx = messages.findIndex((m) => m.id === userMsgId);
    if (idx < 0) return;
    const targetMsg = messages[idx];
    const priorHistory = messages.slice(0, idx);
    handleSend(clean, 'chat', {
      baseHistory: priorHistory,
      reuseUserMsgId: targetMsg.id,
      imageDataUrl: targetMsg.imageDataUrl || '',
    });
  };

  const handleResendUserMessage = (userMsgId) => {
    if (isLoading) return;
    const idx = messages.findIndex((m) => m.id === userMsgId);
    if (idx < 0) return;
    const targetMsg = messages[idx];
    const priorHistory = messages.slice(0, idx);
    handleSend(targetMsg.content || '', 'chat', {
      baseHistory: priorHistory,
      reuseUserMsgId: targetMsg.id,
      imageDataUrl: targetMsg.imageDataUrl || '',
    });
  };

  const handleRegenerateAssistant = (assistantMsg) => {
    if (!assistantMsg || isLoading) return;
    const idx = messages.findIndex((m) => m.id === assistantMsg.id);
    if (idx < 0) return;
    // Find nearest preceding user message
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx >= 0) {
      const targetUser = messages[userIdx];
      const priorHistory = messages.slice(0, userIdx);
      handleSend(targetUser.content || '', 'chat', {
        baseHistory: priorHistory,
        reuseUserMsgId: targetUser.id,
        imageDataUrl: targetUser.imageDataUrl || '',
      });
    } else if (assistantMsg.userPrompt) {
      handleSend(assistantMsg.userPrompt, 'chat', {
        baseHistory: messages.slice(0, idx),
      });
    }
  };

  const handleRetryLastFailed = () => {
    if (isLoading) return;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user') {
        handleResendUserMessage(messages[i].id);
        return;
      }
    }
    if (lastSubmittedPrompt) {
      handleSend(lastSubmittedPrompt);
    }
  };

  const handleConfirmApproval = async (msgId, approval) => {
    if (!approval) return;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              pendingApprovals: (m.pendingApprovals || []).map((a) =>
                a.id === approval.id ? { ...a, status: 'executing', errorText: '' } : a
              ),
            }
          : m
      )
    );

    try {
      const res = await confirmAgentAction({
        toolName: approval.toolName,
        arguments: approval.arguments,
        groupId: activeGroupId || '',
      });
      if (typeof refreshPlatformState === 'function') {
        refreshPlatformState().catch(() => {});
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionsExecuted: res.actionCard
                  ? [...(m.actionsExecuted || []), res.actionCard]
                  : m.actionsExecuted || [],
                pendingApprovals: (m.pendingApprovals || []).map((a) =>
                  a.id === approval.id
                    ? {
                        ...a,
                        status: 'approved',
                        resultSummary: res.summaryText || 'Tasdiqlandi va bajarildi',
                      }
                    : a
                ),
              }
            : m
        )
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                pendingApprovals: (m.pendingApprovals || []).map((a) =>
                  a.id === approval.id
                    ? {
                        ...a,
                        status: 'error',
                        errorText: err?.message || 'Amalni bajarishda xatolik',
                      }
                    : a
                ),
              }
            : m
        )
      );
    }
  };

  const handleCancelApproval = (msgId, approvalId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              pendingApprovals: (m.pendingApprovals || []).map((a) =>
                a.id === approvalId ? { ...a, status: 'cancelled' } : a
              ),
            }
          : m
      )
    );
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

  const renderMissionIcon = (iconKey) => {
    const cls = 'w-4 h-4 shrink-0 text-[#4F46E5] dark:text-[#A5B4FC]';
    if (iconKey === 'risk') return <ShieldAlert className={cls} />;
    if (iconKey === 'chat') return <MessageSquare className={cls} />;
    if (iconKey === 'homework') return <ClipboardCheck className={cls} />;
    if (iconKey === 'book') return <BookOpen className={cls} />;
    if (iconKey === 'attendance') return <Calendar className={cls} />;
    if (iconKey === 'finance') return <Wallet className={cls} />;
    return <Compass className={cls} />;
  };

  return (
    <>
      {/* Left-Docked Floating Rounded 4-Corner Autonomous AI Agent Drawer (stays open across all screens on desktop) */}
      {aiModalOpen && (
        <div
          id="aiAssistantBackdrop"
          role="dialog"
          aria-modal="false"
          aria-label="Blue AI Agent"
          onClick={(e) => {
            if (e.target === e.currentTarget && window.innerWidth < 768) {
              setAiModalOpen(false);
            }
          }}
          className={`fixed inset-y-0 right-0 z-[1550] flex justify-start items-stretch bg-slate-950/30 md:bg-transparent md:pointer-events-none p-2.5 sm:p-3.5 transition-[left] duration-200 ${
            sidebarExpanded ? 'left-0 md:left-[64px] lg:left-[256px]' : 'left-0 md:left-[64px]'
          }`}
        >
          <div
            id="aiAssistantWindow"
            className="bis-ai-left-panel pointer-events-auto relative w-full h-full md:w-[460px] lg:w-[500px] max-w-full rounded-[24px] border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#0E1116] shadow-[0_18px_48px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
          >
            {/* Top Header Bar (clean, zero visible page subtitle, zero feedback audit button) */}
            <div className="relative z-20 flex items-center justify-between gap-2 px-3.5 sm:px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0E1116]">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  id="btnAiMobileBack"
                  onClick={() => (activeView !== 'chat' ? setActiveView('chat') : setAiModalOpen(false))}
                  className="md:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  aria-label="Orqaga"
                >
                  <ArrowLeft size={17} />
                </button>

                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#4F46E5] dark:bg-[#5E6AD2] text-white">
                    <Sparkles size={15} strokeWidth={2} />
                  </span>
                  <div className="text-[14.5px] sm:text-[15px] font-bold tracking-tight text-slate-900 dark:text-white truncate leading-tight">
                    Blue Agent
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  id="btnAiNewChat"
                  onClick={handleStartNewChat}
                  title="Yangi suhbat"
                  aria-label="Yangi suhbat"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <SquarePen size={16} />
                </button>

                <button
                  type="button"
                  id="btnAiHistoryToggle"
                  onClick={() => setActiveView((v) => (v === 'history' ? 'chat' : 'history'))}
                  title="Oldingi chatlar"
                  aria-label="Oldingi chatlar"
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    activeView === 'history'
                      ? 'bg-[#4F46E5] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <History size={15} />
                  {conversations.length > 0 && (
                    <span className="tabular-nums text-[11.5px]">{conversations.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  id="btnAiCloseModal"
                  onClick={() => setAiModalOpen(false)}
                  title="Yopish"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                  aria-label="Yopish"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Body: History | Active Chat Canvas */}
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
              ) : (
                <div className="flex-1 flex flex-col min-h-0">
                  {!hasConversation ? (
                    <div className="flex-1 flex flex-col justify-center px-4 sm:px-5 py-6 overflow-y-auto">
                      <div className="flex flex-col items-center text-center mb-5">
                        <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-[#4F46E5] dark:text-[#A5B4FC] border border-indigo-100 dark:border-white/[0.08]">
                          <AssistantBadgeIcon className="w-6 h-6" />
                        </div>
                        <h2 className="text-[19px] font-bold tracking-tight text-slate-900 dark:text-white">
                          Qaysi vazifani bajaray, ustoz?
                        </h2>
                        <p className="mt-1 text-[13.5px] text-slate-500 dark:text-slate-400 max-w-[360px] leading-relaxed">
                          Ekranlarni boshqaraman, darslik ochaman, chatlarni tekshiraman, davomat va uyga vazifalarni yarataman.
                        </p>
                      </div>

                      {/* Screen-Aware Autonomous Agent Missions */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-testid="agent-quick-missions">
                        {routeMissions.map((mission) => (
                          <button
                            key={mission.id}
                            type="button"
                            onClick={() => handleSend(mission.prompt)}
                            disabled={isLoading}
                            className="group text-left rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/80 dark:bg-[#141822] hover:border-indigo-300 dark:hover:border-indigo-400/45 hover:bg-white dark:hover:bg-[#181D2A] p-3 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-500/15">
                                {renderMissionIcon(mission.icon)}
                              </span>
                              <ArrowUpRight
                                size={14}
                                className="text-slate-400 group-hover:text-[#4F46E5] dark:group-hover:text-[#A5B4FC] transition-colors"
                              />
                            </div>
                            <div className="mt-2 text-[13px] font-semibold text-slate-900 dark:text-white leading-snug">
                              {mission.title}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
                              {mission.subtitle}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-5 space-y-6">
                      {messages.map((msg, msgIdx) =>
                        msg.role === 'user' ? (
                          <UserMessageBlock
                            key={msg.id}
                            msg={msg}
                            disabled={isLoading}
                            onEditSubmit={handleEditUserMessage}
                            onResend={handleResendUserMessage}
                          />
                        ) : (
                          <AiMessageBlock
                            key={msg.id}
                            msg={msg}
                            isFresh={Boolean(msg.isFresh)}
                            onFeedback={handleMessageFeedback}
                            onOpenReport={(target) => setReportTargetMsg(target)}
                            onConfirmApproval={handleConfirmApproval}
                            onCancelApproval={handleCancelApproval}
                            onSelectFollowUp={(promptText) => handleSend(promptText)}
                            onRegenerate={handleRegenerateAssistant}
                            showFollowUps={msgIdx === messages.length - 1 && !isLoading}
                          />
                        )
                      )}

                      {isLoading && (
                        <AiThinkingIndicator
                          prompt={pendingThinking.prompt}
                          detectedMode={pendingThinking.mode}
                          detectedIntent={pendingThinking.intent}
                          modeLabel={pendingThinking.labelUz}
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
                      <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12.5px] font-semibold text-rose-700 dark:text-rose-300">
                        <span className="min-w-0 flex-1">{errorBanner}</span>
                        <button
                          type="button"
                          data-testid="btn-ai-error-retry"
                          onClick={handleRetryLastFailed}
                          disabled={isLoading}
                          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-rose-600 dark:bg-rose-500 px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-rose-700 dark:hover:bg-rose-400 transition-colors cursor-pointer"
                        >
                          <RotateCcw size={12} />
                          <span>Qayta urinish</span>
                        </button>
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
                      className="flex items-center gap-2 rounded-full border border-slate-300/90 dark:border-white/[0.12] bg-slate-50/70 dark:bg-[#151922] px-2 py-1.5 focus-within:border-[#4F46E5] dark:focus-within:border-[#818CF8] focus-within:bg-white dark:focus-within:bg-[#171C27] transition-colors"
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
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-[#4F46E5] dark:hover:text-[#A5B4FC] disabled:opacity-40 transition-colors cursor-pointer"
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
                        placeholder={
                          attachedImage
                            ? 'Rasm bo‘yicha savol yozing...'
                            : 'Savol bering yoki vazifa buyuring...'
                        }
                        className="flex-1 bg-transparent text-[14.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 !border-0 !outline-none !ring-0"
                        style={{ outline: 'none', boxShadow: 'none', border: 'none' }}
                        disabled={isLoading}
                      />

                      <button
                        type="submit"
                        id="aiAssistantSendBtn"
                        disabled={(!input.trim() && !attachedImage) || isLoading}
                        className="h-9 w-9 rounded-full bg-[#4F46E5] dark:bg-[#5E6AD2] text-white flex items-center justify-center hover:bg-[#4338CA] dark:hover:bg-[#6B77DF] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                        aria-label="Yuborish"
                      >
                        {isLoading ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <Send size={15} strokeWidth={2.2} />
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
