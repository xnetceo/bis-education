/**
 * Auto-Homework Generator for Attached Coursebooks & Unit Advances.
 *
 * Whenever a teacher attaches a catalog/library book to a group OR finishes a lesson
 * and advances to the next Unit, this service idempotently ensures a real assignment
 * row exists in `homework_assignments` built from `book_unit_kits` / `catalog_book_units`
 * / `CATALOG_BOOKS` and linked to every active student in that group.
 */
import crypto from 'node:crypto';
import { getCatalogBookBySlug } from '../shared/catalogBooksData.ts';
import {
  buildSupabaseAuthHeaders,
  getTashkentTimeMeta,
  isMissingColumnErr,
  isUUID,
  strVal,
} from './supabaseFallbackHelpers.ts';

export interface AutoHomeworkParams {
  teacherId: string;
  groupId: string; // group_code or UUID
  groupUuid?: string;
  bookId?: string;
  bookSlug?: string;
  bookTitle?: string;
  unitNumber: number;
  unitTitle?: string;
  homeworkText?: string;
  firstLessonDateIso?: string;
  unitKit?: {
    unitTitle?: string;
    workbookExercises?: Array<{
      id?: string;
      type?: string;
      prompt?: string;
      options?: string[];
      answer?: string;
      page?: number;
    }>;
    homeworkTasks?: Array<{
      title?: string;
      description?: string;
      page?: number;
    }>;
  } | null;
}

export interface AutoHomeworkResult {
  ok: boolean;
  created: boolean;
  reused: boolean;
  assignmentId?: string;
  title?: string;
  assignedStudentCount: number;
  questionsCount: number;
}

async function sbReq(
  cfg: { url: string; serviceKey: string },
  method: string,
  relPath: string,
  body?: unknown,
  prefer?: string
): Promise<{ ok: boolean; status: number; data: any; errText: string }> {
  if (!cfg.url || !cfg.serviceKey) {
    return { ok: false, status: 503, data: null, errText: 'Supabase not configured' };
  }
  const headers: Record<string, string> = {
    ...buildSupabaseAuthHeaders(cfg.serviceKey),
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  try {
    const resp = await fetch(`${cfg.url}/rest/v1/${relPath.replace(/^\/+/, '')}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: resp.ok, status: resp.status, data, errText: resp.ok ? '' : text };
  } catch (err: any) {
    return { ok: false, status: 0, data: null, errText: String(err?.message || err) };
  }
}

function buildAutoQuestions(params: AutoHomeworkParams): Array<Record<string, any>> {
  const questions: Array<Record<string, any>> = [];
  const kit = params.unitKit;

  if (kit && Array.isArray(kit.workbookExercises) && kit.workbookExercises.length > 0) {
    kit.workbookExercises.slice(0, 12).forEach((ex, idx) => {
      const prompt = strVal(ex.prompt);
      if (!prompt) return;
      questions.push({
        id: ex.id || `kit-ex-${params.unitNumber}-${idx + 1}`,
        type: ex.type || (Array.isArray(ex.options) && ex.options.length > 0 ? 'mcq' : 'fill_blank'),
        prompt,
        options: Array.isArray(ex.options) ? ex.options : undefined,
        answer: strVal(ex.answer),
        page: Number(ex.page) || undefined,
      });
    });
  }

  if (questions.length === 0 && kit && Array.isArray(kit.homeworkTasks) && kit.homeworkTasks.length > 0) {
    kit.homeworkTasks.slice(0, 8).forEach((task, idx) => {
      const prompt = [strVal(task.title), strVal(task.description)].filter(Boolean).join(': ');
      if (!prompt) return;
      questions.push({
        id: `kit-hw-${params.unitNumber}-${idx + 1}`,
        type: 'short_answer',
        prompt,
        page: Number(task.page) || undefined,
      });
    });
  }

  if (questions.length === 0) {
    const unitNum = Math.max(1, Number(params.unitNumber) || 1);
    const catalogBook = params.bookSlug ? getCatalogBookBySlug(params.bookSlug) : null;
    const catalogUnit = catalogBook?.units?.find((u) => Number(u.unitNumber) === unitNum) || null;
    const bookLabel = strVal(params.bookTitle || catalogBook?.title || 'Darslik');
    const topicLabel = strVal(params.unitTitle || catalogUnit?.title || `Unit ${unitNum}`);
    const pageLabel =
      catalogUnit?.pageStart && catalogUnit?.pageEnd
        ? `${catalogUnit.pageStart}–${catalogUnit.pageEnd}-bet`
        : catalogUnit?.pageStart
          ? `${catalogUnit.pageStart}-bet`
          : '';
    const subUnits = Array.isArray(catalogUnit?.subUnits) ? catalogUnit.subUnits : [];

    if (subUnits.length > 0) {
      subUnits.slice(0, 6).forEach((su, idx) => {
        const pSpan =
          su.wbPageStart && su.wbPageEnd
            ? `WB ${su.wbPageStart}–${su.wbPageEnd}-bet`
            : su.pageStart && su.pageEnd
              ? `${su.pageStart}–${su.pageEnd}-bet`
              : pageLabel;
        questions.push({
          id: `auto-u${unitNum}-su${idx + 1}`,
          type: 'short_answer',
          prompt: `${bookLabel} — Unit ${unitNum} (${su.code}: ${su.title})${pSpan ? ` [${pSpan}]` : ''}. ${su.exercisesNote || "Mashqlarni daftar va platformada bajaring."}`,
          source_page: Number(su.wbPageStart || su.pageStart || catalogUnit?.pageStart) || undefined,
          explanation_uz: `${topicLabel} bo'yicha asosiy mashq`,
        });
      });
    } else {
      const hwNote = strVal(params.homeworkText || catalogUnit?.homeworkText || (catalogUnit as any)?.homeworkHint);
      questions.push(
        {
          id: `auto-u${unitNum}-grammar`,
          type: 'short_answer',
          prompt: `${bookLabel} — Unit ${unitNum} (${topicLabel})${pageLabel ? ` [${pageLabel}]` : ''}: ${hwNote || "Mavzudagi asosiy grammatika mashqlarini yozma bajaring."}`,
          source_page: Number(catalogUnit?.pageStart) || undefined,
          explanation_uz: `${topicLabel} mavzusini mustahkamlash`,
        },
        {
          id: `auto-u${unitNum}-vocab`,
          type: 'short_answer',
          prompt: `Unit ${unitNum} (${topicLabel}) yangi so'z va iboralaridan 5 ta mustaqil gap tuzing.`,
          source_page: Number(catalogUnit?.pageEnd || catalogUnit?.pageStart) || undefined,
          explanation_uz: "Yangi lug'atni amalda qo'llash",
        }
      );
    }
  }

  return questions;
}

