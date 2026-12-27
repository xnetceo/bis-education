/**
 * Blue Education — Phase 5 Operational Excellence API Routes
 *
 * Strictly backed by live PostgreSQL tables (`placement_audio_reviews`,
 * `placement_waitlist`, `center_holidays`, `makeup_tokens`,
 * `teacher_substitutions`, `anonymous_feedback`, `attendance_sync_ops`,
 * plus existing `groups`, `group_enrollments`, `group_lesson_schedule`,
 * `lesson_student_records`, `student_tuition_payments`, `expenses`,
 * `expense_categories`, `staff_payroll_profiles`, `staff_payroll_payouts`,
 * `teacher_monthly_payouts`, `teacher_payout_transfers`,
 * `student_badge_requests`, `lead_channels`, `center_payment_settings`, `users`).
 *
 * ZERO mock/fallback numbers. ZERO "Yiqildi" wording in adaptive placement.
 * Honest unconnected states for Telegram & Payme/Click/Uzum/OFD/MXIK.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isPlaceholderEnvValue,
  isUUID,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { getPgPool } from './pgFallback.ts';
import { sendTelegramBotMessage } from './smsService.ts';
import { broadcastDataChanged } from './wsHub.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface Phase5OpsDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const DIRECTOR_ROLES = new Set(['director', 'admin', 'super_admin', 'owner']);
const RECEPTION_DIRECTOR_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);
const TEACHER_DIRECTOR_ROLES = new Set([
  'main_teacher',
  'support_teacher',
  'teacher',
  'director',
  'admin',
  'super_admin',
  'owner',
]);
const STAFF_ROLES = new Set([
  'main_teacher',
  'support_teacher',
  'teacher',
  'reception',
  'director',
  'admin',
  'super_admin',
  'owner',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_RE = /^\d{4}-\d{2}$/;
const INACTIVE_ENROLLMENT_STATUSES = new Set([
  'black_list',
  'lost_churned',
  'graduated',
  'dropped',
  'archived',
]);
const WAITLIST_STATUSES = new Set([
  'waiting',
  'hold_active',
  'contacted',
  'enrolled',
  'expired',
  'cancelled',
]);
const AUDIO_DECISIONS = new Set([
  'approved',
  'adjusted_level',
  'foundation_track',
  'rejected',
]);
const SUBSTITUTION_STATUSES = new Set(['scheduled', 'completed', 'cancelled']);
const FEEDBACK_CATEGORIES = new Set([
  'teaching',
  'schedule',
  'facility',
  'finance',
  'service',
  'suggestion',
  'complaint',
  'general',
]);

export type AdaptivePlacementRoutePath =
  | 'direct_group'
  | 'audio_borderline'
  | 'foundation_track'
  | 'seat_hold_24h'
  | 'auto_waitlist';

export type CefrLevelCode =
  | 'A1_beginner'
  | 'A2_elementary'
  | 'B1_pre_intermediate'
  | 'B1_plus_intermediate'
  | 'B2_upper_intermediate'
  | 'C1_advanced'
  | 'IELTS_band_7_plus';

export interface PlacementOpenGroupCandidate {
  groupId: string;
  groupCode: string;
  level: string;
  enrolledCount: number;
  maxCapacity: number;
  lessonStartTime?: string;
  lessonEndTime?: string;
  scheduleType?: string;
  roomNumber?: string;
  monthlyPriceSom?: number;
}

export interface AdaptivePlacementInput {
  grammarPct: number;
  vocabPct: number;
  readingPct: number;
  listeningPct: number;
  speakingStatus?: string;
  requestSeatHold?: boolean;
  openGroups?: PlacementOpenGroupCandidate[];
}

export interface AdaptivePlacementResult {
  routePath: AdaptivePlacementRoutePath;
  recommendedLevel: CefrLevelCode;
  recommendedLevelLabel: string;
  compositePct: number;
  skillBreakdown: {
    grammarPct: number;
    vocabPct: number;
    readingPct: number;
    listeningPct: number;
    speakingStatus: string;
    skillSpreadPct: number;
  };
  headlineUz: string;
  messageUz: string;
  nextActionUz: string;
  needsAudioReview: boolean;
  holdDurationHours: number | null;
  matchingOpenGroups: PlacementOpenGroupCandidate[];
  matchingFullGroupsCount: number;
}

export interface BreakEvenResult {
  fixedExpensesSom: number;
  avgPricePerStudentSom: number;
  avgTeacherSharePct: number;
  avgTeacherShareSom: number;
  avgVariableCostPerStudentSom: number;
  avgNetContributionPerStudentSom: number;
  breakEvenStudents: number | null;
  reasonUz: string;
}

export interface HolidayRecordLike {
  holiday_date?: string | null;
  holidayDate?: string | null;
  date?: string | null;
  is_recurring_yearly?: boolean | null;
  isRecurringYearly?: boolean | null;
}

export interface DailyBriefingAttentionItem {
  key: string;
  type: 'overdue_debtors' | 'pending_badges' | 'pending_groups' | 'audio_reviews';
  title: string;
  count: number;
  severity: 'high' | 'medium';
  actionUrl: string;
  detail: string;
}

export interface DailyBriefingPayload {
  dateIso: string;
  yesterdayIso: string;
  yesterdayRevenueSom: number;
  yesterdayPaymentsCount: number;
  activeStudentsCount: number;
  activeEnrollmentsCount: number;
  todayAttendancePct: number | null;
  todayAttendanceBreakdown: {
    totalMarked: number;
    present: number;
    late: number;
    absent: number;
    excusedSupport: number;
  };
  debtorsCount: number;
  totalDebtSom: number;
  overdueDebtorsCount: number;
  attentionItems: DailyBriefingAttentionItem[];
  allClear: boolean;
  telegramConfigured: boolean;
  telegramMissingFields: string[];
  formattedText: string;
}

export interface GatewayStatusItem {
  key: 'payme' | 'click' | 'uzum' | 'ofd_mxik';
  name: string;
  configured: boolean;
  modeLabel: string;
  missingFields: string[];
  details: string;
}

const LEVEL_LABELS_UZ: Record<CefrLevelCode, string> = {
  A1_beginner: 'Beginner (A1)',
  A2_elementary: 'Elementary (A2)',
  B1_pre_intermediate: 'Pre-Intermediate (B1)',
  B1_plus_intermediate: 'Intermediate (B1+)',
  B2_upper_intermediate: 'Upper-Intermediate (B2)',
  C1_advanced: 'Advanced (C1)',
  IELTS_band_7_plus: 'IELTS 7.0+',
};

const LEVEL_CUTOFFS = [30, 45, 60, 72, 84, 93];

function clampPct(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function roleOf(actor: any): string {
  return firstNonEmpty(actor?.dbRole, actor?.role).toLowerCase();
}

function shiftIsoDate(dateIso: string, deltaDays: number): string {
  const ms = Date.parse(`${dateIso.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(ms)) return dateIso.slice(0, 10);
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function tashkentDateOf(isoOrDate: unknown): string {
  const s = strVal(isoOrDate);
  if (!s) return '';
  if (ISO_DATE_RE.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Date(d.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}

function tashkentMonthOf(isoOrDate: unknown): string {
  const d = tashkentDateOf(isoOrDate);
  return ISO_DATE_RE.test(d) ? d.slice(0, 7) : strVal(isoOrDate).slice(0, 7);
}

function formatSom(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
}

export function normalizeCefrLevel(raw: unknown): CefrLevelCode {
  const low = strVal(raw).toLowerCase();
  if (low.includes('ielts')) return 'IELTS_band_7_plus';
  if (low.includes('c1') || low.includes('advanced')) return 'C1_advanced';
  if (low.includes('b2') || low.includes('upper')) return 'B2_upper_intermediate';
  if (low.includes('plus') || low.includes('b1+') || (low.includes('intermediate') && !low.includes('pre') && !low.includes('upper'))) {
    return 'B1_plus_intermediate';
  }
  if (low.includes('b1') || low.includes('pre')) return 'B1_pre_intermediate';
  if (low.includes('a2') || low.includes('elementary')) return 'A2_elementary';
  return 'A1_beginner';
}

export function normalizeAttendanceEnum(raw: unknown): 'present' | 'late' | 'absent' | 'excused_support' | null {
  const low = strVal(raw).toLowerCase();
  if (low === 'present' || low === 'keldi') return 'present';
  if (low === 'late' || low === 'kechikdi') return 'late';
  if (low === 'absent' || low === 'kelmadi' || low === 'yoq') return 'absent';
  if (low === 'excused_support' || low === 'excused' || low === 'sababli') return 'excused_support';
  return null;
}

/**
 * Pure helper: 2-stage Adaptive Placement 5-path router.
 * Positive framing strictly — NEVER outputs "Yiqildi" / failure language.
 */
