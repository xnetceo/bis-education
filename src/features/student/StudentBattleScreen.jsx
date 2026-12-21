import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Swords,
  Users,
  Bot,
  Clock,
  CheckCircle2,
  XCircle,
  Trophy,
  Coins,
  Gem,
  ArrowLeft,
  ArrowRight,
  Play,
  ShieldCheck,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { studentBattleApi } from '../../services/studentBattleApi';
import { socketService } from '../../services/socket';
import StudentConstructExercise from './StudentConstructExercise';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';

const MODE_TABS = [
  { id: 'p2p', label: 'P2P (1v1)', desc: "Do'stingiz bilan yakkama-yakka", icon: Swords },
  { id: 'group', label: 'Guruh jangi', desc: '2–10 nafar guruhdoshlar', icon: Users },
  { id: 'ai', label: 'AI bilan', desc: 'Darhol 10 soniyalik duel', icon: Bot },
];

const TOPIC_TABS = [
  { id: 'grammar', label: 'Grammar' },
  { id: 'vocabulary', label: 'Vocabulary' },
  { id: 'mixed', label: 'Aralash' },
];

function getInitials(name) {
  const parts = String(name || "O'quvchi")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'O';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function StudentBattleScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // View state: 'lobby' | 'waiting' | 'active' | 'result'
  const [mode, setMode] = useState('ai');
  const [lobbyType, setLobbyType] = useState('mixed');
  const [lobbyData, setLobbyData] = useState({
    student: { name: user?.name || "O'quvchi", groupCode: 'Guruh', completedUnitCount: 5 },
    peers: [],
    openRooms: [],
  });
  const [loadingLobby, setLoadingLobby] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [incomingInvites, setIncomingInvites] = useState([]);

  // Active battle room state
  const [room, setRoom] = useState(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [timeLeftMs, setTimeLeftMs] = useState(10000);
  const [answerFeedback, setAnswerFeedback] = useState(null);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);

  const questionStartRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);

  const loadLobby = useCallback(async () => {
    setLoadingLobby(true);
    try {
      const data = await studentBattleApi.getLobby();
      setLobbyData({
        student: data.student || { name: user?.name || "O'quvchi", groupCode: 'Guruh', completedUnitCount: 5 },
        peers: Array.isArray(data.peers) ? data.peers : [],
        openRooms: Array.isArray(data.openRooms) ? data.openRooms : [],
      });
    } catch {
      // Keep clean UI even if lobby fetch fails transiently
    } finally {
      setLoadingLobby(false);
    }
  }, [user?.name]);

  useEffect(() => {
    loadLobby();
  }, [loadLobby]);

  // Connect WebSocket for real-time invites & room state sync
  useEffect(() => {
    socketService.connect();
    const unsub = socketService.onPlatformEvent((evt) => {
      if (!evt?.type) return;
      if (evt.type === 'battle:invite' && evt.payload?.roomId) {
        setIncomingInvites((prev) => {
          if (prev.some((i) => i.roomId === evt.payload.roomId)) return prev;
          return [evt.payload, ...prev].slice(0, 5);
        });
        toast.info(`${evt.payload.hostName || "Do'stingiz"} sizni 1v1 jangga chaqirdi!`);
        loadLobby();
      } else if (evt.type === 'battle:group_open') {
        loadLobby();
      } else if (
        (evt.type === 'battle:room_updated' ||
          evt.type === 'battle:started' ||
          evt.type === 'battle:progress' ||
          evt.type === 'battle:finished') &&
        evt.payload?.roomId &&
        room?.id === evt.payload.roomId
      ) {
        studentBattleApi
          .getRoom(evt.payload.roomId)
          .then((res) => {
            if (res?.room) setRoom(res.room);
          })
          .catch(() => null);
      }
    });
    return () => {
      unsub();
    };
  }, [loadLobby, room?.id, toast]);

  // Join WebSocket room channel while inside a battle room
  useEffect(() => {
    if (!room?.id) return undefined;
    const channelName = `battle:${room.id}`;
    socketService.joinRoom(channelName);
    return () => {
      socketService.leaveRoom(channelName);
    };
  }, [room?.id]);

  // Light polling fallback while in waiting room
  useEffect(() => {
    if (!room?.id || room.status !== 'waiting') return undefined;
    const interval = setInterval(() => {
      studentBattleApi
        .getRoom(room.id)
        .then((res) => {
          if (res?.room) setRoom(res.room);
        })
        .catch(() => null);
    }, 3000);
    return () => clearInterval(interval);
  }, [room?.id, room?.status]);

  const currentQuestion = useMemo(() => {
    if (!room || !Array.isArray(room.questions)) return null;
    return room.questions[questionIndex] || null;
  }, [room, questionIndex]);

  const submitCurrentAnswer = useCallback(
    async (givenAnswer) => {
      if (!room || room.status !== 'active' || !currentQuestion || submittingAnswer || answerFeedback) {
        return;
      }
      setSubmittingAnswer(true);
      const elapsedMs = Math.min(
        (room.questionTimerSec || 10) * 1000,
        Math.max(150, Date.now() - questionStartRef.current)
      );
      try {
        const res = await studentBattleApi.submitAnswer(room.id, {
          questionIndex,
          answer: givenAnswer,
          timeMs: elapsedMs,
        });
        if (res?.room) setRoom(res.room);
        setAnswerFeedback(res?.answerResult || null);
      } catch (err) {
        toast.error(err?.message || 'Javobni yuborishda xatolik.');
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [room, currentQuestion, submittingAnswer, answerFeedback, questionIndex, toast]
  );

  // Keep latest submit callback in a ref so WS room updates NEVER reset the 10s countdown!
  const submitAnswerRef = useRef(submitCurrentAnswer);
  useEffect(() => {
    submitAnswerRef.current = submitCurrentAnswer;
  }, [submitCurrentAnswer]);

  // Strict 10-second per-question countdown timer
  useEffect(() => {
    if (!room || room.status !== 'active' || !currentQuestion || answerFeedback) {
      return undefined;
    }
    const durationMs = (room.questionTimerSec || 10) * 1000;
    questionStartRef.current = Date.now();
    autoSubmittedRef.current = false;
    setTimeLeftMs(durationMs);

    const timer = setInterval(() => {
      const elapsed = Date.now() - questionStartRef.current;
      const remaining = Math.max(0, durationMs - elapsed);
      setTimeLeftMs(remaining);
      if (remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        clearInterval(timer);
        submitAnswerRef.current?.('');
      }
    }, 100);

    return () => clearInterval(timer);
  }, [room?.id, room?.status, questionIndex, Boolean(answerFeedback), room?.questionTimerSec]);

  const handleStartRoom = async (targetMode, targetStudentId = null) => {
    setBusyAction(true);
    try {
      const res = await studentBattleApi.createRoom({
        mode: targetMode,
        lobbyType,
        targetStudentId,
      });
      if (res?.room) {
        setRoom(res.room);
        setQuestionIndex(0);
        setAnswerFeedback(null);
      }
    } catch (err) {
      toast.error(err?.message || 'Jang yaratilmadi.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinOpenRoom = async (roomId) => {
    setBusyAction(true);
    try {
      const res = await studentBattleApi.joinRoom(roomId);
      if (res?.room) {
        setRoom(res.room);
        setQuestionIndex(0);
        setAnswerFeedback(null);
        setIncomingInvites((prev) => prev.filter((i) => i.roomId !== roomId));
      }
    } catch (err) {
      toast.error(err?.message || "Xonaga qo'shilib bo'lmadi.");
    } finally {
      setBusyAction(false);
    }
  };

  const handleMarkReady = async (startNow = false) => {
    if (!room?.id) return;
    setBusyAction(true);
    try {
      const res = await studentBattleApi.markReady(room.id, { ready: true, startNow });
      if (res?.room) {
        setRoom(res.room);
        if (res.room.status === 'active') {
          setQuestionIndex(0);
          setAnswerFeedback(null);
        }
      }
    } catch (err) {
      toast.error(err?.message || 'Tayyor holatini saqlab bo‘lmadi.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleNextQuestion = async () => {
    if (!room) return;
    const total = room.questions?.length || 0;
    if (questionIndex + 1 < total) {
      setAnswerFeedback(null);
      setQuestionIndex((i) => i + 1);
      return;
    }
    setBusyAction(true);
    try {
      const res = await studentBattleApi.finishRoom(room.id);
      if (res?.room) setRoom(res.room);
      setAnswerFeedback(null);
    } catch (err) {
      toast.error(err?.message || 'Natijani yakunlashda xatolik.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExitRoom = () => {
    setRoom(null);
    setQuestionIndex(0);
    setAnswerFeedback(null);
    loadLobby();
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200/90';
  const softBg = isDark ? 'bg-[#070C18] border-white/[0.08]' : 'bg-slate-50 border-slate-200/80';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const myParticipant = useMemo(() => {
    if (!room) return null;
    return (
      room.participants?.find((p) => p.studentId && p.studentId === room.myStudentId) ||
      room.participants?.find((p) => !p.isAi) ||
      null
    );
  }, [room]);

  const rivalParticipant = useMemo(() => {
    if (!room) return null;
    return room.participants?.find((p) => p.id !== myParticipant?.id) || null;
  }, [room, myParticipant]);

  // ---------------------------------------------------------------------------
  // VIEW 4: BATTLE RESULT & FULL REVIEW ("Javoblaringiz tahlili")
  // ---------------------------------------------------------------------------
  if (room && room.status === 'finished') {
    const ranked = [...(room.participants || [])].sort(
      (a, b) => (a.rankPosition || 99) - (b.rankPosition || 99)
    );
    const totalQ = room.questions?.length || 1;
    const myAccuracy = myParticipant
      ? Math.round(((myParticipant.correctCount || 0) / totalQ) * 100)
      : 0;
    const myRank = myParticipant?.rankPosition || 1;

    return (
      <div className="space-y-6 max-w-3xl mx-auto" data-testid="battle-result-screen">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleExitRoom}
            className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
          >
            <ArrowLeft size={15} strokeWidth={1.75} />
            <span>Lobbi</span>
          </button>
          <span className={`text-xs font-semibold uppercase tracking-[0.06em] ${muted}`}>
            Jang yakunlandi
          </span>
        </div>

        {/* Result Hero + Podium */}
        <section className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${cardBg}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] uppercase tracking-[0.06em]">
                <Trophy size={15} strokeWidth={1.8} />
                <span>{myRank === 1 ? "1-o'rin · G'alaba!" : `${myRank}-o'rin natija`}</span>
              </div>
              <h1
                className="text-2xl sm:text-[28px] font-bold tracking-[-0.025em]"
                style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                {myParticipant?.score || 0} ball · {myAccuracy}% aniqlik
              </h1>
              <p className={`text-xs sm:text-sm ${muted}`}>
                Umumiy o&apos;tilgan darslar: Unit {room.commonUnits?.join(', ')} ·{' '}
                {Math.round((myParticipant?.totalTimeMs || 0) / 1000)} soniya
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div
                className={`px-4 py-2.5 rounded-2xl border inline-flex items-center gap-2 ${
                  isDark
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <Coins size={17} strokeWidth={1.8} />
                <span className="text-sm font-bold tabular-nums">
                  +{myParticipant?.coinsAwarded || 0}
                </span>
              </div>
              <div
                className={`px-4 py-2.5 rounded-2xl border inline-flex items-center gap-2 ${
                  isDark
                    ? 'bg-blue-500/10 border-blue-500/25 text-blue-300'
                    : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}
              >
                <Gem size={17} strokeWidth={1.8} />
                <span className="text-sm font-bold tabular-nums">
                  +{myParticipant?.crystalsAwarded || 0}
                </span>
              </div>
            </div>
          </div>

          {/* 1st / 2nd / 3rd Podium Table */}
          <div className="space-y-2.5">
            {ranked.map((p, idx) => {
              const rank = p.rankPosition || idx + 1;
              const isMe = p.id === myParticipant?.id;
              return (
                <div
                  key={p.id}
                  className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${
                    isMe
                      ? isDark
                        ? 'bg-[#2563EB]/14 border-[#2563EB]/40'
                        : 'bg-blue-50/90 border-blue-200'
                      : softBg
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 tabular-nums ${
                        rank === 1
                          ? 'bg-amber-500 text-white'
                          : rank === 2
                            ? 'bg-slate-400 text-white'
                            : 'bg-amber-700 text-white'
                      }`}
                    >
                      #{rank}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {p.displayName} {isMe ? '(Siz)' : ''}
                      </div>
                      <div className={`text-xs tabular-nums ${muted}`}>
                        {p.correctCount} to&apos;g&apos;ri · {p.wrongCount} xato ·{' '}
                        {(Number(p.totalTimeMs || 0) / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-bold tabular-nums">{p.score}</div>
                    <div className={`text-[11px] tabular-nums ${muted}`}>+{p.coinsAwarded} tanga</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => handleStartRoom(room.mode === 'ai' ? 'ai' : 'ai')}
              className="h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center gap-2 transition-all"
            >
              <RefreshCw size={15} strokeWidth={2} />
              <span>Yana jang qilish</span>
            </button>
            <button
              type="button"
              onClick={handleExitRoom}
              className={`h-11 px-5 rounded-2xl border text-sm font-semibold ${softBg}`}
            >
              Boshqa rejim tanlash
            </button>
          </div>
        </section>

        {/* Full Answer Breakdown ("Javoblaringiz tahlili") */}
        <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
          <div>
            <h2
              className="text-base font-bold tracking-[-0.015em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              Javoblaringiz tahlili
            </h2>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Har bir savol bo&apos;yicha sizning javobingiz va to&apos;g&apos;ri qoida
            </p>
          </div>

          <div className="space-y-3">
            {(room.questions || []).map((q, idx) => {
              const myAns = myParticipant?.answers?.find((a) => a.questionIndex === idx);
              const isRight = Boolean(myAns?.isCorrect);
              return (
                <div
                  key={q.id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    isRight
                      ? isDark
                        ? 'bg-emerald-500/8 border-emerald-500/25'
                        : 'bg-emerald-50/70 border-emerald-200'
                      : isDark
                        ? 'bg-rose-500/8 border-rose-500/25'
                        : 'bg-rose-50/70 border-rose-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-[0.05em] text-[#2563EB]">
                      Savol {idx + 1} · Unit {q.unitNumber}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold ${
                        isRight
                          ? isDark
                            ? 'text-emerald-300'
                            : 'text-emerald-700'
                          : isDark
                            ? 'text-rose-300'
                            : 'text-rose-700'
                      }`}
                    >
                      {isRight ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      {isRight ? "To'g'ri" : "Noto'g'ri"}
                    </span>
                  </div>
                  <p className="text-sm font-semibold leading-snug">{q.prompt}</p>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                    <span>
                      <span className={muted}>Sizning javobingiz: </span>
                      <strong className={isRight ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}>
                        {myAns?.givenAnswer || 'Vaqt tugadi'}
                      </strong>
                    </span>
                    {!isRight && (
                      <span>
                        <span className={muted}>To&apos;g&apos;ri javob: </span>
                        <strong className="text-emerald-700 dark:text-emerald-300">
                          {q.correctAnswer}
                        </strong>
                      </span>
                    )}
                  </div>
                  {q.explanationUz && (
                    <p className={`text-xs leading-relaxed ${muted}`}>{q.explanationUz}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 3: ACTIVE QUESTION SCREEN (Strict 10-Second Timer + Construct / Choice)
  // ---------------------------------------------------------------------------
  if (room && room.status === 'active' && currentQuestion) {
    const totalQ = room.questions?.length || 10;
    const secTotal = room.questionTimerSec || 10;
    const secRemaining = Math.ceil(timeLeftMs / 1000);
    const timerPct = Math.max(0, Math.min(100, (timeLeftMs / (secTotal * 1000)) * 100));
    const isUrgent = secRemaining <= 3 && !answerFeedback;

    return (
      <div className="space-y-5 max-w-2xl mx-auto pb-8" data-testid="battle-active-screen">
        {/* Top Scoreboard & Timer Header */}
        <div className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2.5 py-1 rounded-lg bg-[#2563EB]/12 text-[#2563EB] text-xs font-bold tabular-nums">
                {questionIndex + 1} / {totalQ}
              </span>
              <span className={`text-xs font-semibold truncate ${muted}`}>
                Unit {currentQuestion.unitNumber} · {currentQuestion.category === 'grammar' ? 'Grammar' : 'Vocabulary'}
              </span>
            </div>

            <div
              data-testid="battle-timer-badge"
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold tabular-nums inline-flex items-center gap-1.5 transition-colors ${
                isUrgent
                  ? 'bg-rose-600 border-rose-600 text-white animate-pulse'
                  : isDark
                    ? 'bg-white/[0.04] border-white/[0.1] text-slate-100'
                    : 'bg-slate-100 border-slate-200 text-slate-900'
              }`}
            >
              <Clock size={14} strokeWidth={2} />
              <span>{secRemaining} s</span>
            </div>
          </div>

          {/* 10-second linear bar */}
          <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.08]' : 'bg-slate-100'}`}>
            <div
              className={`h-full rounded-full transition-all duration-100 ${
                isUrgent ? 'bg-rose-500' : 'bg-[#2563EB]'
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>

          {/* Live 1v1 / Rival Score Strip */}
          <div className="grid grid-cols-2 gap-3">
            <div className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between ${softBg}`}>
              <span className="text-xs font-semibold truncate">
                {myParticipant?.displayName || 'Siz'}
              </span>
              <span className="text-sm font-bold text-[#2563EB] tabular-nums">
                {myParticipant?.score || 0}
              </span>
            </div>
            <div className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between ${softBg}`}>
              <span className="text-xs font-semibold truncate">
                {rivalParticipant?.displayName || 'Raqib'}
              </span>
              <span className={`text-sm font-bold tabular-nums ${muted}`}>
                {rivalParticipant?.score || 0}
              </span>
            </div>
          </div>
        </div>

        {/* Active Question Card */}
        <section className={`rounded-3xl border p-5 sm:p-7 space-y-6 ${cardBg}`}>
          <div className="space-y-2">
            <div className={`text-[11px] font-bold uppercase tracking-[0.07em] ${muted}`}>
              {currentQuestion.format === 'construct'
                ? "Gapni so'zlardan tuzing"
                : "Bo'sh joyni to'ldiring"}
            </div>
            <h2
              className="text-lg sm:text-xl font-bold leading-relaxed tracking-[-0.015em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              {currentQuestion.format === 'fill_choice' && currentQuestion.blankBefore !== undefined ? (
                <>
                  {currentQuestion.blankBefore}{' '}
                  <span
                    className={`inline-block min-w-[84px] text-center px-3 py-0.5 mx-1 rounded-lg border-b-2 font-bold ${
                      answerFeedback
                        ? answerFeedback.isCorrect
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                        : isDark
                          ? 'bg-[#2563EB]/15 border-[#2563EB] text-blue-300'
                          : 'bg-blue-50 border-[#2563EB] text-[#1D4ED8]'
                    }`}
                  >
                    {answerFeedback ? answerFeedback.correctAnswer : '______'}
                  </span>{' '}
                  {currentQuestion.blankAfter}
                </>
              ) : (
                currentQuestion.prompt
              )}
            </h2>
          </div>

          {currentQuestion.format === 'construct' ? (
            <StudentConstructExercise
              prompt="Berilgan so'zlardan to'g'ri inglizcha gap tuzing:"
              scrambledWords={currentQuestion.scrambledWords || []}
              disabled={Boolean(answerFeedback) || submittingAnswer}
              isDark={isDark}
              submitLabel={submittingAnswer ? 'Tekshirilmoqda...' : 'Javobni tekshirish'}
              onSubmit={(assembled) => submitCurrentAnswer(assembled)}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="battle-options-grid">
              {(currentQuestion.options || []).map((opt, idx) => {
                const isSelected = answerFeedback?.givenAnswer === opt;
                const isCorrectOpt = answerFeedback?.correctAnswer === opt;
                let stateCls = isDark
                  ? 'bg-[#121D33] border-white/[0.12] border-b-white/[0.2] hover:bg-[#192845] text-slate-100'
                  : 'bg-white border-slate-200 border-b-slate-300 hover:bg-slate-50 text-slate-900';

                if (answerFeedback) {
                  if (isCorrectOpt) {
                    stateCls = isDark
                      ? 'bg-emerald-500/20 border-emerald-500 border-b-emerald-600 text-emerald-200'
                      : 'bg-emerald-50 border-emerald-500 border-b-emerald-600 text-emerald-900';
                  } else if (isSelected && !answerFeedback.isCorrect) {
                    stateCls = isDark
                      ? 'bg-rose-500/20 border-rose-500 border-b-rose-600 text-rose-200'
                      : 'bg-rose-50 border-rose-500 border-b-rose-600 text-rose-900';
                  } else {
                    stateCls = isDark
                      ? 'bg-[#0B1221] border-white/[0.06] text-slate-500'
                      : 'bg-slate-50 border-slate-200/70 text-slate-400';
                  }
                }

                return (
                  <button
                    key={`${opt}-${idx}`}
                    type="button"
                    disabled={Boolean(answerFeedback) || submittingAnswer}
                    onClick={() => submitCurrentAnswer(opt)}
                    data-testid={`battle-option-${idx}`}
                    className={`min-h-[56px] px-4 py-3 rounded-2xl border border-b-4 active:translate-y-[2px] active:border-b-2 text-left text-sm font-semibold flex items-center gap-3 transition-all disabled:active:translate-y-0 ${stateCls}`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${
                        isDark ? 'bg-white/[0.08]' : 'bg-slate-100'
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Slide-Up Immediate Feedback Banner */}
        {answerFeedback && (
          <div
            data-testid="battle-answer-feedback"
            className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              answerFeedback.isCorrect
                ? isDark
                  ? 'bg-emerald-500/14 border-emerald-500/35 text-emerald-100'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : isDark
                  ? 'bg-rose-500/14 border-rose-500/35 text-rose-100'
                  : 'bg-rose-50 border-rose-300 text-rose-950'
            }`}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-base font-bold">
                {answerFeedback.isCorrect ? (
                  <>
                    <CheckCircle2 size={20} className="text-emerald-500 shrink-0" />
                    <span>To&apos;g&apos;ri ✓ (+{answerFeedback.points} ball)</span>
                  </>
                ) : (
                  <>
                    <XCircle size={20} className="text-rose-500 shrink-0" />
                    <span>Noto&apos;g&apos;ri</span>
                  </>
                )}
              </div>
              {!answerFeedback.isCorrect && (
                <div className="text-xs font-semibold">
                  To&apos;g&apos;ri javob: {answerFeedback.correctAnswer}
                </div>
              )}
              {answerFeedback.explanationUz && (
                <p className="text-xs opacity-90 leading-relaxed">{answerFeedback.explanationUz}</p>
              )}
            </div>

            <button
              type="button"
              disabled={busyAction}
              onClick={handleNextQuestion}
              data-testid="battle-next-btn"
              className={`h-11 px-6 rounded-2xl border-b-4 active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-all ${
                answerFeedback.isCorrect
                  ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-800'
                  : 'bg-rose-600 hover:bg-rose-700 border-rose-800'
              }`}
            >
              <span>{questionIndex + 1 < totalQ ? 'Keyingisi' : 'Natijani ko‘rish'}</span>
              <ArrowRight size={16} strokeWidth={2} />
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: WAITING ROOM ("Jangni kutish" — real-time WebSocket synced)
  // ---------------------------------------------------------------------------
  if (room && room.status === 'waiting') {
    const isHost = room.hostStudentId === room.myStudentId;
    return (
      <div className="space-y-6 max-w-2xl mx-auto" data-testid="battle-waiting-room">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleExitRoom}
            className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
          >
            <ArrowLeft size={15} strokeWidth={1.75} />
            <span>Bekor qilish</span>
          </button>
          <span className="px-3 py-1 rounded-full bg-[#2563EB]/12 text-[#2563EB] text-xs font-semibold">
            {room.mode === 'p2p' ? 'P2P 1v1' : 'Guruh jangi'} · {room.lobbyType}
          </span>
        </div>

        <section className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${cardBg}`}>
          <div className="space-y-1.5">
            <h1
              className="text-2xl font-bold tracking-[-0.02em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              Jangni kutish xonasi
            </h1>
            <p className={`text-sm ${muted}`}>
              Savollar faqat barcha ishtirokchilar yakunlagan umumiy darslardan tuziladi (Unit{' '}
              {room.commonUnits?.join(', ') || 1}). Har bir savolga qat&apos;iy 10 soniya!
            </p>
          </div>

          <div className="space-y-2.5">
            {(room.participants || []).map((p) => (
              <div
                key={p.id}
                className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${softBg}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#2563EB]/12 text-[#2563EB] font-bold text-xs flex items-center justify-center shrink-0">
                    {getInitials(p.displayName)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{p.displayName}</div>
                    <div className={`text-xs ${muted}`}>
                      {p.studentId === room.hostStudentId ? 'Tashkilotchi' : 'Ishtirokchi'}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    p.isReady
                      ? isDark
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-emerald-50 text-emerald-700'
                      : isDark
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {p.isReady ? 'Tayyor ✓' : 'Kutilmoqda...'}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleMarkReady(false)}
              className="h-12 px-6 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <CheckCircle2 size={17} strokeWidth={2} />
              <span>Tayyorman</span>
            </button>

            {isHost && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleMarkReady(true)}
                className={`h-12 px-5 rounded-2xl border border-b-4 text-sm font-bold inline-flex items-center gap-2 transition-all ${
                  isDark
                    ? 'bg-[#121D33] border-white/[0.15] text-white hover:bg-[#1A2947]'
                    : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Play size={16} strokeWidth={2} />
                <span>Hoziroq boshlash</span>
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: BATTLE LOBBY (P2P | Guruh jangi | AI bilan + Online Peers)
  // ---------------------------------------------------------------------------
  return (
    <div className="space-y-6" data-testid="student-battle-screen">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.07em] text-[#2563EB]">
            <Swords size={14} strokeWidth={2} />
            <span>Blue Jang Arenasi</span>
          </div>
          <h1
            className="text-2xl sm:text-[28px] font-bold tracking-[-0.025em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Bilimlar jangi
          </h1>
          <p className={`text-sm ${muted}`}>
            Faqat o&apos;tilgan umumiy Unitlardan (Unit 1–{lobbyData.student.completedUnitCount})
            tezkor 10 soniyalik bellashuv
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/student/ranking')}
          className={`h-10 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto ${cardBg}`}
        >
          <Trophy size={15} className="text-amber-500" />
          <span>Peshqadamlar jadvali</span>
        </button>
      </header>

      {/* Incoming Real-Time P2P Invites */}
      {incomingInvites.length > 0 && (
        <section className="space-y-2.5">
          {incomingInvites.map((inv) => (
            <div
              key={inv.roomId}
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isDark
                  ? 'bg-[#2563EB]/14 border-[#2563EB]/40'
                  : 'bg-blue-50 border-blue-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="text-sm font-bold">
                  {inv.hostName} sizni 1v1 jangga taklif qildi!
                </div>
                <div className={`text-xs ${muted}`}>
                  Yo&apos;nalish: {inv.lobbyType} · Umumiy darslar: Unit {inv.commonUnits?.join(', ')}
                </div>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleJoinOpenRoom(inv.roomId)}
                className="h-10 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shrink-0"
              >
                Qabul qilish
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Mode Selector (3 Tactile Cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5" aria-label="Jang rejimi">
        {MODE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              data-testid={`battle-mode-${tab.id}`}
              className={`rounded-2xl border border-b-4 p-4 text-left transition-all active:translate-y-[1px] ${
                active
                  ? isDark
                    ? 'bg-[#2563EB]/16 border-[#2563EB] text-white'
                    : 'bg-blue-50/90 border-[#2563EB] text-slate-900'
                  : isDark
                    ? 'bg-[#0E1525] border-white/[0.1] text-slate-200 hover:bg-[#131C30]'
                    : 'bg-white border-slate-200 text-slate-900 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : isDark
                        ? 'bg-white/[0.06] text-blue-300'
                        : 'bg-slate-100 text-[#2563EB]'
                  }`}
                >
                  <Icon size={19} strokeWidth={1.8} />
                </div>
                {active && (
                  <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#2563EB]">
                    Tanlandi
                  </span>
                )}
              </div>
              <div className="mt-3 text-sm font-bold">{tab.label}</div>
              <div className={`text-xs mt-0.5 ${muted}`}>{tab.desc}</div>
            </button>
          );
        })}
      </section>

      {/* Topic Selector */}
      <section className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardBg}`}>
        <div>
          <div className="text-sm font-bold">Savol yo&apos;nalishi</div>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Har bir savolga 10 soniya · Fill-blank va Construct mashqlari
          </p>
        </div>

        <div className={`inline-grid grid-cols-3 p-1 rounded-xl border ${softBg}`}>
          {TOPIC_TABS.map((t) => {
            const active = lobbyType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setLobbyType(t.id)}
                data-testid={`battle-topic-${t.id}`}
                className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Mode Content Panel */}
      {mode === 'ai' && (
        <section className={`rounded-3xl border p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${cardBg}`}>
          <div className="space-y-2 max-w-lg">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB]">
              <Sparkles size={15} />
              <span>Blue AI Raqib · Darhol start</span>
            </div>
            <h2
              className="text-xl font-bold tracking-[-0.02em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              10 ta savol · 10 soniya · Real tanga mukofoti
            </h2>
            <p className={`text-sm leading-relaxed ${muted}`}>
              AI raqib siz yakunlagan Unitlardan savollar tuzib, jonli bellashadi. G&apos;alaba
              uchun +30 tanga va +10 kristall yutasiz.
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => handleStartRoom('ai')}
            data-testid="battle-start-ai-btn"
            className="h-12 px-6 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-all disabled:opacity-50"
          >
            {busyAction ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            <span>AI bilan boshlash</span>
          </button>
        </section>
      )}

      {mode === 'group' && (
        <section className={`rounded-3xl border p-6 space-y-5 ${cardBg}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2
                className="text-lg font-bold"
                style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Guruh jangi (2–10 o&apos;quvchi)
              </h2>
              <p className={`text-xs sm:text-sm ${muted}`}>
                Guruhdoshingiz bilan ochiq xona yarating — barcha qatnashchilarga jonli bildirishnoma boradi.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleStartRoom('group')}
              data-testid="battle-create-group-btn"
              className="h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-all disabled:opacity-50"
            >
              <Users size={16} />
              <span>Guruh xonasi ochish</span>
            </button>
          </div>

          {lobbyData.openRooms.filter((r) => r.mode === 'group').length > 0 && (
            <div className="space-y-2.5 pt-2">
              <div className={`text-xs font-semibold uppercase tracking-[0.05em] ${muted}`}>
                Ochiq guruh xonalari
              </div>
              {lobbyData.openRooms
                .filter((r) => r.mode === 'group')
                .map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${softBg}`}
                  >
                    <div>
                      <div className="text-sm font-bold">{r.hostName} guruh jangi</div>
                      <div className={`text-xs ${muted}`}>
                        {r.participantCount} ishtirokchi · {r.lobbyType} · Unit {r.commonUnits?.join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleJoinOpenRoom(r.id)}
                      className="h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold"
                    >
                      Qo&apos;shilish
                    </button>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {mode === 'p2p' && (
        <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2
                className="text-base font-bold"
                style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Guruhdoshlar va onlayn raqiblar
              </h2>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Yashil nuqta — hozir ilovada onlayn turgan o&apos;quvchilar
              </p>
            </div>
            <button
              type="button"
              onClick={loadLobby}
              className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${softBg}`}
            >
              <RefreshCw size={13} className={loadingLobby ? 'animate-spin' : ''} />
              <span>Yangilash</span>
            </button>
          </div>

          {lobbyData.peers.length === 0 ? (
            <div className={`rounded-2xl border p-6 text-center space-y-2 ${softBg}`}>
              <p className="text-sm font-semibold">Hozircha boshqa o&apos;quvchilar topilmadi</p>
              <p className={`text-xs ${muted}`}>
                AI raqib bilan darhol 10 soniyalik duel boshlashingiz mumkin.
              </p>
              <button
                type="button"
                onClick={() => handleStartRoom('ai')}
                className="mt-2 h-10 px-4 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
              >
                AI bilan boshlash
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {lobbyData.peers.map((peer) => (
                <div
                  key={peer.studentId}
                  className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${softBg}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-full bg-[#2563EB]/12 text-[#2563EB] font-bold text-xs flex items-center justify-center">
                        {getInitials(peer.name)}
                      </div>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 ${
                          isDark ? 'border-[#070C18]' : 'border-slate-50'
                        } ${peer.isOnline ? 'bg-emerald-500' : 'bg-slate-400'}`}
                        title={peer.isOnline ? 'Onlayn' : 'Oflayn'}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{peer.name}</div>
                      <div className={`text-[11px] truncate ${muted}`}>
                        {peer.sameGroup ? 'Guruhdoshingiz' : 'Markaz o‘quvchisi'} ·{' '}
                        {peer.isOnline ? 'Onlayn' : 'Oflayn'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleStartRoom('p2p', peer.studentId)}
                    className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shrink-0"
                  >
                    Chaqirish
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Pedagogical Fairness Note */}
      <div className={`rounded-2xl border px-4 py-3 flex items-center gap-3 text-xs ${softBg}`}>
        <ShieldCheck size={17} className="text-emerald-500 shrink-0" />
        <span className={muted}>
          Adolatli tizim: jangda hech qachon hali o&apos;tilmagan mavzular tushmaydi — faqat barcha
          ishtirokchilar tugatgan umumiy darslar kesishmasidan savollar tanlanadi.
        </span>
      </div>
    </div>
  );
}
