import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  Lock,
  Play,
  Award,
  AlertTriangle,
  Star,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { DEMO_LEARNING_PATH } from './studentLearningUtils';
import StudentExercisePlayer from './StudentExercisePlayer';
import StudentVocabTrainer from './StudentVocabTrainer';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

function NodeRing({ pct = 0, isDark }) {
  const size = 60;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
  return (
    <svg width={size} height={size} className="-rotate-90 absolute inset-0" aria-hidden="true">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0'}
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="#2563EB"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
      />
    </svg>
  );
}

export default function StudentLearningPathScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab =
    searchParams.get('tab') === 'vocab' || searchParams.get('skill') === 'vocabulary'
      ? 'vocab'
      : 'path';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [pathData, setPathData] = useState(DEMO_LEARNING_PATH);
  const [activeNode, setActiveNode] = useState(null);

  useEffect(() => {
    let active = true;
    studentApi
      .getLearningPath()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.units) && res.units.length) {
          // Normalize flat server units (`{ unitNumber, unitTitle, unitKey, progressPct, status }`)
          // into the grouped `unit.nodes` shape expected by the roadmap renderer.
          const normalizedUnits = res.units.map((u, idx) => {
            if (Array.isArray(u.nodes) && u.nodes.length > 0) return u;
            const unitNum = Number(u.unitNumber ?? idx + 1);
            const uKey = String(u.unitKey || `${res.bookId || 'unit'}:${unitNum}`);
            const pct = Math.max(0, Math.min(100, Number(u.progressPct ?? 0)));
            const status = u.status || (pct >= 100 ? 'completed' : idx === 0 ? 'current' : 'locked');
            return {
              id: uKey,
              title: u.unitTitle || u.title || `Unit ${unitNum}`,
              subtitle: u.subtitle || res.bookTitle || '',
              nodes: [
                {
                  id: uKey,
                  unitKey: uKey,
                  title: u.unitTitle || u.title || `Unit ${unitNum}`,
                  type: 'lesson',
                  status,
                  progressPct: pct,
                  xpReward: Number(u.xpReward || 25),
                },
              ],
            };
          });
          setPathData({
            ...res,
            level: res.level || res.groupLevel || res.bookTitle || '',
            overallProgressPct: Number(
              res.overallProgressPct ??
                Math.round(
                  res.units.reduce((s, u) => s + Number(u.progressPct || 0), 0) /
                    Math.max(1, res.units.length)
                )
            ),
            redListWarning: res.redListWarning || (res.redListStatus?.inRedList ? res.redListStatus : null),
            units: normalizedUnits,
          });
        }
      })
      .catch(() => {
        // Use fallback path on transient network failure
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-start unit when navigated via ?start=unitKey
  useEffect(() => {
    const startKey = searchParams.get('start');
    if (!startKey || activeNode) return;
    const allNodes = (pathData.units || []).flatMap((u) => u.nodes || []);
    const found = allNodes.find((n) => n.unitKey === startKey && n.status !== 'locked');
    if (found) {
      setActiveNode(found);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('start');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, pathData, activeNode, setSearchParams]);

  const handleUnitCompleted = (completedUnitKey) => {
    setPathData((prev) => {
      let unlockNext = false;
      const units = (prev.units || []).map((unit) => {
        const nodes = (unit.nodes || []).map((node) => {
          if (node.unitKey === completedUnitKey) {
            unlockNext = true;
            return { ...node, status: 'completed', progressPct: 100, stars: 3 };
          }
          if (unlockNext && node.status === 'locked') {
            unlockNext = false;
            return { ...node, status: 'current', progressPct: 0 };
          }
          return node;
        });
        const doneCount = nodes.filter((n) => n.status === 'completed').length;
        return {
          ...unit,
          nodes,
          progressPct: nodes.length ? Math.round((doneCount / nodes.length) * 100) : 0,
        };
      });
      return { ...prev, units };
    });
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  if (activeNode) {
    return (
      <StudentExercisePlayer
        unitKey={activeNode.unitKey}
        unitTitle={activeNode.title}
        isExam={activeNode.kind === 'exam'}
        onExit={() => setActiveNode(null)}
        onCompleted={handleUnitCompleted}
      />
    );
  }

  return (
    <div className="space-y-6" data-testid="student-learning-path">
      {/* Header + Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
            {activeTab === 'path' ? 'Darslar yo‘li' : 'So‘z yodlash (SRS)'}
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            {pathData.bookTitle} · {pathData.level} · Umumiy progress: {pathData.overallProgressPct}%
          </p>
        </div>

        <div className={`inline-flex rounded-xl border p-1 self-start ${cardBg}`}>
          <button
            type="button"
            onClick={() => setActiveTab('path')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTab === 'path' ? 'bg-blue-600 text-white' : muted
            }`}
          >
            <BookOpen size={14} />
            <span>Darslar yo&apos;li</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vocab')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTab === 'vocab' ? 'bg-blue-600 text-white' : muted
            }`}
          >
            <Sparkles size={14} />
            <span>So&apos;z yodlash</span>
          </button>
        </div>
      </div>

      {activeTab === 'vocab' ? (
        <StudentVocabTrainer />
      ) : (
        <div className="space-y-6">
          {/* Mandatory Extra Lesson Alert */}
          {pathData.redListWarning?.active && (
            <div
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isDark ? 'bg-rose-500/[0.08] border-rose-500/25' : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold">{pathData.redListWarning.title}</div>
                  <p className={`text-xs mt-0.5 ${muted}`}>
                    {pathData.redListWarning.message} · Muddat: {pathData.redListWarning.deadlineLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setActiveNode({
                    unitKey: pathData.redListWarning.unitKey || 'extra-past-simple-drill',
                    title: pathData.redListWarning.title,
                    kind: 'extra_mandatory',
                  })
                }
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0"
              >
                Boshlash
              </button>
            </div>
          )}

          {/* Zigzag Vertical Units Path */}
          <div className="space-y-6">
            {(pathData.units || []).map((unit) => (
              <section key={unit.unitNumber} className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${cardBg}`}>
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-current/10">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-500">
                      Unit {unit.unitNumber}
                    </div>
                    <h2 className="text-base font-semibold mt-0.5">{unit.title}</h2>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold tabular-nums">{unit.progressPct}%</div>
                    <div className="w-24 h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-white/10 mt-1">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${unit.progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Zigzag Node Trail */}
                <div className="relative flex flex-col items-center gap-4 py-2">
                  {(unit.nodes || []).map((node, nodeIdx) => {
                    const offsetClass =
                      nodeIdx % 3 === 1
                        ? 'sm:translate-x-10'
                        : nodeIdx % 3 === 2
                          ? 'sm:-translate-x-10'
                          : '';
                    const isCompleted = node.status === 'completed';
                    const isCurrent = node.status === 'current';
                    const isLocked = node.status === 'locked';
                    const isExam = node.kind === 'exam';
                    const isExtra = node.kind === 'extra_mandatory';

                    return (
                      <div
                        key={node.unitKey}
                        className={`w-full max-w-md rounded-xl border p-3.5 flex items-center justify-between gap-3 transition-transform ${offsetClass} ${
                          isCurrent
                            ? isDark
                              ? 'border-blue-500/45 bg-blue-600/[0.08]'
                              : 'border-blue-300 bg-blue-50/70'
                            : isExtra
                              ? isDark
                                ? 'border-amber-500/35 bg-amber-500/[0.06]'
                                : 'border-amber-200 bg-amber-50/70'
                              : softBg
                        } ${isLocked ? 'opacity-65' : ''}`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="relative w-[60px] h-[60px] flex items-center justify-center shrink-0">
                            {isCurrent && <NodeRing pct={node.progressPct || 15} isDark={isDark} />}
                            <div
                              className={`w-11 h-11 rounded-full flex items-center justify-center ${
                                isCompleted
                                  ? 'bg-emerald-500 text-white'
                                  : isExam && !isLocked
                                    ? 'bg-amber-500 text-white'
                                    : isCurrent
                                      ? 'bg-blue-600 text-white'
                                      : isDark
                                        ? 'bg-white/[0.06] text-slate-400'
                                        : 'bg-slate-200 text-slate-500'
                              }`}
                            >
                              {isCompleted ? (
                                <Check size={19} strokeWidth={2.2} />
                              ) : isLocked ? (
                                <Lock size={17} strokeWidth={1.75} />
                              ) : isExam ? (
                                <Award size={19} strokeWidth={1.75} />
                              ) : (
                                <Play size={17} strokeWidth={2} />
                              )}
                            </div>
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-semibold truncate">{node.title}</span>
                              {isExam && !String(node.title || '').toUpperCase().includes('EXAM') && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                                  EXAM
                                </span>
                              )}
                            </div>
                            <div className={`text-xs mt-0.5 ${muted}`}>{node.subtitle}</div>
                            {isCompleted && (
                              <div className="flex items-center gap-0.5 mt-1 text-amber-500">
                                {[0, 1, 2].map((s) => (
                                  <Star
                                    key={s}
                                    size={12}
                                    fill={s < (node.stars || 3) ? 'currentColor' : 'none'}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (isLocked) {
                              toast.info('Avval oldingi bosqichni yakunlang.');
                              return;
                            }
                            setActiveNode(node);
                          }}
                          className={`h-9 px-3.5 rounded-lg text-xs font-semibold shrink-0 ${
                            isLocked
                              ? isDark
                                ? 'bg-white/[0.05] text-slate-400'
                                : 'bg-slate-200 text-slate-500'
                              : isCurrent
                                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                : isDark
                                  ? 'bg-[#0E1525] border border-white/[0.12] text-slate-200 hover:bg-white/[0.06]'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isLocked ? 'Yopiq' : isCompleted ? 'Takrorlash' : 'Boshlash'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