export async function ensureAutoHomeworkForGroupUnit(
  cfg: { url: string; serviceKey: string },
  params: AutoHomeworkParams
): Promise<AutoHomeworkResult> {
  const teacherId = strVal(params.teacherId);
  const groupId = strVal(params.groupId);
  const unitNumber = Math.max(1, Math.min(60, Math.round(Number(params.unitNumber) || 1)));

  if (!teacherId || !groupId) {
    return { ok: false, created: false, reused: false, assignedStudentCount: 0, questionsCount: 0 };
  }

  // Resolve group UUID & active student enrollments
  let resolvedGroupUuid = strVal(params.groupUuid);
  let resolvedGroupCode = groupId;
  if (!isUUID(resolvedGroupUuid) && cfg.url && cfg.serviceKey) {
    const grpFilter = isUUID(groupId)
      ? `group_id=eq.${encodeURIComponent(groupId)}`
      : `group_code=ilike.${encodeURIComponent(groupId)}`;
    const gRes = await sbReq(cfg, 'GET', `groups?${grpFilter}&select=group_id,group_code&limit=1`);
    if (gRes.ok && Array.isArray(gRes.data) && gRes.data[0]?.group_id) {
      resolvedGroupUuid = strVal(gRes.data[0].group_id);
      resolvedGroupCode = strVal(gRes.data[0].group_code) || groupId;
    }
  }

  let assignedStudentIds: string[] = [];
  if (isUUID(resolvedGroupUuid) && cfg.url && cfg.serviceKey) {
    const enrRes = await sbReq(
      cfg,
      'GET',
      `group_enrollments?group_id=eq.${encodeURIComponent(resolvedGroupUuid)}&select=student_id,status_tag&limit=200`
    );
    if (enrRes.ok && Array.isArray(enrRes.data)) {
      assignedStudentIds = enrRes.data
        .filter((e: any) => !['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase()))
        .map((e: any) => strVal(e.student_id))
        .filter(Boolean);
    }
  }

  // Enrich unit metadata from catalog/DB if needed
  let bookTitle = strVal(params.bookTitle);
  let unitTitle = strVal(params.unitTitle);
  let homeworkText = strVal(params.homeworkText);
  let resolvedKit = params.unitKit || null;

  if (params.bookSlug) {
    const catBook = getCatalogBookBySlug(params.bookSlug);
    if (catBook) {
      if (!bookTitle) bookTitle = catBook.title;
      const catUnit = catBook.units.find((u) => u.unitNumber === unitNumber) || catBook.units[0];
      if (catUnit) {
        if (!unitTitle) unitTitle = catUnit.title;
        if (!homeworkText) homeworkText = catUnit.homeworkText || '';
      }
    }
  }

  if (!resolvedKit && params.bookId && cfg.url && cfg.serviceKey) {
    const kitRes = await sbReq(
      cfg,
      'GET',
      `book_unit_kits?book_id=eq.${encodeURIComponent(params.bookId)}&unit_number=eq.${unitNumber}&select=unit_title,workbook_exercises,homework_tasks&limit=1`
    );
    if (kitRes.ok && Array.isArray(kitRes.data) && kitRes.data[0]) {
      const k = kitRes.data[0];
      resolvedKit = {
        unitTitle: strVal(k.unit_title),
        workbookExercises: Array.isArray(k.workbook_exercises) ? k.workbook_exercises : [],
        homeworkTasks: Array.isArray(k.homework_tasks) ? k.homework_tasks : [],
      };
      if (!unitTitle && resolvedKit.unitTitle) unitTitle = resolvedKit.unitTitle;
    }
  }

  const questions = buildAutoQuestions({
    ...params,
    bookTitle: bookTitle || 'Darslik',
    unitTitle: unitTitle || `Unit ${unitNumber}`,
    homeworkText,
    unitKit: resolvedKit,
  });

  const assignmentTitle = `${bookTitle ? `${bookTitle} — ` : ''}Unit ${unitNumber}${
    unitTitle && !unitTitle.toLowerCase().startsWith(`unit ${unitNumber}`) ? `: ${unitTitle}` : ''
  }`;

  if (!cfg.url || !cfg.serviceKey) {
    return {
      ok: true,
      created: false,
      reused: false,
      title: assignmentTitle,
      assignedStudentCount: assignedStudentIds.length,
      questionsCount: questions.length,
    };
  }

  // Idempotency check: avoid duplicating the same group + unit assignment
  const existing = await sbReq(
    cfg,
    'GET',
    `homework_assignments?teacher_id=eq.${encodeURIComponent(teacherId)}&group_id=eq.${encodeURIComponent(resolvedGroupCode)}&unit_number=eq.${unitNumber}&select=id,title&limit=1`
  );
  if (existing.ok && Array.isArray(existing.data) && existing.data[0]?.id) {
    return {
      ok: true,
      created: false,
      reused: true,
      assignmentId: strVal(existing.data[0].id),
      title: strVal(existing.data[0].title) || assignmentTitle,
      assignedStudentCount: assignedStudentIds.length,
      questionsCount: questions.length,
    };
  }

  const baseLessonMs =
    params.firstLessonDateIso && /^\d{4}-\d{2}-\d{2}/.test(params.firstLessonDateIso)
      ? Math.max(
          Date.now(),
          Date.parse(`${params.firstLessonDateIso.slice(0, 10)}T12:00:00+05:00`) || Date.now()
        )
      : Date.now();
  const dueDate = new Date(baseLessonMs + 2 * 24 * 3600 * 1000);
  const dueDateIso = getTashkentTimeMeta(dueDate).tashkentDateIso;
  const assignmentId = crypto.randomUUID();
  const instructionsText =
    homeworkText ||
    `Unit ${unitNumber} bo'yicha avtomatik tayyorlangan uyga vazifa (${questions.length} ta mashq).`;

  const payload: Record<string, any> = {
    id: assignmentId,
    teacher_id: teacherId,
    group_id: resolvedGroupCode,
    book_id: isUUID(strVal(params.bookId)) ? strVal(params.bookId) : null,
    unit_number: unitNumber,
    title: assignmentTitle,
    type: 'exercise',
    category: 'course_lesson',
    source_book_id: strVal(params.bookSlug || params.bookId) || undefined,
    questions_json: questions,
    content_json: {
      instructions: instructionsText,
      bookTitle: bookTitle || '',
      bookSlug: strVal(params.bookSlug),
      unitNumber,
      unitTitle: unitTitle || `Unit ${unitNumber}`,
      status: 'active',
      is_auto_generated: true,
      due_date: dueDateIso,
      assigned_student_ids: assignedStudentIds,
      total_questions: questions.length,
      exercises: questions,
    },
    due_at: dueDate.toISOString(),
    created_at: new Date().toISOString(),
  };
  Object.keys(payload).forEach((k) => {
    if (payload[k] === undefined) delete payload[k];
  });

  let ins = await sbReq(cfg, 'POST', 'homework_assignments', payload, 'return=representation');
  for (let attempt = 0; attempt < 12 && !ins.ok && isMissingColumnErr(ins.errText); attempt++) {
    const m =
      ins.errText.match(/Could not find the '([^']+)' column/i) ||
      ins.errText.match(/column "([^"]+)" of relation/i);
    if (m && m[1] && m[1] in payload && m[1] !== 'title') {
      delete payload[m[1]];
      ins = await sbReq(cfg, 'POST', 'homework_assignments', payload, 'return=representation');
    } else {
      break;
    }
  }

  if (!ins.ok) {
    console.warn('[AutoHomework] Insert skipped/failed:', ins.status, ins.errText.slice(0, 240));
    return {
      ok: false,
      created: false,
      reused: false,
      title: assignmentTitle,
      assignedStudentCount: assignedStudentIds.length,
      questionsCount: questions.length,
    };
  }

  const createdRow = Array.isArray(ins.data) && ins.data[0] ? ins.data[0] : null;
  return {
    ok: true,
    created: true,
    reused: false,
    assignmentId: strVal(createdRow?.id) || assignmentId,
    title: assignmentTitle,
    assignedStudentCount: assignedStudentIds.length,
    questionsCount: questions.length,
  };
}
