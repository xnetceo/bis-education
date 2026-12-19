import React, { useEffect, useState } from 'react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  Film,
  BookOpen,
  Mic,
  Gem,
  Coins,
  Flame,
  Clock,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';

const EMPTY_STUDENT_AUDIT = {
  studentName: '',
  groupName: '',
  currentUnit: null,
  unitProgressPct: 0,
  crystals: 0,
  coins: 0,
  streakDays: 0,
  skillScores: { vocabulary: 0, grammar: 0, listening: 0, reading: 0, speaking: 0 },
  frequentMissedWords: [],
  recentActivities: [],
  redListWarning: '',
};

/**
 * Slide-over Teacher Audit Drawer showing a student's real learning activity:
 * current Unit & progress, completed exercises, frequent missed words,
 * Movie Listening / Reading / Speaking performance, and Red List warning.
 */
export default function StudentActivityAuditDrawer({
  open = false,
  studentId = '',
  studentName = '',
  groupName = '',
  onClose,
}) {
  const { isDark } = useTheme();
  const [audit, setAudit] = useState(EMPTY_STUDENT_AUDIT);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !studentId) return undefined;
    let active = true;
    setLoading(true);
    studentApi
      .getStudentActivityAudit(studentId)
      .then((res) => {
        if (!active) return;
        if (res && res.ok !== false && (res.currentUnit || res.skillScores)) {
          setAudit({
            ...EMPTY_STUDENT_AUDIT,
            ...res,
            studentName: res.studentName || studentName || '',
            groupName: res.groupName || groupName || '',
          });
        } else {
          setAudit({
            ...EMPTY_STUDENT_AUDIT,
            studentName: studentName || '',
            groupName: groupName || '',
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setAudit({
          ...EMPTY_STUDENT_AUDIT,
          studentName: studentName || '',
          groupName: groupName || '',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, studentId, studentName, groupName]);

  if (!open) return null;

  const panelBg = isDark ? 'bg-[#0E1525] border-white/[0.08] text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className="fixed inset-0 z-[320] flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="O'quvchi faoliyati auditi"
      onClick={onClose}
      data-testid="student-activity-audit-drawer"
    >
      <div
        className={`w-full max-w-lg h-full border-l flex flex-col overflow-hidden ${panelBg}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-current/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-500">
              O&apos;quvchi faoliyati auditi
            </div>
            <h2 className="text-base font-semibold truncate mt-0.5">{audit.studentName}</h2>
            <p className={`text-xs truncate ${muted}`}>{audit.groupName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${softBg}`}
          >
            <X size={16} />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading && <div className={`text-xs ${muted}`}>Ma&apos;lumotlar yangilanmoqda...</div>}

          {/* Red List Warning */}
          {audit.redListStatus?.inRedList && (
            <div
              className={`rounded-xl border p-4 flex items-start gap-2.5 ${
                isDark ? 'bg-rose-500/10 border-rose-500/30' : 'bg-rose-50 border-rose-200'
              }`}
            >
              <AlertTriangle size={17} className="text-rose-500 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-rose-500 uppercase tracking-wide">
                  Red List ogohlantirishi
                </div>
                <p className="text-xs mt-1 leading-relaxed">{audit.redListStatus.reason}</p>
              </div>
            </div>
          )}

          {/* Current Unit + Key Counters */}
          <div className={`rounded-xl border p-4 space-y-3 ${softBg}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold">{audit.currentUnit}</div>
              <span className="text-xs font-bold tabular-nums text-blue-500">
                {audit.unitProgressPct}%
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden bg-slate-200 dark:bg-white/10">
              <div className="h-full bg-blue-600" style={{ width: `${audit.unitProgressPct}%` }} />
            </div>
            <div className="grid grid-cols-4 gap-2 pt-1 text-center">
              <div>
                <div className="text-xs font-bold tabular-nums">
                  {audit.completedExercisesCount}/{audit.totalExercisesCount}
                </div>
                <div className={`text-[10px] ${muted}`}>Mashqlar</div>
              </div>
              <div>
                <div className="text-xs font-bold tabular-nums inline-flex items-center gap-0.5 text-sky-500">
                  <Gem size={11} /> {audit.crystals}
                </div>
                <div className={`text-[10px] ${muted}`}>Kristall</div>
              </div>
              <div>
                <div className="text-xs font-bold tabular-nums inline-flex items-center gap-0.5 text-amber-500">
                  <Coins size={11} /> {audit.coins}
                </div>
                <div className={`text-[10px] ${muted}`}>Tanga</div>
              </div>
              <div>
                <div className="text-xs font-bold tabular-nums inline-flex items-center gap-0.5 text-orange-500">
                  <Flame size={11} /> {audit.streakDays}k
                </div>
                <div className={`text-[10px] ${muted}`}>Seriya</div>
              </div>
            </div>
          </div>

          {/* Skill Performance: Movie Listening / Reading / AI Speaker */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-500">
              Ko&apos;nikmalar natijasi
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div className={`rounded-xl border p-3 ${softBg}`}>
                <Film size={15} className="text-amber-500" />
                <div className="text-sm font-bold tabular-nums mt-1.5">
                  {audit.skillScores?.movieListeningPct ?? 0}%
                </div>
                <div className={`text-[11px] ${muted}`}>Kino Listening</div>
                <div className={`text-[10px] tabular-nums mt-0.5 ${muted}`}>
                  {audit.skillScores?.movieSegmentsDone ?? 0} ta kadr
                </div>
              </div>

              <div className={`rounded-xl border p-3 ${softBg}`}>
                <BookOpen size={15} className="text-blue-500" />
                <div className="text-sm font-bold tabular-nums mt-1.5">
                  {audit.skillScores?.readingAvgPct ?? 0}%
                </div>
                <div className={`text-[11px] ${muted}`}>Reading Lab</div>
                <div className={`text-[10px] tabular-nums mt-0.5 ${muted}`}>
                  {audit.skillScores?.readingCount ?? 0} ta matn
                </div>
              </div>

              <div className={`rounded-xl border p-3 ${softBg}`}>
                <Mic size={15} className="text-emerald-500" />
                <div className="text-sm font-bold tabular-nums mt-1.5">
                  {audit.skillScores?.aiSpeakerAvgPct ?? 0}%
                </div>
                <div className={`text-[11px] ${muted}`}>AI Speaker</div>
                <div className={`text-[10px] tabular-nums mt-0.5 ${muted}`}>
                  {audit.skillScores?.aiSpeakerTurns ?? 0} ta javob
                </div>
              </div>
            </div>
          </div>

          {/* Frequent Missed Words */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-500">
              Eng ko&apos;p xato qilingan so&apos;zlar
            </h3>
            <div className={`rounded-xl border divide-y divide-current/10 ${softBg}`}>
              {(audit.missedWords || []).map((item) => (
                <div key={item.word} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{item.word}</span>
                    <span className={`ml-2 ${muted}`}>— {item.translationUz}</span>
                  </div>
                  <span className="font-semibold tabular-nums text-rose-500">
                    {item.misses} marta xato
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Extra Mandatory Teacher Lessons */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-500">
              Biriktirilgan qo&apos;shimcha darslar
            </h3>
            <div className="space-y-2">
              {(audit.extraLessons || []).map((lesson) => (
                <div
                  key={lesson.id}
                  className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs ${softBg}`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{lesson.title}</div>
                    <div className={`text-[11px] mt-0.5 inline-flex items-center gap-1 ${muted}`}>
                      <Clock size={11} /> Muddat: {lesson.deadlineLabel}
                    </div>
                  </div>
                  <span
                    className={`font-semibold shrink-0 inline-flex items-center gap-1 ${
                      lesson.completed ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  >
                    {lesson.completed ? (
                      <>
                        <CheckCircle2 size={14} /> Bajarilgan
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={14} /> Bajarilmagan
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
