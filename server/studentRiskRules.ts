/**
 * Pure, transparent Student Risk (Xavf) & Watchlist (Nazorat) evaluation rules.
 *
 * Nazorat (is_nazorat_flagged):
 *  - >= 2 unexcused absences in the last 14 days, OR
 *  - Homework completion < 60% (when homework data exists), OR
 *  - Rating between 60% and 74% inclusive, OR
 *  - Manually flagged by teacher.
 *
 * Xavf (is_xavf_flagged):
 *  - >= 3 consecutive absences, OR
 *  - Payment overdue >= 5 days (excluding new trial students), OR
 *  - Rating < 60% (when rating > 0), OR
 *  - Manually flagged by teacher.
 */

export interface StudentAttendanceEntryLike {
  lessonDate: string; // YYYY-MM-DD
  attendance: string; // present | late | absent | excused | excused_support
}

export interface StudentRiskInput {
  attendanceHistory: StudentAttendanceEntryLike[];
  todayDateIso: string; // YYYY-MM-DD in Asia/Tashkent
  hwPct: number;
  hasHomeworkData?: boolean;
  rating: number;
  isPaid: boolean;
  isTrial: boolean;
  paidUntilIso?: string;
  manualXavf?: boolean;
  manualNazorat?: boolean;
}

export interface StudentRiskEvaluation {
  isXavf: boolean;
  isNazorat: boolean;
  autoXavf: boolean;
  autoNazorat: boolean;
  unexcusedAbsencesLast14Days: number;
  consecutiveAbsences: number;
  paymentOverdueDays: number;
  xavfReasons: string[];
  nazoratReasons: string[];
  riskExplanation: string;
}

export const RISK_RULES_SUMMARY_UZ = {
  nazorat:
    "Nazorat qoidasi: oxirgi 14 kunda 2+ sababsiz kelmaslik, uyga vazifa < 60%, reyting 60–74% yoki ustoz belgilashi.",
  xavf:
    "Xavf qoidasi: 3+ marta ketma-ket dars qoldirish, to'lov 5+ kun kechikishi, reyting < 60% yoki ustoz belgilashi.",
};

function parseIsoDayMs(iso: string): number | null {
  const clean = String(iso || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const ms = Date.parse(`${clean}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function computeOverdueDays(
  paidUntilIso: string | undefined,
  todayDateIso: string,
  isPaid: boolean,
  isTrial: boolean
): number {
  if (isTrial) return 0;
  const dueMs = parseIsoDayMs(paidUntilIso || '');
  const todayMs = parseIsoDayMs(todayDateIso);
  if (dueMs === null || todayMs === null) {
    return isPaid ? 0 : 5;
  }
  const diffDays = Math.floor((todayMs - dueMs) / (24 * 3600 * 1000));
  if (diffDays <= 0) return 0;
  return diffDays;
}

export function evaluateStudentRiskFlags(input: StudentRiskInput): StudentRiskEvaluation {
  const todayMs = parseIsoDayMs(input.todayDateIso) ?? Date.now();
  const fourteenDaysAgoMs = todayMs - 14 * 24 * 3600 * 1000;

  const sortedHistory = [...(input.attendanceHistory || [])]
    .filter((entry) => Boolean(entry?.attendance))
    .sort((a, b) => String(b.lessonDate || '').localeCompare(String(a.lessonDate || '')));

  // Count unexcused absences ('absent') within last 14 days
  let unexcusedAbsencesLast14Days = 0;
  for (const entry of sortedHistory) {
    const att = String(entry.attendance || '').toLowerCase();
    if (att !== 'absent') continue;
    const entryMs = parseIsoDayMs(entry.lessonDate);
    if (entryMs !== null && entryMs >= fourteenDaysAgoMs && entryMs <= todayMs + 24 * 3600 * 1000) {
      unexcusedAbsencesLast14Days += 1;
    }
  }

  // Count consecutive absences from the most recent lesson backwards
  let consecutiveAbsences = 0;
  for (const entry of sortedHistory) {
    const att = String(entry.attendance || '').toLowerCase();
    if (att === 'absent' || att === 'excused' || att === 'excused_support') {
      consecutiveAbsences += 1;
    } else {
      break;
    }
  }

  const paymentOverdueDays = computeOverdueDays(
    input.paidUntilIso,
    input.todayDateIso,
    input.isPaid,
    input.isTrial
  );

  const rating = Number(input.rating) || 0;
  const hwPct = Number(input.hwPct) || 0;
  const hasHw = input.hasHomeworkData !== undefined ? Boolean(input.hasHomeworkData) : hwPct > 0;

  const xavfReasons: string[] = [];
  if (consecutiveAbsences >= 3) {
    xavfReasons.push(`${consecutiveAbsences} marta ketma-ket dars qoldirgan`);
  }
  if (!input.isTrial && paymentOverdueDays >= 5) {
    xavfReasons.push(`To'lov ${paymentOverdueDays} kun kechikkan`);
  }
  if (rating > 0 && rating < 60) {
    xavfReasons.push(`Reyting past (${rating}% < 60%)`);
  }
  if (input.manualXavf) {
    xavfReasons.push('Ustoz tomonidan Xavf belgilangan');
  }

  const nazoratReasons: string[] = [];
  if (unexcusedAbsencesLast14Days >= 2) {
    nazoratReasons.push(`Oxirgi 14 kunda ${unexcusedAbsencesLast14Days} marta sababsiz kelmagan`);
  }
  if (hasHw && hwPct < 60) {
    nazoratReasons.push(`Uyga vazifa bajarilishi past (${hwPct}% < 60%)`);
  }
  if (rating >= 60 && rating <= 74) {
    nazoratReasons.push(`Reyting nazorat oralig'ida (${rating}%)`);
  }
  if (input.manualNazorat) {
    nazoratReasons.push('Ustoz tomonidan Nazorat belgilangan');
  }

  const autoXavf =
    consecutiveAbsences >= 3 ||
    (!input.isTrial && paymentOverdueDays >= 5) ||
    (rating > 0 && rating < 60);

  const autoNazorat =
    unexcusedAbsencesLast14Days >= 2 ||
    (hasHw && hwPct < 60) ||
    (rating >= 60 && rating <= 74);

  const isXavf = Boolean(autoXavf || input.manualXavf);
  const isNazorat = Boolean(autoNazorat || input.manualNazorat);

  const allReasons = [...xavfReasons, ...nazoratReasons];
  const riskExplanation =
    allReasons.length > 0
      ? allReasons.join(' • ')
      : "Ko'rsatkichlar me'yorda";

  return {
    isXavf,
    isNazorat,
    autoXavf,
    autoNazorat,
    unexcusedAbsencesLast14Days,
    consecutiveAbsences,
    paymentOverdueDays,
    xavfReasons,
    nazoratReasons,
    riskExplanation,
  };
}
