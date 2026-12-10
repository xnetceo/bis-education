import React, { useEffect, useState, useCallback } from 'react';
import {
  BookCheck,
  CheckCircle2,
  Clock,
  Send,
  X,
  Loader2,
  Paperclip,
} from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const TABS = [
  { id: 'pending', label: 'Kutilmoqda' },
  { id: 'submitted', label: 'Topshirilgan' },
  { id: 'reviewed', label: 'Tekshirilgan' },
];

export default function StudentHomeworkScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [tab, setTab] = useState('pending');
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);

  const [activeHw, setActiveHw] = useState(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadHomework = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studentApi.getHomework();
      setItems(Array.isArray(res.items) ? res.items : []);
      setCounts(res.counts || {});
    } catch (err) {
      toast.error(err?.message || "Vazifalarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadHomework();
  }, [loadHomework]);

  const openHomework = (hw) => {
    setActiveHw(hw);
    setTextAnswer(hw.submission?.answerJson?.text || '');
    setSelectedAnswers(hw.submission?.answerJson?.answers || {});
    setFileName(hw.submission?.answerJson?.fileName || '');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!activeHw) return;
    setSubmitting(true);
    try {
      const res = await studentApi.submitHomework(activeHw.id, {
        textAnswer,
        selectedAnswers,
        fileName,
      });
      toast.success(res.message || 'Vazifa topshirildi', { force: true });
      setActiveHw(null);
      await loadHomework();
    } catch (err) {
      toast.error(err?.message || 'Vazifani yuborishda xatolik.');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = items.filter((i) => i.tabStatus === tab);
  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subBg = isDark ? 'bg-[#060A14] border-white/[0.08]' : 'bg-slate-50 border-slate-200';

  return (
    <div className="space-y-5" data-testid="student-homework-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Uyga vazifalar</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Topshiriqlarni bajarish, yuborish hamda AI va ustoz baholarini ko&apos;rish
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-9 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors ${
                active
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : isDark
                    ? 'bg-[#0E1525] border-white/[0.08] text-slate-300'
                    : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                  active
                    ? 'bg-white/20 text-white'
                    : isDark
                      ? 'bg-white/[0.06] text-slate-300'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {counts[t.id] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : filtered.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${cardClass}`}>
          <BookCheck size={26} className={`mx-auto mb-2 ${muted}`} />
          <div className="text-sm font-semibold">Bu bo&apos;limda vazifalar yo&apos;q</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((hw) => (
            <article
              key={hw.id}
              className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardClass}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-semibold text-blue-500">{hw.groupCode}</span>
                    <h2 className="text-[15px] font-semibold mt-0.5">{hw.title}</h2>
                  </div>
                  {hw.review ? (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-bold tabular-nums shrink-0">
                      {hw.review.scorePct}%
                    </span>
                  ) : hw.tabStatus === 'submitted' ? (
                    <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-500 text-xs font-semibold shrink-0">
                      Topshirilgan
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-500 text-xs font-semibold shrink-0">
                      Kutilmoqda
                    </span>
                  )}
                </div>

                {hw.description && (
                  <p className={`text-xs mt-2 leading-relaxed ${muted}`}>{hw.description}</p>
                )}

                {hw.review && (
                  <div className={`mt-3 rounded-xl border p-3 text-xs space-y-1 ${subBg}`}>
                    <div className="font-semibold text-emerald-500">Tekshiruv xulosasi</div>
                    {hw.review.summary && <div>{hw.review.summary}</div>}
                    {hw.review.recommendations && (
                      <div className={muted}>Tavsiya: {hw.review.recommendations}</div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                <span className={`text-xs inline-flex items-center gap-1 ${muted}`}>
                  <Clock size={12} />
                  <span>{hw.dueAt ? hw.dueAt.slice(0, 10) : 'Muddatsiz'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => openHomework(hw)}
                  className="h-8 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                >
                  {hw.tabStatus === 'pending' ? 'Bajarish' : "Ko'rish"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Homework Submit / Review Modal */}
      {activeHw && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveHw(null);
          }}
        >
          <div className={`w-full max-w-lg rounded-2xl border p-5 my-auto ${cardClass}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold">{activeHw.title}</h2>
                {activeHw.description && (
                  <p className={`text-xs mt-1 ${muted}`}>{activeHw.description}</p>
                )}
              </div>
              <button type="button" onClick={() => setActiveHw(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Interactive test questions if present */}
              {Array.isArray(activeHw.questions) && activeHw.questions.length > 0 && (
                <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                  {activeHw.questions.map((q, idx) => {
                    const qKey = String(q?.id ?? idx);
                    const qText = typeof q === 'string' ? q : q?.question || q?.prompt || q?.text || `Savol ${idx + 1}`;
                    const options = Array.isArray(q?.options) ? q.options : [];
                    return (
                      <div key={qKey} className={`rounded-xl border p-3 ${subBg}`}>
                        <div className="text-xs font-semibold">
                          {idx + 1}. {qText}
                        </div>
                        {options.length > 0 && (
                          <div className="mt-2 space-y-1.5">
                            {options.map((opt, optIdx) => {
                              const checked = Number(selectedAnswers[qKey]) === optIdx;
                              return (
                                <label
                                  key={optIdx}
                                  className="flex items-center gap-2 text-xs cursor-pointer"
                                >
                                  <input
                                    type="radio"
                                    name={`q_${qKey}`}
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedAnswers((prev) => ({ ...prev, [qKey]: optIdx }))
                                    }
                                  />
                                  <span>{String(opt)}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1.5">Yozma javob</label>
                <textarea
                  rows={4}
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  placeholder="Javobingizni shu yerga yozing..."
                  className={`w-full p-3 rounded-xl border text-sm ${
                    isDark
                      ? 'bg-[#060A14] border-white/[0.1] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer text-blue-500">
                  <Paperclip size={14} />
                  <span>{fileName ? `Fayl: ${fileName}` : 'Fayl yoki rasm biriktirish'}</span>
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setFileName(f.name);
                    }}
                  />
                </label>
              </div>

              {activeHw.review && (
                <div className={`rounded-xl border p-3.5 text-xs space-y-1 ${subBg}`}>
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-500">
                    <CheckCircle2 size={14} />
                    <span>Baho: {activeHw.review.scorePct}%</span>
                  </div>
                  {activeHw.review.summary && <div>{activeHw.review.summary}</div>}
                  {activeHw.review.recommendations && (
                    <div className={muted}>{activeHw.review.recommendations}</div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveHw(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Yopish
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={13} />}
                  <span>Topshirish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
