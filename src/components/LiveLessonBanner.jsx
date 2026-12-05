import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Square, BellRing, X, CheckCircle2 } from 'lucide-react';
import {
  fetchActiveLiveLesson,
  finishLiveLessonSession,
} from '../services/nvidiaAiService';
import { socketService } from '../services/socket';
import { usePlatform } from '../features/platform/PlatformContext';

function formatCountdownHMS(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function playGentleCompletionChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25]; // C5 -> E5 soft chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.45);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Web Audio autoplay may be blocked until user gesture — ignore silently
  }
}

export default function LiveLessonBanner() {
  const navigate = useNavigate();
  const {
    groups,
    refreshPlatformState,
    activeLiveSession,
    liveRemainingSec,
    persistActiveLiveSession,
  } = usePlatform();

  const [session, setSession] = useState(activeLiveSession || null);
  const [remainingSec, setRemainingSec] = useState(liveRemainingSec || 0);
  const [finishing, setFinishing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [completionToast, setCompletionToast] = useState(null);

  useEffect(() => {
    if (activeLiveSession && activeLiveSession.status === 'live') {
      setSession(activeLiveSession);
      setRemainingSec(liveRemainingSec);
    } else if (!activeLiveSession) {
      setSession(null);
      setRemainingSec(0);
    }
  }, [activeLiveSession, liveRemainingSec]);

  const serverOffsetMsRef = useRef(0);
  const autoFinishedIdsRef = useRef(new Set());

  const activeSessionGroup = Array.isArray(groups) && session
    ? groups.find(
        (g) =>
          g.id === session.groupId ||
          String(g.name || '').toLowerCase() === String(session.groupName || '').toLowerCase()
      ) || null
    : null;
  const activeUnitNum = Math.max(
    1,
    Number(
      activeSessionGroup?.currentUnit ||
        String(activeSessionGroup?.unitCode || '').match(/(\d+)/)?.[1] ||
        1
    )
  );

  const liveGroupSignature = Array.isArray(groups)
    ? groups
        .filter((g) => g?.isLive)
        .map((g) => g.id)
        .join(',')
    : '';

  const syncActiveSession = useCallback(async () => {
    const data = await fetchActiveLiveLesson();
    if (!data?.session || data.session.status !== 'live') {
      setSession(null);
      setRemainingSec(0);
      return;
    }

    if (data.serverNow) {
      const srvMs = Date.parse(data.serverNow);
      if (Number.isFinite(srvMs)) {
        serverOffsetMsRef.current = srvMs - Date.now();
      }
    }

    setSession(data.session);
    const computedRem =
      typeof data.remainingSeconds === 'number'
        ? Math.max(0, data.remainingSeconds)
        : Math.max(0, Math.ceil((Date.parse(data.session.endsAt) - (Date.now() + serverOffsetMsRef.current)) / 1000));
    setRemainingSec(computedRem);
  }, []);

  const handleFinishSession = useCallback(
    async (targetSession, isAuto = false, finishOptions = {}) => {
      if (!targetSession?.id) return;
      if (isAuto && autoFinishedIdsRef.current.has(targetSession.id)) return;
      autoFinishedIdsRef.current.add(targetSession.id);

      setFinishing(true);
      setConfirmOpen(false);
      try {
        const res = await finishLiveLessonSession(targetSession.id, {
          endedEarly: !isAuto && remainingSec > 60,
          advanceToNextUnit: isAuto ? true : finishOptions.advanceToNextUnit !== false,
          confirmedUnits: Array.isArray(finishOptions.confirmedUnits)
            ? finishOptions.confirmedUnits
            : undefined,
        });
        setSession(null);
        setRemainingSec(0);
        playGentleCompletionChime();
        const usedMins = res?.actualDurationMinutes || targetSession.durationMinutes || 90;
        setCompletionToast({
          title:
            res?.notificationTitle ||
            `Dars yakunlandi: ${targetSession.groupName} (${usedMins} daqiqa)`,
          groupName: targetSession.groupName,
          durationMinutes: usedMins,
          nextUnit: res?.nextUnit || null,
        });
        if (typeof refreshPlatformState === 'function') {
          refreshPlatformState().catch(() => {});
        }
      } catch {
        autoFinishedIdsRef.current.delete(targetSession.id);
      } finally {
        setFinishing(false);
      }
    },
    [refreshPlatformState, remainingSec]
  );

  // Initial load + re-sync whenever teacher toggles a live group in the UI
  useEffect(() => {
    syncActiveSession();
    const timer = setTimeout(() => {
      syncActiveSession();
    }, 650);
    return () => clearTimeout(timer);
  }, [syncActiveSession, liveGroupSignature]);

  // Listen for realtime WebSocket & custom window events
  useEffect(() => {
    const onWindowSync = () => {
      syncActiveSession();
    };
    window.addEventListener('bis:live-lesson-changed', onWindowSync);

    const unsub =
      typeof socketService?.onPlatformEvent === 'function'
        ? socketService.onPlatformEvent((event) => {
            if (!event?.type) return;
            if (event.type === 'live_lesson:started' && event.payload?.id) {
              setSession(event.payload);
              const rem =
                typeof event.payload.remainingSeconds === 'number'
                  ? event.payload.remainingSeconds
                  : Math.max(0, Math.ceil((Date.parse(event.payload.endsAt) - Date.now()) / 1000));
              setRemainingSec(rem);
            } else if (event.type === 'live_lesson:finished') {
              setSession(null);
              setRemainingSec(0);
              if (event.payload?.notificationTitle) {
                setCompletionToast({
                  title: event.payload.notificationTitle,
                  groupName: event.payload.groupName || '',
                  durationMinutes: event.payload.durationMinutes || 90,
                });
              }
            } else if (event.type === 'lesson:live_changed') {
              syncActiveSession();
            }
          })
        : null;

    return () => {
      window.removeEventListener('bis:live-lesson-changed', onWindowSync);
      if (typeof unsub === 'function') unsub();
    };
  }, [syncActiveSession]);

  // Accurate 1-second countdown synced to server endsAt
  useEffect(() => {
    if (!session || session.status !== 'live' || !session.endsAt) return;

    const tick = () => {
      const endMs = Date.parse(session.endsAt);
      if (!Number.isFinite(endMs)) return;
      const nowAdjusted = Date.now() + serverOffsetMsRef.current;
      const secsLeft = Math.max(0, Math.ceil((endMs - nowAdjusted) / 1000));
      setRemainingSec(secsLeft);
      if (secsLeft <= 0 && !autoFinishedIdsRef.current.has(session.id)) {
        handleFinishSession(session, true);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [session, handleFinishSession]);

  // Auto-dismiss completion toast after 12 seconds
  useEffect(() => {
    if (!completionToast) return;
    const t = setTimeout(() => setCompletionToast(null), 12000);
    return () => clearTimeout(t);
  }, [completionToast]);

  const isWarning = remainingSec > 0 && remainingSec <= 300; // Last 5 minutes

  return (
    <>
      {session && session.status === 'live' && (
        <div
          id="liveLessonCountdownBanner"
          data-testid="live-lesson-banner"
          role="region"
          aria-label="Jonli dars taymeri"
          className="w-full border-b border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#111622]/95 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 flex-wrap"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 dark:bg-emerald-500/20 px-2 py-0.5 text-[11.5px] font-bold tracking-wide text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              </span>
              JONLI
            </span>

            <span className="text-[13.5px] font-bold text-slate-900 dark:text-white truncate">
              {session.groupName}
            </span>

            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>

            <span
              data-testid="live-lesson-countdown"
              className={`inline-flex items-center gap-1.5 font-mono text-[13.5px] font-bold tabular-nums ${
                isWarning
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-100'
              }`}
            >
              <Clock size={14} className="shrink-0 opacity-75" />
              {formatCountdownHMS(remainingSec)}
            </span>

            <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
              ({session.durationMinutes === 60 ? 'Har kunlik · 60 daq' : 'Haftasiga 3 kun · 90 daq'})
            </span>
          </div>

          <button
            type="button"
            id="btnFinishLiveLesson"
            data-testid="btn-finish-live-lesson"
            disabled={finishing}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-white/[0.06] px-3 py-1.5 text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-500/20 dark:hover:text-rose-300 dark:hover:border-rose-500/30 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Square size={12} className="fill-current" />
            <span>
              {finishing
                ? 'Yakunlanmoqda...'
                : remainingSec > 60
                  ? 'Vaqtidan oldin tugatish'
                  : 'Darsni tugatish'}
            </span>
          </button>
        </div>
      )}

      {confirmOpen && session && session.status === 'live' && (
        <div
          data-testid="live-lesson-confirm-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[3px]"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#141926] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-[15px] font-bold text-slate-900 dark:text-white">
                  {session.groupName} — darsni yakunlash
                </h4>
                <p className="mt-1 text-[12.5px] text-slate-500 dark:text-slate-400">
                  Joriy mavzu: <strong className="text-indigo-600 dark:text-indigo-300">Unit {activeUnitNum}</strong>
                  {remainingSec > 60 ? ` · Qolgan vaqt: ${formatCountdownHMS(remainingSec)}` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Yopish"
                onClick={() => setConfirmOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                data-testid="btn-confirm-unit-and-finish"
                disabled={finishing}
                onClick={() =>
                  handleFinishSession(session, false, {
                    advanceToNextUnit: true,
                    confirmedUnits: [activeUnitNum],
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[13px] font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 size={15} />
                <span>Unit {activeUnitNum} o&apos;tildi · Keyingi Unitga o&apos;tish</span>
              </button>

              <button
                type="button"
                data-testid="btn-finish-only-no-advance"
                disabled={finishing}
                onClick={() =>
                  handleFinishSession(session, false, {
                    advanceToNextUnit: false,
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 h-9 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-white/[0.04] text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition cursor-pointer disabled:opacity-50"
              >
                <span>Faqat darsni yopish (Unit {activeUnitNum} da qolish)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {completionToast && (
        <div
          id="liveLessonFinishedToast"
          data-testid="live-lesson-finished-toast"
          role="status"
          aria-live="polite"
          className="fixed top-[72px] right-5 z-[1500] w-[calc(100vw-32px)] max-w-[380px] rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#141926] p-4 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <strong className="text-[13.5px] font-bold text-slate-900 dark:text-white leading-snug">
                  {completionToast.title}
                </strong>
                <button
                  type="button"
                  aria-label="Yopish"
                  onClick={() => setCompletionToast(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
              <p className="mt-1 text-[12.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {completionToast.nextUnit
                  ? `Keyingi dars: Unit ${completionToast.nextUnit}. Jurnal va davomatni tekshirib qo'yishingiz mumkin.`
                  : "Dars yakunlandi. Jurnal va davomatni tekshirib qo'yishingiz mumkin."}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCompletionToast(null);
                    navigate('/app/journal');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer"
                >
                  <BellRing size={13} />
                  <span>Jurnalga o&apos;tish</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompletionToast(null)}
                  className="rounded-xl border border-slate-200 dark:border-white/10 px-3 py-1.5 text-[12px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                >
                  Yopish
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