export function evaluateAdaptivePlacement(input: AdaptivePlacementInput): AdaptivePlacementResult {
  const grammarPct = clampPct(input.grammarPct);
  const vocabPct = clampPct(input.vocabPct);
  const readingPct = clampPct(input.readingPct);
  const listeningPct = clampPct(input.listeningPct);
  const speakingStatus = firstNonEmpty(input.speakingStatus, 'not_started').toLowerCase();

  const compositePct = Math.round(
    grammarPct * 0.3 + vocabPct * 0.25 + readingPct * 0.25 + listeningPct * 0.2
  );
  const skills = [grammarPct, vocabPct, readingPct, listeningPct];
  const skillSpreadPct = Math.max(...skills) - Math.min(...skills);

  let recommendedLevel: CefrLevelCode = 'A1_beginner';
  if (compositePct >= 93) recommendedLevel = 'C1_advanced';
  else if (compositePct >= 84) recommendedLevel = 'B2_upper_intermediate';
  else if (compositePct >= 72) recommendedLevel = 'B1_plus_intermediate';
  else if (compositePct >= 60) recommendedLevel = 'B1_pre_intermediate';
  else if (compositePct >= 45) recommendedLevel = 'A2_elementary';
  else recommendedLevel = 'A1_beginner';

  // Strict level matching: ONLY groups whose normalized level equals recommendedLevel.
  const levelGroups = (Array.isArray(input.openGroups) ? input.openGroups : []).filter(
    (g) => normalizeCefrLevel(g.level) === recommendedLevel
  );
  const matchingOpenGroups = levelGroups.filter(
    (g) => Math.max(0, numVal(g.maxCapacity, 0)) > Math.max(0, numVal(g.enrolledCount, 0))
  );
  const matchingFullGroupsCount = levelGroups.length - matchingOpenGroups.length;

  const isNearCutoff = LEVEL_CUTOFFS.some((cut) => Math.abs(compositePct - cut) <= 2);
  const isSpikyProfile = skillSpreadPct >= 35;

  const isBorderlineAudio =
    speakingStatus === 'pending' ||
    speakingStatus === 'completed_borderline' ||
    ((isNearCutoff || isSpikyProfile) &&
      speakingStatus !== 'completed_strong' &&
      speakingStatus !== 'completed_weak' &&
      compositePct >= 28);

  const isFoundation =
    !isBorderlineAudio &&
    (compositePct < 30 || (speakingStatus === 'completed_weak' && compositePct < 45));

  const levelLabel = LEVEL_LABELS_UZ[recommendedLevel];
  const skillBreakdown = {
    grammarPct,
    vocabPct,
    readingPct,
    listeningPct,
    speakingStatus,
    skillSpreadPct,
  };

  if (isBorderlineAudio) {
    return {
      routePath: 'audio_borderline',
      recommendedLevel,
      recommendedLevelLabel: levelLabel,
      compositePct,
      skillBreakdown,
      headlineUz: "Ustoz bilan qisqa og'zaki audio tekshiruv",
      messageUz:
        `Natijangiz ${compositePct}% (${levelLabel} chegarasi). Sizga eng mos guruhni aniq tanlash uchun ustoz 30-60 soniyalik audio javobingizni tekshiradi.`,
      nextActionUz: "Qisqa audio javobingizni yuboring — ustoz tez orada guruhni tasdiqlaydi.",
      needsAudioReview: true,
      holdDurationHours: null,
      matchingOpenGroups,
      matchingFullGroupsCount,
    };
  }

  if (isFoundation) {
    const foundationGroups = (Array.isArray(input.openGroups) ? input.openGroups : []).filter(
      (g) =>
        normalizeCefrLevel(g.level) === 'A1_beginner' &&
        Math.max(0, numVal(g.maxCapacity, 0)) > Math.max(0, numVal(g.enrolledCount, 0))
    );
    const foundationFullCount = (Array.isArray(input.openGroups) ? input.openGroups : []).filter(
      (g) =>
        normalizeCefrLevel(g.level) === 'A1_beginner' &&
        Math.max(0, numVal(g.maxCapacity, 0)) <= Math.max(0, numVal(g.enrolledCount, 0))
    ).length;
    return {
      routePath: 'foundation_track',
      recommendedLevel: 'A1_beginner',
      recommendedLevelLabel: "Boshlang'ich mustahkam poydevor guruhi",
      compositePct,
      skillBreakdown,
      headlineUz: "Boshlang'ich mustahkam poydevor guruhi",
      messageUz:
        `Sizning hozirgi natijangiz ${compositePct}%. Ajoyib boshlanish — siz uchun eng qulay yo'nalish bu Boshlang'ich mustahkam poydevor guruhi bo'lib, unda asoslarni ishonch bilan egallaysiz.`,
      nextActionUz: "Boshlang'ich guruhlardan birini tanlang yoki qabulxona bilan bog'laning.",
      needsAudioReview: false,
      holdDurationHours: null,
      matchingOpenGroups: foundationGroups,
      matchingFullGroupsCount: foundationFullCount,
    };
  }

  if (matchingOpenGroups.length === 0) {
    return {
      routePath: 'auto_waitlist',
      recommendedLevel,
      recommendedLevelLabel: levelLabel,
      compositePct,
      skillBreakdown,
      headlineUz: `${levelLabel} guruhlari hozircha to'lgan — navbatga yoziling`,
      messageUz:
        `Tavsiya etilgan darajangiz: ${levelLabel} (${compositePct}%). Ayni paytda shu darajadagi guruhlarda bo'sh joy yo'q, sizni ustuvor navbatga qo'shib qo'yamiz.`,
      nextActionUz: "Telefon raqamingizni qoldiring — yangi joy ochilishi bilan birinchi bo'lib xabar beramiz.",
      needsAudioReview: false,
      holdDurationHours: null,
      matchingOpenGroups: [],
      matchingFullGroupsCount,
    };
  }

  if (input.requestSeatHold === true) {
    return {
      routePath: 'seat_hold_24h',
      recommendedLevel,
      recommendedLevelLabel: levelLabel,
      compositePct,
      skillBreakdown,
      headlineUz: `Joyingiz 24 soatga band qilinmoqda (${levelLabel})`,
      messageUz:
        `Tavsiya etilgan darajangiz: ${levelLabel} (${compositePct}%). Tanlangan guruhdagi o'rin siz uchun 24 soat davomida saqlanadi.`,
      nextActionUz: "24 soat ichida qabulxona orqali ro'yxatdan o'tishni yakunlang.",
      needsAudioReview: false,
      holdDurationHours: 24,
      matchingOpenGroups,
      matchingFullGroupsCount,
    };
  }

  return {
    routePath: 'direct_group',
    recommendedLevel,
    recommendedLevelLabel: levelLabel,
    compositePct,
    skillBreakdown,
    headlineUz: `Siz uchun tayyor ${levelLabel} guruhlari topildi`,
    messageUz:
      `Natijangiz ${compositePct}%. Darajangizga to'liq mos keladigan ${matchingOpenGroups.length} ta ochiq guruh mavjud.`,
    nextActionUz: "Mos jadvalni tanlang yoki joyni 24 soatga band qilib qo'ying.",
    needsAudioReview: false,
    holdDurationHours: null,
    matchingOpenGroups,
    matchingFullGroupsCount,
  };
}

/**
 * Pure helper: Break-even student count calculator.
 * Returns null honestly when net contribution per student <= 0.
 */
export function computeBreakEvenStudents(params: {
  fixedExpensesSom: number;
  avgPricePerStudentSom: number;
  avgTeacherSharePct: number;
  avgVariableCostPerStudentSom?: number;
}): BreakEvenResult {
  const fixedExpensesSom = Math.max(0, Math.round(numVal(params.fixedExpensesSom, 0)));
  const avgPricePerStudentSom = Math.max(0, Math.round(numVal(params.avgPricePerStudentSom, 0)));
  const avgTeacherSharePct = Math.max(0, Math.min(100, numVal(params.avgTeacherSharePct, 0)));
  const avgVariableCostPerStudentSom = Math.max(
    0,
    Math.round(numVal(params.avgVariableCostPerStudentSom, 0))
  );

  const avgTeacherShareSom = Math.round((avgPricePerStudentSom * avgTeacherSharePct) / 100);
  const avgNetContributionPerStudentSom = Math.round(
    avgPricePerStudentSom - avgTeacherShareSom - avgVariableCostPerStudentSom
  );

  if (avgNetContributionPerStudentSom <= 0) {
    return {
      fixedExpensesSom,
      avgPricePerStudentSom,
      avgTeacherSharePct,
      avgTeacherShareSom,
      avgVariableCostPerStudentSom,
      avgNetContributionPerStudentSom,
      breakEvenStudents: null,
      reasonUz:
        "O'rtacha narx yoki har bir o'quvchidan qoladigan sof ulush 0 yoki manfiy — zararsizlik nuqtasini hisoblab bo'lmaydi.",
    };
  }

  if (fixedExpensesSom === 0) {
    return {
      fixedExpensesSom: 0,
      avgPricePerStudentSom,
      avgTeacherSharePct,
      avgTeacherShareSom,
      avgVariableCostPerStudentSom,
      avgNetContributionPerStudentSom,
      breakEvenStudents: 0,
      reasonUz: "Ushbu oy uchun doimiy xarajatlar hali kiritilmagan.",
    };
  }

  const breakEvenStudents = Math.ceil(fixedExpensesSom / avgNetContributionPerStudentSom);
  return {
    fixedExpensesSom,
    avgPricePerStudentSom,
    avgTeacherSharePct,
    avgTeacherShareSom,
    avgVariableCostPerStudentSom,
    avgNetContributionPerStudentSom,
    breakEvenStudents,
    reasonUz: `Doimiy xarajatlarni qoplash uchun kamida ${breakEvenStudents} ta faol o'quvchi kerak.`,
  };
}

/**
 * Pure helper: Checks whether a date matches any center holiday (exact YYYY-MM-DD or yearly recurring MM-DD).
 */
export function isHolidayDate(
  dateIso: string,
  holidays: Array<string | HolidayRecordLike>
): boolean {
  const target = tashkentDateOf(dateIso);
  if (!ISO_DATE_RE.test(target)) return false;
  const targetMonthDay = target.slice(5, 10);

  for (const h of Array.isArray(holidays) ? holidays : []) {
    if (typeof h === 'string') {
      const hDate = tashkentDateOf(h);
      if (ISO_DATE_RE.test(hDate) && hDate === target) return true;
      continue;
    }
    const hDate = tashkentDateOf(firstNonEmpty(h?.holiday_date, h?.holidayDate, h?.date));
    if (!ISO_DATE_RE.test(hDate)) continue;
    if (hDate === target) return true;
    const recurring = Boolean(h?.is_recurring_yearly ?? h?.isRecurringYearly);
    if (recurring && hDate.slice(5, 10) === targetMonthDay) return true;
  }
  return false;
}

/**
 * Pure helper: Make-up token redemption eligibility rule.
 */
export function canRedeemMakeupToken(
  token: { status?: string | null; expires_at?: string | null; expiresAt?: string | null },
  todayIso: string
): { ok: boolean; reasonUz?: string } {
  const status = strVal(token?.status).toLowerCase();
  if (status === 'redeemed') {
    return { ok: false, reasonUz: 'Bu qoplash tokeni allaqachon ishlatilgan.' };
  }
  if (status === 'cancelled') {
    return { ok: false, reasonUz: 'Bu qoplash tokeni bekor qilingan.' };
  }
  if (status === 'expired') {
    return { ok: false, reasonUz: 'Bu qoplash tokenining muddati tugagan.' };
  }
  if (status !== 'available') {
    return { ok: false, reasonUz: "Bu qoplash tokeni hozircha ishlatish uchun yaroqli emas." };
  }
  const exp = strVal(firstNonEmpty(token?.expires_at, token?.expiresAt)).slice(0, 10);
  if (ISO_DATE_RE.test(exp) && ISO_DATE_RE.test(todayIso.slice(0, 10)) && exp < todayIso.slice(0, 10)) {
    return { ok: false, reasonUz: 'Bu qoplash tokenining muddati tugagan.' };
  }
  return { ok: true };
}

/**
 * Pure helper: Formats Director 60-second Morning Briefing for Telegram.
 */
export function formatDailyBriefingTelegramText(
  briefing: Omit<DailyBriefingPayload, 'formattedText' | 'telegramConfigured' | 'telegramMissingFields'>
): string {
  const attendanceLine =
    briefing.todayAttendancePct === null
      ? "Bugungi davomat: Hali belgilanmagan"
      : `Bugungi davomat: ${briefing.todayAttendancePct}% (${briefing.todayAttendanceBreakdown.present + briefing.todayAttendanceBreakdown.late}/${briefing.todayAttendanceBreakdown.totalMarked})`;

  const lines = [
    `Blue Education — Ertalabki qisqa hisobot (${briefing.dateIso})`,
    '',
    `1. Kechagi tushum (${briefing.yesterdayIso}): ${formatSom(briefing.yesterdayRevenueSom)} (${briefing.yesterdayPaymentsCount} ta to'lov)`,
    `2. Faol o'quvchilar: ${briefing.activeStudentsCount} nafar (${briefing.activeEnrollmentsCount} ta yozilish)`,
    `3. ${attendanceLine}`,
    `4. Qarzdorlar: ${briefing.debtorsCount} nafar (${formatSom(briefing.totalDebtSom)})`,
    '',
  ];

  if (briefing.attentionItems.length === 0) {
    lines.push("Diqqat talab qiladi: Hozircha shoshilinch masala yo'q.");
  } else {
    lines.push('Diqqat talab qiladi:');
    for (const item of briefing.attentionItems) {
      lines.push(`- ${item.title}: ${item.count} ta${item.detail ? ` (${item.detail})` : ''}`);
    }
  }
  return lines.join('\n');
}

/**
 * Pure helper: Honest environment audit for Payme, Click, Uzum, and OFD/MXIK.
 * NEVER reports connected unless all required env credentials are real & non-placeholder.
 */
