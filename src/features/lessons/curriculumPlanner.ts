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
  raw?: Record<string, unknown>;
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

export function resolveScheduleWeekdays(scheduleDays?: string): number[] {
  const raw = String(scheduleDays || '').toLowerCase().trim();
  if (!raw) return WEEKDAY_MAP.odd;
  if (raw === 'odd' || raw.includes('toq') || raw.includes('dush')) return WEEKDAY_MAP.odd;
  if (raw === 'even' || raw.includes('juft') || raw.includes('sesh')) return WEEKDAY_MAP.even;
  if (raw === 'daily' || raw.includes('har kun')) return WEEKDAY_MAP.daily;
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
  const currentUnit = Math.max(
    1,
    Math.min(
      totalUnits,
      Number(raw.currentUnit ?? raw.current_unit ?? plan.currentUnit ?? plan.current_unit ?? 1) || 1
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
    startDateIso: String(raw.startDateIso || raw.start_date || plan.startDate || '').trim(),
    currentUnit,
    unitTitles: rawTitles.map((t) => String(t || '').trim()).filter(Boolean),
    unitPlan,
    analysis: analysisObj,
    isPrimary: Boolean(raw.isPrimary ?? raw.is_primary),
    kind,
    uploadedBy: String(raw.uploadedBy || raw.uploaded_by || raw.author || 'Ustoz').trim(),
    createdAt: String(raw.createdAt || raw.created_at || ''),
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
