import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Bold,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code,
  FileText,
  Forward,
  Image as ImageIcon,
  Italic,
  Maximize2,
  Mic,
  Minimize2,
  MoreVertical,
  Paperclip,
  Pause,
  Pin,
  PinOff,
  Play,
  Redo2,
  Search,
  Send,
  Settings,
  Smile,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import { CENTER_STAFF_LIST, GROUP_ROSTERS_BY_ID } from '../platform/mockData';
import MessengerBubble from './components/MessengerBubble';
import { ChatSettingsSubview, FolderEditSubview } from './components/MessengerLeftSubviews';
import {
  ChatItemContextMenu,
  ConfirmDialog,
  ForwardModal,
  MessageContextMenu,
  PinDialog,
} from './components/MessengerDialogs';
import MessengerFullProfile from './components/MessengerFullProfile';
import {
  AUTO_DELETE_OPTIONS,
  EMOJI_CATEGORIES,
  formatVoiceClock,
  getInitials,
  loadChatSettings,
  saveChatSettings,
} from './messengerConstants';
import { getNowTimeStr } from '../../shared/utils/format';

function buildChatDirectory({
  groups,
  allChatStudents,
  chatHistory,
  chatMeta,
  groupPhotosMap,
}) {
  const map = {};

  (groups || []).forEach((g) => {
    const msgs = chatHistory[g.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[g.id] || {};
    const rosterCount = GROUP_ROSTERS_BY_ID[g.id]?.length || 0;
    map[g.id] = {
      id: g.id,
      type: 'group',
      folder: 'channels',
      title: g.id,
      sub: `${g.name} • ${g.room} • ${rosterCount} a'zo`,
      avatar: groupPhotosMap[g.id] || '',
      online: Boolean(g.isLive),
      lastSeen: g.isLive ? 'Dars jonli ketmoqda' : `${g.sched || g.daysUz || ''} • ${g.time}`,
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice ? 'Ovozli xabar' : lastMsg?.isPhoto ? 'Foto' : lastMsg?.docName) ||
        meta.lastText ||
        `${g.name} guruh chati`,
    };
  });

  (allChatStudents || []).forEach((st) => {
    const msgs = chatHistory[st.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[st.id] || {};
    map[st.id] = {
      id: st.id,
      type: 'direct',
      folder: 'direct',
      title: st.name,
      sub: `${st.group} • ${st.level}`,
      avatar: st.avatar,
      online: Boolean(st.online),
      lastSeen: st.lastSeen || 'Yaqinda onlayn edi',
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice ? 'Ovozli xabar' : lastMsg?.isPhoto ? 'Foto' : lastMsg?.docName) ||
        meta.lastText ||
        st.origin ||
        "O'quvchi bilan shaxsiy chat",
    };
  });

  CENTER_STAFF_LIST.forEach((stf) => {
    const msgs = chatHistory[stf.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[stf.id] || {};
    map[stf.id] = {
      id: stf.id,
      type: 'staff',
      folder: 'staff',
      title: stf.name,
      sub: stf.role,
      avatar: stf.avatar,
      online: Boolean(stf.online),
      lastSeen: stf.lastSeen || 'Bugun onlayn',
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice ? 'Ovozli xabar' : lastMsg?.isPhoto ? 'Foto' : lastMsg?.docName) ||
        meta.lastText ||
        stf.role,
    };
  });

  map.saved = {
    id: 'saved',
    type: 'saved',
    folder: 'staff',
    title: 'Saqlangan xabarlar',
    sub: 'Shaxsiy arxiv • Saved Messages',
    avatar: '',
    online: true,
    lastSeen: 'Shaxsiy xotira',
    unreadCount: 0,
    lastMessageTime: chatMeta.saved?.lastMessageTime || 0,
    lastText: chatMeta.saved?.lastText || 'Muhim xabarlar va fayllar arxivi',
  };

  return map;
}

