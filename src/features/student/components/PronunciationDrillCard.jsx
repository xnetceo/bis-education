import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Mic,
  Square,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Send,
} from 'lucide-react';
import { useTheme } from '../../../shared/hooks/useTheme';
import { resolveApiUrl } from '../../../shared/utils/apiBase';

export const VIRAL_PRONUNCIATION_WORDS = [
  {
    id: 'xiaomi',
    word: 'Xiaomi',
    meaningUz: 'smartfon brendi',
    highlightStart: 0,
    highlightEnd: 1,
    ruleChip: 'X = SH',
    syllables: 'SHAO-mee',
    syllableCount: 2,
    ipa: '/ˈʃaʊmi/',
    wrongSample: 'Ksiomi',
    explanationUz: "Bu so'zda 'X' harfi 'KS' emas, yumshoq 'SH' tovushi bilan o'qiladi.",
    accepted: ['xiaomi', 'shao mee', 'shaomee', 'shaomi', 'show me', 'showme'],
    traps: ['ksiomi', 'ksiaomi', 'ziaomi', 'syaomi'],
  },
  {
    id: 'wednesday',
    word: 'Wednesday',
    meaningUz: 'chorshanba',
    highlightStart: 2,
    highlightEnd: 4,
    ruleChip: 'D = jim',
    syllables: 'WENZ-day',
    syllableCount: 2,
    ipa: '/ˈwenzdeɪ/',
    wrongSample: 'Vednesdey',
    explanationUz: "O'rtadagi birinchi 'd' va 'e' o'qilmaydi — 'Vednesdey' emas, 'WENZ-day'.",
    accepted: ['wednesday', 'wenzday', 'wenz day', 'wensday'],
    traps: ['vednesdey', 'wed nes day', 'wednesdey'],
  },
  {
    id: 'comfortable',
    word: 'Comfortable',
    meaningUz: 'qulay, shinam',
    highlightStart: 4,
    highlightEnd: 6,
    ruleChip: 'OR = tushadi',
    syllables: 'KUMF-tuh-buhl',
    syllableCount: 3,
    ipa: '/ˈkʌmftəbəl/',
    wrongSample: 'Komforteybl',
    explanationUz: "To'rt emas, uch bo'g'inda qisqa 'KUMF-tuh-buhl' shaklida aytiladi.",
    accepted: ['comfortable', 'kumftabul', 'kumf tuh buhl', 'comftable'],
    traps: ['komforteybl', 'com for table'],
  },
  {
    id: 'colonel',
    word: 'Colonel',
    meaningUz: 'polkovnik',
    highlightStart: 1,
    highlightEnd: 4,
    ruleChip: 'OLO = UR',
    syllables: 'KUR-nuhl',
    syllableCount: 2,
    ipa: '/ˈkɜːrnəl/',
    wrongSample: 'Kolonel',
    explanationUz: "'Ko-lo-nel' deyilmaydi! Ingliz tilida 'kernel' (KUR-nuhl) kabi talaffuz qilinadi.",
    accepted: ['colonel', 'kernel', 'kurnul', 'kur nuhl'],
    traps: ['kolonel', 'co lo nel'],
  },
  {
    id: 'queue',
    word: 'Queue',
    meaningUz: 'navbat',
    highlightStart: 1,
    highlightEnd: 5,
    ruleChip: 'UEUE = jim',
    syllables: 'KYOO',
    syllableCount: 1,
    ipa: '/kjuː/',
    wrongSample: 'Kuyu',
    explanationUz: "Oxirgi 4 ta harf ('ueue') butunlay o'qilmaydi — xuddi 'Q' harfidek 'KYOO'.",
    accepted: ['queue', 'cue', 'q', 'kyoo'],
    traps: ['kuyu', 'kueue', 'kwewe'],
  },
  {
    id: 'recipe',
    word: 'Recipe',
    meaningUz: 'retsept',
    highlightStart: 5,
    highlightEnd: 6,
    ruleChip: 'E = EE',
    syllables: 'RES-uh-pee',
    syllableCount: 3,
    ipa: '/ˈresəpi/',
    wrongSample: 'Resayp',
    explanationUz: "Oxirgi 'e' harfi jim emas: 'Resayp' emas, 'RES-uh-pee' deb o'qiladi.",
    accepted: ['recipe', 'resuhpee', 'res uh pee', 'resipee'],
    traps: ['resayp', 'resip'],
  },
  {
    id: 'salmon',
    word: 'Salmon',
    meaningUz: 'losos baliq',
    highlightStart: 2,
    highlightEnd: 3,
    ruleChip: 'L = jim',
    syllables: 'SAM-uhn',
    syllableCount: 2,
    ipa: '/ˈsæmən/',
    wrongSample: 'Sal-mon',
    explanationUz: "'L' harfi butunlay tushib qoladi — 'Sal-mon' emas, yumshoq 'SAM-uhn'.",
    accepted: ['salmon', 'samun', 'sam uhn', 'samon'],
    traps: ['sal mon', 'salmin', 'salman'],
  },
  {
    id: 'subtle',
    word: 'Subtle',
    meaningUz: 'nozik, bilinar-bilinmas',
    highlightStart: 2,
    highlightEnd: 3,
    ruleChip: 'B = jim',
    syllables: 'SUT-uhl',
    syllableCount: 2,
    ipa: '/ˈsʌtəl/',
    wrongSample: 'Sabtl',
    explanationUz: "'B' harfi o'qilmaydi — 'Sabtl' emas, qisqa 'SUT-uhl' deb aytiladi.",
    accepted: ['subtle', 'sutul', 'sut uhl', 'suttel'],
    traps: ['sabtl', 'sub tel'],
  },
  {
    id: 'genre',
    word: 'Genre',
    meaningUz: 'janr',
    highlightStart: 0,
    highlightEnd: 1,
    ruleChip: 'G = J (yumshoq)',
    syllables: 'ZHON-ruh',
    syllableCount: 2,
    ipa: '/ˈʒɒnrə/',
    wrongSample: 'Gen-re',
    explanationUz: "'Gen-re' emas, yumshoq 'ZHON-ruh' tarzida talaffuz qilinadi.",
    accepted: ['genre', 'zhonruh', 'zhon ruh', 'jonra'],
    traps: ['gen re', 'jenre', 'genri'],
  },
  {
    id: 'debris',
    word: 'Debris',
    meaningUz: 'qoldiqlar, parcha',
    highlightStart: 5,
    highlightEnd: 6,
    ruleChip: 'S = jim',
    syllables: 'duh-BREE',
    syllableCount: 2,
    ipa: '/dəˈbriː/',
    wrongSample: 'De-briss',
    explanationUz: "Oxirgi 's' harfi talaffuz qilinmaydi va urg'u 2-bo'g'inga tushadi: 'duh-BREE'.",
    accepted: ['debris', 'duhbree', 'duh bree', 'debree'],
    traps: ['debriss', 'debriz'],
  },
];

