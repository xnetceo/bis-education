import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookmarkPlus,
  Check,
  CheckCircle2,
  XCircle,
  X,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const READING_PASSAGES = {
  'lost-for-words': {
    id: 'lost-for-words',
    level: 'Intermediate · B1',
    title: 'Lost for words',
    subtitle: 'Why endangered languages matter to human knowledge',
    paragraphs: [
      'Around the world, more than seven thousand languages are spoken today, yet linguists estimate that nearly half of them could disappear before the end of this century. Whenever a language vanishes, humanity loses not only words and grammar, but also centuries of local botany, navigation, and oral history.',
      'Navajo is a Native American language spoken in the southwestern United States. During the Second World War, Navajo speakers created an unbreakable military code that helped protect vital communications across the Pacific.',
      "Today, community schools and digital dictionaries are helping young learners keep minority languages alive. Recording grandparents' stories and teaching children to read in their mother tongue turn technology into a bridge between generations.",
    ],
    glossary: {
      linguists: { uz: 'tilshunoslar', pos: 'noun' },
      estimate: { uz: 'taxmin qilmoq / baholamoq', pos: 'verb' },
      disappear: { uz: "yo'qolib ketmoq", pos: 'verb' },
      century: { uz: 'asr', pos: 'noun' },
      vanishes: { uz: "g'oyib bo'ladi", pos: 'verb' },
      humanity: { uz: 'insoniyat', pos: 'noun' },
      navigation: { uz: "yo'l topish / navigatsiya", pos: 'noun' },
      navajo: { uz: 'Navaxo (tub amerikalik xalq va til)', pos: 'noun' },
      native: { uz: 'mahalliy / tub', pos: 'adj' },
      southwestern: { uz: "janubi-g'arbiy", pos: 'adj' },
      unbreakable: { uz: "buzib bo'lmaydigan", pos: 'adj' },
      vital: { uz: 'hayotiy muhim', pos: 'adj' },
      minority: { uz: 'ozchilik', pos: 'noun' },
      generations: { uz: 'avlodlar', pos: 'noun' },
      bridge: { uz: "ko'prik", pos: 'noun' },
      dictionaries: { uz: "lug'atlar", pos: 'noun' },
    },
    questions: [
      {
        id: 'q1',
        before: 'Navajo is a Native American language spoken in the',
        after: 'United States.',
        accepted: ['southwestern', 'south-western'],
        example: 'Masalan: northern / eastern / southwestern',
        explanationUz:
          '2-xatboshida aniq aytilgan: "Navajo is a Native American language spoken in the southwestern United States."',
      },
      {
        id: 'q2',
        before: 'Linguists estimate that nearly',
        after: "of today's languages could disappear before the end of the century.",
        accepted: ['half', '50%', 'half of them'],
        example: 'Masalan: a quarter / half / most',
        explanationUz:
          '1-xatboshida "nearly half of them could disappear" deb ko\'rsatilgan.',
      },
      {
        id: 'q3',
        before: 'During the Second World War, Navajo speakers created an unbreakable',
        after: 'code.',
        accepted: ['military'],
        example: 'Masalan: secret / military / radio',
        explanationUz:
          '2-xatboshida "created an unbreakable military code" iborasi keltirilgan.',
      },
      {
        id: 'q4',
        before: 'Community schools and',
        after: 'are helping young learners keep minority languages alive.',
        accepted: ['digital dictionaries', 'dictionaries'],
        example: 'Masalan: mobile apps / digital dictionaries',
        explanationUz:
          '3-xatboshida "community schools and digital dictionaries" deb yozilgan.',
      },
    ],
  },
};