export default function MessengerScreen() {
  const {
    teacher,
    groups,
    allChatStudents,
    msgTabType,
    setMsgTabType,
    activeChatId,
    setActiveChatId,
    chatTheme,
    updateChatTheme,
    chatHistory,
    chatMeta,
    setChatMeta,
    chatPinnedMap,
    chatMutedMap,
    autoDeleteMap,
    setManualUnreadChatId,
    chatFolders,
    chatSharedMedia,
    setChatSharedMedia,
    groupPhotosMap,
    setGroupPhotosMap,
    sendMessageToChat,
    editMessageInChat,
    deleteMessagesInChat,
    toggleReactionInChat,
    clearChatHistory,
    deleteChat,
    toggleChatPin,
    toggleChatMute,
    toggleChatUnread,
    setAutoDeleteForChat,
    saveFolderConfig,
    openImagePreviewModal,
    showToast,
  } = usePlatform();

  // Appearance settings synced to CSS variables
  const [chatSettings, setChatSettings] = useState(loadChatSettings);
  const handleUpdateSettings = useCallback((next) => {
    setChatSettings(next);
    saveChatSettings(next);
  }, []);

  // Layout & Navigation state
  const [leftColWidth, setLeftColWidth] = useState(330);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [leftSubView, setLeftSubView] = useState(null); // null | 'settings' | 'folderEdit'
  const [editingFolderKey, setEditingFolderKey] = useState('channels');
  const [fullProfileOpen, setFullProfileOpen] = useState(false);

  // Search & Filter state
  const [localSearch, setLocalSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');

  // Menus & Popups
  const [dotsMenuOpen, setDotsMenuOpen] = useState(false);
  const [folderMenu, setFolderMenu] = useState(null); // { x, y, folderKey }
  const [chatItemMenu, setChatItemMenu] = useState(null); // { x, y, id, folderKey }
  const [msgContextMenu, setMsgContextMenu] = useState(null); // { x, y, idx, msg }
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [emojiCat, setEmojiCat] = useState('popular');

  // Message actions (Pin, Reply, Edit, Select, Forward, Confirm)
  const [pinnedMsgMap, setPinnedMsgMap] = useState({}); // Record<chatId, { idx, sender, text }>
  const [highlightedIdx, setHighlightedIdx] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null); // { idx, sender, text }
  const [editTarget, setEditTarget] = useState(null); // { idx, text }
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState([]);
  const [forwardMessages, setForwardMessages] = useState(null); // Array<msg> | null
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [pinDialog, setPinDialog] = useState(null); // { idx, msg }

  // Composer & Voice Recording
  const [draftText, setDraftText] = useState('');
  const [draftHistory, setDraftHistory] = useState(['']);
  const [draftHistoryIdx, setDraftHistoryIdx] = useState(0);
  const [isExpandedComposer, setIsExpandedComposer] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [isRecPaused, setIsRecPaused] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);

  // Refs for DOM & cleanup
  const streamRef = useRef(null);
  const inputRef = useRef(null);
  const photoInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const recTimerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const createdAudioUrlsRef = useRef([]);

  // Cleanup all timers, audio URLs, and recording streams on unmount
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop race
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      createdAudioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      createdAudioUrlsRef.current = [];
    };
  }, []);

  // Close menus on outside click / Escape
  useEffect(() => {
    const closeTransientMenus = () => {
      setDotsMenuOpen(false);
      setFolderMenu(null);
      setChatItemMenu(null);
      setMsgContextMenu(null);
      setAttachMenuOpen(false);
      setEmojiMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        closeTransientMenus();
        setForwardMessages(null);
        setConfirmDialog(null);
        setPinDialog(null);
        if (selectMode) {
          setSelectMode(false);
          setSelectedIndices([]);
        }
      }
    };
    window.addEventListener('click', closeTransientMenus);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeTransientMenus);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectMode]);

  // Directory & per-folder lists
  const chatDirectory = useMemo(
    () =>
      buildChatDirectory({
        groups,
        allChatStudents,
        chatHistory,
        chatMeta,
        groupPhotosMap,
      }),
    [groups, allChatStudents, chatHistory, chatMeta, groupPhotosMap]
  );

  const folderRawLists = useMemo(
    () => ({
      channels: (groups || []).map((g) => chatDirectory[g.id]).filter(Boolean),
      direct: (allChatStudents || []).map((s) => chatDirectory[s.id]).filter(Boolean),
      staff: CENTER_STAFF_LIST.map((stf) => chatDirectory[stf.id]).filter(Boolean),
    }),
    [groups, allChatStudents, chatDirectory]
  );

  const folderUnreadBadges = useMemo(() => {
    const counts = { channels: 0, direct: 0, staff: 0 };
    (['channels', 'direct', 'staff']).forEach((key) => {
      const excluded = chatFolders[key]?.excluded || [];
      counts[key] = folderRawLists[key]
        .filter((item) => !excluded.includes(item.id))
        .reduce((sum, item) => sum + (item.unreadCount || 0), 0);
    });
    return counts;
  }, [folderRawLists, chatFolders]);

  const visibleChats = useMemo(() => {
    const excluded = chatFolders[msgTabType]?.excluded || [];
    const q = localSearch.trim().toLowerCase();
    return folderRawLists[msgTabType]
      .filter((item) => {
        if (excluded.includes(item.id)) return false;
        if (unreadOnly && (item.unreadCount || 0) <= 0) return false;
        if (q) {
          const hay = `${item.title} ${item.sub} ${item.lastText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pinA = chatPinnedMap[a.id] ? 1 : 0;
        const pinB = chatPinnedMap[b.id] ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;
        return (b.lastMessageTime || 0) - (a.lastMessageTime || 0);
      });
  }, [folderRawLists, chatFolders, msgTabType, unreadOnly, localSearch, chatPinnedMap]);

  const activeChat =
    chatDirectory[activeChatId] ||
    visibleChats[0] ||
    folderRawLists.channels[0] ||
    null;

  const activeMessages = useMemo(() => {
    if (!activeChat) return [];
    const list = chatHistory[activeChat.id] || [];
    if (list.length > 0) return list;
    if (chatMeta[activeChat.id]?.lastText && activeChat.id !== 'saved') {
      return [
        {
          sender: activeChat.title,
          role: activeChat.sub,
          avatar: activeChat.avatar,
          mine: false,
          date: 'Bugun, 24-Oktyabr',
          time: '13:55',
          text: chatMeta[activeChat.id].lastText,
        },
      ];
    }
    return [];
  }, [activeChat, chatHistory, chatMeta]);

  const displayedMessages = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!inChatSearchOpen || !q) return activeMessages.map((msg, idx) => ({ msg, idx }));
    return activeMessages
      .map((msg, idx) => ({ msg, idx }))
      .filter(({ msg }) => String(msg.text || msg.docName || '').toLowerCase().includes(q));
  }, [activeMessages, inChatSearchOpen, inChatSearchQuery]);

  // Auto-scroll to bottom when opening a chat or new message arrives
  const scrollToBottom = useCallback((smooth = true) => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  useEffect(() => {
    scrollToBottom(false);
    setSelectMode(false);
    setSelectedIndices([]);
    setReplyTarget(null);
    setEditTarget(null);
    setFullProfileOpen(false);
    setInChatSearchOpen(false);
    setInChatSearchQuery('');
  }, [activeChatId, scrollToBottom]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    if (nearBottom) scrollToBottom(true);
  }, [activeMessages.length, scrollToBottom]);

  const handleStreamScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 120);
  };

  const scrollToMessage = useCallback((idx) => {
    const row = document.getElementById(`msg-row-${idx}`);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedIdx(idx);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedIdx(null), 1600);
  }, []);

  // Select chat handler
  const handleSelectChat = useCallback(
    (chatId) => {
      setActiveChatId(chatId);
      setMobileChatOpen(true);
      setFullProfileOpen(false);
      setManualUnreadChatId((prev) => (prev === chatId ? null : prev));
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: { ...(prev[chatId] || {}), unreadCount: 0 },
      }));
    },
    [setActiveChatId, setManualUnreadChatId, setChatMeta]
  );

  // Left panel horizontal drag resizer
  const startResizeLeftCol = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftColWidth;
    const onMove = (ev) => {
      const next = Math.max(260, Math.min(480, startW + (ev.clientX - startX)));
      setLeftColWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Draft input helpers
  const pushDraftChange = useCallback(
    (nextVal) => {
      setDraftText(nextVal);
      setDraftHistory((prev) => {
        const sliced = prev.slice(0, draftHistoryIdx + 1);
        const nextArr = [...sliced.slice(-24), nextVal];
        setDraftHistoryIdx(nextArr.length - 1);
        return nextArr;
      });
    },
    [draftHistoryIdx]
  );

  const handleUndoDraft = () => {
    if (draftHistoryIdx <= 0) return;
    const nextIdx = draftHistoryIdx - 1;
    setDraftHistoryIdx(nextIdx);
    setDraftText(draftHistory[nextIdx] ?? '');
  };

  const handleRedoDraft = () => {
    if (draftHistoryIdx >= draftHistory.length - 1) return;
    const nextIdx = draftHistoryIdx + 1;
    setDraftHistoryIdx(nextIdx);
    setDraftText(draftHistory[nextIdx] ?? '');
  };

  const applyFormatMarker = (marker) => {
    const textarea = inputRef.current;
    if (!textarea) {
      pushDraftChange(`${draftText}${marker}matn${marker}`);
      return;
    }
    const start = textarea.selectionStart ?? draftText.length;
    const end = textarea.selectionEnd ?? draftText.length;
    const selected = draftText.slice(start, end) || 'matn';
    const next = `${draftText.slice(0, start)}${marker}${selected}${marker}${draftText.slice(end)}`;
    pushDraftChange(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    });
  };

  const insertEmojiAtCursor = (emoji) => {
    const textarea = inputRef.current;
    if (!textarea) {
      pushDraftChange(`${draftText}${emoji}`);
      return;
    }
    const start = textarea.selectionStart ?? draftText.length;
    const end = textarea.selectionEnd ?? draftText.length;
    const next = `${draftText.slice(0, start)}${emoji}${draftText.slice(end)}`;
    pushDraftChange(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const pos = start + emoji.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  // Send / Save Edit message
  const handleSendTextMessage = (e) => {
    e?.preventDefault();
    if (!activeChat) return;
    const trimmed = draftText.trim();
    if (!trimmed) return;

    if (editTarget) {
      editMessageInChat(activeChat.id, editTarget.idx, trimmed);
      setEditTarget(null);
    } else {
      const payload = { text: trimmed };
      if (replyTarget) {
        payload.replyTo = replyTarget;
        setReplyTarget(null);
      }
      sendMessageToChat(activeChat.id, payload);
      setTimeout(() => scrollToBottom(true), 40);
    }

    pushDraftChange('');
    setIsExpandedComposer(false);
    setEmojiMenuOpen(false);
  };

  // Voice recording controls
  const stopVoiceHardware = () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    setIsRecording(true);
    setIsRecPaused(false);
    setRecSeconds(0);
    mediaChunksRef.current = [];

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data?.size > 0) mediaChunksRef.current.push(ev.data);
        };
        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } catch {
        // Fallback timer mode when mic permission unavailable
      }
    }

    recTimerRef.current = setInterval(() => {
      setRecSeconds((prev) => prev + 1);
    }, 1000);
  };

  const toggleVoicePause = () => {
    setIsRecPaused((prev) => {
      const next = !prev;
      if (next) {
        if (recTimerRef.current) clearInterval(recTimerRef.current);
        if (mediaRecorderRef.current?.state === 'recording') {
          try {
            mediaRecorderRef.current.pause();
          } catch {
            // Ignore pause error
          }
        }
      } else {
        recTimerRef.current = setInterval(() => {
          setRecSeconds((s) => s + 1);
        }, 1000);
        if (mediaRecorderRef.current?.state === 'paused') {
          try {
            mediaRecorderRef.current.resume();
          } catch {
            // Ignore resume error
          }
        }
      }
      return next;
    });
  };

  const cancelVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop race
      }
    }
    mediaRecorderRef.current = null;
    mediaChunksRef.current = [];
    stopVoiceHardware();
    setIsRecording(false);
    setIsRecPaused(false);
    setRecSeconds(0);
  };

  const sendVoiceRecording = () => {
    if (!activeChat) return;
    const finalSec = Math.max(1, recSeconds);
    const durStr = formatVoiceClock(finalSec);
    const chatTargetId = activeChat.id;

    const finalizeMessage = (voiceSrc) => {
      sendMessageToChat(chatTargetId, {
        isVoice: true,
        voiceDur: durStr,
        voiceSeconds: finalSec,
        voiceSrc: voiceSrc || undefined,
      });
      setChatSharedMedia((prev) => [
        {
          type: 'voice',
          title: `${teacher.name} — Ovozli xabar (${durStr})`,
          size: `${Math.max(48, finalSec * 16)} KB`,
          date: `Bugun, ${getNowTimeStr()}`,
        },
        ...prev,
      ]);
      showToast(`Ovozli xabar yuborildi (${durStr})`);
      setTimeout(() => scrollToBottom(true), 40);
    };

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, { type: 'audio/webm' });
        let url = '';
        if (blob.size > 0) {
          url = URL.createObjectURL(blob);
          createdAudioUrlsRef.current.push(url);
        }
        finalizeMessage(url);
      };
      try {
        recorder.stop();
      } catch {
        finalizeMessage('');
      }
    } else {
      finalizeMessage('');
    }

    mediaRecorderRef.current = null;
    stopVoiceHardware();
    setIsRecording(false);
    setIsRecPaused(false);
    setRecSeconds(0);
  };

  // File / Photo upload
  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeChat) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        sendMessageToChat(activeChat.id, {
          isPhoto: true,
          photoUrl: reader.result,
          photoTitle: file.name,
          text: draftText.trim() || undefined,
        });
        setChatSharedMedia((prev) => [
          {
            type: 'photo',
            title: file.name,
            url: reader.result,
            date: `Bugun, ${getNowTimeStr()}`,
          },
          ...prev,
        ]);
        if (draftText.trim()) pushDraftChange('');
        setTimeout(() => scrollToBottom(true), 40);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
    setAttachMenuOpen(false);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeChat) return;
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    sendMessageToChat(activeChat.id, {
      isDoc: true,
      docName: file.name,
      docSize: sizeLabel,
    });
    setChatSharedMedia((prev) => [
      {
        type: 'file',
        title: file.name,
        size: sizeLabel,
        date: `Bugun, ${getNowTimeStr()}`,
      },
      ...prev,
    ]);
    e.target.value = '';
    setAttachMenuOpen(false);
    setTimeout(() => scrollToBottom(true), 40);
  };

  // Forward targets list
  const forwardTargets = useMemo(() => {
    const grp = folderRawLists.channels.map((item) => ({ ...item, category: 'groups' }));
    const dm = [...folderRawLists.direct, ...folderRawLists.staff].map((item) => ({
      ...item,
      category: 'direct',
    }));
    return [...grp, ...dm];
  }, [folderRawLists]);

  const handleConfirmForward = (targetId, targetTitle) => {
    if (!forwardMessages || forwardMessages.length === 0) return;
    forwardMessages.forEach((m) => {
      sendMessageToChat(targetId, {
        text: m.text,
        isPhoto: m.isPhoto,
        photoUrl: m.photoUrl,
        photoTitle: m.photoTitle,
        isDoc: m.isDoc,
        docName: m.docName,
        docSize: m.docSize,
        isVoice: m.isVoice,
        voiceDur: m.voiceDur,
        voiceSeconds: m.voiceSeconds,
        voiceSrc: m.voiceSrc,
        forwardedFrom: m.sender || activeChat?.title || 'Chat',
      });
    });
    setForwardMessages(null);
    setSelectMode(false);
    setSelectedIndices([]);
    showToast(`Xabar «${targetTitle}» ga yuborildi`);
  };

  const activePinnedMsg = activeChat ? pinnedMsgMap[activeChat.id] : null;
  const activeAutoDelete = activeChat ? autoDeleteMap[activeChat.id] || "O'chirilgan" : "O'chirilgan";
  const isSendMode = draftText.trim().length > 0 || Boolean(editTarget);

  // Build custom appearance inline style tokens
  const shellCustomVars = useMemo(() => {
    const vars = {
      '--chat-font-size': `${chatSettings.fontSize || 15}px`,
    };
    if (chatSettings.bubbleMine) vars['--custom-chat-bubble-mine'] = chatSettings.bubbleMine;
    if (chatSettings.bubbleTheirs) vars['--custom-chat-bubble-theirs'] = chatSettings.bubbleTheirs;
    if (chatSettings.headerBg) vars['--custom-chat-header-bg'] = chatSettings.headerBg;
    if (chatSettings.inputBg) vars['--custom-chat-input-bg'] = chatSettings.inputBg;
    return vars;
  }, [chatSettings]);

  const showExpandCornerBtn = draftText.length >= 42 || draftText.includes('\n');

  return (
    <section className="screen-view active" id="screen-messages">
      <div
        id="qimmatChatShell"
        style={shellCustomVars}
        className={`qimmat-chat-shell ${
          chatTheme === 'day' ? 'theme-chat-day' : 'theme-chat-slate'
        } ${mobileChatOpen ? 'mobile-chat-open' : ''}`}
      >
        {/* ================= CHAP USTUN (CHATLAR RO'YXATI / SOZLAMALAR) ================= */}
        <aside
          id="msgColLeft"
          className="msg-col-left"
          style={{ width: `${leftColWidth}px` }}
        >
          {leftSubView === 'settings' ? (
            <ChatSettingsSubview
              settings={chatSettings}
              onUpdateSettings={handleUpdateSettings}
              chatTheme={chatTheme}
              onChangeChatTheme={updateChatTheme}
              onBack={() => setLeftSubView(null)}
              onToast={showToast}
            />
          ) : leftSubView === 'folderEdit' ? (
            <FolderEditSubview
              folderKey={editingFolderKey}
              folderConfig={chatFolders[editingFolderKey]}
              allItems={folderRawLists[editingFolderKey] || []}
              onSave={saveFolderConfig}
              onBack={() => setLeftSubView(null)}
            />
          ) : (
            <div id="leftPanelListContainer" className="flex h-full flex-col">
              <div className="chat-left-top p-3 pb-2">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="chat-left-heading flex items-center gap-2 text-[17px] font-extrabold">
                    <span>Xabarlar</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      id="btnOpenChatSettingsModal"
                      onClick={() => setLeftSubView('settings')}
                      title="Chat sozlamalari"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-500/20 text-slate-400 transition hover:border-[#8774E1] hover:text-[#8774E1]"
                    >
                      <Settings size={16} />
                    </button>
                  </div>
                </div>

                {/* Qidiruv */}
                <div className="chat-local-search">
                  <Search size={14} />
                  <input
                    type="text"
                    value={localSearch}
                    onChange={(e) => setLocalSearch(e.target.value)}
                    placeholder="Guruh, o'quvchi yoki ustoz qidirish..."
                  />
                  {localSearch && (
                    <button
                      type="button"
                      onClick={() => setLocalSearch('')}
                      className="opacity-70 hover:opacity-100"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* 3 ta Folder tab (o'ng tugma bilan sozlash mumkin) */}
                <div id="msgTypeSwitch" className="chat-tabs-bar relative">
                  {(['channels', 'direct', 'staff']).map((key) => {
                    const isActive = msgTabType === key;
                    const badgeCount = folderUnreadBadges[key] || 0;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMsgTabType(key)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setFolderMenu({ x: e.clientX, y: e.clientY, folderKey: key });
                        }}
                        className={`day-pill-btn flex items-center justify-center gap-1 ${
                          isActive ? 'active' : ''
                        }`}
                      >
                        <span className="truncate">{chatFolders[key]?.name || key}</span>
                        {badgeCount > 0 && (
                          <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#8774E1] px-1 text-[10px] font-bold text-white">
                            {badgeCount}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {folderMenu && (
                    <div
                      id="folderPopupMenu"
                      className="folder-popup-menu open"
                      style={{
                        position: 'fixed',
                        left: `${Math.min(folderMenu.x, window.innerWidth - 230)}px`,
                        top: `${Math.min(folderMenu.y, window.innerHeight - 130)}px`,
                        right: 'auto',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="chat-dots-item"
                        onClick={() => {
                          setEditingFolderKey(folderMenu.folderKey);
                          setLeftSubView('folderEdit');
                          setFolderMenu(null);
                        }}
                      >
                        <Settings size={15} />
                        <span>Bo&apos;limni tahrirlash</span>
                      </button>
                      <button
                        type="button"
                        className="chat-dots-item"
                        onClick={() => {
                          setUnreadOnly((prev) => !prev);
                          setFolderMenu(null);
                        }}
                      >
                        <Bell size={15} />
                        <span>
                          {unreadOnly ? "Barchasini ko'rsatish" : "Faqat o'qilmaganlar"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {unreadOnly && (
                  <div
                    id="unreadChatsOnlyBanner"
                    className="mt-2 flex items-center justify-between rounded-xl bg-[#8774E1]/15 px-3 py-1.5 text-[11.5px] font-semibold text-[#A5B4FC]"
                  >
                    <span>Faqat o&apos;qilmagan chatlar</span>
                    <button
                      type="button"
                      onClick={() => setUnreadOnly(false)}
                      className="underline hover:text-white"
                    >
                      Hammasi
                    </button>
                  </div>
                )}
              </div>

              {/* Chatlar ro'yxati */}
              <div id="msgChannelsList" className="chat-channels-scroll px-2 pb-4">
                {visibleChats.map((item) => {
                  const isActive = activeChat?.id === item.id;
                  const isPinned = Boolean(chatPinnedMap[item.id]);
                  const isMuted = Boolean(chatMutedMap[item.id]);
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectChat(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectChat(item.id);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setChatItemMenu({
                          x: e.clientX,
                          y: e.clientY,
                          id: item.id,
                          folderKey: msgTabType,
                        });
                      }}
                      className={`channel-item mb-1 flex cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2.5 transition ${
                        isActive ? 'active' : ''
                      }`}
                    >
                      <div className="chat-avatar-circle">
                        {item.avatar ? (
                          <img src={item.avatar} alt={item.title} />
                        ) : (
                          getInitials(item.title)
                        )}
                        {item.online && <span className="chat-online-dot" />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1">
                            <span className="truncate text-[13.5px] font-bold">
                              {item.title}
                            </span>
                            {isMuted && <BellOff size={12} className="shrink-0 opacity-60" />}
                          </div>
                          {isPinned && <Pin size={12} className="shrink-0 text-[#8774E1]" />}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate text-[12px] opacity-70">{item.lastText}</span>
                          {item.unreadCount > 0 && (
                            <span className="chat-unread-badge inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#8774E1] px-1.5 text-[11px] font-bold text-white">
                              {item.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {visibleChats.length === 0 && (
                  <div className="px-4 py-10 text-center text-[12.5px] opacity-60">
                    Bu bo&apos;limda chat topilmadi
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* RESIZER */}
        <div
          id="chatLeftResizer"
          className="chat-col-resizer"
          onMouseDown={startResizeLeftCol}
          title="Kenglikni sozlash"
        />

        {/* ================= MARKAZIY OYNA (SUHBAT / PROFIL) ================= */}
        <main id="msgColCenter" className="msg-col-center relative overflow-hidden">
          {activeChat ? (
            <>
              {/* Suzib turuvchi yuqori kapsula */}
              <header id="chatTopHeaderBar" className="chat-center-header">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMobileChatOpen(false);
                    }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-500/20 md:hidden"
                    aria-label="Ro'yxatga qaytish"
                  >
                    <ArrowLeft size={17} />
                  </button>

                  <div
                    id="chatTopHeaderClickable"
                    onClick={() => setFullProfileOpen((prev) => !prev)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                  >
                    <div id="activeChatAvatarBox" className="chat-avatar-circle !h-9 !w-9 !text-[12px]">
                      {activeChat.avatar ? (
                        <img src={activeChat.avatar} alt={activeChat.title} />
                      ) : (
                        getInitials(activeChat.title)
                      )}
                      {activeChat.online && <span className="chat-online-dot !h-2.5 !w-2.5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span id="activeChatTitle" className="truncate text-[14px] font-bold">
                          {activeChat.title}
                        </span>
                        {chatMutedMap[activeChat.id] && (
                          <BellOff size={13} className="shrink-0 opacity-60" />
                        )}
                      </div>
                      <div id="activeChatSub" className="chat-header-sub truncate">
                        <span>{activeChat.online ? activeChat.lastSeen : activeChat.sub}</span>
                        {activeAutoDelete !== "O'chirilgan" && (
                          <span className="rounded-full bg-[#8774E1]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#A5B4FC]">
                            {activeAutoDelete}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* O'ng tugmalar */}
                <div className="relative flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setInChatSearchOpen((prev) => !prev)}
                    className="chat-header-dots-btn"
                    title="Chat ichida qidirish"
                  >
                    <Search size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFullProfileOpen((prev) => !prev)}
                    className="chat-header-dots-btn"
                    title="Ma'lumotlar va a'zolar"
                  >
                    <Users size={16} />
                  </button>
                  <button
                    type="button"
                    id="btnChatHeaderDots"
                    onClick={() => setDotsMenuOpen((prev) => !prev)}
                    className="chat-header-dots-btn"
                    title="Chat menyusi"
                  >
                    <MoreVertical size={17} />
                  </button>

                  {/* 3-nuqta ochiladigan menyu */}
                  {dotsMenuOpen && (
                    <div className="chat-dots-dropdown open">
                      <button
                        type="button"
                        className="chat-dots-item"
                        onClick={() => {
                          toggleChatMute(activeChat.id);
                          setDotsMenuOpen(false);
                        }}
                      >
                        {chatMutedMap[activeChat.id] ? <Bell size={15} /> : <BellOff size={15} />}
                        <span>
                          {chatMutedMap[activeChat.id] ? 'Ovozni yoqish' : "Ovozni o'chirish"}
                        </span>
                      </button>

                      {/* Avto-o'chirish hover submenu */}
                      <div id="autoDeleteMenuWrap" className="relative">
                        <button
                          type="button"
                          className="chat-dots-item justify-between"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="flex items-center gap-2">
                            <Clock size={15} />
                            <span>Avto-o&apos;chirish</span>
                          </span>
                          <ChevronLeft size={14} className="opacity-65" />
                        </button>
                        <div className="auto-delete-flyout">
                          {AUTO_DELETE_OPTIONS.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              className="chat-dots-item justify-between"
                              onClick={() => {
                                setAutoDeleteForChat(activeChat.id, opt);
                                setDotsMenuOpen(false);
                              }}
                            >
                              <span>{opt}</span>
                              {activeAutoDelete === opt && (
                                <span className="h-2 w-2 rounded-full bg-[#8774E1]" />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="chat-dots-item"
                        onClick={() => {
                          setSelectMode(true);
                          setDotsMenuOpen(false);
                        }}
                      >
                        <ChevronRight size={15} />
                        <span>Xabarlarni tanlash</span>
                      </button>

                      <button
                        type="button"
                        className="chat-dots-item"
                        onClick={() => {
                          setDotsMenuOpen(false);
                          setConfirmDialog({
                            type: 'clear',
                            chatId: activeChat.id,
                            title: 'Tarixni tozalash',
                            message: `«${activeChat.title}» chatidagi barcha xabarlar tozalansinmi?`,
                            confirmLabel: 'Tozalash',
                          });
                        }}
                      >
                        <Trash2 size={15} />
                        <span>Tarixni tozalash</span>
                      </button>

                      {activeChat.id !== 'saved' && (
                        <button
                          type="button"
                          className="chat-dots-item danger"
                          onClick={() => {
                            setDotsMenuOpen(false);
                            setConfirmDialog({
                              type: 'deleteChat',
                              chatId: activeChat.id,
                              folderKey: activeChat.folder || msgTabType,
                              title: "Chatni o'chirish",
                              message: `«${activeChat.title}» chati ro'yxatdan o'chirilsinmi?`,
                              confirmLabel: "O'chirish",
                            });
                          }}
                        >
                          <Trash2 size={15} />
                          <span>Chatni o&apos;chirish</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </header>

              {/* In-chat Search bar */}
              {inChatSearchOpen && !fullProfileOpen && (
                <div className="absolute left-1/2 top-[62px] z-[46] flex w-[min(660px,calc(100%-32px))] -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-500/25 bg-[#1E2436] px-3 py-2 shadow-lg">
                  <Search size={14} className="text-slate-400" />
                  <input
                    type="text"
                    value={inChatSearchQuery}
                    onChange={(e) => setInChatSearchQuery(e.target.value)}
                    placeholder="Chat xabarlari ichidan qidirish..."
                    className="w-full bg-transparent text-[13px] text-white outline-none placeholder:text-slate-400"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setInChatSearchOpen(false);
                      setInChatSearchQuery('');
                    }}
                    className="text-slate-400 hover:text-white"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              {/* Qadalgan xabar paneli */}
              {!fullProfileOpen && activePinnedMsg && (
                <div
                  id="chatPinnedMessageBanner"
                  onClick={() => scrollToMessage(activePinnedMsg.idx)}
                  className="tg-pinned-bar visible mt-[60px]"
                >
                  <span className="tg-pinned-icon">
                    <Pin size={15} />
                  </span>
                  <div className="tg-pinned-text">
                    <div className="tg-pinned-label">Qadalgan xabar • {activePinnedMsg.sender}</div>
                    <div className="tg-pinned-preview">{activePinnedMsg.text}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPinnedMsgMap((prev) => {
                        const next = { ...prev };
                        delete next[activeChat.id];
                        return next;
                      });
                      showToast('Xabar qadashdan olindi');
                    }}
                    className="tg-pinned-close"
                    title="Qadashdan olish"
                  >
                    <PinOff size={14} />
                  </button>
                </div>
              )}

              {/* To'liq profil ko'rinishi YOKI xabarlar oqimi */}
              {fullProfileOpen ? (
                <MessengerFullProfile
                  chat={activeChat}
                  isMuted={Boolean(chatMutedMap[activeChat.id])}
                  sharedMedia={chatSharedMedia}
                  messages={activeMessages}
                  onClose={() => setFullProfileOpen(false)}
                  onToggleMute={toggleChatMute}
                  onRequestClearHistory={(chatId) =>
                    setConfirmDialog({
                      type: 'clear',
                      chatId,
                      title: 'Tarixni tozalash',
                      message: 'Barcha yozishmalarni tozalashni tasdiqlaysizmi?',
                      confirmLabel: 'Tozalash',
                    })
                  }
                  onUpdateGroupPhoto={(chatId, dataUrl) => {
                    setGroupPhotosMap((prev) => ({ ...prev, [chatId]: dataUrl }));
                    showToast('Guruh rasmi yangilandi');
                  }}
                  onOpenImage={openImagePreviewModal}
                  onSelectDirectChat={(studentId) => {
                    setMsgTabType('direct');
                    handleSelectChat(studentId);
                  }}
                />
              ) : (
                <>
                  {/* XABARLAR OQIMI */}
                  <div
                    id="chatMessagesStream"
                    ref={streamRef}
                    onScroll={handleStreamScroll}
                    className="chat-messages-stream"
                    style={
                      activePinnedMsg ? { paddingTop: '14px' } : undefined
                    }
                  >
                    {displayedMessages.map(({ msg, idx }, arrayPos) => {
                      const prevDate =
                        arrayPos > 0 ? displayedMessages[arrayPos - 1].msg?.date : null;
                      return (
                        <MessengerBubble
                          key={`${activeChat.id}-${idx}`}
                          idx={idx}
                          msg={msg}
                          prevDate={prevDate}
                          isGroupChat={activeChat.type === 'group'}
                          selectMode={selectMode}
                          isSelected={selectedIndices.includes(idx)}
                          isHighlighted={highlightedIdx === idx}
                          onToggleSelect={(rowIdx) => {
                            setSelectedIndices((prev) =>
                              prev.includes(rowIdx)
                                ? prev.filter((item) => item !== rowIdx)
                                : [...prev, rowIdx]
                            );
                          }}
                          onContextMenu={(e, rowIdx, targetMsg) => {
                            setMsgContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              idx: rowIdx,
                              msg: targetMsg,
                            });
                          }}
                          onScrollToMessage={scrollToMessage}
                          onToggleReaction={(rowIdx, emoji) =>
                            toggleReactionInChat(activeChat.id, rowIdx, emoji)
                          }
                          onOpenImage={openImagePreviewModal}
                        />
                      );
                    })}

                    {displayedMessages.length === 0 && (
                      <div className="my-auto py-16 text-center text-[13px] opacity-60">
                        {inChatSearchOpen && inChatSearchQuery
                          ? "Qidiruv bo'yicha xabar topilmadi"
                          : "Hozircha xabar yo'q. Suhbatni boshlash uchun pastga yozing."}
                      </div>
                    )}
                  </div>

                  {/* Pastga tushish tugmasi */}
                  <button
                    type="button"
                    id="chatScrollToBottomBtn"
                    onClick={() => scrollToBottom(true)}
                    className={`tg-scroll-bottom-btn ${showScrollBottom ? 'visible' : ''}`}
                    aria-label="Eng pastga tushish"
                  >
                    <ChevronDown size={20} />
                  </button>

                  {/* Tanlash paneli YOKI Xabar yozish maydoni */}
                  {selectMode ? (
                    <div id="chatSelectActionBar" className="tg-select-floating-bar">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectMode(false);
                            setSelectedIndices([]);
                          }}
                          className="tg-select-close-btn"
                          aria-label="Tanlashni yopish"
                        >
                          <X size={18} />
                        </button>
                        <span className="text-[13.5px] font-bold text-white">
                          {selectedIndices.length} ta tanlandi
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={selectedIndices.length === 0}
                          onClick={() => {
                            const msgs = selectedIndices
                              .slice()
                              .sort((a, b) => a - b)
                              .map((i) => activeMessages[i])
                              .filter(Boolean);
                            if (msgs.length > 0) setForwardMessages(msgs);
                          }}
                          className="tg-select-action-btn disabled:opacity-40"
                        >
                          <Forward size={16} />
                          <span>Yuborish</span>
                        </button>
                        <button
                          type="button"
                          disabled={selectedIndices.length === 0}
                          onClick={() => {
                            setConfirmDialog({
                              type: 'deleteMsgs',
                              chatId: activeChat.id,
                              indices: selectedIndices,
                              title: "Xabarlarni o'chirish",
                              message: `Tanlangan ${selectedIndices.length} ta xabar o'chirilsinmi?`,
                              confirmLabel: "O'chirish",
                            });
                          }}
                          className="tg-select-action-btn danger disabled:opacity-40"
                        >
                          <Trash2 size={16} />
                          <span>O&apos;chirish</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Reply / Edit Banner */}
                      {(replyTarget || editTarget) && (
                        <div
                          id="chatComposeStateBanner"
                          className="tg-reply-composer-banner active"
                        >
                          <span className="tg-reply-icon-wrap text-[#8774E1]">
                            {editTarget ? <Code size={16} /> : <Forward size={16} />}
                          </span>
                          <span className="tg-reply-bar-accent" />
                          <div className="tg-reply-content-box">
                            <div className="tg-reply-title">
                              {editTarget
                                ? 'Xabarni tahrirlash'
                                : `${replyTarget.sender} ga javob`}
                            </div>
                            <div className="tg-reply-preview">
                              {editTarget ? editTarget.text : replyTarget.text}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTarget(null);
                              if (editTarget) {
                                setEditTarget(null);
                                pushDraftChange('');
                              }
                            }}
                            className="tg-reply-cancel-btn"
                            aria-label="Bekor qilish"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      )}

                      {/* COMPOSER YOKI OVOZ YOZISH PANELI */}
                      {isRecording ? (
                        <div className="chat-input-bar">
                          <div id="chatVoiceRecorderBar" className="tg-voice-recorder-bar flex-1">
                            <button
                              type="button"
                              onClick={cancelVoiceRecording}
                              className="tg-voice-trash-btn"
                              title="Bekor qilish"
                            >
                              <Trash2 size={18} />
                            </button>

                            <div className="tg-voice-center-capsule">
                              <span
                                className="tg-voice-rec-dot"
                                style={isRecPaused ? { animationPlayState: 'paused' } : undefined}
                              />
                              <div className="tg-voice-rec-waves">
                                {Array.from({ length: 12 }).map((_, i) => (
                                  <span
                                    key={i}
                                    className="wave-bar"
                                    style={
                                      isRecPaused ? { animationPlayState: 'paused' } : undefined
                                    }
                                  />
                                ))}
                              </div>
                              <span className="tg-voice-rec-timer">
                                {formatVoiceClock(recSeconds)}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={toggleVoicePause}
                              className="tg-voice-pause-btn"
                              title={isRecPaused ? 'Davom ettirish' : 'Pauza'}
                            >
                              {isRecPaused ? <Play size={16} /> : <Pause size={16} />}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={sendVoiceRecording}
                            className="tg-circle-send-btn mode-send"
                            title="Ovozli xabarni yuborish"
                          >
                            <Send id="iconSendPlaneSvg" size={19} />
                            <Mic id="iconMicSvg" size={20} />
                          </button>
                        </div>
                      ) : (
                        <form id="chatSendForm" onSubmit={handleSendTextMessage} className="chat-input-bar">
                          <div className="flex min-w-0 flex-1 flex-col">
                            {/* Kengaytirilgan muharrir tepasi */}
                            <div
                              className={`composer-expanded-topbar rounded-t-2xl border border-b-0 border-white/10 bg-[#212121] px-2 ${
                                isExpandedComposer ? 'visible' : ''
                              }`}
                            >
                              <div className="composer-fmt-group">
                                <button
                                  type="button"
                                  onClick={handleUndoDraft}
                                  className="composer-fmt-btn"
                                  title="Ortga qaytarish"
                                >
                                  <Undo2 size={15} />
                                </button>
                                <button
                                  type="button"
                                  onClick={handleRedoDraft}
                                  className="composer-fmt-btn"
                                  title="Oldinga qaytarish"
                                >
                                  <Redo2 size={15} />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => setIsExpandedComposer(false)}
                                className="composer-fmt-btn"
                                title="Kichraytirish"
                              >
                                <Minimize2 size={15} />
                              </button>
                            </div>

                            {/* Asosiy kapsula */}
                            <div
                              className={`composer-main-capsule relative ${
                                isExpandedComposer ? 'expanded-mode' : ''
                              }`}
                            >
                              {/* Fayl biriktirish */}
                              <div className="relative" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  id="btnChatAttach"
                                  onClick={() => {
                                    setAttachMenuOpen((prev) => !prev);
                                    setEmojiMenuOpen(false);
                                  }}
                                  className="chat-attach-btn"
                                  title="Fayl yoki rasm biriktirish"
                                >
                                  <Paperclip size={18} />
                                </button>

                                {attachMenuOpen && (
                                  <div className="chat-attach-popup open">
                                    <button
                                      type="button"
                                      onClick={() => photoInputRef.current?.click()}
                                      className="chat-dots-item"
                                    >
                                      <ImageIcon size={15} />
                                      <span>Foto yoki Video</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => fileInputRef.current?.click()}
                                      className="chat-dots-item"
                                    >
                                      <FileText size={15} />
                                      <span>Hujjat / Fayl</span>
                                    </button>
                                  </div>
                                )}

                                <input
                                  ref={photoInputRef}
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={handlePhotoUpload}
                                />
                                <input
                                  ref={fileInputRef}
                                  type="file"
                                  className="hidden"
                                  onChange={handleFileUpload}
                                />
                              </div>

                              {/* Yozish maydoni */}
                              <div className="composer-textarea-wrap">
                                <textarea
                                  id="chatMessageInput"
                                  ref={inputRef}
                                  rows={isExpandedComposer ? 4 : 1}
                                  value={draftText}
                                  onChange={(e) => pushDraftChange(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      handleSendTextMessage();
                                    }
                                  }}
                                  placeholder="Xabar yozing..."
                                />
                                <button
                                  type="button"
                                  onClick={() => setIsExpandedComposer((prev) => !prev)}
                                  className={`composer-expand-corner-btn ${
                                    showExpandCornerBtn || isExpandedComposer ? 'show' : ''
                                  }`}
                                  title={isExpandedComposer ? 'Yig\'ish' : 'Kengaytirish'}
                                >
                                  {isExpandedComposer ? (
                                    <Minimize2 size={12} />
                                  ) : (
                                    <Maximize2 size={12} />
                                  )}
                                </button>
                              </div>

                              {/* Emoji picker */}
                              <div className="relative" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  id="btnComposerEmoji"
                                  onClick={() => {
                                    setEmojiMenuOpen((prev) => !prev);
                                    setAttachMenuOpen(false);
                                  }}
                                  className="composer-emoji-btn"
                                  title="Emoji qo'shish"
                                >
                                  <Smile size={19} />
                                </button>

                                {emojiMenuOpen && (
                                  <div id="chatEmojiPopupMenu" className="chat-emoji-popup open">
                                    <div className="tg-emoji-tabs">
                                      {[
                                        { id: 'popular', label: '⭐' },
                                        { id: 'smileys', label: '😀' },
                                        { id: 'gestures', label: '👍' },
                                        { id: 'hearts', label: '❤️' },
                                      ].map((cat) => (
                                        <button
                                          key={cat.id}
                                          type="button"
                                          onClick={() => setEmojiCat(cat.id)}
                                          className={`tg-emoji-cat-btn ${
                                            emojiCat === cat.id ? 'active' : ''
                                          }`}
                                        >
                                          {cat.label}
                                        </button>
                                      ))}
                                    </div>
                                    <div className="tg-emoji-grid">
                                      {(EMOJI_CATEGORIES[emojiCat] || []).map((em) => (
                                        <button
                                          key={em}
                                          type="button"
                                          onClick={() => insertEmojiAtCursor(em)}
                                          className="tg-emoji-item-btn"
                                        >
                                          {em}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Kengaytirilgan formatlash paneli */}
                            <div
                              id="composerExpandedBottomBar"
                              className={`composer-expanded-bottombar ${
                                isExpandedComposer ? 'visible' : ''
                              }`}
                            >
                              <div className="composer-fmt-group">
                                <button
                                  type="button"
                                  onClick={() => applyFormatMarker('**')}
                                  className="composer-fmt-btn"
                                  title="Qalin (**matn**)"
                                >
                                  <Bold size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => applyFormatMarker('*')}
                                  className="composer-fmt-btn"
                                  title="Qiyshiq (*matn*)"
                                >
                                  <Italic size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => applyFormatMarker('`')}
                                  className="composer-fmt-btn"
                                  title="Monospace (`kod`)"
                                >
                                  <Code size={14} />
                                </button>
                              </div>
                              <span className="text-[11px] opacity-60">
                                Enter — yuborish • Shift+Enter — yangi qator
                              </span>
                            </div>
                          </div>

                          {/* Dinamik Dumaloq Send / Mic tugmasi */}
                          <button
                            id="btnMainSendOrMic"
                            type={isSendMode ? 'submit' : 'button'}
                            onClick={isSendMode ? undefined : startVoiceRecording}
                            className={`tg-circle-send-btn ${
                              isSendMode ? 'mode-send' : 'mode-mic'
                            }`}
                            title={isSendMode ? 'Yuborish' : 'Ovozli xabar yozish'}
                          >
                            <Send id="iconSendPlaneSvg" size={19} />
                            <Mic id="iconMicSvg" size={20} />
                          </button>
                        </form>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="m-auto text-center text-[14px] opacity-65">
              Suhbatni ko&apos;rish uchun chap ro&apos;yxatdan chat tanlang
            </div>
          )}
        </main>

        {/* ================= KONTEKST MENYULAR VA MODALLAR ================= */}
        <MessageContextMenu
          context={msgContextMenu}
          isPinned={
            Boolean(
              msgContextMenu &&
                activeChat &&
                pinnedMsgMap[activeChat.id]?.idx === msgContextMenu.idx
            )
          }
          onReact={(idx, emoji) => {
            if (activeChat) toggleReactionInChat(activeChat.id, idx, emoji);
            setMsgContextMenu(null);
          }}
          onReply={(idx, msg) => {
            setEditTarget(null);
            setReplyTarget({
              idx,
              sender: msg.sender || activeChat?.title || 'Xabar',
              text: msg.text || (msg.isVoice ? 'Ovozli xabar' : msg.docName || 'Media'),
            });
            setMsgContextMenu(null);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          onEdit={(idx, msg) => {
            setReplyTarget(null);
            setEditTarget({ idx, text: msg.text || '' });
            pushDraftChange(msg.text || '');
            setMsgContextMenu(null);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          onCopy={(text) => {
            navigator.clipboard?.writeText(text).catch(() => {});
            showToast('Xabar nusxalandi');
            setMsgContextMenu(null);
          }}
          onPin={(idx, msg) => {
            setMsgContextMenu(null);
            if (!activeChat) return;
            if (pinnedMsgMap[activeChat.id]?.idx === idx) {
              setPinnedMsgMap((prev) => {
                const next = { ...prev };
                delete next[activeChat.id];
                return next;
              });
              showToast('Xabar qadashdan olindi');
            } else {
              setPinDialog({ idx, msg });
            }
          }}
          onForward={(msg) => {
            setMsgContextMenu(null);
            setForwardMessages([msg]);
          }}
          onSelect={(idx) => {
            setMsgContextMenu(null);
            setSelectMode(true);
            setSelectedIndices([idx]);
          }}
          onDelete={(idx) => {
            setMsgContextMenu(null);
            if (!activeChat) return;
            setConfirmDialog({
              type: 'deleteMsgs',
              chatId: activeChat.id,
              indices: [idx],
              title: "Xabarni o'chirish",
              message: "Ushbu xabarni o'chirishni tasdiqlaysizmi?",
              confirmLabel: "O'chirish",
            });
          }}
        />

        <ChatItemContextMenu
          context={chatItemMenu}
          isPinned={Boolean(chatItemMenu && chatPinnedMap[chatItemMenu.id])}
          isMuted={Boolean(chatItemMenu && chatMutedMap[chatItemMenu.id])}
          unreadCount={chatItemMenu ? chatMeta[chatItemMenu.id]?.unreadCount || 0 : 0}
          onOpenProfile={(id) => {
            setChatItemMenu(null);
            handleSelectChat(id);
            setFullProfileOpen(true);
          }}
          onTogglePin={(id) => {
            toggleChatPin(id);
            setChatItemMenu(null);
          }}
          onToggleMute={(id) => {
            toggleChatMute(id);
            setChatItemMenu(null);
          }}
          onToggleUnread={(id) => {
            toggleChatUnread(id);
            setChatItemMenu(null);
          }}
          onClearHistory={(id) => {
            setChatItemMenu(null);
            setConfirmDialog({
              type: 'clear',
              chatId: id,
              title: 'Tarixni tozalash',
              message: 'Ushbu chatdagi barcha xabarlar tozalansinmi?',
              confirmLabel: 'Tozalash',
            });
          }}
          onDeleteChat={(id, folderKey) => {
            setChatItemMenu(null);
            setConfirmDialog({
              type: 'deleteChat',
              chatId: id,
              folderKey,
              title: "Chatni o'chirish",
              message: "Ushbu chatni ro'yxatdan o'chirishni tasdiqlaysizmi?",
              confirmLabel: "O'chirish",
            });
          }}
        />

        <ForwardModal
          open={Boolean(forwardMessages)}
          messages={forwardMessages || []}
          targets={forwardTargets}
          onClose={() => setForwardMessages(null)}
          onConfirmForward={handleConfirmForward}
        />

        <PinDialog
          dialog={pinDialog}
          onCancel={() => setPinDialog(null)}
          onConfirm={() => {
            if (activeChat && pinDialog) {
              setPinnedMsgMap((prev) => ({
                ...prev,
                [activeChat.id]: {
                  idx: pinDialog.idx,
                  sender: pinDialog.msg.sender || activeChat.title,
                  text:
                    pinDialog.msg.text ||
                    (pinDialog.msg.isVoice
                      ? 'Ovozli xabar'
                      : pinDialog.msg.docName || 'Media xabar'),
                },
              }));
              showToast('Xabar yuqoriga qadab qo\'yildi');
            }
            setPinDialog(null);
          }}
        />

        <ConfirmDialog
          dialog={confirmDialog}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={() => {
            if (!confirmDialog) return;
            if (confirmDialog.type === 'deleteMsgs') {
              deleteMessagesInChat(confirmDialog.chatId, confirmDialog.indices);
              setSelectMode(false);
              setSelectedIndices([]);
            } else if (confirmDialog.type === 'clear') {
              clearChatHistory(confirmDialog.chatId);
            } else if (confirmDialog.type === 'deleteChat') {
              deleteChat(confirmDialog.chatId, confirmDialog.folderKey);
            }
            setConfirmDialog(null);
          }}
        />
      </div>
    </section>
  );
}
