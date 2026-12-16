import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  HelpCircle,
  Check,
  X,
  ArrowLeft,
  ArrowRight,
  Film,
  Gem,
  Coins,
  Trophy,
  Volume2,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { calculateDictationSimilarity } from './studentLearningUtils';
import ExerciseResultRankingModal from './components/ExerciseResultRankingModal';
import { useTheme } from '../../shared/hooks/useTheme';

function playSegmentTts(text, rate = 1, onEnd) {
  if (typeof window === 'undefined' || !window.speechSynthesis || !text) {
    onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    u.onend = () => onEnd?.();
    u.onerror = () => onEnd?.();
    window.speechSynthesis.speak(u);
  } catch {
    onEnd?.();
  }
}

export default function MovieDictationPlayer({ movie, onBack }) {
  const { isDark } = useTheme();
  const videoRef = useRef(null);

  const [detail, setDetail] = useState(movie);
  const [segIndex, setSegIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [slowMode, setSlowMode] = useState(false);
  const [awaitingInput, setAwaitingInput] = useState(true);
  const [checkResult, setCheckResult] = useState(null);
  const [hintText, setHintText] = useState('');
  const [completedAll, setCompletedAll] = useState(false);
  const sessionStartedAtRef = useRef(Date.now());

  useEffect(() => {
    let active = true;
    if (!movie?.id) return undefined;
    studentApi
      .getMovieDictation(movie.id)
      .then((res) => {
        if (!active) return;
        if (res?.movie?.segments?.length) {
          setDetail(res.movie);
        } else if (Array.isArray(res?.segments) && res.segments.length) {
          setDetail({ ...movie, ...res });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [movie]);

  const segments = detail?.segments || [];
  const currentSeg = segments[segIndex] || null;
  const hasRealVideo = Boolean(detail?.videoUrl);

  // Auto-pause <video> precisely at current segment endSec
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !hasRealVideo || !currentSeg) return undefined;

    const handleTimeUpdate = () => {
      if (el.currentTime >= Number(currentSeg.endSec || 0)) {
        el.pause();
        setIsPlaying(false);
        setAwaitingInput(true);
      }
    };

    el.addEventListener('timeupdate', handleTimeUpdate);
    return () => el.removeEventListener('timeupdate', handleTimeUpdate);
  }, [hasRealVideo, currentSeg]);

  const playCurrentSegment = (useSlow = slowMode) => {
    if (!currentSeg) return;
    setIsPlaying(true);
    setAwaitingInput(false);

    if (hasRealVideo && videoRef.current) {
      const el = videoRef.current;
      el.playbackRate = useSlow ? 0.75 : 1;
      el.currentTime = Number(currentSeg.startSec || 0);
      el.play().catch(() => {
        setIsPlaying(false);
        setAwaitingInput(true);
      });
      return;
    }

    playSegmentTts(currentSeg.textEn, useSlow ? 0.75 : 0.98, () => {
      setIsPlaying(false);
      setAwaitingInput(true);
    });
  };

  const handlePause = () => {
    if (hasRealVideo && videoRef.current) {
      videoRef.current.pause();
    } else if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setAwaitingInput(true);
  };

  const handleHintWord = () => {
    if (!currentSeg) return;
    const sim = calculateDictationSimilarity(currentSeg.textEn, typed, 85);
    if (sim.hintNextWord) {
      setHintText(`Keyingi so‘z yordami: "${sim.hintNextWord}"`);
    }
  };

  const handleVerify = async () => {
    if (!currentSeg || !typed.trim()) return;
    let res;
    try {
      const apiRes = await studentApi.checkMovieSegment(detail.id, {
        segmentId: currentSeg.id,
        typedText: typed,
      });
      if (typeof apiRes?.passed === 'boolean') {
        res = {
          passed: apiRes.passed,
          accuracyPct: apiRes.accuracyPct ?? (apiRes.passed ? 100 : 60),
          hintNextWord: apiRes.hintNextWord || '',
        };
      }
    } catch {
      res = null;
    }

    if (!res) {
      res = calculateDictationSimilarity(currentSeg.textEn, typed, 85);
    }

    setCheckResult(res);
  };

  const handleContinueNext = () => {
    if (segIndex + 1 < segments.length) {
      const nextIdx = segIndex + 1;
      setSegIndex(nextIdx);
      setTyped('');
      setCheckResult(null);
      setHintText('');
      setAwaitingInput(true);
      const nextSeg = segments[nextIdx];
      if (nextSeg) {
        window.setTimeout(() => {
          setIsPlaying(true);
          if (hasRealVideo && videoRef.current) {
            videoRef.current.currentTime = Number(nextSeg.startSec || 0);
            videoRef.current.playbackRate = slowMode ? 0.75 : 1;
            videoRef.current.play().catch(() => setIsPlaying(false));
          } else {
            playSegmentTts(nextSeg.textEn, slowMode ? 0.75 : 0.98, () => {
              setIsPlaying(false);
              setAwaitingInput(true);
            });
          }
        }, 120);
      }
    } else {
      setCompletedAll(true);
    }
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  if (completedAll) {
    const elapsedSec = Math.max(8, Math.round((Date.now() - sessionStartedAtRef.current) / 1000));
    return (
      <ExerciseResultRankingModal
        title={detail.title}
        accuracyPct={100}
        correctCount={segments.length}
        totalCount={Math.max(1, segments.length)}
        elapsedSec={elapsedSec}
        crystalsEarned={detail.rewardCrystals || 40}
        coinsEarned={detail.rewardCoins || 25}
        rankDelta={2}
        primaryCtaLabel="Kutubxonaga qaytish"
        onPrimaryAction={onBack}
      />
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5" data-testid="movie-dictation-player">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
        >
          <ArrowLeft size={15} />
          <span>Orqaga</span>
        </button>
        <div className="text-xs font-semibold tabular-nums">
          Jumla {segIndex + 1} / {segments.length}
        </div>
      </div>

      {/* Video / Interactive Cinema Viewport */}
      <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
        <div className="bg-[#070C18] text-white relative aspect-video max-h-[300px] w-full flex flex-col items-center justify-center p-6">
          {hasRealVideo ? (
            <video
              ref={videoRef}
              src={detail.videoUrl}
              className="w-full h-full object-contain"
              playsInline
            />
          ) : (
            <div className="text-center space-y-3 max-w-md">
              <div className="w-14 h-14 rounded-2xl bg-blue-600/20 border border-blue-500/35 text-blue-400 flex items-center justify-center mx-auto">
                {isPlaying ? <Volume2 size={26} /> : <Film size={26} />}
              </div>
              <div>
                <div className="text-xs font-semibold text-blue-400 uppercase tracking-wide">
                  {detail.level} · {currentSeg?.speaker || 'Dialog'}
                </div>
                <h2 className="text-base sm:text-lg font-semibold mt-1">{detail.title}</h2>
                <p className="text-xs text-slate-300 mt-1">
                  {isPlaying
                    ? 'Jumla ijro etilmoqda — diqqat bilan tinglang...'
                    : awaitingInput
                      ? 'Video jumla oxirida avtomatik to‘xtadi. Eshitgan gapingizni pastga yozing.'
                      : 'Eshitish uchun "Ijro etish" tugmasini bosing.'}
                </p>
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                Segment: {currentSeg?.startSec}s — {currentSeg?.endSec}s
              </div>
            </div>
          )}
        </div>

        {/* Playback Controls */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-2 border-t border-current/10">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={isPlaying ? handlePause : () => playCurrentSegment(slowMode)}
              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? 'Pauza' : 'Qayta eshitish'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextSlow = !slowMode;
                setSlowMode(nextSlow);
                playCurrentSegment(nextSlow);
              }}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold ${
                slowMode ? 'border-blue-500 bg-blue-600/12 text-blue-500' : softBg
              }`}
            >
              0.75x sekin
            </button>

            <button
              type="button"
              onClick={handleHintWord}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${softBg}`}
            >
              <HelpCircle size={14} className="text-amber-500" />
              <span>1 ta so&apos;z yordam</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setTyped('');
              setCheckResult(null);
              setHintText('');
              playCurrentSegment(slowMode);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${muted} ${softBg}`}
          >
            <RotateCcw size={13} />
            <span>Boshidan</span>
          </button>
        </div>
      </div>

      {/* Dictation Input & Verification */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div>
          <label htmlFor="movie-dictation-input" className="text-sm font-semibold block">
            Eshitgan inglizcha jumlangizni yozing
          </label>
          <p className={`text-xs mt-0.5 ${muted}`}>
            85% va undan yuqori aniqlik bilan keyingi kadr ochiladi
          </p>
        </div>

        {hintText && (
          <div className={`rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-500`}>
            {hintText}
          </div>
        )}

        <textarea
          id="movie-dictation-input"
          rows={3}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            if (checkResult && !checkResult.passed) setCheckResult(null);
          }}
          placeholder="Masalan: I am the type of person who finds the answer."
          className={`w-full rounded-xl border p-3.5 text-sm outline-none focus:border-blue-500 ${softBg}`}
        />

        {checkResult && (
          <div
            className={`rounded-xl border p-4 space-y-2 ${
              checkResult.passed
                ? isDark
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-emerald-50 border-emerald-200'
                : isDark
                  ? 'bg-rose-500/10 border-rose-500/30'
                  : 'bg-rose-50 border-rose-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span className="inline-flex items-center gap-1.5">
                {checkResult.passed ? (
                  <>
                    <Check size={16} className="text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">Ajoyib! Keyingi kadr ochildi</span>
                  </>
                ) : (
                  <>
                    <X size={16} className="text-rose-500" />
                    <span className="text-rose-600 dark:text-rose-400">
                      Yana bir bor eshitib to&apos;g&apos;rilab ko&apos;ring
                    </span>
                  </>
                )}
              </span>
              <span className="tabular-nums text-xs">{checkResult.accuracyPct}% aniqlik</span>
            </div>

            {checkResult.passed && currentSeg && (
              <div className="space-y-1 text-xs pt-1 border-t border-current/10">
                <div className="font-semibold">{currentSeg.textEn}</div>
                <div className={muted}>{currentSeg.translationUz}</div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          {!checkResult?.passed ? (
            <button
              type="button"
              disabled={!typed.trim()}
              onClick={handleVerify}
              className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold"
            >
              Tekshirish
            </button>
          ) : (
            <button
              type="button"
              onClick={handleContinueNext}
              className="h-10 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <span>{segIndex + 1 < segments.length ? 'Keyingi kadrga o‘tish' : 'Yakunlash'}</span>
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
