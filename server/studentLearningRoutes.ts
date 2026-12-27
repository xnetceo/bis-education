/**
 * Blue Education — Student Learning Path, Anti-Cheat Vocab SRS, Media Lab,
 *                  Automatic Red List Enforcement & Teacher Activity Audit Routes
 *
 * All DB queries use `sbRest` / `sbOptionalGet` exclusively.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  boolVal,
  firstNonEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';
import {
  loadStudentCoreContext,
  resolveStudentActor,
  type StudentPortalRouteDeps,
} from './studentPortalRoutes.ts';
import {
  buildUnitLearningPack,
  computeUnitPathStates,
  extractMovieSegmentsFromSrtOrText,
  type MovieSegment,
} from './bookToLearningPathEngine.ts';
import {
  compareDictationSentence,
  evaluateReadingSubmission,
  evaluateVocabRecall,
  normalizeEnglishTokens,
  type DictationComparisonResult,
} from './studentVocabAndReadingAi.ts';
import { logStudentActivity } from './studentAiRoutes.ts';

const TEACHER_OR_ADMIN_ROLES = new Set([
  'teacher',
  'main_teacher',
  'support_teacher',
  'reception',
  'admin',
  'director',
  'super_admin',
  'owner',
]);

const RECEPTION_OR_ADMIN_ROLES = new Set([
  'reception',
  'admin',
  'director',
  'super_admin',
  'owner',
]);

export interface MandatoryTaskSnapshot {
  id: string;
  title: string;
  kind: 'extra_lesson' | 'homework';
  dueAt: string;
  isCompleted: boolean;
}

export interface RedListEvaluationResult {
  shouldRedList: boolean;
  reason: string;
  overdueItems: MandatoryTaskSnapshot[];
  clearedAllOverdue: boolean;
}

/**
 * Pure Red List overdue evaluator.
 * If any mandatory teacher extra lesson or homework is past `dueAt` and uncompleted,
 * returns `shouldRedList = true` with Uzbek reason string.
 */
export function evaluateOverdueMandatoryTasks(
  mandatoryTasks: MandatoryTaskSnapshot[],
  nowMs = Date.now()
): RedListEvaluationResult {
  const overdueItems = (mandatoryTasks || []).filter((task) => {
    if (task.isCompleted) return false;
    const dueMs = Date.parse(task.dueAt || '');
    return Number.isFinite(dueMs) && dueMs < nowMs;
  });

  if (overdueItems.length > 0) {
    const first = overdueItems[0];
    const extraCount = overdueItems.length > 1 ? ` (+${overdueItems.length - 1} ta)` : '';
    return {
      shouldRedList: true,
      reason: `Qo'shimcha dars / vazifa bajarilmadi: ${first.title}${extraCount}`,
      overdueItems,
      clearedAllOverdue: false,
    };
  }

  return {
    shouldRedList: false,
    reason: '',
    overdueItems: [],
    clearedAllOverdue: true,
  };
}

/**
 * Pure SRS box progression helper:
 * 0 -> 1 (+1d) -> 2 (+3d) -> 3 (+7d) -> 4 (+14d mastered); wrong resets to 0 (review immediately).
 */
export function computeNextSrsState(
  currentBox: number,
  passed: boolean,
  nowMs = Date.now()
): { nextBox: number; nextReviewIso: string; intervalDays: number } {
  const box = Math.max(0, Math.min(4, Math.round(Number(currentBox || 0))));
  if (!passed) {
    return {
      nextBox: 0,
      nextReviewIso: new Date(nowMs).toISOString(),
      intervalDays: 0,
    };
  }
  const nextBox = Math.min(4, box + 1);
  const daysByBox: Record<number, number> = { 1: 1, 2: 3, 3: 7, 4: 14 };
  const intervalDays = daysByBox[nextBox] ?? 1;
  return {
    nextBox,
    nextReviewIso: new Date(nowMs + intervalDays * 24 * 60 * 60 * 1000).toISOString(),
    intervalDays,
  };
}

/**
 * Pure Movie Listening sequential segment unlock evaluator.
 * Cannot skip ahead beyond `currentUnlockedIndex`.
 * Passing current segment (>= 85%) unlocks `currentUnlockedIndex + 1`.
 */
export function advanceMovieSegmentState(params: {
  currentUnlockedIndex: number;
  currentCompletedCount: number;
  totalSegments: number;
  segmentIndex: number;
  comparison: DictationComparisonResult;
}): {
  locked: boolean;
  unlockedSegmentIndex: number;
  completedSegments: number;
  isCompleted: boolean;
  advanced: boolean;
} {
  const total = Math.max(1, Math.round(params.totalSegments));
  const unlocked = Math.max(0, Math.min(total - 1, Math.round(params.currentUnlockedIndex)));
  const idx = Math.max(0, Math.round(params.segmentIndex));

  if (idx > unlocked) {
    return {
      locked: true,
      unlockedSegmentIndex: unlocked,
      completedSegments: Math.max(0, Math.round(params.currentCompletedCount)),
      isCompleted: params.currentCompletedCount >= total,
      advanced: false,
    };
  }

  let nextUnlocked = unlocked;
  let nextCompleted = Math.max(0, Math.round(params.currentCompletedCount));
  let advanced = false;

  if (params.comparison.passed) {
    nextCompleted = Math.max(nextCompleted, idx + 1);
    if (idx === unlocked && unlocked + 1 < total) {
      nextUnlocked = unlocked + 1;
      advanced = true;
    } else if (idx + 1 >= total) {
      advanced = true;
    }
  }

  return {
    locked: false,
    unlockedSegmentIndex: nextUnlocked,
    completedSegments: Math.min(total, nextCompleted),
    isCompleted: nextCompleted >= total,
    advanced,
  };
}

/**
 * Checks overdue mandatory extra lessons & homework for a student.
 * Automatically puts student into Red List (`group_enrollments.is_red_list = true`)
 * and notifies teacher + reception when overdue. Sends clearance signal to teacher
 * when overdue items are resolved.
 */
