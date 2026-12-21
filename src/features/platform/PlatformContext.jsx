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
import { checkSupabaseConnection, supabase } from '../../services/supabaseClient';
import { isTemporaryLocalUrl } from '../../services/chatMediaCache';
import { socketService } from '../../services/socket';
import {
  askNvidiaAI,
  fetchActiveLiveLesson,
  fetchAllGroupsUnitProgress,
  finishLiveLessonSession,
  saveGroupUnitProgress,
} from '../../services/nvidiaAiService';
import {
  formatUnifiedUnitDisplay,
  parseUnitNumberFromCode,
} from '../lessons/lessonUploadUtils';
import {
  buildReceptionGateAlert,
  getDebtorStudents,
  recomputeGroupsFromStudents,
  buildSupportDispatchTicket,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
  findGroupsDueForAutoStart,
  getCurrentGroupSlotKey,
  getTashkentClockInfo,
} from '../finance/financeUtils';
import {
  humanizeApiError,
  applySingleUserReaction,
} from '../../shared/utils/uxHelpers';
import { pickNearestLessonGroup } from '../home/homeScheduleUtils';
import { LANG_CHANGE_EVENT } from '../../shared/i18n/I18nContext';
import { normalizeLang, translateUiText } from '../../shared/i18n/translateEngine';

const PlatformContext = createContext(null);

