export interface UnitPlanInput {
  totalUnits: number;
  lessonsPerMonth: number;
  startDateIso?: string;
  scheduleDays?: string;
  unitTitles?: string[];
  todayIso?: string;
}

export interface UnitLessonSlot {
  lessonNumber: number;
  unitNumber: number;
  unitEndNumber: number;
  unitLabel: string;
  unitTitle: string;
  dateIso: string;
  isToday: boolean;
  isPast: boolean;
}

export interface UnitPlanResult {
  totalUnits: number;
  lessonsPerMonth: number;
  unitsPerLesson: number;
  slots: UnitLessonSlot[];
  todaysSlot: UnitLessonSlot | null;
  progressPct: number;
}

export interface NormalizedGroupBook {
  id: string;
  title: string;
  level: string;
  subject: string;
  desc: string;
  fileUrl: string;
  storagePath: string;
  r2_key?: string;
  storageProvider?: string;
  fileName: string;
  fileSize: string;
  mimeType?: string;
  totalPages?: number;
  startingUnit?: number;
  cover: string;
  groupId: string;
  bookType: string;
  book_type: string;
  isCenterBook: boolean;
  sourceType: 'personal' | 'group_course' | 'center';
  status: string;
  totalUnits: number;
  lessonsPerMonth: number;
  startDateIso: string;
  currentUnit: number;
  unitTitles: string[];
  unitPlan: Array<{
    unitNumber?: number;
    unitTitle?: string;
    dateIso?: string;
    pageRange?: string;
    lessonIndex?: number;
  }>;
  analysis?: Record<string, unknown> | null;
  isPrimary: boolean;
  kind: 'book' | 'video' | 'test';
  uploadedBy: string;
  createdAt: string;
  // Centralized 10-book catalog fields
  catalogSlug?: string;
  catalog_slug?: string;
  pairedCatalogSlug?: string;
  pageOffset?: number;
  page_offset?: number;
  // Center-wide standardized curriculum rollout readiness fields
  curriculumSource?: 'teacher' | 'center_standard';
  courseDurationMonths?: number;
  levelCode?: string;
  centerTemplateId?: string;
  raw?: Record<string, unknown>;
}

export interface AdaptiveSubUnitItem {
  code: string;
  unitNumber: number;
  title: string;
  pageStart: number;
  pageEnd: number;
}

export interface AdaptiveScheduleSlot {
  lessonNumber: number;
  dateIso: string;
  displayDate: string;
  slotKind: 'lesson' | 'weekly_test' | 'revision';
  codes: string[];
  label: string;
  title: string;
  unitNumber: number;
  pageStart: number;
  pageEnd: number;
  isToday: boolean;
  isPast: boolean;
  merged?: boolean;
}

const WEEKDAY_MAP: Record<string, number[]> = {
  odd: [1, 3, 5],
  even: [2, 4, 6],
  daily: [1, 2, 3, 4, 5, 6],
};

function parseIsoDate(iso?: string): Date {
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    if (y && m && d) {
      return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    }
  }
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));
}

