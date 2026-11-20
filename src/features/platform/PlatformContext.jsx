import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useAuth,
  refreshAuthTokenSilently,
  detectClientAppMode,
} from '../auth/AuthContext';
import { usePrivacy } from '../../shared/hooks/usePrivacy';
import { useToast } from '../../shared/hooks/useToast';
import { useTheme } from '../../shared/hooks/useTheme';
import { formatMoney as baseFormatMoney, getNowTimeStr } from '../../shared/utils/format';
import { checkSupabaseConnection } from '../../services/supabaseClient';
import { socketService } from '../../services/socket';
import { askNvidiaAI } from '../../services/nvidiaAiService';
import {
  buildReceptionGateAlert,
  getDebtorStudents,
  recomputeGroupsFromStudents,
  buildSupportDispatchTicket,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
} from '../finance/financeUtils';

const PlatformContext = createContext(null);

const EMPTY_TEACHER_SHELL = {
  id: '',
  uuid: '',
  name: "O'qituvchi",
  role: "O'qituvchi",
  phone: '',
  email: '',
  branch: '',
  title: '',
  telegram: '',
  bio: '',
  sharePct: 50,
  cardNumber: '',
  notificationsEnabled: false,
  notifyBeforeMinutes: 10,
  uiThemeMode: 'light',
  uiLanguage: 'uz',
  avatar: '',
};

function sanitizeAvatarUrl(rawAvt) {
  const val = String(rawAvt || '').trim();
  if (
    val ===
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80'
  ) {
    return '';
  }
  return val;
}

function buildChatMetaFromMessages(chatMap = {}) {
  const meta = {};
  Object.entries(chatMap).forEach(([chatKey, msgs]) => {
    const list = Array.isArray(msgs) ? msgs : [];
    const last = list[list.length - 1];
    meta[chatKey] = {
      lastMessageTime: last?.createdAt ? new Date(last.createdAt).getTime() || Date.now() : 0,
      lastText:
        last?.text ||
        (last?.isVoice
          ? 'Ovozli xabar'
          : last?.isVideo
          ? 'Video'
          : last?.isPhoto
          ? 'Foto'
          : last?.docName || ''),
      unreadCount: 0,
    };
  });
  return meta;
}

