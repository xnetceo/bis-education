/**
 * Complete Go-parity domain mutations for BIS Education direct Supabase fallback mode.
 * Implements every group, curriculum, lesson plan, attendance (with 2nd-click override check),
 * grade, exam score, coin, student CRUD/restore/flags/contact, tuition payment + payout sync,
 * reception alert, support queue, card primary, notification cleanup, and diagnostics endpoint.
 */
import crypto from 'node:crypto';
import type { Response } from 'express';
import { emitParentAttendanceNotification } from './parentPortalRoutes.ts';
import {
  PLAN_META_PREFIX,
  boolVal,
  buildUnmarkedSummary,
  computeTeacherPayoutAmount,
  encodeLessonPlanContext,
  firstNonEmpty,
  getTashkentTimeMeta,
  isMissingColumnErr,
  isMissingTableErr,
  isUUID,
  mapLevelInputToDB,
  mapScheduleInputToDB,
  normalizeAttendanceForDB,
  normalizeAttendanceForUI,
  nullIfEmpty,
  numVal,
  parseLessonTimeRange,
  sbOptionalGet,
  sbRest,
  sbWriteOrFail,
  strVal,
  stringSliceVal,
  type UnmarkedAttendanceSummary,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';
import { upsertGroupUnitProgress } from './teacherMemory.ts';
import { emitTeacherNotification } from './notificationScheduler.ts';

export interface FallbackRouteContext {
  method: string;
  pathname: string;
  body: Record<string, any>;
  teacherUUID: string;
  userRole: string;
  res: Response;
  respondFreshState: (res: Response, teacherUUID: string, extra?: Record<string, any>) => Promise<any>;
  nextStudentCode: () => Promise<string>;
}

function isCenterWideRole(role: string): boolean {
  return ['admin', 'director', 'reception', 'super_admin', 'owner'].includes(strVal(role).toLowerCase());
}

/**
 * Resolves a group by UUID or group_code while enforcing teacher ownership unless center-wide admin.
 */
export async function resolveGroupScoped(
  idOrCode: string,
  teacherUUID: string,
  userRole: string
): Promise<{ groupUUID: string; row: Record<string, any> } | null> {
  const clean = strVal(idOrCode);
  if (!clean) return null;

  const baseFilter = isUUID(clean)
    ? `group_id=eq.${encodeURIComponent(clean)}`
    : `group_code=ilike.${encodeURIComponent(clean)}`;

  // 1) Prefer teacher's own group first for strict isolation
  if (teacherUUID && !isCenterWideRole(userRole)) {
    const owned = await sbOptionalGet(
      `groups?${baseFilter}&or=(main_teacher_id.eq.${encodeURIComponent(teacherUUID)},support_teacher_id.eq.${encodeURIComponent(teacherUUID)})&select=*&limit=1`
    );
    if (owned.length > 0) {
      return { groupUUID: strVal(owned[0].group_id), row: owned[0] };
    }
    return null;
  }

  const rows = await sbOptionalGet(`groups?${baseFilter}&select=*&limit=1`);
  if (rows.length === 0) return null;
  return { groupUUID: strVal(rows[0].group_id), row: rows[0] };
}

/**
 * Resolves a student UUID by UUID or display_code (S-xxxx), verifying enrollment in a teacher-scoped group.
 */
export async function resolveStudentScoped(
  idOrCode: string,
  teacherUUID: string,
  userRole: string
): Promise<{ studentUUID: string; enrollment?: Record<string, any> } | null> {
  const clean = strVal(idOrCode);
  if (!clean) return null;

  let stuUUID = '';
  if (isUUID(clean)) {
    stuUUID = clean;
  } else {
    const rows = await sbOptionalGet(
      `users?display_code=ilike.${encodeURIComponent(clean)}&role=eq.student&select=user_id&limit=1`
    );
    if (rows.length > 0) stuUUID = strVal(rows[0].user_id);
  }
  if (!stuUUID) return null;

  const enrolls = await sbOptionalGet(
    `group_enrollments?student_id=eq.${encodeURIComponent(stuUUID)}&select=*&limit=5`
  );
  if (isCenterWideRole(userRole)) {
    return { studentUUID: stuUUID, enrollment: enrolls[0] };
  }
  if (enrolls.length === 0) {
    return null;
  }

  // Verify student belongs to at least one group taught by teacherUUID
  const myGroups = await sbOptionalGet(
    `groups?or=(main_teacher_id.eq.${encodeURIComponent(teacherUUID)},support_teacher_id.eq.${encodeURIComponent(teacherUUID)},third_teacher_id.eq.${encodeURIComponent(teacherUUID)})&select=group_id`
  );
  const allowedIds = new Set(myGroups.map((g) => strVal(g.group_id)));
  const matchedEnr = enrolls.find((e) => allowedIds.has(strVal(e.group_id)));
  if (!matchedEnr) return null;
  return { studentUUID: stuUUID, enrollment: matchedEnr };
}

export async function ensureTodaySchedule(groupUUID: string, targetDateIso?: string): Promise<string> {
  const cleanDate = strVal(targetDateIso).slice(0, 10);
  const lessonDate = /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)
    ? cleanDate
    : getTashkentTimeMeta().tashkentDateIso;
  const existing = await sbOptionalGet(
    `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupUUID)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&select=schedule_id&limit=1`
  );
  if (existing.length > 0) return strVal(existing[0].schedule_id);

  const grpRows = await sbOptionalGet(
    `groups?group_id=eq.${encodeURIComponent(groupUUID)}&select=current_unit_id&limit=1`
  );
  const payload: Record<string, any> = {
    group_id: groupUUID,
    lesson_date: lessonDate,
  };
  if (grpRows.length > 0 && isUUID(grpRows[0].current_unit_id)) {
    payload.primary_unit_id = strVal(grpRows[0].current_unit_id);
  }
  const created = await sbRest<any[]>(
    'POST',
    'group_lesson_schedule',
    payload,
    'return=representation'
  );
  if (created.ok && created.data?.[0]?.schedule_id) {
    return strVal(created.data[0].schedule_id);
  }
  // Handle race/unique constraint by re-fetching
  const retry = await sbOptionalGet(
    `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupUUID)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&select=schedule_id&limit=1`
  );
  return strVal(retry[0]?.schedule_id);
}

/**
 * Safe upsert for student_parent_contacts without requiring on_conflict=student_id
 * (works both before and after Migration 022 unique index is applied).
 */
async function upsertStudentParentContactSafe(
  studentUUID: string,
  payload: Record<string, any>
) {
  const existing = await sbOptionalGet(
    `student_parent_contacts?student_id=eq.${encodeURIComponent(studentUUID)}&select=student_id&limit=1`
  );
  if (existing.length > 0) {
    const patchBody = { ...payload };
    delete patchBody.student_id;
    return sbRest(
      'PATCH',
      `student_parent_contacts?student_id=eq.${encodeURIComponent(studentUUID)}`,
      patchBody,
      'return=minimal'
    );
  }
  return sbRest(
    'POST',
    'student_parent_contacts',
    { ...payload, student_id: studentUUID },
    'return=minimal'
  );
}

export async function computeGroupUnmarkedAttendance(
  groupUUID: string
): Promise<UnmarkedAttendanceSummary> {
  const enrolls = await sbOptionalGet(
    `group_enrollments?group_id=eq.${encodeURIComponent(groupUUID)}&status_tag=neq.black_list&select=student_id`
  );
  if (enrolls.length === 0) return buildUnmarkedSummary(0, []);

  const studentIds = enrolls.map((e) => strVal(e.student_id)).filter(Boolean);
  const users =
    studentIds.length > 0
      ? await sbOptionalGet(
          `users?user_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=user_id,full_name`
        )
      : [];
  const nameById = new Map<string, string>();
  for (const u of users) nameById.set(strVal(u.user_id), firstNonEmpty(u.full_name, "O'quvchi"));

  const today = getTashkentTimeMeta().tashkentDateIso;
  const scheds = await sbOptionalGet(
    `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupUUID)}&lesson_date=eq.${encodeURIComponent(today)}&select=schedule_id&limit=1`
  );
  const markedSet = new Set<string>();
  if (scheds.length > 0) {
    const schedId = strVal(scheds[0].schedule_id);
    const recs = await sbOptionalGet(
      `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedId)}&select=student_id`
    );
    for (const r of recs) markedSet.add(strVal(r.student_id));
  }

  const unmarkedNames: string[] = [];
  for (const sid of studentIds) {
    if (!markedSet.has(sid)) {
      unmarkedNames.push(nameById.get(sid) || "O'quvchi");
    }
  }
  return buildUnmarkedSummary(studentIds.length, unmarkedNames);
}

/**
 * Handles all Go-parity domain routes in direct Supabase mode.
 * Returns true if the route was matched & handled, false otherwise.
 */