function cleanTokenKey(word) {
  return String(word || '')
    .toLowerCase()
    .replace(/[^a-z']/g, '');
}

function normalizeAnswer(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export default function StudentReadingExerciseScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const { toast } = useToast();

  const passage = READING_PASSAGES[id] || READING_PASSAGES['lost-for-words'];

  // Stage: 'reading' | 'write' | 'summary'
  const [stage, setStage] = useState('reading');
  const [selectedWord, setSelectedWord] = useState(null);
  const [savedWords, setSavedWords] = useState([]);

  // Stage 2 (Write exercises) state — preserved when Reading bottom-sheet opens!
  const [qIndex, setQIndex] = useState(0);
  const [typedInputs, setTypedInputs] = useState({});
  const [checkedResults, setCheckedResults] = useState({});
  const [readingSheetOpen, setReadingSheetOpen] = useState(false);

  const currentQuestion = passage.questions[qIndex];
  const currentInput = typedInputs[currentQuestion?.id] || '';
  const currentResult = checkedResults[currentQuestion?.id] || null;

  const correctCount = useMemo(
    () => Object.values(checkedResults).filter((r) => r?.isCorrect).length,
    [checkedResults]
  );
  const scorePct = Math.round((correctCount / Math.max(1, passage.questions.length)) * 100);

  const handleWordClick = (rawWord) => {
    const key = cleanTokenKey(rawWord);
    if (!key || key.length < 2) return;
    const entry = passage.glossary[key] || {
      uz: `"${key}" — matn kontekstida asosiy kalit so'z`,
      pos: 'word',
    };
    setSelectedWord({ word: rawWord.replace(/[.,!?;:"]/g, ''), key, ...entry });
  };

  const handleAddToVocab = () => {
    if (!selectedWord) return;
    if (!savedWords.includes(selectedWord.key)) {
      setSavedWords((prev) => [...prev, selectedWord.key]);
      toast.success(`"${selectedWord.word}" shaxsiy lug'atingizga qo'shildi`);
    }
    setSelectedWord(null);
  };

  const handleCheckAnswer = (e) => {
    e?.preventDefault();
    if (!currentQuestion || currentResult) return;
    const norm = normalizeAnswer(currentInput);
    if (!norm) {
      toast.info("Avval bo'sh joyga javob yozing.");
      return;
    }
    const isCorrect = currentQuestion.accepted.some((acc) => normalizeAnswer(acc) === norm);
    setCheckedResults((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        isCorrect,
        given: currentInput.trim(),
        expected: currentQuestion.accepted[0],
      },
    }));
  };

  const handleNext = () => {
    if (qIndex + 1 < passage.questions.length) {
      setQIndex((i) => i + 1);
    } else {
      setStage('summary');
    }
  };

  const handleRestart = () => {
    setStage('reading');
    setQIndex(0);
    setTypedInputs({});
    setCheckedResults({});
    setReadingSheetOpen(false);
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200/90';
  const softBg = isDark ? 'bg-[#070C18] border-white/[0.08]' : 'bg-slate-50 border-slate-200/80';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const renderInteractiveParagraphs = () => (
    <div className="space-y-4">
      {passage.paragraphs.map((para, pIdx) => (
        <p
          key={pIdx}
          className={`text-[16px] leading-[1.75] ${isDark ? 'text-slate-200' : 'text-slate-800'}`}
        >
          {para.split(' ').map((token, wIdx) => {
            const key = cleanTokenKey(token);
            const hasGlossary = Boolean(passage.glossary[key]);
            const isSelected = selectedWord?.key === key;
            return (
              <React.Fragment key={`${pIdx}-${wIdx}`}>
                <button
                  type="button"
                  onClick={() => handleWordClick(token)}
                  className={`inline rounded px-0.5 transition-colors text-left ${
                    isSelected
                      ? 'bg-[#2563EB] text-white'
                      : hasGlossary
                        ? isDark
                          ? 'underline decoration-blue-400/50 decoration-dotted underline-offset-4 hover:bg-blue-500/20'
                          : 'underline decoration-blue-500/45 decoration-dotted underline-offset-4 hover:bg-blue-50'
                        : isDark
                          ? 'hover:bg-white/[0.08]'
                          : 'hover:bg-slate-100'
                  }`}
                >
                  {token}
                </button>{' '}
              </React.Fragment>
            );
          })}
        </p>
      ))}
    </div>
  );

  // ---------------------------------------------------------------------------
  // SUMMARY STAGE
  // ---------------------------------------------------------------------------
  if (stage === 'summary') {
    return (
      <div className="max-w-2xl mx-auto space-y-6" data-testid="reading-summary-screen">
        <section className={`rounded-3xl border p-6 sm:p-8 text-center space-y-5 ${cardBg}`}>
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 mx-auto flex items-center justify-center">
            <CheckCircle2 size={32} />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-[#2563EB]">
              Reading mashqi yakunlandi
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold tabular-nums"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              Natija: {scorePct}% ({correctCount} / {passage.questions.length})
            </h1>
            <p className={`text-sm ${muted}`}>
              {passage.title} matni bo&apos;yicha yozma savollar bajarildi.
              {savedWords.length > 0 && ` ${savedWords.length} ta yangi so'z lug'atingizga saqlandi.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleRestart}
              className="h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <RotateCcw size={15} />
              <span>Qayta ishlash</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/student/home')}
              className={`h-11 px-5 rounded-2xl border text-sm font-semibold ${softBg}`}
            >
              Bosh sahifaga qaytish
            </button>
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STAGE 1: READING EXERCISES (Tap any English word for inline translation)
  // ---------------------------------------------------------------------------
  if (stage === 'reading') {
    return (
      <div className="max-w-2xl mx-auto space-y-5 pb-10" data-testid="reading-stage-screen">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/student/home')}
            className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
          >
            <ArrowLeft size={15} />
            <span>Orqaga</span>
          </button>
          <span className="px-3 py-1 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 text-xs font-bold">
            Reading exercises
          </span>
        </div>

        <article className={`rounded-3xl border p-5 sm:p-8 space-y-6 ${cardBg}`}>
          <header className="space-y-1.5 border-b pb-4 border-current/10">
            <div className={`text-xs font-bold uppercase tracking-[0.06em] ${muted}`}>
              {passage.level}
            </div>
            <h1
              className="text-2xl sm:text-[30px] font-bold tracking-[-0.025em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              {passage.title}
            </h1>
            <p className={`text-sm ${muted}`}>{passage.subtitle}</p>
          </header>

          {/* Vocab tap helper hint */}
          <div className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${softBg}`}>
            <Sparkles size={15} className="text-[#2563EB] shrink-0" />
            <span className={muted}>
              Istalgan inglizcha so&apos;zni bosing — tarjimasini darhol ko&apos;rasiz va lug&apos;atingizga qo&apos;sha olasiz.
            </span>
          </div>

          {/* Inline Word Translation Popover */}
          {selectedWord && (
            <div
              data-testid="word-translation-popover"
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isDark
                  ? 'bg-[#121D33] border-[#2563EB]/50 text-white'
                  : 'bg-blue-50 border-blue-200 text-slate-900'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold">{selectedWord.word}</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/15 text-[#2563EB] text-[10px] font-bold uppercase">
                    {selectedWord.pos}
                  </span>
                </div>
                <div className="text-sm font-medium">{selectedWord.uz}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAddToVocab}
                  className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {savedWords.includes(selectedWord.key) ? <Check size={14} /> : <BookmarkPlus size={14} />}
                  <span>
                    {savedWords.includes(selectedWord.key) ? "Saqlangan" : "So'zlarimga qo'shish"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWord(null)}
                  aria-label="Yopish"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center ${softBg}`}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}

          {/* Crisp 16px, leading-1.75 Reading Passage */}
          {renderInteractiveParagraphs()}

          {/* Bottom Tactile CTA: Savollar? */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setStage('write')}
              data-testid="reading-go-questions-btn"
              className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all"
            >
              <span>Savollar?</span>
              <ArrowRight size={17} strokeWidth={2.2} />
            </button>
          </div>
        </article>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STAGE 2: WRITE EXERCISES + FLOATING READING DRAWER (PRESERVES INPUT!)
  // ---------------------------------------------------------------------------
  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-20 relative" data-testid="write-stage-screen">
      {/* Top Score Progress Header */}
      <div className={`rounded-3xl border p-4 sm:p-5 space-y-3 ${cardBg}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-[#2563EB]/12 text-[#2563EB] text-xs font-bold">
              Write exercises
            </span>
            <span className={`text-xs font-bold tabular-nums ${muted}`}>
              Savol {qIndex + 1} / {passage.questions.length}
            </span>
          </div>
          <span className="text-xs font-bold tabular-nums text-[#2563EB]">
            Score: {scorePct}%
          </span>
        </div>

        <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.08]' : 'bg-slate-100'}`}>
          <div
            className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
            style={{ width: `${Math.max(scorePct, Math.round(((qIndex + (currentResult ? 1 : 0)) / passage.questions.length) * 100))}%` }}
          />
        </div>
      </div>

      {/* Centered Inline Fill-Blank Question Card */}
      <form onSubmit={handleCheckAnswer} className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${cardBg}`}>
        <div className="space-y-4 text-center">
          <p
            className="text-lg sm:text-xl font-semibold leading-loose"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            {currentQuestion.before}{' '}
            <input
              type="text"
              value={currentInput}
              disabled={Boolean(currentResult)}
              onChange={(e) =>
                setTypedInputs((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))
              }
              placeholder="________"
              aria-label="Bo'sh joyga javob yozing"
              data-testid="write-blank-input"
              className={`inline-block w-44 sm:w-52 mx-1 px-3 py-1 text-center rounded-xl border-2 outline-none font-bold transition-colors ${
                currentResult
                  ? currentResult.isCorrect
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : isDark
                    ? 'bg-[#070C18] border-[#2563EB]/60 text-white focus:border-[#2563EB]'
                    : 'bg-blue-50/50 border-[#2563EB]/50 text-slate-900 focus:border-[#2563EB]'
              }`}
            />{' '}
            {currentQuestion.after}
          </p>

          <p className={`text-xs italic ${muted}`}>
            *Eng ko&apos;pi bilan 3 ta so&apos;z yoki raqam*
          </p>

          <div className={`inline-flex items-center px-3.5 py-1.5 rounded-xl border text-xs font-medium ${softBg} ${muted}`}>
            Example: {currentQuestion.example}
          </div>
        </div>

        {!currentResult && (
          <button
            type="submit"
            data-testid="write-check-btn"
            className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold transition-all"
          >
            Tekshirish
          </button>
        )}
      </form>

      {/* Slide-Up Green To'g'ri / Red Noto'g'ri Feedback Card */}
      {currentResult && (
        <div
          data-testid="write-feedback-card"
          className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            currentResult.isCorrect
              ? isDark
                ? 'bg-emerald-500/14 border-emerald-500/35 text-emerald-100'
                : 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : isDark
                ? 'bg-rose-500/14 border-rose-500/35 text-rose-100'
                : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-bold">
              {currentResult.isCorrect ? (
                <>
                  <CheckCircle2 size={20} className="text-emerald-500" />
                  <span>To&apos;g&apos;ri</span>
                </>
              ) : (
                <>
                  <XCircle size={20} className="text-rose-500" />
                  <span>Noto&apos;g&apos;ri</span>
                </>
              )}
            </div>
            {!currentResult.isCorrect && (
              <div className="text-xs font-bold">
                To&apos;g&apos;ri javob: {currentResult.expected}
              </div>
            )}
            <p className="text-xs opacity-90 leading-relaxed">{currentQuestion.explanationUz}</p>
          </div>

          <button
            type="button"
            onClick={handleNext}
            data-testid="write-next-btn"
            className={`h-11 px-6 rounded-2xl border-b-4 active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 ${
              currentResult.isCorrect
                ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-800'
                : 'bg-rose-600 hover:bg-rose-700 border-rose-800'
            }`}
          >
            <span>{qIndex + 1 < passage.questions.length ? 'Keyingisi' : 'Yakunlash'}</span>
            <ArrowRight size={16} />
          </button>
        </div>
      )}

      {/* Floating Bottom-Right "Reading" Button — Opens Passage Drawer WITHOUT losing typed input */}
      <button
        type="button"
        onClick={() => setReadingSheetOpen(true)}
        data-testid="floating-reading-btn"
        className="fixed bottom-24 lg:bottom-8 right-5 z-30 h-12 px-4 rounded-full bg-[#0F172A] hover:bg-[#1E293B] text-white border border-white/15 shadow-lg inline-flex items-center gap-2 text-xs font-bold transition-transform active:scale-95"
      >
        <BookOpen size={16} className="text-blue-400" />
        <span>Reading</span>
      </button>

      {/* Bottom-Sheet Passage Reference Drawer */}
      {readingSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Matnni ko'rish"
          data-testid="reading-reference-drawer"
        >
          <div className={`w-full sm:max-w-2xl max-h-[82vh] rounded-t-3xl sm:rounded-3xl border flex flex-col overflow-hidden ${cardBg}`}>
            <div className="px-5 py-4 border-b border-current/10 flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="text-xs font-bold text-[#2563EB] uppercase tracking-[0.06em]">
                  Matnni qayta o&apos;qish
                </div>
                <h3 className="text-base font-bold">{passage.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReadingSheetOpen(false)}
                aria-label="Yopish"
                data-testid="reading-drawer-close-btn"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center ${softBg}`}
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {renderInteractiveParagraphs()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
