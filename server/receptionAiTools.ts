/**
 * Blue Reception AI Copilot — Real Data Tools & Security Guardrails
 *
 * All tools query/write exclusively via `sbRest`/`sbOptionalGet` (zero raw /rest/v1/).
 * Security guarantees:
 * - Never exposes plaintext passwords or secret tokens.
 * - Never hard-deletes students or users.
 * - Never performs unauthorized financial writes.
 * - Sensitive actions (SMS, group transfer, support booking) return a confirmation `actionCard`.
 */

import crypto from 'node:crypto';
import {
  boolVal,
  firstNonEmpty,
  getTashkentTimeMeta,
  normalizeAttendanceForDB,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { loadReceptionAttendanceCalls } from './receptionRoutes.ts';

export interface ReceptionStudentCard {
  studentId: string;
  studentCode: string;
  studentName: string;
  groupId: string;
  groupCode: string;
  teacherName: string;
  status: string;
  parentName: string;
  parentPhone: string;
  reason?: string;
}

export interface ReceptionActionCard {
  type: 'send_sms' | 'log_call' | 'book_support' | 'transfer_student';
  title: string;
  description: string;
  endpoint: string;
  method: 'POST' | 'PATCH';
  payload: Record<string, any>;
  confirmLabel: string;
}

export interface ReceptionToolExecutionContext {
  actorId: string;
  actorName: string;
  studentCards: ReceptionStudentCard[];
  actionCard: ReceptionActionCard | null;
  toolsUsed: string[];
}

export function getReceptionAiToolDefinitions(): any[] {
  return [
    {
      type: 'function',
      function: {
        name: 'get_reception_live_brief',
        description:
          "Bugungi umumiy holatni (davomat %, besabab kelmaganlar soni, jonli darslar, ochiq shikoyatlar va Support yozuvlari) real bazadan olish.",
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_unexcused_absences_with_parents',
        description:
          "Bugun yoki ko'rsatilgan sanada besabab kelmagan o'quvchilar va ularning ota-ona telefon raqamlarini olish.",
        parameters: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Optional YYYY-MM-DD in Asia/Tashkent' },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'log_parent_call_result',
        description:
          "Ota-onaga qilingan qo'ng'iroq natijasini bazaga yozish va kerak bo'lsa sababli deb belgilash.",
        parameters: {
          type: 'object',
          properties: {
            student_query: { type: 'string', description: "O'quvchi ismi yoki ID kodi" },
            outcome: {
              type: 'string',
              enum: ['excused', 'warned', 'no_answer', 'will_attend_next', 'risk_dropout', 'resolved'],
            },
            excuse_reason: { type: 'string', description: "Sabab izohi (agar sababli bo'lsa)" },
            notes: { type: 'string', description: "Qo'shimcha izoh" },
          },
          required: ['student_query', 'outcome'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'audit_teachers_and_risk_students',
        description:
          "Ustozlar faolligi, guruhlar soni va ketib qolish xavfidagi (risk/nazorat/qarzdor) o'quvchilar tahlilini olish.",
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_support_and_complaints',
        description:
          "Ochiq ustoz shikoyatlari va bugungi/yaqin Support Teacher yozuvlarini ro'yxatini olish.",
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_reception_action',
        description:
          "Reception xodimi tasdiqlashi kerak bo'lgan tezkor amal kartasini (SMS yuborish, Support darsiga yozish yoki qo'ng'iroq qayd etish) tayyorlash.",
        parameters: {
          type: 'object',
          properties: {
            action_type: {
              type: 'string',
              enum: ['send_sms', 'log_call', 'book_support'],
            },
            student_query: { type: 'string', description: "O'quvchi ismi yoki ID kodi" },
            phone: { type: 'string', description: 'Telefon raqami (SMS uchun)' },
            message: { type: 'string', description: "SMS matni yoki Support mavzusi" },
            slot_date: { type: 'string', description: 'Support sanasi YYYY-MM-DD' },
            slot_time: { type: 'string', description: 'Support vaqti HH:MM' },
          },
          required: ['action_type'],
        },
      },
    },
  ];
}

const FORBIDDEN_SECURITY_RE =
  /(parol\w*\s*(ko['’`]?rsat|ayt|ber|chiqar|ro['’`]?yxat)|show\s+password|dump\s+password|o['’`]?chirib\s+tashla|hard\s*delete|drop\s+table|to['’`]?lov\w*\s*(o['’`]?chir|nol\s+qil|soxta)|balans\w*\s*o['’`]?zgartir)/i;

export function detectReceptionSecurityRefusal(prompt: string): string | null {
  const text = String(prompt || '').trim();
  if (!text) return null;
  if (FORBIDDEN_SECURITY_RE.test(text)) {
    return "Xavfsizlik qoidalariga ko'ra men foydalanuvchi parollarini ochiq ko'rsata olmayman, o'quvchilarni bazadan butunlay o'chira olmayman va moliyaviy yozuvlarni ruxsatsiz o'zgartira olmayman. Parolni yangilash uchun O'quvchilar jadvalidagi \"Parolni SMS yuborish\" tugmasidan foydalaning.";
  }
  return null;
}

export function buildParentCallScriptUz(params: {
  studentName?: string;
  groupCode?: string;
  parentName?: string;
}): { callScript: string; smsScript: string } {
  const studentName = firstNonEmpty(params.studentName, "farzandingiz");
  const groupCode = firstNonEmpty(params.groupCode, 'ingliz tili');
  const parentName = firstNonEmpty(params.parentName, 'Hurmatli ota-ona');
  return {
    callScript: `Assalomu alaykum, ${parentName}! Men Blue o'quv markazi Reception bo'limidan qo'ng'iroq qilyapman. Bugun ${studentName} (${groupCode} guruhi) darsga kelmadi. Hammasi joyidami? Sababini bilsak, ustozga yetkazib qo'yamiz va o'tkazib yuborilgan mavzuni Support darsida to'ldirib beramiz.`,
    smsScript: `Blue: Assalomu alaykum! Bugun ${studentName} (${groupCode}) darsga kelmadi. Iltimos, sababini markaz Reception bo'limiga ma'lum qiling.`,
  };
}

export async function executeReceptionTool(
  toolName: string,
  args: Record<string, any>,
  ctx: ReceptionToolExecutionContext
): Promise<string> {
  if (!ctx.toolsUsed.includes(toolName)) {
    ctx.toolsUsed.push(toolName);
  }
  const today = getTashkentTimeMeta().tashkentDateIso;

  if (toolName === 'get_reception_live_brief') {
    const [att, groups, escalations, slots] = await Promise.all([
      loadReceptionAttendanceCalls(today, 'all'),
      sbOptionalGet('groups?select=group_id,group_code,is_live_now,is_active'),
      sbOptionalGet('ceo_escalations?select=id,status'),
      sbOptionalGet('support_slots?select=slot_id,status,slot_date'),
    ]);
    const activeGroups = groups.filter((g) => g.is_active !== false);
    const liveGroups = activeGroups.filter((g) => boolVal(g.is_live_now, false));
    const openComplaints = escalations.filter((e) => {
      const s = strVal(e.status).toLowerCase();
      return s === 'open' || s === 'in_review' || !s;
    });
    const openSlots = slots.filter((s) => {
      const st = strVal(s.status).toLowerCase();
      return st === 'booked' || st === 'scheduled';
    });
    const marked = att.counts.present + att.counts.late + att.counts.excused + att.counts.absent;
    const pct = marked > 0 ? Math.round(((att.counts.present + att.counts.late) / marked) * 100) : 100;

    return [
      `Sana: ${today}`,
      `Bugungi davomat: ${pct}% (Kelgan: ${att.counts.present}, Kechikkan: ${att.counts.late}, Sababli: ${att.counts.excused}, Besabab: ${att.counts.unexcused})`,
      `Qo'ng'iroq kutayotganlar: ${att.counts.needsCall} nafar`,
      `Jonli darslar: ${liveGroups.length} / ${activeGroups.length} ta guruh`,
      `Ochiq shikoyatlar: ${openComplaints.length} ta · Support yozuvlari: ${openSlots.length} ta`,
    ].join('\n');
  }

  if (toolName === 'list_unexcused_absences_with_parents') {
    const targetDate = strVal(args.date) || today;
    const data = await loadReceptionAttendanceCalls(targetDate, 'unexcused');
    const items = data.items.slice(0, 10);
    for (const item of items) {
      if (!ctx.studentCards.some((c) => c.studentId === item.studentId)) {
        ctx.studentCards.push({
          studentId: item.studentId,
          studentCode: item.studentCode,
          studentName: item.studentName,
          groupId: item.groupId,
          groupCode: item.groupCode,
          teacherName: item.teacherName,
          status: item.status,
          parentName: item.parent.primaryName,
          parentPhone: item.parent.primaryPhone,
          reason: item.reason,
        });
      }
    }
    if (items.length === 0) {
      return `${targetDate} sanasida besabab kelmagan o'quvchilar topilmadi.`;
    }
    return [
      `${targetDate} sanasida besabab kelmaganlar (${data.items.length} nafar):`,
      ...items.map(
        (i, idx) =>
          `${idx + 1}. ${i.studentName} (${i.studentCode}, ${i.groupCode}, Ustoz: ${i.teacherName}) — Ota-ona: ${i.parent.primaryName} ${i.parent.primaryPhone || 'raqam kiritilmagan'}`
      ),
    ].join('\n');
  }

  if (toolName === 'log_parent_call_result') {
    const query = strVal(args.student_query).toLowerCase();
    const outcome = strVal(args.outcome || 'resolved').toLowerCase();
    const excuseReason = strVal(args.excuse_reason);
    const notes = strVal(args.notes);

    const data = await loadReceptionAttendanceCalls(today, 'all');
    const match = data.allItems.find(
      (i) =>
        i.studentName.toLowerCase().includes(query) ||
        i.studentCode.toLowerCase() === query ||
        i.studentId.toLowerCase() === query
    );
    if (!match) {
      return `"${args.student_query}" bo'yicha o'quvchi topilmadi.`;
    }

    await sbRest(
      'POST',
      'parent_call_logs',
      {
        id: crypto.randomUUID(),
        student_id: match.studentId,
        group_id: nullIfEmpty(match.groupId),
        lesson_date: today,
        called_by_user_id: nullIfEmpty(ctx.actorId),
        called_phone: match.parent.primaryPhone || null,
        parent_name: match.parent.primaryName,
        call_outcome: outcome,
        excuse_reason: excuseReason || null,
        notes: notes || null,
        sms_sent: false,
      },
      'return=minimal'
    );

    if (outcome === 'excused' && match.groupId) {
      const scheds = await sbOptionalGet(
        `group_lesson_schedule?group_id=eq.${encodeURIComponent(match.groupId)}&lesson_date=eq.${encodeURIComponent(today)}&select=schedule_id&limit=1`
      );
      if (scheds[0]?.schedule_id) {
        await sbRest(
          'PATCH',
          `lesson_student_records?schedule_id=eq.${encodeURIComponent(strVal(scheds[0].schedule_id))}&student_id=eq.${encodeURIComponent(match.studentId)}`,
          {
            attendance_status: normalizeAttendanceForDB('excused'),
            teacher_comment: excuseReason ? `Reception: ${excuseReason}` : 'Reception orqali sababli',
          },
          'return=minimal'
        ).catch(() => {});
      }
    }

    return `${match.studentName} (${match.groupCode}) uchun qo'ng'iroq natijasi "${outcome}" sifatida qayd etildi.`;
  }

  if (toolName === 'audit_teachers_and_risk_students') {
    const [users, groups, enrollments, parents] = await Promise.all([
      sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active'),
      sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,is_active,is_live_now'),
      sbOptionalGet('group_enrollments?select=group_id,student_id,rolling_rating_pct,debt_amount_som,is_xavf_flagged,is_nazorat_flagged'),
      sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone'),
    ]);
    const userById = new Map<string, any>();
    for (const u of users) userById.set(strVal(u.user_id), u);
    const groupById = new Map<string, any>();
    for (const g of groups) groupById.set(strVal(g.group_id), g);
    const parentByStudent = new Map<string, any>();
    for (const p of parents) parentByStudent.set(strVal(p.student_id), p);

    const riskRows = enrollments.filter(
      (e) => boolVal(e.is_xavf_flagged, false) || numVal(e.debt_amount_som, 0) > 0
    );
    const teachers = users.filter((u) => {
      const r = strVal(u.role).toLowerCase();
      return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
    });

    for (const r of riskRows.slice(0, 6)) {
      const stu = userById.get(strVal(r.student_id));
      const grp = groupById.get(strVal(r.group_id));
      const t = grp ? userById.get(strVal(grp.main_teacher_id)) : null;
      const p = parentByStudent.get(strVal(r.student_id)) || {};
      if (stu && !ctx.studentCards.some((c) => c.studentId === strVal(stu.user_id))) {
        ctx.studentCards.push({
          studentId: strVal(stu.user_id),
          studentCode: strVal(stu.display_code),
          studentName: strVal(stu.full_name),
          groupId: strVal(r.group_id),
          groupCode: strVal(grp?.group_code || 'Guruh'),
          teacherName: strVal(t?.full_name || '—'),
          status: boolVal(r.is_xavf_flagged, false) ? 'risk' : 'debtor',
          parentName: firstNonEmpty(p.father_name, p.mother_name, 'Ota-ona'),
          parentPhone: firstNonEmpty(p.father_phone, p.mother_phone, strVal(stu.phone)),
          reason:
            numVal(r.debt_amount_som, 0) > 0
              ? `Qarzdorlik: ${numVal(r.debt_amount_som, 0).toLocaleString('uz-UZ')} so'm`
              : "Ketib qolish xavfi belgilangan",
        });
      }
    }

    const teacherLines = teachers.slice(0, 8).map((t) => {
      const tid = strVal(t.user_id);
      const tGroups = groups.filter((g) => strVal(g.main_teacher_id) === tid && g.is_active !== false);
      const tGids = new Set(tGroups.map((g) => strVal(g.group_id)));
      const tEnrs = enrollments.filter((e) => tGids.has(strVal(e.group_id)));
      const tRisk = tEnrs.filter((e) => boolVal(e.is_xavf_flagged, false)).length;
      return `- ${strVal(t.full_name)} (${strVal(t.role) === 'support_teacher' ? 'Support' : 'Asosiy'}): ${tGroups.length} guruh, ${tEnrs.length} o'quvchi, xavf: ${tRisk}`;
    });

    return [
      `Faol ustozlar: ${teachers.length} nafar`,
      ...teacherLines,
      '',
      `Xavf / Qarzdor o'quvchilar: ${riskRows.length} nafar`,
    ].join('\n');
  }

  if (toolName === 'list_support_and_complaints') {
    const [escalations, slots, users] = await Promise.all([
      sbOptionalGet('ceo_escalations?select=id,student_id,summary,urgency,status,created_at&order=created_at.desc&limit=20'),
      sbOptionalGet('support_slots?select=slot_id,student_id,support_teacher_name,slot_date,slot_time,weak_topic,status&order=slot_date.asc&limit=20'),
      sbOptionalGet('users?select=user_id,full_name'),
    ]);
    const userById = new Map<string, any>();
    for (const u of users) userById.set(strVal(u.user_id), u);

    const openEsc = escalations.filter((e) => {
      const s = strVal(e.status).toLowerCase();
      return s === 'open' || s === 'in_review' || !s;
    });
    const activeSlots = slots.filter((s) => {
      const st = strVal(s.status).toLowerCase();
      return st === 'booked' || st === 'scheduled';
    });

    const lines = [
      `Ochiq shikoyatlar (${openEsc.length} ta):`,
      ...openEsc.slice(0, 6).map((e) => `- ${strVal(e.summary)} (${strVal(e.urgency || 'normal')})`),
      '',
      `Faol Support yozuvlari (${activeSlots.length} ta):`,
      ...activeSlots.slice(0, 6).map((s) => {
        const stu = userById.get(strVal(s.student_id));
        return `- ${strVal(stu?.full_name || "O'quvchi")} · ${strVal(s.slot_date)} ${strVal(s.slot_time)} · ${strVal(s.support_teacher_name || 'Support')} (${strVal(s.weak_topic)})`;
      }),
    ];
    return lines.join('\n');
  }

  if (toolName === 'propose_reception_action') {
    const actionType = strVal(args.action_type || 'send_sms') as ReceptionActionCard['type'];
    const query = strVal(args.student_query).toLowerCase();
    const att = await loadReceptionAttendanceCalls(today, 'all');
    const match = query
      ? att.allItems.find(
          (i) =>
            i.studentName.toLowerCase().includes(query) ||
            i.studentCode.toLowerCase() === query
        )
      : att.allItems.find((i) => i.needsCall) || att.allItems[0];

    if (actionType === 'send_sms') {
      const targetPhone = firstNonEmpty(args.phone, match?.parent?.primaryPhone, match?.studentPhone);
      const script = buildParentCallScriptUz({
        studentName: match?.studentName,
        groupCode: match?.groupCode,
        parentName: match?.parent?.primaryName,
      });
      const message = firstNonEmpty(args.message, script.smsScript);
      ctx.actionCard = {
        type: 'send_sms',
        title: `SMS yuborishni tasdiqlang`,
        description: `${match ? `${match.studentName} (${match.groupCode})` : 'Ota-ona'} — ${targetPhone || 'raqam kiriting'}: "${message}"`,
        endpoint: '/api/reception/sms/send',
        method: 'POST',
        payload: {
          phone: targetPhone,
          message,
          smsType: 'absence_alert',
          recipientUserId: match?.studentId || undefined,
        },
        confirmLabel: 'SMS yuborishni tasdiqlash',
      };
      return `SMS yuborish kartasi tayyorlandi (${targetPhone || 'raqamsiz'}). Xodim tasdiqlashi kutilmoqda.`;
    }

    if (actionType === 'book_support' && match) {
      const slotDate = strVal(args.slot_date) || today;
      const slotTime = strVal(args.slot_time) || '15:00';
      const weakTopic = firstNonEmpty(args.message, "O'tkazib yuborilgan mavzuni mustahkamlash");
      ctx.actionCard = {
        type: 'book_support',
        title: `Support darsiga yozish`,
        description: `${match.studentName} (${match.groupCode}) · ${slotDate} ${slotTime} · ${weakTopic}`,
        endpoint: '/api/reception/support-slots',
        method: 'POST',
        payload: {
          studentId: match.studentId,
          groupId: match.groupId,
          slotDate,
          slotTime,
          weakTopic,
          sendSms: true,
        },
        confirmLabel: 'Supportga yozishni tasdiqlash',
      };
      return `Support darsiga yozish kartasi tayyorlandi (${match.studentName}, ${slotDate} ${slotTime}).`;
    }

    if (match) {
      ctx.actionCard = {
        type: 'log_call',
        title: `Qo'ng'iroqni qayd etish`,
        description: `${match.studentName} (${match.groupCode}) — ${match.parent.primaryName} (${match.parent.primaryPhone})`,
        endpoint: '/api/reception/calls',
        method: 'POST',
        payload: {
          studentId: match.studentId,
          groupId: match.groupId,
          lessonDate: today,
          outcome: 'warned',
          notes: firstNonEmpty(args.message, "Ota-ona bilan bog'lanildi"),
        },
        confirmLabel: "Qo'ng'iroqni saqlash",
      };
      return `Qo'ng'iroqni qayd etish kartasi tayyorlandi (${match.studentName}).`;
    }

    return "Amal kartasini tuzish uchun o'quvchi topilmadi.";
  }

  return "Noma'lum amal.";
}