export function evaluatePaymentGatewaysStatus(
  env: NodeJS.ProcessEnv = process.env
): GatewayStatusItem[] {
  const hasReal = (name: string) => !isPlaceholderEnvValue(env[name]);

  const makeItem = (
    key: GatewayStatusItem['key'],
    name: string,
    requiredKeys: Array<string | string[]>,
    sandboxFlagKey: string,
    readyDetails: string
  ): GatewayStatusItem => {
    const missingFields: string[] = [];
    for (const req of requiredKeys) {
      if (Array.isArray(req)) {
        if (!req.some((k) => hasReal(k))) missingFields.push(req.join(' / '));
      } else if (!hasReal(req)) {
        missingFields.push(req);
      }
    }
    const configured = missingFields.length === 0;
    const isSandbox =
      configured &&
      ['true', '1', 'sandbox', 'test'].includes(strVal(env[sandboxFlagKey]).toLowerCase());
    return {
      key,
      name,
      configured,
      modeLabel: configured
        ? isSandbox
          ? 'Sinov rejimi (Sandbox)'
          : 'Ulangan (ishchi rejim)'
        : 'Ulanmagan',
      missingFields,
      details: configured
        ? readyDetails
        : `Ulanish uchun ${missingFields.length} ta muhit o'zgaruvchisi kerak.`,
    };
  };

  return [
    makeItem(
      'payme',
      'Payme',
      ['PAYME_MERCHANT_ID', 'PAYME_SECRET_KEY'],
      'PAYME_MODE',
      'Payme merchant integratsiyasi sozlangan.'
    ),
    makeItem(
      'click',
      'Click',
      ['CLICK_MERCHANT_ID', 'CLICK_SERVICE_ID', 'CLICK_SECRET_KEY'],
      'CLICK_MODE',
      'Click Merchant API integratsiyasi sozlangan.'
    ),
    makeItem(
      'uzum',
      'Uzum Bank',
      ['UZUM_SERVICE_ID', 'UZUM_API_KEY'],
      'UZUM_MODE',
      "Uzum to'lov integratsiyasi sozlangan."
    ),
    makeItem(
      'ofd_mxik',
      'OFD / MXIK (Soliq fiskal chek)',
      ['OFD_API_URL', 'OFD_API_TOKEN', 'OFD_TIN', ['MXIK_CODE', 'OFD_MXIK_CODE']],
      'OFD_MODE',
      'Soliq OFD va MXIK fiskalizatsiya sozlangan.'
    ),
  ];
}

async function requireRole(
  req: Request,
  res: Response,
  verify: Phase5OpsDeps['verifyBearerWithGo'],
  allowed: Set<string>
): Promise<any | null> {
  const actor = await verify(String(req.headers.authorization || ''));
  if (!actor) {
    res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return null;
  }
  const role = roleOf(actor);
  if (!allowed.has(role)) {
    res.status(403).json({ ok: false, error: "Bu bo'lim uchun ruxsatingiz yetarli emas." });
    return null;
  }
  return actor;
}

async function resolveTelegramBriefingConfig(actorUuid?: string): Promise<{
  botToken: string;
  directorChatId: string;
  missingFields: string[];
}> {
  const [channels, users] = await Promise.all([
    sbOptionalGet(
      'lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token,chat_id,updated_at&order=updated_at.desc&limit=5'
    ),
    sbOptionalGet(
      'users?is_active=eq.true&select=user_id,role,telegram_chat_id'
    ),
  ]);

  const channelWithToken = channels.find((c) => strVal(c.access_token).length > 10);
  const envToken = isPlaceholderEnvValue(process.env.TELEGRAM_BOT_TOKEN)
    ? ''
    : strVal(process.env.TELEGRAM_BOT_TOKEN);
  const botToken = firstNonEmpty(channelWithToken?.access_token, envToken);

  const actorUser = actorUuid
    ? users.find((u) => strVal(u.user_id) === actorUuid && strVal(u.telegram_chat_id))
    : null;
  const directorUser = users.find(
    (u) => strVal(u.role).toLowerCase() === 'director' && strVal(u.telegram_chat_id)
  );
  const channelChat = channels.find((c) => strVal(c.chat_id));
  const envChat = isPlaceholderEnvValue(process.env.DIRECTOR_TELEGRAM_CHAT_ID)
    ? ''
    : strVal(process.env.DIRECTOR_TELEGRAM_CHAT_ID);

  const directorChatId = firstNonEmpty(
    actorUser?.telegram_chat_id,
    directorUser?.telegram_chat_id,
    channelChat?.chat_id,
    envChat
  );

  const missingFields: string[] = [];
  if (!botToken) missingFields.push('telegram_bot_token');
  if (!directorChatId) missingFields.push('director_telegram_chat_id');
  return { botToken, directorChatId, missingFields };
}

async function computeDailyBriefing(actorUuid?: string): Promise<DailyBriefingPayload> {
  const nowMeta = getTashkentTimeMeta();
  const todayIso = nowMeta.tashkentDateIso;
  const yesterdayIso = shiftIsoDate(todayIso, -1);

  const [
    paymentsRows,
    usersRows,
    enrollRows,
    groupsRows,
    schedulesToday,
    attendanceRows,
    badgeReqRows,
    audioReviewRows,
    tgCfg,
  ] = await Promise.all([
    sbOptionalGet(
      'student_tuition_payments?select=payment_id,paid_amount_som,paid_at,created_at,payment_status'
    ),
    sbOptionalGet(
      'users?select=user_id,role,is_active,is_hidden,archived_at'
    ),
    sbOptionalGet('group_enrollments?select=*'),
    sbOptionalGet('groups?select=group_id,group_code,is_active,approval_status'),
    sbOptionalGet(
      `group_lesson_schedule?lesson_date=eq.${encodeURIComponent(todayIso)}&select=schedule_id,group_id,lesson_date`
    ),
    sbOptionalGet('lesson_student_records?select=record_id,schedule_id,attendance,marked_at'),
    sbOptionalGet('student_badge_requests?status=eq.pending&select=id'),
    sbOptionalGet('placement_audio_reviews?status=eq.pending&select=id'),
    resolveTelegramBriefingConfig(actorUuid),
  ]);

  let yesterdayRevenueSom = 0;
  let yesterdayPaymentsCount = 0;
  for (const p of paymentsRows) {
    const pst = strVal(p.payment_status).toLowerCase();
    if (pst === 'cancelled' || pst === 'refunded' || pst === 'rejected') continue;
    const paidDate = tashkentDateOf(firstNonEmpty(p.paid_at, p.created_at));
    if (paidDate === yesterdayIso) {
      yesterdayRevenueSom += Math.max(0, numVal(p.paid_amount_som, 0));
      yesterdayPaymentsCount += 1;
    }
  }

  const activeStudentsCount = usersRows.filter(
    (u) =>
      strVal(u.role).toLowerCase() === 'student' &&
      u.is_active !== false &&
      !u.is_hidden &&
      !u.archived_at
  ).length;

  const activeEnrollments = enrollRows.filter(
    (e) => !INACTIVE_ENROLLMENT_STATUSES.has(strVal(e.status_tag).toLowerCase())
  );

  const debtorIds = new Set<string>();
  let totalDebtSom = 0;
  let overdueDebtorsCount = 0;
  const overdueIds = new Set<string>();
  for (const e of activeEnrollments) {
    const sid = strVal(e.student_id);
    const debt = Math.max(0, numVal(e.debt_amount_som, 0));
    const pState = strVal(e.payment_status).toLowerCase();
    if (debt > 0 || pState === 'overdue_locked') {
      if (sid) debtorIds.add(sid);
      totalDebtSom += debt;
      const due = strVal(e.paid_until_date).slice(0, 10);
      if (pState === 'overdue_locked' || (ISO_DATE_RE.test(due) && due < todayIso)) {
        if (sid) overdueIds.add(sid);
      }
    }
  }
  overdueDebtorsCount = overdueIds.size;

  const todayScheduleIds = new Set(schedulesToday.map((s) => strVal(s.schedule_id)).filter(Boolean));
  let present = 0;
  let late = 0;
  let absent = 0;
  let excusedSupport = 0;
  for (const r of attendanceRows) {
    const schId = strVal(r.schedule_id);
    const matchesSchedule = todayScheduleIds.has(schId);
    const matchesDate = !matchesSchedule && tashkentDateOf(r.marked_at) === todayIso;
    if (!matchesSchedule && !matchesDate) continue;
    const st = strVal(r.attendance).toLowerCase();
    if (st === 'present') present += 1;
    else if (st === 'late') late += 1;
    else if (st === 'absent') absent += 1;
    else if (st === 'excused_support') excusedSupport += 1;
  }
  const totalMarked = present + late + absent + excusedSupport;
  const todayAttendancePct =
    totalMarked > 0 ? Math.round(((present + late) / totalMarked) * 100) : null;

  const pendingGroupApprovals = groupsRows.filter(
    (g) => strVal(g.approval_status).toLowerCase() === 'pending_approval'
  ).length;
  const pendingBadges = badgeReqRows.length;
  const pendingAudioReviews = audioReviewRows.length;

  const attentionItems: DailyBriefingAttentionItem[] = [];
  if (overdueDebtorsCount > 0) {
    attentionItems.push({
      key: 'overdue_debtors',
      type: 'overdue_debtors',
      title: "Muddati o'tgan qarzdorlar",
      count: overdueDebtorsCount,
      severity: 'high',
      actionUrl: '/reception/finance',
      detail: formatSom(totalDebtSom),
    });
  }
  if (pendingBadges > 0) {
    attentionItems.push({
      key: 'pending_badges',
      type: 'pending_badges',
      title: 'Kutilayotgan Galochka arizalari',
      count: pendingBadges,
      severity: 'medium',
      actionUrl: '/reception/students',
      detail: "Ko'rib chiqish kutilmoqda",
    });
  }
  if (pendingGroupApprovals > 0) {
    attentionItems.push({
      key: 'pending_groups',
      type: 'pending_groups',
      title: 'Tasdiqlanmagan guruh takliflari',
      count: pendingGroupApprovals,
      severity: 'medium',
      actionUrl: '/reception/groups',
      detail: 'Ustoz takliflari',
    });
  }
  if (pendingAudioReviews > 0) {
    attentionItems.push({
      key: 'audio_reviews',
      type: 'audio_reviews',
      title: 'Chegara hududidagi audio tekshiruvlar',
      count: pendingAudioReviews,
      severity: 'medium',
      actionUrl: '/reception/ops',
      detail: 'Placement 2-bosqich',
    });
  }

  const basePayload = {
    dateIso: todayIso,
    yesterdayIso,
    yesterdayRevenueSom,
    yesterdayPaymentsCount,
    activeStudentsCount,
    activeEnrollmentsCount: activeEnrollments.length,
    todayAttendancePct,
    todayAttendanceBreakdown: {
      totalMarked,
      present,
      late,
      absent,
      excusedSupport,
    },
    debtorsCount: debtorIds.size,
    totalDebtSom,
    overdueDebtorsCount,
    attentionItems,
    allClear: attentionItems.length === 0,
  };

  return {
    ...basePayload,
    telegramConfigured: tgCfg.missingFields.length === 0,
    telegramMissingFields: tgCfg.missingFields,
    formattedText: formatDailyBriefingTelegramText(basePayload),
  };
}

function isEnrollmentFrozenForMonth(e: Record<string, any>, monthStr: string): boolean {
  const st = strVal(e.status_tag).toLowerCase();
  if (st !== 'frozen') return false;
  const from = strVal(e.paused_from).slice(0, 10);
  const until = strVal(e.paused_until).slice(0, 10);
  if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(until)) return true;
  const monthStart = `${monthStr}-01`;
  const monthEnd = `${monthStr}-28`;
  return from <= monthEnd && until >= monthStart;
}

