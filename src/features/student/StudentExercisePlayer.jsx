import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Volume2,
  Clock,
  Coffee,
  Train,
  BookOpen,
  Moon,
  RotateCcw,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import {
  DEMO_UNIT_EXERCISES,
  evaluateExerciseAnswer,
  computeUnitRewards,
} from './studentLearningUtils';
import { useTheme } from '../../shared/hooks/useTheme';
import {
  FeedbackSheet,
  SegmentedProgress,
  TactileButton,
} from './components/StudentPrimitives';
import ExerciseResultRankingModal from './components/ExerciseResultRankingModal';

const PICTURE_ICONS = {
  coffee: Coffee,
  train: Train,
  book: BookOpen,
  moon: Moon,
};

function speakEnglish(text, rate = 0.95) {
  if (typeof window === 'undefined' || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported environments
  }
}

export default function StudentExercisePlayer({
  unitKey,
  unitTitle,
  isExam = false,
  onExit,
  onCompleted,
}) {
  const { isDark } = useTheme();
  const navigate = useNavigate();

  const [sessionTitle, setSessionTitle] = useState(unitTitle || 'Mashqlar');
  const [exercises, setExercises] = useState([]);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Per-question user input state
  const [selectedChoice, setSelectedChoice] = useState('');
  const [builtWords, setBuiltWords] = useState([]);
  const [textInput, setTextInput] = useState('');
  const [matchLeft, setMatchLeft] = useState(null);
  const [matchPairs, setMatchPairs] = useState({});

  // Check state
  const [checked, setChecked] = useState(null);
  const [answersLog, setAnswersLog] = useState([]);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    studentApi
      .getUnitExercises(unitKey)
      .then((res) => {
        if (!active) return;
        const apiList = Array.isArray(res?.pack?.exercises)
          ? res.pack.exercises
          : Array.isArray(res?.exercises)
            ? res.exercises
            : [];
        if (apiList.length > 0) {
          setExercises(apiList);
          setSessionTitle(res?.pack?.title || res?.title || unitTitle || 'Mashqlar');
        } else {
          const fallback = DEMO_UNIT_EXERCISES[unitKey] || DEMO_UNIT_EXERCISES.default;
          setExercises(fallback.exercises);
          setSessionTitle(unitTitle || fallback.title);
        }
      })
      .catch(() => {
        if (!active) return;
        const fallback = DEMO_UNIT_EXERCISES[unitKey] || DEMO_UNIT_EXERCISES.default;
        setExercises(fallback.exercises);
        setSessionTitle(unitTitle || fallback.title);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [unitKey, unitTitle]);

  useEffect(() => {
    if (loading || finished) return undefined;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [loading, finished]);

  const current = exercises[index] || null;

  const shuffledRights = useMemo(() => {
    if (!current || current.type !== 'matching' || !Array.isArray(current.pairs)) return [];
    const items = current.pairs.map((p) => p.right);
    return [...items].reverse();
  }, [current]);

  const resetInputs = () => {
    setSelectedChoice('');
    setBuiltWords([]);
    setTextInput('');
    setMatchLeft(null);
    setMatchPairs({});
    setChecked(null);
  };

  const getCurrentAnswer = () => {
    if (!current) return '';
    if (current.type === 'sentence_build') return builtWords.map((w) => w.word);
    if (current.type === 'sentence_correct' || current.type === 'fill_blank') return textInput;
    if (current.type === 'matching') return matchPairs;
    return selectedChoice;
  };

  const canCheck = useMemo(() => {
    if (!current || checked) return false;
    if (current.type === 'sentence_build') return builtWords.length > 0;
    if (current.type === 'sentence_correct' || current.type === 'fill_blank') {
      return textInput.trim().length > 0;
    }
    if (current.type === 'matching') {
      return Object.keys(matchPairs).length === (current.pairs?.length || 0);
    }
    return Boolean(selectedChoice);
  }, [current, checked, builtWords, textInput, matchPairs, selectedChoice]);

  const handleCheck = () => {
    if (!current || checked) return;
    const answer = getCurrentAnswer();
    const result = evaluateExerciseAnswer(current, answer);
    setChecked(result);
    setAnswersLog((prev) => [
      ...prev,
      { exerciseId: current.id, answer, isCorrect: result.isCorrect },
    ]);
    if (result.isCorrect) {
      setCorrectCount((c) => c + 1);
    }

    studentApi
      .submitUnitAttempt(unitKey, {
        exerciseId: current.id,
        answer,
        isCorrect: result.isCorrect,
      })
      .catch(() => {
        // Non-blocking audit
      });
  };

  const handleNext = () => {
    if (index + 1 < exercises.length) {
      setIndex((i) => i + 1);
      resetInputs();
      return;
    }

    const rewards = computeUnitRewards({
      correctCount,
      totalCount: exercises.length,
      isExam,
    });
    setFinished(true);
    studentApi
      .completeUnit(unitKey, {
        answers: answersLog,
        correctCount,
        totalCount: exercises.length,
        elapsedSec,
        ...rewards,
      })
      .catch(() => {
        // Graceful fallback
      });
    onCompleted?.(unitKey, rewards);
  };

  const handleAskWhiteboard = () => {
    if (!current) return;
    navigate('/student/whiteboard', {
      state: {
        question: `${current.prompt} ${current.sentence || ''} (To'g'ri javob: ${checked?.correctDisplay || ''})`,
        topic: current.topicTag || sessionTitle,
      },
    });
  };

  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="student-card p-8 text-center text-sm text-[var(--st-text-muted)]">
        Mashqlar yuklanmoqda...
      </div>
    );
  }

  if (finished) {
    const rewards = computeUnitRewards({
      correctCount,
      totalCount: exercises.length,
      isExam,
    });
    return (
      <div data-testid="exercise-results">
        <ExerciseResultRankingModal
          title={sessionTitle}
          accuracyPct={rewards.accuracyPct}
          correctCount={correctCount}
          totalCount={exercises.length}
          elapsedSec={elapsedSec}
          crystalsEarned={rewards.crystals}
          coinsEarned={rewards.coins}
          rankDelta={rewards.accuracyPct >= 75 ? 2 : 1}
          primaryCtaLabel="Yo‘lga qaytish"
          onPrimaryAction={onExit}
        />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5" data-testid="student-exercise-player">
      {/* Top Tactile Progress Header */}
      <div className="flex items-center justify-between gap-3">
        <TactileButton variant="ghost" size="sm" onClick={onExit}>
          <ArrowLeft size={15} />
          <span>Orqaga</span>
        </TactileButton>

        <div className="flex-1 min-w-0">
          <SegmentedProgress
            total={exercises.length || 1}
            current={index + (checked ? 1 : 0)}
            isDark={isDark}
          />
        </div>

        <div className={`text-xs font-bold tabular-nums inline-flex items-center gap-1.5 shrink-0 ${muted}`}>
          <Clock size={14} />
          <span>{formatTimer(elapsedSec)}</span>
          <span>·</span>
          <span>
            {index + 1}/{exercises.length}
          </span>
        </div>
      </div>

      {/* Exercise Card */}
      {current && (
        <div className="student-card p-5 sm:p-6 space-y-5">
          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--st-blue)]">
              {sessionTitle} · {current.topicTag}
            </div>
            <h2
              className="text-base sm:text-lg font-extrabold leading-snug tracking-[-0.015em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              {current.prompt}
            </h2>
          </div>

          {/* 1. Picture Choice with Audio */}
          {current.type === 'picture_choice' && (
            <div className="space-y-4">
              {current.audioText && (
                <TactileButton
                  variant="ghost"
                  size="sm"
                  onClick={() => speakEnglish(current.audioText)}
                >
                  <Volume2 size={16} className="text-[var(--st-blue)]" />
                  <span>Audioni eshitish</span>
                </TactileButton>
              )}
              <div className="grid grid-cols-2 gap-3">
                {(current.options || []).map((opt) => {
                  const Icon = PICTURE_ICONS[opt.icon] || BookOpen;
                  const active = selectedChoice === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(checked)}
                      onClick={() => setSelectedChoice(opt.id)}
                      className={`rounded-2xl border-2 p-4 text-left transition-all ${
                        active
                          ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)]'
                          : softBg
                      }`}
                    >
                      <Icon size={24} strokeWidth={1.7} className="text-[var(--st-blue)] mb-2.5" />
                      <div className="text-sm font-bold">{opt.label}</div>
                      {opt.sublabel && <div className={`text-xs mt-0.5 ${muted}`}>{opt.sublabel}</div>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Sentence Build (Word Tiles) */}
          {current.type === 'sentence_build' && (
            <div className="space-y-4">
              <div className={`min-h-[68px] rounded-2xl border p-3 flex flex-wrap gap-2 items-center ${softBg}`}>
                {builtWords.length === 0 ? (
                  <span className={`text-xs ${muted}`}>Pastdagi so&apos;zlarni ketma-ket bosing...</span>
                ) : (
                  builtWords.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      disabled={Boolean(checked)}
                      onClick={() => setBuiltWords((prev) => prev.filter((w) => w.key !== item.key))}
                      className="h-9 px-3.5 rounded-xl bg-[var(--st-blue)] text-white text-sm font-bold border-b-2 border-[#1D4ED8]"
                    >
                      {item.word}
                    </button>
                  ))
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {(current.tiles || []).map((word, tileIdx) => {
                  const tileKey = `${tileIdx}-${word}`;
                  const used = builtWords.some((w) => w.key === tileKey);
                  return (
                    <button
                      key={tileKey}
                      type="button"
                      disabled={used || Boolean(checked)}
                      onClick={() => setBuiltWords((prev) => [...prev, { key: tileKey, word }])}
                      className={`h-10 px-3.5 rounded-xl border border-b-2 text-sm font-bold transition-opacity ${
                        used ? 'opacity-30' : softBg
                      }`}
                    >
                      {word}
                    </button>
                  );
                })}
                {builtWords.length > 0 && !checked && (
                  <button
                    type="button"
                    onClick={() => setBuiltWords([])}
                    className={`h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1 ${muted} ${softBg}`}
                  >
                    <RotateCcw size={13} />
                    <span>Tozalash</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. Sentence Correct & 4. Fill Blank */}
          {(current.type === 'sentence_correct' || current.type === 'fill_blank') && (
            <div className="space-y-3">
              {current.sentence && (
                <div
                  className={`rounded-2xl border p-3.5 text-sm font-semibold ${
                    isDark
                      ? 'bg-rose-500/[0.08] border-rose-500/25 text-rose-200'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {current.sentence}
                </div>
              )}
              <input
                type="text"
                disabled={Boolean(checked)}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canCheck) handleCheck();
                }}
                placeholder={
                  current.type === 'sentence_correct'
                    ? "To'g'ri gapni yozing..."
                    : "Bo'sh joyga so'zni yozing..."
                }
                className={`w-full h-12 px-4 rounded-2xl border text-sm font-medium outline-none focus:border-[var(--st-blue)] ${softBg}`}
              />
            </div>
          )}

          {/* 5. Multiple Choice */}
          {current.type === 'multiple_choice' && (
            <div className="space-y-2.5">
              {(current.options || []).map((opt) => {
                const active = selectedChoice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(checked)}
                    onClick={() => setSelectedChoice(opt.id)}
                    className={`w-full min-h-[50px] px-4 py-3 rounded-2xl border-2 text-left text-sm font-bold transition-all ${
                      active
                        ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)] text-[var(--st-blue)]'
                        : softBg
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* 6. Matching Pairs */}
          {current.type === 'matching' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                {(current.pairs || []).map((pair) => {
                  const isSelected = matchLeft === pair.id;
                  const pairedRight = matchPairs[pair.id];
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      disabled={Boolean(checked)}
                      onClick={() => setMatchLeft(pair.id)}
                      className={`w-full min-h-[46px] px-3.5 py-2 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)] text-[var(--st-blue)]'
                          : pairedRight
                            ? 'border-emerald-500/40 bg-emerald-500/[0.08]'
                            : softBg
                      }`}
                    >
                      <span>{pair.left}</span>
                      {pairedRight && <span className={`text-[11px] truncate ${muted}`}>→ {pairedRight}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2">
                {shuffledRights.map((rightText) => {
                  const usedBy = Object.entries(matchPairs).find(([, v]) => v === rightText)?.[0];
                  return (
                    <button
                      key={rightText}
                      type="button"
                      disabled={Boolean(checked) || !matchLeft}
                      onClick={() => {
                        if (!matchLeft) return;
                        setMatchPairs((prev) => {
                          const next = { ...prev };
                          Object.keys(next).forEach((k) => {
                            if (next[k] === rightText) delete next[k];
                          });
                          next[matchLeft] = rightText;
                          return next;
                        });
                        setMatchLeft(null);
                      }}
                      className={`w-full min-h-[46px] px-3.5 py-2 rounded-xl border-2 text-left text-xs font-bold ${
                        usedBy ? 'border-emerald-500/40 bg-emerald-500/[0.08]' : softBg
                      }`}
                    >
                      {rightText}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tactile Feedback Sheet OR Check CTA */}
          {checked ? (
            <FeedbackSheet
              isCorrect={Boolean(checked.isCorrect)}
              isDark={isDark}
              explanation={
                checked.isCorrect
                  ? current.explanationUz || "Ajoyib! To'g'ri javob."
                  : `To'g'ri variant: ${checked.correctDisplay}${current.explanationUz ? ` — ${current.explanationUz}` : ''}`
              }
              continueLabel={index + 1 < exercises.length ? 'Davom etish' : 'Natijani ko‘rish'}
              onContinue={handleNext}
              onExplainOnBoard={handleAskWhiteboard}
            />
          ) : (
            <div className="flex items-center justify-end pt-2 border-t border-[var(--st-border)]">
              <TactileButton
                variant="primary"
                size="lg"
                disabled={!canCheck}
                onClick={handleCheck}
              >
                <span>Tekshirish</span>
                <ArrowRight size={16} strokeWidth={2.2} />
              </TactileButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
