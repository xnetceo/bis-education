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
import { loadReceptionAttendanceCalls, loadReceptionScheduleSnapshot } from './receptionRoutes.ts';
import { broadcastDataChanged, broadcastWsEvent } from './wsHub.ts';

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
  type: 'send_sms' | 'log_call' | 'book_support' | 'transfer_student' | 'log_lead_call' | 'book_lead_trial' | 'record_payment';
  title: string;
  description: string;
  endpoint: string;
  method: 'POST' | 'PATCH';
  payload: Record<string, any>;
  confirmLabel: string;
}

export interface ReceptionClientAction {
  type: 'navigate_route' | 'open_chat' | 'click_element' | 'fill_input';
  path?: string;
  labelUz?: string;
  targetType?: 'group' | 'student' | 'staff';
  targetId?: string;
  targetLabel?: string;
  tab?: 'channels' | 'direct' | 'staff';
  selector?: string;
  value?: string;
}

export interface ReceptionToolExecutionContext {
  actorId: string;
  actorName: string;
  studentCards: ReceptionStudentCard[];
  actionCard: ReceptionActionCard | null;
  clientActions: ReceptionClientAction[];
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
    {
      type: 'function',
      function: {
        name: 'list_unanswered_leads',
        description:
          "Instagram, Telegram, Sayt va qo'ng'iroqlardan kelgan javob berilmagan yoki qayta aloqa vaqti kelgan lidlar ro'yxatini olish.",
        parameters: {
          type: 'object',
          properties: {
            source: {
              type: 'string',
              enum: ['all', 'instagram', 'telegram', 'website', 'phone'],
              description: "Ixtiyoriy manba filtri",
            },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'match_lead_to_group_and_room',
        description:
          "Yangi lid yoki o'quvchiga kurs/daraja va qulay vaqtiga qarab bo'sh o'rinli eng mos guruh va xonani topish.",
        parameters: {
          type: 'object',
          properties: {
            course_or_level: {
              type: 'string',
              description: "Kurs nomi yoki daraja (masalan: IELTS, Beginner, General English)",
            },
            preferred_time: {
              type: 'string',
              description: "Qulay vaqt (masalan: ertalab, kunduzi, kechqurun, 14:00, 18:30)",
            },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_today_schedule_and_rooms',
        description:
          "Bugungi yoki tanlangan sanadagi barcha darslar jadvali, qaysi xonada hozir qaysi dars ketayotgani va real davomat bandligini olish.",
        parameters: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Ixtiyoriy sana YYYY-MM-DD' },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'log_lead_call_or_propose_trial',
        description:
          "Lidga qilingan qo'ng'iroq javobini yozish yoki uni sinov darsiga yozish uchun 1-bosishda tasdiqlanadigan amal kartasini tayyorlash.",
        parameters: {
          type: 'object',
          properties: {
            action_type: {
              type: 'string',
              enum: ['log_call', 'book_trial'],
            },
            lead_query: { type: 'string', description: "Lid ismi yoki telefon raqami" },
            outcome: {
              type: 'string',
              enum: ['answered', 'no_answer', 'busy', 'thinking', 'trial_agreed', 'declined'],
            },
            answer_text: { type: 'string', description: "Mijoz javobi yoki izoh" },
            next_call_at: { type: 'string', description: "Qayta qo'ng'iroq vaqti ISO" },
            group_code: { type: 'string', description: "Sinov darsi uchun guruh kodi" },
            trial_date: { type: 'string', description: "Sinov darsi sanasi YYYY-MM-DD" },
            trial_time: { type: 'string', description: "Sinov darsi vaqti HH:MM" },
          },
          required: ['action_type', 'lead_query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'send_group_or_direct_message',
        description:
          "Haqiqiy guruh chatiga yoki o'quvchi/ustozga to'g'ridan-to'g'ri xabar yuborish (bazaga saqlanadi va real-time WebSocket orqali darhol yetib boradi).",
        parameters: {
          type: 'object',
          properties: {
            target_type: { type: 'string', enum: ['group', 'student', 'staff'] },
            target_query: { type: 'string', description: "Guruh kodi (masalan: ENG-253) yoki ism" },
            message_text: { type: 'string', description: "Yuboriladigan toza o'zbekcha xabar" },
          },
          required: ['target_type', 'target_query', 'message_text'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'navigate_reception_screen',
        description:
          "Foydalanuvchi ekranidagi kerakli Reception bo'limiga AI mishkasi bilan o'tish va ochib ko'rsatish.",
        parameters: {
          type: 'object',
          properties: {
            route: {
              type: 'string',
              enum: [
                '/reception/dashboard',
                '/reception/reports',
                '/reception/schedule',
                '/reception/leads',
                '/reception/channels',
                '/reception/messages',
                '/reception/trials',
                '/reception/calls',
                '/reception/students',
                '/reception/teachers',
                '/reception/groups',
                '/reception/library',
                '/reception/finance',
                '/reception/tickets',
                '/reception/sms',
                '/reception/cabinet',
              ],
            },
            label_uz: { type: 'string', description: "Qisqa tushuntirish" },
          },
          required: ['route'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'record_student_payment_card',
        description:
          "O'quvchining qo'lda to'lovini tasdiqlab bazaga kiritish uchun tayyor to'lov kartasini chiqarish.",
        parameters: {
          type: 'object',
          properties: {
            student_query: { type: 'string', description: "O'quvchi ismi yoki kodi" },
            amount_uzs: { type: 'number', description: "Summa so'mda" },
            method: { type: 'string', enum: ['cash', 'card', 'click', 'payme', 'bank'] },
            note: { type: 'string', description: 'Izoh' },
          },
          required: ['student_query', 'amount_uzs'],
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
      sbOptionalGet('ceo_escalations?select=escalation_id,status'),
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
    const pctLabel =
      marked > 0 ? `${Math.round(((att.counts.present + att.counts.late) / marked) * 100)}%` : 'Belgilanmagan';

    return [
      `Sana: ${today}`,
      `Bugungi davomat: ${pctLabel} (Kelgan: ${att.counts.present}, Kechikkan: ${att.counts.late}, Sababli: ${att.counts.excused}, Besabab: ${att.counts.unexcused})`,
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

    const combinedNote = [excuseReason ? `Sabab: ${excuseReason}` : '', notes].filter(Boolean).join(' — ');
    const callIns = await sbRest(
      'POST',
      'parent_call_logs',
      {
        id: crypto.randomUUID(),
        student_id: match.studentId,
        group_id: nullIfEmpty(match.groupId),
        lesson_date: today,
        called_by: nullIfEmpty(ctx.actorId),
        parent_phone: match.parent.primaryPhone || '',
        parent_name: match.parent.primaryName,
        outcome,
        note: combinedNote,
      },
      'return=minimal'
    );
    if (!callIns.ok) {
      return `XATO: ${match.studentName} uchun qo'ng'iroq natijasi bazaga yozilmadi (${callIns.status}).`;
    }

    if (outcome === 'excused' && match.groupId) {
      const scheds = await sbOptionalGet(
        `group_lesson_schedule?group_id=eq.${encodeURIComponent(match.groupId)}&lesson_date=eq.${encodeURIComponent(today)}&select=schedule_id&limit=1`
      );
      if (scheds[0]?.schedule_id) {
        await sbRest(
          'PATCH',
          `lesson_student_records?schedule_id=eq.${encodeURIComponent(strVal(scheds[0].schedule_id))}&student_id=eq.${encodeURIComponent(match.studentId)}`,
          {
            attendance: normalizeAttendanceForDB('excused'),
            attendance_reason: excuseReason ? `Reception: ${excuseReason}` : 'Reception orqali sababli',
          },
          'return=minimal'
        ).catch(() => { });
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
      sbOptionalGet('ceo_escalations?select=escalation_id,student_id,summary,urgency,status,created_at&order=created_at.desc&limit=20'),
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

  if (toolName === 'list_unanswered_leads') {
    const srcFilter = strVal(args.source || 'all').toLowerCase();
    const rows = await sbOptionalGet(
      'leads?select=id,full_name,phone,source,source_detail,interested_course,stage,last_answer,last_outcome,next_call_at,call_count,created_at&order=updated_at.desc&limit=100'
    );
    const nowMs = Date.now();
    const pending = rows.filter((l) => {
      const stage = strVal(l.stage || 'new').toLowerCase();
      if (stage === 'enrolled' || stage === 'lost') return false;
      if (srcFilter !== 'all' && strVal(l.source).toLowerCase() !== srcFilter) return false;
      const calls = numVal(l.call_count, 0);
      const nextTs = l.next_call_at ? Date.parse(String(l.next_call_at)) : NaN;
      const isDue = Number.isFinite(nextTs) && nextTs <= nowMs;
      return stage === 'new' || stage === 'callback' || calls === 0 || isDue;
    });

    const sourceNames: Record<string, string> = {
      instagram: 'Instagram',
      telegram: 'Telegram',
      website: 'Sayt',
      phone: "Qo'ng'iroq",
      walk_in: 'Tashrif',
    };

    for (const l of pending.slice(0, 6)) {
      const lid = strVal(l.id);
      if (lid && !ctx.studentCards.some((c) => c.studentId === lid)) {
        const srcLabel = sourceNames[strVal(l.source).toLowerCase()] || 'Lid';
        ctx.studentCards.push({
          studentId: lid,
          studentCode: srcLabel,
          studentName: firstNonEmpty(l.full_name, 'Yangi mijoz'),
          groupId: '',
          groupCode: firstNonEmpty(l.interested_course, srcLabel),
          teacherName: '',
          status: strVal(l.stage || 'new'),
          parentName: firstNonEmpty(l.source_detail, srcLabel),
          parentPhone: strVal(l.phone),
          reason: firstNonEmpty(
            l.last_answer,
            numVal(l.call_count, 0) === 0 ? "Hali qo'ng'iroq qilinmagan" : "Qayta qo'ng'iroq kutilmoqda"
          ),
        });
      }
    }

    if (pending.length === 0) {
      return "Hozirda javobsiz yoki qayta aloqa kutayotgan lidlar yo'q.";
    }

    return [
      `Javobsiz / qayta aloqa kutayotgan lidlar (${pending.length} ta):`,
      ...pending.slice(0, 10).map((l, idx) => {
        const src = sourceNames[strVal(l.source).toLowerCase()] || strVal(l.source);
        const course = strVal(l.interested_course) ? ` · ${strVal(l.interested_course)}` : '';
        const answer = strVal(l.last_answer) ? ` — "${strVal(l.last_answer).slice(0, 70)}"` : '';
        return `${idx + 1}. ${firstNonEmpty(l.full_name, 'Mijoz')} (${src}${course}) · ${strVal(l.phone) || 'raqamsiz'}${answer}`;
      }),
    ].join('\n');
  }

  if (toolName === 'match_lead_to_group_and_room') {
    const courseQuery = strVal(args.course_or_level).toLowerCase();
    const timeQuery = strVal(args.preferred_time).toLowerCase();

    const [groups, enrollments, users] = await Promise.all([
      sbOptionalGet(
        'groups?is_active=eq.true&select=group_id,group_code,direction,level,main_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,max_students,max_capacity'
      ),
      sbOptionalGet('group_enrollments?select=group_id,student_id'),
      sbOptionalGet('users?select=user_id,full_name'),
    ]);

    const userById = new Map<string, string>();
    for (const u of users) userById.set(strVal(u.user_id), strVal(u.full_name));

    const enrCount = new Map<string, number>();
    for (const e of enrollments) {
      const gid = strVal(e.group_id);
      if (gid) enrCount.set(gid, (enrCount.get(gid) || 0) + 1);
    }

    const candidates = groups
      .map((g) => {
        const gid = strVal(g.group_id);
        const maxCap = Math.max(1, Number(g.max_capacity ?? g.max_students ?? 14) || 14);
        const enrolled = enrCount.get(gid) || 0;
        const freeSeats = Math.max(0, maxCap - enrolled);
        const start = strVal(g.lesson_start_time || '09:00').slice(0, 5);
        const end = strVal(g.lesson_end_time || '10:30').slice(0, 5);
        const startHour = Number(start.split(':')[0] || 9);
        const hay = `${strVal(g.group_code)} ${strVal(g.direction)} ${strVal(g.level)}`.toLowerCase();

        let score = freeSeats > 0 ? 10 : -50;
        if (courseQuery && hay.includes(courseQuery)) score += 20;
        if (timeQuery) {
          if (timeQuery.includes('ertalab') && startHour < 12) score += 15;
          else if ((timeQuery.includes('kunduz') || timeQuery.includes('tush')) && startHour >= 12 && startHour < 17) score += 15;
          else if ((timeQuery.includes('kech') || timeQuery.includes('oqshom')) && startHour >= 17) score += 15;
          else if (start.includes(timeQuery)) score += 20;
        }

        const schedTypeLow = strVal(g.schedule_type).toLowerCase();
        const schedLabel =
          schedTypeLow.includes('even') || schedTypeLow.includes('juft')
            ? 'Sesh-Pay-Shan'
            : schedTypeLow.includes('daily') || schedTypeLow.includes('har')
              ? 'Har kuni'
              : 'Dush-Chor-Jum';

        return {
          groupCode: strVal(g.group_code),
          level: firstNonEmpty(g.level, g.direction),
          roomNumber: firstNonEmpty(g.room_number, '1-xona'),
          teacherName: userById.get(strVal(g.main_teacher_id)) || 'Belgilanmagan',
          schedLabel,
          timeRange: `${start}–${end}`,
          enrolled,
          maxCap,
          freeSeats,
          score,
        };
      })
      .filter((g) => g.freeSeats > 0)
      .sort((a, b) => b.score - a.score || b.freeSeats - a.freeSeats);

    if (candidates.length === 0) {
      return "Hozircha bo'sh o'rinli faol guruh topilmadi. Yangi guruh ochish yoki sig'imni tekshirish tavsiya etiladi.";
    }

    return [
      `Bo'sh o'rinli mos guruhlar (${candidates.length} ta):`,
      ...candidates.slice(0, 6).map(
        (g, idx) =>
          `${idx + 1}. ${g.groupCode}${g.level ? ` (${g.level})` : ''} · ${g.schedLabel} ${g.timeRange} · ${g.roomNumber} · Ustoz: ${g.teacherName} · Bo'sh o'rin: ${g.freeSeats} (${g.enrolled}/${g.maxCap})`
      ),
    ].join('\n');
  }

  if (toolName === 'get_today_schedule_and_rooms') {
    const snap = await loadReceptionScheduleSnapshot(strVal(args.date) || undefined);
    const liveLessons = snap.lessons.filter((l) => l.status === 'live');
    const upcomingLessons = snap.lessons.filter((l) => l.status === 'upcoming');

    const roomLines = snap.rooms.slice(0, 12).map((r) => {
      if (!r.isOccupiedNow || !r.currentLesson) {
        const nextInfo = r.nextLessonToday
          ? `Keyingi: ${r.nextLessonToday.groupCode} (${r.nextLessonToday.startTime})`
          : "Bugun boshqa dars yo'q";
        return `- ${r.roomNumber}: Bo'sh · ${nextInfo}`;
      }
      const l = r.currentLesson;
      const occupancy =
        l.seatedNowCount !== null
          ? `Xonada: ${l.seatedNowCount} / ${l.maxCapacity}`
          : `Ro'yxatda: ${l.enrolledCount} / ${l.maxCapacity} (Davomat kutilmoqda)`;
      return `- ${r.roomNumber}: Hozir darsda — ${l.groupCode} (${l.teacherName}, ${l.startTime}–${l.endTime}) · ${occupancy}`;
    });

    const lessonLines = snap.lessons.slice(0, 10).map((l) => {
      const st = l.status === 'live' ? 'Jonli' : l.status === 'finished' ? 'Yakunlangan' : 'Kutilmoqda';
      const occ =
        l.seatedNowCount !== null
          ? `${l.seatedNowCount}/${l.maxCapacity} qatnashdi`
          : `${l.enrolledCount}/${l.maxCapacity} (Davomat kutilmoqda)`;
      return `- ${l.startTime}–${l.endTime} · ${l.groupCode} (${l.roomNumber}, ${l.teacherName}) · ${st} · ${occ}`;
    });

    return [
      `Sana: ${snap.date} · Jami darslar: ${snap.lessons.length} ta (Jonli: ${liveLessons.length}, Kutilayotgan: ${upcomingLessons.length})`,
      '',
      'Xonalar holati:',
      ...(roomLines.length > 0 ? roomLines : ["- Faol xonalar topilmadi."]),
      '',
      'Darslar:',
      ...(lessonLines.length > 0 ? lessonLines : ["- Bu sanada rejalashtirilgan dars yo'q."]),
    ].join('\n');
  }

  if (toolName === 'log_lead_call_or_propose_trial') {
    const actionType = strVal(args.action_type) === 'book_trial' ? 'book_trial' : 'log_call';
    const q = strVal(args.lead_query).toLowerCase();
    const leads = await sbOptionalGet('leads?select=id,full_name,phone,interested_course,stage&order=updated_at.desc&limit=150');
    const match = leads.find((l) => {
      const name = strVal(l.full_name).toLowerCase();
      const phone = strVal(l.phone).toLowerCase();
      return name.includes(q) || phone.includes(q) || strVal(l.id).toLowerCase() === q;
    });
    if (!match) {
      return `"${args.lead_query}" bo'yicha lid topilmadi.`;
    }
    const leadId = strVal(match.id);
    const leadName = firstNonEmpty(match.full_name, 'Mijoz');

    if (actionType === 'book_trial') {
      const trialDate = strVal(args.trial_date) || today;
      const trialTime = strVal(args.trial_time) || '14:00';
      let groupId: string | undefined;
      let groupLabel = '';
      if (strVal(args.group_code)) {
        const gCodeQ = strVal(args.group_code).toLowerCase();
        const groups = await sbOptionalGet('groups?is_active=eq.true&select=group_id,group_code');
        const g = groups.find((x) => strVal(x.group_code).toLowerCase().includes(gCodeQ));
        if (g) {
          groupId = strVal(g.group_id);
          groupLabel = strVal(g.group_code);
        }
      }
      ctx.actionCard = {
        type: 'book_lead_trial',
        title: 'Lidni sinov darsiga yozish',
        description: `${leadName} (${strVal(match.phone) || 'raqamsiz'}) · ${trialDate} ${trialTime}${groupLabel ? ` · ${groupLabel}` : ''}`,
        endpoint: `/api/reception/leads/${encodeURIComponent(leadId)}/book-trial`,
        method: 'POST',
        payload: {
          groupId,
          trialDate,
          trialTime,
          note: strVal(args.answer_text),
          sendSms: Boolean(strVal(match.phone)),
        },
        confirmLabel: 'Sinovga yozishni tasdiqlash',
      };
      return `${leadName} uchun sinov darsiga yozish kartasi tayyorlandi (${trialDate} ${trialTime}).`;
    }

    const outcome = strVal(args.outcome || 'answered');
    const answerText = firstNonEmpty(args.answer_text, "Mijoz bilan bog'lanildi");
    ctx.actionCard = {
      type: 'log_lead_call',
      title: "Lid qo'ng'iroq javobini saqlash",
      description: `${leadName} · Natija: ${outcome} · "${answerText}"`,
      endpoint: `/api/reception/leads/${encodeURIComponent(leadId)}/calls`,
      method: 'POST',
      payload: {
        outcome,
        answerText,
        nextCallAt: nullIfEmpty(args.next_call_at),
      },
      confirmLabel: 'Javobni saqlash',
    };
    return `${leadName} uchun qo'ng'iroq javobini saqlash kartasi tayyorlandi.`;
  }

  if (toolName === 'send_group_or_direct_message') {
    const targetType = strVal(args.target_type || 'group').toLowerCase();
    const q = strVal(args.target_query).trim().toLowerCase();
    const text = strVal(args.message_text).trim();
    if (!q || !text) {
      return 'XATO: Qabul qiluvchi va xabar matni kiritilishi shart.';
    }
    const nowIso = new Date().toISOString();
    const nowParts = getTashkentTimeMeta();
    if (targetType === 'group') {
      const groups = await sbOptionalGet('groups?is_active=neq.false&select=group_id,group_code,main_teacher_id,support_teacher_id');
      const g = groups.find(
        (row) => strVal(row.group_code).toLowerCase() === q || strVal(row.group_code).toLowerCase().includes(q)
      );
      if (!g) {
        return `XATO: "${args.target_query}" nomli faol guruh topilmadi.`;
      }
      const gId = strVal(g.group_id);
      const gCode = strVal(g.group_code);
      const ins = await sbRest<any[]>(
        'POST',
        'group_contextual_messages',
        {
          group_id: gId,
          sender_user_id: ctx.actorId,
          message_type: 'text',
          message_text: text,
        },
        'return=representation'
      );
      const row = Array.isArray(ins.data) ? ins.data[0] : ins.data;
      const msgId = strVal(row?.message_id || row?.id);
      if (!ins.ok || !msgId) {
        return `XATO: ${gCode} guruhiga xabar bazaga yozilmadi (${ins.status}).`;
      }
      broadcastWsEvent('chat:message', {
        id: msgId,
        groupId: gId,
        chatKey: gCode,
        senderId: ctx.actorId,
        senderUuid: ctx.actorId,
        senderName: ctx.actorName,
        text,
        content: text,
        type: 'text',
        createdAt: nowIso,
        message: {
          id: msgId,
          chatId: gCode,
          sender: ctx.actorName,
          senderId: ctx.actorId,
          role: 'Reception',
          mine: false,
          me: false,
          status: 'sent',
          text,
          type: 'text',
          date: nowParts.tashkentDateIso,
          time: nowParts.tashkentTimeStr,
          createdAt: nowIso,
        },
      });
      ctx.clientActions.push({
        type: 'open_chat',
        targetType: 'group',
        targetId: gCode,
        targetLabel: gCode,
        tab: 'channels',
        labelUz: `${gCode} guruh chati ochilmoqda`,
      });
      return `${gCode} guruh chatiga xabar muvaffaqiyatli yuborildi va bazaga saqlandi.`;
    }

    const users = await sbOptionalGet('users?is_active=neq.false&select=user_id,full_name,display_code,role');
    const peer = users.find(
      (u) =>
        strVal(u.full_name).toLowerCase().includes(q) ||
        strVal(u.display_code).toLowerCase() === q
    );
    if (!peer) {
      return `XATO: "${args.target_query}" nomli foydalanuvchi topilmadi.`;
    }
    const peerId = strVal(peer.user_id);
    const peerName = strVal(peer.full_name);
    const low = ctx.actorId < peerId ? ctx.actorId : peerId;
    const high = ctx.actorId < peerId ? peerId : ctx.actorId;
    const chatKey = `${low}:${high}`;
    let convId: string | null = null;
    try {
      const existingConv = await sbOptionalGet(
        `direct_conversations?user_low_id=eq.${encodeURIComponent(low)}&user_high_id=eq.${encodeURIComponent(high)}&select=conversation_id&limit=1`
      );
      convId = strVal(existingConv[0]?.conversation_id) || null;
      if (!convId) {
        const newConvId = crypto.randomUUID();
        const convIns = await sbRest<any[]>(
          'POST',
          'direct_conversations',
          { conversation_id: newConvId, user_low_id: low, user_high_id: high, last_message_at: nowIso },
          'return=representation'
        );
        if (convIns.ok) convId = strVal(convIns.data?.[0]?.conversation_id || newConvId);
      } else {
        await sbRest(
          'PATCH',
          `direct_conversations?conversation_id=eq.${encodeURIComponent(convId)}`,
          { last_message_at: nowIso },
          'return=minimal'
        ).catch(() => {});
      }
    } catch {}
    const ins = await sbRest<any[]>(
      'POST',
      'direct_messages',
      {
        conversation_id: convId,
        sender_user_id: ctx.actorId,
        recipient_user_id: peerId,
        chat_key: chatKey,
        message_type: 'text',
        message_text: text,
      },
      'return=representation'
    );
    const row = Array.isArray(ins.data) ? ins.data[0] : ins.data;
    const msgId = strVal(row?.message_id || row?.id);
    if (!ins.ok || !msgId) {
      return `XATO: ${peerName} ga xabar bazaga yozilmadi (${ins.status}).`;
    }
    broadcastWsEvent(
      'chat:message',
      {
        id: msgId,
        chatKey: strVal(peer.display_code || peerId),
        peerChatKey: strVal(peer.display_code || peerId),
        isDirect: true,
        senderUuid: ctx.actorId,
        senderName: ctx.actorName,
        text,
        createdAt: nowIso,
        message: {
          id: msgId,
          chatId: strVal(peer.display_code || peerId),
          sender: ctx.actorName,
          senderId: ctx.actorId,
          role: 'Reception',
          mine: false,
          me: false,
          status: 'sent',
          text,
          type: 'text',
          date: nowParts.tashkentDateIso,
          time: nowParts.tashkentTimeStr,
          createdAt: nowIso,
        },
      },
      [ctx.actorId, peerId]
    );
    ctx.clientActions.push({
      type: 'open_chat',
      targetType: targetType === 'staff' ? 'staff' : 'student',
      targetId: strVal(peer.display_code || peerId),
      targetLabel: peerName,
      tab: targetType === 'staff' ? 'staff' : 'direct',
      labelUz: `${peerName} chati ochilmoqda`,
    });
    return `${peerName} ga xabar muvaffaqiyatli yuborildi va bazaga saqlandi.`;
  }

  if (toolName === 'navigate_reception_screen') {
    const route = strVal(args.route);
    if (!route.startsWith('/reception/')) {
      return 'XATO: Noto‘g‘ri Reception sahifasi.';
    }
    ctx.clientActions.push({
      type: 'navigate_route',
      path: route,
      labelUz: firstNonEmpty(args.label_uz, `${route} sahifasiga o'tilmoqda`),
    });
    return `Ekranda ${route} bo'limi ochildi.`;
  }

  if (toolName === 'record_student_payment_card') {
    const q = strVal(args.student_query).trim().toLowerCase();
    const amountUzs = Math.round(Number(args.amount_uzs || 0));
    if (!q || amountUzs <= 0) {
      return "XATO: O'quvchi va musbat summa kiritilishi kerak.";
    }
    const users = await sbOptionalGet('users?role=eq.student&select=user_id,full_name,display_code');
    const stu = users.find(
      (u) => strVal(u.full_name).toLowerCase().includes(q) || strVal(u.display_code).toLowerCase() === q
    );
    if (!stu) return `XATO: "${args.student_query}" nomli o'quvchi topilmadi.`;
    const method = strVal(args.method || 'cash');
    const billingMonth = today.slice(0, 7);
    ctx.actionCard = {
      type: 'record_payment',
      title: `To'lov kiritish · ${strVal(stu.full_name)}`,
      description: `${amountUzs.toLocaleString('uz-UZ')} so'm (${method}) · ${billingMonth}`,
      endpoint: '/api/reception/finance/payments',
      method: 'POST',
      payload: {
        studentId: strVal(stu.user_id),
        amountUzs,
        method,
        billingMonth,
        note: firstNonEmpty(args.note, 'Reception AI orqali kiritildi'),
      },
      confirmLabel: "To'lovni saqlash",
    };
    return `${strVal(stu.full_name)} uchun ${amountUzs.toLocaleString('uz-UZ')} so'm to'lov kartasi tayyorlandi.`;
  }

  return "Noma'lum amal.";
}
