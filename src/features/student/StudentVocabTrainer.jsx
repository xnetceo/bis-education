import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Mic,
  MicOff,
  Timer,
  Check,
  X,
  ArrowRight,
  RotateCcw,
  Loader2,
  BookOpen,
  List,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import {
  calculateDictationSimilarity,
  computeSrsBoxTransition,
  getSrsBoxMeta,
} from './studentLearningUtils';
import { useTheme } from '../../shared/hooks/useTheme';

const MODES = [
  { id: 'audio', label: 'Eshitib yozish (Audio)' },
  { id: 'mic', label: 'Ovozli aytish (Mic)' },
  { id: 'context', label: "Gapda qo'llash" },
  { id: 'blitz', label: 'Blits-test (8s)' },
];

function speakWord(text, rate = 0.92) {
  if (typeof window === 'undefined' || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore on unsupported browsers
  }
}

export default function StudentVocabTrainer({ unitKey = '' }) {
  const { isDark } = useTheme();
  const [mode, setMode] = useState('audio');
  const [words, setWords] = useState([]);
  const [bookMeta, setBookMeta] = useState({ bookId: '', bookTitle: '' });
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [showList, setShowList] = useState(false);
  const [idx, setIdx] = useState(0);
  const [typed, setTyped] = useState('');
  const [listening, setListening] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [blitzLeft, setBlitzLeft] = useState(8);
  const recognitionRef = useRef(null);

  const parsedUnitNumber = (() => {
    const m = String(unitKey || '').match(/(\d+)/);
    return m ? Math.max(1, Number(m[1]) || 1) : 1;
  })();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setGenError('');
    studentApi
      .getVocabSession({ unitNumber: parsedUnitNumber, unitKey, mode })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.cards)
          ? res.cards
          : Array.isArray(res?.words)
            ? res.words
            : [];
        setBookMeta({ bookId: res?.bookId || '', bookTitle: res?.bookTitle || '' });
        setWords(list);
      })
      .catch(() => {
        if (active) setWords([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [unitKey, parsedUnitNumber, mode]);

  const handleGenerateFromBook = async () => {
    if (!bookMeta.bookId || generating) return;
    setGenerating(true);
    setGenError('');
    try {
      const token = localStorage.getItem('bis_access_token') || '';
      const r = await fetch(
        resolveApiUrl(`/api/books/${encodeURIComponent(bookMeta.bookId)}/units/${parsedUnitNumber}/vocab/generate`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ bookTitle: bookMeta.bookTitle }),
        }
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data?.ok) {
        throw new Error(data?.error || "So'zlar tuzib bo'lmadi.");
      }
      const nextRes = await studentApi.getVocabSession({ unitNumber: parsedUnitNumber, unitKey, mode });
      const list = Array.isArray(nextRes?.cards) ? nextRes.cards : Array.isArray(data?.items) ? data.items : [];
      setWords(list);
      setIdx(0);
    } catch (err) {
      setGenError(err?.message || "Lug'atni yuklashda xatolik.");
    } finally {
      setGenerating(false);
    }
  };

  const current = words.length > 0 ? words[idx % words.length] : null;
  const srsMeta = getSrsBoxMeta(current?.srsBox || 0);

  // 8-second countdown timer in Blitz mode
  useEffect(() => {
    if (mode !== 'blitz' || feedback) return undefined;
    setBlitzLeft(8);
    const id = window.setInterval(() => {
      setBlitzLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          handleEvaluate(false, 'Vaqt tugadi');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, idx, feedback]);

  const handleEvaluate = (isCorrect, note = '') => {
    if (!current || feedback) return;
    const nextState = computeSrsBoxTransition(current.srsBox || 0, isCorrect);
    setWords((prev) =>
      prev.map((w) => (w.id === current.id ? { ...w, srsBox: nextState.box } : w))
    );
    setFeedback({
      isCorrect,
      nextLabel: nextState.labelUz,
      note,
    });
    const apiMode =
      mode === 'mic' ? 'speak_recall' : mode === 'context' ? 'context' : 'audio_type';
    studentApi
      .verifyVocab({
        wordId: current.id,
        word: current.word,
        expectedWord: current.word,
        translationUz: current.translationUz || current.uz || '',
        studentInput: typed.trim() || (isCorrect ? current.word : ''),
        answer: typed.trim() || (isCorrect ? current.word : ''),
        unitNumber: Number(current.unitNumber) || parsedUnitNumber,
        mode: apiMode,
        isCorrect,
        nextBox: nextState.box,
      })
      .catch(() => {});
  };

  const handleCheckTyped = () => {
    if (!current || !typed.trim()) return;
    const res = calculateDictationSimilarity(current.word, typed, 85);
    handleEvaluate(res.passed, `Aniqlik: ${res.accuracyPct}%`);
  };

  const handleStartMic = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setFeedback({
        isCorrect: false,
        nextLabel: srsMeta.labelUz,
        note: "Brauzerda mikrofon aniqlanmadi. Pastdagi maydonga so'zni yozib tekshiring.",
      });
      return;
    }
    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        setTyped(transcript);
        const res = calculateDictationSimilarity(current.word, transcript, 80);
        handleEvaluate(res.passed, `Eshitildi: "${transcript}" (${res.accuracyPct}%)`);
        setListening(false);
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleNext = () => {
    setIdx((i) => (i + 1) % words.length);
    setTyped('');
    setFeedback(null);
    setBlitzLeft(8);
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-5" data-testid="student-vocab-trainer">
      {/* Mode Switcher + EN/UZ List Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setShowList(false);
                setTyped('');
                setFeedback(null);
              }}
              className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                !showList && mode === m.id
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : cardBg
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {words.length > 0 && (
          <button
            type="button"
            onClick={() => setShowList((v) => !v)}
            className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              showList ? 'border-blue-500 bg-blue-600 text-white' : cardBg
            }`}
          >
            <List size={14} />
            <span>EN–UZ jadval ({words.length})</span>
          </button>
        )}
      </div>

      {/* Honest Loading / Empty State (ZERO hardcoded demo words!) */}
      {loading && (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg} ${muted}`}>
          <Loader2 size={18} className="animate-spin inline mr-2" />
          Darslik lug&apos;ati yuklanmoqda...
        </div>
      )}

      {!loading && words.length === 0 && (
        <div className={`rounded-2xl border p-8 text-center space-y-3 max-w-xl mx-auto ${cardBg}`}>
          <BookOpen size={24} className={`mx-auto ${muted}`} />
          <div className="text-sm font-semibold">
            {bookMeta.bookTitle
              ? `${bookMeta.bookTitle} — Unit ${parsedUnitNumber} uchun so'zlar hali tuzilmagan`
              : "Ushbu bo'lim uchun darslik so'zlari hali tuzilmagan"}
          </div>
          <p className={`text-xs ${muted}`}>
            Darslik sahifalaridan haqiqiy inglizcha–o&apos;zbekcha lug&apos;atni avtomatik chiqarib oling.
          </p>
          {genError && <div className="text-xs text-rose-500 font-medium">{genError}</div>}
          {bookMeta.bookId && (
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateFromBook}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {generating && <Loader2 size={14} className="animate-spin" />}
              <span>{generating ? "Tuzilmoqda..." : "Unit lug'atini tuzish"}</span>
            </button>
          )}
        </div>
      )}

      {/* Side-by-side EN–UZ Dictionary Table */}
      {!loading && showList && words.length > 0 && (
        <div className={`rounded-2xl border overflow-hidden max-w-3xl mx-auto ${cardBg}`}>
          <div className={`px-4 py-3 border-b text-xs font-semibold flex items-center justify-between ${isDark ? 'border-white/[0.08]' : 'border-slate-200'}`}>
            <span>{bookMeta.bookTitle || 'Darslik'} — Unit {parsedUnitNumber} (EN ↔ UZ)</span>
            <span className={muted}>{words.length} ta so&apos;z</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className={`border-b ${isDark ? 'border-white/[0.08] bg-white/[0.02]' : 'border-slate-200 bg-slate-50'}`}>
                  <th className="text-left px-4 py-2.5 font-semibold">English</th>
                  <th className="text-left px-4 py-2.5 font-semibold">O&apos;zbekcha</th>
                  <th className="text-right px-4 py-2.5 font-semibold w-20">Audio</th>
                </tr>
              </thead>
              <tbody>
                {words.map((w) => (
                  <tr key={w.id || w.word} className={`border-b last:border-b-0 ${isDark ? 'border-white/[0.06]' : 'border-slate-100'}`}>
                    <td className="px-4 py-2.5 font-semibold">
                      {w.word}
                      {w.phonetic && <span className={`ml-2 font-normal text-[11px] ${muted}`}>{w.phonetic}</span>}
                    </td>
                    <td className="px-4 py-2.5">{w.translationUz}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => speakWord(w.word, 0.92)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-500/25 text-blue-500 hover:bg-blue-500/10 cursor-pointer"
                        aria-label={`${w.word} talaffuzi`}
                      >
                        <Volume2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Active Vocab Card */}
      {!loading && !showList && current && (
        <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 max-w-2xl mx-auto ${cardBg}`}>
          {/* Top metadata: Progress + SRS status */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className={`font-medium tabular-nums ${muted}`}>
              So&apos;z {(idx % words.length) + 1}/{words.length}
            </span>

            <div className="flex items-center gap-2">
              {mode === 'blitz' && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                    blitzLeft <= 3 ? 'text-rose-500' : 'text-amber-500'
                  }`}
                >
                  <Timer size={14} />
                  <span>{blitzLeft}s</span>
                </span>
              )}
              <span
                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                  srsMeta.mastered
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-500'
                    : softBg
                }`}
              >
                SRS: {srsMeta.labelUz}
              </span>
            </div>
          </div>

          {/* SRS Progression Strip */}
          <div className="grid grid-cols-4 gap-1.5">
            {['Yangi', '1-kun', '3-kun', 'Yodlandi ✓'].map((stepLabel, stepIdx) => (
              <div key={stepLabel} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full ${
                    stepIdx <= (current.srsBox || 0)
                      ? 'bg-emerald-500'
                      : isDark
                        ? 'bg-white/10'
                        : 'bg-slate-200'
                  }`}
                />
                <div className={`text-[10px] text-center ${muted}`}>{stepLabel}</div>
              </div>
            ))}
          </div>

          {/* Mode 1: Audio Dictation */}
          {mode === 'audio' && (
            <div className="space-y-4">
              <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${softBg}`}>
                <div>
                  <div className={`text-xs ${muted}`}>Tarjimasi</div>
                  <div className="text-base font-semibold mt-0.5">{current.translationUz}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => speakWord(current.word, 0.95)}
                    className="h-10 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Volume2 size={15} />
                    <span>Eshitish</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => speakWord(current.word, 0.68)}
                    className={`h-10 px-3 rounded-lg border text-xs font-semibold ${cardBg}`}
                  >
                    0.7x sekin
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={Boolean(feedback)}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && typed.trim() && !feedback) handleCheckTyped();
                  }}
                  placeholder="Eshitgan inglizcha so'zni yozing..."
                  className={`flex-1 h-11 px-3.5 rounded-lg border text-sm outline-none focus:border-blue-500 ${softBg}`}
                />
                <button
                  type="button"
                  disabled={!typed.trim() || Boolean(feedback)}
                  onClick={handleCheckTyped}
                  className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold"
                >
                  Tekshirish
                </button>
              </div>
            </div>
          )}

          {/* Mode 2: Voice Pronunciation (Mic) */}
          {mode === 'mic' && (
            <div className="space-y-4 text-center">
              <div className={`rounded-xl border p-5 space-y-1.5 ${softBg}`}>
                <div className="text-2xl font-semibold tracking-tight">{current.word}</div>
                <div className={`text-xs font-mono ${muted}`}>{current.phonetic}</div>
                <div className="text-sm text-blue-500 font-medium">{current.translationUz}</div>
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => speakWord(current.word)}
                    className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
                  >
                    <Volume2 size={14} className="text-blue-500" />
                    <span>Namuna talaffuz</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-center gap-3">
                <button
                  type="button"
                  disabled={Boolean(feedback)}
                  onClick={listening ? () => recognitionRef.current?.stop() : handleStartMic}
                  className={`h-12 px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2 ${
                    listening
                      ? 'bg-rose-600 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {listening ? <MicOff size={17} /> : <Mic size={17} />}
                  <span>{listening ? 'Tinglanmoqda...' : 'Mikrofonni bosib ayting'}</span>
                </button>

                <div className="w-full flex gap-2">
                  <input
                    type="text"
                    disabled={Boolean(feedback)}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="Yoki matn ko'rinishida tekshiring..."
                    className={`flex-1 h-10 px-3 rounded-lg border text-xs outline-none focus:border-blue-500 ${softBg}`}
                  />
                  <button
                    type="button"
                    disabled={!typed.trim() || Boolean(feedback)}
                    onClick={handleCheckTyped}
                    className={`h-10 px-4 rounded-lg border text-xs font-semibold ${cardBg}`}
                  >
                    Tekshirish
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Mode 3: Context Gap Fill */}
          {mode === 'context' && (
            <div className="space-y-4">
              <div className={`rounded-xl border p-4 space-y-1.5 ${softBg}`}>
                <div className={`text-xs ${muted}`}>Gapdagi bo&apos;sh joyni to&apos;ldiring ({current.translationUz})</div>
                <div className="text-base font-semibold">{current.exampleEn}</div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={Boolean(feedback)}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && typed.trim() && !feedback) handleCheckTyped();
                  }}
                  placeholder="Mos so'zni yozing..."
                  className={`flex-1 h-11 px-3.5 rounded-lg border text-sm outline-none focus:border-blue-500 ${softBg}`}
                />
                <button
                  type="button"
                  disabled={!typed.trim() || Boolean(feedback)}
                  onClick={handleCheckTyped}
                  className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold"
                >
                  Tekshirish
                </button>
              </div>
            </div>
          )}

          {/* Mode 4: Blitz 8s Multiple Choice */}
          {mode === 'blitz' && (
            <div className="space-y-4">
              <div className={`rounded-xl border p-5 text-center ${softBg}`}>
                <div className="text-2xl font-semibold">{current.word}</div>
                <div className={`text-xs font-mono mt-1 ${muted}`}>{current.phonetic}</div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {((Array.isArray(current.optionsUz) && current.optionsUz.length > 0)
                  ? current.optionsUz
                  : [
                      current.translationUz,
                      ...words
                        .filter((w) => w.translationUz && w.translationUz !== current.translationUz)
                        .map((w) => w.translationUz)
                        .slice(0, 3),
                    ]
                ).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={Boolean(feedback)}
                    onClick={() => handleEvaluate(opt === current.translationUz)}
                    className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-left text-sm font-medium transition-colors hover:border-blue-500/50 cursor-pointer ${softBg}`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Feedback */}
          {feedback && (
            <div
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                feedback.isCorrect
                  ? isDark
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-emerald-50 border-emerald-200'
                  : isDark
                    ? 'bg-rose-500/10 border-rose-500/30'
                    : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  {feedback.isCorrect ? (
                    <>
                      <Check size={16} className="text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Ajoyib! SRS holati: {feedback.nextLabel}
                      </span>
                    </>
                  ) : (
                    <>
                      <X size={16} className="text-rose-500" />
                      <span className="text-rose-600 dark:text-rose-400">
                        To&apos;g&apos;ri javob: {current.word} — {current.translationUz}
                      </span>
                    </>
                  )}
                </div>
                {feedback.note && <div className={`text-xs ${muted}`}>{feedback.note}</div>}
                <div className={`text-xs ${muted}`}>{current.fullExampleEn}</div>
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <span>Keyingi so&apos;z</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}

          {!feedback && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleNext}
                className={`text-xs font-medium inline-flex items-center gap-1 ${muted}`}
              >
                <RotateCcw size={13} />
                <span>O&apos;tkazib yuborish</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