export function PlatformProvider({ children }) {
  const navigate = useNavigate();
  const { user, isAuthenticated, accessToken, updateProfile, logout } = useAuth();
  const { privacyMode, togglePrivacy } = usePrivacy();
  const { toast } = useToast();
  const { setTheme } = useTheme();

  const [teacher, setTeacher] = useState(() => ({
    ...EMPTY_TEACHER_SHELL,
    id: user?.id || '',
    uuid: user?.uuid || '',
    name: user?.name || EMPTY_TEACHER_SHELL.name,
    phone: user?.phone || '',
    email: user?.email || '',
    branch: user?.branch || '',
    title: user?.title || '',
    telegram: user?.telegram || '',
    cardNumber: user?.cardNumber || '',
    sharePct: Number(user?.sharePct) || 50,
    notificationsEnabled: Boolean(user?.notificationsEnabled),
    notifyBeforeMinutes: Number(user?.notifyBeforeMinutes || 10),
    uiThemeMode: user?.uiThemeMode || 'light',
    uiLanguage: user?.uiLanguage || 'uz',
    avatar: sanitizeAvatarUrl(user?.avatar),
  }));

  useEffect(() => {
    if (!user) return;
    setTeacher((prev) => ({
      ...prev,
      id: user.id || prev.id,
      uuid: user.uuid || prev.uuid,
      name: user.name || prev.name,
      phone: user.phone ?? prev.phone,
      email: user.email ?? prev.email,
      branch: user.branch ?? prev.branch,
      title: user.title ?? prev.title,
      telegram: user.telegram ?? prev.telegram,
      cardNumber: user.cardNumber ?? prev.cardNumber,
      sharePct: Number(user.sharePct || prev.sharePct || 50),
      notificationsEnabled:
        user.notificationsEnabled !== undefined
          ? Boolean(user.notificationsEnabled)
          : prev.notificationsEnabled,
      notifyBeforeMinutes:
        user.notifyBeforeMinutes !== undefined
          ? Number(user.notifyBeforeMinutes)
          : prev.notifyBeforeMinutes,
      uiThemeMode: user.uiThemeMode || prev.uiThemeMode,
      uiLanguage: user.uiLanguage || prev.uiLanguage,
      avatar: sanitizeAvatarUrl(user.avatar) || prev.avatar,
    }));
  }, [user]);

  // Core LMS data states hydrated strictly from Go Backend Database (/api/platform/state)
  const [students, setStudents] = useState([]);
  const [rawGroups, setRawGroups] = useState([]);
  const [staffUsers, setStaffUsers] = useState([]);
  const [curriculumUnits, setCurriculumUnits] = useState([]);
  const [libraryMaterials, setLibraryMaterials] = useState([]);
  const [rankingData, setRankingData] = useState({
    overallScore: 0,
    rank: 0,
    retentionRate: 0,
    avgStudentScore: 0,
    estimatedBonusUzs: 0,
    leaderboard: [],
  });
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [supportSlots, setSupportSlots] = useState([]);
  const [extraCards, setExtraCards] = useState([]);
  const [isPlatformLoading, setIsPlatformLoading] = useState(true);

  const groups = recomputeGroupsFromStudents(rawGroups, students);

  const [activeGroupId, setActiveGroupId] = useState('');
  const [unitIndex, setUnitIndex] = useState(0);
  const [mergedUnitsText, setMergedUnitsText] = useState('');
  const [journalOnlyNotDone, setJournalOnlyNotDone] = useState(false);

  const [activeFinanceTab, setActiveFinanceTab] = useState('paid');
  const [selectedFinanceGroupId, setSelectedFinanceGroupId] = useState(null);
  const [receptionGateAlerts, setReceptionGateAlerts] = useState([]);
  const [supabaseConnected, setSupabaseConnected] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState({
    wsConnected: false,
    supabaseRealtimeConnected: false,
  });
  const [supportDispatchQueue, setSupportDispatchQueue] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [coinsLog, setCoinsLog] = useState([]);
  const [appLanguage, setAppLanguage] = useState(() => {
    try {
      return localStorage.getItem('bis_app_lang') || 'uz';
    } catch {
      return 'uz';
    }
  });

  const [calendarColsByMonth, setCalendarColsByMonth] = useState(null);
  const [serverTimeMeta, setServerTimeMeta] = useState(null);

  // Library UI state
  const [selectedBookId, setSelectedBookId] = useState(null);
  const [tvReaderModal, setTvReaderModal] = useState({ open: false, bookIdOrIdx: null });

  // Messenger state (100% live from DB + WS + Supabase Realtime)
  const [msgTabType, setMsgTabType] = useState('channels');
  const [activeChatId, setActiveChatId] = useState('');
  const [chatTheme, setChatTheme] = useState(() => localStorage.getItem('bis_chat_theme') || 'slate');
  const [chatHistory, setChatHistory] = useState({});
  const [chatMeta, setChatMeta] = useState({});
  const [chatPinnedMap, setChatPinnedMap] = useState({});
  const [chatMutedMap, setChatMutedMap] = useState({});
  const [autoDeleteMap, setAutoDeleteMap] = useState({});
  const [manualUnreadChatId, setManualUnreadChatId] = useState(null);
  const [chatFolders, setChatFolders] = useState({
    channels: { name: 'Guruhlar', excluded: [] },
    direct: { name: "O'quvchilar", excluded: [] },
    staff: { name: 'Admin/Ustoz', excluded: [] },
  });
  const [chatSharedMedia, setChatSharedMedia] = useState({});
  const [groupPhotosMap, setGroupPhotosMap] = useState({});

  // Global overlays state
  const [modalState, setModalState] = useState(null);
  const [drawerState, setDrawerState] = useState(null);

  const syncTimerRef = useRef(null);
  const themeSyncedOnceRef = useRef(false);

  const showToast = useCallback(
    (msg, secondArg) => {
      if (!msg) return;
      if (typeof secondArg === 'function') {
        toast.info(msg, { onUndo: secondArg, duration: 10000 });
      } else if (secondArg === 'error') {
        toast.error(msg, { duration: 4800 });
      } else if (secondArg === 'success') {
        toast.success(msg, { duration: 3500 });
      } else if (secondArg === 'warning') {
        toast.warning(msg, { duration: 4500 });
      } else {
        toast.info(msg, { duration: 3800 });
      }
    },
    [toast]
  );

  // Sync state from Go Backend Database (/api/platform/state)
  const applyBackendState = useCallback(
    (rawPayload) => {
      const stateObj = rawPayload?.state || rawPayload;
      if (!stateObj || typeof stateObj !== 'object') return;

      if (Array.isArray(stateObj.students)) {
        setStudents(stateObj.students);
      }
      if (Array.isArray(stateObj.groups)) {
        setRawGroups(stateObj.groups);
        if (stateObj.groups.length > 0) {
          setActiveGroupId((prev) => {
            if (prev && stateObj.groups.some((g) => g.id === prev)) return prev;
            const pinned = stateObj.groups.find((g) => g.isPinned);
            return pinned ? pinned.id : stateObj.groups[0].id;
          });
          setActiveChatId((prev) => {
            if (prev) return prev;
            return stateObj.groups[0].id;
          });
        }
      }
      if (Array.isArray(stateObj.staffUsers)) {
        setStaffUsers(stateObj.staffUsers);
      }
      if (Array.isArray(stateObj.curriculumUnits)) {
        setCurriculumUnits(stateObj.curriculumUnits);
      }
      if (Array.isArray(stateObj.libraryMaterials)) {
        setLibraryMaterials(stateObj.libraryMaterials);
      }
      if (stateObj.rankingData && typeof stateObj.rankingData === 'object') {
        setRankingData(stateObj.rankingData);
      }
      if (Array.isArray(stateObj.paymentHistory)) {
        setPaymentHistory(stateObj.paymentHistory);
      }
      if (Array.isArray(stateObj.supportSlots)) {
        setSupportSlots(stateObj.supportSlots);
      }
      if (Array.isArray(stateObj.extraCards)) {
        setExtraCards(stateObj.extraCards);
      }
      if (stateObj.calendarColsByMonth) {
        setCalendarColsByMonth(stateObj.calendarColsByMonth);
      }
      if (stateObj.serverTimeMs) {
        setServerTimeMeta({
          serverTimeMs: stateObj.serverTimeMs,
          tashkentDateIso: stateObj.tashkentDateIso,
          tashkentTimeStr: stateObj.tashkentTimeStr,
          weekdayUz: stateObj.weekdayUz,
        });
      }
      if (Array.isArray(stateObj.receptionGateAlerts)) {
        setReceptionGateAlerts(stateObj.receptionGateAlerts);
      }
      if (Array.isArray(stateObj.supportDispatchQueue)) {
        setSupportDispatchQueue(stateObj.supportDispatchQueue);
      }
      if (Array.isArray(stateObj.notifications)) {
        setNotifications(stateObj.notifications);
      }
      if (Array.isArray(stateObj.coinsLog)) {
        setCoinsLog(stateObj.coinsLog);
      }
      if (stateObj.chatMessages && typeof stateObj.chatMessages === 'object') {
        setChatHistory(stateObj.chatMessages);
        setChatMeta((prev) => {
          const fresh = buildChatMetaFromMessages(stateObj.chatMessages);
          const merged = { ...fresh };
          Object.keys(prev).forEach((k) => {
            if (!merged[k]) merged[k] = prev[k];
            else if (prev[k]?.unreadCount) {
              merged[k] = { ...merged[k], unreadCount: prev[k].unreadCount };
            }
          });
          return merged;
        });
      }
      if (stateObj.teacher) {
        const normalizedRole = String(stateObj.teacher.role || '').includes('IELTS')
          ? "O'qituvchi"
          : stateObj.teacher.role || "O'qituvchi";
        const normalizedShare = Number(stateObj.teacher.sharePct) || 50;
        const cleanServerAvt = sanitizeAvatarUrl(
          stateObj.teacher.avatar ?? stateObj.teacher.avatarUrl ?? ''
        );
        const serverTheme = stateObj.teacher.uiThemeMode;
        if (serverTheme && !themeSyncedOnceRef.current) {
          themeSyncedOnceRef.current = true;
          setTheme(serverTheme);
        }
        if (stateObj.teacher.uiLanguage) {
          setAppLanguage(stateObj.teacher.uiLanguage);
          try {
            localStorage.setItem('bis_app_lang', stateObj.teacher.uiLanguage);
          } catch {
            // ignore
          }
        }
        setTeacher((prev) => ({
          ...prev,
          ...stateObj.teacher,
          id: stateObj.teacher.id || prev.id,
          role: normalizedRole,
          sharePct: normalizedShare,
          avatar: cleanServerAvt,
          cardNumber:
            stateObj.teacher.cardNumber ??
            stateObj.teacher.payoutCardNumber ??
            prev.cardNumber,
          telegram:
            stateObj.teacher.telegram ??
            stateObj.teacher.telegramHandle ??
            prev.telegram,
        }));
      }
    },
    [setTheme]
  );

  // Remove legacy localStorage caches once so browser storage never overrides server DB
  useEffect(() => {
    try {
      localStorage.removeItem('bis_students_v8');
      localStorage.removeItem('bis_reception_alerts_v8');
      localStorage.removeItem('bis_support_queue_v8');
      sessionStorage.removeItem('bis_cached_groups');
    } catch {
      // ignore
    }
  }, []);

  // Strictly authenticated backend bridge (Bearer token only — NO X-Teacher-Id bypass!)
  const teacherFetch = useCallback(
    async (url, options = {}) => {
      const token =
        accessToken ||
        (typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null);
      const appMode = detectClientAppMode();
      const buildHeaders = (bearer) => ({
        ...(options.headers || {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        'X-App-Mode': appMode,
      });
      let res = await fetch(url, { ...options, headers: buildHeaders(token) });
      if (res.status === 401) {
        const refreshed = await refreshAuthTokenSilently();
        if (refreshed?.token) {
          res = await fetch(url, {
            ...options,
            headers: buildHeaders(refreshed.token),
          });
        } else {
          await logout();
        }
      }
      return res;
    },
    [accessToken, logout]
  );

  const refreshPlatformState = useCallback(async () => {
    if (!isAuthenticated || !accessToken) return;
    try {
      const res = await teacherFetch('/api/platform/state');
      if (res.ok) {
        const data = await res.json();
        if (data) applyBackendState(data);
      }
    } catch {
      // silent refresh retry on next event
    }
  }, [isAuthenticated, accessToken, teacherFetch, applyBackendState]);

  const scheduleSilentSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      refreshPlatformState();
    }, 450);
  }, [refreshPlatformState]);

  // Hydrate full teacher-scoped state when authenticated; clear on logout
  useEffect(() => {
    if (!isAuthenticated || !accessToken) {
      setStudents([]);
      setRawGroups([]);
      setStaffUsers([]);
      setCurriculumUnits([]);
      setLibraryMaterials([]);
      setPaymentHistory([]);
      setSupportSlots([]);
      setExtraCards([]);
      setReceptionGateAlerts([]);
      setSupportDispatchQueue([]);
      setNotifications([]);
      setCoinsLog([]);
      setChatHistory({});
      setChatMeta({});
      setIsPlatformLoading(false);
      socketService.disconnect();
      return;
    }

    let mounted = true;
    setIsPlatformLoading(true);
    (async () => {
      try {
        const res = await teacherFetch('/api/platform/state');
        if (res.ok) {
          const data = await res.json();
          if (mounted && data) {
            applyBackendState(data);
          }
        }
      } catch {
        if (mounted) {
          showToast("Server bilan bog'lanib bo'lmadi", 'error');
        }
      } finally {
        if (mounted) {
          setIsPlatformLoading(false);
        }
      }
      const ok = await checkSupabaseConnection();
      if (mounted) {
        setSupabaseConnected(ok);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [isAuthenticated, accessToken, teacherFetch, applyBackendState, showToast]);

  // Wire Dual Real-Time: Go WebSocket Hub (/api/ws) + Supabase Realtime (postgres_changes)
  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;

    socketService.connect(accessToken).catch(() => {});
    const unsubStatus = socketService.onConnectionChange((st) => {
      setRealtimeStatus(st);
    });

    const unsubEvents = socketService.onPlatformEvent((evt) => {
      if (!evt?.type) return;

      if (evt.type === 'lesson:auto_started') {
        const gName = evt.payload?.groupName || evt.payload?.groupId || 'Guruh';
        showToast(`${gName} darsi jadval bo'yicha avtomatik boshlandi!`, 'success');
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'lesson:auto_ended') {
        const gName = evt.payload?.groupName || evt.payload?.groupId || 'Guruh';
        const rem = evt.payload?.attendanceReminder;
        showToast(
          rem
            ? `${gName} darsi yakunlandi. ${rem}`
            : `${gName} darsi jadval bo'yicha avtomatik yakunlandi`,
          rem ? 'warning' : 'info'
        );
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'lesson:live_changed') {
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'chat:message') {
        if (evt.source === 'go_ws' && evt.payload?.chatKey && evt.payload?.message) {
          const chatKey = evt.payload.chatKey;
          const incoming = evt.payload.message;
          setChatHistory((prev) => {
            const list = prev[chatKey] || [];
            if (incoming.id && list.some((m) => m.id === incoming.id)) {
              return prev;
            }
            return { ...prev, [chatKey]: [...list, incoming] };
          });
          setChatMeta((prev) => ({
            ...prev,
            [chatKey]: {
              ...(prev[chatKey] || {}),
              lastMessageTime: Date.now(),
              lastText: incoming.text || 'Yangi xabar',
              unreadCount:
                chatKey === activeChatId ? 0 : (prev[chatKey]?.unreadCount || 0) + 1,
            },
          }));
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'chat:edited' || evt.type === 'chat:deleted') {
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'platform:sync') {
        // E.g. Reception inserted a new student into Supabase `group_enrollments` or `users`!
        scheduleSilentSync();
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [isAuthenticated, accessToken, activeChatId, scheduleSilentSync, showToast]);

  const formatMoney = useCallback(
    (num) => baseFormatMoney(num, privacyMode),
    [privacyMode]
  );

  const formatSharePct = useCallback(
    (pct) => (privacyMode ? '••%' : `${pct !== undefined ? pct : teacher.sharePct}%`),
    [privacyMode, teacher.sharePct]
  );

  // Navigation helpers
  const jumpToJournalGroup = useCallback(
    (groupId) => {
      if (groupId) setActiveGroupId(groupId);
      navigate('/app/journal');
    },
    [navigate]
  );

  const jumpToFinanceTab = useCallback(
    (tabKey, groupId) => {
      const studentSections = ['groups', 'list', 'top'];
      const financeSections = ['paid', 'debtors', 'salary'];
      if (tabKey && studentSections.includes(tabKey)) {
        setActiveFinanceTab(tabKey);
        if (groupId !== undefined) {
          setSelectedFinanceGroupId(groupId);
        } else if (tabKey === 'groups') {
          setSelectedFinanceGroupId(null);
        }
        navigate(`/app/students/${tabKey}`);
      } else if (tabKey && financeSections.includes(tabKey)) {
        setActiveFinanceTab(tabKey);
        navigate(`/app/finance/${tabKey}`);
      } else {
        setActiveFinanceTab('paid');
        navigate('/app/finance/paid');
      }
    },
    [navigate]
  );

  const openChatInMessenger = useCallback(
    (chatId, tabType) => {
      let nextTab = tabType;
      if (!nextTab) {
        if (rawGroups.some((g) => g.id === chatId)) nextTab = 'channels';
        else if (staffUsers.some((s) => s.id === chatId) || chatId === 'STF-5') nextTab = 'staff';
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
    [navigate, rawGroups, staffUsers]
  );

  // Group & Curriculum Unit actions
  const prevUnit = useCallback(() => {
    setMergedUnitsText('');
    setUnitIndex((prev) => {
      const len = Math.max(curriculumUnits.length, 1);
      return (prev - 1 + len) % len;
    });
  }, [curriculumUnits.length]);

  const nextUnit = useCallback(() => {
    setMergedUnitsText('');
    setUnitIndex((prev) => {
      const len = Math.max(curriculumUnits.length, 1);
      return (prev + 1) % len;
    });
  }, [curriculumUnits.length]);

  const createGroup = useCallback(
    async (payload) => {
      try {
        const res = await teacherFetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Guruh yaratib bo'lmadi"}`, 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${d?.group?.name || 'Yangi guruh'} bazaga saqlandi`, 'success');
        return d?.group || null;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan bog'lanishda xatolik", 'error');
        return null;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const updateGroup = useCallback(
    async (groupId, patch) => {
      const prevGroups = rawGroups;
      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g))
      );
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setRawGroups(prevGroups);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Guruh yangilanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${groupId} guruhi bazaga saqlandi`, 'success');
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  // Editable Curriculum & Schedule Block (Pre-Intermediate • Dushanba – Chorshanba – Juma / Unit 12.3)
  const saveGroupCurriculum = useCallback(
    async (groupId, payload) => {
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/curriculum`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Jadval va mavzu saqlanmadi'}`, 'error');
          return { ok: false, error: d?.error || d?.message };
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Dars jadvali va mavzu bazaga saqlandi', 'success');
        return { ok: true, state: d?.state };
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return { ok: false, error: "Server bilan aloqa yo'q" };
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const toggleGroupPin = useCallback(
    async (groupId) => {
      const prevGroups = rawGroups;
      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, isPinned: !g.isPinned } : g))
      );
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/toggle-pin`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setRawGroups(prevGroups);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Qadash saqlanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  const deleteGroup = useCallback(
    async (groupId) => {
      const prevGroups = rawGroups;
      setRawGroups((prev) => prev.filter((g) => g.id !== groupId));
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}`, {
          method: 'DELETE',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setRawGroups(prevGroups);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Guruh o'chirilmadi"}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${groupId} guruhi bazadan o'chirildi`, 'success');
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  const toggleGroupLiveMode = useCallback(
    async (groupId) => {
      const targetGroup = rawGroups.find((g) => g.id === groupId);
      const eligibility = evaluateLessonStartEligibility(targetGroup, new Date());
      if (!eligibility.allowed) {
        showToast(eligibility.message, 'warning');
        return false;
      }

      const nextLive = !targetGroup.isLive;
      const unmarkedBeforeClose = !nextLive
        ? getUnmarkedAttendanceReminder(students, groupId)
        : null;

      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, isLive: nextLive } : g))
      );

      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/toggle-live`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setRawGroups((prev) =>
            prev.map((g) => (g.id === groupId ? { ...g, isLive: targetGroup.isLive } : g))
          );
          showToast(
            `Bazaga yozilmadi: ${d?.error || d?.message || "Dars holatini o'zgartirib bo'lmadi"}`,
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);

        if (nextLive) {
          showToast(
            d?.message || `${targetGroup.name}: Dars boshlandi — o'quvchilarga bildirishnoma yuborildi`,
            'success'
          );
        } else {
          const reminderText =
            d?.unmarkedSummary?.reminderText || unmarkedBeforeClose?.reminderText || '';
          if (reminderText) {
            showToast(`${targetGroup.name} darsi yakunlandi. ${reminderText}`, 'warning');
          } else {
            showToast(d?.message || `${targetGroup.name}: Dars yakunlandi va bazaga saqlandi`, 'success');
          }
        }
        return true;
      } catch {
        setRawGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, isLive: targetGroup.isLive } : g))
        );
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [rawGroups, students, showToast, applyBackendState, teacherFetch]
  );

  const closeGroupLesson = useCallback(
    async (groupId) => {
      const targetGroup = rawGroups.find((g) => g.id === groupId);
      if (!targetGroup) return false;
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/close-lesson`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Dars yopilmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        if (d?.unmarkedSummary?.unmarkedCount > 0) {
          showToast(
            `${targetGroup.name} darsi yakunlandi. ${d.unmarkedSummary.reminderText}`,
            'warning'
          );
        } else {
          showToast(d?.message || `${targetGroup.name} darsi yakunlandi va saqlandi`, 'success');
        }
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  // Student CRUD, Attendance, Grades, Scores, Coins & Payments persisted strictly to Supabase via Go
  const createStudent = useCallback(
    async (payload) => {
      try {
        const res = await teacherFetch('/api/students', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "O'quvchi qo'shilmadi"}`, 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${d?.student?.name || "Yangi o'quvchi"} bazaga saqlandi`, 'success');
        return d?.student || null;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return null;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const updateStudent = useCallback(
    async (studentId, patch) => {
      const prevStudents = students;
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, ...patch } : s))
      );
      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setStudents(prevStudents);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "O'quvchi yangilanmadi"}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "O'quvchi ma'lumotlari bazaga saqlandi", 'success');
        return true;
      } catch {
        setStudents(prevStudents);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [students, teacherFetch, applyBackendState, showToast]
  );

  const recordStudentPayment = useCallback(
    async (studentId, payload = {}) => {
      const target = students.find((s) => s.id === studentId);
      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}/payment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "To'lov saqlanmadi"}`, 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${target?.name || "O'quvchi"} to'lovi bazaga saqlandi`, 'success');
        return d?.student || null;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return null;
      }
    },
    [students, teacherFetch, applyBackendState, showToast]
  );

  const setStudentAttendance = useCallback(
    (studentId, att, reason = '', options = {}) => {
      const targetStudent = students.find((s) => s.id === studentId);
      const targetGroup = rawGroups.find((g) => g.id === targetStudent?.group);
      const attCheck = evaluateAttendanceEligibility(targetGroup);
      if (!attCheck.allowed) {
        showToast(attCheck.message, 'warning');
        return false;
      }

      const markedCount = Number(targetStudent?.attMarkedCount || 0);
      if (markedCount >= 1 && !options?.confirmedOverride) {
        setModalState({
          type: 'confirmAttendanceChange',
          payload: {
            studentId,
            studentName: targetStudent?.name || "O'quvchi",
            studentAvatar: targetStudent?.avatar || '',
            groupName: targetGroup?.name || targetStudent?.group || '',
            currentAtt: targetStudent?.att || 'present',
            nextAtt: att,
            nextReason:
              reason ||
              (att === 'late'
                ? "Yo'lda tirbandlik"
                : att === 'excused'
                ? 'Sababli'
                : att === 'absent'
                ? 'Kelmadi — Qabulxonaga yuborildi'
                : ''),
          },
        });
        return false;
      }

      const prevSnapshot = targetStudent
        ? {
            att: targetStudent.att,
            attReason: targetStudent.attReason,
            attTime: targetStudent.attTime,
            attMarkedCount: targetStudent.attMarkedCount || 0,
          }
        : null;
      const timeNow = getNowTimeStr();
      const nextMarkedCount = markedCount + 1;

      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId
            ? {
                ...s,
                att,
                attReason: reason,
                attTime: timeNow,
                attMarkedCount: nextMarkedCount,
              }
            : s
        )
      );

      teacherFetch(`/api/students/${encodeURIComponent(studentId)}/attendance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          att,
          reason,
          confirmedOverride: Boolean(options?.confirmedOverride),
        }),
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (r.status === 409 && d?.requiresConfirmation) {
            if (prevSnapshot) {
              setStudents((prev) =>
                prev.map((s) => (s.id === studentId ? { ...s, ...prevSnapshot } : s))
              );
            }
            setModalState({
              type: 'confirmAttendanceChange',
              payload: {
                studentId,
                studentName: targetStudent?.name || "O'quvchi",
                studentAvatar: targetStudent?.avatar || '',
                groupName: targetGroup?.name || targetStudent?.group || '',
                currentAtt: d.currentAtt || targetStudent?.att || 'present',
                nextAtt: d.requestedAtt || att,
                nextReason: reason,
              },
            });
            return;
          }
          if (!r.ok || d?.ok === false) {
            if (prevSnapshot) {
              setStudents((prev) =>
                prev.map((s) => (s.id === studentId ? { ...s, ...prevSnapshot } : s))
              );
            }
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Davomat saqlanmadi'}`, 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          const attLabels = {
            present: 'Keldi',
            late: 'Kechikdi',
            excused: 'Sababli',
            absent: 'Kelmadi',
          };
          const remCount = Number(d?.unmarkedSummary?.unmarkedCount || 0);
          const baseMsg = `${targetStudent?.name || "O'quvchi"}: davomat «${attLabels[att] || att}» bazaga saqlandi`;
          if (remCount > 0) {
            showToast(`${baseMsg} • Eslatma: yana ${remCount} ta o'quvchi belgilanmagan`, 'success');
          } else {
            showToast(baseMsg, 'success');
          }
        })
        .catch(() => {
          if (prevSnapshot) {
            setStudents((prev) =>
              prev.map((s) => (s.id === studentId ? { ...s, ...prevSnapshot } : s))
            );
          }
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        });
      return true;
    },
    [students, rawGroups, showToast, applyBackendState, teacherFetch]
  );

  const markAllPresentInGroup = useCallback(
    (groupId) => {
      if (groupId === 'all') {
        const anyLive = rawGroups.some((g) => g.isLive);
        if (!anyLive) {
          showToast("Yo'qlama belgilash uchun avval darsni boshlang", 'warning');
          return false;
        }
      } else {
        const targetGroup = rawGroups.find((g) => g.id === groupId);
        const attCheck = evaluateAttendanceEligibility(targetGroup);
        if (!attCheck.allowed) {
          showToast(attCheck.message, 'warning');
          return false;
        }
      }

      const prevStudents = students;
      setStudents((prev) =>
        prev.map((s) =>
          (s.group === groupId || groupId === 'all') && s.finance !== 'black'
            ? { ...s, att: 'present', attReason: '', attMarkedCount: (s.attMarkedCount || 0) + 1 }
            : s
        )
      );
      teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/mark-all-present`, {
        method: 'POST',
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok || d?.ok === false) {
            setStudents(prevStudents);
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Yo'qlama saqlanmadi"}`, 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(d?.message || `${groupId}: barcha o'quvchilar «Keldi» deb bazaga saqlandi`, 'success');
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        });
      return true;
    },
    [rawGroups, students, showToast, applyBackendState, teacherFetch]
  );

  const setStudentActivity = useCallback(
    (studentId, act) => {
      const target = students.find((s) => s.id === studentId);
      const prevStudents = students;
      const timeNow = getNowTimeStr();
      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId
            ? { ...s, act, coins: act === 5 ? (s.coins || 0) + 5 : s.coins || 0 }
            : s
        )
      );
      teacherFetch(`/api/students/${encodeURIComponent(studentId)}/activity`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ act, time: timeNow }),
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok || d?.ok === false) {
            setStudents(prevStudents);
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Baho saqlanmadi'}`, 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(
            act === 5
              ? `${target?.name || "O'quvchi"}: 5 baho va +5 tanga bazaga saqlandi`
              : `${target?.name || "O'quvchi"}: faollik ${act} baho bazaga saqlandi`,
            'success'
          );
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        });
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const updateStudentScores = useCallback(
    async (studentId, scoresPayload) => {
      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}/scores`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(scoresPayload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Ballar saqlanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Natijalar bazaga saqlandi', 'success');
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const giveCoinToStudent = useCallback(
    (studentId, delta, reason) => {
      const target = students.find((s) => s.id === studentId);
      const prevStudents = students;
      const timeNow = getNowTimeStr();
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, coins: (s.coins || 0) + delta } : s))
      );
      teacherFetch(`/api/students/${encodeURIComponent(studentId)}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta, reason, time: timeNow }),
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok || d?.ok === false) {
            setStudents(prevStudents);
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Tanga qo'shilmadi"}`, 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(
            d?.message || `${target?.name || "O'quvchi"}ga +${delta} tanga bazaga saqlandi`,
            'success'
          );
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        });
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const updateStudentContact = useCallback(
    async (studentId, contactPatch) => {
      const cleanTg =
        contactPatch.parentTg !== undefined ? contactPatch.parentTg.trim() : undefined;
      const formattedTg =
        cleanTg !== undefined
          ? cleanTg && !cleanTg.startsWith('@') && !cleanTg.startsWith('http')
            ? `@${cleanTg}`
            : cleanTg
          : undefined;

      const updatedFields = {
        ...(contactPatch.name !== undefined ? { name: contactPatch.name.trim() } : {}),
        ...(contactPatch.parentName !== undefined
          ? { parentName: contactPatch.parentName.trim() }
          : {}),
        ...(contactPatch.fatherName !== undefined
          ? { fatherName: contactPatch.fatherName.trim() }
          : {}),
        ...(contactPatch.fatherPhone !== undefined
          ? { fatherPhone: contactPatch.fatherPhone.trim() }
          : {}),
        ...(contactPatch.motherName !== undefined
          ? { motherName: contactPatch.motherName.trim() }
          : {}),
        ...(contactPatch.motherPhone !== undefined
          ? { motherPhone: contactPatch.motherPhone.trim() }
          : {}),
        ...(contactPatch.phone !== undefined ? { phone: contactPatch.phone.trim() } : {}),
        ...(contactPatch.parentPhone !== undefined
          ? { parentPhone: contactPatch.parentPhone.trim() }
          : {}),
        ...(formattedTg !== undefined ? { parentTg: formattedTg } : {}),
      };

      const prevStudents = students;
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, ...updatedFields } : s))
      );

      const target = students.find((s) => s.id === studentId);
      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}/contact`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedFields),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.ok === false) {
          setStudents(prevStudents);
          showToast(`Bazaga yozilmadi: ${data?.error || data?.message || 'Kontakt saqlanmadi'}`, 'error');
          return false;
        }
        if (data?.state) applyBackendState(data.state);
        showToast(
          `${updatedFields.name || target?.name || "O'quvchi"} ma'lumotlari bazaga saqlandi`,
          'success'
        );
        return true;
      } catch {
        setStudents(prevStudents);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const sendReceptionGateNotification = useCallback(
    async (studentId, openPreviewModal = true) => {
      const student = students.find((s) => s.id === studentId);
      if (!student) return null;
      const groupObj = groups.find((g) => g.id === student.group) || groups[0];
      const alertObj = buildReceptionGateAlert(student, groupObj, getNowTimeStr());

      try {
        const res = await teacherFetch('/api/reception-alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId, time: getNowTimeStr() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.ok === false) {
          showToast(`Bazaga yozilmadi: ${data?.error || data?.message || 'Xabar yuborilmadi'}`, 'error');
          return null;
        }
        if (data?.state) applyBackendState(data.state);
        if (openPreviewModal) {
          setModalState({ type: 'receptionGate', payload: { alert: alertObj } });
        }
        showToast(
          `Qabulxonaga yuborildi va bazaga saqlandi: ${student.name}`,
          'success'
        );
        return alertObj;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return null;
      }
    },
    [students, groups, showToast, applyBackendState, teacherFetch]
  );

  const sendAllDebtorsToReception = useCallback(async () => {
    const debtors = getDebtorStudents(students);
    if (!debtors.length) {
      showToast("Qarzdor o'quvchilar yo'q", 'info');
      return;
    }

    try {
      const res = await teacherFetch('/api/reception-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchAllDebtors: true, time: getNowTimeStr() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        showToast(`Bazaga yozilmadi: ${data?.error || data?.message || "Ro'yxat yuborilmadi"}`, 'error');
        return;
      }
      if (data?.state) applyBackendState(data.state);
      showToast(
        `Barcha ${debtors.length} nafar qarzdor Qabulxonaga yuborildi va bazaga saqlandi`,
        'success'
      );
    } catch {
      showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
    }
  }, [students, showToast, applyBackendState, teacherFetch]);

  const removeStudentWithUndo = useCallback(
    (studentId) => {
      const idx = students.findIndex((s) => s.id === studentId);
      if (idx === -1) return;
      const removed = students[idx];
      const prevStudents = students;
      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      setDrawerState(null);

      teacherFetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok || d?.ok === false) {
            setStudents(prevStudents);
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "O'quvchi o'chirilmadi"}`, 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(`${removed.name} guruhdan chiqarildi`, () => {
            teacherFetch(`/api/students/${encodeURIComponent(studentId)}/restore`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ student: removed, index: idx }),
            })
              .then(async (res2) => {
                const d2 = await res2.json().catch(() => ({}));
                if (!res2.ok || d2?.ok === false) {
                  showToast(`Qayta tiklab bo'lmadi: ${d2?.error || d2?.message || ''}`, 'error');
                  return;
                }
                if (d2?.state) applyBackendState(d2.state);
                showToast(`${removed.name} guruhga qayta tiklandi`, 'success');
              })
              .catch(() => {
                showToast("Bazaga yozilmadi: Qayta tiklab bo'lmadi", 'error');
              });
          });
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        });
    },
    [students, showToast, teacherFetch, applyBackendState]
  );

  const toggleStudentRiskFlag = useCallback(
    async (studentId, flagType, reason = '') => {
      const target = students.find((s) => s.id === studentId);
      if (!target) return;
      const field = flagType === 'xavf' ? 'isPotentialFail' : 'isWatchlist';
      const nextVal = !Boolean(target[field]);
      const prevStudents = students;

      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId
            ? {
                ...s,
                [field]: nextVal,
                ...(flagType === 'nazorat' && reason ? { watchlistReason: reason } : {}),
              }
            : s
        )
      );

      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}/flags`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ flagType, reason }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setStudents(prevStudents);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Holat saqlanmadi'}`, 'error');
          return;
        }
        if (d?.state) applyBackendState(d.state);
        if (flagType === 'xavf') {
          showToast(
            nextVal
              ? `${target.name} «Xavf» guruhiga belgilandi va bazaga saqlandi`
              : `${target.name} «Xavf» ro'yxatidan chiqarildi`,
            'success'
          );
        } else {
          showToast(
            nextVal
              ? `${target.name} «Nazorat» ostiga olindi va bazaga saqlandi`
              : `${target.name} nazoratdan chiqarildi`,
            'success'
          );
        }
      } catch {
        setStudents(prevStudents);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
      }
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const dispatchStudentToSupport = useCallback(
    async (studentId, options = {}) => {
      const target = students.find((s) => s.id === studentId);
      if (!target) return null;
      const grp = groups.find((g) => g.id === target.group);
      const localTicket = buildSupportDispatchTicket({
        student: target,
        group: grp,
        teacher,
        triggerType: options.triggerType || 'manual_support',
        reason: options.reason,
        unitCode: options.unitCode,
        latestScore: options.latestScore,
        assignedSlot: options.assignedSlot,
      });

      try {
        const res = await teacherFetch('/api/support-queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId,
            triggerType: options.triggerType || 'manual_support',
            reason: options.reason,
            unitCode: options.unitCode,
            latestScore: options.latestScore,
            assignedSlot: options.assignedSlot,
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Support so'rovi saqlanmadi"}`, 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${target.name} Support ustozga biriktirildi`, 'success');
        return d?.ticket || localTicket;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return null;
      }
    },
    [students, groups, teacher, applyBackendState, teacherFetch, showToast]
  );

  const updateSupportTicketStatus = useCallback(
    async (ticketId, status) => {
      const prevQueue = supportDispatchQueue;
      setSupportDispatchQueue((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, status } : t))
      );
      try {
        const res = await teacherFetch(`/api/support-queue/${encodeURIComponent(ticketId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setSupportDispatchQueue(prevQueue);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Holat yangilanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast('Support holati bazaga saqlandi', 'success');
        return true;
      } catch {
        setSupportDispatchQueue(prevQueue);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [supportDispatchQueue, applyBackendState, teacherFetch, showToast]
  );

  const bookSupportSlot = useCallback(
    async (studentName, timeStr, studentId) => {
      const target =
        (studentId && students.find((s) => s.id === studentId)) ||
        students.find((s) => s.name === studentName);
      if (target) {
        await dispatchStudentToSupport(target.id, {
          triggerType: 'manual_support',
          assignedSlot: timeStr,
          reason: `Soat ${timeStr} dagi yordamchi ustoz darsiga yozildi`,
        });
      } else {
        showToast("O'quvchi topilmadi", 'error');
      }
    },
    [students, dispatchStudentToSupport, showToast]
  );

  // Teacher Profile, Language, Theme & Payout Cards
  const saveTeacherProfile = useCallback(
    async (patch) => {
      const prevTeacher = teacher;
      setTeacher((prev) => ({ ...prev, ...patch }));
      try {
        let finalPatch = { ...patch };
        if (typeof patch.avatar === 'string' && patch.avatar.startsWith('data:')) {
          const avRes = await teacherFetch('/api/storage/avatar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerId: teacher?.uuid || teacher?.id || user?.id,
              dataUrl: patch.avatar,
            }),
          });
          const avData = await avRes.json().catch(() => ({}));
          if (!avRes.ok || avData?.ok === false) {
            setTeacher(prevTeacher);
            showToast(`Rasm yuklanmadi: ${avData?.error || avData?.message || 'Xatolik'}`, 'error');
            return false;
          }
          if (avData?.avatarUrl) {
            finalPatch.avatar = avData.avatarUrl;
          }
          if (avData?.state) applyBackendState(avData.state);
        }

        const res = await teacherFetch('/api/teacher', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(finalPatch),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setTeacher(prevTeacher);
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Profil saqlanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        if (
          finalPatch.name !== undefined ||
          finalPatch.phone !== undefined ||
          finalPatch.avatar !== undefined ||
          finalPatch.uiThemeMode !== undefined ||
          finalPatch.uiLanguage !== undefined
        ) {
          updateProfile({
            ...(finalPatch.name !== undefined ? { name: finalPatch.name } : {}),
            ...(finalPatch.phone !== undefined ? { phone: finalPatch.phone } : {}),
            ...(finalPatch.avatar !== undefined ? { avatar: finalPatch.avatar } : {}),
            ...(finalPatch.uiThemeMode !== undefined ? { uiThemeMode: finalPatch.uiThemeMode } : {}),
            ...(finalPatch.uiLanguage !== undefined ? { uiLanguage: finalPatch.uiLanguage } : {}),
          });
        }
        showToast(d?.message || "Kabinet ma'lumotlari bazaga saqlandi", 'success');
        return true;
      } catch {
        setTeacher(prevTeacher);
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacher, updateProfile, showToast, applyBackendState, teacherFetch, user?.id]
  );

  const updateAppLanguage = useCallback(
    (lang) => {
      const next = lang || 'uz';
      setAppLanguage(next);
      try {
        localStorage.setItem('bis_app_lang', next);
      } catch {
        // ignore
      }
      if (isAuthenticated) {
        teacherFetch('/api/teacher', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uiLanguage: next }),
        }).catch(() => {});
      }
    },
    [isAuthenticated, teacherFetch]
  );

  const updateUiThemeMode = useCallback(
    (mode) => {
      const next = mode === 'dark' ? 'dark' : 'light';
      setTheme(next);
      setTeacher((prev) => ({ ...prev, uiThemeMode: next }));
      if (isAuthenticated) {
        teacherFetch('/api/teacher', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uiThemeMode: next }),
        }).catch(() => {});
      }
    },
    [isAuthenticated, setTheme, teacherFetch]
  );

  const createExtraCard = useCallback(
    async (cardNumber, cardLabel = "Qo'shimcha karta") => {
      try {
        const res = await teacherFetch('/api/teacher/cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cardNumber, cardLabel }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Karta qo'shilmadi"}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Karta bazaga saqlandi', 'success');
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const deleteExtraCard = useCallback(
    async (cardId) => {
      try {
        const res = await teacherFetch(`/api/teacher/cards/${encodeURIComponent(cardId)}`, {
          method: 'DELETE',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Karta o'chirilmadi"}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "Karta bazadan o'chirildi", 'success');
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const enableLessonNotifications = useCallback(
    async (leadMinutes = 10) => {
      const safeLead = Number(leadMinutes) > 0 ? Number(leadMinutes) : 10;
      try {
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
          await Notification.requestPermission().catch(() => {});
        }
      } catch {
        // ignore browser permission prompt error
      }

      try {
        const res = await teacherFetch('/api/teacher/notifications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled: true,
            notifyBeforeMinutes: safeLead,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.ok === false) {
          showToast(`Bazaga yozilmadi: ${data?.error || data?.message || 'Sozlama saqlanmadi'}`, 'error');
          return false;
        }
        if (data?.state) applyBackendState(data.state);
        setTeacher((prev) => ({
          ...prev,
          notificationsEnabled: true,
          notifyBeforeMinutes: safeLead,
        }));
        showToast(
          `Dars ogohlantirishlari yoqildi va bazaga saqlandi (${safeLead} daqiqa oldin)`,
          'success'
        );
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const changeTeacherPassword = useCallback(
    async (currentPassword, newPassword) => {
      try {
        const res = await teacherFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          const msg = data?.error || data?.message || 'Parolni yangilashda xatolik yuz berdi.';
          showToast(`Bazaga yozilmadi: ${msg}`, 'error');
          return { ok: false, message: msg };
        }
        showToast(data.message || 'Parol muvaffaqiyatli yangilandi va bazaga saqlandi', 'success');
        return { ok: true, message: data.message || 'Parol muvaffaqiyatli yangilandi' };
      } catch {
        showToast("Bazaga yozilmadi: Server bilan bog'lanib bo'lmadi", 'error');
        return { ok: false, message: "Server bilan bog'lanib bo'lmadi." };
      }
    },
    [teacherFetch, showToast]
  );

  // Library Materials CRUD (100% Supabase via Go)
  const createLibraryMaterial = useCallback(
    async (payload) => {
      try {
        const res = await teacherFetch('/api/library/materials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Material saqlanmadi'}`, 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Material kutubxonaga saqlandi', 'success');
        return d?.material || true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return null;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const likeLibraryMaterial = useCallback(
    async (materialId) => {
      try {
        const res = await teacherFetch(`/api/library/materials/${encodeURIComponent(materialId)}/like`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Like saqlanmadi'}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const deleteLibraryMaterial = useCallback(
    async (materialId) => {
      try {
        const res = await teacherFetch(`/api/library/materials/${encodeURIComponent(materialId)}`, {
          method: 'DELETE',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(`Bazaga yozilmadi: ${d?.error || d?.message || "Material o'chirilmadi"}`, 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "Material bazadan o'chirildi", 'success');
        return true;
      } catch {
        showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  // Real-Time Messenger actions (persisted to Supabase + broadcast via Go WS Hub & Supabase Realtime)
  const sendMessageToChat = useCallback(
    async (chatId, msgPartial) => {
      const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const msg = {
        id: tempId,
        sender: teacher.name,
        role: 'Ustoz',
        roleCls: 'rt-main',
        avatar: teacher.avatar,
        mine: true,
        date: serverTimeMeta?.tashkentDateIso || 'Bugun',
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
          lastText:
            msg.text ||
            (msg.isVoice
              ? 'Ovozli xabar'
              : msg.isVideo
              ? 'Video'
              : msg.isPhoto
              ? 'Foto'
              : msg.docName || 'Xabar'),
          unreadCount: 0,
        },
      }));

      // AI Assistant thread goes directly to Go server-side Gemini endpoint
      if (chatId === 'STF-5' && msg.text) {
        const userQuestion = msg.text;
        try {
          const aiReplyText = await askNvidiaAI({
            prompt: userQuestion,
            messages: [{ role: 'user', content: userQuestion }],
          });
          const aiMsg = {
            id: `ai-${Date.now()}`,
            sender: 'BIS AI Yordamchi',
            role: 'AI Asistent',
            roleCls: 'rt-admin',
            avatar: '',
            mine: false,
            date: serverTimeMeta?.tashkentDateIso || 'Bugun',
            time: getNowTimeStr(),
            text: aiReplyText,
          };
          setChatHistory((prev) => ({
            ...prev,
            'STF-5': [...(prev['STF-5'] || []), aiMsg],
          }));
          setChatMeta((prev) => ({
            ...prev,
            'STF-5': {
              ...(prev['STF-5'] || {}),
              lastMessageTime: Date.now(),
              lastText: aiReplyText,
              unreadCount: 0,
            },
          }));
        } catch (err) {
          showToast(`AI javob bermadi: ${err?.message || 'Xatolik'}`, 'error');
        }
        return;
      }

      // Persist all group & direct chat messages to Supabase via Go Backend!
      try {
        const res = await teacherFetch(`/api/chat/${encodeURIComponent(chatId)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: msg.text || '',
            type: msg.isVoice
              ? 'voice'
              : msg.isVideo
              ? 'video'
              : msg.isPhoto
              ? 'photo'
              : msg.docName
              ? 'document'
              : 'text',
            mediaUrl: msg.mediaUrl || msg.photoSrc || msg.videoSrc || '',
            docName: msg.docName || '',
            replyTo: msg.replyTo || null,
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          // Roll back optimistic message and report error
          setChatHistory((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || []).filter((m) => m.id !== tempId),
          }));
          showToast(`Xabar bazaga yozilmadi: ${d?.error || d?.message || 'Server xatosi'}`, 'error');
          return;
        }
        if (d?.message?.id) {
          setChatHistory((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || []).map((m) =>
              m.id === tempId ? { ...m, ...d.message, mine: true } : m
            ),
          }));
        }
      } catch {
        setChatHistory((prev) => ({
          ...prev,
          [chatId]: (prev[chatId] || []).filter((m) => m.id !== tempId),
        }));
        showToast("Xabar bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
      }
    },
    [teacher, serverTimeMeta?.tashkentDateIso, teacherFetch, showToast]
  );

  const sendResourceToGroupChat = useCallback(
    (groupId, resourceText) => {
      sendMessageToChat(groupId, {
        text: `${resourceText} — guruhga biriktirildi.`,
      });
      showToast(`«${resourceText}» ${groupId} guruhiga yuborildi`, 'success');
    },
    [sendMessageToChat, showToast]
  );

  const editMessageInChat = useCallback(
    async (chatId, idx, newText) => {
      const list = chatHistory[chatId] || [];
      const target = list[idx];
      if (!target) return;
      const prevText = target.text;

      setChatHistory((prev) => {
        const nextList = [...(prev[chatId] || [])];
        if (!nextList[idx]) return prev;
        nextList[idx] = { ...nextList[idx], text: newText, edited: true };
        return { ...prev, [chatId]: nextList };
      });
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: { ...(prev[chatId] || {}), lastText: newText },
      }));

      if (target.id && !String(target.id).startsWith('tmp-')) {
        try {
          const res = await teacherFetch(
            `/api/chat/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(target.id)}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: newText }),
            }
          );
          const d = await res.json().catch(() => ({}));
          if (!res.ok || d?.ok === false) {
            setChatHistory((prev) => {
              const revert = [...(prev[chatId] || [])];
              if (revert[idx]) revert[idx] = { ...revert[idx], text: prevText };
              return { ...prev, [chatId]: revert };
            });
            showToast(`Bazaga yozilmadi: ${d?.error || d?.message || 'Xabar tahrirlanmadi'}`, 'error');
            return;
          }
          showToast('Xabar tahrirlandi va bazaga saqlandi', 'success');
        } catch {
          showToast("Bazaga yozilmadi: Server bilan aloqa yo'q", 'error');
        }
      }
    },
    [chatHistory, teacherFetch, showToast]
  );

  const deleteMessagesInChat = useCallback(
    async (chatId, indices) => {
      const prevList = chatHistory[chatId] || [];
      const toDelete = prevList.filter((_, i) => indices.includes(i));
      setChatHistory((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).filter((_, i) => !indices.includes(i)),
      }));

      let failed = false;
      for (const item of toDelete) {
        if (item?.id && !String(item.id).startsWith('tmp-')) {
          try {
            const res = await teacherFetch(
              `/api/chat/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(item.id)}`,
              { method: 'DELETE' }
            );
            if (!res.ok) failed = true;
          } catch {
            failed = true;
          }
        }
      }
      if (failed) {
        setChatHistory((prev) => ({ ...prev, [chatId]: prevList }));
        showToast("Xabar bazadan o'chirilmadi", 'error');
      } else {
        showToast(
          indices.length > 1 ? "Tanlangan xabarlar bazadan o'chirildi" : "Xabar bazadan o'chirildi",
          'success'
        );
      }
    },
    [chatHistory, teacherFetch, showToast]
  );

  const toggleReactionInChat = useCallback(
    (chatId, idx, emoji) => {
      setChatHistory((prev) => {
        const list = [...(prev[chatId] || [])];
        const target = list[idx];
        if (!target) return prev;

        let normalized = [];
        if (Array.isArray(target.reactions)) {
          normalized = target.reactions.map((r) => ({
            emoji: r.emoji,
            users: Array.isArray(r.users) ? [...r.users] : [],
          }));
        } else if (target.reaction?.emoji) {
          normalized = [
            {
              emoji: target.reaction.emoji,
              users: [
                {
                  id: target.reaction.isMine ? 'me' : 'peer',
                  name: target.reaction.user || 'Foydalanuvchi',
                  avatar: target.reaction.avatar || teacher.avatar,
                  isMine: Boolean(target.reaction.isMine),
                },
              ],
            },
          ];
        }

        const existingEmojiIdx = normalized.findIndex((r) => r.emoji === emoji);
        const alreadyMineOnTargetEmoji =
          existingEmojiIdx !== -1 &&
          normalized[existingEmojiIdx].users.some((u) => u.isMine || u.id === 'me');

        if (alreadyMineOnTargetEmoji) {
          const remainingUsers = normalized[existingEmojiIdx].users.filter(
            (u) => !u.isMine && u.id !== 'me'
          );
          if (remainingUsers.length > 0) {
            normalized[existingEmojiIdx] = {
              ...normalized[existingEmojiIdx],
              users: remainingUsers,
            };
          } else {
            normalized.splice(existingEmojiIdx, 1);
          }
          showToast('Reaksiya olib tashlandi');
        } else {
          normalized = normalized
            .map((r) => ({
              ...r,
              users: r.users.filter((u) => !u.isMine && u.id !== 'me'),
            }))
            .filter((r) => r.users.length > 0);

          const myReactor = {
            id: 'me',
            name: teacher.name,
            avatar: teacher.avatar,
            isMine: true,
          };

          const targetIdxAfterClean = normalized.findIndex((r) => r.emoji === emoji);
          if (targetIdxAfterClean !== -1) {
            normalized[targetIdxAfterClean] = {
              ...normalized[targetIdxAfterClean],
              users: [...normalized[targetIdxAfterClean].users, myReactor],
            };
          } else {
            normalized.push({ emoji, users: [myReactor] });
          }
          showToast(`${emoji} reaksiyasi qo'yildi`);
        }

        const { reaction: _legacy, ...restTarget } = target;
        list[idx] = { ...restTarget, reactions: normalized };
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
            date: serverTimeMeta?.tashkentDateIso || 'Bugun',
            text:
              val === "O'chirilgan"
                ? "Siz avto-o'chirish taymerini o'chirdingiz"
                : `Siz xabarlarni avto-o'chirishni ${val}ga sozladingiz`,
          },
        ],
      }));
      showToast(`Avto-o'chirish: ${val}`);
    },
    [serverTimeMeta?.tashkentDateIso, showToast]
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
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true, unread: false })));
    teacherFetch('/api/notifications/mark-all-read', { method: 'POST' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.state) applyBackendState(d.state);
      })
      .catch(() => {});
    showToast("Barcha bildirishnomalar o'qildi", 'success');
  }, [teacherFetch, applyBackendState, showToast]);

  // Overlay helpers
  const closeModal = useCallback(() => setModalState(null), []);
  const closeDrawer = useCallback(() => setDrawerState(null), []);

  const openCurriculumEditorModal = useCallback(
    (groupId) =>
      setModalState({
        type: 'curriculumEditor',
        payload: { groupId: groupId || activeGroupId },
      }),
    [activeGroupId]
  );
  const openStatusListModal = useCallback(
    (statusKey) => setModalState({ type: 'statusList', payload: { statusKey } }),
    []
  );
  const openCoinRewardModal = useCallback(
    (studentId) => setModalState({ type: 'coinReward', payload: { studentId } }),
    []
  );
  const openAttendanceReasonModal = useCallback(
    (studentId, attType) => {
      const targetStudent = students.find((s) => s.id === studentId);
      const targetGroup = rawGroups.find((g) => g.id === targetStudent?.group);
      const markedCount = Number(targetStudent?.attMarkedCount || 0);
      if (markedCount >= 1) {
        setModalState({
          type: 'confirmAttendanceChange',
          payload: {
            studentId,
            studentName: targetStudent?.name || "O'quvchi",
            studentAvatar: targetStudent?.avatar || '',
            groupName: targetGroup?.name || targetStudent?.group || '',
            currentAtt: targetStudent?.att || 'present',
            nextAtt: attType,
            nextReason:
              attType === 'late'
                ? "Yo'lda tirbandlik — 10 daqiqa kechikdi"
                : 'Ota-onasi oldindan ruxsat olgan',
          },
        });
        return;
      }
      setModalState({ type: 'attReason', payload: { studentId, attType } });
    },
    [students, rawGroups]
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
  const openLogoutConfirmModal = useCallback(
    () => setModalState({ type: 'logoutConfirm', payload: {} }),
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
  const openContactEditModal = useCallback(
    (studentId, initialField) =>
      setModalState({ type: 'editContact', payload: { studentId, initialField } }),
    []
  );
  const openDebtorActionModal = useCallback(
    (studentId, initialStep = 'menu') =>
      setModalState({ type: 'debtorAction', payload: { studentId, initialStep } }),
    []
  );
  const openReceptionGateModal = useCallback(
    (alert) => setModalState({ type: 'receptionGate', payload: { alert } }),
    []
  );

  const openStudentProfileDrawer = useCallback(
    (studentId) => setDrawerState({ type: 'studentProfile', payload: { studentId } }),
    []
  );
  const openMiniChatDrawer = useCallback(
    (targetId, customTitle, customRole) => {
      if (typeof window !== 'undefined' && window.innerWidth <= 900) {
        const isGroup = rawGroups.some((g) => g.id === targetId);
        openChatInMessenger(targetId, isGroup ? 'channels' : 'direct');
        return;
      }
      setDrawerState({ type: 'miniChat', payload: { targetId, customTitle, customRole } });
    },
    [openChatInMessenger, rawGroups]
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
    enableLessonNotifications,
    changeTeacherPassword,
    appLanguage,
    updateAppLanguage,
    updateUiThemeMode,
    extraCards,
    createExtraCard,
    deleteExtraCard,
    groups,
    students,
    staffUsers,
    curriculumUnits,
    libraryMaterials,
    createLibraryMaterial,
    likeLibraryMaterial,
    deleteLibraryMaterial,
    rankingData,
    paymentHistory,
    calendarColsByMonth,
    serverTimeMeta,
    isPlatformLoading,
    refreshPlatformState,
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
    createGroup,
    updateGroup,
    saveGroupCurriculum,
    toggleGroupPin,
    deleteGroup,
    toggleGroupLiveMode,
    closeGroupLesson,
    createStudent,
    updateStudent,
    recordStudentPayment,
    setStudentAttendance,
    markAllPresentInGroup,
    setStudentActivity,
    updateStudentScores,
    giveCoinToStudent,
    updateStudentContact,
    receptionGateAlerts,
    sendReceptionGateNotification,
    sendAllDebtorsToReception,
    activeFinanceTab,
    setActiveFinanceTab,
    selectedFinanceGroupId,
    setSelectedFinanceGroupId,
    jumpToFinanceTab,
    supabaseConnected,
    realtimeStatus,
    removeStudentWithUndo,
    toggleStudentRiskFlag,
    supportDispatchQueue,
    dispatchStudentToSupport,
    updateSupportTicketStatus,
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
    allChatStudents: students,
    modalState,
    closeModal,
    drawerState,
    closeDrawer,
    openCurriculumEditorModal,
    openStatusListModal,
    openCoinRewardModal,
    openAttendanceReasonModal,
    openScoreXrayModal,
    openSupportBookingModal,
    openMergeUnitsModal,
    openCoinsHistoryModal,
    openSettingsModal,
    openLogoutConfirmModal,
    openTeacherMetricsModal,
    openImagePreviewModal,
    openContactEditModal,
    openDebtorActionModal,
    openReceptionGateModal,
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