function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTashkentTodayIso(nowMs: number = Date.now()): string {
  const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
  const shifted = new Date(nowMs + TASHKENT_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTashkentNowMinutes(nowMs: number = Date.now()): number {
  const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
  const shifted = new Date(nowMs + TASHKENT_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function parseLessonEndMinutes(
  lessonTime?: string | null,
  lessonDurationMin?: number | null,
  weekdaysCount = 3
): number | null {
  const raw = String(lessonTime || '').trim();
  if (!raw) return null;
  const matches = Array.from(raw.matchAll(/(\d{1,2})\s*:\s*(\d{2})/g));
  if (matches.length === 0) return null;
  const startH = Number(matches[0][1]);
  const startM = Number(matches[0][2]);
  if (!Number.isFinite(startH) || !Number.isFinite(startM) || startH > 23 || startM > 59) {
    return null;
  }
  const startMin = startH * 60 + startM;
  if (matches.length >= 2) {
    const endH = Number(matches[1][1]);
    const endM = Number(matches[1][2]);
    if (Number.isFinite(endH) && Number.isFinite(endM) && endH <= 23 && endM <= 59) {
      const endMin = endH * 60 + endM;
      if (endMin > startMin) return endMin;
    }
  }
  const fallbackDur =
    Number.isFinite(Number(lessonDurationMin)) && Number(lessonDurationMin) > 0
      ? Math.round(Number(lessonDurationMin))
      : weekdaysCount >= 5
        ? 60
        : 90;
  return startMin + fallbackDur;
}

export function resolveScheduleWeekdays(scheduleDays?: string | string[]): number[] {
  if (Array.isArray(scheduleDays) && scheduleDays.length > 0) {
    const tokenMap: Array<[number, string[]]> = [
      [1, ['du', 'dush', 'mon', 'dushanba']],
      [2, ['se', 'sesh', 'tue', 'seshanba']],
      [3, ['ch', 'cho', 'chor', 'wed', 'chorshanba']],
      [4, ['pa', 'pay', 'thu', 'payshanba']],
      [5, ['ju', 'jum', 'fri', 'juma']],
      [6, ['sh', 'sha', 'shan', 'sat', 'shanba']],
      [0, ['ya', 'yak', 'sun', 'yakshanba']],
    ];
    const parsed = new Set<number>();
    for (const item of scheduleDays) {
      const low = String(item || '').trim().toLowerCase();
      if (!low) continue;
      for (const [dayNum, tokens] of tokenMap) {
        if (tokens.some((t) => low === t || low.startsWith(t))) {
          parsed.add(dayNum);
        }
      }
    }
    if (parsed.size > 0) return Array.from(parsed).sort((a, b) => a - b);
  }

  const raw = String(scheduleDays || '')
    .toLowerCase()
    .replace(/[‘’`´']/g, "'")
    .trim();
  if (!raw) return WEEKDAY_MAP.odd;

  // Check daily / 5-6 days BEFORE checking 'dush' (since 'Dush-Shan' contains 'dush')
  if (
    raw === 'daily' ||
    raw === 'everyday' ||
    raw === 'every_day' ||
    raw.includes('har kun') ||
    raw.includes('harkun') ||
    raw.includes('6 kun') ||
    raw.includes('dush-shan') ||
    raw.includes('dush–shan') ||
    raw.includes('du-sha') ||
    raw.includes('mon-sat')
  ) {
    return WEEKDAY_MAP.daily;
  }
  if (raw.includes('5 kun') || raw.includes('mon-fri') || raw.includes('du-ju')) {
    return [1, 2, 3, 4, 5];
  }
  if (
    raw === 'even' ||
    raw === 'juft' ||
    raw.includes('juft') ||
    raw.includes('sesh') ||
    raw.includes('se-pa-sha') ||
    raw.includes('tts')
  ) {
    return WEEKDAY_MAP.even;
  }
  if (
    raw === 'odd' ||
    raw === 'toq' ||
    raw.includes('toq') ||
    raw.includes('dush') ||
    raw.includes('chor') ||
    raw.includes('mwf')
  ) {
    return WEEKDAY_MAP.odd;
  }
  return WEEKDAY_MAP.odd;
}

export function generateLessonDates(
  startDateIso: string,
  count: number,
  scheduleDays?: string
): string[] {
  const safeCount = Math.max(1, Math.min(60, Math.round(Number(count) || 12)));
  const allowedDays = new Set(resolveScheduleWeekdays(scheduleDays));
  const cursor = parseIsoDate(startDateIso);
  const dates: string[] = [];

  let guard = 0;
  while (dates.length < safeCount && guard < 365) {
    const dow = cursor.getUTCDay();
    if (allowedDays.has(dow)) {
      dates.push(toIsoDate(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }

  return dates;
}

export function buildUnitPlan(input: UnitPlanInput): UnitPlanResult {
  const totalUnits = Math.max(1, Math.min(120, Math.round(Number(input.totalUnits) || 12)));
  const lessonsPerMonth = Math.max(1, Math.min(31, Math.round(Number(input.lessonsPerMonth) || 12)));
  const todayIso = input.todayIso ? toIsoDate(parseIsoDate(input.todayIso)) : toIsoDate(parseIsoDate());
  const startDateIso = input.startDateIso
    ? toIsoDate(parseIsoDate(input.startDateIso))
    : `${todayIso.slice(0, 7)}-01`;

  const dates = generateLessonDates(startDateIso, lessonsPerMonth, input.scheduleDays);
  const unitsPerLesson = Number((totalUnits / lessonsPerMonth).toFixed(2));
  const customTitles = Array.isArray(input.unitTitles) ? input.unitTitles : [];

  const slots: UnitLessonSlot[] = dates.map((dateIso, idx) => {
    const startUnit = Math.min(
      totalUnits,
      Math.floor((idx * totalUnits) / lessonsPerMonth) + 1
    );
    const nextStartUnit = Math.min(
      totalUnits + 1,
      Math.floor(((idx + 1) * totalUnits) / lessonsPerMonth) + 1
    );
    const endUnit = Math.max(startUnit, Math.min(totalUnits, nextStartUnit - 1));
    const unitLabel =
      endUnit > startUnit ? `Unit ${startUnit}–${endUnit}` : `Unit ${startUnit}`;
    const customTitle = String(customTitles[startUnit - 1] || '').trim();
    const unitTitle = customTitle || `${unitLabel} darsi`;

    return {
      lessonNumber: idx + 1,
      unitNumber: startUnit,
      unitEndNumber: endUnit,
      unitLabel,
      unitTitle,
      dateIso,
      isToday: dateIso === todayIso,
      isPast: dateIso < todayIso,
    };
  });

  // Pick exact today match, or next upcoming lesson, or last lesson if cycle ended
  let todaysSlot =
    slots.find((s) => s.isToday) ||
    slots.find((s) => !s.isPast) ||
    slots[slots.length - 1] ||
    null;

  if (todaysSlot && !todaysSlot.isToday) {
    todaysSlot = { ...todaysSlot };
  }

  const completedCount = slots.filter((s) => s.isPast).length;
  const progressPct = Math.round(((completedCount + (todaysSlot ? 1 : 0)) / slots.length) * 100);

  return {
    totalUnits,
    lessonsPerMonth,
    unitsPerLesson,
    slots,
    todaysSlot,
    progressPct: Math.max(0, Math.min(100, progressPct)),
  };
}

export function normalizeGroupBook(raw: Record<string, unknown> = {}): NormalizedGroupBook {
  const kindRaw = String(raw.kind || raw.type || raw.materialType || 'book').toLowerCase();
  const kind: 'book' | 'video' | 'test' =
    kindRaw === 'video' ? 'video' : kindRaw === 'test' || kindRaw === 'quiz' ? 'test' : 'book';

  const plan = (raw.plan && typeof raw.plan === 'object' ? raw.plan : {}) as Record<string, unknown>;
  const analysisObj =
    raw.analysis_json && typeof raw.analysis_json === 'object'
      ? (raw.analysis_json as Record<string, unknown>)
      : raw.analysis && typeof raw.analysis === 'object'
        ? (raw.analysis as Record<string, unknown>)
        : null;

  const rawTitles = Array.isArray(raw.unitTitles)
    ? raw.unitTitles
    : Array.isArray(raw.unit_titles)
      ? raw.unit_titles
      : Array.isArray(plan.unitTitles)
        ? plan.unitTitles
        : Array.isArray(analysisObj?.unitTitles)
          ? (analysisObj.unitTitles as unknown[])
          : Array.isArray(analysisObj?.units)
            ? (analysisObj.units as Array<Record<string, unknown>>).map((u) => u?.title || '')
            : [];

  const totalUnits = Math.max(
    1,
    Number(
      raw.totalUnits ??
        raw.total_units ??
        plan.totalUnits ??
        plan.total_units ??
        analysisObj?.total_units ??
        analysisObj?.totalUnits ??
        (rawTitles.length > 0 ? rawTitles.length : Array.isArray(raw.units) ? raw.units.length : 1)
    ) || 1
  );
  const lessonsPerMonth = Math.max(
    1,
    Number(
      raw.lessonsPerMonth ??
        raw.lessons_per_month ??
        plan.lessonsPerMonth ??
        plan.lessons_per_month ??
        12
    ) || 12
  );
  const startingUnitResolved = Math.max(
    1,
    Math.min(
      totalUnits,
      Number(raw.starting_unit ?? raw.startingUnit ?? analysisObj?.startingUnit ?? 1) || 1
    )
  );
  const currentUnit = Math.max(
    1,
    Math.min(
      totalUnits,
      Number(
        raw.currentUnit ??
          raw.current_unit ??
          plan.currentUnit ??
          plan.current_unit ??
          startingUnitResolved
      ) || startingUnitResolved
    )
  );

  const groupId = String(raw.groupId || raw.group_id || '').trim();
  const sourceRaw = String(raw.sourceType || raw.source_type || raw.scope || '').toLowerCase();
  const isCenterBook =
    typeof raw.isCenterBook === 'boolean'
      ? raw.isCenterBook
      : typeof raw.is_center_book === 'boolean'
        ? raw.is_center_book
        : sourceRaw !== 'group_course' && sourceRaw !== 'personal' && !groupId;

  const sourceType: 'personal' | 'group_course' | 'center' =
    sourceRaw === 'personal' || sourceRaw === 'teacher' || Boolean(raw.isPersonal)
      ? 'personal'
      : sourceRaw === 'group_course' || (!isCenterBook && Boolean(groupId))
        ? 'group_course'
        : 'center';

  const rawSchedule = Array.isArray(raw.unitPlan)
    ? raw.unitPlan
    : Array.isArray(raw.schedule)
      ? raw.schedule
      : [];
  const unitPlan = rawSchedule.map((s: any, idx: number) => {
    const titleStr = String(s?.unitTitle || s?.unit_title || s?.topicTitle || '').trim();
    const numMatch = titleStr.match(/unit\s*(\d+)/i);
    return {
      unitNumber: Number(s?.unitNumber || s?.unit_number) || (numMatch ? Number(numMatch[1]) : idx + 1),
      unitTitle: titleStr,
      dateIso: String(s?.dateIso || s?.lesson_date || '').slice(0, 10),
      pageRange: String(s?.pageRange || s?.page_range || ''),
      lessonIndex: Number(s?.lessonIndex || s?.lesson_index) || idx + 1,
    };
  });

  return {
    id: String(raw.id || raw.book_id || `book-${Date.now()}`),
    title: String(raw.title || raw.name || "Nomsiz qo'llanma").trim(),
    level: String(raw.level || analysisObj?.cefr_level || 'Elementary').trim(),
    subject: String(raw.subject || 'Ingliz tili').trim(),
    desc: String(raw.desc || raw.description || analysisObj?.summary_uz || analysisObj?.summaryUz || '').trim(),
    fileUrl: String(raw.fileUrl || raw.file_url || raw.signedUrl || raw.url || '').trim(),
    storagePath: String(
      raw.r2_key || raw.r2Key || raw.storagePath || raw.storage_path || raw.file_path || ''
    ).trim(),
    r2_key: String(raw.r2_key || raw.r2Key || '').trim() || undefined,
    storageProvider: String(raw.storage_provider || raw.storageProvider || '').trim() || undefined,
    fileName: String(raw.fileName || raw.file_name || '').trim(),
    fileSize: String(raw.fileSize || raw.file_size || '').trim(),
    mimeType: String(raw.mimeType || raw.mime_type || '').trim() || undefined,
    totalPages: Number(raw.total_pages || raw.totalPages || analysisObj?.total_pages || 0) || undefined,
    startingUnit:
      Math.max(
        1,
        Number(raw.starting_unit || raw.startingUnit || analysisObj?.startingUnit || 1) || 1
      ),
    cover: String(raw.cover || raw.coverUrl || raw.cover_url || '').trim(),
    catalogSlug:
      String(raw.catalogSlug || raw.catalog_slug || analysisObj?.catalogSlug || '').trim() ||
      undefined,
    catalog_slug:
      String(raw.catalog_slug || raw.catalogSlug || analysisObj?.catalogSlug || '').trim() ||
      undefined,
    pairedCatalogSlug:
      String(
        raw.pairedCatalogSlug || raw.paired_slug || analysisObj?.pairedCatalogSlug || ''
      ).trim() || undefined,
    pageOffset: Number.isFinite(Number(raw.pageOffset ?? raw.page_offset ?? analysisObj?.pageOffset))
      ? Math.floor(Number(raw.pageOffset ?? raw.page_offset ?? analysisObj?.pageOffset))
      : 0,
    page_offset: Number.isFinite(Number(raw.page_offset ?? raw.pageOffset ?? analysisObj?.pageOffset))
      ? Math.floor(Number(raw.page_offset ?? raw.pageOffset ?? analysisObj?.pageOffset))
      : 0,
    groupId,
    bookType: String(
      raw.bookType ||
        raw.book_type ||
        analysisObj?.book_type ||
        analysisObj?.bookType ||
        'main_textbook'
    ).trim(),
    book_type: String(
      raw.book_type ||
        raw.bookType ||
        analysisObj?.book_type ||
        analysisObj?.bookType ||
        'main_textbook'
    ).trim(),
    isCenterBook,
    sourceType,
    status: String(raw.status || 'ready').trim(),
    totalUnits,
    lessonsPerMonth,
    startDateIso: String(
      raw.startDateIso ||
        raw.start_date ||
        plan.startDate ||
        analysisObj?.scheduleStartDateIso ||
        analysisObj?.startDateIso ||
        ''
    ).trim(),
    currentUnit,
    unitTitles: rawTitles.map((t) => String(t || '').trim()).filter(Boolean),
    unitPlan,
    analysis: analysisObj,
    isPrimary: Boolean(raw.isPrimary ?? raw.is_primary),
    kind,
    uploadedBy: String(raw.uploadedBy || raw.uploaded_by || raw.author || 'Ustoz').trim(),
    createdAt: String(raw.createdAt || raw.created_at || ''),
    curriculumSource:
      String(raw.curriculumSource || raw.curriculum_source || analysisObj?.curriculumSource || '').toLowerCase() ===
      'center_standard'
        ? 'center_standard'
        : 'teacher',
    courseDurationMonths:
      Number(raw.courseDurationMonths || raw.course_duration_months || analysisObj?.courseDurationMonths || 0) ||
      undefined,
    levelCode: String(raw.levelCode || raw.level_code || analysisObj?.levelCode || '').trim() || undefined,
    centerTemplateId:
      String(raw.centerTemplateId || raw.center_template_id || analysisObj?.centerTemplateId || '').trim() || undefined,
    raw,
  };
}

export interface TodaysGroupLessonContext {
  book: NormalizedGroupBook | null;
  unitNumber: number;
  unitLabel: string;
  unitTitle: string;
  lessonNumber: number;
  totalUnits: number;
  lessonsPerMonth: number;
  progressPct: number;
  plan: UnitPlanResult | null;
}

export function getTodaysUnitForGroup(params: {
  books: NormalizedGroupBook[];
  groupId?: string;
  scheduleDays?: string;
  todayIso?: string;
  fallbackUnitTitle?: string;
  fallbackUnitNumber?: number;
}): TodaysGroupLessonContext {
  const list = Array.isArray(params.books) ? params.books : [];
  const bookItems = list.filter((b) => b.kind === 'book');
  const groupBooks = params.groupId
    ? bookItems.filter((b) => !b.groupId || b.groupId === params.groupId)
    : bookItems;

  const selectedBook =
    groupBooks.find((b) => b.groupId === params.groupId && b.isPrimary) ||
    groupBooks.find((b) => b.groupId === params.groupId) ||
    groupBooks.find((b) => b.isPrimary) ||
    groupBooks[0] ||
    null;

  if (!selectedBook) {
    const unitNum = Math.max(1, Number(params.fallbackUnitNumber) || 1);
    return {
      book: null,
      unitNumber: unitNum,
      unitLabel: `Unit ${unitNum}`,
      unitTitle: params.fallbackUnitTitle || `Unit ${unitNum} darsi`,
      lessonNumber: unitNum,
      totalUnits: 12,
      lessonsPerMonth: 12,
      progressPct: Math.min(100, Math.round((unitNum / 12) * 100)),
      plan: null,
    };
  }

  const plan = buildUnitPlan({
    totalUnits: selectedBook.totalUnits,
    lessonsPerMonth: selectedBook.lessonsPerMonth,
    startDateIso: selectedBook.startDateIso || undefined,
    scheduleDays: params.scheduleDays,
    unitTitles: selectedBook.unitTitles,
    todayIso: params.todayIso,
  });

  const activeSlot = plan.todaysSlot || plan.slots[0];
  const unitNumber = activeSlot?.unitNumber || selectedBook.currentUnit || 1;
  const unitLabel = activeSlot?.unitLabel || `Unit ${unitNumber}`;
  const unitTitle = activeSlot?.unitTitle || `${unitLabel} darsi`;

  return {
    book: selectedBook,
    unitNumber,
    unitLabel,
    unitTitle,
    lessonNumber: activeSlot?.lessonNumber || 1,
    totalUnits: selectedBook.totalUnits,
    lessonsPerMonth: selectedBook.lessonsPerMonth,
    progressPct: plan.progressPct,
    plan,
  };
}

const UZ_SHORT_MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

function formatShortUzDate(isoDate: string): string {
  const parts = String(isoDate || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || !parts[1] || !parts[2]) return isoDate;
  const dd = String(parts[2]).padStart(2, '0');
  const mon = UZ_SHORT_MONTHS[Math.max(0, Math.min(11, parts[1] - 1))] || 'Okt';
  return `${dd} ${mon}`;
}

/**
 * Smart Adaptive Pacing Engine:
 * Maps units and sub-units (e.g. 5.1, 5.2) onto the group's real weekly lesson days,
 * balances pacing so dense units don't drag out unnecessarily, allows teacher fast-merge
 * for strong groups, and automatically inserts periodic Weekly Test & Revision checkpoints.
 */
export function buildAdaptivePacingSchedule(params: {
  units: Array<{
    unit_number?: number;
    unitNumber?: number;
    unit_title?: string;
    title?: string;
    page_start?: number;
    pageStart?: number;
    page_end?: number;
    pageEnd?: number;
    sub_units?: Array<{ code: string; title: string; pageStart?: number; page_start?: number; pageEnd?: number; page_end?: number }>;
    subUnits?: Array<{ code: string; title: string; pageStart?: number; page_start?: number; pageEnd?: number; page_end?: number }>;
  }>;
  scheduleDays?: string;
  startDateIso?: string;
  startingUnit?: number;
  pacingMode?: 'balanced' | 'fast_merge' | 'detailed_split';
  includeWeeklyTests?: boolean;
  todayIso?: string;
}): AdaptiveScheduleSlot[] {
  const rawUnits = Array.isArray(params.units) ? params.units : [];
  if (rawUnits.length === 0) return [];

  const startFrom = Math.max(1, Number(params.startingUnit) || 1);
  const mode = params.pacingMode || 'balanced';
  const includeTests = params.includeWeeklyTests !== false;
  const todayIso = params.todayIso ? toIsoDate(parseIsoDate(params.todayIso)) : toIsoDate(parseIsoDate());
  const startDateIso = params.startDateIso ? toIsoDate(parseIsoDate(params.startDateIso)) : todayIso;

  // Expand units into atomic sub-unit teaching items
  const atomicItems: AdaptiveSubUnitItem[] = [];
  for (let i = 0; i < rawUnits.length; i += 1) {
    const u = rawUnits[i];
    const uNum = Math.max(1, Number(u.unit_number ?? u.unitNumber) || i + 1);
    if (uNum < startFrom) continue;
    const uTitle = String(u.unit_title || u.title || `Unit ${uNum}`).trim();
    const pStart = Math.max(1, Number(u.page_start ?? u.pageStart) || 1);
    const pEnd = Math.max(pStart, Number(u.page_end ?? u.pageEnd) || pStart);
    const subs = Array.isArray(u.sub_units)
      ? u.sub_units
      : Array.isArray(u.subUnits)
        ? u.subUnits
        : [];

    if (mode !== 'fast_merge' && subs.length >= 2) {
      for (const sub of subs) {
        atomicItems.push({
          code: String(sub.code || `${uNum}.1`).trim(),
          unitNumber: uNum,
          title: String(sub.title || uTitle).trim(),
          pageStart: Math.max(1, Number(sub.pageStart ?? sub.page_start) || pStart),
          pageEnd: Math.max(1, Number(sub.pageEnd ?? sub.page_end) || pEnd),
        });
      }
    } else if (mode === 'detailed_split' && pEnd - pStart + 1 >= 4) {
      const mid = pStart + Math.floor((pEnd - pStart + 1) / 2) - 1;
      atomicItems.push(
        { code: `${uNum}.1`, unitNumber: uNum, title: `${uTitle} (1-qism)`, pageStart: pStart, pageEnd: mid },
        { code: `${uNum}.2`, unitNumber: uNum, title: `${uTitle} (2-qism)`, pageStart: mid + 1, pageEnd: pEnd }
      );
    } else {
      atomicItems.push({
        code: `${uNum}.1`,
        unitNumber: uNum,
        title: uTitle,
        pageStart: pStart,
        pageEnd: pEnd,
      });
    }
  }

  if (atomicItems.length === 0) return [];

  // Combine adjacent tiny sub-units when mode === 'fast_merge' or when balanced detects > 24 atomic slots
  const lessonPayloads: Array<{
    slotKind: 'lesson' | 'weekly_test' | 'revision';
    codes: string[];
    label: string;
    title: string;
    unitNumber: number;
    pageStart: number;
    pageEnd: number;
    merged?: boolean;
  }> = [];

  const shouldCompactPairs = mode === 'fast_merge' || (mode === 'balanced' && atomicItems.length > 24);
  let lessonsSinceCheck = 0;
  let testCounter = 0;

  for (let idx = 0; idx < atomicItems.length; idx += 1) {
    const cur = atomicItems[idx];
    const next = atomicItems[idx + 1];

    if (shouldCompactPairs && next && (mode === 'fast_merge' || next.unitNumber === cur.unitNumber)) {
      lessonPayloads.push({
        slotKind: 'lesson',
        codes: [cur.code, next.code],
        label: `${cur.code} · ${next.code}`,
        title: `${cur.title}`,
        unitNumber: cur.unitNumber,
        pageStart: cur.pageStart,
        pageEnd: Math.max(cur.pageEnd, next.pageEnd),
        merged: true,
      });
      idx += 1;
    } else {
      lessonPayloads.push({
        slotKind: 'lesson',
        codes: [cur.code],
        label: cur.code,
        title: cur.title,
        unitNumber: cur.unitNumber,
        pageStart: cur.pageStart,
        pageEnd: cur.pageEnd,
      });
    }

    lessonsSinceCheck += 1;
    // Insert Weekly Test every 3 lessons and Revision every 6 lessons (when enough lessons remain)
    if (includeTests && lessonsSinceCheck >= 3 && idx < atomicItems.length - 1) {
      testCounter += 1;
      const isRevision = testCounter % 2 === 0;
      lessonPayloads.push({
        slotKind: isRevision ? 'revision' : 'weekly_test',
        codes: [isRevision ? 'Revision' : 'Test'],
        label: isRevision ? 'Revision' : 'Test',
        title: isRevision
          ? `Takrorlash va nazorat (Unit ${Math.max(startFrom, cur.unitNumber - 2)}–${cur.unitNumber})`
          : `Haftalik test (Unit ${cur.unitNumber})`,
        unitNumber: cur.unitNumber,
        pageStart: cur.pageStart,
        pageEnd: cur.pageEnd,
      });
      lessonsSinceCheck = 0;
    }
  }

  const dates = generateLessonDates(startDateIso, Math.min(60, lessonPayloads.length), params.scheduleDays);
  return lessonPayloads.slice(0, dates.length).map((item, idx) => {
    const dateIso = dates[idx];
    return {
      lessonNumber: idx + 1,
      dateIso,
      displayDate: formatShortUzDate(dateIso),
      slotKind: item.slotKind,
      codes: item.codes,
      label: item.label,
      title: item.title,
      unitNumber: item.unitNumber,
      pageStart: item.pageStart,
      pageEnd: item.pageEnd,
      isToday: dateIso === todayIso,
      isPast: dateIso < todayIso,
      merged: item.merged,
    };
  });
}

/**
 * Converts AdaptiveScheduleSlot[] into the exact 7-column Journal/Home matrix header format
 * so the teacher sees real unit/sub-unit codes (e.g. 5.1, Test / 5.2, 6.1 / 6.2, Revision)
 * and real dates derived from the group's attached textbook!
 */
export function buildJournalCalendarFromSchedule(
  slots: AdaptiveScheduleSlot[],
  currentUnit = 1,
  mergedUnits: number[] = []
): Array<{
  date: string;
  label?: string;
  leftLabel?: string;
  rightLabel?: string;
  mergedLabel?: string;
  type: 'single' | 'pair' | 'mergeable' | 'active' | 'mock' | 'main';
  scoreIdx: number;
  unitNumber: number;
  pageStart: number;
  unitTitle: string;
}> {
  if (!Array.isArray(slots) || slots.length === 0) return [];

  const activeIdx = Math.max(
    0,
    slots.findIndex((s) => s.unitNumber === currentUnit || s.isToday)
  );
  const windowStart = Math.max(0, activeIdx - 2);
  const slice = slots.slice(windowStart, windowStart + 7);

  return slice.map((slot, idx) => {
    const isActiveUnit = slot.unitNumber === currentUnit && slot.slotKind === 'lesson';
    const isMergedUnit = mergedUnits.includes(slot.unitNumber) && mergedUnits.length >= 2;

    if (slot.slotKind === 'weekly_test') {
      return {
        date: slot.displayDate,
        leftLabel: 'Test',
        rightLabel: `${slot.unitNumber}.1`,
        type: 'pair',
        scoreIdx: Math.min(4, idx),
        unitNumber: slot.unitNumber,
        pageStart: slot.pageStart,
        unitTitle: slot.title,
      };
    }
    if (slot.slotKind === 'revision') {
      return {
        date: slot.displayDate,
        label: 'Revision',
        type: 'mock',
        scoreIdx: Math.min(4, idx),
        unitNumber: slot.unitNumber,
        pageStart: slot.pageStart,
        unitTitle: slot.title,
      };
    }
    if (slot.merged && slot.codes.length >= 2) {
      return {
        date: slot.displayDate,
        label: slot.codes[0],
        mergedLabel: slot.codes[1],
        type: 'mergeable',
        scoreIdx: Math.min(4, idx),
        unitNumber: slot.unitNumber,
        pageStart: slot.pageStart,
        unitTitle: slot.title,
      };
    }
    if (isMergedUnit && isActiveUnit) {
      return {
        date: slot.displayDate,
        label: `${currentUnit}.1`,
        mergedLabel: `${currentUnit + 1}.1`,
        type: 'mergeable',
        scoreIdx: Math.min(4, idx),
        unitNumber: slot.unitNumber,
        pageStart: slot.pageStart,
        unitTitle: slot.title,
      };
    }
    return {
      date: slot.displayDate,
      label: slot.label,
      type: isActiveUnit ? 'active' : 'single',
      scoreIdx: Math.min(4, idx),
      unitNumber: slot.unitNumber,
      pageStart: slot.pageStart,
      unitTitle: slot.title,
    };
  });
}

const UZ_MONTHS_SHORT = [
  'Yan',
  'Fev',
  'Mar',
  'Apr',
  'May',
  'Iyun',
  'Iyul',
  'Avg',
  'Sen',
  'Okt',
  'Noy',
  'Dek',
];
const UZ_WEEKDAYS_SHORT = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];

export function formatUzLessonDate(isoDate?: string | null): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return '';
  const d = parseIsoDate(isoDate);
  const dayNum = d.getUTCDate();
  const monShort = UZ_MONTHS_SHORT[d.getUTCMonth()] || '';
  const wdShort = UZ_WEEKDAYS_SHORT[d.getUTCDay()] || '';
  return `${dayNum} ${monShort} · ${wdShort}`.trim();
}

export interface ScheduledUnitEntry {
  unitNumber: number;
  status: 'completed' | 'active' | 'merged' | 'upcoming';
  dateIso: string | null;
  displayDate: string;
  weekdayShort: string;
  isTodayLesson: boolean;
}

export interface ScheduledRevisionEntry {
  revisionId: string;
  afterUnitNumber: number;
  dateIso: string | null;
  displayDate: string;
}

export interface EffectiveLessonAnchorParams {
  scheduleDays?: string | string[];
  /** Group's official start_date (YYYY-MM-DD). Units NEVER start before this date. */
  groupStartDateIso?: string | null;
  /** Optional saved book schedule anchor date (YYYY-MM-DD). */
  bookStartDateIso?: string | null;
  /** Group's lesson start time or range ("14:00" or "14:00–15:30"). */
  lessonTime?: string | null;
  /** Group's lesson duration in minutes (default 90, or 60 for 5-6 day groups). */
  lessonDurationMin?: number | null;
  /** True when the group's lesson is currently live right now. */
  isLive?: boolean;
  /** Override current Tashkent date (YYYY-MM-DD) for deterministic tests. */
  todayIso?: string;
  /** Override current Tashkent minutes since midnight (0..1439) for deterministic tests. */
  nowTashkentMinutes?: number;
}

export interface EffectiveLessonAnchorResult {
  dateIso: string;
  displayDate: string;
  weekdayShort: string;
  isTodayLesson: boolean;
  startedFromGroupStart: boolean;
  skippedTodayEnded: boolean;
}

/**
 * Resolves the exact first real scheduled lesson date for a group when attaching/planning a book:
 * - NEVER counts from an arbitrary non-lesson attachment day (advances to the group's next weekday).
 * - NEVER starts before `groupStartDateIso` if the group's classes begin on a future date.
 * - If today IS a scheduled lesson day, respects the group's lesson time: once today's class
 *   has ended (and is not live), advances to the NEXT scheduled lesson day.
 */
export function resolveFirstEffectiveLessonDate(
  params: EffectiveLessonAnchorParams = {}
): EffectiveLessonAnchorResult {
  const todayIso =
    params.todayIso && /^\d{4}-\d{2}-\d{2}/.test(params.todayIso)
      ? params.todayIso.slice(0, 10)
      : getTashkentTodayIso();
  const nowMin =
    typeof params.nowTashkentMinutes === 'number' && Number.isFinite(params.nowTashkentMinutes)
      ? params.nowTashkentMinutes
      : getTashkentNowMinutes();

  const weekdays = resolveScheduleWeekdays(params.scheduleDays);
  const cleanGroupStart =
    params.groupStartDateIso && /^\d{4}-\d{2}-\d{2}/.test(String(params.groupStartDateIso))
      ? String(params.groupStartDateIso).slice(0, 10)
      : '';
  const cleanBookStart =
    params.bookStartDateIso && /^\d{4}-\d{2}-\d{2}/.test(String(params.bookStartDateIso))
      ? String(params.bookStartDateIso).slice(0, 10)
      : '';

  const startedFromGroupStart = Boolean(cleanGroupStart && cleanGroupStart > todayIso);
  let anchorIso = todayIso;
  if (cleanGroupStart && cleanGroupStart > anchorIso) {
    anchorIso = cleanGroupStart;
  }
  if (cleanBookStart && cleanBookStart > anchorIso) {
    anchorIso = cleanBookStart;
  }

  const cursor = parseIsoDate(anchorIso);
  let skippedTodayEnded = false;

  // If anchoring on today and today is a lesson day, check whether today's lesson has already ended
  if (anchorIso === todayIso && weekdays.includes(cursor.getUTCDay()) && !params.isLive) {
    const lessonEndMin = parseLessonEndMinutes(
      params.lessonTime,
      params.lessonDurationMin,
      weekdays.length
    );
    if (lessonEndMin !== null && nowMin >= lessonEndMin) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      skippedTodayEnded = true;
    }
  }

  let guard = 0;
  while (!weekdays.includes(cursor.getUTCDay()) && guard < 365) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }

  const dateIso = toIsoDate(cursor);
  return {
    dateIso,
    displayDate: formatUzLessonDate(dateIso),
    weekdayShort: UZ_WEEKDAYS_SHORT[cursor.getUTCDay()] || '',
    isTodayLesson: dateIso === todayIso,
    startedFromGroupStart,
    skippedTodayEnded,
  };
}

export interface UnitWeeklyScheduleResult {
  todayIso: string;
  weekdays: number[];
  unitScheduleMap: Record<number, ScheduledUnitEntry>;
  revisionScheduleMap: Record<string, ScheduledRevisionEntry>;
  activeLessonDateIso: string | null;
  activeLessonDisplayDate: string;
  isTodayActiveLesson: boolean;
  startsFromFutureGroupDate: boolean;
}

/**
 * Distributes all textbook Units starting from `currentUnit` across the group's real weekly
 * lesson days in Asia/Tashkent timezone starting from the group's first effective lesson day
 * (respecting `groupStartDateIso`, `scheduleDays`, and today's lesson end time — NEVER starting
 * from an arbitrary non-lesson book attachment date).
 *
 * - Units `< currentUnit` are marked `'completed'` (already finished before starting unit).
 * - `currentUnit` (and `currentUnit + 1` if merged via `mergedUnits`) lands on the first valid
 *   scheduled lesson date computed by `resolveFirstEffectiveLessonDate`.
 * - Every subsequent Unit lands on the next real lesson date in sequence; merging 2 units or
 *   changing `currentUnit` immediately recalculates all downstream dates.
 */
export function buildUnitWeeklySchedule(params: {
  totalUnits: number;
  currentUnit: number;
  mergedUnits?: number[];
  scheduleDays?: string | string[];
  revisions?: Array<{ id: string; afterUnitNumber: number }>;
  groupStartDateIso?: string | null;
  bookStartDateIso?: string | null;
  lessonTime?: string | null;
  lessonDurationMin?: number | null;
  isLive?: boolean;
  todayIso?: string;
  nowTashkentMinutes?: number;
}): UnitWeeklyScheduleResult {
  const total = Math.max(1, Math.floor(Number(params.totalUnits) || 1));
  const curUnit = Math.max(1, Math.min(total, Math.floor(Number(params.currentUnit) || 1)));
  const todayIso =
    params.todayIso && /^\d{4}-\d{2}-\d{2}/.test(params.todayIso)
      ? params.todayIso.slice(0, 10)
      : getTashkentTodayIso();

  const weekdays = resolveScheduleWeekdays(params.scheduleDays);
  const firstAnchor = resolveFirstEffectiveLessonDate({
    scheduleDays: params.scheduleDays,
    groupStartDateIso: params.groupStartDateIso,
    bookStartDateIso: params.bookStartDateIso,
    lessonTime: params.lessonTime,
    lessonDurationMin: params.lessonDurationMin,
    isLive: params.isLive,
    todayIso,
    nowTashkentMinutes: params.nowTashkentMinutes,
  });

  const validMerged = (Array.isArray(params.mergedUnits) ? params.mergedUnits : [])
    .map((n) => Math.floor(Number(n)))
    .filter((n) => Number.isFinite(n) && (n === curUnit || n === curUnit + 1) && n <= total);
  const isMergedNext = validMerged.includes(curUnit) && validMerged.includes(curUnit + 1);

  // Count how many distinct future lesson dates we need from curUnit..total
  const remainingUnitsCount = Math.max(1, total - curUnit + 1);
  const neededSlots = Math.max(1, remainingUnitsCount - (isMergedNext ? 1 : 0));

  // Generate exact lesson dates starting from firstAnchor.dateIso on matching weekdays
  const lessonDates: string[] = [];
  const cursor = parseIsoDate(firstAnchor.dateIso);
  let guard = 0;
  while (lessonDates.length < neededSlots && guard < 1500) {
    if (weekdays.includes(cursor.getUTCDay())) {
      lessonDates.push(toIsoDate(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }

  const unitScheduleMap: Record<number, ScheduledUnitEntry> = {};
  let slotIdx = 0;

  for (let u = 1; u <= total; u += 1) {
    if (u < curUnit) {
      unitScheduleMap[u] = {
        unitNumber: u,
        status: 'completed',
        dateIso: null,
        displayDate: '',
        weekdayShort: '',
        isTodayLesson: false,
      };
      continue;
    }

    if (u === curUnit) {
      const iso = lessonDates[0] || firstAnchor.dateIso;
      const d = parseIsoDate(iso);
      unitScheduleMap[u] = {
        unitNumber: u,
        status: 'active',
        dateIso: iso,
        displayDate: formatUzLessonDate(iso),
        weekdayShort: UZ_WEEKDAYS_SHORT[d.getUTCDay()] || '',
        isTodayLesson: iso === todayIso,
      };
      slotIdx = 1;
      continue;
    }

    if (isMergedNext && u === curUnit + 1) {
      const iso = lessonDates[0] || firstAnchor.dateIso;
      const d = parseIsoDate(iso);
      unitScheduleMap[u] = {
        unitNumber: u,
        status: 'merged',
        dateIso: iso,
        displayDate: formatUzLessonDate(iso),
        weekdayShort: UZ_WEEKDAYS_SHORT[d.getUTCDay()] || '',
        isTodayLesson: iso === todayIso,
      };
      continue;
    }

    const iso = lessonDates[slotIdx] || lessonDates[lessonDates.length - 1] || firstAnchor.dateIso;
    const d = parseIsoDate(iso);
    unitScheduleMap[u] = {
      unitNumber: u,
      status: 'upcoming',
      dateIso: iso,
      displayDate: formatUzLessonDate(iso),
      weekdayShort: UZ_WEEKDAYS_SHORT[d.getUTCDay()] || '',
      isTodayLesson: iso === todayIso,
    };
    slotIdx += 1;
  }

  const revisionScheduleMap: Record<string, ScheduledRevisionEntry> = {};
  if (Array.isArray(params.revisions)) {
    for (const rev of params.revisions) {
      if (!rev?.id) continue;
      const anchor = unitScheduleMap[rev.afterUnitNumber];
      revisionScheduleMap[rev.id] = {
        revisionId: rev.id,
        afterUnitNumber: rev.afterUnitNumber,
        dateIso: anchor?.dateIso ?? null,
        displayDate: anchor?.displayDate ?? '',
      };
    }
  }

  const activeEntry = unitScheduleMap[curUnit];
  return {
    todayIso,
    weekdays,
    unitScheduleMap,
    revisionScheduleMap,
    activeLessonDateIso: activeEntry?.dateIso ?? null,
    activeLessonDisplayDate: activeEntry?.displayDate ?? '',
    isTodayActiveLesson: Boolean(activeEntry?.isTodayLesson),
    startsFromFutureGroupDate: firstAnchor.startedFromGroupStart,
  };
}