function playSoftNotificationChime() {
  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.29);
    setTimeout(() => {
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    }, 400);
  } catch {
    // ignore autoplay restriction before first user interaction
  }
}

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
  sharePct: null,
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
  const normalizedAuthRole = String(user?.dbRole || user?.role || '').trim().toLowerCase();
  const isTeacherWorkspaceRole = normalizedAuthRole !== 'student';
  const { privacyMode, togglePrivacy } = usePrivacy();
  const { toast } = useToast();
  const { isDark, setTheme } = useTheme();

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
    sharePct:
      user?.sharePct !== null && user?.sharePct !== undefined && Number.isFinite(Number(user.sharePct))
        ? Number(user.sharePct)
        : 50,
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
      telegram: user.telegram || prev.telegram,
      cardNumber: user.cardNumber ?? prev.cardNumber,
      sharePct:
        user.sharePct !== null && user.sharePct !== undefined && Number.isFinite(Number(user.sharePct))
          ? Number(user.sharePct)
          : prev.sharePct,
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
  const [platformLoadError, setPlatformLoadError] = useState('');
  const [groupUnitProgressMap, setGroupUnitProgressMap] = useState({});
  const [typingByChat, setTypingByChat] = useState({});
  const typingExpiryTimersRef = useRef({});

  const emitChatTyping = useCallback((chatId, status = 'typing', extra = {}) => {
    if (!chatId) return;
    socketService.setTyping(chatId, status, extra);
  }, []);

  const syncGroupUnitProgressToContext = useCallback((groupId, progressObj) => {
    const cleanGid = String(groupId || progressObj?.group_id || '').trim();
    if (!cleanGid || !progressObj) return;
    setGroupUnitProgressMap((prev) => ({
      ...prev,
      [cleanGid]: {
        ...(prev[cleanGid] || {}),
        ...progressObj,
        group_id: cleanGid,
      },
    }));
  }, []);

  const baseGroups = recomputeGroupsFromStudents(rawGroups, students);
  const groups = React.useMemo(() => {
    return baseGroups.map((g) => {
      const prog = groupUnitProgressMap[g.id] || null;
      // Normalize any legacy decimal code like "Unit 12.3" when no progress row exists yet
      const cleanFallbackCode =
        String(g.unitCode || '').includes('12.3')
          ? 'Unit 1'
          : g.unitCode || 'Unit 1';
      const unitCode = formatUnifiedUnitDisplay(prog, cleanFallbackCode);
      const currentUnitNumber = parseUnitNumberFromCode(prog?.current_unit ?? cleanFallbackCode) || 1;
      const mergedUnits = Array.isArray(prog?.merged_units) ? prog.merged_units : [];
      return {
        ...g,
        unitCode,
        unit: g.level ? `${g.level} • ${unitCode}` : unitCode,
        currentUnit: currentUnitNumber,
        currentUnitNumber,
        mergedUnits,
        activeBookTitle: prog?.book_title || g.bookTitle || '',
      };
    });
  }, [baseGroups, groupUnitProgressMap]);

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
  const [liveNotifBanner, setLiveNotifBanner] = useState(null);
  const [lessonPlans, setLessonPlans] = useState([]);
  const [coinsLog, setCoinsLog] = useState([]);
  const [financeSummary, setFinanceSummary] = useState(null);
  const [tuitionPayments, setTuitionPayments] = useState([]);
  const [monthlyPayouts, setMonthlyPayouts] = useState([]);
  const [appLanguage, setAppLanguage] = useState(() => {
    try {
      return normalizeLang(localStorage.getItem('bis_app_lang'));
    } catch {
      return 'uz';
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onLangEvent = (ev) => {
      const next = normalizeLang(ev?.detail?.lang);
      setAppLanguage((prev) => (prev === next ? prev : next));
    };
    window.addEventListener(LANG_CHANGE_EVENT, onLangEvent);
    return () => window.removeEventListener(LANG_CHANGE_EVENT, onLangEvent);
  }, []);

  const [calendarColsByMonth, setCalendarColsByMonth] = useState(null);
  const [serverTimeMeta, setServerTimeMeta] = useState(null);

  // Library & Classroom Reader state
  const [selectedBookId, setSelectedBookId] = useState(null);
  const [classroomReader, setClassroomReader] = useState({
    open: false,
    bookIdOrIdx: null,
    material: null,
    groupBooks: [],
    initialPage: 1,
    printedPage: null,
    pageOffset: 0,
    catalogSlug: '',
    unitNumber: null,
    unitTitle: '',
    unitContext: null,
    onOpenCatalogR2Manager: null,
  });

  // Messenger state (100% live from DB + WS + Supabase Realtime)
  const [msgTabType, setMsgTabType] = useState('channels');
  const [activeChatId, setActiveChatId] = useState('');
  const chatTheme = isDark ? 'slate' : 'day';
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
  const [chatSharedMedia, setChatSharedMedia] = useState([]);
  const [groupPhotosMap, setGroupPhotosMap] = useState({});

  // Global overlays state
  const [modalState, setModalState] = useState(null);
  const [drawerState, setDrawerState] = useState(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);

  // Persistent Live Lesson Countdown State (single source of truth across Home, Journal, Topbar & reloads)
  const LIVE_SESSION_STORAGE_KEY = 'bis_active_live_lesson_v2';
  const [activeLiveSession, setActiveLiveSession] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('bis_active_live_lesson_v2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.groupId && parsed?.endsAt && Date.parse(parsed.endsAt) > Date.now() - 5000) {
            return parsed;
          }
        }
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [liveRemainingSec, setLiveRemainingSec] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('bis_active_live_lesson_v2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.endsAt) {
            return Math.max(0, Math.ceil((Date.parse(parsed.endsAt) - Date.now()) / 1000));
          }
        }
      }
    } catch {
      // ignore
    }
    return 0;
  });

  const persistActiveLiveSession = useCallback((nextSession) => {
    setActiveLiveSession(nextSession || null);
    if (nextSession?.endsAt) {
      const rem = Math.max(0, Math.ceil((Date.parse(nextSession.endsAt) - Date.now()) / 1000));
      setLiveRemainingSec(rem);
    } else {
      setLiveRemainingSec(0);
    }
    try {
      if (typeof window !== 'undefined') {
        if (nextSession && nextSession.status === 'live') {
          localStorage.setItem(LIVE_SESSION_STORAGE_KEY, JSON.stringify(nextSession));
        } else {
          localStorage.removeItem(LIVE_SESSION_STORAGE_KEY);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const syncTimerRef = useRef(null);
  const themeSyncedOnceRef = useRef(false);
  const seenNotifIdsRef = useRef(new Set());
  const locallyReadNotifIdsRef = useRef(new Set());
  const notifsInitializedRef = useRef(false);
  const bannerTimerRef = useRef(null);
  const serverTimeOffsetMsRef = useRef(0);
  const activeLiveSessionRef = useRef(activeLiveSession);
  activeLiveSessionRef.current = activeLiveSession;
  const getSyncedNow = useCallback(
    () => new Date(Date.now() + serverTimeOffsetMsRef.current),
    []
  );
  const autoStartInFlightRef = useRef(new Set());
  const autoStartFailedNotifiedRef = useRef(new Set());
  const autoFinishedLiveIdsRef = useRef(new Set());

  const readTodaySlotSet = (storageKey) => {
    const todayIso = getTashkentClockInfo(new Date()).dateIso;
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem(storageKey) : null;
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      if (parsed?.dateIso === todayIso && Array.isArray(parsed.keys)) {
        return new Set(parsed.keys.filter((k) => typeof k === 'string'));
      }
    } catch {
      // ignore storage errors
    }
    return new Set();
  };

  const persistTodaySlotSet = (storageKey, setRef) => {
    const todayIso = getTashkentClockInfo(new Date(Date.now() + serverTimeOffsetMsRef.current)).dateIso;
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ dateIso: todayIso, keys: Array.from(setRef.current) })
        );
      }
    } catch {
      // ignore storage errors
    }
  };

  const autoStartedSlotsRef = useRef(readTodaySlotSet('bis_auto_started_slots_v1'));
  const manuallyEndedSlotsRef = useRef(readTodaySlotSet('bis_manually_ended_slots_v1'));

  const drawerStateRef = useRef(null);
  drawerStateRef.current = drawerState;

  const dismissLiveNotifBanner = useCallback(() => {
    setLiveNotifBanner(null);
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const triggerLiveNotifBanner = useCallback((notifObj) => {
    if (!notifObj) return;
    // Never pop a toast banner over an open Notifications panel
    if (drawerStateRef.current?.type === 'notifications') return;
    setLiveNotifBanner(notifObj);
    playSoftNotificationChime();
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setLiveNotifBanner(null);
    }, 6500);
    try {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(notifObj.title || notifObj.name || 'BIS Bildirishnoma', {
          body: notifObj.text || notifObj.desc || '',
        });
      }
    } catch {
      // ignore browser notification block
    }
  }, []);

  const showToast = useCallback(
    (msg, secondArg) => {
      if (!msg) return;
      const localizedMsg = typeof msg === 'string' ? translateUiText(msg, appLanguage) : msg;
      if (typeof secondArg === 'function') {
        toast.info(localizedMsg, { onUndo: secondArg, duration: 10000 });
      } else if (secondArg === 'error') {
        toast.error(localizedMsg, { duration: 4800 });
      } else if (secondArg === 'success') {
        toast.success(localizedMsg, { duration: 3500 });
      } else if (secondArg === 'warning') {
        toast.warning(localizedMsg, { duration: 4500 });
      } else {
        toast.info(localizedMsg, { duration: 3800 });
      }
    },
    [toast, appLanguage]
  );

  // Sync state from Go Backend Database (/api/platform/state)
  const applyBackendState = useCallback(
    (rawPayload) => {
      const stateObj = rawPayload?.state || rawPayload;
      if (!stateObj || typeof stateObj !== 'object') return;

      if (stateObj.serverTimeMs) {
        const parsedMs = Number(stateObj.serverTimeMs);
        if (Number.isFinite(parsedMs) && parsedMs > 0) {
          serverTimeOffsetMsRef.current = parsedMs - Date.now();
        }
        setServerTimeMeta({
          serverTimeMs: stateObj.serverTimeMs,
          tashkentDateIso: stateObj.tashkentDateIso,
          tashkentTimeStr: stateObj.tashkentTimeStr,
          weekdayUz: stateObj.weekdayUz,
        });
      }
      const syncedNowForPick = new Date(Date.now() + serverTimeOffsetMsRef.current);

      if (Array.isArray(stateObj.students)) {
        const liveSet = onlineUserIdsRef.current;
        setStudents(
          liveSet.size > 0
            ? stateObj.students.map((s) => {
                const isOn =
                  Boolean(s.online) || liveSet.has(s.uuid) || liveSet.has(s.id);
                return isOn !== Boolean(s.online)
                  ? { ...s, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : s.lastSeen }
                  : s;
              })
            : stateObj.students
        );
      }
      if (Array.isArray(stateObj.groups)) {
        setRawGroups(stateObj.groups);
        if (stateObj.groups.length > 0) {
          setActiveGroupId((prev) => {
            if (prev && stateObj.groups.some((g) => g.id === prev)) return prev;
            const nearest = pickNearestLessonGroup(
              stateObj.groups,
              syncedNowForPick,
              activeLiveSessionRef.current
            );
            return nearest ? nearest.id : stateObj.groups[0].id;
          });
          setActiveChatId((prev) => {
            if (prev) return prev;
            const nearest = pickNearestLessonGroup(
              stateObj.groups,
              syncedNowForPick,
              activeLiveSessionRef.current
            );
            return nearest ? nearest.id : stateObj.groups[0].id;
          });
        }
      }
      if (Array.isArray(stateObj.staffUsers)) {
        const liveSet = onlineUserIdsRef.current;
        const myUuid = String(stateObj.teacher?.uuid || teacherRef.current?.uuid || '').trim();
        setStaffUsers(
          stateObj.staffUsers.map((u) => {
            const isSelf = Boolean(myUuid && u.uuid === myUuid);
            const isOn =
              isSelf || Boolean(u.online) || liveSet.has(u.uuid) || liveSet.has(u.id);
            return isOn !== Boolean(u.online)
              ? { ...u, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : u.lastSeen }
              : u;
          })
        );
      }
      if (Array.isArray(stateObj.curriculumUnits)) {
        setCurriculumUnits(stateObj.curriculumUnits);
      }
      if (Array.isArray(stateObj.lessonPlans)) {
        setLessonPlans(stateObj.lessonPlans);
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
      if (stateObj.financeSummary && typeof stateObj.financeSummary === 'object') {
        setFinanceSummary(stateObj.financeSummary);
      }
      if (Array.isArray(stateObj.tuitionPayments)) {
        setTuitionPayments(stateObj.tuitionPayments);
      }
      if (Array.isArray(stateObj.monthlyPayouts)) {
        setMonthlyPayouts(stateObj.monthlyPayouts);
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
      if (Array.isArray(stateObj.receptionGateAlerts)) {
        setReceptionGateAlerts(stateObj.receptionGateAlerts);
      }
      if (Array.isArray(stateObj.supportDispatchQueue)) {
        setSupportDispatchQueue(stateObj.supportDispatchQueue);
      }
      if (Array.isArray(stateObj.notifications)) {
        const incomingList = stateObj.notifications.map((n) =>
          n?.id && locallyReadNotifIdsRef.current.has(n.id)
            ? { ...n, read: true, unread: false }
            : n
        );
        if (!notifsInitializedRef.current) {
          incomingList.forEach((n) => {
            if (n?.id) seenNotifIdsRef.current.add(n.id);
          });
          notifsInitializedRef.current = true;
        } else {
          const brandNewUnread = incomingList.find(
            (n) => n?.id && !n.read && !seenNotifIdsRef.current.has(n.id)
          );
          incomingList.forEach((n) => {
            if (n?.id) seenNotifIdsRef.current.add(n.id);
          });
          if (brandNewUnread) {
            triggerLiveNotifBanner(brandNewUnread);
          }
        }
        setNotifications(incomingList);
      }
      if (Array.isArray(stateObj.coinsLog)) {
        setCoinsLog(stateObj.coinsLog);
      }
      if (stateObj.chatMessages && typeof stateObj.chatMessages === 'object') {
        const currentTeacherUUID = stateObj.teacher?.uuid || teacher.uuid || '';
        const normalizedChats = {};
        Object.entries(stateObj.chatMessages).forEach(([k, list]) => {
          normalizedChats[k] = Array.isArray(list)
            ? list.map((m) => ({
                ...m,
                mine: Boolean(m.mine ?? m.me),
                status: m.status || 'sent',
                reactions: Array.isArray(m.reactions)
                  ? m.reactions.map((r) => ({
                      ...r,
                      users: Array.isArray(r.users)
                        ? r.users.map((u) => ({
                            ...u,
                            isMine: Boolean(
                              u.isMine ||
                                u.id === 'me' ||
                                (currentTeacherUUID && u.id === currentTeacherUUID)
                            ),
                          }))
                        : [],
                    }))
                  : [],
              }))
            : [];
        });
        setChatHistory(normalizedChats);
        setChatMeta((prev) => {
          const fresh = buildChatMetaFromMessages(normalizedChats);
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
      if (stateObj.chatSettings && typeof stateObj.chatSettings === 'object') {
        const pinned = {};
        const muted = {};
        Object.entries(stateObj.chatSettings).forEach(([ck, cfg]) => {
          if (cfg?.isPinned) pinned[ck] = true;
          if (cfg?.isMuted) muted[ck] = true;
        });
        setChatPinnedMap((prev) => ({ ...prev, ...pinned }));
        setChatMutedMap((prev) => ({ ...prev, ...muted }));
      }
      if (stateObj.teacher) {
        const normalizedRole = String(stateObj.teacher.role || '').includes('IELTS')
          ? "O'qituvchi"
          : stateObj.teacher.role || "O'qituvchi";
        const rawShare = stateObj.teacher.sharePct ?? stateObj.teacher.base_salary_share_pct;
        const normalizedShare =
          rawShare !== null && rawShare !== undefined && rawShare !== '' && Number.isFinite(Number(rawShare))
            ? Number(rawShare)
            : 50;
        const cleanServerAvt = sanitizeAvatarUrl(
          stateObj.teacher.avatar ?? stateObj.teacher.avatarUrl ?? ''
        );
        const serverTheme = stateObj.teacher.uiThemeMode;
        if (serverTheme && !themeSyncedOnceRef.current) {
          themeSyncedOnceRef.current = true;
          const localStoredTheme =
            typeof window !== 'undefined'
              ? localStorage.getItem('bis_theme_mode') || localStorage.getItem('theme')
              : null;
          if (!localStoredTheme) {
            setTheme(serverTheme);
          }
        }
        if (stateObj.teacher.uiLanguage) {
          const localLang =
            typeof window !== 'undefined' ? localStorage.getItem('bis_app_lang') : null;
          if (!localLang) {
            const hydratedLang = normalizeLang(stateObj.teacher.uiLanguage);
            setAppLanguage(hydratedLang);
            try {
              localStorage.setItem('bis_app_lang', hydratedLang);
            } catch {
              // ignore
            }
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: hydratedLang } })
              );
            }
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
    [setTheme, teacher.uuid, triggerLiveNotifBanner]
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
    if (!isAuthenticated || !accessToken || !isTeacherWorkspaceRole) return;
    try {
      const res = await teacherFetch('/api/platform/state');
      if (res.ok) {
        const data = await res.json();
        if (data) {
          setPlatformLoadError('');
          applyBackendState(data);
          socketService.requestPresence();
        }
        fetchAllGroupsUnitProgress()
          .then((byGroup) => {
            if (byGroup && typeof byGroup === 'object') {
              setGroupUnitProgressMap((prev) => ({ ...prev, ...byGroup }));
            }
          })
          .catch(() => {});
      } else {
        const errBody = await res.json().catch(() => ({}));
        const msg = humanizeApiError(
          errBody?.error || errBody?.message,
          `Ma'lumotlarni yuklab bo'lmadi (HTTP ${res.status}). Qayta urinib ko'ring.`
        );
        setPlatformLoadError(msg);
      }
    } catch (err) {
      const msg = humanizeApiError(
        err?.message,
        "Server bilan aloqa uzildi. Ma'lumotlarni qayta yuklab ko'ring."
      );
      setPlatformLoadError(msg);
    }
  }, [isAuthenticated, accessToken, isTeacherWorkspaceRole, teacherFetch, applyBackendState]);

  const scheduleSilentSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      refreshPlatformState();
    }, 450);
  }, [refreshPlatformState]);

  // Hydrate full teacher-scoped state when authenticated; clear on logout
  useEffect(() => {
    if (!isAuthenticated || !accessToken || !isTeacherWorkspaceRole) {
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
      setPlatformLoadError('');
      setIsPlatformLoading(false);
      socketService.disconnect();
      return;
    }

    let mounted = true;
    setIsPlatformLoading(true);
    setPlatformLoadError('');
    (async () => {
      try {
        const res = await teacherFetch('/api/platform/state');
        if (res.ok) {
          const data = await res.json();
          if (mounted && data) {
            setPlatformLoadError('');
            applyBackendState(data);
          }
          fetchAllGroupsUnitProgress()
            .then((byGroup) => {
              if (mounted && byGroup && typeof byGroup === 'object') {
                setGroupUnitProgressMap((prev) => ({ ...prev, ...byGroup }));
              }
            })
            .catch(() => {});
        } else {
          const errBody = await res.json().catch(() => ({}));
          const msg = humanizeApiError(
            errBody?.error || errBody?.message,
            `Platforma ma'lumotlarini yuklab bo'lmadi (HTTP ${res.status}).`
          );
          if (mounted) {
            setPlatformLoadError(msg);
            showToast(msg, 'error');
          }
        }
      } catch (err) {
        if (mounted) {
          const msg = humanizeApiError(
            err?.message,
            "Aloqa uzildi, iltimos qayta urinib ko'ring"
          );
          setPlatformLoadError(msg);
          showToast(msg, 'error');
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
  }, [isAuthenticated, accessToken, isTeacherWorkspaceRole, teacherFetch, applyBackendState, showToast]);

  // Fresh refs for dual real-time normalizers (avoids stale closures on supabase_realtime events)
  const rawGroupsRef = useRef(rawGroups);
  rawGroupsRef.current = rawGroups;
  const studentsRef = useRef(students);
  studentsRef.current = students;
  const staffUsersRef = useRef(staffUsers);
  staffUsersRef.current = staffUsers;
  const teacherRef = useRef(teacher);
  teacherRef.current = teacher;
  const activeChatIdRef = useRef(activeChatId);
  activeChatIdRef.current = activeChatId;
  const chatMutedMapRef = useRef(chatMutedMap);
  chatMutedMapRef.current = chatMutedMap;
  const chatHistoryRef = useRef(chatHistory);
  chatHistoryRef.current = chatHistory;
  const onlineUserIdsRef = useRef(new Set());
  const markedReadIdsRef = useRef(new Set());
  const realtimeStatusRef = useRef({ wsConnected: false, supabaseRealtimeConnected: false });
  const pendingTmpReactionsRef = useRef(new Map());
  const reactionSeqRef = useRef(new Map());

  // Wire Dual Real-Time: Go WebSocket Hub (/api/ws) + Supabase Realtime (postgres_changes)
  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;

    socketService.connect(accessToken).catch(() => {});
    const unsubStatus = socketService.onConnectionChange((st) => {
      realtimeStatusRef.current = {
        wsConnected: Boolean(st?.wsConnected),
        supabaseRealtimeConnected: Boolean(st?.supabaseRealtimeConnected),
      };
      setRealtimeStatus(st);
    });

    const unsubEvents = socketService.onPlatformEvent((evt) => {
      if (!evt?.type) return;

      if (evt.type === 'notification:created' || evt.type === 'notification:new') {
        const targetTeacherId = evt.payload?.teacherId;
        const rawNotif = evt.payload?.notification || evt.payload;
        if (rawNotif && (!targetTeacherId || !teacher.uuid || targetTeacherId === teacher.uuid)) {
          const notifObj = {
            ...rawNotif,
            id: rawNotif.id || `ws-notif-${Date.now()}`,
            title: rawNotif.title || rawNotif.title_text || 'Yangi bildirishnoma',
            text: rawNotif.text || rawNotif.body || rawNotif.body_text || '',
            tag: rawNotif.tag || rawNotif.categoryTag || rawNotif.category_tag || 'Bildirishnoma',
            time: rawNotif.time || getNowTimeStr(),
            unread: rawNotif.unread !== undefined ? rawNotif.unread : !rawNotif.is_read,
          };
          if (seenNotifIdsRef.current.has(notifObj.id)) return;
          seenNotifIdsRef.current.add(notifObj.id);
          setNotifications((prev) => {
            const exists = prev.some((x) => x.id === notifObj.id);
            return exists ? prev : [notifObj, ...prev];
          });
          triggerLiveNotifBanner(notifObj);
        }
        return;
      }

      if (evt.type === 'lesson:auto_started') {
        if (evt.payload?.liveSession?.endsAt) {
          persistActiveLiveSession(evt.payload.liveSession);
        }
        const autoGroupCode = evt.payload?.groupName || evt.payload?.liveSession?.groupName || evt.payload?.groupId;
        if (autoGroupCode) {
          setActiveGroupId(String(autoGroupCode));
        }
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'lesson:auto_ended') {
        const gName = evt.payload?.groupName || evt.payload?.groupId || 'Guruh';
        const rem = evt.payload?.attendanceReminder;
        triggerLiveNotifBanner({
          id: `auto-end-${Date.now()}`,
          title: `${gName} darsi yakunlandi`,
          text: rem || `${gName} darsi jadval bo'yicha avtomatik yakunlandi.`,
          tag: rem ? 'Davomat eslatmasi' : 'Dars yakunlandi',
          category: rem ? 'attendance' : 'lesson',
          groupCode: gName,
          time: getNowTimeStr(),
        });
        scheduleSilentSync();
        return;
      }

      if (
        evt.type === 'data:changed' ||
        evt.type === 'lesson:live_changed' ||
        evt.type === 'library:updated' ||
        evt.type === 'reception:data_changed' ||
        evt.type === 'homework:submitted' ||
        evt.type === 'student.red_list.updated' ||
        evt.type === 'student.shop.order_created' ||
        evt.type === 'support:booked' ||
        evt.type === 'group:live_toggled' ||
        evt.type === 'reception:call_logged'
      ) {
        if (evt.type === 'data:changed' && evt.payload?.domain === 'messages') {
          return;
        }
        try {
          window.dispatchEvent(new CustomEvent('bis:data-changed', { detail: evt.payload || { domain: 'all' } }));
        } catch {
          // ignore
        }
        scheduleSilentSync();
        return;
      }

      if (evt.type === 'connected' || evt.type === 'presence:sync') {
        const onlineList = Array.isArray(evt.payload?.onlineUserIds) ? evt.payload.onlineUserIds : [];
        const myUuid = String(teacherRef.current?.uuid || '').trim();
        const myCode = String(teacherRef.current?.id || '').trim();
        const onlineSet = new Set(onlineList);
        if (myUuid) onlineSet.add(myUuid);
        if (myCode) onlineSet.add(myCode);
        onlineUserIdsRef.current = onlineSet;
        setStaffUsers((prev) =>
          prev.map((u) => {
            const isOn = onlineSet.has(u.uuid) || onlineSet.has(u.id);
            return { ...u, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : (u.lastSeen && u.lastSeen !== 'Hozir onlayn' ? u.lastSeen : 'yaqinda onlayn edi') };
          })
        );
        setStudents((prev) =>
          prev.map((s) => {
            const isOn = onlineSet.has(s.uuid) || onlineSet.has(s.id);
            return { ...s, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : (s.lastSeen && s.lastSeen !== 'Hozir onlayn' ? s.lastSeen : 'yaqinda onlayn edi') };
          })
        );
        return;
      }

      if (evt.type === 'chat:message') {
        const curTeacher = teacherRef.current || teacher;
        let rawMsg = evt.payload?.message || (evt.payload?.id ? evt.payload : null);
        let senderUuid = String(evt.payload?.senderUuid || rawMsg?.senderId || '').trim();
        let senderCode = String(evt.payload?.senderCode || '').trim();
        let recipientUuid = String(evt.payload?.recipientUuid || '').trim();
        let recipientCode = String(evt.payload?.recipientCode || '').trim();
        let isDirectEvt = Boolean(evt.payload?.isDirect);
        let resolvedChatKey = '';

        // Normalize Supabase Realtime postgres_changes rows (direct_messages / group_contextual_messages)
        if (!rawMsg && evt.payload?.newRow && typeof evt.payload.newRow === 'object') {
          const row = evt.payload.newRow;
          const tbl = String(evt.payload.table || evt.table || '');
          const myUuid = String(curTeacher?.uuid || '').trim();
          const rowSenderUuid = String(row.sender_user_id || row.sender_id || '').trim();
          const rowRecipientUuid = String(row.recipient_user_id || row.recipient_id || '').trim();
          senderUuid = rowSenderUuid;
          recipientUuid = rowRecipientUuid;

          const lookupPerson = (uid) => {
            if (!uid) return null;
            if (myUuid && uid === myUuid) {
              return { id: curTeacher.id, name: curTeacher.name || 'Ustoz', uuid: myUuid };
            }
            const st = (studentsRef.current || []).find((x) => x.uuid === uid || x.id === uid);
            if (st) return { id: st.id, name: st.name, uuid: st.uuid || uid };
            const stf = (staffUsersRef.current || []).find((x) => x.uuid === uid || x.id === uid);
            if (stf) return { id: stf.id, name: stf.name, uuid: stf.uuid || uid };
            return null;
          };

          if (tbl === 'direct_messages') {
            // Ignore direct messages not involving the current user
            if (myUuid && rowSenderUuid !== myUuid && rowRecipientUuid !== myUuid) {
              return;
            }
            isDirectEvt = true;
            const senderPerson = lookupPerson(rowSenderUuid);
            const recipPerson = lookupPerson(rowRecipientUuid);
            senderCode = String(senderPerson?.id || '').trim();
            recipientCode = String(recipPerson?.id || '').trim();
            if (myUuid && rowSenderUuid === myUuid && rowRecipientUuid === myUuid) {
              resolvedChatKey = 'saved';
            } else if (myUuid && rowSenderUuid === myUuid) {
              resolvedChatKey = recipientCode || String(row.chat_key || '').trim() || rowRecipientUuid;
            } else {
              resolvedChatKey = senderCode || String(row.chat_key || '').trim() || rowSenderUuid;
            }
          } else if (tbl === 'group_contextual_messages') {
            isDirectEvt = false;
            const rowGroupId = String(row.group_id || '').trim();
            const grp = (rawGroupsRef.current || []).find(
              (g) => g.uuid === rowGroupId || g.id === rowGroupId
            );
            if (!grp) return;
            resolvedChatKey = grp.id;
          }

          const senderInfo = lookupPerson(rowSenderUuid);
          const mediaMeta =
            row.media_meta && typeof row.media_meta === 'object' ? row.media_meta : {};
          const msgType = String(
            row.message_type || row.msg_type || mediaMeta.msgType || 'text'
          ).toLowerCase();
          const storagePath = String(
            row.storage_path || row.media_storage_path || mediaMeta.storage_path || mediaMeta.storagePath || ''
          ).trim();
          const mediaUrl = storagePath
            ? `/api/media/stream?path=${encodeURIComponent(storagePath)}`
            : String(row.media_url || mediaMeta.media_url || mediaMeta.mediaUrl || '').trim();
          const createdAt = String(row.created_at || new Date().toISOString());
          const d = new Date(createdAt);
          const timeStr = Number.isNaN(d.getTime())
            ? getNowTimeStr()
            : d.toLocaleTimeString('uz-UZ', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
                timeZone: 'Asia/Tashkent',
              });
          const rawText = String(row.message_text ?? row.body_text ?? row.content ?? '');
          const mediaName = String(
            row.media_name || mediaMeta.media_name || mediaMeta.docName || mediaMeta.photoTitle || mediaMeta.videoTitle || ''
          ).trim();
          const mediaSize = String(
            row.media_size_label || mediaMeta.media_size_label || mediaMeta.docSize || ''
          ).trim();
          const voiceDur = String(
            row.voice_duration_str || mediaMeta.voice_duration_str || mediaMeta.voiceDur || '0:05'
          );
          const voicePeaks = Array.isArray(mediaMeta.voicePeaks)
            ? mediaMeta.voicePeaks
            : Array.isArray(row.voice_peaks)
              ? row.voice_peaks
              : undefined;

          rawMsg = {
            id: String(row.message_id || row.id || ''),
            clientMsgId: row.client_msg_id || mediaMeta.clientMsgId || undefined,
            sender: senderInfo?.name || (rowSenderUuid === myUuid ? curTeacher.name || 'Ustoz' : 'Foydalanuvchi'),
            senderId: rowSenderUuid,
            text: rawText,
            time: timeStr,
            createdAt,
            status: row.is_read ? 'read' : 'sent',
            edited: Boolean(row.is_edited || row.edited_at),
            storagePath: storagePath || undefined,
            mediaStoragePath: storagePath || undefined,
            ...(msgType === 'voice'
              ? {
                  isVoice: true,
                  voiceSrc: mediaUrl,
                  voiceDur,
                  ...(voicePeaks ? { voicePeaks } : {}),
                }
              : msgType === 'photo' || msgType === 'image'
                ? { isPhoto: true, photoUrl: mediaUrl, photoTitle: mediaName || 'Rasm', photoRevealed: true }
                : msgType === 'video'
                  ? { isVideo: true, videoUrl: mediaUrl, videoTitle: mediaName || 'Video' }
                  : msgType === 'doc' || msgType === 'file'
                    ? { isDoc: true, docUrl: mediaUrl, docName: mediaName || 'Fayl', docSize: mediaSize }
                    : {}),
          };
        }

        const isMineMsg = Boolean(
          (curTeacher?.uuid && senderUuid && senderUuid === curTeacher.uuid) ||
            (curTeacher?.id && senderCode && senderCode === curTeacher.id) ||
            (!senderUuid && (rawMsg?.mine ?? rawMsg?.me))
        );
        const isSavedSelf = Boolean(
          isDirectEvt &&
            curTeacher?.uuid &&
            senderUuid === curTeacher.uuid &&
            recipientUuid === curTeacher.uuid
        );
        const rawResolvedKey =
          resolvedChatKey ||
          (isSavedSelf
            ? 'saved'
            : isMineMsg
              ? evt.payload?.peerChatKey || recipientCode || recipientUuid || evt.payload?.chatKey || evt.room || rawMsg?.chatKey
              : isDirectEvt
                ? senderCode || evt.payload?.chatKey || senderUuid || evt.room || rawMsg?.chatKey
                : evt.payload?.chatKey || evt.room || rawMsg?.chatKey);
        const cleanRawKey = String(rawResolvedKey || '').trim().replace(/^(group|grp|dm):/i, '');
        const existingKeys = Object.keys(chatHistoryRef.current || {});
        const chatKey =
          existingKeys.find((k) => k.toLowerCase() === cleanRawKey.toLowerCase()) || cleanRawKey;

        if (chatKey && rawMsg) {
          const incoming = {
            ...rawMsg,
            clientMsgId: rawMsg.clientMsgId || evt.payload?.clientMsgId || undefined,
            mine: isMineMsg,
            me: isMineMsg,
            status: rawMsg.status || 'sent',
          };
          // Clear typing indicator for this chat as soon as the message arrives
          if (!isMineMsg) {
            setTypingByChat((prev) => {
              if (!prev[chatKey]) return prev;
              const next = { ...prev };
              delete next[chatKey];
              return next;
            });
          }
          const existingListSnapshot = Array.isArray(chatHistoryRef.current?.[chatKey])
            ? chatHistoryRef.current[chatKey]
            : [];
          const wasBrandNew = !existingListSnapshot.some(
            (m) =>
              (incoming.id && String(m.id) === String(incoming.id)) ||
              (incoming.clientMsgId &&
                (String(m.id) === String(incoming.clientMsgId) ||
                  String(m.clientMsgId || '') === String(incoming.clientMsgId)))
          );
          setChatHistory((prev) => {
            const list = prev[chatKey] || [];
            const existingIdx = list.findIndex(
              (m) =>
                (incoming.id && String(m.id) === String(incoming.id)) ||
                (incoming.clientMsgId &&
                  (String(m.id) === String(incoming.clientMsgId) ||
                    String(m.clientMsgId || '') === String(incoming.clientMsgId)))
            );
            if (existingIdx !== -1) {
              const updated = list.map((m, i) =>
                i === existingIdx
                  ? {
                      ...m,
                      ...incoming,
                      mine: Boolean(m.mine ?? incoming.mine),
                      me: Boolean(m.me ?? incoming.me),
                      status: incoming.status === 'read' || m.status === 'read' ? 'read' : (incoming.status || 'sent'),
                      _retryPayload: undefined,
                      _errorText: undefined,
                    }
                  : m
              );
              // Drop any extra stray duplicate sharing the same server id or clientMsgId
              const seenIds = new Set();
              const deduped = updated.filter((m) => {
                const keyId = String(m.id || m.clientMsgId || '');
                if (!keyId) return true;
                if (seenIds.has(keyId)) return false;
                seenIds.add(keyId);
                return true;
              });
              return { ...prev, [chatKey]: deduped };
            }
            return { ...prev, [chatKey]: [...list, incoming] };
          });
          const previewText =
            incoming.text ||
            (incoming.isVoice
              ? 'Ovozli xabar'
              : incoming.isPhoto
              ? 'Rasm'
              : incoming.isVideo
              ? 'Video'
              : incoming.docName || 'Yangi xabar');
          const isViewingThisChat =
            chatKey === activeChatIdRef.current &&
            typeof document !== 'undefined' &&
            !document.hidden &&
            (window.location.pathname.includes('/messages') ||
              drawerStateRef.current?.type === 'miniChat');

          // Dynamically surface new DM senders in chat list if not yet in staffUsers or students
          if (isDirectEvt && !isMineMsg && chatKey !== 'saved') {
            const knownStudent = (studentsRef.current || []).some(
              (s) => s.id === chatKey || (senderUuid && s.uuid === senderUuid)
            );
            const knownStaff = (staffUsersRef.current || []).some(
              (u) => u.id === chatKey || (senderUuid && u.uuid === senderUuid)
            );
            if (!knownStudent && !knownStaff) {
              setStaffUsers((prev) => {
                if (prev.some((u) => u.id === chatKey || (senderUuid && u.uuid === senderUuid))) {
                  return prev;
                }
                return [
                  {
                    id: senderCode || chatKey,
                    uuid: senderUuid || chatKey,
                    name: incoming.sender || 'Foydalanuvchi',
                    role: 'Foydalanuvchi',
                    roleTag: 'Yangi chat',
                    avatar: '',
                    online: true,
                    lastSeen: 'Hozir onlayn',
                  },
                  ...prev,
                ];
              });
            }
          }

          setChatMeta((prev) => ({
            ...prev,
            [chatKey]: {
              ...(prev[chatKey] || {}),
              lastMessageTime: Date.now(),
              lastText: previewText,
              unreadCount:
                isViewingThisChat || incoming.mine
                  ? 0
                  : (prev[chatKey]?.unreadCount || 0) + (wasBrandNew ? 1 : 0),
            },
          }));

          // Live sound + Browser Notification + visual banner when message arrives from someone else
          if (!isMineMsg && wasBrandNew && !chatMutedMapRef.current?.[chatKey] && !isViewingThisChat) {
            triggerLiveNotifBanner({
              id: `chat-msg-${incoming.id || Date.now()}`,
              title: incoming.sender || 'Yangi xabar',
              text: previewText,
              tag: isDirectEvt ? 'Shaxsiy xabar' : `${chatKey} chat`,
              category: 'chat',
              time: incoming.time || getNowTimeStr(),
            });
          }
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'chat:typing') {
        const p = evt.payload || {};
        const senderUuid = String(p.senderUuid || p.userUuid || '');
        if (teacher.uuid && senderUuid && senderUuid === teacher.uuid) return;
        const isDirectEvt = Boolean(p.isDirect);
        const typingChatKey = isDirectEvt
          ? String(p.senderCode || p.chatKey || p.userId || senderUuid || '')
          : String(p.roomId || p.chatKey || evt.room || '');
        if (!typingChatKey) return;

        const status = String(
          p.status || (p.isRecording ? 'recording_voice' : p.isTyping === false ? 'idle' : 'typing')
        );

        if (typingExpiryTimersRef.current[typingChatKey]) {
          clearTimeout(typingExpiryTimersRef.current[typingChatKey]);
          delete typingExpiryTimersRef.current[typingChatKey];
        }

        if (status === 'idle') {
          setTypingByChat((prev) => {
            if (!prev[typingChatKey]) return prev;
            const next = { ...prev };
            delete next[typingChatKey];
            return next;
          });
        } else {
          setTypingByChat((prev) => ({
            ...prev,
            [typingChatKey]: {
              status,
              userName: p.userName || 'Foydalanuvchi',
              userId: p.userId || senderUuid,
              ts: Date.now(),
            },
          }));
          typingExpiryTimersRef.current[typingChatKey] = setTimeout(() => {
            setTypingByChat((prev) => {
              if (!prev[typingChatKey]) return prev;
              const next = { ...prev };
              delete next[typingChatKey];
              return next;
            });
            delete typingExpiryTimersRef.current[typingChatKey];
          }, 4500);
        }
        return;
      }

      if (evt.type === 'chat:read') {
        const p = evt.payload || {};
        const myUuid = String(teacherRef.current?.uuid || '').trim();
        if (p.readerId && myUuid && String(p.readerId) === myUuid) return;
        const rRow = p.newRow || {};
        const rawKey = String(p.chatKey || evt.room || '').replace(/^(group|grp|dm):/i, '').trim();
        const rowMsgId = String(
          rRow.direct_message_id || rRow.group_message_id || rRow.message_id || ''
        ).trim();
        const readIds = Array.isArray(p.messageIds)
          ? p.messageIds.map((id) => String(id))
          : rowMsgId
            ? [rowMsgId]
            : [];
        if (readIds.length > 0) {
          const idSet = new Set(readIds);
          setChatHistory((prev) => {
            const chatKey =
              Object.keys(prev).find((k) => k.toLowerCase() === rawKey.toLowerCase()) || '';
            if (chatKey && Array.isArray(prev[chatKey])) {
              let changed = false;
              const updated = prev[chatKey].map((m) => {
                if (idSet.has(String(m.id)) && m.status !== 'read') {
                  changed = true;
                  return { ...m, status: 'read' };
                }
                return m;
              });
              return changed ? { ...prev, [chatKey]: updated } : prev;
            }
            let changed = false;
            const nextState = { ...prev };
            for (const [k, list] of Object.entries(prev)) {
              if (!Array.isArray(list)) continue;
              let listChanged = false;
              const updated = list.map((m) => {
                if (idSet.has(String(m.id)) && m.status !== 'read') {
                  listChanged = true;
                  return { ...m, status: 'read' };
                }
                return m;
              });
              if (listChanged) {
                changed = true;
                nextState[k] = updated;
              }
            }
            return changed ? nextState : prev;
          });
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'chat:reaction') {
        const p = evt.payload || {};
        const rRow = p.newRow || p.oldRow || {};
        const msgId = String(
          p.messageId ||
            rRow.direct_message_id ||
            rRow.group_message_id ||
            rRow.message_id ||
            ''
        ).trim();
        const emoji = String(p.emoji || rRow.reaction_value || rRow.emoji || '').trim();
        const action = p.action || (evt.eventType === 'DELETE' ? 'removed' : 'added');
        const authoritativeReactions = Array.isArray(p.reactions) ? p.reactions : null;
        const curTeacher = teacherRef.current || teacher;
        const myUuid = String(curTeacher?.uuid || '').trim();

        const mapIsMineBuckets = (buckets) =>
          (Array.isArray(buckets) ? buckets : []).map((bucket) => ({
            ...bucket,
            users: (Array.isArray(bucket.users) ? bucket.users : []).map((u) => ({
              ...u,
              isMine: Boolean(
                (myUuid && u.id === myUuid) || u.id === 'me'
              ),
            })),
          }));

        if (msgId && (authoritativeReactions || emoji)) {
          let matchedChatKey = p.chatKey || evt.room || '';
          const reactorId = String(p.user?.id || rRow.user_id || 'peer').trim();
          const reactorObj = {
            id: reactorId || 'peer',
            name: p.user?.name || (myUuid && reactorId === myUuid ? curTeacher?.name || 'Ustoz' : 'Foydalanuvchi'),
            avatar: p.user?.avatar || '',
          };

          setChatHistory((prev) => {
            let changed = false;
            const nextState = { ...prev };
            for (const [k, list] of Object.entries(prev)) {
              if (!Array.isArray(list)) continue;
              const targetIdx = list.findIndex((m) => String(m.id) === msgId);
              if (targetIdx === -1) continue;
              matchedChatKey = k;
              changed = true;
              const target = list[targetIdx];

              let nextReactions;
              if (authoritativeReactions) {
                // Server-authoritative list: set directly without toggling (prevents self-echo double-toggle)
                nextReactions = mapIsMineBuckets(authoritativeReactions);
              } else {
                // Idempotent Supabase Realtime INSERT / UPDATE / DELETE application
                const isSelfReactor = Boolean(myUuid && reactorObj.id === myUuid);
                const stripped = (Array.isArray(target.reactions) ? target.reactions : [])
                  .map((b) => ({
                    ...b,
                    users: (Array.isArray(b.users) ? b.users : []).filter(
                      (u) => u.id !== reactorObj.id && !(isSelfReactor && u.id === 'me')
                    ),
                  }))
                  .filter((b) => b.users.length > 0);

                if (action !== 'removed' && evt.eventType !== 'DELETE' && emoji) {
                  const existingBucket = stripped.find((b) => b.emoji === emoji);
                  const entry = {
                    ...reactorObj,
                    isMine: isSelfReactor,
                  };
                  if (existingBucket) {
                    existingBucket.users = [...existingBucket.users, entry];
                  } else {
                    stripped.push({ emoji, count: 1, users: [entry] });
                  }
                }
                nextReactions = stripped.map((b) => ({
                  ...b,
                  count: b.users.length,
                }));
              }

              const updatedList = [...list];
              updatedList[targetIdx] = { ...target, reactions: nextReactions };
              nextState[k] = updatedList;
            }
            return changed ? nextState : prev;
          });

          // Bump chat to top of chat list on new or replaced reaction
          if (matchedChatKey && (action === 'added' || action === 'replaced' || p.added)) {
            setChatMeta((prev) => ({
              ...prev,
              [matchedChatKey]: {
                ...(prev[matchedChatKey] || {}),
                lastMessageTime: Date.now(),
              },
            }));
          }
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'presence:update') {
        const uid = evt.payload?.userId;
        const userUuid = evt.payload?.userUuid;
        const onlineList = Array.isArray(evt.payload?.onlineUserIds) ? evt.payload.onlineUserIds : null;
        if (onlineList) {
          const myUuid = String(teacherRef.current?.uuid || '').trim();
          const myCode = String(teacherRef.current?.id || '').trim();
          const onlineSet = new Set(onlineList);
          if (myUuid) onlineSet.add(myUuid);
          if (myCode) onlineSet.add(myCode);
          onlineUserIdsRef.current = onlineSet;
          setStaffUsers((prev) =>
            prev.map((u) => {
              const isOn = onlineSet.has(u.uuid) || onlineSet.has(u.id);
              return { ...u, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : (u.lastSeen && u.lastSeen !== 'Hozir onlayn' ? u.lastSeen : 'hozirgina onlayn edi') };
            })
          );
          setStudents((prev) =>
            prev.map((s) => {
              const isOn = onlineSet.has(s.uuid) || onlineSet.has(s.id);
              return { ...s, online: isOn, lastSeen: isOn ? 'Hozir onlayn' : (s.lastSeen && s.lastSeen !== 'Hozir onlayn' ? s.lastSeen : 'hozirgina onlayn edi') };
            })
          );
        } else if (uid || userUuid) {
          const isOnline = Boolean(evt.payload?.isOnline ?? evt.payload?.online);
          const nextSet = new Set(onlineUserIdsRef.current);
          if (isOnline) {
            if (uid) nextSet.add(uid);
            if (userUuid) nextSet.add(userUuid);
          } else {
            if (uid) nextSet.delete(uid);
            if (userUuid) nextSet.delete(userUuid);
          }
          onlineUserIdsRef.current = nextSet;
          const lastSeen = isOnline ? 'Hozir onlayn' : 'hozirgina onlayn edi';
          setStaffUsers((prev) =>
            prev.map((u) =>
              u.id === uid || u.uuid === uid || (userUuid && u.uuid === userUuid)
                ? { ...u, online: isOnline, lastSeen }
                : u
            )
          );
          setStudents((prev) =>
            prev.map((s) =>
              s.id === uid || s.uuid === uid || (userUuid && s.uuid === userUuid)
                ? { ...s, online: isOnline, lastSeen }
                : s
            )
          );
        }
        return;
      }

      if (evt.type === 'chat:edited' || evt.type === 'chat:message_updated') {
        const uRow = evt.payload?.newRow || {};
        const msgId = String(evt.payload?.messageId || uRow.message_id || uRow.id || '').trim();
        const isSoftDeleted = Boolean(uRow.is_deleted === true || evt.payload?.isDeleted === true);
        if (msgId && isSoftDeleted) {
          setChatHistory((prev) => {
            let changed = false;
            const nextState = { ...prev };
            for (const [k, list] of Object.entries(prev)) {
              if (!Array.isArray(list)) continue;
              const filtered = list.filter((m) => String(m.id) !== msgId);
              if (filtered.length !== list.length) {
                changed = true;
                nextState[k] = filtered;
              }
            }
            return changed ? nextState : prev;
          });
          return;
        }
        const newText =
          typeof evt.payload?.text === 'string'
            ? evt.payload.text
            : typeof uRow.message_text === 'string'
              ? uRow.message_text
              : typeof uRow.body_text === 'string'
                ? uRow.body_text
                : typeof uRow.content === 'string'
                  ? uRow.content
                  : undefined;
        const editedAt = evt.payload?.editedAt || uRow.edited_at || new Date().toISOString();
        if (msgId && typeof newText === 'string') {
          setChatHistory((prev) => {
            let changed = false;
            const nextState = { ...prev };
            for (const [k, list] of Object.entries(prev)) {
              if (!Array.isArray(list)) continue;
              const hasTarget = list.some((m) => String(m.id) === msgId);
              if (!hasTarget) continue;
              changed = true;
              nextState[k] = list.map((m) =>
                String(m.id) === msgId
                  ? {
                      ...m,
                      text: newText,
                      edited: true,
                      editedAt,
                    }
                  : m
              );
            }
            return changed ? nextState : prev;
          });
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'chat:deleted' || evt.type === 'chat:message_deleted') {
        const msgId = String(
          evt.payload?.messageId || evt.payload?.oldRow?.message_id || evt.payload?.oldRow?.id || ''
        ).trim();
        if (msgId) {
          setChatHistory((prev) => {
            let changed = false;
            const nextState = { ...prev };
            for (const [k, list] of Object.entries(prev)) {
              if (!Array.isArray(list)) continue;
              const filtered = list.filter((m) => String(m.id) !== msgId);
              if (filtered.length !== list.length) {
                changed = true;
                nextState[k] = filtered;
              }
            }
            return changed ? nextState : prev;
          });
        } else {
          scheduleSilentSync();
        }
        return;
      }

      if (evt.type === 'platform:sync') {
        scheduleSilentSync();
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [isAuthenticated, accessToken, activeChatId, scheduleSilentSync, showToast, triggerLiveNotifBanner]);

  // Adaptive active-chat delta sync (3.5s fallback, slows to 15s when both WS + Supabase Realtime are healthy)
  // Synchronizes messages, edits, deletions, and authoritative reactions
  useEffect(() => {
    if (!isAuthenticated || !accessToken || !activeChatId) return;
    let cancelled = false;
    let timerId = null;

    const getPollIntervalMs = () =>
      realtimeStatusRef.current.wsConnected && realtimeStatusRef.current.supabaseRealtimeConnected
        ? 15000
        : 3500;

    const reactionsEqual = (a, b) => {
      const aa = Array.isArray(a) ? a : [];
      const bb = Array.isArray(b) ? b : [];
      if (aa.length !== bb.length) return false;
      for (let i = 0; i < aa.length; i += 1) {
        if (aa[i]?.emoji !== bb[i]?.emoji || aa[i]?.count !== bb[i]?.count) return false;
        const au = Array.isArray(aa[i]?.users) ? aa[i].users : [];
        const bu = Array.isArray(bb[i]?.users) ? bb[i].users : [];
        if (au.length !== bu.length) return false;
        for (let j = 0; j < au.length; j += 1) {
          if (au[j]?.id !== bu[j]?.id || Boolean(au[j]?.isMine) !== Boolean(bu[j]?.isMine)) {
            return false;
          }
        }
      }
      return true;
    };

    const syncActiveChatDelta = async () => {
      if (cancelled) return;
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
        const onChatView =
          typeof window !== 'undefined' &&
          (window.location.pathname.includes('/messages') ||
            drawerStateRef.current?.type === 'miniChat');
        if (!onChatView) return;

        const res = await teacherFetch(
          `/api/chat/${encodeURIComponent(activeChatId)}/messages?limit=50`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        const rows = Array.isArray(data?.messages) ? data.messages : null;
        if (!rows) return;

        setChatHistory((prev) => {
          const existing = Array.isArray(prev[activeChatId]) ? prev[activeChatId] : [];
          let changed = false;
          const incomingIds = new Set(rows.map((r) => String(r.id || '')).filter(Boolean));
          let minIncomingMs = Infinity;
          for (const r of rows) {
            const ts = Date.parse(String(r.createdAt || ''));
            if (Number.isFinite(ts) && ts < minIncomingMs) minIncomingMs = ts;
          }

          // Prune server-deleted messages within the authoritative 50-message window
          const merged = [];
          for (const m of existing) {
            const idStr = String(m.id || '');
            const isLocalOnly =
              idStr.startsWith('tmp-') ||
              idStr.startsWith('ai-') ||
              m.status === 'sending' ||
              m.status === 'failed' ||
              Boolean(m.isOptimistic);
            if (!isLocalOnly && idStr && !incomingIds.has(idStr)) {
              const mTs = Date.parse(String(m.createdAt || ''));
              const isVeryFresh = Number.isFinite(mTs) && Date.now() - mTs < 15000;
              const withinWindow =
                !isVeryFresh &&
                (rows.length < 50 ||
                  (Number.isFinite(mTs) && Number.isFinite(minIncomingMs) && mTs >= minIncomingMs));
              if (withinWindow) {
                changed = true;
                continue;
              }
            }
            merged.push(m);
          }

          for (const incoming of rows) {
            const idx = merged.findIndex(
              (m) =>
                (incoming.id && String(m.id) === String(incoming.id)) ||
                (incoming.clientMsgId &&
                  (m.id === incoming.clientMsgId || m.clientMsgId === incoming.clientMsgId))
            );
            if (idx === -1) {
              merged.push(incoming);
              changed = true;
            } else if (
              merged[idx].text !== incoming.text ||
              merged[idx].status !== incoming.status ||
              Boolean(merged[idx].edited) !== Boolean(incoming.edited) ||
              !reactionsEqual(merged[idx].reactions, incoming.reactions)
            ) {
              merged[idx] = { ...merged[idx], ...incoming };
              changed = true;
            }
          }
          return changed ? { ...prev, [activeChatId]: merged } : prev;
        });
      } catch {
        // non-blocking delta sync
      } finally {
        if (!cancelled) {
          timerId = setTimeout(syncActiveChatDelta, getPollIntervalMs());
        }
      }
    };

    void syncActiveChatDelta();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isAuthenticated, accessToken, activeChatId, teacherFetch]);

  const formatMoney = useCallback(
    (num) => translateUiText(baseFormatMoney(num, privacyMode), appLanguage),
    [privacyMode, appLanguage]
  );

  const formatSharePct = useCallback(
    (pct) => {
      if (privacyMode) return '••%';
      const resolved = pct !== undefined ? pct : teacher.sharePct;
      if (resolved === null || resolved === undefined || resolved === '' || !Number.isFinite(Number(resolved))) {
        return translateUiText('Qabulxona belgilaydi', appLanguage);
      }
      return `${Number(resolved)}%`;
    },
    [privacyMode, teacher.sharePct, appLanguage]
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
      const isInReception =
        typeof window !== 'undefined' && window.location.pathname.startsWith('/reception');
      navigate(isInReception ? '/reception/messages' : '/app/messages');
    },
    [navigate, rawGroups, staffUsers]
  );

  // Group & Curriculum Unit actions — syncs active group's real currentUnit across Home, Journal & Darslarim
  const stepActiveGroupUnit = useCallback(
    async (delta) => {
      setMergedUnitsText('');
      const targetGroup = rawGroups.find((g) => g.id === activeGroupId) || rawGroups[0] || null;
      if (!targetGroup) {
        setUnitIndex((prev) => {
          const len = Math.max(curriculumUnits.length, 1);
          return (prev + delta + len) % len;
        });
        return;
      }
      const curU = Math.max(
        1,
        Number(targetGroup.currentUnit || parseUnitNumberFromCode(targetGroup.unitCode) || 1)
      );
      const maxU = Math.max(curU, Number(targetGroup.totalUnits || 24), 1);
      const nextU = Math.max(1, Math.min(maxU, curU + delta));
      if (nextU === curU) return;

      const nextCode = `Unit ${nextU}`;
      setRawGroups((prev) =>
        prev.map((g) =>
          g.id === targetGroup.id ? { ...g, currentUnit: nextU, unitCode: nextCode } : g
        )
      );
      syncGroupUnitProgressToContext(targetGroup.id, {
        current_unit: nextU,
        merged_units: [],
      });
      setUnitIndex(Math.max(0, nextU - 1));
      try {
        const [savedProg] = await Promise.all([
          saveGroupUnitProgress(targetGroup.id, {
            currentUnit: nextU,
            mergedUnits: [],
          }),
          teacherFetch(`/api/groups/${encodeURIComponent(targetGroup.id)}/curriculum`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              unitCode: nextCode,
              currentUnit: nextU,
              mergedUnitCodes: [],
              mergedUnits: [],
              totalUnits: maxU,
            }),
          }).catch(() => null),
        ]);
        if (savedProg && Number(savedProg.current_unit) > 0) {
          syncGroupUnitProgressToContext(targetGroup.id, savedProg);
        }
      } catch {
        // Optimistic state remains intact
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('bis:curriculum-synced', {
            detail: { groupId: targetGroup.id, currentUnit: nextU },
          })
        );
      }
    },
    [activeGroupId, curriculumUnits.length, rawGroups, syncGroupUnitProgressToContext]
  );

  const prevUnit = useCallback(() => {
    void stepActiveGroupUnit(-1);
  }, [stepActiveGroupUnit]);

  const nextUnit = useCallback(() => {
    void stepActiveGroupUnit(1);
  }, [stepActiveGroupUnit]);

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
          const errMsg = humanizeApiError(
            d?.error || d?.message,
            "Guruh yaratib bo'lmadi, qayta urinib ko'ring"
          );
          showToast(errMsg, 'error');
          return { ok: false, error: errMsg, group: null };
        }
        if (d?.pendingApproval === true) {
          showToast(
            d?.message || "Yangi guruh so'rovi Receptionga yuborildi. Tasdiqlanib, o'quvchilar to'lgach ishga tushiriladi.",
            'success'
          );
          return { ok: true, pendingApproval: true, group: d?.group || null, message: d?.message || '' };
        }
        if (d?.state) {
          applyBackendState(d.state);
        } else if (d?.group) {
          setRawGroups((prev) => {
            const list = Array.isArray(prev) ? prev : [];
            const exists = list.some((g) => g.id === d.group.id || (d.group.uuid && g.uuid === d.group.uuid));
            return exists
              ? list.map((g) => (g.id === d.group.id ? { ...g, ...d.group } : g))
              : [...list, d.group];
          });
        }
        return { ok: true, pendingApproval: false, group: d?.group || null };
      } catch {
        const errMsg = "Saqlanmadi, internetni tekshirib qayta urinib ko'ring";
        showToast(errMsg, 'error');
        return { ok: false, error: errMsg, group: null };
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
          showToast(humanizeApiError(d?.error || d?.message, "Guruh yangilanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${groupId} guruhi saqlandi`, 'success');
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Jadval va mavzu saqlanmadi, qayta urinib ko'ring"), 'error');
          return { ok: false, error: d?.error || d?.message };
        }
        if (d?.state) applyBackendState(d.state);
        const rawUnitVal = payload?.currentUnit ?? payload?.unitCode;
        if (rawUnitVal !== undefined && rawUnitVal !== null) {
          const parsedUnitNum = parseUnitNumberFromCode(rawUnitVal) || 1;
          try {
            const savedProg = await saveGroupUnitProgress(groupId, {
              currentUnit: parsedUnitNum,
              mergedUnits: Array.isArray(payload?.mergedUnits) ? payload.mergedUnits : [],
              ...(payload?.totalUnits ? { totalUnits: Number(payload.totalUnits) } : {}),
            });
            if (savedProg) {
              syncGroupUnitProgressToContext(groupId, savedProg);
            }
          } catch {
            // Non-blocking fallback
          }
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('bis:curriculum-synced', { detail: { groupId, payload } })
          );
        }
        showToast(d?.message || 'Dars jadvali va mavzu saqlandi', 'success');
        return { ok: true, state: d?.state };
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return { ok: false, error: "Saqlanmadi, qayta urinib ko'ring" };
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
          showToast(humanizeApiError(d?.error || d?.message, "Saqlanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Guruh o'chirilmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${groupId} guruhi o'chirildi`, 'success');
        return true;
      } catch {
        setRawGroups(prevGroups);
        showToast("O'chirilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  const buildLocalLessonSummary = useCallback(
    (groupObj, nextUnitNum = null) => {
      const gid = groupObj?.id;
      const enrichedGroup = groups.find((g) => g.id === gid) || groupObj;
      const gStudents = Array.isArray(students) ? students.filter((s) => s.group === gid) : [];
      const presentCount = gStudents.filter((s) => s.att === 'present' || s.att === 'late').length;
      const absentCount = gStudents.filter((s) => s.att === 'absent').length;
      const unmarkedCount = gStudents.filter((s) => !s.att || s.att === 'unmarked').length;
      const hwNotDoneCount = gStudents.filter((s) => !s.hwDone).length;
      const rawCurU = Math.max(
        1,
        Number(
          enrichedGroup?.currentUnit ||
            enrichedGroup?.currentUnitNumber ||
            parseUnitNumberFromCode(enrichedGroup?.unitCode) ||
            1
        )
      );
      const parsedNext = Number(nextUnitNum);
      const nextU = Number.isFinite(parsedNext) && parsedNext >= 1 ? Math.floor(parsedNext) : rawCurU + 1;
      // Guarantee completed unit & next unit NEVER contradict (e.g. never "O'tilgan: Unit 14 · Keyingi: Unit 5")
      const curU = Number.isFinite(parsedNext) && parsedNext > 1 && rawCurU >= nextU
        ? Math.max(1, nextU - 1)
        : rawCurU;
      const unitSnippet =
        nextU > curU
          ? `O'tilgan: Unit ${curU} · Keyingi: Unit ${nextU}`
          : `Unit ${curU} yakunlandi`;
      const summaryLine =
        gStudents.length > 0
          ? `Keldi: ${presentCount} · Kelmadi: ${absentCount + unmarkedCount} · Vazifasiz: ${hwNotDoneCount} · ${unitSnippet}`
          : unitSnippet;
      return {
        presentCount,
        absentCount,
        unmarkedCount,
        hwNotDoneCount,
        currentUnit: curU,
        nextUnit: nextU,
        summaryLine,
      };
    },
    [groups, students]
  );

  // Sync canonical active live lesson session from backend on login/boot so timer survives app restarts
  useEffect(() => {
    if (!isAuthenticated || !accessToken || !isTeacherWorkspaceRole) return undefined;
    let active = true;
    const hydrateLiveSession = async () => {
      try {
        const res = await fetchActiveLiveLesson();
        if (!active) return;
        const sess = res?.session;
        if (sess && sess.status === 'live' && sess.endsAt) {
          persistActiveLiveSession(sess);
        } else if (res && res.ok !== false && !sess) {
          // Only clear local session if no group is marked live in state
          const hasAnyLiveGroup = rawGroups.some((g) => g?.isLive);
          if (!hasAnyLiveGroup) {
            persistActiveLiveSession(null);
          }
        }
      } catch {
        // keep cached local session if offline
      }
    };
    void hydrateLiveSession();
    const onSync = () => {
      void hydrateLiveSession();
    };
    window.addEventListener('bis:live-lesson-changed', onSync);
    return () => {
      active = false;
      window.removeEventListener('bis:live-lesson-changed', onSync);
    };
  }, [isAuthenticated, accessToken, isTeacherWorkspaceRole, persistActiveLiveSession, rawGroups.length]);

  const toggleGroupLiveMode = useCallback(
    async (groupId, opts = {}) => {
      const targetGroup = rawGroups.find((g) => g.id === groupId);
      if (!targetGroup) return false;
      const eligibility = evaluateLessonStartEligibility(targetGroup, new Date());
      if (!eligibility.allowed && !targetGroup.isLive) {
        showToast(eligibility.message, 'warning');
        return false;
      }

      const nextLive = typeof opts?.forceLive === 'boolean' ? opts.forceLive : !targetGroup.isLive;
      const unmarkedBeforeClose = !nextLive
        ? getUnmarkedAttendanceReminder(students, groupId)
        : null;

      setRawGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, isLive: nextLive } : g))
      );

      // Optimistically start/clear canonical countdown session immediately (0ms sync across Home & Journal!)
      const durationMin =
        targetGroup.sched === 'daily' ||
        String(targetGroup.daysUz || '').toLowerCase().includes('har kun')
          ? 60
          : 90;
      const prevSession = activeLiveSession;
      if (nextLive) {
        const nowIso = new Date().toISOString();
        const endsAtIso = new Date(Date.now() + durationMin * 60 * 1000).toISOString();
        persistActiveLiveSession({
          id: `local-${groupId}-${Date.now()}`,
          groupId: targetGroup.id,
          groupName: targetGroup.name,
          durationMinutes: durationMin,
          startedAt: nowIso,
          endsAt: endsAtIso,
          status: 'live',
        });
      } else {
        persistActiveLiveSession(null);
      }

      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/toggle-live`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            live: nextLive,
            endedEarly: !nextLive && liveRemainingSec > 60,
            advanceToNextUnit: !nextLive,
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setRawGroups((prev) =>
            prev.map((g) => (g.id === groupId ? { ...g, isLive: targetGroup.isLive } : g))
          );
          persistActiveLiveSession(prevSession);
          showToast(
            humanizeApiError(d?.error || d?.message, "Dars holatini o'zgartirib bo'lmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);

        if (nextLive && d?.liveSession?.endsAt) {
          persistActiveLiveSession(d.liveSession);
        } else if (!nextLive) {
          persistActiveLiveSession(null);
        }

        const syncedNow = new Date(Date.now() + serverTimeOffsetMsRef.current);
        const slotKey = getCurrentGroupSlotKey(targetGroup, syncedNow);
        if (slotKey) {
          if (nextLive) {
            autoStartedSlotsRef.current.add(slotKey);
            persistTodaySlotSet('bis_auto_started_slots_v1', autoStartedSlotsRef);
          } else {
            manuallyEndedSlotsRef.current.add(slotKey);
            persistTodaySlotSet('bis_manually_ended_slots_v1', manuallyEndedSlotsRef);
          }
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bis:live-lesson-changed'));
        }

        if (nextLive) {
          // Manual "Darsni boshlash" NEVER triggers a teacher notification banner or OS push alert.
          showToast(
            d?.message || `${targetGroup.name}: Dars boshlandi`,
            'success'
          );
        } else {
          const summary = buildLocalLessonSummary(targetGroup, d?.nextUnit);
          triggerLiveNotifBanner({
            title: `Dars yakunlandi: ${targetGroup.name}`,
            text: summary.summaryLine,
          });
          const reminderText =
            d?.unmarkedSummary?.reminderText || unmarkedBeforeClose?.reminderText || '';
          showToast(
            reminderText
              ? `${targetGroup.name} darsi yakunlandi · ${summary.summaryLine}`
              : `${targetGroup.name} darsi yakunlandi · ${summary.summaryLine}`,
            reminderText ? 'warning' : 'success'
          );
        }
        return true;
      } catch {
        setRawGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, isLive: targetGroup.isLive } : g))
        );
        persistActiveLiveSession(prevSession);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [
      rawGroups,
      students,
      activeLiveSession,
      liveRemainingSec,
      persistActiveLiveSession,
      buildLocalLessonSummary,
      triggerLiveNotifBanner,
      showToast,
      applyBackendState,
      teacherFetch,
    ]
  );

  // Single persistent 1-second timer in PlatformContext: NEVER resets on route switches and auto-finishes at 00:00:00
  useEffect(() => {
    if (!activeLiveSession || activeLiveSession.status !== 'live' || !activeLiveSession.endsAt) {
      setLiveRemainingSec(0);
      return undefined;
    }

    const tick = () => {
      const endMs = Date.parse(activeLiveSession.endsAt);
      if (!Number.isFinite(endMs)) return;
      const rem = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
      setLiveRemainingSec(rem);
      if (rem <= 0 && !autoFinishedLiveIdsRef.current.has(activeLiveSession.id)) {
        autoFinishedLiveIdsRef.current.add(activeLiveSession.id);
        const sess = activeLiveSession;
        const targetGroup =
          rawGroups.find(
            (g) =>
              g.id === sess.groupId ||
              String(g.name || '').toLowerCase() === String(sess.groupName || '').toLowerCase()
          ) || null;
        persistActiveLiveSession(null);
        if (targetGroup) {
          setRawGroups((prev) =>
            prev.map((g) => (g.id === targetGroup.id ? { ...g, isLive: false } : g))
          );
          if (sess.id && !String(sess.id).startsWith('local-')) {
            finishLiveLessonSession(sess.id, {
              endedEarly: false,
              advanceToNextUnit: true,
            })
              .then((res) => {
                const summary = buildLocalLessonSummary(targetGroup, res?.nextUnit);
                triggerLiveNotifBanner({
                  title: `Dars tugatildi: ${targetGroup.name}`,
                  text: summary.summaryLine,
                });
                showToast(`Dars tugatildi: ${targetGroup.name} · ${summary.summaryLine}`, 'success');
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('bis:live-lesson-changed'));
                }
              })
              .catch(() => {});
          } else {
            const summary = buildLocalLessonSummary(targetGroup);
            triggerLiveNotifBanner({
              title: `Dars tugatildi: ${targetGroup.name}`,
              text: summary.summaryLine,
            });
            showToast(`Dars tugatildi: ${targetGroup.name} · ${summary.summaryLine}`, 'success');
          }
        }
      }
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [
    activeLiveSession,
    rawGroups,
    persistActiveLiveSession,
    buildLocalLessonSummary,
    triggerLiveNotifBanner,
    showToast,
  ]);

  const formattedLiveCountdown = (() => {
    const safe = Math.max(0, Math.floor(Number(liveRemainingSec) || 0));
    if (safe <= 0) return '';
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  })();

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
          showToast(humanizeApiError(d?.error || d?.message, "Dars yopilmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        const syncedNow = new Date(Date.now() + serverTimeOffsetMsRef.current);
        const slotKey = getCurrentGroupSlotKey(targetGroup, syncedNow);
        if (slotKey) {
          manuallyEndedSlotsRef.current.add(slotKey);
          persistTodaySlotSet('bis_manually_ended_slots_v1', manuallyEndedSlotsRef);
        }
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
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [rawGroups, teacherFetch, applyBackendState, showToast]
  );

  // Automatic scheduled lesson starter: if the teacher doesn't manually press Start,
  // start the class automatically when Asia/Tashkent scheduled time arrives and notify the teacher.
  useEffect(() => {
    if (!isAuthenticated || !accessToken || isPlatformLoading || rawGroups.length === 0) return;
    let cancelled = false;

    const checkAndAutoStartDueLessons = async () => {
      const syncedNow = new Date(Date.now() + serverTimeOffsetMsRef.current);
      const dueEntries = findGroupsDueForAutoStart(
        rawGroups,
        syncedNow,
        autoStartedSlotsRef.current,
        manuallyEndedSlotsRef.current
      );
      if (dueEntries.length === 0) return;

      for (const entry of dueEntries) {
        if (cancelled) return;
        const gid = entry.group.id;
        if (!gid || autoStartInFlightRef.current.has(gid)) continue;

        autoStartInFlightRef.current.add(gid);
        autoStartedSlotsRef.current.add(entry.slotKey);
        persistTodaySlotSet('bis_auto_started_slots_v1', autoStartedSlotsRef);

        try {
          const res = await teacherFetch(`/api/groups/${encodeURIComponent(gid)}/toggle-live`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ live: true, autoStarted: true, trigger: 'auto' }),
          });
          const d = await res.json().catch(() => ({}));
          if (cancelled) return;

          if (!res.ok || d?.ok === false) {
            autoStartedSlotsRef.current.delete(entry.slotKey);
            persistTodaySlotSet('bis_auto_started_slots_v1', autoStartedSlotsRef);
            if (!autoStartFailedNotifiedRef.current.has(entry.slotKey)) {
              autoStartFailedNotifiedRef.current.add(entry.slotKey);
              const gName = entry.group.name || gid;
              showToast(
                `${gName}: ${humanizeApiError(d?.error || d?.message, "Darsni avtomatik boshlab bo'lmadi")}`,
                'error'
              );
            }
            continue;
          }

          autoStartFailedNotifiedRef.current.delete(entry.slotKey);
          const gName = entry.group.name || gid;
          const room = entry.group.room || '1-xona';
          if (d?.state) {
            applyBackendState(d.state);
          } else {
            setRawGroups((prev) =>
              prev.map((g) => (g.id === gid ? { ...g, isLive: true } : g))
            );
          }

          if (d?.liveSession?.endsAt) {
            persistActiveLiveSession(d.liveSession);
          } else {
            const durMin = entry.group.sched === 'daily' ? 60 : 90;
            persistActiveLiveSession({
              id: `auto-${gid}-${Date.now()}`,
              groupId: gid,
              groupName: gName,
              durationMinutes: durMin,
              startedAt: new Date().toISOString(),
              endsAt: new Date(Date.now() + durMin * 60 * 1000).toISOString(),
              status: 'live',
            });
          }
          setActiveGroupId(gid);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('bis:live-lesson-changed'));
          }

          if (!d?.alreadyLive) {
            // Silent sync without notification banner spam
          }
        } catch (err) {
          autoStartedSlotsRef.current.delete(entry.slotKey);
          persistTodaySlotSet('bis_auto_started_slots_v1', autoStartedSlotsRef);
          if (!autoStartFailedNotifiedRef.current.has(entry.slotKey)) {
            autoStartFailedNotifiedRef.current.add(entry.slotKey);
            const gName = entry.group.name || gid;
            showToast(
              `${gName}: ${humanizeApiError(err?.message, "Darsni avtomatik boshlab bo'lmadi")}`,
              'error'
            );
          }
        } finally {
          autoStartInFlightRef.current.delete(gid);
        }
      }
    };

    checkAndAutoStartDueLessons();
    const intervalId = setInterval(checkAndAutoStartDueLessons, 15000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    isAuthenticated,
    accessToken,
    isPlatformLoading,
    rawGroups,
    teacherFetch,
    applyBackendState,
    triggerLiveNotifBanner,
    showToast,
  ]);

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
          showToast(humanizeApiError(d?.error || d?.message, "O'quvchi qo'shilmadi, qayta urinib ko'ring"), 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${d?.student?.name || "Yangi o'quvchi"} saqlandi`, 'success');
        return d?.student || null;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "O'quvchi yangilanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "O'quvchi ma'lumotlari saqlandi", 'success');
        return true;
      } catch {
        setStudents(prevStudents);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "To'lov saqlanmadi, qayta urinib ko'ring"), 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${target?.name || "O'quvchi"} to'lovi saqlandi`, 'success');
        return d?.student || null;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          lessonDate: options?.lessonDate || options?.date || undefined,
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
            showToast(humanizeApiError(d?.error || d?.message, "Davomat saqlanmadi, qayta urinib ko'ring"), 'error');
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
          const baseMsg = `${targetStudent?.name || "O'quvchi"}: davomat «${attLabels[att] || att}» saqlandi`;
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
          showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
            showToast(humanizeApiError(d?.error || d?.message, "Yo'qlama saqlanmadi, qayta urinib ko'ring"), 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(d?.message || `${groupId}: barcha o'quvchilar «Keldi» deb saqlandi`, 'success');
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
            showToast(humanizeApiError(d?.error || d?.message, "Baho saqlanmadi, qayta urinib ko'ring"), 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(
            act === 5
              ? `${target?.name || "O'quvchi"}: 5 baho va +5 tanga saqlandi`
              : `${target?.name || "O'quvchi"}: faollik ${act} baho saqlandi`,
            'success'
          );
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Ballar saqlanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Natijalar saqlandi', 'success');
        return true;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
            showToast(humanizeApiError(d?.error || d?.message, "Tanga qo'shilmadi, qayta urinib ko'ring"), 'error');
            return;
          }
          if (d?.state) applyBackendState(d.state);
          showToast(
            d?.message || `${target?.name || "O'quvchi"}ga +${delta} tanga qo'shildi`,
            'success'
          );
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(data?.error || data?.message, "Kontakt saqlanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (data?.state) applyBackendState(data.state);
        showToast(
          `${updatedFields.name || target?.name || "O'quvchi"} ma'lumotlari saqlandi`,
          'success'
        );
        return true;
      } catch {
        setStudents(prevStudents);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(data?.error || data?.message, "Xabar yuborilmadi, qayta urinib ko'ring"), 'error');
          return null;
        }
        if (data?.state) applyBackendState(data.state);
        if (openPreviewModal) {
          setModalState({ type: 'receptionGate', payload: { alert: alertObj } });
        }
        showToast(
          `Qabulxonaga yuborildi: ${student.name}`,
          'success'
        );
        return alertObj;
      } catch {
        showToast("Yuborilmadi, qayta urinib ko'ring", 'error');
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
        showToast(humanizeApiError(data?.error || data?.message, "Ro'yxat yuborilmadi, qayta urinib ko'ring"), 'error');
        return;
      }
      if (data?.state) applyBackendState(data.state);
      showToast(
        `Barcha ${debtors.length} nafar qarzdor Qabulxonaga yuborildi`,
        'success'
      );
    } catch {
      showToast("Yuborilmadi, qayta urinib ko'ring", 'error');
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
            showToast(humanizeApiError(d?.error || d?.message, "O'quvchi o'chirilmadi, qayta urinib ko'ring"), 'error');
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
                  showToast(humanizeApiError(d2?.error || d2?.message, "Qayta tiklab bo'lmadi, qayta urinib ko'ring"), 'error');
                  return;
                }
                if (d2?.state) applyBackendState(d2.state);
                showToast(`${removed.name} guruhga qayta tiklandi`, 'success');
              })
              .catch(() => {
                showToast("Qayta tiklab bo'lmadi, qayta urinib ko'ring", 'error');
              });
          });
        })
        .catch(() => {
          setStudents(prevStudents);
          showToast("O'chirilmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Holat saqlanmadi, qayta urinib ko'ring"), 'error');
          return;
        }
        if (d?.state) applyBackendState(d.state);
        if (flagType === 'xavf') {
          showToast(
            nextVal
              ? `${target.name} «Xavf» guruhiga belgilandi`
              : `${target.name} «Xavf» ro'yxatidan chiqarildi`,
            'success'
          );
        } else {
          showToast(
            nextVal
              ? `${target.name} «Nazorat» ostiga olindi`
              : `${target.name} nazoratdan chiqarildi`,
            'success'
          );
        }
      } catch {
        setStudents(prevStudents);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "So'rov saqlanmadi, qayta urinib ko'ring"), 'error');
          return null;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || `${target.name} Support ustozga biriktirildi`, 'success');
        return d?.ticket || localTicket;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Holat yangilanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast('Support holati saqlandi', 'success');
        return true;
      } catch {
        setSupportDispatchQueue(prevQueue);
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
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
    async (patch, opts = {}) => {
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
            showToast(
              humanizeApiError(avData?.error || avData?.message, "Rasm yuklanmadi, qayta urinib ko'ring"),
              'error'
            );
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
          showToast(
            humanizeApiError(d?.error || d?.message, "Ma'lumotlar saqlanmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        if (finalPatch.name && supabase?.auth?.updateUser) {
          supabase.auth
            .updateUser({ data: { full_name: String(finalPatch.name).trim() } })
            .catch(() => {});
        }
        if (
          finalPatch.name !== undefined ||
          finalPatch.phone !== undefined ||
          finalPatch.telegram !== undefined ||
          finalPatch.avatar !== undefined ||
          finalPatch.uiThemeMode !== undefined ||
          finalPatch.uiLanguage !== undefined
        ) {
          updateProfile({
            ...(finalPatch.name !== undefined ? { name: finalPatch.name } : {}),
            ...(finalPatch.phone !== undefined ? { phone: finalPatch.phone } : {}),
            ...(finalPatch.telegram !== undefined ? { telegram: finalPatch.telegram } : {}),
            ...(finalPatch.avatar !== undefined ? { avatar: finalPatch.avatar } : {}),
            ...(finalPatch.uiThemeMode !== undefined ? { uiThemeMode: finalPatch.uiThemeMode } : {}),
            ...(finalPatch.uiLanguage !== undefined ? { uiLanguage: finalPatch.uiLanguage } : {}),
          });
        }
        if (!opts?.silent) {
          showToast(d?.message || "Ma'lumotlar saqlandi", 'success');
        }
        return true;
      } catch {
        setTeacher(prevTeacher);
        showToast("Saqlanmadi, internetni tekshirib qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacher, updateProfile, showToast, applyBackendState, teacherFetch, user?.id]
  );

  const updateAppLanguage = useCallback(
    (lang) => {
      const next = normalizeLang(lang);
      setAppLanguage(next);
      try {
        localStorage.setItem('bis_app_lang', next);
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: next } }));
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
    async (cardNumber, cardLabel = '', setAsPrimary = false) => {
      try {
        const res = await teacherFetch('/api/teacher/cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cardNumber, cardLabel, setAsPrimary }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(
            humanizeApiError(d?.error || d?.message, "Karta qo'shilmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "Karta muvaffaqiyatli qo'shildi", 'success');
        return true;
      } catch {
        showToast("Karta qo'shilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const setPrimaryCard = useCallback(
    async (cardId, fallbackCardNumber) => {
      try {
        if (!cardId || cardId === 'primary-user-card') {
          if (fallbackCardNumber) {
            return await saveTeacherProfile({ cardNumber: fallbackCardNumber });
          }
          return true;
        }
        const res = await teacherFetch(`/api/teacher/cards/${encodeURIComponent(cardId)}/primary`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(
            humanizeApiError(d?.error || d?.message, "Asosiy karta o'zgartirilmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Asosiy karta yangilandi', 'success');
        return true;
      } catch {
        showToast("Asosiy karta o'zgartirilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast, saveTeacherProfile]
  );

  const deleteExtraCard = useCallback(
    async (cardId) => {
      try {
        const res = await teacherFetch(`/api/teacher/cards/${encodeURIComponent(cardId)}`, {
          method: 'DELETE',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(
            humanizeApiError(d?.error || d?.message, "Karta o'chirilmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || "Karta o'chirildi", 'success');
        return true;
      } catch {
        showToast("Karta o'chirilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const createGroupLessonPlan = useCallback(
    async (groupId, planData) => {
      if (!groupId) return { ok: false };
      try {
        const res = await teacherFetch(`/api/groups/${encodeURIComponent(groupId)}/lessons`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(planData || {}),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(
            humanizeApiError(d?.error || d?.message, "Dars rejasi saqlanmadi, qayta urinib ko'ring"),
            'error'
          );
          return { ok: false };
        }
        if (d?.state) applyBackendState(d.state);
        showToast(d?.message || 'Dars rejasi saqlandi', 'success');
        return { ok: true, lessonPlan: d?.lessonPlan };
      } catch {
        showToast("Dars rejasi saqlanmadi, qayta urinib ko'ring", 'error');
        return { ok: false };
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const deleteGroupLessonPlan = useCallback(
    async (groupId, scheduleId) => {
      if (!groupId || !scheduleId) return false;
      try {
        const res = await teacherFetch(
          `/api/groups/${encodeURIComponent(groupId)}/lessons/${encodeURIComponent(scheduleId)}`,
          { method: 'DELETE' }
        );
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(
            humanizeApiError(d?.error || d?.message, "Dars rejasi o'chirilmadi, qayta urinib ko'ring"),
            'error'
          );
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        showToast("Dars rejasi o'chirildi", 'success');
        return true;
      } catch {
        showToast("Dars rejasi o'chirilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const enableLessonNotifications = useCallback(
    async (leadMinutes = 10) => {
      const safeLead = Number(leadMinutes) > 0 ? Number(leadMinutes) : 10;
      const wasEnabled = Boolean(teacher?.notificationsEnabled);
      const prevLead = Number(teacher?.notifyBeforeMinutes || teacher?.notifyBeforeMin || 10);

      // MUST run synchronously inside the click gesture (before any await) for iOS Safari / Android Chrome permission prompt!
      let browserPerm = 'unsupported';
      try {
        if (typeof window !== 'undefined' && 'Notification' in window) {
          browserPerm = Notification.permission;
          if (browserPerm === 'default') {
            const req = Notification.requestPermission((cbResult) => {
              if (cbResult === 'granted') {
                try {
                  new Notification('Blue — Bildirishnomalar yoqildi', {
                    body: `Dars boshlanishidan ${safeLead} daqiqa oldin va yakunida xabar yuboriladi.`,
                  });
                } catch {
                  // ignore
                }
              }
            });
            if (req && typeof req.then === 'function') {
              req
                .then((resPerm) => {
                  if (resPerm === 'granted') {
                    try {
                      new Notification('Blue — Bildirishnomalar yoqildi', {
                        body: `Dars boshlanishidan ${safeLead} daqiqa oldin va yakunida xabar yuboriladi.`,
                      });
                    } catch {
                      // ignore
                    }
                  } else if (resPerm === 'denied') {
                    showToast(
                      "Brauzer bildirishnomasi rad etildi. Telefon sozlamalaridan ruxsat bering.",
                      'warning'
                    );
                  }
                })
                .catch(() => {});
            }
          } else if (browserPerm === 'granted' && !wasEnabled) {
            try {
              new Notification('Blue — Bildirishnomalar yoqildi', {
                body: `Dars boshlanishidan ${safeLead} daqiqa oldin va yakunida xabar yuboriladi.`,
              });
            } catch {
              // ignore
            }
          } else if (browserPerm === 'denied') {
            showToast(
              "Brauzerda bildirishnoma bloklangan — sayt sozlamasidan 'Ruxsat berish' ni yoqing.",
              'warning'
            );
          }
        }
      } catch {
        // ignore
      }

      // Optimistic 0ms UI update so switching 5 / 10 / 15 daq feels instant
      setTeacher((prev) => ({
        ...prev,
        notificationsEnabled: true,
        notifyBeforeMin: safeLead,
        notifyBeforeMinutes: safeLead,
      }));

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
          setTeacher((prev) => ({
            ...prev,
            notificationsEnabled: wasEnabled,
            notifyBeforeMin: prevLead,
            notifyBeforeMinutes: prevLead,
          }));
          showToast(humanizeApiError(data?.error || data?.message, "Sozlama saqlanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (data?.state) applyBackendState(data.state);
        if (!wasEnabled && browserPerm !== 'denied') {
          showToast(`Dars ogohlantirishlari yoqildi (${safeLead} daqiqa oldin)`, 'success');
        }
        return true;
      } catch {
        setTeacher((prev) => ({
          ...prev,
          notificationsEnabled: wasEnabled,
          notifyBeforeMin: prevLead,
          notifyBeforeMinutes: prevLead,
        }));
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacher?.notificationsEnabled, teacher?.notifyBeforeMinutes, teacher?.notifyBeforeMin, teacherFetch, applyBackendState, showToast]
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
          const msg = humanizeApiError(data?.error || data?.message, "Parolni yangilab bo'lmadi, qayta urinib ko'ring");
          showToast(msg, 'error');
          return { ok: false, message: msg };
        }
        showToast(data.message || 'Parol muvaffaqiyatli yangilandi', 'success');
        return { ok: true, message: data.message || 'Parol muvaffaqiyatli yangilandi' };
      } catch {
        showToast("Parolni yangilab bo'lmadi, qayta urinib ko'ring", 'error');
        return { ok: false, message: "Parolni yangilab bo'lmadi, qayta urinib ko'ring." };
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
          showToast(humanizeApiError(d?.error || d?.message, "Material saqlanmadi, qayta urinib ko'ring"), 'error');
          return null;
        }
        if (d?.state) {
          applyBackendState(d.state);
        } else if (d?.material) {
          setLibraryMaterials((prev) => {
            const list = Array.isArray(prev) ? prev : [];
            return [d.material, ...list.filter((m) => m.id !== d.material.id)];
          });
        }
        return d?.material || true;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return null;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const setLibraryMaterialPrimary = useCallback(
    async (materialId, isPrimary) => {
      try {
        const res = await teacherFetch(
          `/api/library/materials/${encodeURIComponent(materialId)}/primary`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isPrimary: Boolean(isPrimary) }),
          }
        );
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          showToast(humanizeApiError(d?.error || d?.message, "Saqlanmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) applyBackendState(d.state);
        return true;
      } catch {
        showToast("Saqlanmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  const likeLibraryMaterial = useCallback(
    async (materialId) => {
      if (!materialId) return false;
      // Optimistic Instagram-style 1-like-per-user toggle
      setLibraryMaterials((prev) =>
        (Array.isArray(prev) ? prev : []).map((item) => {
          if (item.id !== materialId) return item;
          const nextLiked = !item.likedByMe;
          const nextLikes = Math.max(0, Number(item.likes || 0) + (nextLiked ? 1 : -1));
          return { ...item, likedByMe: nextLiked, likes: nextLikes };
        })
      );
      try {
        const res = await teacherFetch(`/api/library/materials/${encodeURIComponent(materialId)}/like`, {
          method: 'POST',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          // Revert optimistic toggle on failure
          setLibraryMaterials((prev) =>
            (Array.isArray(prev) ? prev : []).map((item) => {
              if (item.id !== materialId) return item;
              const prevLiked = !item.likedByMe;
              const prevLikes = Math.max(0, Number(item.likes || 0) + (prevLiked ? 1 : -1));
              return { ...item, likedByMe: prevLiked, likes: prevLikes };
            })
          );
          showToast('Qaytadan urining', 'error');
          return false;
        }
        if (d?.state) {
          applyBackendState(d.state);
        } else if (typeof d?.likes === 'number') {
          setLibraryMaterials((prev) =>
            (Array.isArray(prev) ? prev : []).map((item) =>
              item.id === materialId
                ? {
                    ...item,
                    likes: d.likes,
                    likedByMe: typeof d.likedByMe === 'boolean' ? d.likedByMe : item.likedByMe,
                  }
                : item
            )
          );
        }
        return true;
      } catch {
        setLibraryMaterials((prev) =>
          (Array.isArray(prev) ? prev : []).map((item) => {
            if (item.id !== materialId) return item;
            const prevLiked = !item.likedByMe;
            const prevLikes = Math.max(0, Number(item.likes || 0) + (prevLiked ? 1 : -1));
            return { ...item, likedByMe: prevLiked, likes: prevLikes };
          })
        );
        showToast('Qaytadan urining', 'error');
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
          showToast(humanizeApiError(d?.error || d?.message, "Material o'chirilmadi, qayta urinib ko'ring"), 'error');
          return false;
        }
        if (d?.state) {
          applyBackendState(d.state);
        } else {
          const targetId = d?.deletedId || materialId;
          setLibraryMaterials((prev) =>
            (Array.isArray(prev) ? prev : []).filter((m) => m.id !== targetId)
          );
        }
        return true;
      } catch {
        showToast("O'chirilmadi, qayta urinib ko'ring", 'error');
        return false;
      }
    },
    [teacherFetch, applyBackendState, showToast]
  );

  // Real-Time Messenger actions (persisted to Supabase + broadcast via Go WS Hub & Supabase Realtime)
  const sendMessageToChat = useCallback(
    async (chatId, msgPartial) => {
      const tempId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
              const r = (Math.random() * 16) | 0;
              const v = c === 'x' ? r : (r & 0x3) | 0x8;
              return v.toString(16);
            });
      const msg = {
        id: tempId,
        clientMsgId: tempId,
        isOptimistic: true,
        sender: teacher.name,
        senderId: teacher.uuid || teacher.id,
        role: 'Ustoz',
        roleCls: 'rt-main',
        avatar: teacher.avatar,
        mine: true,
        me: true,
        status: 'sending',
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

      // AI Assistant thread goes directly to server-side Gemini endpoint
      if (chatId === 'STF-5' && msg.text) {
        const userQuestion = msg.text;
        // Immediately confirm teacher message as delivered/read so clock icon never gets stuck
        setChatHistory((prev) => ({
          ...prev,
          'STF-5': (prev['STF-5'] || []).map((m) =>
            m.id === tempId ? { ...m, status: 'read' } : m
          ),
        }));
        try {
          const aiRes = await askNvidiaAI({
            prompt: userQuestion,
            messages: [{ role: 'user', content: userQuestion }],
            groupId: activeGroupId || '',
          });
          const aiReplyText =
            typeof aiRes === 'string'
              ? aiRes
              : aiRes?.reply || "Savolingizni qabul qildim. Yana qanday yordam kerak?";
          const aiMsg = {
            id: `ai-${Date.now()}`,
            sender: 'Blue AI Yordamchi',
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

      // Persist all group & direct chat messages via server API (never persist temporary blob:/data: URLs)
      const safeUrl = (u) => (u && !isTemporaryLocalUrl(u) ? u : '');
      const resolvedMediaUrl =
        safeUrl(msg.mediaUrl) ||
        safeUrl(msg.photoUrl) ||
        safeUrl(msg.videoUrl) ||
        safeUrl(msg.docUrl) ||
        safeUrl(msg.voiceSrc) ||
        safeUrl(msg.photoSrc) ||
        safeUrl(msg.videoSrc) ||
        '';
      const resolvedStoragePath =
        msg.storagePath || msg.storage_path || msg.mediaMeta?.storagePath || '';
      const resolvedType = msg.isVoice
        ? 'voice'
        : msg.isVideo
        ? 'video'
        : msg.isPhoto
        ? 'photo'
        : msg.isDoc || msg.docName
        ? 'document'
        : 'text';

      try {
        const res = await teacherFetch(`/api/chat/${encodeURIComponent(chatId)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: msg.text || '',
            type: resolvedType,
            mediaUrl: resolvedMediaUrl,
            storagePath: resolvedStoragePath,
            storage_path: resolvedStoragePath,
            photoUrl: safeUrl(msg.photoUrl),
            videoUrl: safeUrl(msg.videoUrl),
            docUrl: safeUrl(msg.docUrl),
            voiceSrc: safeUrl(msg.voiceSrc),
            photoTitle: msg.photoTitle || '',
            videoTitle: msg.videoTitle || '',
            docName: msg.docName || '',
            docSize: msg.docSize || '',
            voiceDur: msg.voiceDur || '',
            voiceSeconds: Number(msg.voiceSeconds) || 0,
            ...(Array.isArray(msg.voicePeaks) && msg.voicePeaks.length > 0
              ? { voicePeaks: msg.voicePeaks }
              : {}),
            replyToId: msg.replyTo?.id || '',
            ...(msg.forwardedFrom ? { forwardedFrom: msg.forwardedFrom } : {}),
            clientMsgId: tempId,
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setChatHistory((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || []).map((m) =>
              m.id === tempId
                ? {
                    ...m,
                    status: 'failed',
                    _retryPayload: msgPartial,
                    _errorText: humanizeApiError(
                      d?.error || d?.message,
                      "Yuborilmadi, qayta urinib ko'ring"
                    ),
                  }
                : m
            ),
          }));
          showToast(
            humanizeApiError(d?.error || d?.message, "Xabar yuborilmadi, qayta urinib ko'ring"),
            'error'
          );
          return;
        }
        const savedMsg = d?.sentMessage || (d?.message && typeof d.message === 'object' ? d.message : null);
        if (savedMsg?.id) {
          setChatHistory((prev) => {
            const list = prev[chatId] || [];
            const mapped = list.map((m) =>
              String(m.id) === String(tempId) ||
              String(m.clientMsgId || '') === String(tempId) ||
              String(m.id) === String(savedMsg.id)
                ? {
                    ...m,
                    ...savedMsg,
                    isOptimistic: false,
                    _retryPayload: undefined,
                    _errorText: undefined,
                    reactions:
                      Array.isArray(savedMsg.reactions) && savedMsg.reactions.length > 0
                        ? savedMsg.reactions
                        : m.reactions,
                    mine: true,
                    me: true,
                    status: m.status === 'read' || savedMsg.status === 'read' ? 'read' : (savedMsg.status || 'sent'),
                  }
                : m
            );
            const seen = new Set();
            const deduped = mapped.filter((m) => {
              const k = String(m.id || m.clientMsgId || '');
              if (!k) return true;
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            });
            return { ...prev, [chatId]: deduped };
          });
          // Flush any reaction queued while this message was still in tmp- state
          const queuedReaction = pendingTmpReactionsRef.current.get(tempId);
          if (queuedReaction) {
            pendingTmpReactionsRef.current.delete(tempId);
            teacherFetch(
              `/api/chat/${encodeURIComponent(queuedReaction.chatId || chatId)}/messages/${encodeURIComponent(savedMsg.id)}/reactions`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  emoji: queuedReaction.emoji,
                  kind: queuedReaction.kind || 'emoji',
                }),
              }
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((rd) => {
                if (Array.isArray(rd?.reactions)) {
                  setChatHistory((prev) => ({
                    ...prev,
                    [chatId]: (prev[chatId] || []).map((m) =>
                      String(m.id) === String(savedMsg.id)
                        ? { ...m, reactions: rd.reactions }
                        : m
                    ),
                  }));
                }
              })
              .catch(() => {});
          }
        } else if (d?.state) {
          applyBackendState(d.state);
        } else {
          setChatHistory((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || []).map((m) =>
              m.id === tempId || m.clientMsgId === tempId
                ? { ...m, status: 'sent' }
                : m
            ),
          }));
        }
      } catch {
        setChatHistory((prev) => ({
          ...prev,
          [chatId]: (prev[chatId] || []).map((m) =>
            m.id === tempId
              ? {
                  ...m,
                  status: 'failed',
                  _retryPayload: msgPartial,
                  _errorText: "Internet uzildi — qayta yuborish uchun bosing",
                }
              : m
          ),
        }));
        showToast("Xabar yuborilmadi, internetni tekshirib qayta urinib ko'ring", 'error');
      }
    },
    [teacher, serverTimeMeta?.tashkentDateIso, teacherFetch, applyBackendState, showToast]
  );

  const retryChatMessage = useCallback(
    async (chatId, failedMsgId) => {
      const list = chatHistory[chatId] || [];
      const target = list.find((m) => m.id === failedMsgId);
      if (!target) return;
      const payload = target._retryPayload || {
        text: target.text || '',
        replyTo: target.replyTo,
      };
      setChatHistory((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).filter((m) => m.id !== failedMsgId),
      }));
      await sendMessageToChat(chatId, payload);
    },
    [chatHistory, sendMessageToChat]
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
    async (chatId, idx, newText, targetMsgId = '') => {
      const cleanText = String(newText || '').trim();
      if (!cleanText) return;
      const list = chatHistory[chatId] || [];
      const resolvedIdx =
        targetMsgId
          ? list.findIndex((m) => m?.id === targetMsgId)
          : idx;
      const safeIdx = resolvedIdx >= 0 ? resolvedIdx : idx;
      const target = list[safeIdx];
      if (!target) return;

      // Ownership guard: never edit someone else's message
      if (!(target.mine ?? target.me)) {
        showToast("Faqat o'zingiz yuborgan xabarni tahrirlashingiz mumkin", 'error');
        return;
      }

      const prevText = target.text;
      const prevEdited = Boolean(target.edited);
      const prevEditedAt = target.editedAt || '';
      const nowIso = new Date().toISOString();

      setChatHistory((prev) => {
        const nextList = [...(prev[chatId] || [])];
        const matchIdx = target.id ? nextList.findIndex((m) => m?.id === target.id) : safeIdx;
        const pos = matchIdx >= 0 ? matchIdx : safeIdx;
        if (!nextList[pos]) return prev;
        nextList[pos] = {
          ...nextList[pos],
          text: cleanText,
          edited: true,
          editedAt: nowIso,
          mine: true,
          me: true,
        };
        return { ...prev, [chatId]: nextList };
      });
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: {
          ...(prev[chatId] || {}),
          ...(safeIdx === list.length - 1 ? { lastText: cleanText } : {}),
        },
      }));

      if (target.id && !String(target.id).startsWith('tmp-') && !target.isOptimistic && target.status !== 'sending') {
        try {
          const res = await teacherFetch(
            `/api/chat/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(target.id)}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: cleanText,
                senderCode: teacher.id || '',
              }),
            }
          );
          const d = await res.json().catch(() => ({}));
          if (!res.ok || d?.ok === false) {
            setChatHistory((prev) => {
              const revert = [...(prev[chatId] || [])];
              const matchIdx = target.id ? revert.findIndex((m) => m?.id === target.id) : safeIdx;
              const pos = matchIdx >= 0 ? matchIdx : safeIdx;
              if (revert[pos]) {
                revert[pos] = {
                  ...revert[pos],
                  text: prevText,
                  edited: prevEdited,
                  editedAt: prevEditedAt,
                };
              }
              return { ...prev, [chatId]: revert };
            });
            showToast(
              humanizeApiError(d?.error || d?.message, "Xabar tahrirlanmadi, qayta urinib ko'ring"),
              'error'
            );
            return;
          }
          if (d?.editedMessage) {
            setChatHistory((prev) => {
              const cur = [...(prev[chatId] || [])];
              const matchIdx = cur.findIndex((m) => m?.id === target.id);
              const pos = matchIdx >= 0 ? matchIdx : safeIdx;
              if (cur[pos]) {
                cur[pos] = {
                  ...cur[pos],
                  text: d.editedMessage.text ?? cleanText,
                  edited: true,
                  editedAt: d.editedMessage.editedAt || nowIso,
                  mine: true,
                  me: true,
                };
              }
              return { ...prev, [chatId]: cur };
            });
          }
          showToast('Xabar tahrirlandi va saqlandi', 'success');
        } catch {
          setChatHistory((prev) => {
            const revert = [...(prev[chatId] || [])];
            const matchIdx = target.id ? revert.findIndex((m) => m?.id === target.id) : safeIdx;
            const pos = matchIdx >= 0 ? matchIdx : safeIdx;
            if (revert[pos]) {
              revert[pos] = {
                ...revert[pos],
                text: prevText,
                edited: prevEdited,
                editedAt: prevEditedAt,
              };
            }
            return { ...prev, [chatId]: revert };
          });
          showToast("Xabar tahrirlanmadi, qayta urinib ko'ring", 'error');
        }
      }
    },
    [chatHistory, teacher.id, teacherFetch, showToast]
  );

  const deleteMessagesInChat = useCallback(
    async (chatId, indices, scope = 'everyone') => {
      const normalizedScope = scope === 'me' ? 'me' : 'everyone';
      const prevList = chatHistory[chatId] || [];
      const toDelete = prevList.filter((_, i) => indices.includes(i));
      const remaining = prevList.filter((_, i) => !indices.includes(i));
      setChatHistory((prev) => ({
        ...prev,
        [chatId]: remaining,
      }));
      const lastRem = remaining[remaining.length - 1];
      setChatMeta((prev) => ({
        ...prev,
        [chatId]: {
          ...(prev[chatId] || {}),
          lastText: lastRem
            ? lastRem.text ||
              (lastRem.isVoice ? 'Ovozli xabar' : lastRem.isPhoto ? 'Rasm' : lastRem.docName || '')
            : '',
        },
      }));

      let failed = false;
      let effectiveScopeUsed = normalizedScope;
      for (const item of toDelete) {
        if (item?.id && !String(item.id).startsWith('tmp-') && !item.isOptimistic && item.status !== 'sending') {
          try {
            const res = await teacherFetch(
              `/api/chat/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(item.id)}?scope=${encodeURIComponent(normalizedScope)}`,
              {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scope: normalizedScope }),
              }
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              failed = true;
            } else if (data?.scope === 'me') {
              effectiveScopeUsed = 'me';
            }
          } catch {
            failed = true;
          }
        }
      }
      if (failed) {
        setChatHistory((prev) => ({ ...prev, [chatId]: prevList }));
        showToast("Xabar o'chirilmadi, qayta urinib ko'ring", 'error');
      } else if (effectiveScopeUsed === 'me') {
        showToast(
          indices.length > 1
            ? "Tanlangan xabarlar faqat sizning oynangizdan o'chirildi"
            : "Xabar faqat sizning oynangizdan o'chirildi",
          'success'
        );
      } else {
        showToast(
          indices.length > 1
            ? "Tanlangan xabarlar hamma uchun o'chirildi va arxivlandi"
            : "Xabar hamma uchun o'chirildi va arxivlandi",
          'success'
        );
      }
    },
    [chatHistory, teacherFetch, showToast]
  );

  const toggleReactionInChat = useCallback(
    async (chatId, idx, emoji, kind = 'emoji') => {
      const prevList = chatHistoryRef.current?.[chatId] || [];
      const targetMsg = prevList[idx];
      if (!targetMsg) return;

      const msgIdStr = String(targetMsg.id || '');
      const seq = (reactionSeqRef.current.get(msgIdStr) || 0) + 1;
      reactionSeqRef.current.set(msgIdStr, seq);

      const currentUser = {
        id: teacher.uuid || 'me',
        name: teacher.name || 'Ustoz',
        avatar: teacher.avatar || '',
      };

      // Telegram-speed 0ms optimistic reaction update (NEVER resorts sidebar chatMeta!)
      setChatHistory((prev) => {
        const list = [...(prev[chatId] || [])];
        const target = list[idx];
        if (!target) return prev;
        const nextReactions = applySingleUserReaction(target.reactions, emoji, currentUser).map((bucket) => ({
          ...bucket,
          users: bucket.users.map((u) => ({
            ...u,
            isMine: Boolean(
              u.isMine || u.id === 'me' || (teacher.uuid && u.id === teacher.uuid)
            ),
          })),
        }));
        const { reaction: _legacy, ...restTarget } = target;
        list[idx] = { ...restTarget, reactions: nextReactions };
        return { ...prev, [chatId]: list };
      });

      if (msgIdStr.startsWith('tmp-') || targetMsg.isOptimistic || targetMsg.status === 'sending') {
        // Queue reaction until server confirms the saved message ID
        pendingTmpReactionsRef.current.set(msgIdStr, { chatId, emoji, kind });
        return;
      }

      if (msgIdStr && !msgIdStr.startsWith('ai-')) {
        const previousReactions = targetMsg.reactions;
        try {
          const res = await teacherFetch(
            `/api/chat/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(msgIdStr)}/reactions`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ emoji, kind }),
            }
          );
          const d = await res.json().catch(() => ({}));
          // Ignore stale out-of-order response if user already tapped another emoji
          if (reactionSeqRef.current.get(msgIdStr) !== seq) return;
          if (!res.ok || d?.ok === false) {
            setChatHistory((prev) => ({
              ...prev,
              [chatId]: (prev[chatId] || []).map((m) =>
                String(m.id) === msgIdStr ? { ...m, reactions: previousReactions } : m
              ),
            }));
            showToast(
              humanizeApiError(d?.error || d?.message, "Reaksiya saqlanmadi, qayta urinib ko'ring"),
              'error'
            );
            return;
          }
          if (Array.isArray(d?.reactions)) {
            setChatHistory((prev) => ({
              ...prev,
              [chatId]: (prev[chatId] || []).map((m) =>
                String(m.id) === msgIdStr ? { ...m, reactions: d.reactions } : m
              ),
            }));
          }
        } catch {
          if (reactionSeqRef.current.get(msgIdStr) !== seq) return;
          setChatHistory((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || []).map((m) =>
              String(m.id) === msgIdStr ? { ...m, reactions: previousReactions } : m
            ),
          }));
          showToast("Reaksiya saqlanmadi, qayta urinib ko'ring", 'error');
        }
      }
    },
    [teacher.uuid, teacher.name, teacher.avatar, teacherFetch, showToast]
  );

  const markChatMessagesRead = useCallback(
    async (chatId) => {
      if (!chatId || chatId === 'saved' || chatId === 'STF-5') return;
      const list = chatHistory[chatId] || [];
      const unreadIncomingIds = list
        .filter(
          (m) =>
            !(m.mine ?? m.me) &&
            m.id &&
            !String(m.id).startsWith('tmp-') &&
            !String(m.id).startsWith('ai-') &&
            !markedReadIdsRef.current.has(String(m.id))
        )
        .map((m) => String(m.id));
      if (unreadIncomingIds.length === 0) return;
      unreadIncomingIds.forEach((id) => markedReadIdsRef.current.add(id));
      try {
        const res = await teacherFetch(`/api/chat/${encodeURIComponent(chatId)}/read`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messageIds: unreadIncomingIds }),
        });
        if (!res.ok) {
          unreadIncomingIds.forEach((id) => markedReadIdsRef.current.delete(id));
        }
      } catch {
        unreadIncomingIds.forEach((id) => markedReadIdsRef.current.delete(id));
      }
    },
    [chatHistory, teacherFetch]
  );

  const toggleChatPin = useCallback(
    (chatId) => {
      const next = !chatPinnedMap[chatId];
      setChatPinnedMap((prev) => ({ ...prev, [chatId]: next }));
      showToast(next ? "Chat yuqoriga qadab qo'yildi" : 'Qadash olib tashlandi');
      teacherFetch(`/api/chat/${encodeURIComponent(chatId)}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPinned: next }),
      }).catch(() => {});
    },
    [chatPinnedMap, teacherFetch, showToast]
  );

  const toggleChatMute = useCallback(
    (chatId) => {
      const next = !chatMutedMap[chatId];
      setChatMutedMap((prev) => ({ ...prev, [chatId]: next }));
      showToast(next ? "Chat ovozi o'chirildi" : 'Chat ovozi yoqildi');
      teacherFetch(`/api/chat/${encodeURIComponent(chatId)}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isMuted: next }),
      }).catch(() => {});
    },
    [chatMutedMap, teacherFetch, showToast]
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

  const updateChatTheme = useCallback(
    (nextTheme) => {
      const nextAppTheme = nextTheme === 'day' ? 'light' : 'dark';
      setTheme(nextAppTheme);
      try {
        localStorage.setItem('bis_chat_theme', nextTheme);
      } catch {
        // ignore
      }
    },
    [setTheme]
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => {
      prev.forEach((n) => {
        if (n?.id) locallyReadNotifIdsRef.current.add(n.id);
      });
      return prev.map((n) => ({ ...n, read: true, unread: false }));
    });
    teacherFetch('/api/notifications/mark-all-read', { method: 'POST' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.state) applyBackendState(d.state);
      })
      .catch(() => {});
    showToast("Barcha bildirishnomalar o'qildi", 'success');
  }, [teacherFetch, applyBackendState, showToast]);

  const markNotificationRead = useCallback(
    async (notifId) => {
      if (!notifId) return;
      locallyReadNotifIdsRef.current.add(notifId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, read: true, unread: false } : n))
      );
      try {
        const res = await teacherFetch(`/api/notifications/${encodeURIComponent(notifId)}/read`, {
          method: 'PATCH',
        });
        const d = await res.json().catch(() => ({}));
        if (d?.state) applyBackendState(d.state);
      } catch {
        // non-blocking
      }
    },
    [teacherFetch, applyBackendState]
  );

  const deleteNotification = useCallback(
    async (notifId) => {
      if (!notifId) return;
      const prevList = notifications;
      setNotifications((prev) => prev.filter((n) => n.id !== notifId));
      try {
        const res = await teacherFetch(`/api/notifications/${encodeURIComponent(notifId)}`, {
          method: 'DELETE',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.ok === false) {
          setNotifications(prevList);
          showToast("Bildirishnoma o'chirilmadi, qayta urinib ko'ring", 'error');
          return;
        }
        if (d?.state) applyBackendState(d.state);
      } catch {
        setNotifications(prevList);
        showToast("Bildirishnoma o'chirilmadi, qayta urinib ko'ring", 'error');
      }
    },
    [notifications, teacherFetch, applyBackendState, showToast]
  );

  const clearReadNotifications = useCallback(async () => {
    const prevList = notifications;
    setNotifications((prev) => prev.filter((n) => !n.read));
    try {
      const res = await teacherFetch('/api/notifications/clear-read', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.ok === false) {
        setNotifications(prevList);
        showToast("Tozalanmadi, qayta urinib ko'ring", 'error');
        return;
      }
      if (d?.state) applyBackendState(d.state);
      showToast("O'qilgan bildirishnomalar tozalandi", 'success');
    } catch {
      setNotifications(prevList);
      showToast("Tozalanmadi, qayta urinib ko'ring", 'error');
    }
  }, [notifications, teacherFetch, applyBackendState, showToast]);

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
  const openNotificationsDrawer = useCallback(() => {
    dismissLiveNotifBanner();
    setDrawerState({ type: 'notifications', payload: {} });
  }, [dismissLiveNotifBanner]);

  const openClassroomReader = useCallback((materialOrId, extraOptions = {}) => {
    const groupBooks = Array.isArray(extraOptions?.groupBooks) ? extraOptions.groupBooks : [];
    const rawPage = Number(extraOptions?.initialPage ?? extraOptions?.page ?? 1);
    const initialPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const rawPrinted = Number(extraOptions?.printedPage);
    const printedPage =
      Number.isFinite(rawPrinted) && rawPrinted >= 1 ? Math.floor(rawPrinted) : null;
    const rawOffset = Number(extraOptions?.pageOffset ?? materialOrId?.pageOffset ?? 0);
    const pageOffset = Number.isFinite(rawOffset) ? Math.trunc(rawOffset) : 0;
    const catalogSlug = String(
      extraOptions?.catalogSlug ||
        materialOrId?.catalogSlug ||
        materialOrId?.catalog_slug ||
        ''
    ).trim();
    const rawUnit = Number(extraOptions?.unitNumber ?? extraOptions?.unit ?? 0);
    const unitNumber = Number.isFinite(rawUnit) && rawUnit >= 1 ? Math.floor(rawUnit) : null;
    const unitTitle = String(extraOptions?.unitTitle || '').trim();
    const unitContext =
      extraOptions?.unitContext && typeof extraOptions.unitContext === 'object'
        ? extraOptions.unitContext
        : null;
    const onOpenCatalogR2Manager =
      typeof extraOptions?.onOpenCatalogR2Manager === 'function'
        ? extraOptions.onOpenCatalogR2Manager
        : null;
    if (materialOrId && typeof materialOrId === 'object') {
      setClassroomReader({
        open: true,
        bookIdOrIdx: materialOrId.id || null,
        material: materialOrId,
        groupBooks,
        initialPage,
        printedPage,
        pageOffset,
        catalogSlug,
        unitNumber,
        unitTitle,
        unitContext,
        onOpenCatalogR2Manager,
      });
    } else {
      setClassroomReader({
        open: true,
        bookIdOrIdx: materialOrId ?? null,
        material: null,
        groupBooks,
        initialPage,
        printedPage,
        pageOffset,
        catalogSlug,
        unitNumber,
        unitTitle,
        unitContext,
        onOpenCatalogR2Manager,
      });
    }
  }, []);
  const closeClassroomReader = useCallback(
    () =>
      setClassroomReader({
        open: false,
        bookIdOrIdx: null,
        material: null,
        groupBooks: [],
        initialPage: 1,
        printedPage: null,
        pageOffset: 0,
        catalogSlug: '',
        unitNumber: null,
        unitTitle: '',
        unitContext: null,
        onOpenCatalogR2Manager: null,
      }),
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
    setPrimaryCard,
    deleteExtraCard,
    groups,
    groupUnitProgressMap,
    syncGroupUnitProgressToContext,
    students,
    staffUsers,
    curriculumUnits,
    lessonPlans,
    createGroupLessonPlan,
    deleteGroupLessonPlan,
    libraryMaterials,
    createLibraryMaterial,
    setLibraryMaterialPrimary,
    likeLibraryMaterial,
    deleteLibraryMaterial,
    rankingData,
    paymentHistory,
    financeSummary,
    tuitionPayments,
    monthlyPayouts,
    calendarColsByMonth,
    serverTimeMeta,
    getSyncedNow,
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
    teacherFetch,
    updateGroup,
    saveGroupCurriculum,
    toggleGroupPin,
    deleteGroup,
    toggleGroupLiveMode,
    closeGroupLesson,
    activeLiveSession,
    liveRemainingSec,
    formattedLiveCountdown,
    persistActiveLiveSession,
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
    platformLoadError,
    realtimeStatus,
    removeStudentWithUndo,
    toggleStudentRiskFlag,
    supportDispatchQueue,
    dispatchStudentToSupport,
    updateSupportTicketStatus,
    notifications,
    liveNotifBanner,
    dismissLiveNotifBanner,
    markAllNotificationsRead,
    markNotificationRead,
    deleteNotification,
    clearReadNotifications,
    coinsLog,
    supportSlots,
    bookSupportSlot,
    selectedBookId,
    setSelectedBookId,
    classroomReader,
    openClassroomReader,
    closeClassroomReader,
    openPresentationMode: openClassroomReader,
    closePresentationMode: closeClassroomReader,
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
    aiModalOpen,
    setAiModalOpen,
    openAiModal: () => setAiModalOpen(true),
    closeAiModal: () => setAiModalOpen(false),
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