export async function enforceStudentRedListIfOverdue(params: {
  studentId: string;
  groupId: string;
  studentName?: string;
  teacherId?: string;
  nowMs?: number;
  autoNotify?: boolean;
}): Promise<RedListEvaluationResult & { isRedList: boolean }> {
  const { studentId, groupId } = params;
  const nowMs = params.nowMs ?? Date.now();
  if (!studentId || !groupId) {
    return {
      shouldRedList: false,
      reason: '',
      overdueItems: [],
      clearedAllOverdue: true,
      isRedList: false,
    };
  }

  const [mediaItems, mediaProgress, homeworks, hwSubmissions, enrollments] = await Promise.all([
    sbOptionalGet(
      `learning_media_items?group_id=eq.${encodeURIComponent(groupId)}&is_mandatory=eq.true&select=*`
    ),
    sbOptionalGet(`student_media_progress?student_id=eq.${encodeURIComponent(studentId)}&select=*`),
    sbOptionalGet(`homework_assignments?group_id=eq.${encodeURIComponent(groupId)}&select=*`),
    sbOptionalGet(`homework_submissions?student_id=eq.${encodeURIComponent(studentId)}&select=*`),
    sbOptionalGet(
      `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`
    ),
  ]);

  const progressByMedia = new Map<string, any>();
  for (const p of mediaProgress) progressByMedia.set(strVal(p.media_id), p);

  const submittedHwIds = new Set<string>();
  for (const s of hwSubmissions) {
    const status = strVal(s.status).toLowerCase();
    if (status !== 'draft' && status !== 'rejected') {
      submittedHwIds.add(strVal(s.homework_id || s.assignment_id));
    }
  }

  const mandatoryTasks: MandatoryTaskSnapshot[] = [];

  for (const item of mediaItems) {
    if (!item.due_at) continue;
    const prog = progressByMedia.get(strVal(item.id));
    mandatoryTasks.push({
      id: strVal(item.id),
      title: strVal(item.title) || "Qo'shimcha dars",
      kind: 'extra_lesson',
      dueAt: strVal(item.due_at),
      isCompleted: boolVal(prog?.is_completed, false),
    });
  }

  for (const hw of homeworks) {
    const due = firstNonEmpty(hw.due_at, hw.deadline);
    if (!due) continue;
    mandatoryTasks.push({
      id: strVal(hw.id || hw.assignment_id),
      title: strVal(hw.title) || 'Uyga vazifa',
      kind: 'homework',
      dueAt: due,
      isCompleted: submittedHwIds.has(strVal(hw.id || hw.assignment_id)),
    });
  }

  const evalRes = evaluateOverdueMandatoryTasks(mandatoryTasks, nowMs);
  const enrollment = enrollments[0] || null;
  const wasRedList = boolVal(enrollment?.is_red_list, false);
  const prevReason = strVal(enrollment?.red_list_reason);

  if (evalRes.shouldRedList) {
    if (!wasRedList || prevReason !== evalRes.reason) {
      await sbRest(
        'PATCH',
        `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&group_id=eq.${encodeURIComponent(groupId)}`,
        {
          is_red_list: true,
          red_list_reason: evalRes.reason,
        }
      ).catch(() => {});

      await logStudentActivity({
        studentId,
        groupId,
        activityType: 'red_list_flag',
        refId: evalRes.overdueItems[0]?.id || '',
        title: evalRes.reason,
        details: { overdueItems: evalRes.overdueItems },
      });

      if (params.autoNotify !== false) {
        const studentLabel = params.studentName || "O'quvchi";
        if (params.teacherId) {
          await sbRest('POST', 'teacher_notifications', {
            teacher_id: params.teacherId,
            student_id: studentId,
            group_id: groupId,
            category_tag: 'Qizil ro‘yxat',
            title_text: `${studentLabel} qizil ro'yxatga tushdi`,
            body_text: evalRes.reason,
          }).catch(() => {});

          await sbRest('POST', 'notifications', {
            user_id: params.teacherId,
            group_id: groupId,
            type: 'red_list_alert',
            title: `${studentLabel} — Qizil ro'yxat`,
            body: evalRes.reason,
          }).catch(() => {});
        }

        const receptionUsers = await sbOptionalGet(
          'users?role=in.(reception,admin,director,super_admin,owner)&is_active=eq.true&select=user_id&limit=6'
        );
        for (const ru of receptionUsers) {
          if (!ru?.user_id) continue;
          await sbRest('POST', 'notifications', {
            user_id: ru.user_id,
            group_id: groupId,
            type: 'red_list_alert',
            title: `${studentLabel} — Qizil ro'yxat`,
            body: evalRes.reason,
          }).catch(() => {});
        }

        broadcastWsEvent('student.red_list.updated', {
          groupId,
          studentId,
          isRedList: true,
          reason: evalRes.reason,
        });
      }
    }

    return { ...evalRes, isRedList: true };
  }

  // If previously red-listed for overdue mandatory tasks and now all overdue tasks are done
  if (wasRedList && prevReason.startsWith("Qo'shimcha dars / vazifa bajarilmadi")) {
    await logStudentActivity({
      studentId,
      groupId,
      activityType: 'red_list_clear',
      title: "Barcha muddati o'tgan vazifalar bajarildi — ustoz tasdig'iga yuborildi",
      details: { previousReason: prevReason },
    });
    if (params.teacherId && params.autoNotify !== false) {
      await sbRest('POST', 'teacher_notifications', {
        teacher_id: params.teacherId,
        student_id: studentId,
        group_id: groupId,
        category_tag: 'Qizil ro‘yxat tasdiq',
        title_text: `${params.studentName || "O'quvchi"} qarzdor vazifalarni bajardi`,
        body_text: "Muddati o'tgan qo'shimcha dars va vazifalar to'liq bajarildi. Qizil ro'yxatdan chiqarishni tasdiqlashingiz mumkin.",
      }).catch(() => {});
    }
  }

  return { ...evalRes, isRedList: wasRedList };
}