export async function handleFallbackDomainRoutes(ctx: FallbackRouteContext): Promise<boolean> {
  const { method, pathname, body, teacherUUID, userRole, res, respondFreshState, nextStudentCode } = ctx;

  // 1. Diagnostics (strictly admin/director only — never exposes internals to regular users)
  if (method === 'GET' && pathname === '/api/supabase/diagnostics') {
    const normalizedRole = String(userRole || '').trim().toLowerCase();
    if (!['admin', 'director', 'super_admin', 'owner'].includes(normalizedRole)) {
      res.status(403).json({ ok: false, error: "Faqat admin yoki direktor diagnostikani ko'ra oladi" });
      return true;
    }
    const tables = [
      'users',
      'groups',
      'group_enrollments',
      'group_lesson_schedule',
      'lesson_student_records',
      'curriculum_units',
      'teacher_notifications',
      'library_materials',
    ];
    const tableHealth: Record<string, { ok: boolean; status: number }> = {};
    let allOk = true;
    await Promise.all(
      tables.map(async (t) => {
        const r = await sbRest<any[]>('GET', `${t}?select=*&limit=1`);
        tableHealth[t] = { ok: r.ok, status: r.status };
        if (!r.ok) allOk = false;
      })
    );
    res.status(allOk ? 200 : 503).json({
      ok: allOk,
      connected: allOk,
      tableHealth,
      ...getTashkentTimeMeta(),
    });
    return true;
  }

  // 2. Teacher card primary
  const cardPrimaryMatch = pathname.match(/^\/api\/teacher\/cards\/([^/]+)\/primary$/);
  if (method === 'POST' && cardPrimaryMatch) {
    const cardId = decodeURIComponent(cardPrimaryMatch[1]);
    const found = await sbOptionalGet(
      `teacher_payout_cards?card_id=eq.${encodeURIComponent(cardId)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}&select=*&limit=1`
    );
    if (found.length === 0) {
      res.status(404).json({ ok: false, error: 'Karta topilmadi' });
      return true;
    }
    const resetRes = await sbRest(
      'PATCH',
      `teacher_payout_cards?teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
      { is_primary: false },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, resetRes, 'POST /api/teacher/cards/primary reset', "Asosiy kartani yangilab bo'lmadi")) {
      return true;
    }
    const setRes = await sbRest(
      'PATCH',
      `teacher_payout_cards?card_id=eq.${encodeURIComponent(cardId)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
      { is_primary: true },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, setRes, 'POST /api/teacher/cards/primary set', "Asosiy kartani yangilab bo'lmadi")) {
      return true;
    }
    if (strVal(found[0].card_number)) {
      const uRes = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
        { payout_card_number: strVal(found[0].card_number), updated_at: new Date().toISOString() },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, uRes, 'POST /api/teacher/cards/primary user', "Asosiy kartani profilga saqlab bo'lmadi")) {
        return true;
      }
    }
    await respondFreshState(res, teacherUUID, { message: 'Asosiy karta yangilandi' });
    return true;
  }

  // 3. Notifications clear-read
  if (method === 'POST' && pathname === '/api/notifications/clear-read') {
    const delRes = await sbRest(
      'DELETE',
      `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}&is_read=eq.true`,
      undefined,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, delRes, 'POST /api/notifications/clear-read', "O'qilgan bildirishnomalarni tozalab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "O'qilgan bildirishnomalar tozalandi" });
    return true;
  }

  // 4. POST /api/groups/:id/toggle-live
  const toggleLiveMatch = pathname.match(/^\/api\/groups\/([^/]+)\/toggle-live$/);
  if (method === 'POST' && toggleLiveMatch) {
    const groupRef = decodeURIComponent(toggleLiveMatch[1]);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    const { groupUUID, row: grpRow } = resolved;
    const isCurrentlyLive = boolVal(grpRow.is_live_now, false);
    const isAutoStart =
      boolVal(body.autoStarted, false) || String(body.trigger || '').toLowerCase() === 'auto';
    const explicitLive =
      body.live !== undefined
        ? boolVal(body.live, false)
        : body.isLive !== undefined
          ? boolVal(body.isLive, false)
          : null;
    const nextLive = explicitLive !== null ? explicitLive : !isCurrentlyLive;
    const groupCode = firstNonEmpty(grpRow.group_code, groupRef);

    if (nextLive && (grpRow.is_active === false || String(grpRow.approval_status || 'active').toLowerCase() !== 'active')) {
      res.status(400).json({
        ok: false,
        error: "Bu guruh hali ishga tushirilmagan. Avval Reception tasdiqlashi va o'quvchilar to'lishi kerak.",
      });
      return true;
    }

    // Idempotency guard: if auto-start arrives for a group that is already live, do not duplicate notifications/messages
    if (isAutoStart && nextLive && isCurrentlyLive) {
      await respondFreshState(res, teacherUUID, {
        isLive: true,
        live: true,
        alreadyLive: true,
        autoStarted: true,
        message: `${groupCode} darsi allaqachon faol`,
      });
      return true;
    }

    const upd = await sbRest(
      'PATCH',
      `groups?group_id=eq.${encodeURIComponent(groupUUID)}`,
      { is_live_now: nextLive },
      'return=representation'
    );
    if (!sbWriteOrFail(res, upd, 'POST /api/groups/toggle-live', "Jonli dars holatini o'zgartirib bo'lmadi")) {
      return true;
    }

    const room = firstNonEmpty(grpRow.room_number, '1-xona');
    const unmarked = await computeGroupUnmarkedAttendance(groupUUID);

    if (nextLive) {
      await ensureTodaySchedule(groupUUID);
      const absentNames = Array.isArray(unmarked?.unmarkedNames)
        ? unmarked.unmarkedNames.filter(Boolean)
        : [];
      const baseText = `${groupCode} guruhida dars boshlandi (${room}). Barcha o'quvchilar darsga kirishi mumkin.`;
      const mentionLine =
        absentNames.length > 0
          ? `\nKelmaganlar: ${absentNames.slice(0, 12).map((n) => `@${n}`).join(', ')}${absentNames.length > 12 ? ` va yana ${absentNames.length - 12} nafar o'quvchi` : ''}`
          : '';
      const chatText = `${baseText}${mentionLine}`;
      await sbRest(
        'POST',
        'group_contextual_messages',
        {
          group_id: groupUUID,
          sender_user_id: teacherUUID,
          message_text: chatText,
          message_type: 'system',
        },
        'return=minimal'
      );
    } else if (unmarked.unmarkedCount > 0) {
      await sbRest(
        'POST',
        'teacher_notifications',
        {
          teacher_id: teacherUUID,
          group_id: groupUUID,
          category_tag: 'Davomat eslatmasi',
          title_text: `${groupCode} — belgilanmagan davomat`,
          body_text: unmarked.reminderText,
          is_read: false,
        },
        'return=minimal'
      );
    }

    broadcastWsEvent(isAutoStart && nextLive ? 'lesson:auto_started' : 'lesson:live_changed', {
      groupId: groupCode,
      groupName: groupCode,
      groupUuid: groupUUID,
      isLive: nextLive,
      autoStarted: isAutoStart && nextLive,
    });

    const msg = nextLive
      ? isAutoStart
        ? `${groupCode} darsi jadval bo'yicha avtomatik boshlandi`
        : "Jonli dars boshlandi — guruh o'quvchilariga xabar yuborildi"
      : unmarked.unmarkedCount > 0
        ? `Dars yakunlandi. ${unmarked.reminderText}`
        : 'Jonli dars yakunlandi';
    await respondFreshState(res, teacherUUID, {
      isLive: nextLive,
      live: nextLive,
      autoStarted: isAutoStart && nextLive,
      unmarked,
      message: msg,
    });
    return true;
  }

  // 5. PUT /api/groups/:id/curriculum
  const grpCurrMatch = pathname.match(/^\/api\/groups\/([^/]+)\/curriculum$/);
  if ((method === 'PUT' || method === 'PATCH') && grpCurrMatch) {
    const groupRef = decodeURIComponent(grpCurrMatch[1]);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    const { groupUUID, row: grpRow } = resolved;

    const levelInput = firstNonEmpty(body.level, grpRow.level);
    const { dbEnum: levelEnum } = mapLevelInputToDB(levelInput);
    const customDays = stringSliceVal(body.daysList);
    const schedInfo = mapScheduleInputToDB(
      firstNonEmpty(body.scheduleType, body.cat, body.sched, grpRow.schedule_type),
      customDays
    );
    const timeInput = firstNonEmpty(body.time, grpRow.lesson_start_time);
    const parsedTime = parseLessonTimeRange(
      timeInput,
      numVal(body.durationMin, numVal(grpRow.lesson_duration_min, 90))
    );
    const room = firstNonEmpty(body.room, grpRow.room_number, '1-xona');

    const unitCode = strVal(body.unitCode);
    const unitTitle = strVal(body.unitTitle);
    const unitTopic = strVal(body.unitTopic);
    const mergedCodes = stringSliceVal(body.mergedUnitCodes);
    let unitID = strVal(body.unitId);

    if (!unitID && (unitCode || unitTitle)) {
      const cleanCode = unitCode || unitTitle;
      const existingUnits = await sbOptionalGet(
        `curriculum_units?level=eq.${encodeURIComponent(levelEnum)}&unit_code=eq.${encodeURIComponent(cleanCode)}&select=unit_id&limit=1`
      );
      if (existingUnits.length > 0) {
        unitID = strVal(existingUnits[0].unit_id);
        const uPatch: Record<string, any> = { title: firstNonEmpty(unitTitle, `Unit ${cleanCode}`) };
        if (unitTopic) uPatch.ai_prompt_context = unitTopic;
        await sbRest('PATCH', `curriculum_units?unit_id=eq.${encodeURIComponent(unitID)}`, uPatch, 'return=minimal');
      } else {
        const uBody: Record<string, any> = {
          level: levelEnum,
          unit_code: cleanCode,
          title: firstNonEmpty(unitTitle, `Unit ${cleanCode}`),
        };
        if (unitTopic) uBody.ai_prompt_context = unitTopic;
        let insU = await sbRest<any[]>('POST', 'curriculum_units', uBody, 'return=representation');
        if (!insU.ok && isMissingColumnErr(insU.errorText)) {
          insU = await sbRest<any[]>(
            'POST',
            'curriculum_units',
            { level: levelEnum, unit_code: cleanCode },
            'return=representation'
          );
        }
        if (insU.ok && insU.data?.[0]?.unit_id) unitID = strVal(insU.data[0].unit_id);
      }
    }

    const corePatch: Record<string, any> = {
      level: levelEnum,
      schedule_type: schedInfo.dbEnum,
      lesson_start_time: parsedTime.startDB,
      lesson_duration_min: parsedTime.durationMin,
      room_number: room,
    };
    if (isUUID(unitID)) corePatch.current_unit_id = unitID;

    const extPatch: Record<string, any> = { ...corePatch, lesson_end_time: parsedTime.endDB };
    if (customDays.length > 0) extPatch.custom_days_list = customDays;
    if (unitCode) extPatch.current_unit_code = unitCode;
    if (unitTitle) extPatch.current_unit_title = unitTitle;
    if (unitTopic) extPatch.current_unit_topic = unitTopic;
    if (mergedCodes.length > 0) extPatch.merged_unit_codes = mergedCodes;
    else if (unitCode) extPatch.merged_unit_codes = [unitCode];

    let upd = await sbRest('PATCH', `groups?group_id=eq.${encodeURIComponent(groupUUID)}`, extPatch, 'return=representation');
    if (!upd.ok && isMissingColumnErr(upd.errorText)) {
      upd = await sbRest('PATCH', `groups?group_id=eq.${encodeURIComponent(groupUUID)}`, corePatch, 'return=representation');
    }
    if (!upd.ok) {
      res.status(500).json({ ok: false, error: "Guruh o'quv rejasini saqlab bo'lmadi" });
      return true;
    }

    const schedID = await ensureTodaySchedule(groupUUID);
    if (schedID) {
      const schPatch: Record<string, any> = {};
      if (isUUID(unitID)) schPatch.primary_unit_id = unitID;
      if (mergedCodes.length > 0) {
        const allCodes = unitCode && !mergedCodes.includes(unitCode) ? [unitCode, ...mergedCodes] : mergedCodes;
        schPatch.merged_unit_codes = allCodes;
      } else if (unitCode) {
        schPatch.merged_unit_codes = [unitCode];
      }
      if (Object.keys(schPatch).length > 0) {
        await sbRest('PATCH', `group_lesson_schedule?schedule_id=eq.${encodeURIComponent(schedID)}`, schPatch, 'return=minimal');
      }
    }

    // Sync Journal curriculum / Biriktirish directly into group_unit_progress (including merged_units!)
    const unitSourceText = `${unitCode} ${unitTitle} ${mergedCodes.join(' ')}`;
    const unitNumMatch = unitSourceText.match(/(\d{1,2})/);
    const bookIdInput = strVal(body.bookId || body.book_id);
    const bookTitleInput = strVal(body.bookTitle || body.book_title);
    const totalUnitsInput = numVal(body.totalUnits || body.total_units, 0);
    const explicitMergedNums: number[] = Array.isArray(body.mergedUnits ?? body.merged_units)
      ? (body.mergedUnits ?? body.merged_units)
          .map((n: any) => Math.round(Number(n)))
          .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 60)
      : [];
    const parsedFromCodes: number[] = mergedCodes
      .map((codeStr: string) => {
        const m = String(codeStr || '').match(/(\d{1,2})/);
        return m ? Number(m[1]) : 0;
      })
      .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 60);
    const primaryNum = unitNumMatch ? Math.max(1, Math.min(60, Number(unitNumMatch[1]) || 1)) : undefined;
    const rawMergedSet = new Set<number>(
      explicitMergedNums.length > 0 ? explicitMergedNums : parsedFromCodes
    );
    if (primaryNum && rawMergedSet.size > 0) rawMergedSet.add(primaryNum);
    const syncedMergedUnits =
      rawMergedSet.size > 1 ? Array.from(rawMergedSet).sort((a, b) => a - b) : [];

    if (primaryNum || bookIdInput || bookTitleInput || body.mergedUnits !== undefined || body.mergedUnitCodes !== undefined) {
      const groupCodeForProgress = firstNonEmpty(grpRow.group_code, groupRef);
      await upsertGroupUnitProgress(
        { url: process.env.SUPABASE_URL || '', serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || 'pg' },
        teacherUUID,
        {
          groupId: groupCodeForProgress,
          ...(bookIdInput ? { bookId: bookIdInput } : {}),
          ...(bookTitleInput ? { bookTitle: bookTitleInput } : {}),
          ...(primaryNum ? { currentUnit: primaryNum } : {}),
          mergedUnits: syncedMergedUnits,
          ...(totalUnitsInput > 0 ? { totalUnits: totalUnitsInput } : {}),
        }
      ).catch(() => {});
    }

    await respondFreshState(res, teacherUUID, { message: "Dars jadvali va mavzu saqlandi" });
    return true;
  }

  // 6. POST /api/groups/:id/lessons (create/update pre-planned or extra lesson)
  const grpLessonsPost = pathname.match(/^\/api\/groups\/([^/]+)\/lessons$/);
  if (method === 'POST' && grpLessonsPost) {
    const groupRef = decodeURIComponent(grpLessonsPost[1]);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    const { groupUUID, row: grpRow } = resolved;
    const rawDate = strVal(body.lessonDate || body.date);
    const lessonDate = rawDate.length >= 10 ? rawDate.slice(0, 10) : getTashkentTimeMeta().tashkentDateIso;
    const isExtra = boolVal(body.isExtra, false);
    const topic = strVal(body.topic);
    const bookTitle = strVal(body.bookTitle);
    const unitCode = strVal(body.unitCode) || (isExtra ? "Qo'shimcha dars" : 'Dars rejasi');
    if (!strVal(body.unitCode) && !topic && !bookTitle) {
      res.status(400).json({ ok: false, error: 'Kamida mavzu nomi, Unit yoki kitob nomini kiriting' });
      return true;
    }

    const { dbEnum: levelEnum } = mapLevelInputToDB(firstNonEmpty(body.level, grpRow.level));
    const encodedCtx = encodeLessonPlanContext({
      unitCode,
      topic,
      bookTitle,
      pagesRange: strVal(body.pagesRange),
      vocabCount: numVal(body.vocabCount, 0),
      homework: firstNonEmpty(body.homework, body.homeworkNote),
      lessonTime: strVal(body.lessonTime),
      notes: strVal(body.notes),
      isExtra,
    });

    let unitID = '';
    const existingUnits = await sbOptionalGet(
      `curriculum_units?level=eq.${encodeURIComponent(levelEnum)}&unit_code=eq.${encodeURIComponent(unitCode)}&select=unit_id&limit=1`
    );
    if (existingUnits.length > 0) {
      unitID = strVal(existingUnits[0].unit_id);
    } else {
      let insU = await sbRest<any[]>(
        'POST',
        'curriculum_units',
        {
          level: levelEnum,
          unit_code: unitCode,
          title: firstNonEmpty(topic, unitCode),
          ai_prompt_context: encodedCtx,
        },
        'return=representation'
      );
      if (!insU.ok && isMissingColumnErr(insU.errorText)) {
        insU = await sbRest<any[]>(
          'POST',
          'curriculum_units',
          { level: levelEnum, unit_code: unitCode },
          'return=representation'
        );
      }
      if (insU.ok && insU.data?.[0]?.unit_id) unitID = strVal(insU.data[0].unit_id);
    }
    if (!unitID && isUUID(grpRow.current_unit_id)) unitID = strVal(grpRow.current_unit_id);

    const sampleSched = await sbOptionalGet('group_lesson_schedule?select=category,primary_unit_id&limit=1');
    if (!unitID && isUUID(sampleSched[0]?.primary_unit_id)) unitID = strVal(sampleSched[0].primary_unit_id);

    const existingSched = !isExtra
      ? await sbOptionalGet(
          `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupUUID)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&select=schedule_id&limit=1`
        )
      : [];

    const parsedT = parseLessonTimeRange(
      firstNonEmpty(body.lessonTime, grpRow.lesson_start_time),
      numVal(grpRow.lesson_duration_min, 90)
    );
    const startISO = `${lessonDate}T${parsedT.startDB}+05:00`;
    const startMs = Date.parse(startISO);
    const opensAt = Number.isFinite(startMs) ? new Date(startMs - 15 * 60_000).toISOString() : startISO;
    const locksAt = Number.isFinite(startMs)
      ? new Date(startMs + parsedT.durationMin * 60_000).toISOString()
      : startISO;

    const schedRow: Record<string, any> = {
      group_id: groupUUID,
      lesson_date: lessonDate,
      merged_unit_codes: [unitCode, `${PLAN_META_PREFIX}${encodedCtx}-->`],
      attendance_opens_at: opensAt,
      attendance_locks_at: locksAt,
    };
    if (isUUID(unitID)) schedRow.primary_unit_id = unitID;
    if (strVal(sampleSched[0]?.category)) schedRow.category = strVal(sampleSched[0].category);

    let saved: any = schedRow;
    if (existingSched.length > 0) {
      const upd = await sbRest<any[]>(
        'PATCH',
        `group_lesson_schedule?schedule_id=eq.${encodeURIComponent(strVal(existingSched[0].schedule_id))}`,
        schedRow,
        'return=representation'
      );
      if (!sbWriteOrFail(res, upd, 'PATCH group_lesson_schedule', "Dars rejasini yangilab bo'lmadi")) {
        return true;
      }
      if (upd.data?.[0]) saved = upd.data[0];
    } else {
      const ins = await sbRest<any[]>('POST', 'group_lesson_schedule', schedRow, 'return=representation');
      if (ins.ok && ins.data?.[0]) {
        saved = ins.data[0];
      } else {
        const fb = await sbOptionalGet(
          `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupUUID)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&select=schedule_id&limit=1`
        );
        if (fb.length > 0) {
          const upd = await sbRest<any[]>(
            'PATCH',
            `group_lesson_schedule?schedule_id=eq.${encodeURIComponent(strVal(fb[0].schedule_id))}`,
            schedRow,
            'return=representation'
          );
          if (!sbWriteOrFail(res, upd, 'PATCH group_lesson_schedule retry', "Dars rejasini saqlab bo'lmadi")) {
            return true;
          }
          if (upd.data?.[0]) saved = upd.data[0];
        } else if (!sbWriteOrFail(res, ins, 'POST group_lesson_schedule', "Dars rejasini saqlab bo'lmadi")) {
          return true;
        }
      }
    }

    await respondFreshState(res, teacherUUID, { lesson: saved, message: 'Dars rejasi saqlandi' });
    return true;
  }

  // 7. DELETE /api/groups/:id/lessons/:scheduleId
  const grpLessonDel = pathname.match(/^\/api\/groups\/([^/]+)\/lessons\/([^/]+)$/);
  if (method === 'DELETE' && grpLessonDel) {
    const groupRef = decodeURIComponent(grpLessonDel[1]);
    const scheduleId = decodeURIComponent(grpLessonDel[2]);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    if (!isUUID(scheduleId)) {
      res.status(400).json({ ok: false, error: "Dars rejasi identifikatori noto'g'ri" });
      return true;
    }
    const delRes = await sbRest(
      'DELETE',
      `group_lesson_schedule?schedule_id=eq.${encodeURIComponent(scheduleId)}&group_id=eq.${encodeURIComponent(resolved.groupUUID)}`,
      undefined,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, delRes, 'DELETE /api/groups/lessons', "Dars rejasini o'chirib bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "Dars rejasi o'chirildi" });
    return true;
  }

  // 8. POST /api/groups/:id/mark-all-present
  const markAllMatch = pathname.match(/^\/api\/groups\/([^/]+)\/mark-all-present$/);
  if (method === 'POST' && markAllMatch) {
    const groupRef = decodeURIComponent(markAllMatch[1]);
    let groupUUIDs: string[] = [];
    if (groupRef === 'all') {
      const grps = await sbOptionalGet(
        `groups?main_teacher_id=eq.${encodeURIComponent(teacherUUID)}&is_active=eq.true&select=group_id`
      );
      groupUUIDs = grps.map((g) => strVal(g.group_id)).filter(Boolean);
    } else {
      const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
      if (!resolved) {
        res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
        return true;
      }
      groupUUIDs = [resolved.groupUUID];
    }

    const nowIso = new Date().toISOString();
    for (const gid of groupUUIDs) {
      const schedID = await ensureTodaySchedule(gid);
      if (!schedID) {
        res.status(500).json({ ok: false, error: "Bugungi dars jadvalini yaratib bo'lmadi" });
        return true;
      }
      const enrolls = await sbOptionalGet(
        `group_enrollments?group_id=eq.${encodeURIComponent(gid)}&status_tag=neq.black_list&select=student_id`
      );
      const existingRecs = await sbOptionalGet(
        `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedID)}&select=record_id,student_id`
      );
      const recByStu = new Map<string, string>();
      for (const r of existingRecs) recByStu.set(strVal(r.student_id), strVal(r.record_id));

      const results = await Promise.all(
        enrolls.map((enr) => {
          const sid = strVal(enr.student_id);
          const recId = recByStu.get(sid);
          if (recId) {
            return sbRest(
              'PATCH',
              `lesson_student_records?record_id=eq.${encodeURIComponent(recId)}`,
              {
                attendance: 'present',
                attendance_reason: '',
                marked_by_teacher_id: teacherUUID,
                marked_at: nowIso,
              },
              'return=minimal'
            );
          }
          return sbRest(
            'POST',
            'lesson_student_records',
            {
              schedule_id: schedID,
              group_id: gid,
              student_id: sid,
              attendance: 'present',
              attendance_reason: '',
              attendance_change_count: 1,
              marked_by_teacher_id: teacherUUID,
              marked_at: nowIso,
            },
            'return=minimal'
          );
        })
      );
      const failed = results.find((r) => !r.ok);
      if (failed && !sbWriteOrFail(res, failed, 'POST /api/groups/mark-all-present', "Davomatni bazaga yozib bo'lmadi")) {
        return true;
      }
    }
    await respondFreshState(res, teacherUUID, { message: "Barcha o'quvchilar keldi deb belgilandi" });
    return true;
  }

  // 9. POST /api/groups/:id/close-lesson
  const closeLessonMatch = pathname.match(/^\/api\/groups\/([^/]+)\/close-lesson$/);
  if (method === 'POST' && closeLessonMatch) {
    const groupRef = decodeURIComponent(closeLessonMatch[1]);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    const { groupUUID, row: grpRow } = resolved;
    const unmarked = await computeGroupUnmarkedAttendance(groupUUID);
    const closeRes = await sbRest(
      'PATCH',
      `groups?group_id=eq.${encodeURIComponent(groupUUID)}`,
      { is_live_now: false },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, closeRes, 'POST /api/groups/close-lesson', "Darsni yakunlab bo'lmadi")) {
      return true;
    }
    const schedID = await ensureTodaySchedule(groupUUID);
    if (schedID) {
      await sbRest(
        'PATCH',
        `group_lesson_schedule?schedule_id=eq.${encodeURIComponent(schedID)}`,
        { attendance_locks_at: new Date().toISOString() },
        'return=minimal'
      );
    }
    const enrolls = await sbOptionalGet(
      `group_enrollments?group_id=eq.${encodeURIComponent(groupUUID)}&status_tag=neq.black_list&select=enrollment_id,remaining_paid_lessons`
    );
    await Promise.all(
      enrolls.map((enr) => {
        const curRem = numVal(enr.remaining_paid_lessons, 0);
        if (curRem <= 0) return Promise.resolve();
        const nextRem = curRem - 1;
        const patch: Record<string, any> = { remaining_paid_lessons: nextRem };
        if (nextRem === 0) patch.payment_status = 'overdue_locked';
        return sbRest(
          'PATCH',
          `group_enrollments?enrollment_id=eq.${encodeURIComponent(strVal(enr.enrollment_id))}`,
          patch,
          'return=minimal'
        );
      })
    );
    if (unmarked.unmarkedCount > 0) {
      await sbRest(
        'POST',
        'teacher_notifications',
        {
          teacher_id: teacherUUID,
          group_id: groupUUID,
          category_tag: 'Davomat eslatmasi',
          title_text: `${strVal(grpRow.group_code)} darsi yakunlandi (belgilanmagan davomat bor)`,
          body_text: unmarked.reminderText,
          is_read: false,
        },
        'return=minimal'
      );
    }
    broadcastWsEvent('lesson:live_changed', {
      groupId: firstNonEmpty(grpRow.group_code, groupRef),
      groupUuid: groupUUID,
      isLive: false,
    });
    await respondFreshState(res, teacherUUID, {
      unmarked,
      message: unmarked.unmarkedCount > 0 ? `Dars yakunlandi. ${unmarked.reminderText}` : 'Dars muvaffaqiyatli yakunlandi',
    });
    return true;
  }

  // 10. POST /api/curriculum-units & PUT /api/curriculum-units/:id
  if (method === 'POST' && pathname === '/api/curriculum-units') {
    const unitCode = strVal(body.unitCode);
    const title = strVal(body.title);
    if (!unitCode && !title) {
      res.status(400).json({ ok: false, error: 'Unit kodi yoki mavzu nomini kiriting' });
      return true;
    }
    const { dbEnum: levelEnum } = mapLevelInputToDB(strVal(body.level));
    const uBody: Record<string, any> = {
      level: levelEnum,
      unit_code: firstNonEmpty(unitCode, title),
      title: firstNonEmpty(title, `Unit ${unitCode}`),
    };
    if (strVal(body.topic)) uBody.ai_prompt_context = strVal(body.topic);
    let ins = await sbRest<any[]>('POST', 'curriculum_units', uBody, 'return=representation');
    if (!ins.ok && isMissingColumnErr(ins.errorText)) {
      delete uBody.ai_prompt_context;
      ins = await sbRest<any[]>('POST', 'curriculum_units', uBody, 'return=representation');
    }
    if (!sbWriteOrFail(res, ins, 'POST /api/curriculum-units', "Mavzuni saqlab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { unit: ins.data?.[0], message: 'Mavzu saqlandi' });
    return true;
  }

  const currUnitPut = pathname.match(/^\/api\/curriculum-units\/([^/]+)$/);
  if ((method === 'PUT' || method === 'PATCH') && currUnitPut) {
    const unitId = decodeURIComponent(currUnitPut[1]);
    const unitCode = strVal(body.unitCode);
    const title = strVal(body.title);
    const { dbEnum: levelEnum } = mapLevelInputToDB(strVal(body.level));
    const uBody: Record<string, any> = {
      level: levelEnum,
      ...(unitCode ? { unit_code: unitCode } : {}),
      ...(title ? { title } : {}),
      ...(strVal(body.topic) ? { ai_prompt_context: strVal(body.topic) } : {}),
    };
    let upd = await sbRest<any[]>(
      'PATCH',
      `curriculum_units?unit_id=eq.${encodeURIComponent(unitId)}`,
      uBody,
      'return=representation'
    );
    if (!upd.ok && isMissingColumnErr(upd.errorText)) {
      delete uBody.ai_prompt_context;
      upd = await sbRest<any[]>(
        'PATCH',
        `curriculum_units?unit_id=eq.${encodeURIComponent(unitId)}`,
        uBody,
        'return=representation'
      );
    }
    if (!sbWriteOrFail(res, upd, 'PUT /api/curriculum-units', "Mavzuni yangilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { unit: upd.data?.[0], message: 'Mavzu yangilandi' });
    return true;
  }

  // 11. POST /api/students (Create student — Reception/Admin/Director only)
  if (method === 'POST' && pathname === '/api/students') {
    if (!isCenterWideRole(userRole)) {
      res.status(403).json({
        ok: false,
        error: "Yangi o'quvchi qo'shish faqat Reception bo'limida amalga oshiriladi",
      });
      return true;
    }
    const fullName = strVal(body.name || body.fullName);
    if (!fullName) {
      res.status(400).json({ ok: false, error: "O'quvchi ismini kiriting" });
      return true;
    }
    const groupRef = firstNonEmpty(body.groupId, body.group);
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: `Guruh topilmadi (${groupRef})` });
      return true;
    }
    const { groupUUID, row: grpRow } = resolved;

    let studentCode = await nextStudentCode();
    let newUserID: string = crypto.randomUUID();
    const rawPhone = strVal(body.phone);
    const dbPhone = rawPhone || `no-phone:${studentCode}`;

    const userPayload: Record<string, any> = {
      user_id: newUserID,
      display_code: studentCode,
      full_name: fullName,
      role: 'student',
      phone: dbPhone,
      is_active: true,
    };
    let insUser = await sbRest<any[]>('POST', 'users', userPayload, 'return=representation');
    if (!insUser.ok) {
      const lowErr = insUser.errorText.toLowerCase();
      if (lowErr.includes('phone') && (lowErr.includes('duplicate') || lowErr.includes('23505'))) {
        const existingPhone = await sbOptionalGet(
          `users?phone=eq.${encodeURIComponent(rawPhone)}&select=user_id,role,display_code,is_active&limit=1`
        );
        if (
          existingPhone.length > 0 &&
          strVal(existingPhone[0].role) === 'student' &&
          existingPhone[0].is_active === false
        ) {
          newUserID = strVal(existingPhone[0].user_id);
          if (strVal(existingPhone[0].display_code).toUpperCase().startsWith('S-')) {
            studentCode = strVal(existingPhone[0].display_code);
          }
          insUser = await sbRest(
            'PATCH',
            `users?user_id=eq.${encodeURIComponent(newUserID)}`,
            { full_name: fullName, display_code: studentCode, is_active: true },
            'return=minimal'
          );
        } else {
          res.status(400).json({
            ok: false,
            error: "Bu telefon raqamli foydalanuvchi allaqachon ro'yxatda bor. Boshqa raqam kiriting",
          });
          return true;
        }
      } else if (lowErr.includes('display_code') || lowErr.includes('23505')) {
        studentCode = `S-${1001 + Math.floor(Math.random() * 8900)}`;
        userPayload.display_code = studentCode;
        insUser = await sbRest<any[]>('POST', 'users', userPayload, 'return=representation');
      }
      if (!insUser.ok) {
        res.status(500).json({ ok: false, error: "O'quvchini saqlab bo'lmadi" });
        return true;
      }
    }

    const fatherName = firstNonEmpty(body.fatherName, body.parentName);
    const fatherPhone = firstNonEmpty(body.fatherPhone, body.parentPhone);
    const motherName = strVal(body.motherName);
    const motherPhone = strVal(body.motherPhone);
    const primaryRel = firstNonEmpty(body.primaryParentRelation, 'father');
    const parentTg = firstNonEmpty(body.parentTelegram, body.parentTg);
    if (fatherName || fatherPhone || motherName || motherPhone || parentTg) {
      await upsertStudentParentContactSafe(newUserID, {
        father_name: nullIfEmpty(fatherName),
        father_phone: nullIfEmpty(fatherPhone),
        mother_name: nullIfEmpty(motherName),
        mother_phone: nullIfEmpty(motherPhone),
        primary_parent_relation: primaryRel,
        parent_telegram: nullIfEmpty(parentTg),
      });
    }

    const isTrial = boolVal(body.isTrial, true);
    const statusTag = isTrial ? 'new_trial' : 'active';
    const isPaid = isTrial ? true : strVal(body.pay) !== 'debt' && strVal(body.finance) !== 'unpaid';
    const quota = Math.max(1, numVal(body.monthlyLessonsQuota, 12));
    const remLessons = isPaid ? numVal(body.remainingPaidLessons, quota) : 0;
    const paidUntil = firstNonEmpty(
      body.paidUntil,
      new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10)
    );
    const todayIso = getTashkentTimeMeta().tashkentDateIso;
    const priceSom = numVal(grpRow.monthly_price_som, 500000);

    const enrRes = await sbRest(
      'POST',
      'group_enrollments',
      {
        group_id: groupUUID,
        student_id: newUserID,
        status_tag: statusTag,
        rolling_rating_pct: numVal(body.rating, 0),
        payment_status: isPaid ? 'paid' : 'overdue_locked',
        paid_until_date: paidUntil,
        last_payment_date: todayIso,
        remaining_paid_lessons: remLessons,
        monthly_lessons_quota: quota,
        debt_amount_som: isPaid ? 0 : numVal(body.debtAmount, priceSom),
        is_xavf_flagged: boolVal(body.flagged, boolVal(body.isXavfFlagged, false)),
        is_nazorat_flagged: boolVal(body.warned, boolVal(body.isNazoratFlagged, false)),
        main_weak_topic: firstNonEmpty(body.weakTopic, body.weak, 'Belgilanmagan'),
      },
      'return=representation'
    );
    if (!enrRes.ok) {
      await sbRest('DELETE', `users?user_id=eq.${encodeURIComponent(newUserID)}`, undefined, 'return=minimal');
      res.status(500).json({ ok: false, error: "O'quvchini guruhga yozib bo'lmadi" });
      return true;
    }

    const groupTeacherId = firstNonEmpty(grpRow.main_teacher_id, teacherUUID);
    if (groupTeacherId) {
      void emitTeacherNotification({
        teacherId: groupTeacherId,
        groupId: groupUUID,
        groupCode: firstNonEmpty(grpRow.group_code, 'Guruh'),
        type: 'student_enrolled',
        categoryTag: "Yangi o'quvchi",
        title: `${firstNonEmpty(grpRow.group_code, 'Guruh')} guruhiga yangi o‘quvchi qo‘shildi`,
        body: `${fullName} (${studentCode}) ${firstNonEmpty(grpRow.group_code, 'guruh')} tarkibiga yozildi.`,
        actionUrl: '/app/students/list',
      }).catch(() => {});
    }

    await respondFreshState(res, teacherUUID, {
      studentId: studentCode,
      studentUuid: newUserID,
      message: `${fullName} guruhga qo'shildi (${studentCode})`,
    });
    return true;
  }

  // 12. PUT/DELETE /api/students/:id
  const stuSingleMatch = pathname.match(/^\/api\/students\/([^/]+)$/);
  if (stuSingleMatch) {
    const stuRef = decodeURIComponent(stuSingleMatch[1]);
    const resolved = await resolveStudentScoped(stuRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID } = resolved;

    if (method === 'DELETE') {
      const delRes = await sbRest(
        'PATCH',
        `group_enrollments?student_id=eq.${encodeURIComponent(studentUUID)}`,
        { status_tag: 'black_list', lost_reason: 'Ustoz tomonidan guruhdan chiqarildi' },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, delRes, 'DELETE /api/students', "O'quvchini guruhdan chiqarib bo'lmadi")) {
        return true;
      }
      await respondFreshState(res, teacherUUID, { message: "O'quvchi guruhdan chiqarildi" });
      return true;
    }

    if (method === 'PUT' || method === 'PATCH') {
      const userPatch: Record<string, any> = {};
      if (strVal(body.name)) userPatch.full_name = strVal(body.name);
      if (body.phone !== undefined) userPatch.phone = strVal(body.phone);
      if (Object.keys(userPatch).length > 0) {
        const uRes = await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(studentUUID)}`, userPatch, 'return=minimal');
        if (!sbWriteOrFail(res, uRes, 'PUT /api/students user', "O'quvchi profilini saqlab bo'lmadi")) {
          return true;
        }
      }

      const enrPatch: Record<string, any> = {};
      if (body.isXavfFlagged !== undefined || body.flagged !== undefined) {
        enrPatch.is_xavf_flagged = boolVal(body.isXavfFlagged ?? body.flagged, false);
      }
      if (body.isNazoratFlagged !== undefined || body.warned !== undefined) {
        enrPatch.is_nazorat_flagged = boolVal(body.isNazoratFlagged ?? body.warned, false);
      }
      if (body.rating !== undefined) enrPatch.rolling_rating_pct = numVal(body.rating, 0);
      if (body.weakTopic !== undefined || body.weak !== undefined) {
        enrPatch.main_weak_topic = strVal(body.weakTopic ?? body.weak);
      }
      if (body.remainingPaidLessons !== undefined) {
        enrPatch.remaining_paid_lessons = Math.max(0, Math.round(numVal(body.remainingPaidLessons, 0)));
      }
      if (body.paidUntil !== undefined) enrPatch.paid_until_date = strVal(body.paidUntil);
      if (body.pay !== undefined || body.finance !== undefined) {
        const payVal = strVal(body.pay ?? body.finance);
        enrPatch.payment_status = payVal === 'paid' ? 'paid' : 'overdue_locked';
      }
      if (body.isTrial !== undefined) {
        enrPatch.status_tag = boolVal(body.isTrial, false) ? 'new_trial' : 'active';
      }
      if (strVal(body.statusTag)) {
        enrPatch.status_tag = strVal(body.statusTag) === 'trial_period' ? 'new_trial' : strVal(body.statusTag);
      }
      if (Object.keys(enrPatch).length > 0) {
        const eRes = await sbRest(
          'PATCH',
          `group_enrollments?student_id=eq.${encodeURIComponent(studentUUID)}`,
          enrPatch,
          'return=minimal'
        );
        if (!sbWriteOrFail(res, eRes, 'PUT /api/students enrollment', "O'quvchi ma'lumotlarini saqlab bo'lmadi")) {
          return true;
        }
      }
      await respondFreshState(res, teacherUUID, { message: "O'quvchi ma'lumotlari saqlandi" });
      return true;
    }
  }

  // 13. POST /api/students/:id/restore
  const stuRestoreMatch = pathname.match(/^\/api\/students\/([^/]+)\/restore$/);
  if (method === 'POST' && stuRestoreMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuRestoreMatch[1]), teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const restRes = await sbRest(
      'PATCH',
      `group_enrollments?student_id=eq.${encodeURIComponent(resolved.studentUUID)}`,
      { status_tag: 'active', lost_reason: '' },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, restRes, 'POST /api/students/restore', "O'quvchini guruhga tiklab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "O'quvchi guruhga tiklandi" });
    return true;
  }

  // 14. PUT /api/students/:id/flags
  const stuFlagsMatch = pathname.match(/^\/api\/students\/([^/]+)\/flags$/);
  if ((method === 'PUT' || method === 'PATCH') && stuFlagsMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuFlagsMatch[1]), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const cur = resolved.enrollment;
    let nextXavf = boolVal(cur.is_xavf_flagged, false);
    let nextNazorat = boolVal(cur.is_nazorat_flagged, false);
    const flagType = strVal(body.flagType);
    if (flagType === 'xavf') nextXavf = !nextXavf;
    else if (flagType === 'nazorat') nextNazorat = !nextNazorat;
    else {
      if (body.isXavfFlagged !== undefined || body.flagged !== undefined) {
        nextXavf = boolVal(body.isXavfFlagged ?? body.flagged, nextXavf);
      }
      if (body.isNazoratFlagged !== undefined || body.warned !== undefined) {
        nextNazorat = boolVal(body.isNazoratFlagged ?? body.warned, nextNazorat);
      }
    }
    const rating = numVal(cur.rolling_rating_pct, 0);
    let nextTag = 'active';
    if (nextXavf) nextTag = 'risk_group';
    else if (rating > 0 && rating < 60) nextTag = 'red_list';
    else if (rating >= 80) nextTag = 'excellent';

    const patch: Record<string, any> = {
      is_xavf_flagged: nextXavf,
      is_nazorat_flagged: nextNazorat,
      status_tag: nextTag,
    };
    if (body.reason !== undefined) patch.lost_reason = strVal(body.reason);
    const flagRes = await sbRest(
      'PATCH',
      `group_enrollments?student_id=eq.${encodeURIComponent(resolved.studentUUID)}`,
      patch,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, flagRes, 'PUT /api/students/flags', "O'quvchi holatini yangilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "O'quvchi holati yangilandi" });
    return true;
  }

  // 15. PUT /api/students/:id/attendance
  const stuAttMatch = pathname.match(/^\/api\/students\/([^/]+)\/attendance$/);
  if ((method === 'PUT' || method === 'PATCH') && stuAttMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuAttMatch[1]), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID, enrollment } = resolved;
    const groupUUID = strVal(enrollment.group_id);
    const targetAtt = normalizeAttendanceForDB(firstNonEmpty(body.att, body.attendance, 'present'));
    const reason = strVal(body.reason ?? body.attendanceReason ?? body.attendance_reason);
    const confirmOverride = boolVal(body.confirmOverride ?? body.confirmedOverride, false);
    const requestedLessonDate = strVal(body.lessonDate || body.lesson_date || body.date).slice(0, 10);
    const schedID = await ensureTodaySchedule(groupUUID, requestedLessonDate);
    if (!schedID) {
      res.status(500).json({ ok: false, error: "Bugungi dars jadvalini yaratib bo'lmadi" });
      return true;
    }

    const existing = await sbOptionalGet(
      `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedID)}&student_id=eq.${encodeURIComponent(studentUUID)}&select=*&limit=1`
    );
    const nowIso = new Date().toISOString();

    if (existing.length > 0) {
      const cur = existing[0];
      const curCount = numVal(cur.attendance_change_count, 1);
      const statusChanged = strVal(cur.attendance) !== targetAtt;
      if (statusChanged && curCount >= 1 && !confirmOverride) {
        const curUi = normalizeAttendanceForUI(strVal(cur.attendance));
        const reqUi = normalizeAttendanceForUI(targetAtt);
        res.status(409).json({
          ok: false,
          requiresConfirmation: true,
          requiresOverrideConfirmation: true,
          currentAtt: curUi,
          requestedAtt: reqUi,
          changeCount: curCount,
          message: `Davomat avval "${curUi}" sifatida belgilangan. "${reqUi}" holatiga o'zgartirishni tasdiqlaysizmi?`,
          error: `Davomat avval "${curUi}" sifatida belgilangan. O'zgartirishni tasdiqlang.`,
        });
        return true;
      }
      const patch: Record<string, any> = {
        attendance: targetAtt,
        attendance_change_count: statusChanged ? curCount + 1 : curCount,
        last_override_confirmed: confirmOverride || boolVal(cur.last_override_confirmed, false),
        marked_by_teacher_id: teacherUUID,
        marked_at: nowIso,
      };
      if (reason || body.reason !== undefined) patch.attendance_reason = reason;
      const attPatch = await sbRest(
        'PATCH',
        `lesson_student_records?record_id=eq.${encodeURIComponent(strVal(cur.record_id))}`,
        patch,
        'return=minimal'
      );
      if (!sbWriteOrFail(res, attPatch, 'PATCH /api/students/attendance', "Davomatni yangilab bo'lmadi")) {
        return true;
      }
    } else {
      const attIns = await sbRest(
        'POST',
        'lesson_student_records',
        {
          schedule_id: schedID,
          group_id: groupUUID,
          student_id: studentUUID,
          attendance: targetAtt,
          attendance_reason: reason,
          attendance_change_count: 1,
          last_override_confirmed: confirmOverride,
          marked_by_teacher_id: teacherUUID,
          marked_at: nowIso,
        },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, attIns, 'POST /api/students/attendance', "Davomatni saqlab bo'lmadi")) {
        return true;
      }
    }

    void emitParentAttendanceNotification({
      studentId: studentUUID,
      groupId: groupUUID,
      attendance: targetAtt,
      teacherNote: reason,
    }).catch(() => {});

    const eventType =
      targetAtt === 'absent'
        ? 'absent'
        : targetAtt === 'late'
          ? 'late'
          : targetAtt === 'excused_support'
            ? 'excused'
            : 'entered';
    sbRest(
      'POST',
      'student_attendance_events',
      {
        student_id: studentUUID,
        group_id: groupUUID,
        schedule_id: schedID,
        event_type: eventType,
        event_at: nowIso,
        source: 'teacher',
        recorded_by_user_id: teacherUUID,
        note: nullIfEmpty(reason),
      },
      'return=minimal'
    ).catch(() => {});

    const unmarked = await computeGroupUnmarkedAttendance(groupUUID);
    await respondFreshState(res, teacherUUID, { unmarked, message: 'Davomat saqlandi' });
    return true;
  }

  // 16. PUT /api/students/:id/grade or /activity
  const stuGradeMatch = pathname.match(/^\/api\/students\/([^/]+)\/(grade|activity)$/);
  if ((method === 'PUT' || method === 'PATCH') && stuGradeMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuGradeMatch[1]), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID, enrollment } = resolved;
    const groupUUID = strVal(enrollment.group_id);
    const grade = Math.min(5, Math.max(1, Math.round(numVal(body.grade ?? body.act ?? body.score, 5))));
    const schedID = await ensureTodaySchedule(groupUUID);
    if (!schedID) {
      res.status(500).json({ ok: false, error: "Dars jadvalini yaratib bo'lmadi" });
      return true;
    }

    const existing = await sbOptionalGet(
      `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedID)}&student_id=eq.${encodeURIComponent(studentUUID)}&select=*&limit=1`
    );
    const nowIso = new Date().toISOString();
    if (existing.length > 0) {
      const curCoins = numVal(existing[0].teacher_bonus_coins, 0);
      const patch: Record<string, any> = {
        activity_grade_1_5: grade,
        marked_by_teacher_id: teacherUUID,
        marked_at: nowIso,
      };
      if (grade === 5) patch.teacher_bonus_coins = curCoins + 5;
      const gRes = await sbRest(
        'PATCH',
        `lesson_student_records?record_id=eq.${encodeURIComponent(strVal(existing[0].record_id))}`,
        patch,
        'return=minimal'
      );
      if (!sbWriteOrFail(res, gRes, 'PATCH /api/students/grade', "Bahoni saqlab bo'lmadi")) {
        return true;
      }
    } else {
      const gIns = await sbRest(
        'POST',
        'lesson_student_records',
        {
          schedule_id: schedID,
          group_id: groupUUID,
          student_id: studentUUID,
          attendance: 'present',
          activity_grade_1_5: grade,
          teacher_bonus_coins: grade === 5 ? 5 : 0,
          marked_by_teacher_id: teacherUUID,
          marked_at: nowIso,
        },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, gIns, 'POST /api/students/grade', "Bahoni saqlab bo'lmadi")) {
        return true;
      }
    }
    sbRest(
      'POST',
      'student_grade_history',
      {
        student_id: studentUUID,
        group_id: groupUUID,
        recorded_by_user_id: teacherUUID,
        grade_kind: 'lesson_activity',
        grade_1_5: grade,
        score_pct: grade * 20,
        source_table: 'lesson_student_records',
        recorded_at: nowIso,
      },
      'return=minimal'
    ).catch(() => {});

    await respondFreshState(res, teacherUUID, { message: `Baho (${grade}) saqlandi` });
    return true;
  }

  // 17. PUT /api/students/:id/scores
  const stuScoresMatch = pathname.match(/^\/api\/students\/([^/]+)\/scores$/);
  if ((method === 'PUT' || method === 'PATCH') && stuScoresMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuScoresMatch[1]), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID, enrollment } = resolved;
    const groupUUID = strVal(enrollment.group_id);
    const schedID = await ensureTodaySchedule(groupUUID);
    const nowIso = new Date().toISOString();

    if (body.hwPct !== undefined && schedID) {
      const hwVal = numVal(body.hwPct, 0);
      const existing = await sbOptionalGet(
        `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedID)}&student_id=eq.${encodeURIComponent(studentUUID)}&select=record_id&limit=1`
      );
      const hwRes =
        existing.length > 0
          ? await sbRest(
              'PATCH',
              `lesson_student_records?record_id=eq.${encodeURIComponent(strVal(existing[0].record_id))}`,
              { ai_homework_score_pct: hwVal, daily_composite_circle_score: hwVal },
              'return=minimal'
            )
          : await sbRest(
              'POST',
              'lesson_student_records',
              {
                schedule_id: schedID,
                group_id: groupUUID,
                student_id: studentUUID,
                attendance: 'present',
                ai_homework_score_pct: hwVal,
                daily_composite_circle_score: hwVal,
                marked_by_teacher_id: teacherUUID,
                marked_at: nowIso,
              },
              'return=minimal'
            );
      if (!sbWriteOrFail(res, hwRes, 'PUT /api/students/scores hw', "Uyga vazifa ballini saqlab bo'lmadi")) {
        return true;
      }
    }

    const insertExam = (examType: string, score: number) =>
      sbRest(
        'POST',
        'exams_and_quizzes',
        { group_id: groupUUID, student_id: studentUUID, exam_type: examType, score_pct: score, taken_at: nowIso },
        'return=minimal'
      );

    if (body.lastQuizScore !== undefined) {
      const qRes = await insertExam('weekly_quiz', numVal(body.lastQuizScore, 0));
      if (!sbWriteOrFail(res, qRes, 'POST exams weekly_quiz', "Quiz ballini saqlab bo'lmadi")) return true;
    }
    if (body.mockExamScore !== undefined) {
      const mRes = await insertExam('mock_exam', numVal(body.mockExamScore, 0));
      if (!sbWriteOrFail(res, mRes, 'POST exams mock_exam', "Mock imtihon ballini saqlab bo'lmadi")) return true;
    }
    if (body.mainExamScore !== undefined) {
      const eRes = await insertExam('unit_end_main_exam', numVal(body.mainExamScore, 0));
      if (!sbWriteOrFail(res, eRes, 'POST exams main_exam', "Asosiy imtihon ballini saqlab bo'lmadi")) return true;
    }
    if (body.rating !== undefined) {
      const rRes = await sbRest(
        'PATCH',
        `group_enrollments?student_id=eq.${encodeURIComponent(studentUUID)}`,
        { rolling_rating_pct: numVal(body.rating, 0) },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, rRes, 'PATCH group_enrollments rating', "O'quvchi reytingini saqlab bo'lmadi")) {
        return true;
      }
    }

    await respondFreshState(res, teacherUUID, { message: 'Natijalar saqlandi' });
    return true;
  }

  // 18. POST /api/students/:id/coins
  const stuCoinsMatch = pathname.match(/^\/api\/students\/([^/]+)\/coins$/);
  if (method === 'POST' && stuCoinsMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuCoinsMatch[1]), teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID, enrollment } = resolved;
    const delta = Math.round(numVal(body.delta ?? body.amount, 0));
    const uRows = await sbOptionalGet(
      `users?user_id=eq.${encodeURIComponent(studentUUID)}&select=total_coins&limit=1`
    );
    if (uRows.length === 0) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const ledger: Record<string, any> = {
      ledger_id: crypto.randomUUID(),
      student_id: studentUUID,
      awarded_by_teacher_id: teacherUUID,
      delta_coins: delta,
      reason_text: firstNonEmpty(body.reason, 'Darsdagi faollik bonusi'),
    };
    if (enrollment?.group_id) ledger.group_id = strVal(enrollment.group_id);
    // Check teacher monthly coin allocation when awarding positive coins
    const currentMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
    if (delta > 0 && (userRole === 'main_teacher' || userRole === 'support_teacher')) {
      try {
        const [ovRows, spentRows] = await Promise.all([
          sbOptionalGet(`teacher_coin_allocations?budget_month=eq.${encodeURIComponent(currentMonth)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}&is_manual_override=eq.true&select=allocated_coins&limit=1`),
          sbOptionalGet(`student_coin_ledger?budget_month=eq.${encodeURIComponent(currentMonth)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}&select=delta_coins`),
        ]);
        const spent = spentRows.reduce((s, r) => s + Math.max(0, numVal(r.delta_coins, 0)), 0);
        const cap = ovRows[0] ? numVal(ovRows[0].allocated_coins, 0) : null;
        if (cap !== null && spent + delta > cap) {
          res.status(400).json({
            ok: false,
            error: `Oylik tanga limitingiz yetarli emas (qoldiq: ${Math.max(0, cap - spent)} tanga). Reception bilan bog'laning.`,
          });
          return true;
        }
      } catch {
        // non-blocking if allocation table absent
      }
    }
    const nextTotal = Math.max(0, numVal(uRows[0].total_coins, 0) + delta);
    const coinRes = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(studentUUID)}`,
      { total_coins: nextTotal, updated_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, coinRes, 'POST /api/students/coins', "Coinlarni saqlab bo'lmadi")) {
      return true;
    }
    await sbRest('POST', 'coins_ledger', ledger, 'return=minimal').catch(() => {});
    await sbRest(
      'POST',
      'student_coin_ledger',
      {
        id: crypto.randomUUID(),
        student_id: studentUUID,
        teacher_id: teacherUUID,
        group_id: enrollment?.group_id ? strVal(enrollment.group_id) : null,
        budget_month: currentMonth,
        delta_coins: delta,
        reason: firstNonEmpty(body.reason, 'Darsdagi faollik bonusi'),
      },
      'return=minimal'
    ).catch(() => {});

    await respondFreshState(res, teacherUUID, { totalCoins: nextTotal, message: 'Coinlar yangilandi' });
    return true;
  }

  // 19. PUT /api/students/:id/contact
  const stuContactMatch = pathname.match(/^\/api\/students\/([^/]+)\/contact$/);
  if ((method === 'PUT' || method === 'PATCH') && stuContactMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuContactMatch[1]), teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID } = resolved;
    const uPatch: Record<string, any> = {};
    if (strVal(body.name)) uPatch.full_name = strVal(body.name);
    if (strVal(body.phone)) uPatch.phone = strVal(body.phone);
    if (Object.keys(uPatch).length > 0) {
      const uRes = await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(studentUUID)}`, uPatch, 'return=minimal');
      if (!sbWriteOrFail(res, uRes, 'PUT /api/students/contact user', "O'quvchi telefonini saqlab bo'lmadi")) {
        return true;
      }
    }

    const curContacts = await sbOptionalGet(
      `student_parent_contacts?student_id=eq.${encodeURIComponent(studentUUID)}&select=*&limit=1`
    );
    const cur = curContacts[0] || {};
    const pick = (k1: string, k2: string, dbKey: string) => {
      if (body[k1] !== undefined) return strVal(body[k1]);
      if (k2 && body[k2] !== undefined) return strVal(body[k2]);
      return strVal(cur[dbKey]);
    };

    const contactRes = await upsertStudentParentContactSafe(studentUUID, {
      father_name: nullIfEmpty(pick('fatherName', 'parentName', 'father_name')),
      father_phone: nullIfEmpty(pick('fatherPhone', 'parentPhone', 'father_phone')),
      mother_name: nullIfEmpty(pick('motherName', '', 'mother_name')),
      mother_phone: nullIfEmpty(pick('motherPhone', '', 'mother_phone')),
      primary_parent_relation: firstNonEmpty(pick('primaryParentRelation', '', 'primary_parent_relation'), 'father'),
      parent_telegram: nullIfEmpty(pick('parentTelegram', 'parentTg', 'parent_telegram')),
      updated_at: new Date().toISOString(),
    });
    if (!sbWriteOrFail(res, contactRes, 'PUT /api/students/contact parent', "Ota-ona aloqa ma'lumotlarini saqlab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "Aloqa ma'lumotlari saqlandi" });
    return true;
  }

  // 20. POST /api/students/:id/payment
  const stuPayMatch = pathname.match(/^\/api\/students\/([^/]+)\/payment$/);
  if (method === 'POST' && stuPayMatch) {
    const resolved = await resolveStudentScoped(decodeURIComponent(stuPayMatch[1]), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const { studentUUID, enrollment: enr } = resolved;
    const groupUUID = strVal(enr.group_id);
    const grps = await sbOptionalGet(
      `groups?group_id=eq.${encodeURIComponent(groupUUID)}&select=monthly_price_som,schedule_type,main_teacher_id,teacher_share_pct,branch_id&limit=1`
    );
    const grp = grps[0] || {};
    const quota =
      numVal(enr.monthly_lessons_quota, 0) > 0
        ? numVal(enr.monthly_lessons_quota, 12)
        : strVal(grp.schedule_type) === 'daily_1h'
          ? 20
          : 12;
    const nextRem = Math.round(numVal(body.remainingPaidLessons, quota));
    const expectedAmount = numVal(body.expectedAmount, numVal(grp.monthly_price_som, 500000));
    const amount = numVal(body.amount, expectedAmount);
    let discountPct = numVal(body.discountPct, 0);
    if (discountPct <= 0 && expectedAmount > 0 && amount < expectedAmount) {
      discountPct = Math.round(((expectedAmount - amount) / expectedAmount) * 100);
    }
    const todayIso = getTashkentTimeMeta().tashkentDateIso;
    const rawBillingMonth = firstNonEmpty(body.billingMonth, todayIso.slice(0, 7));
    const billingMonthYm = /^\d{4}-\d{2}/.test(rawBillingMonth) ? rawBillingMonth.slice(0, 7) : todayIso.slice(0, 7);
    const billingMonthDate = `${billingMonthYm}-01`;
    const monthsCovered = Math.max(1, Math.min(24, Number(body.monthsCovered || 1) || 1));
    const prevDueStr = strVal(enr.paid_until_date).slice(0, 10);
    const baseMs = Math.max(
      Date.now(),
      /^\d{4}-\d{2}-\d{2}$/.test(prevDueStr) ? Date.parse(`${prevDueStr}T00:00:00Z`) || 0 : 0
    );
    const paidUntil = firstNonEmpty(
      body.paidUntil,
      new Date(baseMs + monthsCovered * 30 * 24 * 3600 * 1000).toISOString().slice(0, 10)
    );
    const groupTeacherUUID = firstNonEmpty(grp.main_teacher_id, teacherUUID);
    const enrollmentId = strVal(enr.enrollment_id);
    if (!enrollmentId) {
      res.status(400).json({ ok: false, error: "O'quvchining guruhga yozilish yozuvi topilmadi" });
      return true;
    }

    // Step 1 (Atomic-safe): write tuition payment ledger FIRST before mutating enrollment debt!
    const payBody: Record<string, any> = {
      payment_id: crypto.randomUUID(),
      student_id: studentUUID,
      group_id: groupUUID,
      enrollment_id: enrollmentId,
      teacher_id: groupTeacherUUID,
      billing_month: billingMonthDate,
      expected_amount_som: Math.round(expectedAmount),
      discount_pct: discountPct,
      paid_amount_som: Math.round(amount),
      payment_method: firstNonEmpty(body.method, 'cash'),
      payment_status: 'paid',
      coverage_start_date: todayIso,
      coverage_end_date: paidUntil,
      receipt_note: firstNonEmpty(body.note, "Oylik to'lov"),
      recorded_by_user_id: teacherUUID,
      recorded_by_role: userRole || 'main_teacher',
      paid_at: new Date().toISOString(),
    };
    if (strVal(grp.branch_id)) payBody.branch_id = strVal(grp.branch_id);

    const payRes = await sbRest('POST', 'student_tuition_payments', payBody, 'return=minimal');
    if (!payRes.ok && !isMissingTableErr(payRes.errorText)) {
      sbWriteOrFail(res, payRes, 'POST /api/students/payment ledger', "To'lov chekini bazaga yozib bo'lmadi");
      return true;
    }

    // Step 2: update ONLY the specific enrollment (never wipe other groups!)
    const prevDebt = Math.max(0, numVal(enr.debt_amount_som, 0));
    const effectiveCovered = Math.round(amount);
    const nextDebt = prevDebt > 0 ? Math.max(0, prevDebt - effectiveCovered) : 0;
    const enrPayRes = await sbRest(
      'PATCH',
      `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}`,
      {
        payment_status: nextDebt > 0 ? 'overdue_locked' : 'paid',
        paid_until_date: paidUntil,
        last_payment_date: todayIso,
        remaining_paid_lessons: nextRem,
        monthly_lessons_quota: quota,
        debt_amount_som: nextDebt,
      },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, enrPayRes, 'POST /api/students/payment enrollment', "To'lov holatini saqlab bo'lmadi")) {
      return true;
    }

    if (payRes.ok || isMissingTableErr(payRes.errorText)) {
      let sharePct = numVal(grp.teacher_share_pct, 0);
      if (sharePct <= 0) {
        const tRows = await sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(groupTeacherUUID)}&select=base_salary_share_pct&limit=1`
        );
        sharePct = numVal(tRows[0]?.base_salary_share_pct, 0);
      }
      const monthPayments = await sbOptionalGet(
        `student_tuition_payments?group_id=eq.${encodeURIComponent(groupUUID)}&billing_month=eq.${encodeURIComponent(billingMonthDate)}&select=paid_amount_som,payment_status`
      );
      let gross = 0;
      let refunded = 0;
      let payCount = 0;
      for (const mp of monthPayments) {
        const amt = numVal(mp.paid_amount_som, 0);
        if (strVal(mp.payment_status) === 'refunded') refunded += amt;
        else {
          gross += amt;
          payCount++;
        }
      }
      const teacherAmt = computeTeacherPayoutAmount(gross, refunded, sharePct);
      const existingPayout = await sbOptionalGet(
        `teacher_monthly_payouts?teacher_id=eq.${encodeURIComponent(groupTeacherUUID)}&group_id=eq.${encodeURIComponent(groupUUID)}&billing_month=eq.${encodeURIComponent(billingMonthDate)}&select=payout_id&limit=1`
      );
      const payoutPayload: Record<string, any> = {
        teacher_id: groupTeacherUUID,
        group_id: groupUUID,
        billing_month: billingMonthDate,
        applied_share_pct: sharePct,
        gross_collected_som: Math.round(gross),
        refunded_som: Math.round(refunded),
        payments_count: payCount,
        teacher_amount_som: teacherAmt,
        updated_at: new Date().toISOString(),
      };
      if (strVal(grp.branch_id)) payoutPayload.branch_id = strVal(grp.branch_id);
      if (existingPayout.length > 0) {
        await sbRest(
          'PATCH',
          `teacher_monthly_payouts?payout_id=eq.${encodeURIComponent(strVal(existingPayout[0].payout_id))}`,
          payoutPayload,
          'return=minimal'
        );
      } else {
        payoutPayload.status = 'draft';
        await sbRest('POST', 'teacher_monthly_payouts', payoutPayload, 'return=minimal');
      }
    }

    await respondFreshState(res, teacherUUID, { message: "To'lov muvaffaqiyatli qabul qilindi" });
    return true;
  }

  // 21. Reception alerts (POST & PUT status)
  if (method === 'POST' && pathname === '/api/reception-alerts') {
    if (boolVal(body.batchAllDebtors, false)) {
      const myGroups = await sbOptionalGet(
        `groups?main_teacher_id=eq.${encodeURIComponent(teacherUUID)}&select=group_id`
      );
      const gidList = myGroups.map((g) => strVal(g.group_id)).filter(Boolean);
      const filter =
        !isCenterWideRole(userRole) && gidList.length > 0
          ? `group_enrollments?payment_status=eq.overdue_locked&group_id=in.(${gidList.map(encodeURIComponent).join(',')})&select=student_id,group_id`
          : 'group_enrollments?payment_status=eq.overdue_locked&select=student_id,group_id';
      const debtors = await sbOptionalGet(filter);
      const results = await Promise.all(
        debtors.map((d) =>
          sbRest(
            'POST',
            'support_and_reception_tickets',
            {
              ticket_type: 'debtor_notification',
              student_id: strVal(d.student_id),
              group_id: strVal(d.group_id),
              from_main_teacher_id: teacherUUID,
              from_room: 'Dars xonasi',
              target_support_room: 'Reception Gate',
              weak_topic_title: "To'lov muddati o'tgan — Reception turniketida ogohlantirilsin",
              status: 'pending_reception',
            },
            'return=minimal'
          )
        )
      );
      const failed = results.find((r) => !r.ok);
      if (failed && !sbWriteOrFail(res, failed, 'POST /api/reception-alerts batch', "Qarzdorlar ro'yxatini Receptionga yuborib bo'lmadi")) {
        return true;
      }
      await respondFreshState(res, teacherUUID, { message: 'Barcha qarzdorlar Receptionga yuborildi' });
      return true;
    }

    const rawStu = firstNonEmpty(body.studentId, body.alert?.studentId);
    const resolved = await resolveStudentScoped(rawStu, teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const alertRes = await sbRest(
      'POST',
      'support_and_reception_tickets',
      {
        ticket_type: 'debtor_notification',
        student_id: resolved.studentUUID,
        group_id: strVal(resolved.enrollment.group_id),
        from_main_teacher_id: teacherUUID,
        from_room: 'Dars xonasi',
        target_support_room: 'Reception Gate',
        weak_topic_title: firstNonEmpty(
          body.reason,
          "To'lov muddati o'tgan — Reception turniketida ogohlantirilsin"
        ),
        status: 'pending_reception',
      },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, alertRes, 'POST /api/reception-alerts', "Receptionga ogohlantirish yuborib bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: 'Receptionga ogohlantirish yuborildi' });
    return true;
  }

  // 22. Support dispatch / queue (POST & PUT/PATCH status)
  if (method === 'POST' && (pathname === '/api/support-dispatch' || pathname === '/api/support-queue')) {
    const resolved = await resolveStudentScoped(strVal(body.studentId), teacherUUID, userRole);
    if (!resolved || !resolved.enrollment) {
      res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      return true;
    }
    const dispatchType = strVal(body.dispatchType);
    const triggerType = strVal(body.triggerType);
    const tkType =
      dispatchType === 'immediate' || triggerType === 'xavf'
        ? 'send_to_support_now'
        : dispatchType === 'ai_auto'
          ? 'ai_auto_support_booking'
          : 'after_class_support_booking';
    const supUsers = await sbOptionalGet('users?role=eq.support_teacher&select=user_id&limit=1');
    const payload: Record<string, any> = {
      ticket_type: tkType,
      student_id: resolved.studentUUID,
      group_id: strVal(resolved.enrollment.group_id),
      from_main_teacher_id: teacherUUID,
      from_room: firstNonEmpty(body.fromRoom, '1-xona'),
      target_support_room: firstNonEmpty(body.targetRoom, 'Support xona'),
      weak_topic_title: firstNonEmpty(
        body.weakTopic,
        body.reason,
        resolved.enrollment.main_weak_topic,
        'Grammatika'
      ),
      status: 'pending_reception',
    };
    if (supUsers.length > 0) payload.assigned_support_teacher_id = strVal(supUsers[0].user_id);
    const supRes = await sbRest('POST', 'support_and_reception_tickets', payload, 'return=minimal');
    if (!sbWriteOrFail(res, supRes, 'POST /api/support-dispatch', "Support xonasiga so'rov yuborib bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "Support xonasiga so'rov yuborildi" });
    return true;
  }

  const ticketStatusMatch = pathname.match(
    /^\/api\/(?:reception-alerts|support-dispatch|support-queue)\/([^/]+)(?:\/status)?$/
  );
  if ((method === 'PUT' || method === 'PATCH') && ticketStatusMatch) {
    const ticketId = decodeURIComponent(ticketStatusMatch[1]);
    const stLow = strVal(body.status).toLowerCase();
    let dbStatus = 'dispatched_to_corridor';
    if (['resolved', 'completed', 'resolved_mastered'].includes(stLow)) dbStatus = 'resolved_mastered';
    else if (stLow === 'unresolved_retake') dbStatus = 'unresolved_retake';
    else if (['checked_in', 'checked_in_support_room'].includes(stLow)) dbStatus = 'checked_in_support_room';
    else if (['pending', 'pending_reception'].includes(stLow)) dbStatus = 'pending_reception';
    const patch: Record<string, any> = { status: dbStatus };
    if (dbStatus === 'resolved_mastered' || dbStatus === 'unresolved_retake') {
      patch.resolved_at = new Date().toISOString();
    }
    const stRes = await sbRest(
      'PATCH',
      `support_and_reception_tickets?ticket_id=eq.${encodeURIComponent(ticketId)}`,
      patch,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, stRes, 'PUT /api/support-dispatch/status', "So'rov holatini yangilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: 'Holat yangilandi' });
    return true;
  }

  return false;
}
