import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  AlertCircle,
  ClipboardCheck,
  X,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { DECISION_SAMPLE_SUBMISSIONS } from './decisionScoringUtils';

const CEFR_LEVELS = [
  'Beginner (A1)',
  'Elementary (A2)',
  'Pre-Intermediate (B1)',
  'Intermediate (B2)',
  'IELTS / Advanced',
];

function getAuthToken() {
  if (typeof window === 'undefined') return '';
  return String(window.localStorage.getItem('bis_access_token') || '').trim();
}

export default function HomeworkDecisionPanel({
  activeGroup,
  onClose,
}) {
  const [level, setLevel] = useState(() => {
    const gLevel = String(activeGroup?.level || '').toLowerCase();
    if (gLevel.includes('a1') || gLevel.includes('begin') || gLevel.includes('start')) return 'Beginner (A1)';
    if (gLevel.includes('b1') || gLevel.includes('pre')) return 'Pre-Intermediate (B1)';
    if (gLevel.includes('b2') || gLevel.includes('inter')) return 'Intermediate (B2)';
    if (gLevel.includes('ielts') || gLevel.includes('c1')) return 'IELTS / Advanced';
    return 'Elementary (A2)';
  });
  const [unitTitle, setUnitTitle] = useState(
    activeGroup?.unitCode ? `${activeGroup.unitCode}` : 'Unit 5 · Past Simple vs Present Perfect'
  );
  const [taskPrompt, setTaskPrompt] = useState(DECISION_SAMPLE_SUBMISSIONS[0].taskPrompt);
  const [submissionText, setSubmissionText] = useState(DECISION_SAMPLE_SUBMISSIONS[0].submissionText);
  const [evaluating, setEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);

  const applySample = (sample) => {
    setLevel(sample.level);
    setUnitTitle(sample.unitTitle);
    setTaskPrompt(sample.taskPrompt);
    setSubmissionText(sample.submissionText);
    setErrorMsg('');
    setResult(null);
  };

  const handleEvaluate = async (e) => {
    if (e) e.preventDefault();
    const cleanSubmission = submissionText.trim();
    if (!cleanSubmission) {
      setErrorMsg("Baholash uchun o'quvchi javobini kiriting.");
      return;
    }

    setEvaluating(true);
    setErrorMsg('');
    try {
      const token = getAuthToken();
      const resp = await fetch(resolveApiUrl('/api/decisions/evaluate-submission'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          level,
          unitTitle: unitTitle.trim(),
          taskPrompt: taskPrompt.trim(),
          submissionText: cleanSubmission,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok || !data?.evaluation) {
        setResult(null);
        setErrorMsg(data?.error || `Baholashda xatolik yuz berdi (HTTP ${resp.status}).`);
        return;
      }
      setResult(data.evaluation);
    } catch {
      setResult(null);
      setErrorMsg("Server bilan bog'lanib bo'lmadi. Qayta urinib ko'ring.");
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div
      data-testid="homework-decision-panel"
      className="mb-5 rounded-xl border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#0f1011] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#23252a] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-[#5e6ad2]/12 text-[#5e6ad2] dark:text-[#828fff] inline-flex items-center justify-center shrink-0">
            <ClipboardCheck size={18} />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15.5px] font-semibold text-slate-900 dark:text-[#f7f8f8] leading-snug">
              Tezkor rubrika baholash va saralash
            </h3>
            <p className="text-[12.5px] text-slate-600 dark:text-[#8a8f98]">
              O&apos;quvchi javobini 3 ta mezon, ha/yo&apos;q tekshiruvi va keyingi qadam bo&apos;yicha bir zumda baholang.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {result && (
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setErrorMsg('');
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-[#34343a] text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0] hover:bg-slate-50 dark:hover:bg-[#18191a] transition-colors cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Tozalash</span>
            </button>
          )}
          {typeof onClose === 'function' && (
            <button
              type="button"
              aria-label="Tezkor baholash oynasini yopish"
              onClick={onClose}
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-[#8a8f98] hover:bg-slate-100 dark:hover:bg-[#18191a] hover:text-slate-900 dark:hover:text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Body Grid */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input Form */}
        <form onSubmit={handleEvaluate} className="lg:col-span-6 space-y-3.5">
          {/* Quick Sample Presets */}
          <div className="space-y-1.5">
            <div className="text-[12px] font-medium text-slate-600 dark:text-[#8a8f98]">
              Tayyor namunalar bilan sinash:
            </div>
            <div className="flex items-center flex-wrap gap-1.5">
              {DECISION_SAMPLE_SUBMISSIONS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  data-testid={`btn-decision-sample-${sample.id}`}
                  onClick={() => applySample(sample)}
                  className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-[#23252a] bg-slate-50 dark:bg-[#141516] text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0] hover:border-[#5e6ad2] hover:text-[#5e6ad2] dark:hover:text-[#828fff] transition-colors cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          {/* CEFR Level Segmented Picker (No native <select>) */}
          <div className="space-y-1.5">
            <span className="block text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0]">
              Guruh darajasi
            </span>
            <div
              role="radiogroup"
              aria-label="Guruh darajasi"
              className="flex flex-wrap gap-1.5"
            >
              {CEFR_LEVELS.map((lv) => {
                const active = level === lv;
                return (
                  <button
                    key={lv}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setLevel(lv)}
                    className={`h-8 px-2.5 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#5e6ad2] bg-[#5e6ad2] text-white'
                        : 'border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#141516] text-slate-700 dark:text-[#d0d6e0] hover:border-slate-300 dark:hover:border-[#34343a]'
                    }`}
                  >
                    {lv}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unit / Prompt */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0]">
                Unit / Mavzu
              </span>
              <input
                type="text"
                value={unitTitle}
                onChange={(e) => setUnitTitle(e.target.value)}
                placeholder="Masalan: Unit 5 · Past Simple"
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#141516] px-3 text-[13px] text-slate-900 dark:text-[#f7f8f8] outline-none focus:border-[#5e6ad2]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0]">
                Topshiriq sharti
              </span>
              <input
                type="text"
                data-testid="decision-task-prompt-input"
                value={taskPrompt}
                onChange={(e) => setTaskPrompt(e.target.value)}
                placeholder="Vazifa shartini yozing..."
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#141516] px-3 text-[13px] text-slate-900 dark:text-[#f7f8f8] outline-none focus:border-[#5e6ad2]"
              />
            </label>
          </div>

          {/* Student Submission Text */}
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-slate-700 dark:text-[#d0d6e0]">
              O&apos;quvchi javobi
            </span>
            <textarea
              rows={4}
              data-testid="decision-submission-textarea"
              value={submissionText}
              onChange={(e) => setSubmissionText(e.target.value)}
              placeholder="O'quvchining yozma vazifasi yoki inshosini shu yerga joylashtiring..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#141516] p-3 text-[13.5px] leading-relaxed text-slate-900 dark:text-[#f7f8f8] outline-none focus:border-[#5e6ad2] resize-y"
            />
          </label>

          {errorMsg && (
            <div
              role="alert"
              data-testid="decision-error-banner"
              className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-[12.5px] font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2"
            >
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[12px] text-slate-500 dark:text-[#8a8f98] tabular-nums">
              {submissionText.trim().length} belgi
            </span>
            <button
              type="submit"
              data-testid="btn-run-decision-eval"
              disabled={evaluating || !submissionText.trim()}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#5e6ad2] hover:bg-[#4e5ac2] text-white text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              {evaluating ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Baholanmoqda...</span>
                </>
              ) : (
                <>
                  <span>Saralash va baholash</span>
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right: Calibrated Results */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-[#23252a] bg-slate-50/70 dark:bg-[#141516] p-4 flex flex-col justify-between">
          {!result ? (
            <div className="my-auto py-8 text-center space-y-2">
              <div className="mx-auto h-10 w-10 rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#18191a] inline-flex items-center justify-center text-slate-500 dark:text-[#8a8f98]">
                <ClipboardCheck size={18} />
              </div>
              <p className="text-[13.5px] font-medium text-slate-800 dark:text-[#f7f8f8]">
                Baholash natijasi shu yerda ko&apos;rinadi
              </p>
              <p className="mx-auto max-w-sm text-[12.5px] text-slate-600 dark:text-[#8a8f98]">
                Mavzuga moslik, keyingi unitga tayyorlik, asosiy kamchilik toifasi va 3 mezonli rubrika ballari bir so&apos;rovda hisoblanadi.
              </p>
            </div>
          ) : (
            <div data-testid="decision-results-view" className="space-y-4">
              {/* Top Score Summary */}
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#23252a]">
                <div>
                  <div className="text-[11.5px] font-medium uppercase tracking-wider text-slate-500 dark:text-[#8a8f98]">
                    Umumiy rubrika natijasi
                  </div>
                  <div
                    data-testid="decision-overall-score"
                    className="text-[28px] font-semibold text-slate-900 dark:text-[#f7f8f8] tabular-nums leading-tight mt-0.5"
                  >
                    {result.overallPercent}%
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11.5px] font-medium text-slate-500 dark:text-[#8a8f98]">
                    O&apos;rtacha ishonchlilik
                  </div>
                  <div className="text-[15px] font-semibold text-slate-800 dark:text-[#d0d6e0] tabular-nums mt-0.5">
                    {Math.round(result.averageConfidence * 100)}%
                  </div>
                </div>
              </div>

              {/* Yes/No Gates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.gates.map((gate) => (
                  <div
                    key={gate.key}
                    data-testid={`decision-gate-${gate.key}`}
                    className="rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#0f1011] px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {gate.passed ? (
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-[#27a644] shrink-0" />
                      ) : (
                        <XCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span className="text-[12.5px] font-medium text-slate-800 dark:text-[#f7f8f8] truncate">
                        {gate.labelUz}
                      </span>
                    </div>
                    <span className="text-[12px] font-semibold tabular-nums text-slate-700 dark:text-[#d0d6e0] shrink-0">
                      {gate.passed ? 'Ha' : "Yo'q"} ({Math.round(gate.probability * 100)}%)
                    </span>
                  </div>
                ))}
              </div>

              {/* Categorization & Recommended Action */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.categories.map((cat) => (
                  <div
                    key={cat.key}
                    data-testid={`decision-choice-${cat.key}`}
                    className="rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#0f1011] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-[#8a8f98]">
                      <span>{cat.labelUz}</span>
                      <span className="tabular-nums font-medium">
                        {Math.round(cat.confidence * 100)}%
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-slate-900 dark:text-[#f7f8f8]">
                      {cat.choiceLabelUz}
                    </div>
                    <div className="space-y-1 pt-1">
                      {cat.probabilities.slice(0, 3).map((opt) => (
                        <div key={opt.id} className="flex items-center gap-2 text-[11px]">
                          <span className="w-28 truncate text-slate-600 dark:text-[#8a8f98]">
                            {opt.labelUz}
                          </span>
                          <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-[#191a1b] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#5e6ad2]"
                              style={{ width: `${Math.round(opt.probability * 100)}%` }}
                            />
                          </div>
                          <span className="w-8 text-right tabular-nums text-slate-600 dark:text-[#d0d6e0]">
                            {Math.round(opt.probability * 100)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Ordered Rubric Criteria */}
              <div className="space-y-2">
                <div className="text-[11.5px] font-medium uppercase tracking-wider text-slate-500 dark:text-[#8a8f98]">
                  Rubrika mezonlari (0–4)
                </div>
                {result.rubric.map((item) => (
                  <div
                    key={item.key}
                    data-testid={`decision-rubric-${item.key}`}
                    className="rounded-lg border border-slate-200 dark:border-[#23252a] bg-white dark:bg-[#0f1011] px-3 py-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-slate-900 dark:text-[#f7f8f8]">
                        {item.labelUz}
                      </span>
                      <span className="text-[12px] font-semibold tabular-nums text-slate-700 dark:text-[#d0d6e0]">
                        {item.rawScore} / {item.maxScore} · {item.topLevelShortUz}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#191a1b] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#5e6ad2]"
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
