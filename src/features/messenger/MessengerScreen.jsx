import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Bold,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code,
  FileText,
  Forward,
  Image as ImageIcon,
  Italic,
  Loader2,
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
  GraduationCap,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import UserAvatar from '../../shared/components/ui/UserAvatar';
import { usePlatform } from '../platform/PlatformContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { uploadMediaToStorage } from '../../services/nvidiaAiService';
import {
  isTemporaryLocalUrl,
  putMediaInCache,
  resolveAuthenticatedMediaUrl,
} from '../../services/chatMediaCache';
import MessengerBubble from './components/MessengerBubble';
import { ChatSettingsSubview, FolderEditSubview } from './components/MessengerLeftSubviews';
import {
  ChatItemContextMenu,
  ConfirmDialog,
  ForwardModal,
  MediaUploadPreviewModal,
  MessageContextMenu,
  PinDialog,
} from './components/MessengerDialogs';
import MessengerFullProfile from './components/MessengerFullProfile';
import {
  AUTO_DELETE_OPTIONS,
  COLOR_THEMES,
  EMOJI_CATEGORIES,
  formatVoiceClock,
  getInitials,
  loadChatSettings,
  saveChatSettings,
} from './messengerConstants';
import { formatGroupPresenceLabel } from './messengerUtils';
import { getNowTimeStr } from '../../shared/utils/format';

const BIS_AI_STAFF_ENTRY = {
  id: 'STF-5',
  name: 'Blue AI Yordamchi',
  role: 'Metodika va dars rejasi assistenti',
  avatar: '',
  phone: '',
  telegram: '@bis_ai_assistant',
  online: true,
  lastSeen: 'Hozir onlayn',
};

function buildChatDirectory({
  groups,
  allChatStudents,
  staffList,
  customPeers,
  chatHistory,
  chatMeta,
  groupPhotosMap,
  currentTeacher,
}) {
  const map = {};

  map.saved = {
    id: 'saved',
    type: 'saved',
    folder: 'direct',
    title: 'Saqlangan xabarlar',
    sub: 'Shaxsiy xotira va saqlangan fayllar',
    avatar: '',
    online: true,
    lastSeen: 'Shaxsiy xotira',
    unreadCount: 0,
    lastMessageTime: chatMeta.saved?.lastMessageTime || 9999999999999,
    lastText:
      (chatHistory.saved && chatHistory.saved.length > 0
        ? chatHistory.saved[chatHistory.saved.length - 1]?.text || 'Saqlangan media'
        : null) ||
      chatMeta.saved?.lastText ||
      'Muhim xabarlar va fayllar arxivi',
  };

  (groups || []).forEach((g) => {
    const msgs = chatHistory[g.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[g.id] || {};
    const studentRoster = (allChatStudents || []).filter((s) => s.group === g.id);
    const seenMemberKeys = new Set();
    const combinedRoster = [];
    const pushUniqueMember = (m) => {
      if (!m) return;
      const key = String(m.uuid || m.id || '').trim();
      if (!key || seenMemberKeys.has(key)) return;
      seenMemberKeys.add(key);
      combinedRoster.push(m);
    };
    studentRoster.forEach(pushUniqueMember);
    // Include assigned main/support teachers and active logged-in user (so group never falsely shows 0 onlayn)
    (staffList || []).forEach((stf) => {
      if (stf.id === 'STF-5') return;
      if (
        (g.mainTeacherId && (stf.uuid === g.mainTeacherId || stf.id === g.mainTeacherId)) ||
        (g.supportTeacherId && (stf.uuid === g.supportTeacherId || stf.id === g.supportTeacherId)) ||
        (g.teacherId && (stf.uuid === g.teacherId || stf.id === g.teacherId))
      ) {
        pushUniqueMember(stf);
      }
    });
    if (currentTeacher?.uuid || currentTeacher?.id) {
      const meKey = String(currentTeacher.uuid || currentTeacher.id);
      if (!seenMemberKeys.has(meKey)) {
        const isGroupOwnerOrAdmin =
          currentTeacher.uuid === g.mainTeacherId ||
          currentTeacher.uuid === g.supportTeacherId ||
          ['admin', 'director', 'reception', 'super_admin', 'owner'].includes(
            String(currentTeacher.dbRole || currentTeacher.role || '').toLowerCase()
          );
        if (isGroupOwnerOrAdmin || combinedRoster.length === 0) {
          pushUniqueMember({
            id: currentTeacher.id || currentTeacher.uuid,
            uuid: currentTeacher.uuid,
            name: currentTeacher.name || "Men",
            role: currentTeacher.role || "Ustoz",
            avatar: currentTeacher.avatar || '',
            online: true,
            lastSeen: 'Hozir onlayn',
          });
        }
      } else {
        // Ensure logged-in user is marked online
        const myIdx = combinedRoster.findIndex(
          (m) => (currentTeacher.uuid && m.uuid === currentTeacher.uuid) || m.id === currentTeacher.id
        );
        if (myIdx !== -1 && !combinedRoster[myIdx].online) {
          combinedRoster[myIdx] = { ...combinedRoster[myIdx], online: true, lastSeen: 'Hozir onlayn' };
        }
      }
    }
    const rosterCount = combinedRoster.length;
    const onlineCount = combinedRoster.filter((m) => m.online).length;

    map[g.id] = {
      id: g.id,
      type: 'group',
      folder: 'channels',
      title: g.id,
      sub: [g.name, g.room, `${g.sched || g.daysUz || ''} ${g.time || ''}`.trim()]
        .filter(Boolean)
        .join(' • ') || "Guruh chati",
      avatar: groupPhotosMap[g.id] || '',
      online: true,
      memberCount: rosterCount,
      onlineCount,
      roster: combinedRoster,
      rosterList: combinedRoster,
      room: g.room || '',
      time: g.time || '',
      lastSeen: formatGroupPresenceLabel(rosterCount, onlineCount),
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice
          ? 'Ovozli xabar'
          : lastMsg?.isVideo
          ? 'Video'
          : lastMsg?.isPhoto
          ? 'Rasm'
          : lastMsg?.docName) ||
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
      sub: [st.group || st.groupId, st.level].filter(Boolean).join(' • ') || "O'quvchi",
      avatar: st.avatar,
      phone: st.phone || '',
      telegram:
        st.telegram || '',
      username:
        st.telegram || '',
      online: Boolean(st.online),
      lastSeen: st.online ? 'Hozir onlayn' : st.lastSeen || 'yaqinda onlayn edi',
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice
          ? 'Ovozli xabar'
          : lastMsg?.isVideo
          ? 'Video'
          : lastMsg?.isPhoto
          ? 'Rasm'
          : lastMsg?.docName) ||
        meta.lastText ||
        st.origin ||
        "O'quvchi bilan shaxsiy chat",
    };
  });

  (staffList || []).forEach((stf) => {
    const msgs = chatHistory[stf.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[stf.id] || {};
    map[stf.id] = {
      id: stf.id,
      type: 'staff',
      folder: 'staff',
      title: stf.name,
      sub: stf.role || 'Markaz xodimi',
      avatar: stf.avatar || '',
      phone: stf.phone || '',
      telegram: stf.telegram || `@${String(stf.id || 'staff').toLowerCase().replace('-', '_')}`,
      online: Boolean(stf.online),
      lastSeen: stf.online ? 'Hozir onlayn' : stf.lastSeen || 'yaqinda onlayn edi',
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || 0,
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice
          ? 'Ovozli xabar'
          : lastMsg?.isVideo
          ? 'Video'
          : lastMsg?.isPhoto
          ? 'Rasm'
          : lastMsg?.docName) ||
        meta.lastText ||
        stf.role ||
        'Markaz xodimi',
    };
  });

  Object.values(customPeers || {}).forEach((peer) => {
    if (!peer?.id || map[peer.id]) return;
    const msgs = chatHistory[peer.id] || [];
    const lastMsg = msgs[msgs.length - 1];
    const meta = chatMeta[peer.id] || {};
    map[peer.id] = {
      ...peer,
      unreadCount: meta.unreadCount ?? 0,
      lastMessageTime: meta.lastMessageTime || Date.now(),
      lastText:
        lastMsg?.text ||
        (lastMsg?.isVoice
          ? 'Ovozli xabar'
          : lastMsg?.isVideo
          ? 'Video'
          : lastMsg?.isPhoto
          ? 'Rasm'
          : lastMsg?.docName) ||
        meta.lastText ||
        peer.sub ||
        'Shaxsiy muloqot',
    };
  });

  return map;
}

