import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useAuth,
  refreshAuthTokenSilently,
  detectClientAppMode,
} from '../auth/AuthContext';
import { usePrivacy } from '../../shared/hooks/usePrivacy';
import { useToast } from '../../shared/hooks/useToast';
import { formatMoney as baseFormatMoney, getNowTimeStr } from '../../shared/utils/format';
import {
  checkSupabaseConnection,
  syncStudentContactToSupabase,
  sendReceptionAlertToSupabase,
} from '../../services/supabaseClient';
import { askNvidiaAI } from '../../services/nvidiaAiService';
import {
  buildReceptionGateAlert,
  getDebtorStudents,
  recomputeGroupsFromStudents,
  buildSupportDispatchTicket,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
} from '../finance/financeUtils';
import {
  DEFAULT_TEACHER_PROFILE,
  UNITS_LIST,
  INITIAL_CHAT_HISTORY,
  INITIAL_CHAT_META,
  INITIAL_SHARED_MEDIA,
  GROUP_PHOTOS_MAP,
  INITIAL_SUPPORT_SLOTS,
  CENTER_STAFF_LIST,
  getAllChatStudents,
} from './mockData';

const PlatformContext = createContext(null);

export function PlatformProvider({ children }) {
  const navigate = useNavigate();
  const { user, isAuthenticated, accessToken, updateProfile, logout } = useAuth();
  const { privacyMode, togglePrivacy } = usePrivacy();
  const { toast } = useToast();

  const [teacher, setTeacher] = useState(() => {
    const rawAvt = user?.avatar ?? DEFAULT_TEACHER_PROFILE.avatar;
    const cleanAvt =
      rawAvt ===
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80'
        ? ''
        : rawAvt;
    return {
      ...DEFAULT_TEACHER_PROFILE,
      id: user?.id || '',
      uuid: user?.uuid || '',
      name: user?.name || DEFAULT_TEACHER_PROFILE.name,
      phone: user?.phone || DEFAULT_TEACHER_PROFILE.phone,
      email: user?.email || DEFAULT_TEACHER_PROFILE.email,
      branch: user?.branch || DEFAULT_TEACHER_PROFILE.branch,
      title: user?.title || DEFAULT_TEACHER_PROFILE.title,
      telegram: user?.telegram || DEFAULT_TEACHER_PROFILE.telegram,
      cardNumber: user?.cardNumber || DEFAULT_TEACHER_PROFILE.cardNumber,
      notificationsEnabled: Boolean(user?.notificationsEnabled),
      notifyBeforeMinutes: Number(user?.notifyBeforeMinutes || 10),
      avatar: cleanAvt,
    };
  });

  useEffect(() => {
    if (!user) return;
    const rawAvt = user.avatar ?? '';
    const cleanAvt =
      rawAvt ===
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80'
        ? ''
        : rawAvt;
    setTeacher((prev) => ({
      ...prev,
      id: user.id || prev.id,
      uuid: user.uuid || prev.uuid,
      name: user.name || prev.name,
      phone: user.phone || prev.phone,
      email: user.email || prev.email,
      branch: user.branch || prev.branch,
      title: user.title || prev.title,
      telegram: user.telegram || prev.telegram,
      cardNumber: user.cardNumber || prev.cardNumber,
      notificationsEnabled:
        user.notificationsEnabled !== undefined
          ? Boolean(user.notificationsEnabled)
          : prev.notificationsEnabled,
      notifyBeforeMinutes:
        user.notifyBeforeMinutes !== undefined
          ? Number(user.notifyBeforeMinutes)
          : prev.notifyBeforeMinutes,
      avatar: cleanAvt || prev.avatar,
    }));
  }, [user]);

  // Core LMS data states hydrated strictly from Backend Database (/api/platform/state)
  const [students, setStudents] = useState([]);
  const [rawGroups, setRawGroups] = useState(() => {
    if (typeof window === 'undefined') return [];
    try {
      const cached = sessionStorage.getItem('bis_cached_groups');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [isPlatformLoading, setIsPlatformLoading] = useState(true);
  const groups = recomputeGroupsFromStudents(rawGroups, students);

  const [activeGroupId, setActiveGroupId] = useState('ENG-512');
  const [unitIndex, setUnitIndex] = useState(2);
  const [mergedUnitsText, setMergedUnitsText] = useState('');
  const [journalOnlyNotDone, setJournalOnlyNotDone] = useState(false);

  const [activeFinanceTab, setActiveFinanceTab] = useState('paid');
  const [selectedFinanceGroupId, setSelectedFinanceGroupId] = useState(null);
  const [receptionGateAlerts, setReceptionGateAlerts] = useState([]);
  const [supabaseConnected, setSupabaseConnected] = useState(true);
  const [supportDispatchQueue, setSupportDispatchQueue] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [coinsLog, setCoinsLog] = useState([]);
  const [supportSlots] = useState(INITIAL_SUPPORT_SLOTS);
  const [appLanguage, setAppLanguage] = useState(() => {
    try {
      return localStorage.getItem('bis_app_lang') || 'uz';
    } catch {
      return 'uz';
    }
  });

  const [calendarColsByMonth, setCalendarColsByMonth] = useState(null);
  const [serverTimeMeta, setServerTimeMeta] = useState(null);

  // Sync state from Backend Database (/api/platform/state)
  const applyBackendState = useCallback((rawPayload) => {
    const stateObj = rawPayload?.state || rawPayload;
    if (!stateObj) return;
    if (Array.isArray(stateObj.students)) {
      setStudents(stateObj.students);
    }
    if (Array.isArray(stateObj.groups)) {
      setRawGroups(stateObj.groups);
      try {
        sessionStorage.setItem('bis_cached_groups', JSON.stringify(stateObj.groups));
      } catch {
        // ignore
      }
      if (stateObj.groups.length > 0) {
        setActiveGroupId((prev) => {
          if (stateObj.groups.some((g) => g.id === prev)) return prev;
          const pinned = stateObj.groups.find((g) => g.isPinned);
          return pinned ? pinned.id : stateObj.groups[0].id;
        });
      }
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
    if (stateObj.teacher) {
      const normalizedRole = String(stateObj.teacher.role || '').includes('IELTS')
        ? "O'qituvchi"
        : stateObj.teacher.role || "O'qituvchi";
      const normalizedShare =
        stateObj.teacher.sharePct === 52 || !stateObj.teacher.sharePct
          ? 50
          : stateObj.teacher.sharePct;
      const rawServerAvt = stateObj.teacher.avatar ?? stateObj.teacher.avatarUrl ?? '';
      const cleanServerAvt =
        rawServerAvt ===
        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80'
          ? ''
          : rawServerAvt;
      setTeacher((prev) => ({
        ...prev,
        ...stateObj.teacher,
        id: stateObj.teacher.id || prev.id,
        role: normalizedRole,
        sharePct: normalizedShare,
        avatar: cleanServerAvt,
        cardNumber:
          stateObj.teacher.cardNumber ||
          stateObj.teacher.payoutCardNumber ||
          prev.cardNumber,
        telegram:
          stateObj.teacher.telegram ||
          stateObj.teacher.telegramHandle ||
          prev.telegram,
      }));
    }
  }, []);

  // Remove legacy localStorage caches once so browser storage never overrides server DB
  useEffect(() => {
    try {
      localStorage.removeItem('bis_students_v8');
      localStorage.removeItem('bis_reception_alerts_v8');
      localStorage.removeItem('bis_support_queue_v8');
    } catch {
      // ignore
    }
  }, []);

  // Authenticated backend bridge: attaches Bearer token + teacherId + silent refresh on 401
  const teacherFetch = useCallback(
    async (url, options = {}) => {
      const token =
        accessToken ||
        (typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null);
      const tid = user?.id || teacher?.id || '';
      const appMode = detectClientAppMode();
      const buildHeaders = (bearer) => ({
        ...(options.headers || {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(tid ? { 'X-Teacher-Id': tid } : {}),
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
    [accessToken, user?.id, teacher?.id, logout]
  );

  // Hydrate full teacher-scoped state when authenticated; clear on logout
  useEffect(() => {
    if (!isAuthenticated || !accessToken) {
      setStudents([]);
      setRawGroups([]);
      setReceptionGateAlerts([]);
      setSupportDispatchQueue([]);
      setNotifications([]);
      setCoinsLog([]);
      setIsPlatformLoading(false);
      return;
    }

    let mounted = true;
    setIsPlatformLoading(true);
    (async () => {
      try {
        const appMode = detectClientAppMode();
        const tid = user?.id || user?.uuid || '';
        let res = await fetch('/api/platform/state', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(tid ? { 'X-Teacher-Id': tid } : {}),
            'X-App-Mode': appMode,
          },
        });
        if (res.status === 401) {
          const refreshed = await refreshAuthTokenSilently();
          if (refreshed?.token) {
            res = await fetch('/api/platform/state', {
              headers: {
                Authorization: `Bearer ${refreshed.token}`,
                ...(tid ? { 'X-Teacher-Id': tid } : {}),
                'X-App-Mode': appMode,
              },
            });
          } else {
            if (mounted) {
              await logout();
            }
            return;
          }
        }
        if (res.ok) {
          const data = await res.json();
          if (mounted && data) {
            applyBackendState(data);
          }
        }
      } catch {
        // ignore network hiccup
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
  }, [isAuthenticated, accessToken, user?.id, user?.uuid, applyBackendState, logout]);

  // Library state
  const [selectedBookId, setSelectedBookId] = useState(null);
  const [tvReaderModal, setTvReaderModal] = useState({ open: false, bookIdOrIdx: null });

  // Messenger state (clean 0-state without demo student chats)
  const [msgTabType, setMsgTabType] = useState('channels');
  const [activeChatId, setActiveChatId] = useState('ENG-512');
  const [chatTheme, setChatTheme] = useState(() => localStorage.getItem('bis_chat_theme') || 'slate');
  const [chatHistory, setChatHistory] = useState({});
  const [chatMeta, setChatMeta] = useState({});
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
  const [modalState, setModalState] = useState(null);
  const [drawerState, setDrawerState] = useState(null);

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

  const updateAppLanguage = useCallback((lang) => {
    const next = lang || 'uz';
    setAppLanguage(next);
    try {
      localStorage.setItem('bis_app_lang', next);
    } catch {
      // ignore
    }
  }, []);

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
    [navigate, rawGroups]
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

  const createGroup = useCallback(
    async (payload) => {
      try {
        const res = await teacherFetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          showToast(`${d?.group?.name || 'Yangi guruh'} bazaga qo'shildi`);
          return d?.group || null;
        }
      } catch {
        // ignore
      }
      return null;
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const updateGroup = useCallback(
    async (groupId, patch) => {
      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g))
      );
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          showToast(`${groupId} guruhi yangilandi`);
        }
      } catch {
        // optimistic update kept
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const toggleGroupPin = useCallback(
    async (groupId) => {
      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, isPinned: !g.isPinned } : g))
      );
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/toggle-pin`, {
          method: 'POST',
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
        }
      } catch {
        // ignore
      }
    },
    [teacherFetch, applyBackendState]
  );

  const deleteGroup = useCallback(
    async (groupId) => {
      setRawGroups((prev) => prev.filter((g) => g.id !== groupId));
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          showToast(`${groupId} guruhi o'chirildi`);
        }
      } catch {
        // ignore
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const toggleGroupLiveMode = useCallback(
    (groupId) => {
      const targetGroup = rawGroups.find((g) => g.id === groupId);
      const eligibility = evaluateLessonStartEligibility(targetGroup, new Date());
      if (!eligibility.allowed) {
        showToast(eligibility.message);
        return false;
      }

      const nextLive = !targetGroup.isLive;
      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, isLive: nextLive } : g))
      );
      showToast(
        nextLive
          ? `${targetGroup.name}: Dars boshlandi — yo'qlama ochildi`
          : `${targetGroup.name}: Dars yakunlandi`
      );
      teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/toggle-live`, {
        method: 'POST',
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok) {
            setRawGroups((prev) =>
              prev.map((g) => (g.id === groupId ? { ...g, isLive: targetGroup.isLive } : g))
            );
            if (d?.message) showToast(d.message);
            return;
          }
          if (d?.state) applyBackendState(d.state);
        })
        .catch(() => {});
      return true;
    },
    [rawGroups, showToast, applyBackendState, teacherFetch]
  );

  // Student CRUD, Attendance, Coins & Payments persisted to Backend Database
  const createStudent = useCallback(
    async (payload) => {
      try {
        const res = await teacherFetch('/api/students', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          showToast(`${d?.student?.name || "Yangi o'quvchi"} qo'shildi`);
          return d?.student || null;
        }
      } catch {
        // ignore
      }
      return null;
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const updateStudent = useCallback(
    async (studentId, patch) => {
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, ...patch } : s))
      );
      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
        }
      } catch {
        // optimistic update kept
      }
    },
    [teacherFetch, applyBackendState]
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
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          showToast(`${target?.name || "O'quvchi"} to'lovi qabul qilindi`);
          return d?.student || null;
        }
      } catch {
        // ignore
      }
      return null;
    },
    [students, teacherFetch, applyBackendState, showToast]
  );

  const setStudentAttendance = useCallback(
    (studentId, att, reason = '', options = {}) => {
      const targetStudent = students.find((s) => s.id === studentId);
      const targetGroup = rawGroups.find((g) => g.id === targetStudent?.group);
      const attCheck = evaluateAttendanceEligibility(targetGroup);
      if (!attCheck.allowed) {
        showToast(attCheck.message);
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
      if (options?.confirmedOverride) {
        const attLabels = {
          present: 'Keldi',
          late: 'Kechikdi',
          excused: 'Sababli',
          absent: 'Kelmadi',
        };
        showToast(
          `${targetStudent?.name || "O'quvchi"}: davomat «${attLabels[att] || att}» ga o'zgartirildi va bazaga saqlandi`
        );
      }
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
          if (!r.ok) {
            if (prevSnapshot) {
              setStudents((prev) =>
                prev.map((s) => (s.id === studentId ? { ...s, ...prevSnapshot } : s))
              );
            }
            if (d?.message) showToast(d.message);
            return;
          }
          if (d?.state) applyBackendState(d.state);
        })
        .catch(() => {});
      return true;
    },
    [students, rawGroups, showToast, applyBackendState, teacherFetch]
  );

  const markAllPresentInGroup = useCallback(
    (groupId) => {
      if (groupId === 'all') {
        const anyLive = rawGroups.some((g) => g.isLive);
        if (!anyLive) {
          showToast("Yo'qlama belgilash uchun avval darsni o'z vaqtida boshlang");
          return false;
        }
      } else {
        const targetGroup = rawGroups.find((g) => g.id === groupId);
        const attCheck = evaluateAttendanceEligibility(targetGroup);
        if (!attCheck.allowed) {
          showToast(attCheck.message);
          return false;
        }
      }

      setStudents((prev) =>
        prev.map((s) =>
          (s.group === groupId || groupId === 'all') && s.finance !== 'black'
            ? { ...s, att: 'present', attReason: '' }
            : s
        )
      );
      showToast(`${groupId} guruhidagi o'quvchilar «Keldi» deb belgilandi`);
      teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/mark-all-present`, {
        method: 'POST',
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok && d?.message) {
            showToast(d.message);
            return;
          }
          if (d?.state) applyBackendState(d.state);
        })
        .catch(() => {});
      return true;
    },
    [rawGroups, showToast, applyBackendState, teacherFetch]
  );

  const setStudentActivity = useCallback(
    (studentId, act) => {
      const target = students.find((s) => s.id === studentId);
      const timeNow = getNowTimeStr();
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
              reason: 'Darsda 5 faollik bahosi uchun',
              time: timeNow,
            },
            ...prev,
          ]);
          showToast(`${target.name}: 5 baho va +5 tanga qo'shildi`);
        } else {
          showToast(`${target.name}: faollik ${act} baho saqlandi`);
        }
      }
      teacherFetch(`/api/students/${encodeURIComponent(studentId)}/activity`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ act, time: timeNow }),
      })
        .then((r) => r.json())
        .then((d) => d?.state && applyBackendState(d.state))
        .catch(() => {});
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const giveCoinToStudent = useCallback(
    (studentId, delta, reason) => {
      const target = students.find((s) => s.id === studentId);
      const timeNow = getNowTimeStr();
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
            time: timeNow,
          },
          ...prev,
        ]);
        showToast(`${target.name}ga +${delta} tanga berildi`);
      }
      teacherFetch(`/api/students/${encodeURIComponent(studentId)}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta, reason, time: timeNow }),
      })
        .then((r) => r.json())
        .then((d) => d?.state && applyBackendState(d.state))
        .catch(() => {});
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  // Update student name, parentName, phone, parentPhone, parentTg and sync with Backend Database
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
        if (res.ok) {
          const data = await res.json();
          if (data?.state) applyBackendState(data.state);
        }
      } catch {
        // local state already updated
      }
      await syncStudentContactToSupabase(studentId, updatedFields);
      showToast(`${updatedFields.name || target?.name || "O'quvchi"} ma'lumotlari bazaga saqlandi`);
    },
    [students, showToast, applyBackendState, teacherFetch]
  );

  const sendReceptionGateNotification = useCallback(
    async (studentId, openPreviewModal = true) => {
      const student = students.find((s) => s.id === studentId);
      if (!student) return null;
      const groupObj = groups.find((g) => g.id === student.group) || groups[0];
      const alertObj = buildReceptionGateAlert(student, groupObj, getNowTimeStr());

      setReceptionGateAlerts((prev) => {
        const filtered = prev.filter((a) => a.studentId !== student.id);
        return [alertObj, ...filtered];
      });

      setNotifications((prev) => [
        {
          id: `N-GATE-${Date.now()}`,
          studentId: student.id,
          name: student.name,
          avatar: student.avatar,
          icon: '🚪',
          tag: `Qabulxonaga yuborildi • ${groupObj?.time || '14:00'}`,
          tagColor: '#334155',
          time: getNowTimeStr(),
          read: false,
          text: `${student.name} (${student.phone}, Ota-onasi: ${student.parentName}) — dars vaqti ${groupObj?.time || '14:00'} (1-xona). To'lov qilinmagani sababli qabulxona eshikda to'xtatib qoladi.`,
        },
        ...prev,
      ]);

      try {
        const res = await teacherFetch('/api/reception-alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId, time: getNowTimeStr() }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.state) applyBackendState(data.state);
        }
      } catch {
        // local state updated
      }

      await sendReceptionAlertToSupabase(alertObj);

      if (openPreviewModal) {
        setModalState({ type: 'receptionGate', payload: { alert: alertObj } });
      }
      showToast(`Qabulxonaga yuborildi: ${student.name} (${groupObj?.time || '14:00'} darsidan oldin eshikda to'xtatiladi)`);
      return alertObj;
    },
    [students, groups, showToast, applyBackendState, teacherFetch]
  );

  const sendAllDebtorsToReception = useCallback(async () => {
    const debtors = getDebtorStudents(students);
    if (!debtors.length) {
      showToast("Qarzdor o'quvchilar yo'q");
      return;
    }
    const createdAlerts = debtors.map((student) => {
      const groupObj = groups.find((g) => g.id === student.group) || groups[0];
      return buildReceptionGateAlert(student, groupObj, getNowTimeStr());
    });

    setReceptionGateAlerts((prev) => {
      const existingIds = new Set(createdAlerts.map((a) => a.studentId));
      return [...createdAlerts, ...prev.filter((a) => !existingIds.has(a.studentId))];
    });

    try {
      const res = await teacherFetch('/api/reception-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchAllDebtors: true, time: getNowTimeStr() }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.state) applyBackendState(data.state);
      }
    } catch {
      // local state updated
    }

    for (const alertItem of createdAlerts) {
      sendReceptionAlertToSupabase(alertItem).catch(() => {});
    }

    showToast(`Barcha ${createdAlerts.length} nafar qarzdor o'quvchi ro'yxati Qabulxonaga yuborildi!`);
  }, [students, groups, showToast, applyBackendState, teacherFetch]);

  const removeStudentWithUndo = useCallback(
    (studentId) => {
      const idx = students.findIndex((s) => s.id === studentId);
      if (idx === -1) return;
      const removed = students[idx];
      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      setDrawerState(null);
      teacherFetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
      })
        .then((r) => r.json())
        .then((d) => d?.state && applyBackendState(d.state))
        .catch(() => {});

      showToast(`${removed.name} guruhdan chiqarildi`, () => {
        setStudents((prev) => {
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, removed);
          return next;
        });
        teacherFetch(`/api/students/${encodeURIComponent(studentId)}/restore`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ student: removed, index: idx }),
        })
          .then((r) => r.json())
          .then((d) => d?.state && applyBackendState(d.state))
          .catch(() => {});
        showToast(`${removed.name} guruhga qayta tiklandi`);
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

      setSupportDispatchQueue((prev) => {
        if (nextVal) {
          const exists = prev.some(
            (t) =>
              t.studentId === studentId &&
              t.triggerType === flagType &&
              t.status !== 'resolved'
          );
          if (exists) return prev;
          const grp = groups.find((g) => g.id === target.group);
          const ticket = buildSupportDispatchTicket({
            student: { ...target, [field]: true },
            group: grp,
            teacher,
            triggerType: flagType,
            reason,
          });
          return [ticket, ...prev];
        }
        return prev.filter(
          (t) =>
            !(
              t.studentId === studentId &&
              t.triggerType === flagType &&
              t.status === 'pending'
            )
        );
      });

      if (flagType === 'xavf') {
        showToast(
          nextVal
            ? `${target.name} «Xavf» guruhiga belgilandi`
            : `${target.name} «Xavf» ro'yxatidan chiqarildi`
        );
      } else {
        showToast(
          nextVal
            ? `${target.name} «Nazorat» ostiga olindi`
            : `${target.name} nazoratdan chiqarildi`
        );
      }

      try {
        const res = await teacherFetch(`/api/students/${encodeURIComponent(studentId)}/flags`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ flagType, reason }),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
        }
      } catch {
        // optimistic state already updated
      }
    },
    [students, groups, teacher, showToast, applyBackendState, teacherFetch]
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

      setSupportDispatchQueue((prev) => [localTicket, ...prev]);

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
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
          return d?.ticket || localTicket;
        }
      } catch {
        // local queue updated
      }
      return localTicket;
    },
    [students, groups, teacher, applyBackendState, teacherFetch]
  );

  const updateSupportTicketStatus = useCallback(
    async (ticketId, status) => {
      setSupportDispatchQueue((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, status } : t))
      );
      try {
        const res = await teacherFetch(`/api/support-queue/${encodeURIComponent(ticketId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (res.ok) {
          const d = await res.json();
          if (d?.state) applyBackendState(d.state);
        }
      } catch {
        // local state updated
      }
    },
    [applyBackendState, teacherFetch]
  );

  const bookSupportSlot = useCallback(
    (studentName, timeStr, studentId) => {
      const target =
        (studentId && students.find((s) => s.id === studentId)) ||
        students.find((s) => s.name === studentName);
      if (target) {
        dispatchStudentToSupport(target.id, {
          triggerType: 'manual_support',
          assignedSlot: timeStr,
          reason: `Soat ${timeStr} dagi yordamchi ustoz darsiga yozildi`,
        });
      }
      showToast(`${studentName} soat ${timeStr} dagi yordamchi ustoz darsiga yozildi`);
    },
    [students, dispatchStudentToSupport, showToast]
  );

  const saveTeacherProfile = useCallback(
    (patch) => {
      setTeacher((prev) => ({ ...prev, ...patch }));
      if (
        patch.name !== undefined ||
        patch.phone !== undefined ||
        patch.avatar !== undefined
      ) {
        updateProfile({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
          ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
        });
      }
      if (typeof patch.avatar === 'string' && patch.avatar.startsWith('data:')) {
        teacherFetch('/api/storage/avatar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerId: teacher?.uuid || teacher?.id || user?.id,
            dataUrl: patch.avatar,
          }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (d?.state) applyBackendState(d.state);
          })
          .catch(() => {});
      }
      teacherFetch('/api/teacher', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
        .then((r) => r.json())
        .then((d) => d?.state && applyBackendState(d.state))
        .catch(() => {});
      showToast("Kabinet ma'lumotlari saqlandi");
    },
    [updateProfile, showToast, applyBackendState, teacherFetch, teacher?.uuid, teacher?.id, user?.id]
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

      setTeacher((prev) => ({
        ...prev,
        notificationsEnabled: true,
        notifyBeforeMinutes: safeLead,
      }));

      const liveGroup = rawGroups.find((g) => g.isLive) || rawGroups[0];
      const timeNow = getNowTimeStr();
      if (liveGroup) {
        setNotifications((prev) => {
          const alreadyHasPre = prev.some((n) => String(n.id).startsWith('N-PRE-LESSON-'));
          if (alreadyHasPre) return prev;
          return [
            {
              id: `N-PRE-LESSON-${Date.now()}`,
              name: `${liveGroup.name} (${liveGroup.level})`,
              avatar: teacher.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80',
              icon: '🔔',
              tag: `Dars ogohlantiruvi • ${safeLead} daqiqa oldin`,
              tagColor: '#1D4ED8',
              time: timeNow,
              read: false,
              text: `${liveGroup.name} (${liveGroup.time}, 1-xona) darsi boshlanishidan ${safeLead} daqiqa oldin va dars boshlanganda bildirishnoma yuborish faollashtirildi.`,
            },
            ...prev,
          ];
        });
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
        if (res.ok) {
          const data = await res.json();
          if (data?.state) applyBackendState(data.state);
        }
      } catch {
        // optimistic update kept
      }

      showToast(
        `Dars ogohlantirishlari yoqildi (darsdan ${safeLead} daqiqa oldin va dars vaqtida xabar beriladi)`
      );
      return true;
    },
    [rawGroups, teacher.avatar, teacherFetch, applyBackendState, showToast]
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
          return {
            ok: false,
            message: data?.message || "Parolni yangilashda xatolik yuz berdi.",
          };
        }
        showToast(data.message || 'Parol muvaffaqiyatli yangilandi');
        return { ok: true, message: data.message || 'Parol muvaffaqiyatli yangilandi' };
      } catch {
        return { ok: false, message: "Server bilan bog'lanib bo'lmadi." };
      }
    },
    [teacherFetch, showToast]
  );

  // Messenger actions (including live Backend AI reply when chatting with STF-5 BIS AI Yordamchi)
  const sendMessageToChat = useCallback(
    (chatId, msgPartial) => {
      const msg = {
        sender: teacher.name,
        role: 'Ustoz',
        roleCls: 'rt-main',
        avatar: teacher.avatar,
        mine: true,
        date: '15-noyabr',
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

      if (chatId === 'STF-5' && msg.text) {
        const userQuestion = msg.text;
        (async () => {
          let aiReplyText = '';
          try {
            aiReplyText = await askNvidiaAI({
              prompt: userQuestion,
              messages: [{ role: 'user', content: userQuestion }],
            });
          } catch {
            aiReplyText = "Ma'lumotlar bazasi bilan bog'lanishda xatolik yuz berdi.";
          }
          const aiMsg = {
            sender: 'BIS AI Yordamchi',
            role: 'AI Asistent',
            roleCls: 'rt-admin',
            avatar: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=120&auto=format&fit=crop&q=80',
            mine: false,
            date: '15-noyabr',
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
        })();
      }
    },
    [teacher]
  );

  const sendResourceToGroupChat = useCallback(
    (groupId, resourceText) => {
      sendMessageToChat(groupId, {
        text: `${resourceText} — guruhga biriktirildi.`,
      });
      showToast(`«${resourceText}» ${groupId} guruhiga yuborildi`);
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
    showToast('Xabar tahrirlandi');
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

        // Normalize existing reactions into array of { emoji, users: [{ id, name, avatar, isMine }] }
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
          // Remove ONLY my reaction from this emoji (keep others' reactions intact)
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
          // Remove my previous reaction from any other emoji on this message, then add me to this emoji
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
            normalized.push({
              emoji,
              users: [myReactor],
            });
          }
          showToast(`${emoji} reaksiyasi qo'yildi`);
        }

        const { reaction: _legacy, ...restTarget } = target;
        list[idx] = {
          ...restTarget,
          reactions: normalized,
        };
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
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true, unread: false })));
    teacherFetch('/api/notifications/mark-all-read', { method: 'POST' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.state) applyBackendState(d.state);
      })
      .catch(() => {});
    showToast("Barcha bildirishnomalar o'qildi");
  }, [teacherFetch, applyBackendState, showToast]);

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
    groups,
    students,
    calendarColsByMonth,
    serverTimeMeta,
    isPlatformLoading,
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
    toggleGroupPin,
    deleteGroup,
    toggleGroupLiveMode,
    createStudent,
    updateStudent,
    recordStudentPayment,
    setStudentAttendance,
    markAllPresentInGroup,
    setStudentActivity,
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
