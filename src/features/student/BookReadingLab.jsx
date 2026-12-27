import React, { useState } from 'react';
import { ArrowLeft, BookOpen, BookmarkPlus, Check, Coins, Volume2, X } from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

function cleanWordToken(token) {
  return String(token || '')
    .toLowerCase()
    .replace(/[^a-z']/g, '');
}

export default function BookReadingLab({ reading, onBack }) {
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [selectedWord, setSelectedWord] = useState(null);
  const [savedWords, setSavedWords] = useState([]);
  const [summaryText, setSummaryText] = useState('');
  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState(null);
  const [peekOpen, setPeekOpen] = useState(false);

  const glossary = reading?.glossary || {};

  const handleWordClick = (rawToken) => {
    const clean = cleanWordToken(rawToken);
    if (!clean || clean.length < 2) return;
    const translation =
      glossary[clean] ||
      'Kontekst bo\'yicha tarjima — lug\'atingizga saqlab keyin takrorlashingiz mumkin.';
    setSelectedWord({ word: clean, translation });
  };

  const handleSaveWord = (wordObj) => {
    if (!wordObj?.word) return;
    if (!savedWords.includes(wordObj.word)) {
      setSavedWords((prev) => [...prev, wordObj.word]);
    }
    toast.success(`"${wordObj.word}" lug'atingizga saqlandi`);
  };

  const speakWord = (word) => {
    if (typeof window === 'undefined' || !window.speechSynthesis || !word) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(word);
      u.lang = 'en-US';
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError('');
    try {
      const apiRes = await studentApi.submitReadingLab(reading.id, {
        summaryText,
        answers,
        savedWords,
      });
      if (!apiRes || typeof apiRes.scorePct !== 'number') {
        throw new Error("Reading natijasini saqlab bo'lmadi.");
      }
      setResult(apiRes);
    } catch (err) {
      const msg = err?.message || "Server bilan aloqa uzildi. Qayta urinib ko'ring.";
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const allQuestionsAnswered = (reading.questions || []).every(
    (q) => answers[q.id] !== undefined
  );

  return (
    <div className="max-w-3xl mx-auto space-y-5" data-testid="book-reading-lab">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${cardBg}`}
        >
          <ArrowLeft size={15} />
          <span>Kutubxonaga qaytish</span>
        </button>
        <span className={`text-xs font-medium ${muted}`}>
          {reading.author} · {reading.readTimeMin} daq
        </span>
      </div>

      {/* Interactive Passage */}
      <article className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
        <div>
          <h2 className="text-lg sm:text-xl font-semibold">{reading.title}</h2>
          <p className={`text-xs mt-1 ${muted}`}>
            Istalgan inglizcha so&apos;zni bosing — tarjimasi chiqadi va lug&apos;atga saqlashingiz mumkin
          </p>
        </div>

        {/* Inline Word Popover */}
        {selectedWord && (
          <div
            className={`rounded-xl border border-blue-500/35 p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              isDark ? 'bg-blue-600/10' : 'bg-blue-50'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-blue-500">{selectedWord.word}</span>
                <button
                  type="button"
                  onClick={() => speakWord(selectedWord.word)}
                  aria-label="Talaffuzni eshitish"
                  className="text-blue-500"
                >
                  <Volume2 size={14} />
                </button>
              </div>
              <div className="text-xs mt-0.5">{selectedWord.translation}</div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSaveWord(selectedWord)}
                className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <BookmarkPlus size={13} />
                <span>Lug&apos;atga saqlash</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedWord(null)}
                aria-label="Yopish"
                className={`w-8 h-8 rounded-lg border flex items-center justify-center ${cardBg}`}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="space-y-4 text-[15px] leading-7">
          {(reading.paragraphs || []).map((para, pIdx) => (
            <p key={pIdx} className="flex flex-wrap gap-x-1.5 gap-y-0.5">
              {para.split(' ').map((token, wIdx) => {
                const clean = cleanWordToken(token);
                const hasGlossary = Boolean(glossary[clean]);
                return (
                  <button
                    key={`${pIdx}-${wIdx}`}
                    type="button"
                    onClick={() => handleWordClick(token)}
                    className={`rounded px-0.5 transition-colors hover:bg-blue-500/15 hover:text-blue-500 ${
                      hasGlossary ? 'underline decoration-dotted decoration-blue-500/60 underline-offset-4' : ''
                    }`}
                  >
                    {token}
                  </button>
                );
              })}
            </p>
          ))}
        </div>

        {savedWords.length > 0 && (
          <div className={`pt-3 border-t border-current/10 text-xs ${muted}`}>
            Saqlangan so&apos;zlar: <span className="font-semibold text-blue-500">{savedWords.join(', ')}</span>
          </div>
        )}
      </article>

      {/* Part A: Summary Reflection */}
      <section className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
        <label htmlFor="reading-summary-box" className="text-sm font-semibold block">
          O&apos;qiganingizdan nima tushundingiz?
        </label>
        <p className={`text-xs ${muted}`}>
          Matnning asosiy g&apos;oyasini 2–3 ta gap bilan o&apos;zbek yoki ingliz tilida yozib bering
        </p>
        <textarea
          id="reading-summary-box"
          rows={3}
          disabled={Boolean(result)}
          value={summaryText}
          onChange={(e) => setSummaryText(e.target.value)}
          placeholder="Masalan: Har kuni 20 daqiqa muntazam mashq qilish haftada bir marta 5 soat o'qishdan ko'ra samaraliroq..."
          className={`w-full rounded-xl border p-3.5 text-sm outline-none focus:border-blue-500 ${softBg}`}
        />
      </section>

      {/* Part B: Comprehension Quiz */}
      <section className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <h3 className="text-sm font-semibold">Tushunish savollari</h3>
        {(reading.questions || []).map((q, qIdx) => (
          <div key={q.id} className="space-y-2">
            <div className="text-sm font-medium">
              {qIdx + 1}. {q.question}
            </div>
            <div className="space-y-2">
              {q.options.map((opt, optIdx) => {
                const chosen = answers[q.id] === optIdx;
                const isCorrect = result && optIdx === q.correctIndex;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={Boolean(result)}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                    className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium transition-colors ${
                      isCorrect
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-500'
                        : chosen
                          ? 'border-blue-500 bg-blue-600/12 text-blue-500'
                          : softBg
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {result ? (
          <div
            className={`rounded-xl border p-4 space-y-2 ${
              isDark ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                <Check size={16} />
                <span>Natija: {result.scorePct}%</span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-500 tabular-nums">
                <Coins size={14} /> +{result.coinsEarned} tanga
              </span>
            </div>
            <p className={`text-xs leading-relaxed ${muted}`}>{result.feedbackUz}</p>
          </div>
        ) : (
          <div className="space-y-2.5 pt-2">
            {submitError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                {submitError}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!allQuestionsAnswered || !summaryText.trim() || submitting}
                onClick={handleSubmit}
                className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? 'Tekshirilmoqda...' : 'Topshirish va ball olish'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Floating bottom-right Reading passage peek button */}
      <button
        type="button"
        onClick={() => setPeekOpen(true)}
        data-testid="reading-peek-floating-btn"
        className="fixed bottom-24 right-4 sm:bottom-6 sm:right-6 z-40 h-11 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-[3px] border-[#1E40AF] active:translate-y-[2px] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-transform"
      >
        <BookOpen size={16} strokeWidth={2} />
        <span>Reading</span>
      </button>

      {peekOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-3 sm:p-6"
          onClick={() => setPeekOpen(false)}
          data-testid="reading-peek-modal"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl max-h-[80vh] rounded-2xl border overflow-hidden flex flex-col ${cardBg}`}
          >
            <div className="px-5 py-3.5 border-b border-current/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{reading.title}</div>
                <div className={`text-xs ${muted}`}>{reading.author}</div>
              </div>
              <button
                type="button"
                onClick={() => setPeekOpen(false)}
                aria-label="Matnni yopish"
                className={`w-8 h-8 rounded-lg border flex items-center justify-center ${softBg}`}
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-sm leading-7">
              {(reading.paragraphs || []).map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