async function awardStudentRewards(params: {
  studentId: string;
  groupId?: string | null;
  coinsDelta?: number;
  crystalsDelta?: number;
  starsDelta?: number;
  reason: string;
}): Promise<{ totalCoins: number; totalCrystals: number; totalStars: number }> {
  const coinsDelta = Math.round(Number(params.coinsDelta || 0));
  const crystalsDelta = Math.round(Number(params.crystalsDelta || 0));
  const starsDelta = Math.round(Number(params.starsDelta || 0));

  const userRows = await sbOptionalGet(
    `users?user_id=eq.${encodeURIComponent(params.studentId)}&select=total_coins,total_crystals,total_stars&limit=1`
  );
  const current = userRows[0] || {};
  const nextCoins = Math.max(0, numVal(current.total_coins, 0) + coinsDelta);
  const nextCrystals = Math.max(0, numVal(current.total_crystals, 0) + crystalsDelta);
  const nextStars = Math.max(0, numVal(current.total_stars, 0) + starsDelta);

  if (coinsDelta !== 0) {
    await sbRest('POST', 'coins_ledger', {
      student_id: params.studentId,
      group_id: params.groupId || null,
      delta_coins: coinsDelta,
      reason_text: params.reason.slice(0, 220),
    }).catch(() => {});
  }

  if (coinsDelta !== 0 || crystalsDelta !== 0 || starsDelta !== 0) {
    await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(params.studentId)}`, {
      total_coins: nextCoins,
      total_crystals: nextCrystals,
      total_stars: nextStars,
    }).catch(() => {});
  }

  return { totalCoins: nextCoins, totalCrystals: nextCrystals, totalStars: nextStars };
}

async function resolveGroupBookAndUnits(group: any): Promise<{
  bookId: string;
  bookTitle: string;
  units: Array<{ unitNumber: number; unitTitle: string; chunkText: string; pageStart: number; pageEnd: number }>;
}> {
  const preferredBookId = firstNonEmpty(group?.active_book_id, group?.book_id, group?.catalog_book_id);
  let book: any = null;

  if (preferredBookId) {
    const libBooks = await sbOptionalGet(
      `library_books?id=eq.${encodeURIComponent(preferredBookId)}&select=*&limit=1`
    );
    book = libBooks[0] || null;
  }
  if (!book && group) {
    const gId = strVal(group?.group_id || '');
    const gCode = strVal(group?.group_code || '');
    const allLibBooks = await sbOptionalGet('library_books?select=*&order=created_at.desc&limit=100');
    book =
      allLibBooks.find((b) => gId && strVal(b.group_id) === gId) ||
      allLibBooks.find((b) => gCode && strVal(b.group_id) === gCode) ||
      allLibBooks.find((b) => b.is_center_book === true) ||
      null;
  }

  const bookId = strVal(book?.id) || '00000000-0000-0000-0000-000000000101';
  const bookTitle = strVal(book?.title) || `${strVal(group?.level || 'Pre-Intermediate')} English Coursebook`;

  const kits = await sbOptionalGet(
    `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&select=unit_number,unit_title,page_start,page_end&order=unit_number.asc`
  );

  if (kits.length >= 3) {
    return {
      bookId,
      bookTitle,
      units: kits.map((k) => ({
        unitNumber: Math.max(1, numVal(k.unit_number, 1)),
        unitTitle: strVal(k.unit_title) || `Unit ${k.unit_number}`,
        chunkText: '',
        pageStart: numVal(k.page_start, 1),
        pageEnd: numVal(k.page_end, 8),
      })),
    };
  }

  const defaultTitles = [
    'Daily Routines & Present Simple',
    'Past Stories & Travel Experiences',
    'Future Plans & Ambitions',
    'Work, Study & Smart Habits',
    'Health, Food & Lifestyle',
    'City Life & Global Communication',
  ];

  return {
    bookId,
    bookTitle,
    units: defaultTitles.map((t, idx) => ({
      unitNumber: idx + 1,
      unitTitle: t,
      chunkText: '',
      pageStart: idx * 8 + 1,
      pageEnd: (idx + 1) * 8,
    })),
  };
}

function parseUnitKey(rawKey: string, fallbackBookId: string): { bookId: string; unitNumber: number } {
  const key = decodeURIComponent(String(rawKey || '')).trim();
  if (key.includes(':')) {
    const [bId, uNum] = key.split(':');
    return {
      bookId: strVal(bId) || fallbackBookId,
      unitNumber: Math.max(1, parseInt(uNum || '1', 10) || 1),
    };
  }
  return {
    bookId: fallbackBookId,
    unitNumber: Math.max(1, parseInt(key, 10) || 1),
  };
}

async function resolveTeacherOrAdminActor(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<{ actor: any; role: string; userId: string } | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const actor = await verifyBearerWithGo(authHeader);
  if (!actor) {
    res.status(401).json({ ok: false, error: "Sessiya muddati tugagan. Qayta tizimga kiring." });
    return null;
  }
  const role = strVal(actor.dbRole || actor.role).toLowerCase();
  if (!TEACHER_OR_ADMIN_ROLES.has(role)) {
    res.status(403).json({ ok: false, error: "Bu bo'lim faqat ustozlar va administratsiya uchun." });
    return null;
  }
  return { actor, role, userId: strVal(actor.uuid) };
}

export function registerStudentLearningRoutes(app: Express, deps: StudentPortalRouteDeps): void {
  const jsonParser = express.json({ limit: '4mb' });

  // ============================================================================
  // 1. GET /api/student/learning-path
  // ============================================================================
  app.get('/api/student/learning-path', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const requestedGroupId = strVal(req.query.groupId);
      const activeGroup =
        core.enrolledGroups.find((g) => g.id === requestedGroupId) || core.enrolledGroups[0] || null;

      const { bookId, bookTitle, units } = await resolveGroupBookAndUnits(activeGroup?.group);

      const [progressRows, mandatoryMedia, mediaProgress, homeworks, hwSubs] = await Promise.all([
        sbOptionalGet(
          `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&select=*`
        ),
        activeGroup
          ? sbOptionalGet(
              `learning_media_items?group_id=eq.${encodeURIComponent(activeGroup.id)}&is_mandatory=eq.true&select=*&order=due_at.asc`
            )
          : Promise.resolve([]),
        sbOptionalGet(`student_media_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*`),
        activeGroup
          ? sbOptionalGet(
              `homework_assignments?group_id=eq.${encodeURIComponent(activeGroup.id)}&select=*&order=created_at.desc&limit=20`
            )
          : Promise.resolve([]),
        sbOptionalGet(`homework_submissions?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*`),
      ]);

      const pathNodes = computeUnitPathStates(
        units.map((u) => ({ unitNumber: u.unitNumber, unitTitle: u.unitTitle, bookId })),
        progressRows
      );

      const mediaProgMap = new Map<string, any>();
      for (const mp of mediaProgress) mediaProgMap.set(strVal(mp.media_id), mp);
      const subHwSet = new Set<string>(hwSubs.map((s) => strVal(s.homework_id || s.assignment_id)));

      const mandatoryTasks = [
        ...mandatoryMedia.map((m) => {
          const mp = mediaProgMap.get(strVal(m.id));
          return {
            id: strVal(m.id),
            kind: 'extra_lesson' as const,
            mediaType: strVal(m.media_type),
            title: strVal(m.title),
            dueAt: strVal(m.due_at),
            isCompleted: boolVal(mp?.is_completed, false),
            scorePct: numVal(mp?.score_pct, 0),
          };
        }),
        ...homeworks
          .filter((h) => Boolean(h.due_at || h.deadline))
          .map((h) => ({
            id: strVal(h.id || h.assignment_id),
            kind: 'homework' as const,
            mediaType: 'homework',
            title: strVal(h.title),
            dueAt: firstNonEmpty(h.due_at, h.deadline),
            isCompleted: subHwSet.has(strVal(h.id || h.assignment_id)),
            scorePct: 0,
          })),
      ];

      let redListStatus = {
        isRedList: Boolean(activeGroup?.isRedList),
        reason: strVal(activeGroup?.redListReason),
        overdueCount: 0,
      };

      if (activeGroup) {
        const enforced = await enforceStudentRedListIfOverdue({
          studentId: ctx.studentId,
          groupId: activeGroup.id,
          studentName: strVal(core.user?.full_name),
          teacherId: activeGroup.mainTeacherId,
          autoNotify: !ctx.isPreview,
        });
        redListStatus = {
          isRedList: enforced.isRedList,
          reason: enforced.reason || strVal(activeGroup.redListReason),
          overdueCount: enforced.overdueItems.length,
        };
      }

      return res.json({
        ok: true,
        bookId,
        bookTitle,
        groupId: activeGroup?.id || null,
        units: pathNodes,
        mandatoryTasks,
        redListStatus,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Learning path xatosi' });
    }
  });

  // ============================================================================
  // 2. GET /api/student/units/:unitKey/exercises
  // ============================================================================
  app.get('/api/student/units/:unitKey/exercises', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const { bookId: defaultBookId, bookTitle, units } = await resolveGroupBookAndUnits(
        activeGroup?.group
      );
      const { bookId, unitNumber } = parseUnitKey(String(req.params.unitKey || ''), defaultBookId);

      const progressRows = await sbOptionalGet(
        `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&select=*`
      );
      const states = computeUnitPathStates(
        units.map((u) => ({ unitNumber: u.unitNumber, unitTitle: u.unitTitle, bookId })),
        progressRows
      );
      const targetNode = states.find((n) => n.unitNumber === unitNumber);
      if (targetNode && targetNode.status === 'locked' && !ctx.isPreview) {
        return res.status(403).json({
          ok: false,
          locked: true,
          error: `${unitNumber}-unit yopiq. Avval ${unitNumber - 1}-unit va uning imtihonini (kamida 70%) yakunlang.`,
        });
      }

      const unitMeta = units.find((u) => u.unitNumber === unitNumber);
      const pack = await buildUnitLearningPack({
        bookId,
        bookTitle,
        unitNumber,
        unitTitle: unitMeta?.unitTitle || `Unit ${unitNumber}`,
        chunkText: unitMeta?.chunkText || '',
        pageStart: unitMeta?.pageStart,
        pageEnd: unitMeta?.pageEnd,
        level: activeGroup?.level,
      });

      return res.json({
        ok: true,
        unitKey: `${bookId}:${unitNumber}`,
        progress: targetNode || null,
        pack,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Unit mashqlari xatosi' });
    }
  });

  // ============================================================================
  // 3. POST /api/student/units/:unitKey/attempt
  // ============================================================================
  app.post('/api/student/units/:unitKey/attempt', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const { bookId: defaultBookId, bookTitle, units } = await resolveGroupBookAndUnits(
        activeGroup?.group
      );
      const { bookId, unitNumber } = parseUnitKey(String(req.params.unitKey || ''), defaultBookId);

      const exerciseId = strVal(body.exerciseId);
      const studentAnswer = strVal(body.answer);
      const timeSpentSec = Math.max(1, Math.round(Number(body.timeSpentSec || 10)));

      if (!exerciseId) {
        return res.status(400).json({ ok: false, error: 'exerciseId majburiy.' });
      }

      const unitMeta = units.find((u) => u.unitNumber === unitNumber);
      const pack = await buildUnitLearningPack({
        bookId,
        bookTitle,
        unitNumber,
        unitTitle: unitMeta?.unitTitle || `Unit ${unitNumber}`,
      });

      const exercise = pack.exercises.find((e) => e.id === exerciseId);
      if (!exercise) {
        return res.status(404).json({ ok: false, error: 'Mashq topilmadi.' });
      }

      const normStudent = normalizeEnglishTokens(studentAnswer).join(' ');
      const normExpected = normalizeEnglishTokens(exercise.answer).join(' ');
      const isCorrect = Boolean(normExpected && normStudent === normExpected);

      const existingRows = await sbOptionalGet(
        `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=*&limit=1`
      );
      const existing = existingRows[0] || null;
      const exercisesTotal = Math.max(1, pack.exercises.length);
      const prevCompleted = numVal(existing?.exercises_completed, 0);
      const nextCompleted = isCorrect
        ? Math.min(exercisesTotal, prevCompleted + 1)
        : prevCompleted;
      const nextProgressPct = Math.min(99, Math.round((nextCompleted / exercisesTotal) * 100));
      const coinsDelta = isCorrect ? 3 : 0;
      const crystalsDelta = isCorrect ? 1 : 0;

      await sbRest(
        'POST',
        'student_unit_progress?on_conflict=student_id,book_id,unit_number',
        {
          student_id: ctx.studentId,
          group_id: activeGroup?.id || null,
          book_id: bookId,
          unit_number: unitNumber,
          progress_pct: existing?.status === 'completed' ? 100 : nextProgressPct,
          status: existing?.status === 'completed' ? 'completed' : 'current',
          exercises_completed: nextCompleted,
          exercises_total: exercisesTotal,
          crystals_earned: numVal(existing?.crystals_earned, 0) + crystalsDelta,
          coins_earned: numVal(existing?.coins_earned, 0) + coinsDelta,
          updated_at: new Date().toISOString(),
        },
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      const wallet = isCorrect
        ? await awardStudentRewards({
            studentId: ctx.studentId,
            groupId: activeGroup?.id,
            coinsDelta,
            crystalsDelta,
            reason: `Unit ${unitNumber} mashq (${exercise.type})`,
          })
        : null;

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'unit_exercise',
        refId: `${bookId}:${unitNumber}:${exerciseId}`,
        title: `Unit ${unitNumber}: ${exercise.type}`,
        scorePct: isCorrect ? 100 : 0,
        accuracyPct: isCorrect ? 100 : 0,
        timeSpentSec,
        coinsDelta,
        crystalsDelta,
        details: { exerciseId, isCorrect, studentAnswer: studentAnswer.slice(0, 200) },
      });

      return res.json({
        ok: true,
        isCorrect,
        correctAnswer: exercise.answer,
        explanationUz: exercise.explanationUz,
        coinsDelta,
        crystalsDelta,
        progressPct: nextProgressPct,
        exercisesCompleted: nextCompleted,
        exercisesTotal,
        wallet,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Attempt tekshirish xatosi' });
    }
  });

  // ============================================================================
  // 4. POST /api/student/units/:unitKey/complete (Unit EXAM -> Unlocks Next Unit)
  // ============================================================================
  app.post('/api/student/units/:unitKey/complete', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const { bookId: defaultBookId, bookTitle, units } = await resolveGroupBookAndUnits(
        activeGroup?.group
      );
      const { bookId, unitNumber } = parseUnitKey(String(req.params.unitKey || ''), defaultBookId);

      const unitMeta = units.find((u) => u.unitNumber === unitNumber);
      const pack = await buildUnitLearningPack({
        bookId,
        bookTitle,
        unitNumber,
        unitTitle: unitMeta?.unitTitle || `Unit ${unitNumber}`,
      });

      let examScorePct = 0;
      let correctCount = 0;
      const examQuestions = pack.examQuestions || [];

      if (body.answers && typeof body.answers === 'object' && examQuestions.length > 0) {
        for (const q of examQuestions) {
          const given = strVal((body.answers as Record<string, any>)[q.id]);
          if (normalizeEnglishTokens(given).join(' ') === normalizeEnglishTokens(q.answer).join(' ')) {
            correctCount += 1;
          }
        }
        examScorePct = Math.round((correctCount / examQuestions.length) * 100);
      } else if (examQuestions.length > 0) {
        return res.status(400).json({
          ok: false,
          error: "Imtihon javoblarini yuboring — natija serverda tekshiriladi.",
        });
      }

      const examPassed = examScorePct >= 70;
      const coinsDelta = examPassed ? 25 : 5;
      const crystalsDelta = examPassed ? 15 : 2;
      const starsDelta = examPassed ? 1 : 0;

      await sbRest(
        'POST',
        'student_unit_progress?on_conflict=student_id,book_id,unit_number',
        {
          student_id: ctx.studentId,
          group_id: activeGroup?.id || null,
          book_id: bookId,
          unit_number: unitNumber,
          progress_pct: examPassed ? 100 : Math.max(50, examScorePct),
          status: examPassed ? 'completed' : 'current',
          exercises_completed: pack.exercises.length,
          exercises_total: pack.exercises.length,
          exam_score_pct: examScorePct,
          exam_passed: examPassed,
          crystals_earned: crystalsDelta,
          coins_earned: coinsDelta,
          completed_at: examPassed ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        },
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      // Strictly unlock Unit N+1 only when Unit N exam passed >= 70%
      let nextUnitUnlocked = false;
      if (examPassed) {
        const nextUnitNum = unitNumber + 1;
        await sbRest(
          'POST',
          'student_unit_progress?on_conflict=student_id,book_id,unit_number',
          {
            student_id: ctx.studentId,
            group_id: activeGroup?.id || null,
            book_id: bookId,
            unit_number: nextUnitNum,
            status: 'current',
            progress_pct: 0,
            exercises_completed: 0,
            exercises_total: 24,
            updated_at: new Date().toISOString(),
          },
          'resolution=merge-duplicates,return=minimal'
        ).catch(() => {});
        nextUnitUnlocked = true;
      }

      const wallet = await awardStudentRewards({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        coinsDelta,
        crystalsDelta,
        starsDelta,
        reason: examPassed
          ? `Unit ${unitNumber} EXAM muvaffaqiyatli (${examScorePct}%)`
          : `Unit ${unitNumber} EXAM urinishi (${examScorePct}%)`,
      });

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'unit_exam',
        refId: `${bookId}:${unitNumber}`,
        title: `Unit ${unitNumber} EXAM`,
        scorePct: examScorePct,
        accuracyPct: examScorePct,
        timeSpentSec: Math.max(10, Math.round(Number(body.timeSpentSec || 60))),
        coinsDelta,
        crystalsDelta,
        details: { examPassed, nextUnitUnlocked, correctCount, total: examQuestions.length },
      });

      return res.json({
        ok: true,
        examScorePct,
        examPassed,
        nextUnitUnlocked,
        coinsDelta,
        crystalsDelta,
        starsDelta,
        wallet,
        feedbackUz: examPassed
          ? `Tabriklaymiz! Unit ${unitNumber} imtihonidan ${examScorePct}% oldingiz. Unit ${unitNumber + 1} ochildi!`
          : `Natija ${examScorePct}%. Keyingi unitni ochish uchun kamida 70% to'plang.`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Unit complete xatosi' });
    }
  });

  // ============================================================================
  // 5. GET /api/student/vocab/session & POST /api/student/vocab/verify
  // ============================================================================
  app.get('/api/student/vocab/session', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const { bookId, bookTitle, units } = await resolveGroupBookAndUnits(activeGroup?.group);
      const unitNumber = Math.max(1, parseInt(strVal(req.query.unitNumber || '1'), 10) || 1);

      let masteryRows = await sbOptionalGet(
        `student_vocab_mastery?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=*&order=srs_box.asc,next_review_at.asc`
      );

      if (masteryRows.length === 0) {
        // Strictly prefer REAL extracted textbook vocabulary saved in `book_unit_kits.frozen_vocab_json`
        const kitRows = await sbOptionalGet(
          `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=frozen_vocab_json,page_start,page_end,unit_title&limit=1`
        );
        const kitVocab = Array.isArray(kitRows[0]?.frozen_vocab_json)
          ? kitRows[0].frozen_vocab_json
          : [];
        // Exclude legacy generic fallback pool words if a unit has not been extracted from the real book PDF yet
        const isGenericPoolOnly =
          kitVocab.length > 0 &&
          kitVocab.every((v: any) =>
            ['schedule', 'improve', 'confident', 'prepare', 'habit', 'attention', 'explain', 'decision', 'journey', 'neighborhood', 'challenge', 'discover', 'healthy', 'support', 'achieve', 'polite'].includes(
              strVal(v?.word).toLowerCase()
            )
          );
        const realVocab = isGenericPoolOnly ? [] : kitVocab;

        for (const v of realVocab.slice(0, 15)) {
          const w = strVal(v?.word).trim();
          const tr = strVal(v?.translationUz || v?.translation_uz || '').trim();
          if (!w || !tr) continue;
          await sbRest(
            'POST',
            'student_vocab_mastery?on_conflict=student_id,book_id,unit_number,word',
            {
              student_id: ctx.studentId,
              book_id: bookId,
              unit_number: unitNumber,
              word: w,
              phonetic: strVal(v?.phonetic || ''),
              translation_uz: tr,
              srs_box: 0,
              correct_streak: 0,
              wrong_count: 0,
              next_review_at: new Date().toISOString(),
            },
            'resolution=merge-duplicates,return=minimal'
          ).catch(() => {});
        }
        masteryRows = await sbOptionalGet(
          `student_vocab_mastery?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=*&order=srs_box.asc,next_review_at.asc`
        );
      }

      const nowMs = Date.now();
      const cards = masteryRows.map((r) => ({
        id: strVal(r.id),
        bookId: strVal(r.book_id),
        unitNumber: numVal(r.unit_number, unitNumber),
        word: strVal(r.word),
        phonetic: strVal(r.phonetic || ''),
        translationUz: strVal(r.translation_uz),
        srsBox: numVal(r.srs_box, 0),
        correctStreak: numVal(r.correct_streak, 0),
        wrongCount: numVal(r.wrong_count, 0),
        isDue: Date.parse(strVal(r.next_review_at)) <= nowMs,
        recommendedMode:
          numVal(r.srs_box, 0) === 0
            ? 'audio_type'
            : numVal(r.srs_box, 0) <= 2
              ? 'speak_recall'
              : 'context',
      }));

      return res.json({
        ok: true,
        bookId,
        bookTitle,
        unitNumber,
        source: cards.length > 0 ? 'book_unit_kit' : 'empty',
        cards,
        masteredCount: cards.filter((c) => c.srsBox >= 4).length,
        dueCount: cards.filter((c) => c.isDue).length,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Vocab session xatosi' });
    }
  });

  app.post('/api/student/vocab/verify', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const modeRaw = strVal(body.mode || 'audio_type');
      const mode =
        modeRaw === 'speak_recall' || modeRaw === 'context' ? modeRaw : 'audio_type';
      const word = strVal(body.word || body.expectedWord);
      const studentInput = strVal(body.studentInput || body.answer);
      const translationUz = strVal(body.translationUz);
      const responseMs = Math.max(0, Math.round(Number(body.responseMs ?? 0)));
      const unitNumber = Math.max(1, numVal(body.unitNumber, 1));

      if (!word) {
        return res.status(400).json({ ok: false, error: "Tekshiriladigan so'z (word) majburiy." });
      }

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const { bookId: defaultBookId } = await resolveGroupBookAndUnits(activeGroup?.group);
      const bookId = strVal(body.bookId) || defaultBookId;

      const evalRes = await evaluateVocabRecall({
        mode,
        expectedWord: word,
        translationUz,
        studentInput,
        responseMs,
      });

      const existingRows = await sbOptionalGet(
        `student_vocab_mastery?student_id=eq.${encodeURIComponent(ctx.studentId)}&book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&word=eq.${encodeURIComponent(word)}&select=*&limit=1`
      );
      const existing = existingRows[0] || null;
      const currentBox = numVal(existing?.srs_box, 0);
      const srs = computeNextSrsState(currentBox, evalRes.passed);

      await sbRest(
        'POST',
        'student_vocab_mastery?on_conflict=student_id,book_id,unit_number,word',
        {
          student_id: ctx.studentId,
          book_id: bookId,
          unit_number: unitNumber,
          word,
          translation_uz: translationUz || strVal(existing?.translation_uz),
          srs_box: srs.nextBox,
          correct_streak: evalRes.passed ? numVal(existing?.correct_streak, 0) + 1 : 0,
          wrong_count: evalRes.passed
            ? numVal(existing?.wrong_count, 0)
            : numVal(existing?.wrong_count, 0) + 1,
          last_mode: mode,
          next_review_at: srs.nextReviewIso,
          updated_at: new Date().toISOString(),
        },
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      const coinsDelta = evalRes.passed ? 4 : 0;
      const crystalsDelta = evalRes.passed ? 2 : 0;
      const wallet = evalRes.passed
        ? await awardStudentRewards({
            studentId: ctx.studentId,
            groupId: activeGroup?.id,
            coinsDelta,
            crystalsDelta,
            reason: `Vocab SRS (${mode}): ${word}`,
          })
        : null;

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'vocab_recall',
        refId: `${bookId}:${unitNumber}:${word}`,
        title: `Vocab (${mode}): ${word}`,
        scorePct: evalRes.scorePct,
        accuracyPct: evalRes.spellingAccuracyPct,
        timeSpentSec: Math.max(1, Math.round(responseMs / 1000)),
        coinsDelta,
        crystalsDelta,
        details: {
          mode,
          passed: evalRes.passed,
          srsBoxBefore: currentBox,
          srsBoxAfter: srs.nextBox,
          isHonestRecall: evalRes.isHonestRecall,
        },
      });

      return res.json({
        ok: true,
        evaluation: evalRes,
        srs: {
          previousBox: currentBox,
          nextBox: srs.nextBox,
          nextReviewAt: srs.nextReviewIso,
          intervalDays: srs.intervalDays,
        },
        coinsDelta,
        crystalsDelta,
        wallet,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Vocab verify xatosi' });
    }
  });

  // ============================================================================
  // 6. Media Lab Routes (Movie Listening & Book Reading)
  // ============================================================================
  app.get('/api/student/media-lab', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const groupIds = core.enrolledGroups.map((g) => g.id).filter(Boolean);
      const [allMedia, progressRows] = await Promise.all([
        sbOptionalGet('learning_media_items?select=*&order=created_at.desc&limit=100'),
        sbOptionalGet(`student_media_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*`),
      ]);

      const progByMedia = new Map<string, any>();
      for (const p of progressRows) progByMedia.set(strVal(p.media_id), p);

      const visible = allMedia
        .filter((m) => !m.group_id || groupIds.includes(strVal(m.group_id)) || ctx.isPreview)
        .map((m) => {
          const prog = progByMedia.get(strVal(m.id));
          const segs = Array.isArray(m.segments_json) ? m.segments_json : [];
          return {
            id: strVal(m.id),
            mediaType: strVal(m.media_type),
            title: strVal(m.title),
            level: strVal(m.level),
            mediaUrl: strVal(m.media_url),
            thumbnailUrl: strVal(m.thumbnail_url),
            isMandatory: boolVal(m.is_mandatory, false),
            dueAt: strVal(m.due_at),
            totalSegments: segs.length,
            unlockedSegmentIndex: numVal(prog?.unlocked_segment_index, 0),
            completedSegments: numVal(prog?.completed_segments, 0),
            scorePct: numVal(prog?.score_pct, 0),
            isCompleted: boolVal(prog?.is_completed, false),
          };
        });

      return res.json({ ok: true, items: visible });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Media lab xatosi' });
    }
  });

  app.get('/api/student/media-lab/movie/:id', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const mediaId = strVal(req.params.id);
      const [items, progressRows] = await Promise.all([
        sbOptionalGet(`learning_media_items?id=eq.${encodeURIComponent(mediaId)}&select=*&limit=1`),
        sbOptionalGet(
          `student_media_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&media_id=eq.${encodeURIComponent(mediaId)}&select=*&limit=1`
        ),
      ]);

      const item = items[0];
      if (!item) {
        return res.status(404).json({ ok: false, error: 'Kino topilmadi.' });
      }
      const prog = progressRows[0] || null;
      const segments: MovieSegment[] = Array.isArray(item.segments_json) ? item.segments_json : [];
      const unlockedSegmentIndex = numVal(prog?.unlocked_segment_index, 0);

      // Hide locked segments' answer text to prevent client cheating
      const sanitizedSegments = segments.map((seg, idx) => ({
        index: idx,
        startSec: numVal(seg.startSec, 0),
        endSec: numVal(seg.endSec, 0),
        locked: idx > unlockedSegmentIndex,
        completed: idx < numVal(prog?.completed_segments, 0),
        textEn: idx < numVal(prog?.completed_segments, 0) ? seg.textEn : undefined,
        textUz: idx <= unlockedSegmentIndex ? seg.textUz : undefined,
      }));

      return res.json({
        ok: true,
        movie: {
          id: strVal(item.id),
          title: strVal(item.title),
          level: strVal(item.level),
          mediaUrl: strVal(item.media_url),
          thumbnailUrl: strVal(item.thumbnail_url),
          isMandatory: boolVal(item.is_mandatory, false),
          dueAt: strVal(item.due_at),
          totalSegments: segments.length,
          unlockedSegmentIndex,
          completedSegments: numVal(prog?.completed_segments, 0),
          isCompleted: boolVal(prog?.is_completed, false),
          segments: sanitizedSegments,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Kino yuklash xatosi' });
    }
  });

  app.post('/api/student/media-lab/movie/:id/check-segment', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const mediaId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const segmentIndex = Math.max(0, Math.round(Number(body.segmentIndex ?? 0)));
      const studentText = strVal(body.studentText || body.text || body.answer);

      const [items, progressRows] = await Promise.all([
        sbOptionalGet(`learning_media_items?id=eq.${encodeURIComponent(mediaId)}&select=*&limit=1`),
        sbOptionalGet(
          `student_media_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&media_id=eq.${encodeURIComponent(mediaId)}&select=*&limit=1`
        ),
      ]);

      const item = items[0];
      if (!item) return res.status(404).json({ ok: false, error: 'Kino topilmadi.' });

      const segments: MovieSegment[] = Array.isArray(item.segments_json) ? item.segments_json : [];
      const segment = segments[segmentIndex];
      if (!segment) return res.status(404).json({ ok: false, error: 'Segment topilmadi.' });

      const prog = progressRows[0] || null;
      const currentUnlocked = numVal(prog?.unlocked_segment_index, 0);
      const currentCompleted = numVal(prog?.completed_segments, 0);

      const comparison = compareDictationSentence(segment.textEn, studentText);
      const nextState = advanceMovieSegmentState({
        currentUnlockedIndex: currentUnlocked,
        currentCompletedCount: currentCompleted,
        totalSegments: segments.length,
        segmentIndex,
        comparison,
      });

      if (nextState.locked) {
        return res.status(403).json({
          ok: false,
          locked: true,
          error: "Avval joriy gapni kamida 85% aniqlikda yozib o'ting, so'ng keyingi gap ochiladi.",
          unlockedSegmentIndex: currentUnlocked,
        });
      }

      const avgScore = Math.max(numVal(prog?.score_pct, 0), comparison.accuracyPct);
      await sbRest(
        'POST',
        'student_media_progress?on_conflict=student_id,media_id',
        {
          student_id: ctx.studentId,
          media_id: mediaId,
          unlocked_segment_index: nextState.unlockedSegmentIndex,
          completed_segments: nextState.completedSegments,
          total_segments: segments.length,
          score_pct: avgScore,
          is_completed: nextState.isCompleted,
          updated_at: new Date().toISOString(),
        },
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups.find((g) => g.id === strVal(item.group_id)) || core.enrolledGroups[0];
      const coinsDelta = comparison.passed ? 5 : 0;
      const crystalsDelta = comparison.passed ? 2 : 0;

      const wallet = comparison.passed
        ? await awardStudentRewards({
            studentId: ctx.studentId,
            groupId: activeGroup?.id,
            coinsDelta,
            crystalsDelta,
            reason: `Movie Listening: ${strVal(item.title)} (#${segmentIndex + 1})`,
          })
        : null;

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'movie_listening',
        refId: `${mediaId}:${segmentIndex}`,
        title: `Kino Listening: ${strVal(item.title)} (${segmentIndex + 1}/${segments.length})`,
        scorePct: comparison.accuracyPct,
        accuracyPct: comparison.accuracyPct,
        timeSpentSec: Math.max(5, Math.round(Number(body.timeSpentSec || 12))),
        coinsDelta,
        crystalsDelta,
        details: {
          segmentIndex,
          passed: comparison.passed,
          unlockedSegmentIndex: nextState.unlockedSegmentIndex,
          isCompleted: nextState.isCompleted,
        },
      });

      if (nextState.isCompleted && boolVal(item.is_mandatory, false) && activeGroup) {
        await enforceStudentRedListIfOverdue({
          studentId: ctx.studentId,
          groupId: activeGroup.id,
          studentName: strVal(core.user?.full_name),
          teacherId: activeGroup.mainTeacherId,
        });
      }

      return res.json({
        ok: true,
        comparison,
        unlockedSegmentIndex: nextState.unlockedSegmentIndex,
        completedSegments: nextState.completedSegments,
        totalSegments: segments.length,
        isCompleted: nextState.isCompleted,
        coinsDelta,
        crystalsDelta,
        wallet,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Segment tekshirish xatosi' });
    }
  });

  app.post('/api/student/media-lab/reading/:id/submit', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const mediaId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const summaryText = strVal(body.summaryText || body.summary).slice(0, 3000);
      const answers = body.answers || [];

      const items = await sbOptionalGet(
        `learning_media_items?id=eq.${encodeURIComponent(mediaId)}&select=*&limit=1`
      );
      const item = items[0];
      if (!item) return res.status(404).json({ ok: false, error: 'Reading materiali topilmadi.' });

      const meta =
        Array.isArray(item.segments_json) && item.segments_json[0]
          ? item.segments_json[0]
          : item.segments_json && typeof item.segments_json === 'object'
            ? item.segments_json
            : {};

      const passageText = strVal(meta.passageText || meta.text || body.passageText);
      const questions = Array.isArray(meta.questions) ? meta.questions : [];
      const targetWords = Array.isArray(meta.targetWords) ? meta.targetWords : [];

      const evaluation = await evaluateReadingSubmission({
        passageText,
        summaryText,
        questions,
        answers,
        targetWords,
      });

      await sbRest(
        'POST',
        'student_media_progress?on_conflict=student_id,media_id',
        {
          student_id: ctx.studentId,
          media_id: mediaId,
          completed_segments: evaluation.passed ? 1 : 0,
          total_segments: 1,
          score_pct: evaluation.scorePct,
          summary_text: summaryText,
          is_completed: evaluation.passed,
          updated_at: new Date().toISOString(),
        },
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups.find((g) => g.id === strVal(item.group_id)) || core.enrolledGroups[0];
      const coinsDelta = evaluation.passed ? 15 : 3;
      const crystalsDelta = evaluation.passed ? 8 : 1;

      const wallet = await awardStudentRewards({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        coinsDelta,
        crystalsDelta,
        reason: `Book Reading: ${strVal(item.title)} (${evaluation.scorePct}%)`,
      });

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'book_reading',
        refId: mediaId,
        title: `Reading: ${strVal(item.title)}`,
        scorePct: evaluation.scorePct,
        accuracyPct: evaluation.questionsScorePct,
        timeSpentSec: Math.max(15, Math.round(Number(body.timeSpentSec || 90))),
        coinsDelta,
        crystalsDelta,
        details: {
          isCopyPasted: evaluation.isCopyPasted,
          understoodWordsCount: evaluation.understoodWordsCount,
          weakWords: evaluation.weakWords,
        },
      });

      if (evaluation.passed && boolVal(item.is_mandatory, false) && activeGroup) {
        await enforceStudentRedListIfOverdue({
          studentId: ctx.studentId,
          groupId: activeGroup.id,
          studentName: strVal(core.user?.full_name),
          teacherId: activeGroup.mainTeacherId,
        });
      }

      return res.json({
        ok: true,
        evaluation,
        coinsDelta,
        crystalsDelta,
        wallet,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Reading tekshirish xatosi' });
    }
  });

  // ============================================================================
  // 7. Teacher / Reception Media Lab Creation & Student Activity Audit
  // ============================================================================
  app.post('/api/teacher/media-lab', jsonParser, async (req: Request, res: Response) => {
    try {
      const auth = await resolveTeacherOrAdminActor(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const title = strVal(body.title).slice(0, 240);
      const mediaTypeRaw = strVal(body.mediaType || body.media_type || 'movie_listening');
      const allowedTypes = new Set(['movie_listening', 'book_reading', 'audio_story', 'extra_lesson']);
      const mediaType = allowedTypes.has(mediaTypeRaw) ? mediaTypeRaw : 'movie_listening';

      if (!title) {
        return res.status(400).json({ ok: false, error: 'Material sarlavhasi (title) majburiy.' });
      }

      const groupId = strVal(body.groupId || body.group_id) || null;
      if (groupId && !RECEPTION_OR_ADMIN_ROLES.has(auth.role)) {
        const grpRows = await sbOptionalGet(
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=main_teacher_id,support_teacher_id&limit=1`
        );
        const grp = grpRows[0];
        if (
          grp &&
          strVal(grp.main_teacher_id) !== auth.userId &&
          strVal(grp.support_teacher_id) !== auth.userId
        ) {
          return res.status(403).json({
            ok: false,
            error: "Siz faqat o'zingiz biriktirilgan guruhlar uchun material yuklay olasiz.",
          });
        }
      }

      let segmentsJson: any = [];
      if (mediaType === 'movie_listening' || mediaType === 'audio_story') {
        if (Array.isArray(body.segments) && body.segments.length > 0) {
          segmentsJson = body.segments;
        } else {
          segmentsJson = extractMovieSegmentsFromSrtOrText(
            strVal(body.srtText || body.subtitles || body.transcript)
          );
        }
      } else {
        segmentsJson = [
          {
            passageText: strVal(body.passageText || body.text),
            questions: Array.isArray(body.questions) ? body.questions : [],
            targetWords: Array.isArray(body.targetWords) ? body.targetWords : [],
          },
        ];
      }

      const id = crypto.randomUUID();
      const created = await sbRest(
        'POST',
        'learning_media_items',
        {
          id,
          branch_name: strVal(body.branchName || body.branch_name).slice(0, 120),
          group_id: groupId,
          book_id: strVal(body.bookId || body.book_id) || null,
          unit_number: body.unitNumber ? Math.max(1, numVal(body.unitNumber, 1)) : null,
          media_type: mediaType,
          title,
          level: strVal(body.level || 'Pre-Intermediate').slice(0, 48),
          storage_path: strVal(body.storagePath || body.storage_path),
          media_url: strVal(body.mediaUrl || body.media_url),
          thumbnail_url: strVal(body.thumbnailUrl || body.thumbnail_url),
          segments_json: segmentsJson,
          is_mandatory: boolVal(body.isMandatory ?? body.is_mandatory, false),
          due_at: strVal(body.dueAt || body.due_at) || null,
          created_by: auth.userId,
        },
        'return=representation'
      );
      if (!created.ok) {
        return res.status(500).json({ ok: false, error: created.errorText || 'Media yaratish xatosi' });
      }

      return res.status(201).json({
        ok: true,
        item: Array.isArray(created.data) ? created.data[0] : created.data,
        segmentsCount: Array.isArray(segmentsJson) ? segmentsJson.length : 1,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Media yaratish xatosi' });
    }
  });

  app.get('/api/teacher/students/:studentId/activity-audit', async (req: Request, res: Response) => {
    try {
      const auth = await resolveTeacherOrAdminActor(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const studentId = strVal(req.params.studentId);
      if (!studentId) {
        return res.status(400).json({ ok: false, error: 'studentId majburiy.' });
      }

      const core = await loadStudentCoreContext(studentId);
      if (!core.user) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }

      // Teachers may only audit students enrolled in their own groups
      if (!RECEPTION_OR_ADMIN_ROLES.has(auth.role)) {
        const teachesStudent = core.enrolledGroups.some(
          (g) => g.mainTeacherId === auth.userId || g.supportTeacherId === auth.userId
        );
        if (!teachesStudent) {
          return res.status(403).json({
            ok: false,
            error: "Bu o'quvchi sizning guruhlaringizda emas.",
          });
        }
      }

      const [logs, unitProgress, vocabMastery, mediaProgress] = await Promise.all([
        sbOptionalGet(
          `student_activity_logs?student_id=eq.${encodeURIComponent(studentId)}&select=*&order=created_at.desc&limit=100`
        ),
        sbOptionalGet(
          `student_unit_progress?student_id=eq.${encodeURIComponent(studentId)}&select=*&order=unit_number.asc`
        ),
        sbOptionalGet(
          `student_vocab_mastery?student_id=eq.${encodeURIComponent(studentId)}&select=*&order=updated_at.desc&limit=100`
        ),
        sbOptionalGet(
          `student_media_progress?student_id=eq.${encodeURIComponent(studentId)}&select=*&order=updated_at.desc&limit=50`
        ),
      ]);

      const redListEnrollments = core.enrolledGroups
        .filter((g) => g.isRedList)
        .map((g) => ({
          groupId: g.id,
          groupCode: g.groupCode,
          isRedList: g.isRedList,
          redListReason: g.redListReason,
        }));

      return res.json({
        ok: true,
        student: {
          id: strVal(core.user.user_id),
          fullName: strVal(core.user.full_name),
          displayCode: strVal(core.user.display_code),
          totalCoins: numVal(core.user.total_coins, 0),
          totalCrystals: numVal(core.user.total_crystals, 0),
          totalStars: numVal(core.user.total_stars, 0),
        },
        redList: {
          isRedList: redListEnrollments.length > 0,
          entries: redListEnrollments,
        },
        summary: {
          totalActivities: logs.length,
          completedUnits: unitProgress.filter((u) => strVal(u.status) === 'completed').length,
          masteredWords: vocabMastery.filter((v) => numVal(v.srs_box, 0) >= 4).length,
          completedMedia: mediaProgress.filter((m) => boolVal(m.is_completed, false)).length,
        },
        logs,
        unitProgress,
        vocabMastery,
        mediaProgress,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Audit yuklash xatosi' });
    }
  });
}
