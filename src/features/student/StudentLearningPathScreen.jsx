import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  Lock,
  Play,
  Award,
  AlertTriangle,
  BookOpen,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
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
  const [pathData, setPathData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeNode, setActiveNode] = useState(null);

  const loadPath = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await studentApi.getLearningPath();
      const rawUnits = Array.isArray(res?.units) ? res.units : [];
      const normalizedUnits = rawUnits.map((u, idx) => {
        if (Array.isArray(u.nodes) && u.nodes.length > 0) return u;
        const unitNum = Number(u.unitNumber ?? idx + 1);
        const uKey = String(u.unitKey || `${res?.bookId || 'unit'}:${unitNum}`);
        const pct = Math.max(0, Math.min(100, Number(u.progressPct ?? 0)));
        const status = u.status || (pct >= 100 ? 'completed' : idx === 0 ? 'current' : 'locked');
        return {
          id: uKey,
          unitNumber: unitNum,
          title: u.unitTitle || u.title || `Unit ${unitNum}`,
          subtitle: u.subtitle || res?.bookTitle || '',
          progressPct: pct,
          nodes: [
            {
              id: uKey,
              unitKey: uKey,
              title: u.unitTitle || u.title || `Unit ${unitNum}`,
              subtitle: u.subtitle || `${pct}% bajarildi`,
              kind: u.kind || 'lesson',
              status,
              progressPct: pct,
            },
          ],
        };
      });

      const redRaw = res?.redListWarning || res?.redListStatus;
      const redListWarning =
        redRaw && (redRaw.active || redRaw.isRedList || redRaw.inRedList)
          ? {
              active: true,
              title: redRaw.title || "Majburiy qo'shimcha dars",
              message: redRaw.message || redRaw.reason || "Muddati o'tgan vazifani yakunlang.",
              deadlineLabel: redRaw.deadlineLabel || '',
              unitKey: redRaw.unitKey || '',
            }
          : null;

      setPathData({
        bookId: res?.bookId || '',
        bookTitle: res?.bookTitle || '',
        level: res?.level || res?.groupLevel || '',
        overallProgressPct: Number(
          res?.overallProgressPct ??
            (normalizedUnits.length
              ? Math.round(
                  normalizedUnits.reduce((s, u) => s + Number(u.progressPct || 0), 0) /
                    normalizedUnits.length
                )
              : 0)
        ),
        redListWarning,
        units: normalizedUnits,
      });
    } catch (err) {
      setPathData(null);
      setLoadError(err?.message || "Darslar yo'lini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPath();
  }, [loadPath]);

  // Auto-start unit when navigated via ?start=unitKey
  useEffect(() => {
    const startKey = searchParams.get('start');
    if (!startKey || activeNode || !pathData?.units?.length) return;
    const allNodes = pathData.units.flatMap((u) => u.nodes || []);
    const found = allNodes.find((n) => n.unitKey === startKey && n.status !== 'locked');
    if (found) {
      setActiveNode(found);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('start');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, pathData, activeNode, setSearchParams]);

  const handleUnitCompleted = () => {
    loadPath();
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
            {activeTab === 'path' ? "Darslar yo'li" : "So'z yodlash (SRS)"}
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            {pathData?.bookTitle
              ? `${pathData.bookTitle}${pathData.level ? ` · ${pathData.level}` : ''} · Umumiy progress: ${pathData.overallProgressPct}%`
              : "Guruh darsligi bo'yicha unitlar va lug'at mashqlari"}
          </p>
        </div>

        <div className={`inline-flex rounded-xl border p-1 self-start ${cardBg}`}>
          <button
            type="button"
            onClick={() => setActiveTab('path')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'path' ? 'bg-blue-600 text-white' : muted
            }`}
          >
            <BookOpen size={14} />
            <span>Darslar yo&apos;li</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vocab')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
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
      ) : loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg} ${muted}`}>
          <Loader2 size={18} className="animate-spin inline mr-2" />
          Darslar yo&apos;li yuklanmoqda...
        </div>
      ) : loadError || !pathData?.units?.length ? (
        <div className={`rounded-2xl border p-10 text-center space-y-3 ${cardBg}`}>
          <BookOpen size={26} className={`mx-auto ${loadError ? 'text-rose-500' : muted}`} />
          <div className="text-sm font-semibold">
            {loadError || "Hozircha darslar yo'li biriktirilmagan"}
          </div>
          <p className={`text-xs max-w-md mx-auto ${muted}`}>
            {loadError
              ? "Server bilan aloqani tekshirib qayta yuklab ko'ring."
              : "Ustozingiz guruhingizga darslik biriktirganda barcha unitlar shu yerda ochiladi."}
          </p>
          <button
            type="button"
            onClick={loadPath}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Yangilash</span>
          </button>
        </div>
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
                    {pathData.redListWarning.message}
                    {pathData.redListWarning.deadlineLabel
                      ? ` · Muddat: ${pathData.redListWarning.deadlineLabel}`
                      : ''}
                  </p>
                </div>
              </div>
              {pathData.redListWarning.unitKey && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveNode({
                      unitKey: pathData.redListWarning.unitKey,
                      title: pathData.redListWarning.title,
                      kind: 'extra_mandatory',
                    })
                  }
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Boshlash
                </button>
              )}
            </div>
          )}

          {/* Zigzag Vertical Units Path */}
          <div className="space-y-6">
            {pathData.units.map((unit) => (
              <section key={unit.id || unit.unitNumber} className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${cardBg}`}>
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-current/10">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-500">
                      Unit {unit.unitNumber}
                    </div>
                    <h2 className="text-base font-semibold mt-0.5">{unit.title}</h2>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold tabular-nums">{unit.progressPct}%</div>
                    <div className={`w-24 h-1.5 rounded-full overflow-hidden mt-1 ${isDark ? 'bg-white/10' : 'bg-slate-200'}`}>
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
                            {isCurrent && <NodeRing pct={node.progressPct || 0} isDark={isDark} />}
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
                            {node.subtitle && <div className={`text-xs mt-0.5 ${muted}`}>{node.subtitle}</div>}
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
                          className={`h-9 px-3.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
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