function formatTimer(ms) {
  const totalTenths = Math.floor(Math.max(0, ms) / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function localEvaluatePronunciation(item, spokenText) {
  const clean = String(spokenText || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const isTrap = item.traps.some((t) => clean.includes(t));
  const isMatch = !isTrap && clean.length > 0 && item.accepted.some((a) => clean === a || clean.includes(a));
  if (isMatch) {
    return {
      isCorrect: true,
      score: 94,
      headlineUz: `Ajoyib! To'g'ri talaffuz: ${item.syllables}`,
      explanationUz: item.explanationUz,
      correctSyllables: item.syllables,
      ipa: item.ipa,
      ruleChip: item.ruleChip,
      spokenHeard: spokenText,
      speakCoachText: `Great job! ${item.word}.`,
    };
  }
  return {
    isCorrect: false,
    score: isTrap ? 36 : 48,
    headlineUz: `Bunday o'qilmaydi! To'g'ri talaffuzi: ${item.syllables}`,
    explanationUz: item.explanationUz,
    correctSyllables: item.syllables,
    ipa: item.ipa,
    ruleChip: item.ruleChip,
    spokenHeard: spokenText || "(Aniq eshitilmadi)",
    speakCoachText: `Not quite! It is pronounced ${item.word}.`,
  };
}

export default function PronunciationDrillCard() {
  const { isDark } = useTheme();
  const [index, setIndex] = useState(0);
  const [isPlayingWord, setIsPlayingWord] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [checking, setChecking] = useState(false);
  const [resultMap, setResultMap] = useState({});
  const [manualText, setManualText] = useState('');
  const [micNote, setMicNote] = useState('');

  const canvasRef = useRef(null);
  const timerRef = useRef(null);
  const startTimeRef = useRef(0);
  const rafRef = useRef(0);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const streamRef = useRef(null);
  const recognitionRef = useRef(null);
  const heardTextRef = useRef('');
  const heardConfidenceRef = useRef(0.85);

  const current = VIRAL_PRONUNCIATION_WORDS[index];
  const currentResult = resultMap[current.id] || null;
  const isRevealed = Boolean(currentResult);

  // Speak English word or coaching phrase via Web Speech API
  const speakEnglish = useCallback((text, onDone) => {
    if (typeof window === 'undefined' || !window.speechSynthesis || !text) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.88;
      u.onend = () => onDone?.();
      u.onerror = () => onDone?.();
      window.speechSynthesis.speak(u);
    } catch {
      onDone?.();
    }
  }, []);

  const handlePlayWord = () => {
    setIsPlayingWord(true);
    speakEnglish(current.word, () => setIsPlayingWord(false));
  };

  // Draw live Web Audio AnalyserNode bars (or clean idle bars)
  const drawWaveform = useCallback(
    (active) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 180;
      const cssH = canvas.clientHeight || 36;
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const barCount = 26;
      const gap = 3;
      const barW = Math.max(2, (cssW - gap * (barCount - 1)) / barCount);
      const midY = cssH / 2;

      let freqData = null;
      if (active && analyserRef.current) {
        freqData = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(freqData);
      }

      const now = performance.now() / 160;
      for (let i = 0; i < barCount; i++) {
        let norm = 0.14;
        if (active && freqData) {
          const bin = Math.min(freqData.length - 1, Math.floor((i / barCount) * (freqData.length * 0.65)));
          norm = Math.max(0.16, freqData[bin] / 255);
        } else if (active) {
          norm = 0.25 + 0.55 * Math.abs(Math.sin(now + i * 0.45));
        }
        const barH = Math.max(4, norm * (cssH - 8));
        const x = i * (barW + gap);
        const y = midY - barH / 2;
        ctx.fillStyle = active
          ? '#DC2626'
          : isDark
            ? 'rgba(148, 163, 184, 0.35)'
            : 'rgba(100, 116, 139, 0.35)';
        ctx.beginPath();
        ctx.roundRect?.(x, y, barW, barH, 2);
        if (!ctx.roundRect) ctx.rect(x, y, barW, barH);
        ctx.fill();
      }

      if (active) {
        rafRef.current = window.requestAnimationFrame(() => drawWaveform(true));
      }
    },
    [isDark]
  );

  useEffect(() => {
    drawWaveform(false);
    return () => {
      window.cancelAnimationFrame(rafRef.current);
      window.clearInterval(timerRef.current);
    };
  }, [drawWaveform, index]);

  const stopAudioHardware = useCallback(() => {
    window.cancelAnimationFrame(rafRef.current);
    window.clearInterval(timerRef.current);
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close?.().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setIsRecording(false);
    drawWaveform(false);
  }, [drawWaveform]);

  useEffect(() => {
    return () => {
      stopAudioHardware();
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopAudioHardware]);

  const submitEvaluation = useCallback(
    async (spokenText, confidence = 0.85) => {
      const target = VIRAL_PRONUNCIATION_WORDS[index];
      setChecking(true);
      setMicNote('');
      let evaluated = null;

      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
        const resp = await fetch(resolveApiUrl('/api/student/avatar/pronunciation-check'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            word: target.word,
            spokenText,
            targetSyllables: target.syllables,
            targetIpa: target.ipa,
            ruleChip: target.ruleChip,
            confidence,
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data?.ok) evaluated = data;
        }
      } catch {
        // Offline / local deterministic fallback
      }

      if (!evaluated) {
        evaluated = localEvaluatePronunciation(target, spokenText);
      }

      setResultMap((prev) => ({ ...prev, [target.id]: evaluated }));
      setChecking(false);

      // Voice coaching aloud immediately when wrong OR right
      setIsPlayingWord(true);
      speakEnglish(evaluated.isCorrect ? target.word : `No! ${target.word}.`, () =>
        setIsPlayingWord(false)
      );
    },
    [index, speakEnglish]
  );

  const handleToggleRecord = async () => {
    if (isRecording) {
      const captured = heardTextRef.current;
      const conf = heardConfidenceRef.current;
      stopAudioHardware();
      if (captured.trim()) {
        submitEvaluation(captured, conf);
      } else {
        setMicNote("Ovoz aniq yozilmadi — qayta gapiring yoki pastdan sinab ko'ring.");
      }
      return;
    }

    setMicNote('');
    heardTextRef.current = '';
    heardConfidenceRef.current = 0.85;
    setElapsedMs(0);
    startTimeRef.current = performance.now();
    setIsRecording(true);

    timerRef.current = window.setInterval(() => {
      setElapsedMs(performance.now() - startTimeRef.current);
    }, 100);

    // 1. Real-time Web Audio API (AnalyserNode) waveform
    try {
      if (navigator?.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.72;
          src.connect(analyser);
          analyserRef.current = analyser;
        }
      }
    } catch {
      setMicNote("Mikrofonga ruxsat berilmadi — pastdagi sinov maydonidan foydalanishingiz mumkin.");
    }

    drawWaveform(true);

    // 2. Web Speech Recognition for live transcript
    const SpeechRec =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        recognitionRef.current = rec;
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        rec.onresult = (e) => {
          const last = e.results?.[e.results.length - 1];
          const alt = last?.[0];
          if (alt?.transcript) {
            heardTextRef.current = alt.transcript;
            heardConfidenceRef.current = typeof alt.confidence === 'number' ? alt.confidence : 0.85;
          }
          if (last?.isFinal && alt?.transcript) {
            stopAudioHardware();
            submitEvaluation(alt.transcript, alt.confidence || 0.85);
          }
        };
        rec.onerror = () => {
          // Keep timer running until user taps stop
        };
        rec.start();
      } catch {
        // Fallback to manual check if SpeechRecognition unavailable
      }
    }
  };

  const handleSelectWord = (nextIdx) => {
    stopAudioHardware();
    setElapsedMs(0);
    setManualText('');
    setMicNote('');
    setIndex((nextIdx + VIRAL_PRONUNCIATION_WORDS.length) % VIRAL_PRONUNCIATION_WORDS.length);
  };

  const handleResetCurrent = () => {
    stopAudioHardware();
    setElapsedMs(0);
    setMicNote('');
    setResultMap((prev) => {
      const copy = { ...prev };
      delete copy[current.id];
      return copy;
    });
  };

  const prefix = current.word.slice(0, current.highlightStart);
  const highlightPart = current.word.slice(current.highlightStart, current.highlightEnd);
  const suffix = current.word.slice(current.highlightEnd);

  const cardSurface = isDark
    ? 'bg-[#0F1011] border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border-slate-200 text-slate-950';
  const softSurface = isDark
    ? 'bg-[#141516] border-[#23252A]'
    : 'bg-slate-50 border-slate-200';
  const mutedText = isDark ? 'text-[#8A8F98]' : 'text-slate-600';

  return (
    <div className="max-w-2xl mx-auto space-y-4" data-testid="pronunciation-drill-card">
      <div className={`rounded-2xl border p-5 sm:p-8 flex flex-col justify-between gap-7 ${cardSurface}`}>
        {/* Top Header Row: quiet chip + 01 / 10 counter + Listen button */}
        <div className="flex items-center justify-between gap-3">
          <div
            className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase ${softSurface} ${mutedText}`}
          >
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#5E6AD2]" aria-hidden="true" />
            <span>TALAFFUZ</span>
          </div>

          <div className="flex items-center gap-3">
            <span className={`text-xs font-mono font-semibold tabular-nums ${mutedText}`}>
              {String(index + 1).padStart(2, '0')} / {String(VIRAL_PRONUNCIATION_WORDS.length).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={handlePlayWord}
              aria-label="To'g'ri talaffuzni tinglash"
              className={`h-9 px-3 rounded-lg border inline-flex items-center gap-2 text-xs font-medium transition-colors ${softSurface} hover:border-[#5E6AD2]`}
            >
              <Volume2 size={16} className={isPlayingWord ? 'text-[#5E6AD2]' : ''} />
              <span className="hidden sm:inline">Tinglash</span>
              {isPlayingWord && (
                <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
                  <span className="w-0.5 h-2 bg-[#5E6AD2] rounded-full animate-bounce" />
                  <span
                    className="w-0.5 h-3 bg-[#5E6AD2] rounded-full animate-bounce"
                    style={{ animationDelay: '120ms' }}
                  />
                  <span
                    className="w-0.5 h-1.5 bg-[#5E6AD2] rounded-full animate-bounce"
                    style={{ animationDelay: '240ms' }}
                  />
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Center Word Showcase */}
        <div className="text-center py-3 sm:py-5 space-y-2.5">
          <div className="inline-flex flex-wrap items-center justify-center gap-3">
            <h2
              className="text-4xl sm:text-6xl font-semibold tracking-tight leading-none"
              data-testid="drill-word-title"
            >
              <span>{prefix}</span>
              <span
                className={
                  isRevealed
                    ? 'text-emerald-500 transition-colors duration-200'
                    : ''
                }
              >
                {highlightPart}
              </span>
              <span>{suffix}</span>
            </h2>

            {isRevealed && (
              <span
                className={`rounded-md border px-2.5 py-1 text-xs font-mono font-semibold ${
                  isDark
                    ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
                data-testid="drill-rule-chip"
              >
                {currentResult.ruleChip || current.ruleChip}
              </span>
            )}
          </div>
          <p className={`text-sm sm:text-base ${mutedText}`}>{current.meaningUz}</p>
        </div>

        {/* Lower Zone: TO'G'RI O'QILISHI — hidden [ ? ] [ ? ] before attempt, revealed after */}
        <div className={`rounded-xl border p-4 sm:p-5 text-center space-y-3 ${softSurface}`}>
          <div className={`text-[11px] font-semibold tracking-wider uppercase ${mutedText}`}>
            TO&apos;G&apos;RI O&apos;QILISHI
          </div>

          {!isRevealed ? (
            <div className="flex items-center justify-center gap-2.5 py-1" data-testid="drill-hidden-mask">
              {Array.from({ length: current.syllableCount }).map((_, idx) => (
                <div
                  key={idx}
                  className={`min-w-[68px] h-11 px-4 rounded-lg border border-dashed flex items-center justify-center text-base font-mono font-semibold ${
                    isDark
                      ? 'border-[#34343A] bg-[#0F1011] text-[#8A8F98]'
                      : 'border-slate-300 bg-white text-slate-500'
                  }`}
                >
                  ?
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3" data-testid="drill-revealed-result">
              {/* Instant "Bunday o'qilmaydi!" or Success Banner */}
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-left flex items-start gap-2.5 ${
                  currentResult.isCorrect
                    ? isDark
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : isDark
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {currentResult.isCorrect ? (
                  <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-500" />
                ) : (
                  <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-500" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs sm:text-sm font-semibold">{currentResult.headlineUz}</div>
                  <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    {currentResult.explanationUz}
                  </p>
                </div>
              </div>

              {/* Large Syllable & IPA Reveal */}
              <div className="pt-1">
                <div className="text-2xl sm:text-3xl font-semibold tracking-tight text-emerald-500">
                  {currentResult.correctSyllables || current.syllables}
                </div>
                <div className={`text-sm font-mono mt-0.5 ${mutedText}`}>
                  {currentResult.ipa || current.ipa}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Floating Voice Recording Capsule (Red circular mic + live AnalyserNode waveform + 0:00.0 timer) */}
        <div className="space-y-3">
          <div
            className={`mx-auto max-w-md rounded-full border p-2 pl-2.5 pr-4 flex items-center gap-3 ${
              isDark ? 'bg-[#141516] border-[#2C2F36]' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={handleToggleRecord}
              disabled={checking}
              aria-label={isRecording ? 'Yozishni to‘xtatish' : 'Talaffuzni yozish'}
              data-testid="drill-mic-btn"
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 text-white transition-transform active:scale-95 ${
                isRecording ? 'bg-rose-700' : 'bg-[#DC2626] hover:bg-rose-700'
              }`}
            >
              {isRecording ? <Square size={16} fill="currentColor" /> : <Mic size={19} />}
            </button>

            <div className="flex-1 h-9 flex items-center">
              <canvas ref={canvasRef} className="w-full h-9 block" />
            </div>

            <div className="text-xs font-mono font-semibold tabular-nums min-w-[46px] text-right">
              {formatTimer(elapsedMs)}
            </div>
          </div>

          {micNote && (
            <p className="text-center text-xs text-amber-500">{micNote}</p>
          )}

          {/* Quick Keyboard / Demo Pronunciation Test Bar (works even without microphone) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualText.trim() || checking) return;
              submitEvaluation(manualText.trim(), 0.9);
              setManualText('');
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
          >
            <input
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={`Mikrofonsiz sinash: masalan "${current.wrongSample}" yoki "${current.syllables}"`}
              data-testid="drill-manual-input"
              className={`w-full sm:flex-1 h-10 shrink-0 px-3.5 rounded-lg border text-xs sm:text-sm outline-none focus:border-[#5E6AD2] ${softSurface}`}
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={!manualText.trim() || checking}
                data-testid="drill-manual-submit"
                className="flex-1 sm:flex-none h-10 px-4 rounded-lg bg-[#5E6AD2] hover:bg-[#6E7AE2] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Send size={14} />
                <span>Tekshirish</span>
              </button>
              {isRevealed && (
                <button
                  type="button"
                  onClick={handleResetCurrent}
                  title="Qayta urinish"
                  className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 ${softSurface}`}
                >
                  <RotateCcw size={15} />
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Navigation + 10-Segment Progress Bar */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleSelectWord(index - 1)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${softSurface}`}
            >
              <ChevronLeft size={15} />
              <span>Oldingi</span>
            </button>

            <button
              type="button"
              onClick={() => submitEvaluation(current.wrongSample, 0.4)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium whitespace-nowrap ${softSurface} ${mutedText} hover:text-rose-500`}
            >
              Xato misolni ko&apos;rish
            </button>

            <button
              type="button"
              onClick={() => handleSelectWord(index + 1)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${softSurface}`}
            >
              <span>Keyingi</span>
              <ChevronRight size={15} />
            </button>
          </div>

          <div
            className="grid grid-cols-10 gap-1.5"
            role="tablist"
            aria-label="Talaffuz so'zlari progressi"
            data-testid="drill-progress-segments"
          >
            {VIRAL_PRONUNCIATION_WORDS.map((item, idx) => {
              const res = resultMap[item.id];
              const isCurrent = idx === index;
              let segColor = isDark ? 'bg-[#23252A]' : 'bg-slate-200';
              if (res?.isCorrect) segColor = 'bg-emerald-500';
              else if (res && !res.isCorrect) segColor = 'bg-amber-500';
              else if (isCurrent) segColor = 'bg-[#5E6AD2]';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectWord(idx)}
                  aria-label={`${idx + 1}-so'z: ${item.word}`}
                  className={`h-1.5 rounded-full transition-colors ${segColor} ${
                    isCurrent ? 'ring-2 ring-[#5E6AD2]/40' : ''
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
