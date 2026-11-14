import React, { createContext, useContext, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { usePrivacy } from '../../shared/hooks/usePrivacy';
import { useToast } from '../../shared/hooks/useToast';
import { formatMoney as baseFormatMoney, getNowTimeStr } from '../../shared/utils/format';
import {
  DEFAULT_TEACHER_PROFILE,
  INITIAL_GROUPS,
  UNITS_LIST,
  INITIAL_STUDENTS,
  INITIAL_CHAT_HISTORY,
  INITIAL_CHAT_META,
  INITIAL_SHARED_MEDIA,
  GROUP_PHOTOS_MAP,
  INITIAL_COINS_LOG,
  INITIAL_NOTIFICATIONS,
  INITIAL_SUPPORT_SLOTS,
  CENTER_STAFF_LIST,
  getAllChatStudents,
} from './mockData';

const PlatformContext = createContext(null);

export function PlatformProvider({ children }) {
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  const { privacyMode, togglePrivacy } = usePrivacy();
  const { toast } = useToast();

  // Teacher profile state synced with Auth user where available
  const [teacher, setTeacher] = useState(() => ({
    ...DEFAULT_TEACHER_PROFILE,
    name: user?.name || DEFAULT_TEACHER_PROFILE.name,
    phone: user?.phone || DEFAULT_TEACHER_PROFILE.phone,
    avatar: user?.avatar || DEFAULT_TEACHER_PROFILE.avatar,
  }));

  // Core LMS data states
  const [groups, setGroups] = useState(INITIAL_GROUPS);
  const [students, setStudents] = useState(INITIAL_STUDENTS);
  const [activeGroupId, setActiveGroupId] = useState('ENG-512');
  const [unitIndex, setUnitIndex] = useState(2);
  const [mergedUnitsText, setMergedUnitsText] = useState('');
  const [journalOnlyNotDone, setJournalOnlyNotDone] = useState(false);

  // Notifications, Coins & Support slots
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
  const [coinsLog, setCoinsLog] = useState(INITIAL_COINS_LOG);
  const [supportSlots, setSupportSlots] = useState(INITIAL_SUPPORT_SLOTS);

  // Library state
  const [selectedBookId, setSelectedBookId] = useState(null);
  const [tvReaderModal, setTvReaderModal] = useState({ open: false, bookIdOrIdx: null });

  // Messenger state
  const [msgTabType, setMsgTabType] = useState('channels');
  const [activeChatId, setActiveChatId] = useState('ENG-512');
  const [chatTheme, setChatTheme] = useState(() => localStorage.getItem('bis_chat_theme') || 'slate');
  const [chatHistory, setChatHistory] = useState(INITIAL_CHAT_HISTORY);
  const [chatMeta, setChatMeta] = useState(INITIAL_CHAT_META);
  const [chatPinnedMap, setChatPinnedMap] = useState({ 'ENG-512': true });
  const [chatMutedMap, setChatMutedMap] = useState({});
  const [autoDeleteMap, setAutoDeleteMap] = useState({});
  const [manualUnreadChatId, setManualUnreadChatId] = useState(null);
  const [chatFolders, setChatFolders] = useState({
    channels: { name: 'Guruhlar', excluded: [] },
    direct: { name: "O'quvchilar", excluded: [] },
    staff: { name: 'Admin/Ustoz', excluded: [] },
  });
  const [chatSharedMedia, setChatSharedMedia] = useState(INITIAL_SHARED_MEDIA);
  const [groupPhotosMap, setGroupPhotosMap] = useState(GROUP_PHOTOS_MAP);

  // Global overlays state
  const [modalState, setModalState] = useState(null); // { type, payload }
  const [drawerState, setDrawerState] = useState(null); // { type, payload }

  const formatMoney = useCallback(
    (num) => baseFormatMoney(num, privacyMode),
    [privacyMode]
  );

  const formatSharePct = useCallback(
    (pct) => (privacyMode ? '••%' : `${pct !== undefined ? pct : teacher.sharePct}%`),
    [privacyMode, teacher.sharePct]
  );

  const showToast = useCallback(
    (msg, undoCallback) => {
      toast.info(msg, { onUndo: undoCallback, duration: undoCallback ? 10000 : 3800 });
    },
    [toast]
  );

  // Navigation helpers
  const jumpToJournalGroup = useCallback(
    (groupId) => {
      if (groupId) setActiveGroupId(groupId);
      navigate('/app/journal');
    },
    [navigate]
  );

  const openChatInMessenger = useCallback(
    (chatId, tabType) => {
      let nextTab = tabType;
      if (!nextTab) {
        if (INITIAL_GROUPS.some((g) => g.id === chatId)) nextTab = 'channels';
        else if (CENTER_STAFF_LIST.some((s) => s.id === chatId)) nextTab = 'staff';
        else nextTab = 'direct';
      }
      setMsgTabType(nextTab);
      setActiveChatId(chatId);
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: { ...(prev[chatId] || { lastMessageTime: Date.now() }), unreadCount: 0 },
      }));
      navigate('/app/messages');
    },
    [navigate]
  );

  // Group & Unit actions
  const prevUnit = useCallback(() => {
    setMergedUnitsText('');
    setUnitIndex((prev) => (prev - 1 + UNITS_LIST.length) % UNITS_LIST.length);
  }, []);

  const nextUnit = useCallback(() => {
    setMergedUnitsText('');
    setUnitIndex((prev) => (prev + 1) % UNITS_LIST.length);
  }, []);

  const toggleGroupLiveMode = useCallback(
    (groupId) => {
      setGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const nextLive = !g.isLive;
          showToast(
            nextLive
              ? `${g.name}: Dars vaqti boshlandi — «Keldi / Kelmadi» yo'qlamasi ochildi!`
              : `${g.name}: Darsdan oldingi o'quvchilar tahlili ko'rinishiga o'tildi.`
          );
          return { ...g, isLive: nextLive };
        })
      );
    },
    [showToast]
  );

  // Student actions
  const setStudentAttendance = useCallback(
    (studentId, att, reason = '') => {
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, att, attReason: reason } : s))
      );
    },
    []
  );

  const markAllPresentInGroup = useCallback(
    (groupId) => {
      setStudents((prev) =>
        prev.map((s) =>
          (s.group === groupId || groupId === 'ENG-512') && s.finance !== 'black'
            ? { ...s, att: 'present', attReason: '' }
            : s
        )
      );
      showToast(`${groupId} guruhidagi barcha faol o'quvchilar «Keldi» deb belgilandi!`);
    },
    [showToast]
  );

  const setStudentActivity = useCallback(
    (studentId, act) => {
      const target = students.find((s) => s.id === studentId);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId
            ? { ...s, act, coins: act === 5 ? s.coins + 5 : s.coins }
            : s
        )
      );
      if (target) {
        if (act === 5) {
          setCoinsLog((prev) => [
            {
              name: target.name,
              group: target.group,
              amount: '+5',
              reason: 'Darsda 5 faollik bahosi olgani uchun',
              time: getNowTimeStr(),
            },
            ...prev,
          ]);
          showToast(`${target.name}: faollik 5 baho va +5 Tanga qo'shildi!`);
        } else {
          showToast(`${target.name}: darsdagi faollik ${act} baho deb saqlandi`);
        }
      }
    },
    [students, showToast]
  );

  const giveCoinToStudent = useCallback(
    (studentId, delta, reason) => {
      const target = students.find((s) => s.id === studentId);
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, coins: s.coins + delta } : s))
      );
      if (target) {
        setCoinsLog((prev) => [
          {
            name: target.name,
            group: target.group,
            amount: `+${delta}`,
            reason: reason || "Ustoz rag'batlantirishi",
            time: getNowTimeStr(),
          },
          ...prev,
        ]);
        showToast(`${target.name}ga +${delta} Tanga berildi (${getNowTimeStr()})`);
      }
    },
    [students, showToast]
  );

  const removeStudentWithUndo = useCallback(
    (studentId) => {
      const idx = students.findIndex((s) => s.id === studentId);
      if (idx === -1) return;
      const removed = students[idx];
      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      setDrawerState(null);
      showToast(`${removed.name} guruhdan chiqarildi`, () => {
        setStudents((prev) => {
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, removed);
          return next;
        });
        showToast(`${removed.name} guruhga qayta tiklandi!`);
      });
    },
    [students, showToast]
  );

  // Support booking
  const bookSupportSlot = useCallback(
    (studentName, timeStr) => {
      showToast(`${studentName} soat ${timeStr} dagi yordamchi ustoz darsiga yozildi (${getNowTimeStr()})`);
    },
    [showToast]
  );

  // Teacher profile updates
  const saveTeacherProfile = useCallback(
    (patch) => {
      setTeacher((prev) => ({ ...prev, ...patch }));
      if (patch.name || patch.phone || patch.avatar) {
        updateProfile({
          ...(patch.name ? { name: patch.name } : {}),
          ...(patch.phone ? { phone: patch.phone } : {}),
          ...(patch.avatar ? { avatar: patch.avatar } : {}),
        });
      }
      showToast(`Shaxsiy kabinet ma'lumotlari saqlandi (${getNowTimeStr()})`);
    },
    [updateProfile, showToast]
  );

  // Messenger actions
  const sendMessageToChat = useCallback(
    (chatId, msgPartial) => {
      const msg = {
        sender: teacher.name,
        role: 'Ustoz',
        roleCls: 'rt-main',
        avatar: teacher.avatar,
        mine: true,
        date: 'Bugun, 24-Oktyabr',
        time: getNowTimeStr(),
        ...msgPartial,
      };
      setChatHistory((prev) => ({
        ...prev,
        [chatId]: [...(prev[chatId] || []), msg],
      }));
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: {
          ...(prev[chatId] || {}),
          lastMessageTime: Date.now(),
          lastText: msg.text || (msg.isVoice ? 'Ovozli xabar' : msg.isPhoto ? 'Foto' : msg.docName || 'Xabar'),
          unreadCount: 0,
        },
      }));
    },
    [teacher.name, teacher.avatar]
  );

  const sendResourceToGroupChat = useCallback(
    (groupId, resourceText) => {
      sendMessageToChat(groupId, {
        text: `${resourceText} — guruhga biriktirildi.`,
      });
      showToast(`«${resourceText}» ${groupId} guruhiga yuborildi (${getNowTimeStr()})`);
    },
    [sendMessageToChat, showToast]
  );

  const editMessageInChat = useCallback((chatId, idx, newText) => {
    setChatHistory((prev) => {
      const list = [...(prev[chatId] || [])];
      if (!list[idx]) return prev;
      list[idx] = { ...list[idx], text: newText, edited: true };
      return { ...prev, [chatId]: list };
    });
    setChatMeta((prev) => ({
      ...prev,
      [chatId]: { ...(prev[chatId] || {}), lastText: newText },
    }));
    showToast('Xabar muvaffaqiyatli tahrirlandi');
  }, [showToast]);

  const deleteMessagesInChat = useCallback((chatId, indices) => {
    setChatHistory((prev) => {
      const list = prev[chatId] || [];
      return { ...prev, [chatId]: list.filter((_, i) => !indices.includes(i)) };
    });
    showToast(indices.length > 1 ? "Tanlangan xabarlar o'chirildi" : "Xabar o'chirildi");
  }, [showToast]);

  const toggleReactionInChat = useCallback(
    (chatId, idx, emoji) => {
      setChatHistory((prev) => {
        const list = [...(prev[chatId] || [])];
        const target = list[idx];
        if (!target) return prev;
        if (target.reaction && target.reaction.emoji === emoji && target.reaction.isMine) {
          const { reaction: _r, ...rest } = target;
          list[idx] = rest;
          showToast('Reaksiya olib tashlandi');
        } else {
          list[idx] = {
            ...target,
            reaction: { emoji, user: teacher.name, avatar: teacher.avatar, isMine: true },
          };
          showToast(`${emoji} reaksiyasi qo'yildi`);
        }
        return { ...prev, [chatId]: list };
      });
    },
    [teacher.name, teacher.avatar, showToast]
  );

  const clearChatHistory = useCallback(
    (chatId) => {
      setChatHistory((prev) => ({ ...prev, [chatId]: [] }));
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: { ...(prev[chatId] || {}), lastText: 'Tarix tozalandi' },
      }));
      showToast('Yozishmalar tarixi tozalandi');
    },
    [showToast]
  );

  const deleteChat = useCallback(
    (chatId, folderKey) => {
      setChatHistory((prev) => ({ ...prev, [chatId]: [] }));
      setChatFolders((prev) => {
        const folder = prev[folderKey];
        if (!folder || folder.excluded.includes(chatId)) return prev;
        return {
          ...prev,
          [folderKey]: { ...folder, excluded: [...folder.excluded, chatId] },
        };
      });
      showToast("Chat o'chirildi");
    },
    [showToast]
  );

  const toggleChatPin = useCallback(
    (chatId) => {
      setChatPinnedMap((prev) => {
        const next = !prev[chatId];
        showToast(next ? "Chat yuqoriga qadab qo'yildi" : 'Qadash olib tashlandi');
        return { ...prev, [chatId]: next };
      });
    },
    [showToast]
  );

  const toggleChatMute = useCallback(
    (chatId) => {
      setChatMutedMap((prev) => {
        const next = !prev[chatId];
        showToast(next ? "Chat ovozi o'chirildi" : 'Chat ovozi yoqildi');
        return { ...prev, [chatId]: next };
      });
    },
    [showToast]
  );

  const toggleChatUnread = useCallback(
    (chatId) => {
      const currUnread = chatMeta[chatId]?.unreadCount || 0;
      if (currUnread > 0) {
        if (manualUnreadChatId === chatId) setManualUnreadChatId(null);
        setChatMeta((prev) => ({ ...prev, [chatId]: { ...(prev[chatId] || {}), unreadCount: 0 } }));
      } else {
        setManualUnreadChatId(chatId);
        setChatMeta((prev) => ({ ...prev, [chatId]: { ...(prev[chatId] || {}), unreadCount: 1 } }));
      }
    },
    [chatMeta, manualUnreadChatId]
  );

  const setAutoDeleteForChat = useCallback(
    (chatId, val) => {
      setAutoDeleteMap((prev) => ({ ...prev, [chatId]: val }));
      setChatHistory((prev) => ({
        ...prev,
        [chatId]: [
          ...(prev[chatId] || []),
          {
            isSystem: true,
            date: 'Bugun, 24-Oktyabr',
            text:
              val === "O'chirilgan"
                ? "Siz avto-o'chirish taymerini o'chirdingiz"
                : `Siz xabarlarni avto-o'chirishni ${val}ga sozladingiz`,
          },
        ],
      }));
      showToast(`Avto-o'chirish: ${val}`);
    },
    [showToast]
  );

  const saveFolderConfig = useCallback(
    (folderKey, name, excluded) => {
      setChatFolders((prev) => ({
        ...prev,
        [folderKey]: { ...prev[folderKey], name: name || prev[folderKey].name, excluded },
      }));
      showToast(`«${name || chatFolders[folderKey]?.name}» bo'limi yangilandi`);
    },
    [chatFolders, showToast]
  );

  const updateChatTheme = useCallback((nextTheme) => {
    setChatTheme(nextTheme);
    localStorage.setItem('bis_chat_theme', nextTheme);
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    showToast("Barcha bildirishnomalar o'qilgan deb belgilandi");
  }, [showToast]);

  // Overlay helpers
  const closeModal = useCallback(() => setModalState(null), []);
  const closeDrawer = useCallback(() => setDrawerState(null), []);

  const openStatusListModal = useCallback(
    (statusKey) => setModalState({ type: 'statusList', payload: { statusKey } }),
    []
  );
  const openCoinRewardModal = useCallback(
    (studentId) => setModalState({ type: 'coinReward', payload: { studentId } }),
    []
  );
  const openAttendanceReasonModal = useCallback(
    (studentId, attType) => setModalState({ type: 'attReason', payload: { studentId, attType } }),
    []
  );
  const openScoreXrayModal = useCallback(
    (studentId, score) => setModalState({ type: 'scoreXray', payload: { studentId, score } }),
    []
  );
  const openSupportBookingModal = useCallback(
    (studentId) => setModalState({ type: 'supportBook', payload: { studentId } }),
    []
  );
  const openMergeUnitsModal = useCallback(
    () => setModalState({ type: 'mergeUnits', payload: {} }),
    []
  );
  const openCoinsHistoryModal = useCallback(
    () => setModalState({ type: 'coinsHistory', payload: {} }),
    []
  );
  const openSettingsModal = useCallback(
    () => setModalState({ type: 'settings', payload: {} }),
    []
  );
  const openTeacherMetricsModal = useCallback(
    (teacherName) => setModalState({ type: 'teacherMetrics', payload: { teacherName } }),
    []
  );
  const openImagePreviewModal = useCallback(
    (title, src) => setModalState({ type: 'imagePreview', payload: { title, src } }),
    []
  );

  const openStudentProfileDrawer = useCallback(
    (studentId) => setDrawerState({ type: 'studentProfile', payload: { studentId } }),
    []
  );
  const openMiniChatDrawer = useCallback(
    (targetId, customTitle, customRole) =>
      setDrawerState({ type: 'miniChat', payload: { targetId, customTitle, customRole } }),
    []
  );
  const openNotificationsDrawer = useCallback(
    () => setDrawerState({ type: 'notifications', payload: {} }),
    []
  );

  const openPresentationMode = useCallback(
    (bookIdOrIdx) => setTvReaderModal({ open: true, bookIdOrIdx }),
    []
  );
  const closePresentationMode = useCallback(
    () => setTvReaderModal({ open: false, bookIdOrIdx: null }),
    []
  );

  const value = {
    teacher,
    saveTeacherProfile,
    groups,
    students,
    activeGroupId,
    setActiveGroupId,
    unitIndex,
    setUnitIndex,
    prevUnit,
    nextUnit,
    mergedUnitsText,
    setMergedUnitsText,
    journalOnlyNotDone,
    setJournalOnlyNotDone,
    toggleGroupLiveMode,
    setStudentAttendance,
    markAllPresentInGroup,
    setStudentActivity,
    giveCoinToStudent,
    removeStudentWithUndo,
    notifications,
    markAllNotificationsRead,
    coinsLog,
    supportSlots,
    bookSupportSlot,
    selectedBookId,
    setSelectedBookId,
    tvReaderModal,
    openPresentationMode,
    closePresentationMode,
    sendResourceToGroupChat,
    privacyMode,
    togglePrivacy,
    formatMoney,
    formatSharePct,
    showToast,
    jumpToJournalGroup,
    openChatInMessenger,
    // Messenger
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
    manualUnreadChatId,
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
    allChatStudents: getAllChatStudents(),
    // Overlays
    modalState,
    closeModal,
    drawerState,
    closeDrawer,
    openStatusListModal,
    openCoinRewardModal,
    openAttendanceReasonModal,
    openScoreXrayModal,
    openSupportBookingModal,
    openMergeUnitsModal,
    openCoinsHistoryModal,
    openSettingsModal,
    openTeacherMetricsModal,
    openImagePreviewModal,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openNotificationsDrawer,
  };

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within a PlatformProvider');
  }
  return ctx;
}