export function registerPhase5OpsRoutes(app: Express, deps: Phase5OpsDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  // =========================================================================
  // 1. ADAPTIVE 2-STAGE PLACEMENT TEST (5-PATH ROUTING — ZERO "Yiqildi"!)
  // =========================================================================
  app.post('/api/public/placement/adaptive-evaluate', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const skillRaw = body.skills && typeof body.skills === 'object' ? body.skills : body;
      const gRaw = Number(skillRaw.grammarPct);
      const vRaw = Number(skillRaw.vocabPct);
      const rRaw = Number(skillRaw.readingPct);
      const lRaw = Number(skillRaw.listeningPct);
      if (
        !Number.isFinite(gRaw) ||
        !Number.isFinite(vRaw) ||
        !Number.isFinite(rRaw) ||
        !Number.isFinite(lRaw)
      ) {
        return res.status(400).json({
          ok: false,
          error: "grammarPct, vocabPct, readingPct va listeningPct raqamli ko'rsatkichlarini kiriting.",
        });
      }

      const centerIdIn = strVal(body.centerId);
      const centerCodeIn = strVal(body.centerCode).toUpperCase();
      let centerRow: any = null;
      if (isUUID(centerIdIn)) {
        const rows = await sbOptionalGet(
          `centers?center_id=eq.${encodeURIComponent(centerIdIn)}&is_active=eq.true&limit=1`
        );
        centerRow = rows[0] || null;
        if (!centerRow) {
          return res.status(404).json({ ok: false, error: 'Tanlangan markaz topilmadi.' });
        }
      } else if (centerCodeIn) {
        const rows = await sbOptionalGet(
          `centers?center_code=eq.${encodeURIComponent(centerCodeIn)}&is_active=eq.true&limit=1`
        );
        centerRow = rows[0] || null;
        if (!centerRow) {
          return res.status(404).json({ ok: false, error: 'Tanlangan markaz kodi topilmadi.' });
        }
      } else {
        const rows = await sbOptionalGet('centers?center_code=eq.BIS&is_active=eq.true&limit=1');
        centerRow = rows[0] || null;
      }

      const [groupsRows, enrollRows] = await Promise.all([
        sbOptionalGet(
          'groups?is_active=eq.true&select=group_id,group_code,level,max_capacity,max_students,lesson_start_time,lesson_end_time,schedule_type,room_number,monthly_price_som,approval_status,center_id'
        ),
        sbOptionalGet('group_enrollments?select=group_id,status_tag'),
      ]);

      const activeCounts = new Map<string, number>();
      for (const e of enrollRows) {
        if (INACTIVE_ENROLLMENT_STATUSES.has(strVal(e.status_tag).toLowerCase())) continue;
        const gid = strVal(e.group_id);
        if (gid) activeCounts.set(gid, (activeCounts.get(gid) || 0) + 1);
      }

      const targetCenterId = strVal(centerRow?.center_id);
      const isDefaultBis = strVal(centerRow?.center_code).toUpperCase() === 'BIS';

      const openGroups: PlacementOpenGroupCandidate[] = groupsRows
        .filter((g) => {
          const ap = strVal(g.approval_status || 'active').toLowerCase();
          if (ap === 'rejected' || ap === 'pending_approval') return false;
          const gCenterId = strVal(g.center_id);
          if (targetCenterId) {
            if (gCenterId && gCenterId !== targetCenterId) return false;
            if (!gCenterId && !isDefaultBis) return false;
          }
          return true;
        })
        .map((g) => {
          const gid = strVal(g.group_id);
          const cap = Math.max(
            0,
            numVal(g.max_students, 0) || numVal(g.max_capacity, 0)
          );
          return {
            groupId: gid,
            groupCode: strVal(g.group_code),
            level: strVal(g.level),
            enrolledCount: activeCounts.get(gid) || 0,
            maxCapacity: cap,
            lessonStartTime: strVal(g.lesson_start_time).slice(0, 5),
            lessonEndTime: strVal(g.lesson_end_time).slice(0, 5),
            scheduleType: strVal(g.schedule_type),
            roomNumber: strVal(g.room_number),
            monthlyPriceSom: Math.max(0, numVal(g.monthly_price_som, 0)),
          };
        });

      const evaluation = evaluateAdaptivePlacement({
        grammarPct: gRaw,
        vocabPct: vRaw,
        readingPct: rRaw,
        listeningPct: lRaw,
        speakingStatus: strVal(body.speakingStatus || skillRaw.speakingStatus),
        requestSeatHold: Boolean(body.requestSeatHold),
        openGroups,
      });

      const studentOrLeadName = firstNonEmpty(body.studentName, body.fullName, body.studentOrLeadName).slice(0, 140);
      const phone = strVal(body.phone).slice(0, 40);
      const preferredGroupIdRaw = strVal(body.preferredGroupId);
      const validPreferredGroupId =
        isUUID(preferredGroupIdRaw) &&
        (evaluation.matchingOpenGroups.some((g) => g.groupId === preferredGroupIdRaw) ||
          (evaluation.routePath === 'auto_waitlist' &&
            openGroups.some(
              (g) =>
                g.groupId === preferredGroupIdRaw &&
                normalizeCefrLevel(g.level) === evaluation.recommendedLevel
            )))
          ? preferredGroupIdRaw
          : null;
      const notes = strVal(body.notes).slice(0, 600);
      const audioUrl = strVal(body.audioUrl).slice(0, 500);

      let queuedRecord: { table: string; id: string; status: string; holdExpiresAt?: string | null } | null = null;
      let requiresContactInfo = false;

      if (evaluation.routePath === 'audio_borderline') {
        if (studentOrLeadName || phone || audioUrl) {
          const id = crypto.randomUUID();
          const ins = await sbRest(
            'POST',
            'placement_audio_reviews',
            {
              id,
              student_or_lead_name: studentOrLeadName || "Noma'lum nomzod",
              phone,
              center_id: isUUID(targetCenterId) ? targetCenterId : null,
              target_level: evaluation.recommendedLevel,
              preferred_group_id: validPreferredGroupId,
              skill_breakdown_json: evaluation.skillBreakdown,
              composite_score_pct: evaluation.compositePct,
              audio_url: audioUrl,
              status: 'pending',
              notes,
            },
            'return=representation'
          );
          if (ins.ok) {
            queuedRecord = { table: 'placement_audio_reviews', id, status: 'pending' };
            broadcastDataChanged('leads', { action: 'placement_audio_queued', id });
          }
        } else {
          requiresContactInfo = true;
        }
      } else if (evaluation.routePath === 'seat_hold_24h') {
        if (studentOrLeadName && phone) {
          const id = crypto.randomUUID();
          const holdExpiresAt = new Date(Date.now() + 24 * 3_600_000).toISOString();
          const chosenGroupId =
            validPreferredGroupId || evaluation.matchingOpenGroups[0]?.groupId || null;
          const ins = await sbRest(
            'POST',
            'placement_waitlist',
            {
              id,
              student_or_lead_name: studentOrLeadName,
              phone,
              center_id: isUUID(targetCenterId) ? targetCenterId : null,
              target_level: evaluation.recommendedLevel,
              preferred_group_id: chosenGroupId,
              entry_type: 'seat_hold_24h',
              status: 'hold_active',
              hold_expires_at: holdExpiresAt,
              notes: notes || "24 soatlik joy band qilish so'rovi",
            },
            'return=representation'
          );
          if (ins.ok) {
            queuedRecord = {
              table: 'placement_waitlist',
              id,
              status: 'hold_active',
              holdExpiresAt,
            };
            broadcastDataChanged('leads', { action: 'placement_seat_hold', id });
          }
        } else {
          requiresContactInfo = true;
        }
      } else if (evaluation.routePath === 'auto_waitlist') {
        if (studentOrLeadName && phone) {
          const id = crypto.randomUUID();
          const ins = await sbRest(
            'POST',
            'placement_waitlist',
            {
              id,
              student_or_lead_name: studentOrLeadName,
              phone,
              center_id: isUUID(targetCenterId) ? targetCenterId : null,
              target_level: evaluation.recommendedLevel,
              preferred_group_id: validPreferredGroupId,
              entry_type: 'waitlist',
              status: 'waiting',
              hold_expires_at: null,
              notes: notes || `${evaluation.recommendedLevelLabel} darajasi bo'yicha avtomatik navbat`,
            },
            'return=representation'
          );
          if (ins.ok) {
            queuedRecord = { table: 'placement_waitlist', id, status: 'waiting', holdExpiresAt: null };
            broadcastDataChanged('leads', { action: 'placement_waitlist_added', id });
          }
        } else {
          requiresContactInfo = true;
        }
      }

      return res.json({
        ok: true,
        center: centerRow
          ? {
              centerId: strVal(centerRow.center_id),
              centerCode: strVal(centerRow.center_code),
              name: strVal(centerRow.name),
            }
          : null,
        ...evaluation,
        queuedRecord,
        requiresContactInfo,
      });
    } catch (err: any) {
      console.error('[POST /api/public/placement/adaptive-evaluate]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Natijani baholashda xatolik yuz berdi." });
    }
  });

  app.get('/api/teacher/placement-audio-reviews', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, TEACHER_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const statusFilter = strVal(req.query.status).toLowerCase();
      const queryFilter =
        statusFilter && statusFilter !== 'all' ? `&status=eq.${encodeURIComponent(statusFilter)}` : '';
      const [rows, centers, groups] = await Promise.all([
        sbOptionalGet(`placement_audio_reviews?select=*${queryFilter}&order=created_at.desc&limit=200`),
        sbOptionalGet('centers?select=center_id,center_code,name'),
        sbOptionalGet('groups?select=group_id,group_code,level'),
      ]);
      const centerMap = new Map(centers.map((c) => [strVal(c.center_id), c]));
      const groupMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      return res.json({
        ok: true,
        items: rows.map((r) => {
          const c = centerMap.get(strVal(r.center_id));
          const g = groupMap.get(strVal(r.preferred_group_id));
          return {
            id: strVal(r.id),
            studentOrLeadName: strVal(r.student_or_lead_name),
            phone: strVal(r.phone),
            centerId: strVal(r.center_id) || null,
            centerName: strVal(c?.name || ''),
            targetLevel: strVal(r.target_level),
            preferredGroupId: strVal(r.preferred_group_id) || null,
            preferredGroupCode: strVal(g?.group_code || ''),
            skillBreakdown: r.skill_breakdown_json || {},
            compositeScorePct: r.composite_score_pct === null ? null : numVal(r.composite_score_pct, 0),
            audioUrl: strVal(r.audio_url),
            status: strVal(r.status),
            decidedLevel: strVal(r.decided_level) || null,
            decidedByUserId: strVal(r.decided_by_user_id) || null,
            decidedAt: r.decided_at || null,
            notes: strVal(r.notes),
            createdAt: r.created_at,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Audio tekshiruvlarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/teacher/placement-audio-reviews/:id/decide', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, TEACHER_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const id = strVal(req.params.id);
      if (!isUUID(id)) {
        return res.status(400).json({ ok: false, error: "Ariza ID noto'g'ri." });
      }
      const decision = firstNonEmpty(req.body?.decision, req.body?.status).toLowerCase();
      if (!AUDIO_DECISIONS.has(decision)) {
        return res.status(400).json({
          ok: false,
          error: "Qaror qiymati noto'g'ri (approved, adjusted_level, foundation_track, rejected).",
        });
      }
      const existingRows = await sbOptionalGet(
        `placement_audio_reviews?id=eq.${encodeURIComponent(id)}&limit=1`
      );
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Audio tekshiruv arizasi topilmadi.' });
      }

      const decidedLevel =
        decision === 'foundation_track'
          ? 'A1_beginner'
          : req.body?.decidedLevel
            ? normalizeCefrLevel(req.body.decidedLevel)
            : normalizeCefrLevel(existing.target_level);
      const notes = firstNonEmpty(req.body?.notes, existing.notes).slice(0, 600);
      const nowIso = new Date().toISOString();

      const upd = await sbRest<any[]>(
        'PATCH',
        `placement_audio_reviews?id=eq.${encodeURIComponent(id)}`,
        {
          status: decision,
          decided_level: decidedLevel,
          decided_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
          decided_at: nowIso,
          notes,
          updated_at: nowIso,
        },
        'return=representation'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Qarorni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('leads', { action: 'placement_audio_decided', id, status: decision });
      return res.json({
        ok: true,
        item: {
          id,
          status: decision,
          decidedLevel,
          decidedLevelLabel:
            decision === 'foundation_track'
              ? "Boshlang'ich mustahkam poydevor guruhi"
              : LEVEL_LABELS_UZ[decidedLevel],
          decidedAt: nowIso,
          notes,
        },
        message:
          decision === 'foundation_track'
            ? "Nomzod Boshlang'ich mustahkam poydevor guruhiga yo'naltirildi."
            : 'Audio tekshiruv qarori saqlandi.',
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Qarorni saqlashda xatolik." });
    }
  });

  app.get('/api/reception/placement-waitlist', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const statusFilter = strVal(req.query.status).toLowerCase();
      const queryFilter =
        statusFilter && statusFilter !== 'all' ? `&status=eq.${encodeURIComponent(statusFilter)}` : '';
      const [rows, centers, groups] = await Promise.all([
        sbOptionalGet(`placement_waitlist?select=*${queryFilter}&order=created_at.desc&limit=250`),
        sbOptionalGet('centers?select=center_id,center_code,name'),
        sbOptionalGet('groups?select=group_id,group_code,level'),
      ]);
      const centerMap = new Map(centers.map((c) => [strVal(c.center_id), c]));
      const groupMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const nowMs = Date.now();
      return res.json({
        ok: true,
        items: rows.map((r) => {
          const c = centerMap.get(strVal(r.center_id));
          const g = groupMap.get(strVal(r.preferred_group_id));
          const expMs = r.hold_expires_at ? Date.parse(String(r.hold_expires_at)) : NaN;
          const isHoldExpired =
            strVal(r.status) === 'hold_active' && Number.isFinite(expMs) && expMs < nowMs;
          return {
            id: strVal(r.id),
            studentOrLeadName: strVal(r.student_or_lead_name),
            phone: strVal(r.phone),
            centerId: strVal(r.center_id) || null,
            centerName: strVal(c?.name || ''),
            targetLevel: strVal(r.target_level),
            targetLevelLabel: LEVEL_LABELS_UZ[normalizeCefrLevel(r.target_level)],
            preferredGroupId: strVal(r.preferred_group_id) || null,
            preferredGroupCode: strVal(g?.group_code || ''),
            entryType: strVal(r.entry_type || 'waitlist'),
            status: strVal(r.status),
            holdExpiresAt: r.hold_expires_at || null,
            isHoldExpired,
            notes: strVal(r.notes),
            createdAt: r.created_at,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Navbat ro'yxatini yuklab bo'lmadi." });
    }
  });

  app.post('/api/reception/placement-waitlist/:id/status', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const id = strVal(req.params.id);
      if (!isUUID(id)) {
        return res.status(400).json({ ok: false, error: "Navbat yozuvi ID noto'g'ri." });
      }
      const nextStatus = strVal(req.body?.status).toLowerCase();
      if (!WAITLIST_STATUSES.has(nextStatus)) {
        return res.status(400).json({
          ok: false,
          error: "Holat noto'g'ri (waiting, hold_active, contacted, enrolled, expired, cancelled).",
        });
      }
      const rows = await sbOptionalGet(`placement_waitlist?id=eq.${encodeURIComponent(id)}&limit=1`);
      const existing = rows[0];
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Navbat yozuvi topilmadi.' });
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = {
        status: nextStatus,
        notes: req.body?.notes !== undefined ? strVal(req.body.notes).slice(0, 600) : strVal(existing.notes),
        updated_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
        updated_at: nowIso,
      };
      if (nextStatus === 'hold_active') {
        const hours = Math.max(1, Math.min(72, Math.round(numVal(req.body?.holdHours, 24))));
        patch.hold_expires_at = new Date(Date.now() + hours * 3_600_000).toISOString();
      } else if (nextStatus === 'enrolled' || nextStatus === 'cancelled' || nextStatus === 'expired') {
        patch.hold_expires_at = existing.hold_expires_at || null;
      }

      const upd = await sbRest('PATCH', `placement_waitlist?id=eq.${encodeURIComponent(id)}`, patch, 'return=representation');
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Navbat holatini yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('leads', { action: 'placement_waitlist_updated', id, status: nextStatus });
      return res.json({ ok: true, id, status: nextStatus, holdExpiresAt: patch.hold_expires_at ?? existing.hold_expires_at ?? null });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Navbat holatini yangilashda xatolik." });
    }
  });

  // =========================================================================
  // 2. DIRECTOR 60-SECOND MORNING TELEGRAM BRIEFING
  // =========================================================================
  app.get('/api/director/daily-briefing', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const briefing = await computeDailyBriefing(strVal(actor.uuid));
      return res.json({ ok: true, ...briefing });
    } catch (err: any) {
      console.error('[GET /api/director/daily-briefing]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kunlik hisobotni hisoblab bo'lmadi." });
    }
  });

  app.post('/api/director/daily-briefing/send-telegram', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const tgCfg = await resolveTelegramBriefingConfig(strVal(actor.uuid));
      if (!tgCfg.botToken || !tgCfg.directorChatId) {
        return res.status(400).json({
          ok: false,
          error: 'Telegram bot yoki Direktor chat ID ulanmagan.',
          missingFields: tgCfg.missingFields,
        });
      }
      const briefing = await computeDailyBriefing(strVal(actor.uuid));
      const tgRes = await sendTelegramBotMessage({
        botToken: tgCfg.botToken,
        chatId: tgCfg.directorChatId,
        text: briefing.formattedText,
      });
      if (!tgRes.ok) {
        return res.status(502).json({
          ok: false,
          status: tgRes.status,
          error: tgRes.error || "Telegramga yuborib bo'lmadi.",
        });
      }
      return res.json({
        ok: true,
        status: 'sent',
        messageId: tgRes.messageId ?? null,
        sentAt: new Date().toISOString(),
        previewText: briefing.formattedText,
      });
    } catch (err: any) {
      console.error('[POST /api/director/daily-briefing/send-telegram]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Telegram xabarini yuborishda xatolik." });
    }
  });

  // =========================================================================
  // 3. CASH FLOW VS ACCRUAL P&L + BREAK-EVEN POINT
  // =========================================================================
  app.get('/api/director/pnl-compare', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const rawMonth = strVal(req.query.month);
      const month = ISO_MONTH_RE.test(rawMonth)
        ? rawMonth
        : getTashkentTimeMeta().tashkentDateIso.slice(0, 7);

      const [
        paymentsRows,
        expensesRows,
        categoriesRows,
        staffProfilesRows,
        staffPayoutsRows,
        teacherPayoutsRows,
        teacherTransfersRows,
        groupsRows,
        enrollRows,
        usersRows,
      ] = await Promise.all([
        sbOptionalGet(
          'student_tuition_payments?select=payment_id,paid_amount_som,billing_month,paid_at,created_at,payment_status'
        ),
        sbOptionalGet(
          'expenses?select=id,category_id,category_name,amount_som,expense_date,status'
        ),
        sbOptionalGet('expense_categories?select=id,name,is_marketing'),
        sbOptionalGet(
          'staff_payroll_profiles?select=id,fixed_salary_som,effective_from_month,is_active'
        ),
        sbOptionalGet(
          'staff_payroll_payouts?select=id,amount_som,billing_month,payout_date,status'
        ),
        sbOptionalGet(
          'teacher_monthly_payouts?select=payout_id,teacher_amount_som,gross_collected_som,applied_share_pct,billing_month,status,paid_at'
        ),
        sbOptionalGet(
          'teacher_payout_transfers?select=id,amount_uzs,billing_month,created_at'
        ),
        sbOptionalGet(
          'groups?select=group_id,monthly_price_som,teacher_share_pct,main_teacher_id,is_active,approval_status'
        ),
        sbOptionalGet('group_enrollments?select=*'),
        sbOptionalGet('users?select=user_id,base_salary_share_pct'),
      ]);

      // Cash Flow: real money received & paid out during `month`
      let cashInflowSom = 0;
      let cashPaymentsCount = 0;
      for (const p of paymentsRows) {
        const pst = strVal(p.payment_status).toLowerCase();
        if (pst === 'cancelled' || pst === 'refunded' || pst === 'rejected') continue;
        const pMonth = tashkentMonthOf(firstNonEmpty(p.paid_at, p.billing_month, p.created_at));
        if (pMonth === month) {
          cashInflowSom += Math.max(0, numVal(p.paid_amount_som, 0));
          cashPaymentsCount += 1;
        }
      }

      const marketingCatIds = new Set(
        categoriesRows.filter((c) => c.is_marketing === true).map((c) => strVal(c.id))
      );
      const marketingCatNames = new Set(
        categoriesRows
          .filter((c) => c.is_marketing === true)
          .map((c) => strVal(c.name).toLowerCase())
      );

      let cashExpensesSom = 0;
      let fixedOperatingExpensesSom = 0;
      let marketingExpensesSom = 0;
      for (const ex of expensesRows) {
        if (strVal(ex.status).toLowerCase() === 'cancelled') continue;
        if (strVal(ex.expense_date).slice(0, 7) !== month) continue;
        const amt = Math.max(0, numVal(ex.amount_som, 0));
        cashExpensesSom += amt;
        const isMarketing =
          marketingCatIds.has(strVal(ex.category_id)) ||
          marketingCatNames.has(strVal(ex.category_name).toLowerCase());
        if (isMarketing) marketingExpensesSom += amt;
        else fixedOperatingExpensesSom += amt;
      }

      let cashStaffPayoutsSom = 0;
      for (const sp of staffPayoutsRows) {
        if (strVal(sp.status).toLowerCase() !== 'active') continue;
        const pMonth = firstNonEmpty(sp.payout_date, sp.billing_month).slice(0, 7);
        if (pMonth === month) {
          cashStaffPayoutsSom += Math.max(0, numVal(sp.amount_som, 0));
        }
      }

      const transferTeacherCashSom = teacherTransfersRows
        .filter((t) => strVal(t.billing_month).slice(0, 7) === month)
        .reduce((acc, t) => acc + Math.max(0, numVal(t.amount_uzs, 0)), 0);

      const monthlyPayoutPaidSom = teacherPayoutsRows
        .filter((t) => {
          if (strVal(t.status).toLowerCase() !== 'paid') return false;
          const m = tashkentMonthOf(firstNonEmpty(t.paid_at, t.billing_month));
          return m === month;
        })
        .reduce((acc, t) => {
          const explicit = numVal(t.teacher_amount_som, 0);
          if (explicit > 0) return acc + explicit;
          const gross = Math.max(0, numVal(t.gross_collected_som, 0));
          const pct = Math.max(0, Math.min(100, numVal(t.applied_share_pct, 0)));
          return acc + Math.round((gross * pct) / 100);
        }, 0);

      // Avoid double-counting teacher transfers vs paid teacher_monthly_payouts
      const cashTeacherPayoutsSom =
        transferTeacherCashSom > 0 ? transferTeacherCashSom : monthlyPayoutPaidSom;
      const cashNetSom =
        cashInflowSom - cashExpensesSom - cashStaffPayoutsSom - cashTeacherPayoutsSom;

      // Accrual: expected tuition revenue from active enrollments vs accrued fixed staff & teacher share
      const groupMap = new Map(groupsRows.map((g) => [strVal(g.group_id), g]));
      const teacherShareMap = new Map(
        usersRows.map((u) => [
          strVal(u.user_id),
          u.base_salary_share_pct === null || u.base_salary_share_pct === undefined
            ? null
            : Math.max(0, Math.min(100, numVal(u.base_salary_share_pct, 0))),
        ])
      );

      let accruedRevenueSom = 0;
      let accruedTeacherShareSom = 0;
      let activeBillableEnrollments = 0;
      let weightedShareNumerator = 0;

      for (const e of enrollRows) {
        if (INACTIVE_ENROLLMENT_STATUSES.has(strVal(e.status_tag).toLowerCase())) continue;
        if (isEnrollmentFrozenForMonth(e, month)) continue;
        const g = groupMap.get(strVal(e.group_id));
        if (!g || g.is_active === false) continue;

        const basePrice = Math.max(0, numVal(g.monthly_price_som, 0));
        const customPrice =
          e.custom_monthly_fee_som === null || e.custom_monthly_fee_som === undefined
            ? null
            : Math.max(0, numVal(e.custom_monthly_fee_som, 0));
        const discountPct = Math.max(0, Math.min(100, numVal(e.discount_pct, 0)));
        const expectedFee =
          customPrice !== null ? customPrice : Math.round(basePrice * (1 - discountPct / 100));

        const gShare =
          g.teacher_share_pct === null || g.teacher_share_pct === undefined
            ? teacherShareMap.get(strVal(g.main_teacher_id)) ?? 0
            : Math.max(0, Math.min(100, numVal(g.teacher_share_pct, 0)));

        accruedRevenueSom += expectedFee;
        accruedTeacherShareSom += Math.round((expectedFee * gShare) / 100);
        weightedShareNumerator += expectedFee * gShare;
        activeBillableEnrollments += 1;
      }

      const accruedStaffPayrollSom = staffProfilesRows
        .filter((sp) => {
          if (sp.is_active === false) return false;
          const eff = strVal(sp.effective_from_month).slice(0, 7);
          return !eff || eff <= month;
        })
        .reduce((acc, sp) => acc + Math.max(0, numVal(sp.fixed_salary_som, 0)), 0);

      const accruedExpensesSom = cashExpensesSom;
      const accruedNetSom =
        accruedRevenueSom - accruedExpensesSom - accruedStaffPayrollSom - accruedTeacherShareSom;

      // Average price & teacher share derived strictly from active enrollments (or active groups if no enrollments yet)
      let avgPricePerStudentSom = 0;
      let avgTeacherSharePct = 0;
      if (activeBillableEnrollments > 0 && accruedRevenueSom > 0) {
        avgPricePerStudentSom = Math.round(accruedRevenueSom / activeBillableEnrollments);
        avgTeacherSharePct = Math.round((weightedShareNumerator / accruedRevenueSom) * 100) / 100;
      } else {
        const pricedGroups = groupsRows.filter(
          (g) => g.is_active !== false && numVal(g.monthly_price_som, 0) > 0
        );
        if (pricedGroups.length > 0) {
          avgPricePerStudentSom = Math.round(
            pricedGroups.reduce((acc, g) => acc + numVal(g.monthly_price_som, 0), 0) /
              pricedGroups.length
          );
          const shares = pricedGroups.map((g) =>
            g.teacher_share_pct === null || g.teacher_share_pct === undefined
              ? teacherShareMap.get(strVal(g.main_teacher_id)) ?? 0
              : Math.max(0, Math.min(100, numVal(g.teacher_share_pct, 0)))
          );
          avgTeacherSharePct =
            Math.round((shares.reduce((a, b) => a + b, 0) / shares.length) * 100) / 100;
        }
      }

      const avgVariableCostPerStudentSom =
        activeBillableEnrollments > 0
          ? Math.round(marketingExpensesSom / activeBillableEnrollments)
          : 0;
      const totalFixedExpensesSom = fixedOperatingExpensesSom + accruedStaffPayrollSom;

      const breakEven = computeBreakEvenStudents({
        fixedExpensesSom: totalFixedExpensesSom,
        avgPricePerStudentSom,
        avgTeacherSharePct,
        avgVariableCostPerStudentSom,
      });

      return res.json({
        ok: true,
        month,
        cashFlow: {
          inflowSom: cashInflowSom,
          paymentsCount: cashPaymentsCount,
          expensesSom: cashExpensesSom,
          fixedOperatingExpensesSom,
          marketingExpensesSom,
          staffPayoutsSom: cashStaffPayoutsSom,
          teacherPayoutsSom: cashTeacherPayoutsSom,
          teacherPayoutSource:
            transferTeacherCashSom > 0 ? 'teacher_payout_transfers' : 'teacher_monthly_payouts',
          netSom: cashNetSom,
        },
        accrual: {
          revenueSom: accruedRevenueSom,
          activeBillableEnrollments,
          expensesSom: accruedExpensesSom,
          fixedStaffPayrollSom: accruedStaffPayrollSom,
          teacherShareSom: accruedTeacherShareSom,
          netSom: accruedNetSom,
        },
        comparison: {
          netGapSom: accruedNetSom - cashNetSom,
          revenueGapSom: accruedRevenueSom - cashInflowSom,
        },
        breakEven: {
          ...breakEven,
          fixedOperatingExpensesSom,
          fixedStaffPayrollSom: accruedStaffPayrollSom,
          totalFixedExpensesSom,
          currentActiveStudents: activeBillableEnrollments,
          surplusOrDeficitStudents:
            breakEven.breakEvenStudents === null
              ? null
              : activeBillableEnrollments - breakEven.breakEvenStudents,
        },
      });
    } catch (err: any) {
      console.error('[GET /api/director/pnl-compare]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "P&L taqqoslashini hisoblab bo'lmadi." });
    }
  });

  // =========================================================================
  // 4A. CENTER HOLIDAYS (/api/ops/holidays)
  // =========================================================================
  app.get('/api/ops/holidays', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) {
      return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    }
    try {
      const rows = await sbOptionalGet('center_holidays?select=*&order=holiday_date.asc&limit=365');
      return res.json({
        ok: true,
        items: rows.map((r) => ({
          id: strVal(r.holiday_date),
          holidayDate: strVal(r.holiday_date),
          holidayTitle: strVal(r.holiday_title),
          holidayType: strVal(r.holiday_type || 'public'),
          isRecurringYearly: Boolean(r.is_recurring_yearly),
          notes: strVal(r.notes || ''),
          centerId: strVal(r.center_id) || null,
          createdAt: r.created_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ta'til kunlarini yuklab bo'lmadi." });
    }
  });

  app.post('/api/ops/holidays', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const holidayDate = firstNonEmpty(req.body?.holidayDate, req.body?.date).slice(0, 10);
      const holidayTitle = firstNonEmpty(req.body?.holidayTitle, req.body?.title).trim().slice(0, 120);
      if (!ISO_DATE_RE.test(holidayDate)) {
        return res.status(400).json({ ok: false, error: "Sana YYYY-MM-DD formatida bo'lishi kerak." });
      }
      if (holidayTitle.length < 2) {
        return res.status(400).json({ ok: false, error: "Ta'til nomini kiriting (kamida 2 belgi)." });
      }
      const holidayType = firstNonEmpty(req.body?.holidayType, 'public').slice(0, 40);
      const isRecurringYearly = Boolean(req.body?.isRecurringYearly);
      const notes = strVal(req.body?.notes).slice(0, 400);
      const centerId = isUUID(strVal(req.body?.centerId)) ? strVal(req.body.centerId) : null;

      const existing = await sbOptionalGet(
        `center_holidays?holiday_date=eq.${encodeURIComponent(holidayDate)}&limit=1`
      );
      const payload = {
        holiday_date: holidayDate,
        holiday_title: holidayTitle,
        holiday_type: holidayType,
        is_recurring_yearly: isRecurringYearly,
        notes,
        center_id: centerId,
        created_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
      };
      const result = existing[0]
        ? await sbRest(
            'PATCH',
            `center_holidays?holiday_date=eq.${encodeURIComponent(holidayDate)}`,
            payload,
            'return=representation'
          )
        : await sbRest('POST', 'center_holidays', payload, 'return=representation');

      if (!result.ok) {
        const { httpStatus, message } = formatSupabaseError(result, "Ta'til kunini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('calendar', { action: 'holiday_saved', holidayDate });
      return res.status(existing[0] ? 200 : 201).json({
        ok: true,
        item: {
          id: holidayDate,
          holidayDate,
          holidayTitle,
          holidayType,
          isRecurringYearly,
          notes,
          centerId,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ta'til kunini saqlashda xatolik." });
    }
  });

  app.delete('/api/ops/holidays/:holidayDate', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const holidayDate = strVal(req.params.holidayDate).slice(0, 10);
      if (!ISO_DATE_RE.test(holidayDate)) {
        return res.status(400).json({ ok: false, error: "Sana YYYY-MM-DD formatida bo'lishi kerak." });
      }
      const existing = await sbOptionalGet(
        `center_holidays?holiday_date=eq.${encodeURIComponent(holidayDate)}&limit=1`
      );
      if (!existing[0]) {
        return res.status(404).json({ ok: false, error: "Bu sana bo'yicha ta'til topilmadi." });
      }
      const del = await sbRest(
        'DELETE',
        `center_holidays?holiday_date=eq.${encodeURIComponent(holidayDate)}`,
        undefined,
        'return=minimal'
      );
      if (!del.ok) {
        const { httpStatus, message } = formatSupabaseError(del, "Ta'til kunini o'chirib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('calendar', { action: 'holiday_deleted', holidayDate });
      return res.json({ ok: true, deletedDate: holidayDate });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ta'til kunini o'chirishda xatolik." });
    }
  });

  // =========================================================================
  // 4B. MAKE-UP TOKENS (/api/ops/makeup-tokens)
  // =========================================================================
  app.get('/api/ops/makeup-tokens', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) {
      return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    }
    try {
      const role = roleOf(actor);
      const isStudent = role === 'student';
      const studentFilter = isStudent
        ? `&student_id=eq.${encodeURIComponent(strVal(actor.uuid))}`
        : isUUID(strVal(req.query.studentId))
          ? `&student_id=eq.${encodeURIComponent(strVal(req.query.studentId))}`
          : '';
      const statusFilterRaw = strVal(req.query.status).toLowerCase();
      const statusFilter =
        statusFilterRaw && statusFilterRaw !== 'all'
          ? `&status=eq.${encodeURIComponent(statusFilterRaw)}`
          : '';

      const [rows, users, groups] = await Promise.all([
        sbOptionalGet(`makeup_tokens?select=*${studentFilter}${statusFilter}&order=created_at.desc&limit=250`),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const groupMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));
      const todayIso = getTashkentTimeMeta().tashkentDateIso;

      return res.json({
        ok: true,
        items: rows.map((r) => {
          const u = userMap.get(strVal(r.student_id));
          const exp = strVal(r.expires_at).slice(0, 10);
          const isExpired = strVal(r.status) === 'available' && ISO_DATE_RE.test(exp) && exp < todayIso;
          return {
            id: strVal(r.id),
            studentId: strVal(r.student_id),
            studentName: stripRoleParentheses(strVal(u?.full_name)) || "O'quvchi",
            studentDisplayCode: strVal(u?.display_code || ''),
            originGroupId: strVal(r.origin_group_id) || null,
            originGroupCode: groupMap.get(strVal(r.origin_group_id)) || '',
            originLessonDate: strVal(r.origin_lesson_date).slice(0, 10) || null,
            reason: strVal(r.reason),
            status: isExpired ? 'expired' : strVal(r.status),
            expiresAt: exp || null,
            redeemedGroupId: strVal(r.redeemed_group_id) || null,
            redeemedGroupCode: groupMap.get(strVal(r.redeemed_group_id)) || '',
            redeemedLessonDate: strVal(r.redeemed_lesson_date).slice(0, 10) || null,
            redeemedAt: r.redeemed_at || null,
            createdAt: r.created_at,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Qoplash tokenlarini yuklab bo'lmadi." });
    }
  });

  app.post('/api/ops/makeup-tokens', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, STAFF_ROLES);
    if (!actor) return;
    try {
      const studentId = strVal(req.body?.studentId);
      if (!isUUID(studentId)) {
        return res.status(400).json({ ok: false, error: "To'g'ri o'quvchini tanlang." });
      }
      const stuRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&limit=1`);
      if (!stuRows[0]) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }
      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      const expIn = strVal(req.body?.expiresAt).slice(0, 10);
      const expiresAt = ISO_DATE_RE.test(expIn) ? expIn : shiftIsoDate(todayIso, 30);
      const originDateIn = strVal(req.body?.originLessonDate).slice(0, 10);
      const originGroupId = isUUID(strVal(req.body?.originGroupId))
        ? strVal(req.body.originGroupId)
        : null;
      const id = crypto.randomUUID();
      const payload = {
        id,
        center_id: isUUID(strVal(stuRows[0].center_id)) ? strVal(stuRows[0].center_id) : null,
        student_id: studentId,
        origin_group_id: originGroupId,
        origin_lesson_date: ISO_DATE_RE.test(originDateIn) ? originDateIn : null,
        reason: strVal(req.body?.reason).slice(0, 500) || "Sababli qoldirilgan dars uchun qoplash tokeni",
        status: 'available',
        expires_at: expiresAt,
        issued_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
      };
      const ins = await sbRest('POST', 'makeup_tokens', payload, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Qoplash tokenini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('tickets', { action: 'makeup_token_created', id, studentId });
      return res.status(201).json({
        ok: true,
        item: {
          id,
          studentId,
          studentName: stripRoleParentheses(strVal(stuRows[0].full_name)) || "O'quvchi",
          originGroupId,
          originLessonDate: payload.origin_lesson_date,
          reason: payload.reason,
          status: 'available',
          expiresAt,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Qoplash tokeni yaratishda xatolik." });
    }
  });

  app.post('/api/ops/makeup-tokens/:id/redeem', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, STAFF_ROLES);
    if (!actor) return;
    try {
      const id = strVal(req.params.id);
      if (!isUUID(id)) {
        return res.status(400).json({ ok: false, error: "Token ID noto'g'ri." });
      }
      const rows = await sbOptionalGet(`makeup_tokens?id=eq.${encodeURIComponent(id)}&limit=1`);
      const token = rows[0];
      if (!token) {
        return res.status(404).json({ ok: false, error: 'Qoplash tokeni topilmadi.' });
      }
      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      const check = canRedeemMakeupToken(token, todayIso);
      if (!check.ok) {
        return res.status(409).json({ ok: false, error: check.reasonUz });
      }

      const redeemedGroupId = isUUID(strVal(req.body?.redeemedGroupId))
        ? strVal(req.body.redeemedGroupId)
        : null;
      const dateIn = strVal(req.body?.redeemedLessonDate).slice(0, 10);
      const redeemedLessonDate = ISO_DATE_RE.test(dateIn) ? dateIn : todayIso;
      const nowIso = new Date().toISOString();

      const upd = await sbRest(
        'PATCH',
        `makeup_tokens?id=eq.${encodeURIComponent(id)}&status=eq.available`,
        {
          status: 'redeemed',
          redeemed_group_id: redeemedGroupId,
          redeemed_lesson_date: redeemedLessonDate,
          redeemed_at: nowIso,
          redeemed_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
          updated_at: nowIso,
        },
        'return=representation'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Qoplash tokenini ishlatib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('tickets', { action: 'makeup_token_redeemed', id });
      return res.json({
        ok: true,
        id,
        status: 'redeemed',
        redeemedGroupId,
        redeemedLessonDate,
        redeemedAt: nowIso,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Tokenni ishlatishda xatolik." });
    }
  });

  // =========================================================================
  // 4C. TEACHER SUBSTITUTIONS (/api/ops/substitutions)
  // =========================================================================
  app.get('/api/ops/substitutions', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, STAFF_ROLES);
    if (!actor) return;
    try {
      const filters: string[] = [];
      if (isUUID(strVal(req.query.groupId))) {
        filters.push(`group_id=eq.${encodeURIComponent(strVal(req.query.groupId))}`);
      }
      const stFilter = strVal(req.query.status).toLowerCase();
      if (stFilter && stFilter !== 'all') {
        filters.push(`status=eq.${encodeURIComponent(stFilter)}`);
      }
      const qs = filters.length > 0 ? `&${filters.join('&')}` : '';

      const [rows, users, groups] = await Promise.all([
        sbOptionalGet(`teacher_substitutions?select=*${qs}&order=lesson_date.desc,created_at.desc&limit=250`),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const groupMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));

      return res.json({
        ok: true,
        items: rows.map((r) => ({
          id: strVal(r.id),
          groupId: strVal(r.group_id),
          groupCode: groupMap.get(strVal(r.group_id)) || '',
          originalTeacherId: strVal(r.original_teacher_id),
          originalTeacherName:
            stripRoleParentheses(strVal(userMap.get(strVal(r.original_teacher_id))?.full_name)) || '',
          substituteTeacherId: strVal(r.substitute_teacher_id),
          substituteTeacherName:
            stripRoleParentheses(strVal(userMap.get(strVal(r.substitute_teacher_id))?.full_name)) || '',
          lessonDate: strVal(r.lesson_date).slice(0, 10),
          reason: strVal(r.reason),
          status: strVal(r.status),
          createdAt: r.created_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Almashinishlarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/ops/substitutions', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const groupId = strVal(req.body?.groupId);
      const originalTeacherId = strVal(req.body?.originalTeacherId);
      const substituteTeacherId = strVal(req.body?.substituteTeacherId);
      const lessonDate = strVal(req.body?.lessonDate).slice(0, 10);
      const reason = strVal(req.body?.reason).trim().slice(0, 500);
      const status = firstNonEmpty(req.body?.status, 'scheduled').toLowerCase();

      if (!isUUID(groupId) || !isUUID(originalTeacherId) || !isUUID(substituteTeacherId)) {
        return res.status(400).json({
          ok: false,
          error: "Guruh, asosiy ustoz va o'rinbosar ustozni to'g'ri tanlang.",
        });
      }
      if (originalTeacherId === substituteTeacherId) {
        return res.status(400).json({
          ok: false,
          error: "Asosiy ustoz va o'rinbosar ustoz bir xil bo'lishi mumkin emas.",
        });
      }
      if (!ISO_DATE_RE.test(lessonDate)) {
        return res.status(400).json({ ok: false, error: "Dars sanasi YYYY-MM-DD formatida bo'lsin." });
      }
      if (reason.length < 3) {
        return res.status(400).json({ ok: false, error: "Sababni kiriting (kamida 3 belgi)." });
      }
      if (!SUBSTITUTION_STATUSES.has(status)) {
        return res.status(400).json({
          ok: false,
          error: "Holat noto'g'ri (scheduled, completed, cancelled).",
        });
      }

      const id = crypto.randomUUID();
      const ins = await sbRest(
        'POST',
        'teacher_substitutions',
        {
          id,
          group_id: groupId,
          original_teacher_id: originalTeacherId,
          substitute_teacher_id: substituteTeacherId,
          lesson_date: lessonDate,
          reason,
          status,
          created_by_user_id: isUUID(actor.uuid) ? actor.uuid : null,
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Ustoz almashishni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      // Keep group_lesson_schedule.substitute_teacher_id in sync when that lesson already exists
      if (status !== 'cancelled') {
        await sbRest(
          'PATCH',
          `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupId)}&lesson_date=eq.${encodeURIComponent(lessonDate)}`,
          { substitute_teacher_id: substituteTeacherId, updated_at: new Date().toISOString() },
          'return=minimal'
        ).catch(() => {});
      }

      broadcastDataChanged('groups', { action: 'teacher_substitution_created', id, groupId, lessonDate });
      return res.status(201).json({
        ok: true,
        item: {
          id,
          groupId,
          originalTeacherId,
          substituteTeacherId,
          lessonDate,
          reason,
          status,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ustoz almashishni saqlashda xatolik." });
    }
  });

  // =========================================================================
  // 4D. ANONYMOUS FEEDBACK (/api/ops/feedback & /api/director/feedback)
  // =========================================================================
  app.post('/api/ops/feedback', jsonParser, async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '');
      const actor = authHeader ? await deps.verifyBearerWithGo(authHeader) : null;
      const isAnonymous = req.body?.isAnonymous !== false;

      if (!isAnonymous && !actor) {
        return res.status(401).json({
          ok: false,
          error: "Ochiq fikr yuborish uchun tizimga kiring yoki anonim rejimni yoqing.",
        });
      }

      const message = strVal(req.body?.message).trim();
      if (message.length < 5) {
        return res.status(400).json({ ok: false, error: "Fikr matni kamida 5 ta belgidan iborat bo'lsin." });
      }
      if (message.length > 2000) {
        return res.status(400).json({ ok: false, error: "Fikr matni 2000 belgidan oshmasligi kerak." });
      }
      const catRaw = firstNonEmpty(req.body?.category, 'general').toLowerCase();
      const category = FEEDBACK_CATEGORIES.has(catRaw) ? catRaw : 'general';
      const ratingNum =
        req.body?.rating === null || req.body?.rating === undefined || req.body?.rating === ''
          ? null
          : Math.round(Number(req.body.rating));
      if (ratingNum !== null && (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5)) {
        return res.status(400).json({ ok: false, error: "Baho 1 dan 5 gacha bo'lishi kerak." });
      }

      const id = crypto.randomUUID();
      // STRICT privacy: never persist user_id or author_role when isAnonymous is true!
      const ins = await sbRest(
        'POST',
        'anonymous_feedback',
        {
          id,
          is_anonymous: isAnonymous,
          user_id: isAnonymous ? null : isUUID(actor?.uuid) ? actor.uuid : null,
          author_role: isAnonymous ? null : roleOf(actor) || null,
          category,
          rating: ratingNum,
          message,
          status: 'new',
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message: errMsg } = formatSupabaseError(ins, "Fikrni yuborib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: errMsg });
      }
      return res.status(201).json({
        ok: true,
        id,
        isAnonymous,
        message: isAnonymous
          ? "Anonim fikringiz shaxsingiz oshkor qilinmasdan rahbariyatga yuborildi."
          : 'Fikringiz rahbariyatga yuborildi.',
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Fikr yuborishda xatolik." });
    }
  });

  app.get('/api/director/feedback', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const [rows, users] = await Promise.all([
        sbOptionalGet('anonymous_feedback?select=*&order=created_at.desc&limit=250'),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      return res.json({
        ok: true,
        items: rows.map((r) => {
          const anon = r.is_anonymous !== false || !r.user_id;
          const u = !anon ? userMap.get(strVal(r.user_id)) : null;
          return {
            id: strVal(r.id),
            isAnonymous: anon,
            userId: anon ? null : strVal(r.user_id),
            authorName: anon
              ? 'Anonim foydalanuvchi'
              : stripRoleParentheses(strVal(u?.full_name)) || strVal(u?.display_code) || 'Foydalanuvchi',
            authorRole: anon ? null : strVal(r.author_role) || null,
            category: strVal(r.category || 'general'),
            rating: r.rating === null || r.rating === undefined ? null : numVal(r.rating, 0),
            message: strVal(r.message),
            status: strVal(r.status || 'new'),
            directorNote: strVal(r.director_note || ''),
            createdAt: r.created_at,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Fikrlarni yuklab bo'lmadi." });
    }
  });

  // =========================================================================
  // 4E. OFFLINE ATTENDANCE IDEMPOTENT SYNC BATCH (/api/attendance/sync-batch)
  // =========================================================================
  app.post('/api/attendance/sync-batch', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, STAFF_ROLES);
    if (!actor) return;
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : null;
      if (!items) {
        return res.status(400).json({ ok: false, error: "items massivi yuborilishi shart." });
      }
      if (items.length > 200) {
        return res.status(400).json({
          ok: false,
          error: "Bir martalik sinxronlashda ko'pi bilan 200 ta yozuv yuboriladi.",
        });
      }

      const pool = getPgPool();
      const holidays = await sbOptionalGet('center_holidays?select=holiday_date,is_recurring_yearly');
      const actorUid = isUUID(actor.uuid) ? actor.uuid : null;

      const results: Array<{
        clientOpId: string;
        status: 'saved' | 'duplicate' | 'error';
        recordId?: string | null;
        scheduleId?: string | null;
        isHoliday?: boolean;
        message?: string;
        error?: string;
      }> = [];

      let saved = 0;
      let duplicate = 0;
      let errorCount = 0;

      for (const raw of items) {
        const clientOpId = strVal(raw?.clientOpId).slice(0, 128);
        const groupId = strVal(raw?.groupId);
        const studentId = strVal(raw?.studentId);
        const lessonDate = strVal(raw?.lessonDate).slice(0, 10);
        const attendance = normalizeAttendanceEnum(raw?.attendance);
        const reason = nullIfEmpty(strVal(raw?.reason).slice(0, 400));
        const lateMinutes =
          raw?.lateMinutes === undefined || raw?.lateMinutes === null || raw?.lateMinutes === ''
            ? attendance === 'late'
              ? 0
              : null
            : Math.max(0, Math.min(240, Math.round(numVal(raw.lateMinutes, 0))));
        const dailyGrade =
          raw?.dailyGrade === undefined || raw?.dailyGrade === null || raw?.dailyGrade === ''
            ? null
            : Math.max(1, Math.min(5, Math.round(numVal(raw.dailyGrade, 0))));

        if (!clientOpId) {
          errorCount += 1;
          results.push({ clientOpId: '', status: 'error', error: 'clientOpId majburiy.' });
          continue;
        }
        if (!isUUID(groupId) || !isUUID(studentId)) {
          errorCount += 1;
          results.push({
            clientOpId,
            status: 'error',
            error: "groupId yoki studentId noto'g'ri UUID.",
          });
          continue;
        }
        if (!ISO_DATE_RE.test(lessonDate)) {
          errorCount += 1;
          results.push({
            clientOpId,
            status: 'error',
            error: "lessonDate YYYY-MM-DD formatida bo'lishi kerak.",
          });
          continue;
        }
        if (!attendance) {
          errorCount += 1;
          results.push({
            clientOpId,
            status: 'error',
            error: "Davomat holati noto'g'ri (present, late, absent, excused_support).",
          });
          continue;
        }

        const holidayFlag = isHolidayDate(lessonDate, holidays);

        try {
          if (pool) {
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              const reserve = await client.query(
                `INSERT INTO public.attendance_sync_ops
                   (client_op_id, group_id, student_id, lesson_date, attendance, synced_by_user_id)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (client_op_id) DO NOTHING
                 RETURNING client_op_id`,
                [clientOpId, groupId, studentId, lessonDate, attendance, actorUid]
              );
              if (reserve.rowCount === 0) {
                const prev = await client.query(
                  `SELECT schedule_id, record_id FROM public.attendance_sync_ops WHERE client_op_id = $1`,
                  [clientOpId]
                );
                await client.query('COMMIT');
                duplicate += 1;
                results.push({
                  clientOpId,
                  status: 'duplicate',
                  scheduleId: prev.rows[0]?.schedule_id || null,
                  recordId: prev.rows[0]?.record_id || null,
                  isHoliday: holidayFlag,
                  message: 'Allaqachon sinxronlangan.',
                });
                continue;
              }

              await client.query(
                `INSERT INTO public.group_lesson_schedule (group_id, lesson_date, category, lesson_status)
                 VALUES ($1, $2, 'regular_unit', 'completed')
                 ON CONFLICT (group_id, lesson_date) DO NOTHING`,
                [groupId, lessonDate]
              );
              const schRes = await client.query(
                `SELECT schedule_id FROM public.group_lesson_schedule
                  WHERE group_id = $1 AND lesson_date = $2 LIMIT 1`,
                [groupId, lessonDate]
              );
              const scheduleId = strVal(schRes.rows[0]?.schedule_id);
              if (!scheduleId) {
                throw new Error("Dars jadvali yozuvini yaratib bo'lmadi.");
              }

              const recId = crypto.randomUUID();
              const recRes = await client.query(
                `INSERT INTO public.lesson_student_records
                   (record_id, schedule_id, group_id, student_id, attendance, late_minutes,
                    activity_grade_1_5, attendance_reason, marked_by_teacher_id, marked_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5::attendance_state, $6, $7, $8, $9, NOW(), NOW())
                 ON CONFLICT (schedule_id, student_id)
                 DO UPDATE SET
                   attendance = EXCLUDED.attendance,
                   late_minutes = COALESCE(EXCLUDED.late_minutes, lesson_student_records.late_minutes),
                   activity_grade_1_5 = COALESCE(EXCLUDED.activity_grade_1_5, lesson_student_records.activity_grade_1_5),
                   attendance_reason = COALESCE(EXCLUDED.attendance_reason, lesson_student_records.attendance_reason),
                   marked_by_teacher_id = COALESCE(EXCLUDED.marked_by_teacher_id, lesson_student_records.marked_by_teacher_id),
                   attendance_change_count = lesson_student_records.attendance_change_count + 1,
                   updated_at = NOW()
                 RETURNING record_id`,
                [
                  recId,
                  scheduleId,
                  groupId,
                  studentId,
                  attendance,
                  lateMinutes,
                  dailyGrade,
                  reason,
                  actorUid,
                ]
              );
              const finalRecordId = strVal(recRes.rows[0]?.record_id) || recId;

              await client.query(
                `UPDATE public.attendance_sync_ops
                    SET schedule_id = $2, record_id = $3
                  WHERE client_op_id = $1`,
                [clientOpId, scheduleId, finalRecordId]
              );
              await client.query('COMMIT');
              saved += 1;
              results.push({
                clientOpId,
                status: 'saved',
                scheduleId,
                recordId: finalRecordId,
                isHoliday: holidayFlag,
                ...(holidayFlag
                  ? { message: "Diqqat: ushbu sana ta'til kuni sifatida belgilangan." }
                  : {}),
              });
            } catch (txErr: any) {
              await client.query('ROLLBACK').catch(() => {});
              throw txErr;
            } finally {
              client.release();
            }
          } else {
            // REST fallback path
            const existingOp = await sbOptionalGet(
              `attendance_sync_ops?client_op_id=eq.${encodeURIComponent(clientOpId)}&limit=1`
            );
            if (existingOp[0]) {
              duplicate += 1;
              results.push({
                clientOpId,
                status: 'duplicate',
                scheduleId: strVal(existingOp[0].schedule_id) || null,
                recordId: strVal(existingOp[0].record_id) || null,
                isHoliday: holidayFlag,
                message: 'Allaqachon sinxronlangan.',
              });
              continue;
            }
            const schRows = await sbOptionalGet(
              `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupId)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&limit=1`
            );
            let scheduleId = strVal(schRows[0]?.schedule_id);
            if (!scheduleId) {
              scheduleId = crypto.randomUUID();
              const schIns = await sbRest('POST', 'group_lesson_schedule', {
                schedule_id: scheduleId,
                group_id: groupId,
                lesson_date: lessonDate,
                category: 'regular_unit',
                lesson_status: 'completed',
              });
              if (!schIns.ok) {
                throw new Error("Dars jadvali yozuvini yaratib bo'lmadi.");
              }
            }
            const recId = crypto.randomUUID();
            const existingRec = await sbOptionalGet(
              `lesson_student_records?schedule_id=eq.${encodeURIComponent(scheduleId)}&student_id=eq.${encodeURIComponent(studentId)}&limit=1`
            );
            let finalRecordId = strVal(existingRec[0]?.record_id) || recId;
            if (existingRec[0]) {
              const upd = await sbRest(
                'PATCH',
                `lesson_student_records?record_id=eq.${encodeURIComponent(finalRecordId)}`,
                {
                  attendance,
                  ...(lateMinutes !== null ? { late_minutes: lateMinutes } : {}),
                  ...(dailyGrade !== null ? { activity_grade_1_5: dailyGrade } : {}),
                  ...(reason ? { attendance_reason: reason } : {}),
                  marked_by_teacher_id: actorUid,
                  updated_at: new Date().toISOString(),
                }
              );
              if (!upd.ok) throw new Error("Davomatni yangilab bo'lmadi.");
            } else {
              const ins = await sbRest('POST', 'lesson_student_records', {
                record_id: finalRecordId,
                schedule_id: scheduleId,
                group_id: groupId,
                student_id: studentId,
                attendance,
                late_minutes: lateMinutes,
                activity_grade_1_5: dailyGrade,
                attendance_reason: reason,
                marked_by_teacher_id: actorUid,
              });
              if (!ins.ok) throw new Error("Davomatni saqlab bo'lmadi.");
            }
            await sbRest('POST', 'attendance_sync_ops', {
              client_op_id: clientOpId,
              group_id: groupId,
              student_id: studentId,
              lesson_date: lessonDate,
              attendance,
              schedule_id: scheduleId,
              record_id: finalRecordId,
              synced_by_user_id: actorUid,
            });
            saved += 1;
            results.push({
              clientOpId,
              status: 'saved',
              scheduleId,
              recordId: finalRecordId,
              isHoliday: holidayFlag,
            });
          }
        } catch (itemErr: any) {
          errorCount += 1;
          results.push({
            clientOpId,
            status: 'error',
            error: strVal(itemErr?.message) || "Yozuvni saqlashda xatolik.",
          });
        }
      }

      if (saved > 0) {
        broadcastDataChanged('attendance', { action: 'offline_sync_batch', saved });
      }
      return res.json({
        ok: true,
        summary: { total: items.length, saved, duplicate, error: errorCount },
        results,
      });
    } catch (err: any) {
      console.error('[POST /api/attendance/sync-batch]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Oflayn davomatni sinxronlashda xatolik." });
    }
  });

  // =========================================================================
  // 4F. HONEST PAYMENT GATEWAY & OFD/MXIK STATUS (/api/finance/gateway-status)
  // =========================================================================
  app.get('/api/finance/gateway-status', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, RECEPTION_DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const [paySettings, centers] = await Promise.all([
        sbOptionalGet('center_payment_settings?select=card_number,card_holder,bank_name,monthly_due_day&limit=1'),
        sbOptionalGet('centers?center_code=eq.BIS&select=center_code,payment_methods_json&limit=1'),
      ]);
      const gateways = evaluatePaymentGatewaysStatus(process.env);
      const cardRaw = strVal(paySettings[0]?.card_number).replace(/\s+/g, '');
      const cardConfigured = cardRaw.length >= 12;
      const cardMasked = cardConfigured
        ? `${cardRaw.slice(0, 4)} **** **** ${cardRaw.slice(-4)}`
        : '';

      return res.json({
        ok: true,
        gateways,
        manualCard: {
          configured: cardConfigured,
          modeLabel: cardConfigured ? "Qo'lda karta orqali (chek tasdiqlash)" : 'Karta kiritilmagan',
          bankName: strVal(paySettings[0]?.bank_name),
          cardHolder: strVal(paySettings[0]?.card_holder),
          cardMasked,
          monthlyDueDay: numVal(paySettings[0]?.monthly_due_day, 5),
        },
        centerConfiguredMethodsCount: Array.isArray(centers[0]?.payment_methods_json)
          ? centers[0].payment_methods_json.filter((m: any) => m?.enabled === true).length
          : 0,
        anyOnlineGatewayConnected: gateways.some((g) => g.configured),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "To'lov tizimlari holatini olib bo'lmadi." });
    }
  });
}