export default function MessengerScreen() {
  const {
    teacher,
    groups,
    allChatStudents,
    staffUsers,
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
    retryChatMessage,
    editMessageInChat,
    deleteMessagesInChat,
    toggleReactionInChat,
    typingByChat,
    emitChatTyping,
    markChatMessagesRead,
    toggleChatPin,
    toggleChatMute,
    toggleChatUnread,
    setAutoDeleteForChat,
    saveFolderConfig,
    openImagePreviewModal,
    enableLessonNotifications,
    showToast,
  } = usePlatform();
  const { isDark: isAppDark } = useTheme();
  const effectiveChatTheme = isAppDark ? 'slate' : 'day';

  const [browserNotifPerm, setBrowserNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const handleRequestChatNotifications = useCallback(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast("Ushbu brauzer bildirishnomalarni qo'llab-quvvatlamaydi", 'warning');
      return;
    }
    if (Notification.permission === 'granted') {
      setBrowserNotifPerm('granted');
      showToast('Chat bildirishnomalari faol', 'success');
      return;
    }
    if (Notification.permission === 'denied') {
      setBrowserNotifPerm('denied');
      showToast("Brauzer sozlamalaridan bildirishnomaga ruxsat bering", 'warning');
      return;
    }
    try {
      const req = Notification.requestPermission((perm) => {
        setBrowserNotifPerm(perm);
      });
      if (req && typeof req.then === 'function') {
        req.then((perm) => {
          setBrowserNotifPerm(perm);
          if (perm === 'granted') {
            showToast('Yangi xabarlar uchun bildirishnoma yoqildi', 'success');
          }
        }).catch(() => {});
      }
      if (typeof enableLessonNotifications === 'function') {
        void enableLessonNotifications(10);
      }
    } catch {
      // ignore
    }
  }, [enableLessonNotifications, showToast]);

  // Appearance settings synced to CSS variables
  const [chatSettings, setChatSettings] = useState(loadChatSettings);
  const handleUpdateSettings = useCallback((next) => {
    setChatSettings(next);
    saveChatSettings(next);
  }, []);

  // Custom peers created when clicking any sender in group chat
  const [customPeers, setCustomPeers] = useState({});

  // Layout & Navigation state
  const [leftColWidth, setLeftColWidth] = useState(330);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [leftSubView, setLeftSubView] = useState(null); // null | 'settings' | 'folderEdit'
  const [editingFolderKey, setEditingFolderKey] = useState('channels');
  const [fullProfileOpen, setFullProfileOpen] = useState(false);
  const [viewedSenderProfile, setViewedSenderProfile] = useState(null); // Specific sender profile object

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
  const [pendingMediaUpload, setPendingMediaUpload] = useState(null); // { isVideo, isDoc, file, dataUrl, name, sizeLabel, initialCaption }
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [pendingUploads, setPendingUploads] = useState([]);
  const uploadControllersRef = useRef({});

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
  const [isRecPreviewPlaying, setIsRecPreviewPlaying] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recCentis, setRecCentis] = useState(0);

  // Refs for DOM & cleanup
  const streamRef = useRef(null);
  const inputRef = useRef(null);
  const photoInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const recTimerRef = useRef(null);
  const recStartTimeRef = useRef(0);
  const recAccumMsRef = useRef(0);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const recMimeTypeRef = useRef('audio/webm');
  const recPreviewAudioRef = useRef(null);
  const recPreviewUrlRef = useRef(null);
  const recAudioCtxRef = useRef(null);
  const recAnalyserRef = useRef(null);
  const recWaveTimerRef = useRef(null);
  const recWaveSamplesRef = useRef(new Array(44).fill(3));
  const [liveWaveBars, setLiveWaveBars] = useState(() => new Array(44).fill(3));
  const [recPreviewProgress, setRecPreviewProgress] = useState(0);

  const clearVoicePreviewAudio = useCallback(() => {
    if (recPreviewAudioRef.current) {
      try {
        recPreviewAudioRef.current.pause();
        recPreviewAudioRef.current.src = '';
      } catch {
        // Ignore audio reset error
      }
      recPreviewAudioRef.current = null;
    }
    if (recPreviewUrlRef.current) {
      try {
        URL.revokeObjectURL(recPreviewUrlRef.current);
      } catch {
        // Ignore revoke error
      }
      recPreviewUrlRef.current = null;
    }
    setIsRecPreviewPlaying(false);
  }, []);

  // Sync chat dark theme strictly with main app Light/Dark theme
  useEffect(() => {
    document.body.classList.toggle('in-chat-dark', isAppDark);
    return () => {
      document.body.classList.remove('in-chat-dark');
    };
  }, [isAppDark]);

  // Cleanup all timers and recording streams on unmount
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      clearVoicePreviewAudio();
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
    };
  }, [clearVoicePreviewAudio]);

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
        setPendingMediaUpload(null);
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

  const resolvedStaffList = useMemo(() => {
    const myUuid = String(teacher?.uuid || '').trim();
    const myId = String(teacher?.id || '').trim();
    const dbStaff = (Array.isArray(staffUsers) ? staffUsers : []).filter((s) => {
      const sUuid = String(s?.uuid || s?.userId || '').trim();
      const sId = String(s?.id || '').trim();
      if (myUuid && (sUuid === myUuid || sId === myUuid)) return false;
      if (myId && sId === myId && myId !== 'STF-5') return false;
      return true;
    });
    const hasAi = dbStaff.some((s) => s.id === BIS_AI_STAFF_ENTRY.id);
    return hasAi ? dbStaff : [...dbStaff, BIS_AI_STAFF_ENTRY];
  }, [staffUsers, teacher?.uuid, teacher?.id]);

  // Directory & per-folder lists
  const chatDirectory = useMemo(
    () =>
      buildChatDirectory({
        groups,
        allChatStudents,
        staffList: resolvedStaffList,
        customPeers,
        chatHistory,
        chatMeta,
        groupPhotosMap,
        currentTeacher: teacher,
      }),
    [groups, allChatStudents, resolvedStaffList, customPeers, chatHistory, chatMeta, groupPhotosMap, teacher]
  );

  const activeMsgCount = activeChatId ? (chatHistory[activeChatId]?.length || 0) : 0;
  useEffect(() => {
    if (activeChatId && typeof markChatMessagesRead === 'function') {
      markChatMessagesRead(activeChatId);
    }
  }, [activeChatId, activeMsgCount, markChatMessagesRead]);

  const folderRawLists = useMemo(() => {
    const customDirectList = Object.values(customPeers).filter((p) => p.folder === 'direct');
    const customStaffList = Object.values(customPeers).filter((p) => p.folder === 'staff');
    return {
      channels: (groups || []).map((g) => chatDirectory[g.id]).filter(Boolean),
      direct: [
        chatDirectory.saved,
        ...(allChatStudents || []).map((s) => chatDirectory[s.id]).filter(Boolean),
        ...customDirectList.map((p) => chatDirectory[p.id]).filter(Boolean),
      ].filter(Boolean),
      staff: [
        chatDirectory.saved,
        ...resolvedStaffList.map((stf) => chatDirectory[stf.id]).filter(Boolean),
        ...customStaffList.map((p) => chatDirectory[p.id]).filter(Boolean),
      ].filter(Boolean),
    };
  }, [groups, allChatStudents, resolvedStaffList, customPeers, chatDirectory]);

  const folderUnreadBadges = useMemo(() => {
    const counts = { channels: 0, direct: 0, staff: 0 };
    (['channels', 'direct', 'staff']).forEach((key) => {
      const excluded = chatFolders[key]?.excluded || [];
      counts[key] = folderRawLists[key]
        .filter((item) => item.id !== 'saved' && !excluded.includes(item.id))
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
        if (a.id === 'saved') return -1;
        if (b.id === 'saved') return 1;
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
          date: '15-noyabr',
          time: '13:55',
          text: chatMeta[activeChat.id].lastText,
        },
      ];
    }
    return [];
  }, [activeChat, chatHistory, chatMeta]);

  const displayedMessages = useMemo(() => {
    const activePending = activeChat
      ? pendingUploads.filter((u) => u.chatId === activeChat.id)
      : [];
    const merged = [
      ...activeMessages.map((msg, idx) => ({ msg, idx })),
      ...activePending.map((u, i) => ({ msg: u.bubble, idx: activeMessages.length + i })),
    ];
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!inChatSearchOpen || !q) return merged;
    return merged.filter(({ msg }) =>
      String(msg.text || msg.docName || '').toLowerCase().includes(q)
    );
  }, [activeMessages, pendingUploads, activeChat, inChatSearchOpen, inChatSearchQuery]);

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
    setViewedSenderProfile(null);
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
      setViewedSenderProfile(null);
      setManualUnreadChatId((prev) => (prev === chatId ? null : prev));
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: { ...(prev[chatId] || {}), unreadCount: 0 },
      }));
    },
    [setActiveChatId, setManualUnreadChatId, setChatMeta]
  );

  // Open Saved Messages directly
  const handleOpenSavedMessages = useCallback(() => {
    setMsgTabType('direct');
    handleSelectChat('saved');
  }, [setMsgTabType, handleSelectChat]);

  // Save a single message directly to Saved Messages
  const handleSaveToSavedMessages = useCallback(
    (msg) => {
      if (!msg) return;
      const savedStoragePath = msg.storagePath || msg.storage_path || undefined;
      sendMessageToChat('saved', {
        text: msg.text,
        isPhoto: msg.isPhoto,
        photoUrl: msg.photoUrl,
        photoTitle: msg.photoTitle,
        isVideo: msg.isVideo,
        videoUrl: msg.videoUrl,
        videoTitle: msg.videoTitle,
        isDoc: msg.isDoc,
        docName: msg.docName,
        docSize: msg.docSize,
        docUrl: msg.docUrl,
        mediaUrl: msg.mediaUrl,
        storagePath: savedStoragePath,
        storage_path: savedStoragePath,
        isVoice: msg.isVoice,
        voiceDur: msg.voiceDur,
        voiceSeconds: msg.voiceSeconds,
        voiceSrc: msg.voiceSrc,
        forwardedFrom: msg.sender || activeChat?.title || 'Chat',
      });
      setMsgContextMenu(null);
      showToast('Xabar «Saqlangan xabarlar» ga saqlandi');
    },
    [sendMessageToChat, activeChat, showToast]
  );

  // Resolve any clicked message sender or group member into a profile object & open their profile
  const handleOpenSenderProfile = useCallback(
    (msgOrMember) => {
      if (!msgOrMember) return;
      const targetName = String(msgOrMember.name || msgOrMember.sender || '').trim();
      if (!targetName) return;

      // 1. Check allChatStudents
      const matchedStudent = (allChatStudents || []).find(
        (s) =>
          s.id === msgOrMember.id ||
          s.name.toLowerCase() === targetName.toLowerCase() ||
          targetName.toLowerCase().includes(s.name.toLowerCase())
      );
      if (matchedStudent && chatDirectory[matchedStudent.id]) {
        setViewedSenderProfile({
          ...chatDirectory[matchedStudent.id],
          isExternalSenderProfile: true,
        });
        setFullProfileOpen(true);
        return;
      }

      // 2. Check resolvedStaffList from Supabase
      const matchedStaff = resolvedStaffList.find(
        (stf) =>
          stf.id === msgOrMember.id ||
          String(stf.name || '').toLowerCase() === targetName.toLowerCase() ||
          targetName.toLowerCase().includes(String(stf.name || '').toLowerCase())
      );
      if (matchedStaff && chatDirectory[matchedStaff.id]) {
        setViewedSenderProfile({
          ...chatDirectory[matchedStaff.id],
          isExternalSenderProfile: true,
        });
        setFullProfileOpen(true);
        return;
      }

      const syntheticId =
        msgOrMember.id ||
        `PEER-${targetName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
      const isTeacherOrAdmin =
        String(msgOrMember.role || '').toLowerCase().includes('ustoz') ||
        String(msgOrMember.role || '').toLowerCase().includes('teacher') ||
        String(msgOrMember.role || '').toLowerCase().includes('admin') ||
        String(msgOrMember.role || '').toLowerCase().includes('kassir') ||
        String(msgOrMember.role || '').toLowerCase().includes('menejer');

      const peerObj = {
        id: syntheticId,
        type: isTeacherOrAdmin ? 'staff' : 'direct',
        folder: isTeacherOrAdmin ? 'staff' : 'direct',
        title: targetName,
        sub: msgOrMember.role || "Blue o'quv markazi a'zosi",
        avatar: msgOrMember.avatar || '',
        phone: msgOrMember.phone || '',
        telegram: `@${targetName.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 15)}`,
        online: false,
        lastSeen: 'yaqinda onlayn edi',
        isExternalSenderProfile: true,
      };

      setCustomPeers((prev) => ({ ...prev, [syntheticId]: peerObj }));
      setViewedSenderProfile(peerObj);
      setFullProfileOpen(true);
    },
    [allChatStudents, resolvedStaffList, chatDirectory]
  );

  // Open 1-on-1 direct chat with a person from their profile
  const handleStartDirectChatWithPerson = useCallback(
    (peerId, peerObj) => {
      if (!peerId) return;
      if (peerObj && !chatDirectory[peerId]) {
        setCustomPeers((prev) => ({
          ...prev,
          [peerId]: {
            ...peerObj,
            id: peerId,
            folder: peerObj.type === 'staff' ? 'staff' : 'direct',
          },
        }));
      }
      const targetFolder =
        peerObj?.type === 'staff' || String(peerId).startsWith('STF-') ? 'staff' : 'direct';
      setMsgTabType(targetFolder);
      setViewedSenderProfile(null);
      setFullProfileOpen(false);
      handleSelectChat(peerId);
    },
    [chatDirectory, setMsgTabType, handleSelectChat]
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
  const typingIdleTimerRef = useRef(null);

  const emitActiveChatTyping = useCallback(
    (status = 'typing') => {
      if (!activeChat?.id || activeChat.id === 'saved') return;
      const isDirect = activeChat.type !== 'group';
      emitChatTyping?.(activeChat.id, status, {
        isDirect,
        recipientUuid: isDirect ? activeChat.uuid || undefined : undefined,
        recipientCode: isDirect ? activeChat.id : undefined,
      });
      if (typingIdleTimerRef.current) {
        clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
      if (status === 'typing') {
        typingIdleTimerRef.current = setTimeout(() => {
          emitChatTyping?.(activeChat.id, 'idle', {
            isDirect,
            recipientUuid: isDirect ? activeChat.uuid || undefined : undefined,
            recipientCode: isDirect ? activeChat.id : undefined,
          });
          typingIdleTimerRef.current = null;
        }, 2200);
      }
    },
    [activeChat, emitChatTyping]
  );

  useEffect(() => {
    return () => {
      if (typingIdleTimerRef.current) {
        clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
    };
  }, [activeChat?.id]);

  const openDeleteConfirmForIndices = useCallback(
    (chatObj, indices) => {
      if (!chatObj || !Array.isArray(indices) || indices.length === 0) return;
      const list = chatHistory[chatObj.id] || [];
      const targetMsgs = indices.map((i) => list[i]).filter(Boolean);
      const allMine = targetMsgs.length > 0 && targetMsgs.every((m) => Boolean(m.mine || m.me));
      const isGroup = chatObj.type === 'group';
      const roleNorm = String(teacher?.dbRole || teacher?.role || '').trim().toLowerCase();
      const isPrivilegedMod = [
        'teacher',
        'main_teacher',
        'support_teacher',
        'admin',
        'director',
        'super_admin',
        'owner',
        'ceo',
      ].includes(roleNorm);
      const canChooseScope = allMine;
      const peerName = chatObj.type === 'group' ? '' : String(chatObj.title || '').trim();

      setConfirmDialog({
        type: 'deleteMsgs',
        chatId: chatObj.id,
        indices,
        allowScopeChoice: canChooseScope,
        peerName,
        defaultScope: 'me',
        title: indices.length > 1 ? "Xabarlarni o'chirish" : "Xabarni o'chirish",
        message: canChooseScope
          ? indices.length > 1
            ? `${indices.length} ta tanlangan xabarni o'chirmoqchimisiz?`
            : "Ushbu xabarni o'chirmoqchimisiz?"
          : "Boshqa foydalanuvchining xabari faqat sizning oynangizdan o'chiriladi.",
        confirmLabel: canChooseScope ? "O'chirish" : "Faqat mendan o'chirish",
      });
    },
    [chatHistory, teacher?.dbRole, teacher?.role]
  );

  const pushDraftChange = useCallback(
    (nextVal) => {
      setDraftText(nextVal);
      if (String(nextVal || '').trim()) {
        emitActiveChatTyping('typing');
      } else {
        emitActiveChatTyping('idle');
      }
      setDraftHistory((prev) => {
        const sliced = prev.slice(0, draftHistoryIdx + 1);
        const nextArr = [...sliced.slice(-24), nextVal];
        setDraftHistoryIdx(nextArr.length - 1);
        return nextArr;
      });
    },
    [draftHistoryIdx, emitActiveChatTyping]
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

  // Send / Save Edit message (0ms optimistic composer clear)
  const handleSendTextMessage = (e) => {
    e?.preventDefault();
    if (!activeChat) return;
    const trimmed = draftText.trim();

    if (editTarget) {
      if (!trimmed && !editTarget.isMediaOrDoc) return;
      const targetEdit = editTarget;
      setEditTarget(null);
      pushDraftChange('');
      setIsExpandedComposer(false);
      setEmojiMenuOpen(false);
      editMessageInChat(activeChat.id, targetEdit.idx, trimmed);
      showToast(targetEdit.isMediaOrDoc ? 'Rasm/fayl ostidagi yozuv saqlandi' : 'Xabar tahrirlandi');
    } else {
      if (!trimmed) return;
      const payload = { text: trimmed };
      if (replyTarget) {
        payload.replyTo = replyTarget;
        setReplyTarget(null);
      }
      pushDraftChange('');
      setIsExpandedComposer(false);
      setEmojiMenuOpen(false);
      sendMessageToChat(activeChat.id, payload);
      requestAnimationFrame(() => scrollToBottom(true));
    }
  };

  // ==================== HAQIQIY OVOZ YOZISH (REAL MICROPHONE AUDIO + LIVE WAVEFORM) ====================
  const stopLiveWaveformSampler = () => {
    if (recWaveTimerRef.current) {
      clearInterval(recWaveTimerRef.current);
      recWaveTimerRef.current = null;
    }
  };

  const startLiveWaveformSampler = () => {
    stopLiveWaveformSampler();
    const analyser = recAnalyserRef.current;
    if (!analyser) return;
    const dataBuf = new Uint8Array(analyser.frequencyBinCount);
    recWaveTimerRef.current = setInterval(() => {
      if (!recAnalyserRef.current) return;
      recAnalyserRef.current.getByteTimeDomainData(dataBuf);
      let sumSq = 0;
      for (let i = 0; i < dataBuf.length; i++) {
        const v = (dataBuf[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / dataBuf.length);
      // Map silence (<0.015) -> 3px dot, normal speech -> 6..20px, loud -> up to 28px
      const barH = rms < 0.015 ? 3 : Math.min(28, Math.max(4, Math.round(3 + rms * 135)));
      const next = [...recWaveSamplesRef.current.slice(1), barH];
      recWaveSamplesRef.current = next;
      setLiveWaveBars(next);
    }, 65);
  };

  const stopVoiceHardware = () => {
    stopLiveWaveformSampler();
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recAudioCtxRef.current) {
      try { recAudioCtxRef.current.close(); } catch {}
      recAudioCtxRef.current = null;
    }
    recAnalyserRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const startVoiceTimerLoop = () => {
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    recTimerRef.current = setInterval(() => {
      const totalMs =
        recAccumMsRef.current + Math.max(0, Date.now() - recStartTimeRef.current);
      setRecSeconds(Math.floor(totalMs / 1000));
      setRecCentis(Math.floor((totalMs % 1000) / 10));
    }, 45);
  };

  const startVoiceRecording = async () => {
    clearVoicePreviewAudio();
    mediaChunksRef.current = [];
    recAccumMsRef.current = 0;
    recStartTimeRef.current = Date.now();
    const quietBars = new Array(44).fill(3);
    recWaveSamplesRef.current = quietBars;
    setLiveWaveBars(quietBars);
    setRecPreviewProgress(0);
    setRecSeconds(0);
    setRecCentis(0);
    setIsRecPaused(false);
    setIsRecording(true);
    startVoiceTimerLoop();
    emitActiveChatTyping('recording_voice');

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            sampleRate: 48000,
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: true,
          },
        });
        mediaStreamRef.current = stream;

        // Wire live Web Audio AnalyserNode for genuine microphone-reactive scrolling bars
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const srcNode = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.45;
            srcNode.connect(analyser);
            recAudioCtxRef.current = ctx;
            recAnalyserRef.current = analyser;
            startLiveWaveformSampler();
          }
        } catch {
          // keep quiet dots if Web Audio unavailable
        }

        const preferredMimeTypes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4;codecs=mp4a.40.2',
          'audio/mp4',
          'audio/ogg;codecs=opus',
          '',
        ];
        const supportedMime =
          preferredMimeTypes.find(
            (type) =>
              !type ||
              (typeof MediaRecorder.isTypeSupported === 'function' &&
                MediaRecorder.isTypeSupported(type))
          ) || '';

        const recorderOptions = supportedMime
          ? { mimeType: supportedMime, audioBitsPerSecond: 192000 }
          : { audioBitsPerSecond: 192000 };
        let recorder;
        try {
          recorder = new MediaRecorder(stream, recorderOptions);
        } catch {
          recorder = supportedMime
            ? new MediaRecorder(stream, { mimeType: supportedMime })
            : new MediaRecorder(stream);
        }

        recMimeTypeRef.current = recorder.mimeType || supportedMime || 'audio/webm';

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            mediaChunksRef.current.push(ev.data);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } catch {
        emitActiveChatTyping('idle');
        showToast("Mikrofonga ruxsat berilmadi — brauzerda mikrofon ruxsatini yoqing");
      }
    }
  };

  const buildVoicePreviewUrl = () => {
    if (recPreviewUrlRef.current) return recPreviewUrlRef.current;
    if (!mediaChunksRef.current || mediaChunksRef.current.length === 0) return null;
    const blob = new Blob(mediaChunksRef.current, {
      type: recMimeTypeRef.current || 'audio/webm',
    });
    if (blob.size <= 0) return null;
    const url = URL.createObjectURL(blob);
    recPreviewUrlRef.current = url;
    return url;
  };

  const pauseVoiceRecording = () => {
    if (isRecPaused) return;
    clearVoicePreviewAudio();
    stopLiveWaveformSampler();
    recAccumMsRef.current += Math.max(0, Date.now() - recStartTimeRef.current);
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecPaused(true);
    setRecPreviewProgress(0);
    emitActiveChatTyping('idle');

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      try {
        if (typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
        recorder.pause();
      } catch {
        // Ignore pause error
      }
      setTimeout(() => {
        buildVoicePreviewUrl();
      }, 90);
    }
  };

  const resumeVoiceRecording = () => {
    if (!isRecPaused) return;
    clearVoicePreviewAudio();
    setIsRecPaused(false);
    setRecPreviewProgress(0);
    recStartTimeRef.current = Date.now();
    startVoiceTimerLoop();
    startLiveWaveformSampler();
    emitActiveChatTyping('recording_voice');
    if (mediaRecorderRef.current?.state === 'paused') {
      try {
        mediaRecorderRef.current.resume();
      } catch {
        // Ignore resume error
      }
    }
  };

  const toggleVoicePreviewPlayback = () => {
    if (!isRecPaused) return;
    if (isRecPreviewPlaying && recPreviewAudioRef.current) {
      recPreviewAudioRef.current.pause();
      setIsRecPreviewPlaying(false);
      return;
    }

    const previewUrl = buildVoicePreviewUrl();
    if (!previewUrl) {
      showToast("Eshitish uchun ovoz hali yozilmagan");
      return;
    }

    let audio = recPreviewAudioRef.current;
    if (!audio || audio.src !== previewUrl) {
      if (audio) {
        try {
          audio.pause();
        } catch {
          // Ignore
        }
      }
      audio = new Audio(previewUrl);
      audio.ontimeupdate = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setRecPreviewProgress(Math.min(1, audio.currentTime / audio.duration));
        }
      };
      audio.onended = () => {
        setIsRecPreviewPlaying(false);
        setRecPreviewProgress(0);
      };
      audio.onerror = () => {
        setIsRecPreviewPlaying(false);
        showToast("Ovozni tinglashda xatolik yuz berdi");
      };
      recPreviewAudioRef.current = audio;
    }

    const playPromise = audio.play();
    setIsRecPreviewPlaying(true);
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsRecPreviewPlaying(false);
      });
    }
  };

  const cancelVoiceRecording = () => {
    clearVoicePreviewAudio();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop race
      }
    }
    mediaRecorderRef.current = null;
    mediaChunksRef.current = [];
    recAccumMsRef.current = 0;
    stopVoiceHardware();
    setIsRecording(false);
    setIsRecPaused(false);
    setRecSeconds(0);
    setRecCentis(0);
    emitActiveChatTyping('idle');
  };

  const sendVoiceRecording = () => {
    if (!activeChat) return;
    emitActiveChatTyping('idle');
    clearVoicePreviewAudio();
    const totalMs = isRecPaused
      ? recAccumMsRef.current
      : recAccumMsRef.current + Math.max(0, Date.now() - recStartTimeRef.current);
    const elapsedRealSec = Math.max(1, recSeconds || Math.round(totalMs / 1000));
    const durStr = formatVoiceClock(elapsedRealSec);
    const chatTargetId = activeChat.id;

    const extractVoicePeaksAndDuration = async (blob) => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx || !(blob instanceof Blob) || blob.size === 0) {
          return { peaks: null, durationSec: elapsedRealSec };
        }
        const ctx = new AudioCtx();
        const arrBuf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrBuf);
        ctx.close?.().catch(() => {});
        const ch = decoded.getChannelData(0);
        const barCount = 28;
        const step = Math.max(1, Math.floor(ch.length / barCount));
        const raw = [];
        let maxAmp = 0.001;
        for (let i = 0; i < barCount; i++) {
          let sum = 0;
          const start = i * step;
          const end = Math.min(ch.length, start + step);
          for (let j = start; j < end; j++) {
            const v = Math.abs(ch[j]);
            if (v > sum) sum = v;
          }
          if (sum > maxAmp) maxAmp = sum;
          raw.push(sum);
        }
        const peaks = raw.map((v) => Math.max(4, Math.min(22, Math.round((v / maxAmp) * 20) + 2)));
        const decodedDur = Number.isFinite(decoded.duration) && decoded.duration > 0
          ? Math.max(1, Math.round(decoded.duration))
          : elapsedRealSec;
        return { peaks, durationSec: decodedDur };
      } catch {
        return { peaks: null, durationSec: elapsedRealSec };
      }
    };

    const finalizeVoiceMessage = async (voiceBlobOrUrl, mimeType = 'audio/webm') => {
      if (!voiceBlobOrUrl) {
        showToast("Ovoz yozilmadi — mikrofonga qisqa gapirib qayta urinib ko'ring", 'warning');
        return;
      }
      const uploadId = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const localPreviewUrl =
        typeof voiceBlobOrUrl === 'string'
          ? voiceBlobOrUrl
          : URL.createObjectURL(voiceBlobOrUrl);
      const controller = new AbortController();
      uploadControllersRef.current[uploadId] = controller;
      const voiceMeta =
        voiceBlobOrUrl instanceof Blob
          ? await extractVoicePeaksAndDuration(voiceBlobOrUrl)
          : { peaks: null, durationSec: elapsedRealSec };
      const finalVoiceSeconds = Math.max(1, voiceMeta.durationSec || elapsedRealSec);
      const finalDurStr = formatVoiceClock(finalVoiceSeconds);

      const startUpload = async () => {
        setPendingUploads((prev) => [
          ...prev.filter((u) => u.uploadId !== uploadId),
          {
            uploadId,
            chatId: chatTargetId,
            retryFn: startUpload,
            bubble: {
              uploadId,
              isUploading: true,
              uploadFailed: false,
              mine: true,
              sender: teacher.name,
              time: getNowTimeStr(),
              isVoice: true,
              voiceDur: finalDurStr,
              voiceSeconds: finalVoiceSeconds,
              voiceSrc: localPreviewUrl,
              ...(voiceMeta.peaks ? { voicePeaks: voiceMeta.peaks } : {}),
            },
          },
        ]);
        setTimeout(() => scrollToBottom(true), 30);

        let resolvedUrl = typeof voiceBlobOrUrl === 'string' && !isTemporaryLocalUrl(voiceBlobOrUrl)
          ? voiceBlobOrUrl
          : '';
        let voiceStoragePath = '';
        if (typeof voiceBlobOrUrl !== 'string') {
          try {
            const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
            const uploaded = await uploadMediaToStorage(voiceBlobOrUrl, {
              fileName: `voice-${Date.now()}.${ext}`,
              mimeType,
              bucket: 'bis-chat-media',
              chatId: chatTargetId,
              signal: controller.signal,
            });
            resolvedUrl = uploaded.signedUrl || uploaded.url || '';
            voiceStoragePath = uploaded.storagePath || uploaded.storage_path || '';
            if (!resolvedUrl || isTemporaryLocalUrl(resolvedUrl)) {
              throw new Error("Ovozli xabarni xotiraga saqlab bo'lmadi");
            }
            // Immediately persist sender's voice blob in local Cache API under its canonical storagePath key
            const canonicalKey = resolveAuthenticatedMediaUrl(resolvedUrl, voiceStoragePath);
            if (voiceStoragePath) {
              putMediaInCache(voiceStoragePath, voiceBlobOrUrl, mimeType).catch(() => {});
            }
            if (canonicalKey && canonicalKey !== voiceStoragePath) {
              putMediaInCache(canonicalKey, voiceBlobOrUrl, mimeType).catch(() => {});
            }
            if (resolvedUrl && resolvedUrl !== canonicalKey) {
              putMediaInCache(resolvedUrl, voiceBlobOrUrl, mimeType).catch(() => {});
            }
          } catch (err) {
            if (err?.name === 'AbortError') {
              if (typeof voiceBlobOrUrl !== 'string') {
                try { URL.revokeObjectURL(localPreviewUrl); } catch {}
              }
              return;
            }
            setPendingUploads((prev) =>
              prev.map((u) =>
                u.uploadId === uploadId
                  ? { ...u, bubble: { ...u.bubble, uploadFailed: true } }
                  : u
              )
            );
            return;
          } finally {
            delete uploadControllersRef.current[uploadId];
          }
        }
        setPendingUploads((prev) => prev.filter((u) => u.uploadId !== uploadId));
        if (typeof voiceBlobOrUrl !== 'string') {
          setTimeout(() => {
            try { URL.revokeObjectURL(localPreviewUrl); } catch {}
          }, 5000);
        }
        sendMessageToChat(chatTargetId, {
          isVoice: true,
          voiceDur: finalDurStr,
          voiceSeconds: finalVoiceSeconds,
          voiceSrc: resolvedUrl,
          mediaUrl: resolvedUrl,
          storagePath: voiceStoragePath || undefined,
          storage_path: voiceStoragePath || undefined,
          ...(voiceMeta.peaks ? { voicePeaks: voiceMeta.peaks } : {}),
        });
        setChatSharedMedia((prev) => [
          {
            type: 'voice',
            title: `${teacher.name} — Ovozli xabar (${finalDurStr})`,
            size: `${Math.max(48, finalVoiceSeconds * 16)} KB`,
            date: `Bugun, ${getNowTimeStr()}`,
          },
          ...(Array.isArray(prev) ? prev : []),
        ]);
        setTimeout(() => scrollToBottom(true), 40);
      };

      startUpload();
    };

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      const mimeType = recorder.mimeType || recMimeTypeRef.current || 'audio/webm';
      recorder.onstop = () => {
        const chunks = [...mediaChunksRef.current];
        mediaChunksRef.current = [];
        stopVoiceHardware();

        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size > 0) {
            finalizeVoiceMessage(blob, mimeType);
            return;
          }
        }
        finalizeVoiceMessage('');
      };

      try {
        if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
        recorder.stop();
      } catch {
        stopVoiceHardware();
        finalizeVoiceMessage('');
      }
    } else {
      stopVoiceHardware();
      finalizeVoiceMessage('');
    }

    mediaRecorderRef.current = null;
    recAccumMsRef.current = 0;
    setIsRecording(false);
    setIsRecPaused(false);
    setRecSeconds(0);
    setRecCentis(0);
  };

  // ==================== RASM VA VIDEO YUKLASH (TELEGRAM PREVIEW MODAL BILAN) ====================
  const handlePhotoOrVideoSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeChat) return;

    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    if (!isImage && !isVideo) {
      showToast('Faqat rasm yoki video fayl tanlang', 'error');
      e.target.value = '';
      return;
    }

    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingMediaUpload({
          isVideo,
          file,
          dataUrl: reader.result,
          name: file.name,
          sizeLabel,
          initialCaption: draftText.trim(),
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
    setAttachMenuOpen(false);
  };

  const formatBytesLabel = (bytes) => {
    const n = Math.max(0, Number(bytes) || 0);
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${n} B`;
  };

  const handleCancelPendingUpload = useCallback((uploadId) => {
    if (!uploadId) return;
    const ctrl = uploadControllersRef.current[uploadId];
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
      delete uploadControllersRef.current[uploadId];
    }
    setPendingUploads((prev) => prev.filter((u) => u.uploadId !== uploadId));
  }, []);

  const handleRetryPendingUpload = useCallback((uploadId) => {
    setPendingUploads((prev) => {
      const target = prev.find((u) => u.uploadId === uploadId);
      if (target?.retryFn) {
        setTimeout(() => target.retryFn(), 10);
      }
      return prev;
    });
  }, []);

  const handleConfirmSendPendingMedia = async (captionText) => {
    if (!pendingMediaUpload || !activeChat) return;
    const uploadItem = pendingMediaUpload;
    const chatTargetId = activeChat.id;
    setPendingMediaUpload(null);
    if (draftText.trim()) pushDraftChange('');

    const uploadId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowTime = getNowTimeStr();

    const runUpload = async () => {
      const controller = new AbortController();
      uploadControllersRef.current[uploadId] = controller;

      const optimisticBubble = uploadItem.isDoc
        ? {
            uploadId,
            isUploading: true,
            uploadFailed: false,
            uploadProgress: 6,
            uploadLoadedLabel: '0 B',
            mine: true,
            sender: teacher.name,
            time: nowTime,
            isDoc: true,
            docName: uploadItem.name,
            docSize: uploadItem.sizeLabel,
            text: captionText || undefined,
          }
        : uploadItem.isVideo
        ? {
            uploadId,
            isUploading: true,
            uploadFailed: false,
            uploadProgress: 6,
            mine: true,
            sender: teacher.name,
            time: nowTime,
            isVideo: true,
            videoUrl: uploadItem.dataUrl,
            videoTitle: uploadItem.name,
            text: captionText || undefined,
          }
        : {
            uploadId,
            isUploading: true,
            uploadFailed: false,
            uploadProgress: 6,
            mine: true,
            sender: teacher.name,
            time: nowTime,
            isPhoto: true,
            photoUrl: uploadItem.dataUrl,
            photoTitle: uploadItem.name,
            photoRevealed: true,
            text: captionText || undefined,
          };

      setPendingUploads((prev) => [
        ...prev.filter((u) => u.uploadId !== uploadId),
        { uploadId, chatId: chatTargetId, retryFn: runUpload, bubble: optimisticBubble },
      ]);
      setTimeout(() => scrollToBottom(true), 30);

      try {
        const uploaded = await uploadMediaToStorage(uploadItem.file || uploadItem.dataUrl, {
          fileName: uploadItem.name,
          mimeType: uploadItem.file?.type,
          bucket: 'bis-chat-media',
          chatId: chatTargetId,
          signal: controller.signal,
          onProgress: ({ loaded, total, percent }) => {
            const pct =
              typeof percent === 'number'
                ? Math.max(6, Math.min(99, percent))
                : total > 0
                  ? Math.max(6, Math.min(99, Math.round((loaded / total) * 100)))
                  : 25;
            setPendingUploads((prev) =>
              prev.map((u) =>
                u.uploadId === uploadId
                  ? {
                      ...u,
                      bubble: {
                        ...u.bubble,
                        uploadProgress: pct,
                        uploadLoadedLabel: formatBytesLabel(loaded),
                      },
                    }
                  : u
              )
            );
          },
        });
        const mediaUrl = uploaded.signedUrl || uploaded.url || '';
        const storagePath = uploaded.storagePath || uploaded.storage_path || '';
        if (!mediaUrl || isTemporaryLocalUrl(mediaUrl)) {
          throw new Error("Faylni serverga saqlab bo'lmadi");
        }
        if (uploadItem.file instanceof Blob && (mediaUrl || storagePath)) {
          const canonicalKey = resolveAuthenticatedMediaUrl(mediaUrl, storagePath);
          if (canonicalKey) {
            putMediaInCache(canonicalKey, uploadItem.file, uploadItem.file.type).catch(() => {});
          }
          if (mediaUrl && mediaUrl !== canonicalKey) {
            putMediaInCache(mediaUrl, uploadItem.file, uploadItem.file.type).catch(() => {});
          }
        }
        setPendingUploads((prev) => prev.filter((u) => u.uploadId !== uploadId));

        if (uploadItem.isDoc) {
          sendMessageToChat(chatTargetId, {
            isDoc: true,
            docName: uploadItem.name,
            docSize: uploadItem.sizeLabel,
            docUrl: mediaUrl,
            mediaUrl,
            storagePath: storagePath || undefined,
            storage_path: storagePath || undefined,
            text: captionText || undefined,
          });
          setChatSharedMedia((prev) => [
            {
              type: 'file',
              title: uploadItem.name,
              size: uploadItem.sizeLabel,
              date: `Bugun, ${getNowTimeStr()}`,
            },
            ...(Array.isArray(prev) ? prev : []),
          ]);
        } else if (uploadItem.isVideo) {
          sendMessageToChat(chatTargetId, {
            isVideo: true,
            videoUrl: mediaUrl,
            mediaUrl,
            storagePath: storagePath || undefined,
            storage_path: storagePath || undefined,
            videoTitle: uploadItem.name,
            text: captionText || undefined,
          });
          setChatSharedMedia((prev) => [
            {
              type: 'photo',
              title: uploadItem.name,
              url: mediaUrl,
              isVideo: true,
              date: `Bugun, ${getNowTimeStr()}`,
            },
            ...(Array.isArray(prev) ? prev : []),
          ]);
        } else {
          sendMessageToChat(chatTargetId, {
            isPhoto: true,
            photoUrl: mediaUrl,
            mediaUrl,
            storagePath: storagePath || undefined,
            storage_path: storagePath || undefined,
            photoTitle: uploadItem.name,
            photoRevealed: true,
            text: captionText || undefined,
          });
          setChatSharedMedia((prev) => [
            {
              type: 'photo',
              title: uploadItem.name,
              url: mediaUrl,
              isVideo: false,
              date: `Bugun, ${getNowTimeStr()}`,
            },
            ...(Array.isArray(prev) ? prev : []),
          ]);
        }
        setTimeout(() => scrollToBottom(true), 40);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setPendingUploads((prev) =>
          prev.map((u) =>
            u.uploadId === uploadId
              ? { ...u, bubble: { ...u.bubble, uploadFailed: true } }
              : u
          )
        );
      } finally {
        delete uploadControllersRef.current[uploadId];
      }
    };

    runUpload();
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeChat) return;
    const sizeLabel = formatBytesLabel(file.size);
    e.target.value = '';
    setAttachMenuOpen(false);
    setPendingMediaUpload({
      isDoc: true,
      isVideo: false,
      file,
      dataUrl: '',
      name: file.name,
      sizeLabel,
      initialCaption: draftText.trim(),
    });
  };

  // Forward targets list
  const forwardTargets = useMemo(() => {
    const grp = folderRawLists.channels.map((item) => ({ ...item, category: 'groups' }));
    const dm = [...folderRawLists.direct, ...folderRawLists.staff]
      .filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx)
      .map((item) => ({
        ...item,
        category: 'direct',
      }));
    return [...grp, ...dm];
  }, [folderRawLists]);

  const handleConfirmForward = (targetId, targetTitle) => {
    if (!forwardMessages || forwardMessages.length === 0) return;
    forwardMessages.forEach((m) => {
      const sp = m.storagePath || m.storage_path || m.mediaStoragePath || m.mediaMeta?.storage_path || '';
      sendMessageToChat(targetId, {
        text: m.text,
        mediaUrl: m.mediaUrl || '',
        storagePath: sp,
        storage_path: sp,
        isPhoto: m.isPhoto,
        photoUrl: m.photoUrl,
        photoTitle: m.photoTitle,
        isVideo: m.isVideo,
        videoUrl: m.videoUrl,
        videoTitle: m.videoTitle,
        isDoc: m.isDoc,
        docUrl: m.docUrl,
        docName: m.docName,
        docSize: m.docSize,
        isVoice: m.isVoice,
        voiceDur: m.voiceDur,
        voiceSeconds: m.voiceSeconds,
        voiceSrc: m.voiceSrc,
        voicePeaks: m.voicePeaks,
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

  // Build custom appearance inline style tokens & wallpaper locked to main app Light/Dark polarity
  const activeThemeObj = useMemo(() => {
    const targetMode = effectiveChatTheme === 'day' ? 'day' : 'dark';
    const fallbackId = targetMode === 'day' ? 'diamond_day' : 'classic_dark';
    const picked = COLOR_THEMES.find((t) => t.id === chatSettings.colorThemeId);
    if (picked && picked.mode === targetMode) {
      return picked;
    }
    return COLOR_THEMES.find((t) => t.id === fallbackId) || COLOR_THEMES[0];
  }, [chatSettings.colorThemeId, effectiveChatTheme]);

  const shellCustomVars = useMemo(() => {
    const pickedMatchesPolarity =
      !chatSettings.colorThemeId ||
      COLOR_THEMES.find((t) => t.id === chatSettings.colorThemeId)?.mode ===
        (effectiveChatTheme === 'day' ? 'day' : 'dark');
    const vars = {
      '--chat-font-size': `${chatSettings.fontSize || 15}px`,
      '--custom-chat-bubble-mine':
        (pickedMatchesPolarity && chatSettings.bubbleMine) || activeThemeObj.bubbleMine,
      '--custom-chat-bubble-mine-text':
        (pickedMatchesPolarity && chatSettings.bubbleMineText) ||
        activeThemeObj.bubbleMineText ||
        (effectiveChatTheme === 'day' ? '#0F172A' : '#FFFFFF'),
      '--custom-chat-bubble-theirs':
        (pickedMatchesPolarity && chatSettings.bubbleTheirs) || activeThemeObj.bubbleTheirs,
      '--custom-chat-bubble-theirs-text':
        (pickedMatchesPolarity && chatSettings.bubbleTheirsText) ||
        activeThemeObj.bubbleTheirsText ||
        (effectiveChatTheme === 'day' ? '#0F172A' : '#F8FAFC'),
      '--custom-chat-header-bg':
        (pickedMatchesPolarity && chatSettings.headerBg) || activeThemeObj.headerBg,
      '--custom-chat-input-bg':
        (pickedMatchesPolarity && chatSettings.inputBg) || activeThemeObj.inputBg,
      '--custom-chat-accent': chatSettings.accentColor || activeThemeObj.accent || '#8774E1',
    };
    return vars;
  }, [chatSettings, activeThemeObj, effectiveChatTheme]);

  const centerWallpaperStyle = useMemo(() => {
    let bg = activeThemeObj.wallpaper;
    if (chatSettings.wallpaperType === 'preset' && chatSettings.wallpaperValue) {
      bg = chatSettings.wallpaperValue;
    } else if (chatSettings.wallpaperType === 'solid' && chatSettings.wallpaperValue) {
      bg = chatSettings.wallpaperValue;
    } else if (chatSettings.wallpaperType === 'custom' && chatSettings.wallpaperValue) {
      bg = chatSettings.wallpaperValue;
    }
    return {
      background: bg,
    };
  }, [chatSettings.wallpaperType, chatSettings.wallpaperValue, activeThemeObj]);

  const currentProfileTarget = viewedSenderProfile || activeChat;

  return (
    <section className="screen-view active" id="screen-messages">
      <div
        id="qimmatChatShell"
        style={shellCustomVars}
        className={`qimmat-chat-shell ${
          effectiveChatTheme === 'day' ? 'theme-chat-day' : 'theme-chat-slate'
        } ${mobileChatOpen ? 'mobile-chat-open' : ''} ${
          chatSettings.blurWallpaper ? 'has-wallpaper-blur' : ''
        }`}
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
              chatTheme={effectiveChatTheme}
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
                    {browserNotifPerm !== 'unsupported' && browserNotifPerm !== 'granted' && (
                      <button
                        type="button"
                        id="btnEnableChatNotifications"
                        onClick={handleRequestChatNotifications}
                        title={
                          browserNotifPerm === 'denied'
                            ? "Bildirishnomalar bloklangan — brauzer sozlamasidan yoqing"
                            : "Yangi xabar bildirishnomalarini yoqish"
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 transition hover:border-amber-500 hover:bg-amber-500/20"
                      >
                        {browserNotifPerm === 'denied' ? <BellOff size={15} /> : <Bell size={15} />}
                      </button>
                    )}
                    <button
                      type="button"
                      id="btnOpenSavedMessagesChat"
                      onClick={handleOpenSavedMessages}
                      title="Saqlangan xabarlar"
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                        activeChat?.id === 'saved'
                          ? 'border-[#8774E1] bg-[#8774E1] text-white'
                          : 'border-slate-500/20 text-slate-400 hover:border-[#8774E1] hover:text-[#8774E1]'
                      }`}
                    >
                      <Bookmark size={15} />
                    </button>
                    <button
                      type="button"
                      id="btnOpenChatSettingsModal"
                      onClick={() => setLeftSubView('settings')}
                      title="Umumiy sozlamalar"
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
                    autoComplete="off"
                    data-lpignore="true"
                    data-transparent-input="true"
                    className="bg-transparent"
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

                {/* 3 ta Folder tab */}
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
                  const isPinned = Boolean(chatPinnedMap[item.id] || item.id === 'saved');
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
                      <div className="chat-avatar-circle" style={{ overflow: 'hidden' }}>
                        {item.id === 'saved' ? (
                          <Bookmark size={18} />
                        ) : (
                          <UserAvatar src={item.avatar} name={item.title} size={44} />
                        )}
                        {item.online && item.id !== 'saved' && <span className="chat-online-dot" />}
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
                          {typingByChat?.[item.id] ? (
                            <span className="truncate text-[12px] font-semibold text-[#A5B4FC]">
                              {typingByChat[item.id].status === 'recording_voice'
                                ? item.type === 'group'
                                  ? `${typingByChat[item.id].userName} ovoz yozmoqda...`
                                  : 'ovoz yozmoqda...'
                                : item.type === 'group'
                                  ? `${typingByChat[item.id].userName} yozmoqda...`
                                  : 'yozmoqda...'}
                            </span>
                          ) : (
                            <span className="truncate text-[12px] opacity-75">
                              {item.type === 'group'
                                ? `${item.memberCount} a'zo (${item.onlineCount} onlayn) • ${item.lastText}`
                                : item.lastText}
                            </span>
                          )}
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
        <main
          id="msgColCenter"
          style={centerWallpaperStyle}
          className="msg-col-center relative overflow-hidden"
        >
          {activeChat ? (
            <>
              {/* Profil ochiq bo'lganda yuqoridagi #chatTopHeaderBar YASHIRILADI (Screenshot 1 muammosi hal qilindi) */}
              {!fullProfileOpen && (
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
                      onClick={() => {
                        setViewedSenderProfile(null);
                        setFullProfileOpen(true);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                    >
                      <div
                        id="activeChatAvatarBox"
                        className="chat-avatar-circle !h-9 !w-9 !text-[12px]"
                        style={{ overflow: 'hidden' }}
                      >
                        {activeChat.id === 'saved' ? (
                          <Bookmark size={17} />
                        ) : (
                          <UserAvatar src={activeChat.avatar} name={activeChat.title} size={36} />
                        )}
                        {activeChat.online && activeChat.id !== 'saved' && (
                          <span className="chat-online-dot !h-2.5 !w-2.5" />
                        )}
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
                          {typingByChat?.[activeChat.id] ? (
                            <span className="font-semibold text-[#A5B4FC]">
                              {typingByChat[activeChat.id].status === 'recording_voice'
                                ? activeChat.type === 'group'
                                  ? `${typingByChat[activeChat.id].userName} ovoz yozmoqda...`
                                  : 'ovoz yozmoqda...'
                                : activeChat.type === 'group'
                                  ? `${typingByChat[activeChat.id].userName} yozmoqda...`
                                  : 'yozmoqda...'}
                            </span>
                          ) : (
                            <span>{activeChat.lastSeen || activeChat.sub}</span>
                          )}
                          {activeAutoDelete !== "O'chirilgan" && (
                            <span className="rounded-full bg-[#8774E1]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#A5B4FC]">
                              {activeAutoDelete}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* O'ng tugmalar: Qidiruv va 3-nuqta */}
                  <div
                    className="relative flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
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
                      id="btnChatHeaderDots"
                      onClick={() => setDotsMenuOpen((prev) => !prev)}
                      className="chat-header-dots-btn"
                      title="Chat menyusi"
                    >
                      <MoreVertical size={17} />
                    </button>

                    {/* 3-nuqta ochiladigan menyu (Profil va media hamda Saqlangan xabarlar olib tashlandi) */}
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
                          {chatMutedMap[activeChat.id] ? (
                            <Bell size={15} />
                          ) : (
                            <BellOff size={15} />
                          )}
                          <span>
                            {chatMutedMap[activeChat.id] ? 'Ovozni yoqish' : 'Sukut qilish'}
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
                      </div>
                    )}
                  </div>
                </header>
              )}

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
                    <div className="tg-pinned-label">
                      Qadalgan xabar • {activePinnedMsg.sender}
                    </div>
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
              {fullProfileOpen && currentProfileTarget ? (
                <MessengerFullProfile
                  chat={currentProfileTarget}
                  isMuted={Boolean(chatMutedMap[currentProfileTarget.id])}
                  sharedMedia={chatSharedMedia}
                  messages={chatHistory[currentProfileTarget.id] || activeMessages}
                  savedMessages={chatHistory.saved || []}
                  onClose={() => {
                    setViewedSenderProfile(null);
                    setFullProfileOpen(false);
                  }}
                  onToggleMute={toggleChatMute}
                  onUpdateGroupPhoto={(chatId, dataUrl) => {
                    setGroupPhotosMap((prev) => ({ ...prev, [chatId]: dataUrl }));
                    showToast('Guruh rasmi yangilandi');
                  }}
                  onOpenImage={openImagePreviewModal}
                  onSelectDirectChat={handleStartDirectChatWithPerson}
                  onOpenMemberProfile={handleOpenSenderProfile}
                  onOpenSavedChat={handleOpenSavedMessages}
                  onToast={showToast}
                />
              ) : (
                <>
                  {/* XABARLAR OQIMI */}
                  <div
                    id="chatMessagesStream"
                    ref={streamRef}
                    onScroll={handleStreamScroll}
                    className="chat-messages-stream"
                    style={activePinnedMsg ? { paddingTop: '14px' } : undefined}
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
                          onOpenSenderProfile={handleOpenSenderProfile}
                          onCancelUpload={handleCancelPendingUpload}
                          onRetryUpload={handleRetryPendingUpload}
                          onRetryMessage={(msgId) => retryChatMessage(activeChat.id, msgId)}
                          onDeleteMessage={(rowIdx) =>
                            openDeleteConfirmForIndices(activeChat, [rowIdx])
                          }
                        />
                      );
                    })}

                    {displayedMessages.length === 0 && (
                      <div className="my-auto py-16 text-center text-[13px] opacity-70">
                        {inChatSearchOpen && inChatSearchQuery
                          ? "Qidiruv bo'yicha xabar topilmadi"
                          : activeChat.id === 'saved'
                          ? "Saqlangan xabarlar bo'sh. Istalgan xabar ustiga o'ng tugmani bosib «Saqlanganlarga yuborish» ni tanlang yoki shu yerga yozing."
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
                      <button
                        type="button"
                        disabled={selectedIndices.length === 0}
                        onClick={() => {
                          openDeleteConfirmForIndices(activeChat, selectedIndices);
                        }}
                        className="tg-select-icon-btn danger disabled:opacity-35"
                        title="Tanlangan xabarlarni o'chirish"
                      >
                        <Trash2 size={19} />
                      </button>

                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-bold text-white">
                          {selectedIndices.length} ta xabar
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectMode(false);
                            setSelectedIndices([]);
                          }}
                          className="tg-select-close-mini"
                          title="Tanlash rejimidan chiqish"
                        >
                          <X size={15} />
                        </button>
                      </div>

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
                        className="tg-select-icon-btn disabled:opacity-35"
                        title="Boshqa chatga yuborish"
                      >
                        <Forward size={19} />
                      </button>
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
                                ? editTarget.isMediaOrDoc
                                  ? 'Rasm/fayl ostidagi yozuvni tahrirlash'
                                  : 'Xabarni tahrirlash'
                                : `${replyTarget.sender} ga javob`}
                            </div>
                            <div className="tg-reply-preview">
                              {editTarget
                                ? editTarget.text || editTarget.mediaLabel || 'Yozuv kiriting...'
                                : replyTarget.text}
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

                      {/* COMPOSER YOKI OVOZ YOZISH PANELI (Screenshot 3 — Bitta Yagona Kapsula) */}
                      {isRecording ? (
                        <div className="chat-input-bar">
                          <div id="chatVoiceRecorderBar" className="tg-voice-unified-capsule">
                            <button
                              type="button"
                              onClick={cancelVoiceRecording}
                              className="tg-voice-trash-btn"
                              title="Ovozli xabarni o'chirish"
                            >
                              <Trash2 size={20} />
                            </button>

                            <div className="tg-voice-inner-track">
                              {isRecPaused ? (
                                <button
                                  type="button"
                                  id="btnVoicePreviewPlay"
                                  onClick={toggleVoicePreviewPlayback}
                                  className="tg-voice-track-play-btn"
                                  title={
                                    isRecPreviewPlaying
                                      ? "Eshitishni to'xtatish"
                                      : 'Yozilgan ovozni eshitish'
                                  }
                                >
                                  {isRecPreviewPlaying ? (
                                    <Pause size={14} className="fill-current" />
                                  ) : (
                                    <Play size={14} className="ml-0.5 fill-current" />
                                  )}
                                </button>
                              ) : (
                                <span
                                  className="tg-voice-live-rec-dot"
                                  aria-label="Ovoz yozilmoqda"
                                />
                              )}

                              <div
                                className="tg-voice-track-waveform"
                                style={{
                                  height: 30,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 2.5,
                                  overflow: 'hidden',
                                  position: 'relative',
                                  flex: 1,
                                  minWidth: 0,
                                }}
                              >
                                {liveWaveBars.map((barH, i) => {
                                  const ratio = i / Math.max(1, liveWaveBars.length - 1);
                                  const played = isRecPaused && recPreviewProgress > 0 && ratio <= recPreviewProgress;
                                  return (
                                    <span
                                      key={i}
                                      style={{
                                        width: 2.5,
                                        minWidth: 2.5,
                                        height: `${Math.max(3, Math.min(28, barH))}px`,
                                        borderRadius: 999,
                                        background: played
                                          ? 'var(--accent-primary, #7C5CFA)'
                                          : barH > 4
                                            ? 'var(--accent-primary, #7C5CFA)'
                                            : 'rgba(124, 92, 250, 0.48)',
                                        opacity: isRecPaused && recPreviewProgress > 0 && !played ? 0.45 : 1,
                                        transition: 'height 70ms linear',
                                        flexShrink: 0,
                                      }}
                                    />
                                  );
                                })}
                                {isRecPaused && recPreviewProgress > 0 && (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      position: 'absolute',
                                      top: 2,
                                      bottom: 2,
                                      left: `${Math.round(recPreviewProgress * 100)}%`,
                                      width: 1.5,
                                      background: 'var(--accent-primary, #7C5CFA)',
                                      borderRadius: 2,
                                      pointerEvents: 'none',
                                    }}
                                  />
                                )}
                              </div>

                              <span
                                className="tg-voice-track-timer"
                                style={{ fontVariantNumeric: 'tabular-nums', minWidth: 52, textAlign: 'right' }}
                              >
                                {Math.floor(recSeconds / 60)}:
                                {String(recSeconds % 60).padStart(2, '0')},
                                {String(recCentis).padStart(2, '0')}
                              </span>
                            </div>

                            {isRecPaused ? (
                              <button
                                type="button"
                                id="btnVoiceResumeMic"
                                onClick={resumeVoiceRecording}
                                className="tg-voice-capsule-mic"
                                title="Yozishni davom ettirish"
                              >
                                <Mic size={20} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                id="btnVoicePauseRec"
                                onClick={pauseVoiceRecording}
                                className="tg-voice-capsule-mic is-pause"
                                title="Yozishni pauza qilish"
                              >
                                <Pause size={18} />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={sendVoiceRecording}
                              className="tg-circle-send-btn inside-capsule mode-send"
                              title="Ovozli xabarni yuborish"
                            >
                              <Send id="iconSendPlaneSvg" size={18} />
                              <Mic id="iconMicSvg" size={19} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <form
                          id="chatSendForm"
                          onSubmit={handleSendTextMessage}
                          className="chat-input-bar"
                        >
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

                            {/* Asosiy kapsula (Chapda Skrepka, O'rtada Xabar, O'ngda Emoji — Screenshots 2, 3, 7, 8) */}
                            <div
                              className={`composer-main-capsule relative ${
                                isExpandedComposer ? 'expanded-mode' : ''
                              }`}
                            >
                              {/* Fayl biriktirish (chap tomonda kapsula ichida) */}
                              <div className="relative" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  id="btnChatAttach"
                                  disabled={isUploadingMedia}
                                  onClick={() => {
                                    setAttachMenuOpen((prev) => !prev);
                                    setEmojiMenuOpen(false);
                                  }}
                                  className="chat-attach-btn"
                                  title={
                                    isUploadingMedia
                                      ? 'Fayl yuklanmoqda...'
                                      : 'Rasm, video yoki hujjat biriktirish'
                                  }
                                >
                                  {isUploadingMedia ? (
                                    <Loader2 size={18} className="animate-spin text-indigo-400" />
                                  ) : (
                                    <Paperclip size={19} />
                                  )}
                                </button>

                                {attachMenuOpen && (
                                  <div className="chat-attach-popup open attach-popup-left">
                                    <button
                                      type="button"
                                      onClick={() => photoInputRef.current?.click()}
                                      className="chat-dots-item"
                                    >
                                      <ImageIcon size={17} />
                                      <span>Rasm yoki video</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => fileInputRef.current?.click()}
                                      className="chat-dots-item"
                                    >
                                      <FileText size={17} />
                                      <span>Hujjat</span>
                                    </button>
                                  </div>
                                )}

                                <input
                                  ref={photoInputRef}
                                  type="file"
                                  accept=".jpg,.jpeg,.png,.gif,.webp,.bmp,.svg,.mp4,.webm,.mov,image/*,video/*"
                                  className="hidden"
                                  onChange={handlePhotoOrVideoSelect}
                                />
                                <input
                                  ref={fileInputRef}
                                  type="file"
                                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar"
                                  className="hidden"
                                  onChange={handleFileUpload}
                                />
                              </div>

                              {/* Yozish maydoni (hech qanday ko'k hoshiya yoki avto-takliflarsiz) */}
                              <div className="composer-textarea-wrap">
                                <textarea
                                  id="chatMessageInput"
                                  name="bis_chat_composer_body"
                                  autoComplete="off"
                                  autoCorrect="off"
                                  data-lpignore="true"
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
                                  placeholder="Xabar"
                                />
                              </div>

                              {/* Emoji picker (o'ng tomonda kapsula ichida) */}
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
                                  <Smile size={20} />
                                </button>

                                {emojiMenuOpen && (
                                  <div
                                    id="chatEmojiPopupMenu"
                                    className="chat-emoji-popup open emoji-popup-right"
                                  >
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

                              {/* Yagona kapsula ichidagi Dumaloq Mic / Send tugmasi (Screenshot 3) */}
                              <button
                                id="btnMainSendOrMic"
                                type={isSendMode ? 'submit' : 'button'}
                                onClick={isSendMode ? undefined : startVoiceRecording}
                                className={`tg-circle-send-btn inside-capsule ${
                                  isSendMode ? 'mode-send' : 'mode-mic'
                                }`}
                                title={isSendMode ? 'Yuborish' : 'Ovozli xabar yozish'}
                              >
                                <Send id="iconSendPlaneSvg" size={18} />
                                <Mic id="iconMicSvg" size={19} />
                              </button>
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
              id: msg.id || '',
              idx,
              sender: msg.sender || activeChat?.title || 'Xabar',
              text: msg.text || (msg.isVoice ? 'Ovozli xabar' : msg.docName || 'Media'),
            });
            setMsgContextMenu(null);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          onEdit={(idx, msg) => {
            setReplyTarget(null);
            const isMediaOrDoc = Boolean(
              msg.isPhoto || msg.isVideo || msg.isDoc || msg.docName
            );
            setEditTarget({
              idx,
              text: msg.text || '',
              isMediaOrDoc,
              mediaLabel:
                msg.photoTitle || msg.videoTitle || msg.docName || 'Media ostidagi yozuv',
            });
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
          onSaveToSaved={handleSaveToSavedMessages}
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
            openDeleteConfirmForIndices(activeChat, [idx]);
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
        />

        <MediaUploadPreviewModal
          pendingMedia={pendingMediaUpload}
          onCancel={() => setPendingMediaUpload(null)}
          onConfirmSend={handleConfirmSendPendingMedia}
          onReplaceFile={() =>
            pendingMediaUpload?.isDoc ? fileInputRef.current?.click() : photoInputRef.current?.click()
          }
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
              showToast("Xabar yuqoriga qadab qo'yildi");
            }
            setPinDialog(null);
          }}
        />

        <ConfirmDialog
          dialog={confirmDialog}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={(scope = 'everyone') => {
            if (!confirmDialog) return;
            if (confirmDialog.type === 'deleteMsgs') {
              deleteMessagesInChat(confirmDialog.chatId, confirmDialog.indices, scope);
              setSelectMode(false);
              setSelectedIndices([]);
            }
            setConfirmDialog(null);
          }}
        />
      </div>
    </section>
  );
}
