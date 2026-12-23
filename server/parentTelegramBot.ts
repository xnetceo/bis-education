/**
 * Blue Education — Complete Two-Way Parent Telegram Bot Engine
 *
 * Capabilities:
 * - Phone-based parent identity lookup (users, student_parent_contacts.extra_phones, leads)
 * - Multi-child support + "Add child" inquiry + returning-student detection
 * - Live child report: rating %, attendance breakdown, homework, vocab mastery, weak topics, schedule
 * - 3-Teacher routing (main, support, third teacher) + Reception Support
 * - Two-way chat relay: Parent TG -> Teacher BIS Messenger (`direct_messages`) & Teacher reply -> Parent TG
 * - Payment flow: Center bank card from `center_payment_settings`, prepayment months,
 *   "To'lov qildim" -> receipt photo/PDF upload -> `payment_receipt_submissions` (pending) ->
 *   notifies Teacher & Reception -> on approval sends real TG confirmation!
 * - Schedule change / transfer requests -> `parent_change_requests`
 * - Works via BOTH HTTPS Webhook AND automatic self-hosted `getUpdates` polling!
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  boolVal,
  digitsOnly,
  firstNonEmpty,
  getTashkentTimeMeta,
  isUUID,
  normalizeAttendanceForDB,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { signLocalUploadUrl } from './uploadValidation.ts';
import { handleTelegramSecurityLinkUpdate } from './telegramSecurityBot.ts';
import { sendTelegramBotMessage } from './smsService.ts';
import { broadcastDataChanged, broadcastWsEvent } from './wsHub.ts';
import { getPgPool } from './pgFallback.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

const MAIN_MENU_KEYBOARD = {
  keyboard: [
    [{ text: "📊 Farzandim natijasi" }, { text: "📅 Dars vaqti" }],
    [{ text: "💳 To'lov qilish" }, { text: "👨‍🏫 Ustozga yozish" }],
    [{ text: "🔄 Vaqt / guruh o'zgartirish" }, { text: "➕ Bola qo'shish" }],
    [{ text: "📞 Reception / Support" }],
  ],
  resize_keyboard: true,
};

const PHONE_REQUEST_KEYBOARD = {
  keyboard: [[{ text: "📱 Telefon raqamimni yuborish", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

function normalizeDigits(raw: unknown): string {
  const d = digitsOnly(String(raw || ''));
  return d.length >= 9 ? d.slice(-9) : d;
}

function cleanName(raw: unknown, fallback = 'Foydalanuvchi'): string {
  return stripRoleParentheses(strVal(raw)) || fallback;
}

async function sendTgApi(
  botToken: string,
  method: string,
  payload: Record<string, any>
): Promise<any> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    return await resp.json().catch(() => null);
  } catch {
    return null;
  }
}

async function sendMenuMessage(
  botToken: string,
  chatId: string,
  text: string,
  replyMarkup: Record<string, any> = MAIN_MENU_KEYBOARD
): Promise<void> {
  await sendTgApi(botToken, 'sendMessage', {
    chat_id: chatId,
    text,
    reply_markup: replyMarkup,
    disable_web_page_preview: true,
  });
}

async function downloadTelegramFile(
  botToken: string,
  fileId: string,
  extHint = '.jpg'
): Promise<{ localUrl: string; storagePath: string } | null> {
  const info = await sendTgApi(botToken, 'getFile', { file_id: fileId });
  const filePath = strVal(info?.result?.file_path);
  if (!info?.ok || !filePath) return null;

  try {
    const resp = await fetch(`https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${filePath}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length === 0 || buf.length > 15 * 1024 * 1024) return null;
    const ext = path.extname(filePath).toLowerCase() || extHint;
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext) ? ext : '.jpg';
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const fileName = `receipt_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${safeExt}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buf);
    return {
      localUrl: signLocalUploadUrl(fileName, 30 * 24 * 3600),
      storagePath: `uploads/${fileName}`,
    };
  } catch {
    return null;
  }
}

interface BotSession {
  chat_id: string;
  channel_id: string | null;
  linked_phone: string;
  parent_name: string;
  linked_student_ids: string[];
  active_student_id: string | null;
  active_teacher_id: string | null;
  state: string;
  state_data: Record<string, any>;
}

async function loadBotSession(chatId: string): Promise<BotSession> {
  const pool = getPgPool();
  if (pool) {
    const r = await pool.query(
      `SELECT * FROM public.telegram_bot_sessions WHERE chat_id = $1 LIMIT 1`,
      [chatId]
    );
    if (r.rows[0]) {
      const row = r.rows[0];
      return {
        chat_id: chatId,
        channel_id: row.channel_id || null,
        linked_phone: strVal(row.linked_phone),
        parent_name: strVal(row.parent_name),
        linked_student_ids: Array.isArray(row.linked_student_ids) ? row.linked_student_ids : [],
        active_student_id: row.active_student_id || null,
        active_teacher_id: row.active_teacher_id || null,
        state: strVal(row.state || 'idle'),
        state_data: row.state_data && typeof row.state_data === 'object' ? row.state_data : {},
      };
    }
  }
  return {
    chat_id: chatId,
    channel_id: null,
    linked_phone: '',
    parent_name: '',
    linked_student_ids: [],
    active_student_id: null,
    active_teacher_id: null,
    state: 'idle',
    state_data: {},
  };
}

async function saveBotSession(sess: BotSession): Promise<void> {
  const pool = getPgPool();
  if (!pool) return;
  await pool.query(
    `INSERT INTO public.telegram_bot_sessions
       (chat_id, channel_id, linked_phone, parent_name, linked_student_ids, active_student_id, active_teacher_id, state, state_data, updated_at)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb,now())
     ON CONFLICT (chat_id) DO UPDATE SET
       channel_id = EXCLUDED.channel_id,
       linked_phone = EXCLUDED.linked_phone,
       parent_name = EXCLUDED.parent_name,
       linked_student_ids = EXCLUDED.linked_student_ids,
       active_student_id = EXCLUDED.active_student_id,
       active_teacher_id = EXCLUDED.active_teacher_id,
       state = EXCLUDED.state,
       state_data = EXCLUDED.state_data,
       updated_at = now()`,
    [
      sess.chat_id,
      sess.channel_id || null,
      sess.linked_phone,
      sess.parent_name,
      JSON.stringify(sess.linked_student_ids || []),
      sess.active_student_id || null,
      sess.active_teacher_id || null,
      sess.state || 'idle',
      JSON.stringify(sess.state_data || {}),
    ]
  );
}

async function findStudentsByPhone(rawPhone: string): Promise<Array<{ userId: string; fullName: string; displayCode: string; isActive: boolean }>> {
  const last9 = normalizeDigits(rawPhone);
  if (last9.length < 7) return [];
  const [users, contacts] = await Promise.all([
    sbOptionalGet('users?role=eq.student&select=user_id,full_name,display_code,phone,is_active'),
    sbOptionalGet('student_parent_contacts?select=student_id,father_phone,mother_phone,guardian_phone,extra_phones'),
  ]);
  const userMap = new Map<string, any>();
  const matchedIds = new Set<string>();
  for (const u of users) {
    const uid = strVal(u.user_id);
    userMap.set(uid, u);
    const uDigits = normalizeDigits(u.phone);
    if (uDigits && uDigits.endsWith(last9)) matchedIds.add(uid);
  }
  for (const c of contacts) {
    const sid = strVal(c.student_id);
    const extras = Array.isArray(c.extra_phones) ? c.extra_phones : [];
    const phones = [
      strVal(c.father_phone),
      strVal(c.mother_phone),
      strVal(c.guardian_phone),
      ...extras.map((p: any) => (typeof p === 'string' ? p : strVal(p?.phone))),
    ];
    if (phones.some((p) => normalizeDigits(p) && normalizeDigits(p).endsWith(last9))) {
      matchedIds.add(sid);
    }
  }
  return Array.from(matchedIds)
    .map((id) => userMap.get(id))
    .filter(Boolean)
    .map((u) => ({
      userId: strVal(u.user_id),
      fullName: cleanName(u.full_name, "O'quvchi"),
      displayCode: strVal(u.display_code),
      isActive: u.is_active !== false,
    }));
}

async function linkParentChatToStudent(studentId: string, chatId: string, phone: string, parentName: string): Promise<void> {
  const existing = await sbOptionalGet(
    `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&select=*&limit=1`
  );
  if (existing[0]) {
    const extras = Array.isArray(existing[0].extra_phones) ? [...existing[0].extra_phones] : [];
    const last9 = normalizeDigits(phone);
    const known = [
      existing[0].father_phone,
      existing[0].mother_phone,
      existing[0].guardian_phone,
      ...extras.map((x: any) => (typeof x === 'string' ? x : strVal(x?.phone))),
    ].some((p) => last9 && normalizeDigits(p).endsWith(last9));
    if (phone && !known) {
      extras.push({ phone, label: 'Telegram orqali', addedAt: new Date().toISOString() });
    }
    await sbRest(
      'PATCH',
      `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}`,
      {
        parent_telegram_chat_id: chatId,
        extra_phones: extras,
        updated_at: new Date().toISOString(),
      },
      'return=minimal'
    ).catch(() => {});
  } else {
    await sbRest(
      'POST',
      'student_parent_contacts',
      {
        student_id: studentId,
        father_name: parentName || 'Ota-ona',
        father_phone: phone || '',
        parent_telegram_chat_id: chatId,
        extra_phones: [],
      },
      'return=minimal'
    ).catch(() => {});
  }
}

async function loadChildFullContext(studentId: string) {
  const [users, enrolls, groups, records, vocabRows, settingsRows] = await Promise.all([
    sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name,display_code,phone,total_coins,is_active&limit=1`),
    sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=*&order=updated_at.desc&limit=5`),
    sbOptionalGet('groups?select=group_id,group_code,level,schedule_type,lesson_start_time,lesson_end_time,room_number,monthly_price_som,main_teacher_id,support_teacher_id,third_teacher_id,current_unit_code,is_active'),
    sbOptionalGet(`lesson_student_records?student_id=eq.${encodeURIComponent(studentId)}&select=attendance,activity_grade_1_5,homework_done,ai_homework_score_pct,attendance_reason,marked_at&order=marked_at.desc&limit=60`),
    sbOptionalGet(`student_vocab_mastery?student_id=eq.${encodeURIComponent(studentId)}&select=word,srs_box,wrong_count`),
    sbOptionalGet(`center_payment_settings?id=eq.default&limit=1`),
  ]);

  const stu = users[0] || null;
  if (!stu) return null;
  const activeEnr =
    enrolls.find((e) => !['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())) ||
    enrolls[0] ||
    null;
  const grp = activeEnr ? groups.find((g) => strVal(g.group_id) === strVal(activeEnr.group_id)) || null : null;

  const teacherIds = grp
    ? Array.from(
        new Set(
          [grp.main_teacher_id, grp.support_teacher_id, grp.third_teacher_id]
            .map((id) => strVal(id))
            .filter((id) => isUUID(id))
        )
      )
    : [];
  const teacherUsers =
    teacherIds.length > 0
      ? await sbOptionalGet(`users?user_id=in.(${teacherIds.join(',')})&select=user_id,full_name,role,phone`)
      : [];
  const teachers = teacherUsers.map((t) => ({
    userId: strVal(t.user_id),
    fullName: cleanName(t.full_name, 'Ustoz'),
    roleLabel:
      strVal(t.user_id) === strVal(grp?.main_teacher_id)
        ? 'Asosiy ustoz'
        : strVal(t.user_id) === strVal(grp?.support_teacher_id)
          ? 'Support ustoz'
          : "Qo'shimcha ustoz",
  }));

  let present = 0;
  let excused = 0;
  let unexcused = 0;
  let hwDone = 0;
  let hwTotal = 0;
  for (const r of records) {
    const a = normalizeAttendanceForDB(r.attendance);
    if (a === 'present' || a === 'late') present++;
    else if (a === 'excused' || a === 'excused_support') excused++;
    else if (a === 'absent') unexcused++;
    if (typeof r.homework_done === 'boolean') {
      hwTotal++;
      if (r.homework_done) hwDone++;
    }
  }
  const attTotal = present + excused + unexcused;
  const attPct = attTotal > 0 ? Math.round((present / attTotal) * 100) : null;
  const hwPct = hwTotal > 0 ? Math.round((hwDone / hwTotal) * 100) : null;
  const vocabTotal = vocabRows.length;
  const vocabMastered = vocabRows.filter((v) => numVal(v.srs_box, 0) >= 2).length;
  const weakWords = vocabRows
    .filter((v) => numVal(v.wrong_count, 0) >= 2)
    .slice(0, 5)
    .map((v) => strVal(v.word));

  const schedRaw = strVal(grp?.schedule_type).toLowerCase();
  const schedLabel = schedRaw.includes('even')
    ? 'Seshanba • Payshanba • Shanba'
    : schedRaw.includes('daily')
      ? 'Har kuni (Dush–Shan)'
      : 'Dushanba • Chorshanba • Juma';

  return {
    studentId,
    fullName: cleanName(stu.full_name, "O'quvchi"),
    displayCode: strVal(stu.display_code),
    coins: numVal(stu.total_coins, 0),
    isActive: stu.is_active !== false,
    group: grp
      ? {
          id: strVal(grp.group_id),
          code: strVal(grp.group_code),
          level: strVal(grp.level),
          room: strVal(grp.room_number || '—'),
          startTime: strVal(grp.lesson_start_time || '').slice(0, 5),
          endTime: strVal(grp.lesson_end_time || '').slice(0, 5),
          schedLabel,
          currentUnit: strVal(grp.current_unit_code || '—'),
          monthlyPrice: numVal(grp.monthly_price_som, 0),
        }
      : null,
    ratingPct: numVal(activeEnr?.rolling_rating_pct, 0),
    debtSom: numVal(activeEnr?.debt_amount_som, 0),
    paidUntilDate: strVal(activeEnr?.paid_until_date).slice(0, 10),
    weakTopic: strVal(activeEnr?.main_weak_topic),
    present,
    excused,
    unexcused,
    attPct,
    hwDone,
    hwTotal,
    hwPct,
    vocabTotal,
    vocabMastered,
    weakWords,
    teachers,
    paymentSettings: settingsRows[0] || null,
  };
}

async function notifyStaffUsers(params: {
  studentId?: string | null;
  groupId?: string | null;
  teacherIds?: string[];
  type: string;
  title: string;
  body: string;
  actionUrl?: string;
}) {
  const users = await sbOptionalGet('users?is_active=neq.false&select=user_id,role');
  const targetSet = new Set<string>(params.teacherIds || []);
  for (const u of users) {
    const r = strVal(u.role).toLowerCase();
    if (['reception', 'admin', 'director', 'owner'].includes(r)) {
      targetSet.add(strVal(u.user_id));
    }
  }
  const targets = Array.from(targetSet).filter((id) => isUUID(id));
  await Promise.all(
    targets.slice(0, 15).map((uid) =>
      sbRest(
        'POST',
        'notifications',
        {
          id: crypto.randomUUID(),
          user_id: uid,
          group_id: nullIfEmpty(params.groupId),
          type: params.type,
          title: params.title.slice(0, 220),
          body: params.body.slice(0, 1000),
          action_url: params.actionUrl || '/reception/finance',
          is_read: false,
        },
        'return=minimal'
      ).catch(() => {})
    )
  );
  broadcastDataChanged('finance', { action: params.type, studentId: params.studentId });
}

export async function processParentTelegramUpdate(params: {
  botToken: string;
  channelId: string;
  branchName: string;
  update: any;
}): Promise<boolean> {
  const { botToken, channelId, branchName, update } = params;
  if (!update || !botToken) return false;

  // Universal Security Bot: /start, /unlink, and contact phone-linking for ANY role!
  const handledSecurity = await handleTelegramSecurityLinkUpdate({ botToken, update });
  if (handledSecurity) return true;

  // Handle Inline Callback Buttons
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = strVal(cb.message?.chat?.id || cb.from?.id);
    const data = strVal(cb.data);
    await sendTgApi(botToken, 'answerCallbackQuery', { callback_query_id: cb.id });
    if (!chatId) return true;
    const sess = await loadBotSession(chatId);
    sess.channel_id = channelId;

    if (data.startsWith('sel_stu:')) {
      sess.active_student_id = data.slice(8);
      sess.state = 'idle';
      await saveBotSession(sess);
      const child = await loadChildFullContext(sess.active_student_id);
      await sendMenuMessage(
        botToken,
        chatId,
        `✅ Tanlangan o'quvchi: ${child?.fullName || ''}${child?.group ? ` (${child.group.code})` : ''}`
      );
      return true;
    }

    if (data.startsWith('pay_months:')) {
      const months = Math.max(1, Math.min(12, Number(data.slice(11)) || 1));
      sess.state = 'awaiting_receipt';
      sess.state_data = { ...(sess.state_data || {}), monthsCovered: months, isPrepayment: months > 1 };
      await saveBotSession(sess);
      await sendMenuMessage(
        botToken,
        chatId,
        `📸 ${months} oylik to'lov uchun chek suratini yoki PDF faylini shu yerga yuboring.\nTekshirib tasdiqlangach, sizga tasdiq xabari keladi!`
      );
      return true;
    }

    if (data.startsWith('ask_teacher:')) {
      const tid = data.slice(12);
      sess.active_teacher_id = tid;
      sess.state = 'chat_teacher';
      await saveBotSession(sess);
      await sendMenuMessage(
        botToken,
        chatId,
        "✍️ Xabaringizni yozing — u bevosita ustozning Blue Messenger chatiga tushadi. Bekor qilish uchun /menu bosing."
      );
      return true;
    }

    if (data === 'support_msg') {
      sess.state = 'chat_reception';
      await saveBotSession(sess);
      await sendMenuMessage(
        botToken,
        chatId,
        "✍️ Reception / Support bo'limiga savolingizni yozing — tez orada javob berishadi."
      );
      return true;
    }
    return true;
  }

  const msg = update.message || update.edited_message;
  if (!msg || !msg.from) return false;
  const chatId = strVal(msg.chat?.id || msg.from?.id);
  if (!chatId) return false;

  const senderName =
    [strVal(msg.from.first_name), strVal(msg.from.last_name)].filter(Boolean).join(' ') ||
    strVal(msg.from.username) ||
    'Ota-ona';
  const text = strVal(msg.text || msg.caption).trim();
  const sess = await loadBotSession(chatId);
  sess.channel_id = channelId;
  if (!sess.parent_name) sess.parent_name = senderName;

  // Handle Receipt Photo / PDF Document
  if (sess.state === 'awaiting_receipt' && (Array.isArray(msg.photo) || msg.document)) {
    const fileObj = Array.isArray(msg.photo)
      ? msg.photo[msg.photo.length - 1]
      : msg.document;
    const fileId = strVal(fileObj?.file_id);
    const savedFile = fileId ? await downloadTelegramFile(botToken, fileId, msg.document ? '.pdf' : '.jpg') : null;
    if (!savedFile?.localUrl) {
      await sendMenuMessage(
        botToken,
        chatId,
        "⚠️ Chek faylini yuklab bo'lmadi. Iltimos, rasm yoki PDF faylini qaytadan yuboring."
      );
      return true;
    }
    const child = sess.active_student_id ? await loadChildFullContext(sess.active_student_id) : null;
    const months = Math.max(1, Number(sess.state_data?.monthsCovered || 1));
    const expectedAmount = child?.group?.monthlyPrice ? child.group.monthlyPrice * months : child?.debtSom || 0;
    const billingMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);

    const receiptId = crypto.randomUUID();
    const receiptIns = await sbRest(
      'POST',
      'payment_receipt_submissions',
      {
        id: receiptId,
        student_id: child?.studentId || null,
        group_id: child?.group?.id || null,
        teacher_id: child?.teachers?.[0]?.userId || null,
        parent_telegram_chat_id: chatId,
        parent_name: sess.parent_name || senderName,
        parent_phone: sess.linked_phone,
        amount_uzs: expectedAmount,
        billing_month: billingMonth,
        months_covered: months,
        is_prepayment: months > 1,
        receipt_url: savedFile.localUrl,
        receipt_storage_path: savedFile.storagePath || '',
        telegram_file_id: fileId,
        note: text || `${months} oylik to'lov cheki`,
        status: 'pending',
      },
      'return=minimal'
    );
    if (!receiptIns.ok) {
      await sendMenuMessage(
        botToken,
        chatId,
        "⚠️ Chekni bazaga saqlashda xatolik yuz berdi. Iltimos, bir ozdan so'ng qayta urinib ko'ring."
      );
      return true;
    }

    sess.state = 'idle';
    sess.state_data = {};
    await saveBotSession(sess);

    await notifyStaffUsers({
      studentId: child?.studentId,
      groupId: child?.group?.id,
      teacherIds: child?.teachers?.map((t) => t.userId) || [],
      type: 'payment_receipt',
      title: `Yangi to'lov cheki: ${child?.fullName || senderName}`,
      body: `${months} oy · ${expectedAmount.toLocaleString('uz-UZ')} so'm. Tasdiqlash uchun Moliya bo'limiga kiring.`,
      actionUrl: '/reception/finance',
    });

    await sendMenuMessage(
      botToken,
      chatId,
      "✅ Chekingiz qabul qilindi va Reception hamda ustozga yuborildi. Tasdiqlangach, sizga xabar beramiz!"
    );
    return true;
  }

  // Handle /start or /menu
  if (text === '/start' || text === '/menu') {
    sess.state = 'idle';
    await saveBotSession(sess);
    if (!sess.linked_phone && (!sess.linked_student_ids || sess.linked_student_ids.length === 0)) {
      await sendMenuMessage(
        botToken,
        chatId,
        "Assalomu alaykum! Blue o'quv markazi ota-ona botiga xush kelibsiz.\nFarzandingiz natijalari, davomati va to'lovlarini ko'rish uchun telefon raqamingizni yuboring:",
        PHONE_REQUEST_KEYBOARD
      );
      return true;
    }
    await sendMenuMessage(botToken, chatId, "Kerakli bo'limni tanlang:");
    return true;
  }

  // Handle shared VERIFIED contact for account linking (reject plain-text phone takeover!)
  const rawContactPhone = strVal(msg.contact?.phone_number);
  const contactOwnerMatches =
    Boolean(rawContactPhone) &&
    Number(msg.contact?.user_id || 0) > 0 &&
    Number(msg.contact?.user_id) === Number(msg.from?.id);
  const looksLikePhoneText = !rawContactPhone && (/^\+?[\d\s\-()]{7,18}$/.test(text) && digitsOnly(text).length >= 7);
  if (looksLikePhoneText && (sess.state === 'idle' || sess.state === 'add_child_phone' || !sess.linked_phone)) {
    await sendMenuMessage(
      botToken,
      chatId,
      "🔒 Xavfsizlik uchun telefon raqamni qo'lda yozmang — pastdagi «Telefon raqamni yuborish» tugmasini bosing (yoki Receptionga murojaat qiling).",
      PHONE_REQUEST_KEYBOARD
    );
    return true;
  }
  if (contactOwnerMatches && (sess.state === 'idle' || sess.state === 'add_child_phone' || !sess.linked_phone)) {
    const phone = rawContactPhone;
    const matches = await findStudentsByPhone(phone);
    if (matches.length > 0) {
      const mergedIds = Array.from(new Set([...(sess.linked_student_ids || []), ...matches.map((m) => m.userId)]));
      sess.linked_phone = phone;
      sess.linked_student_ids = mergedIds;
      sess.active_student_id = matches[0].userId;
      sess.state = 'idle';
      await saveBotSession(sess);
      await Promise.all(
        matches.map((m) => linkParentChatToStudent(m.userId, chatId, phone, sess.parent_name || senderName))
      );
      const listTxt = matches
        .map((m) => `• ${m.fullName}${m.isActive ? '' : " (oldin o'qigan)"}`)
        .join('\n');
      await sendMenuMessage(
        botToken,
        chatId,
        `✅ Raqamingiz tasdiqlandi! Bog'langan farzand(lar):\n${listTxt}\n\nQuyidagi menyudan foydalaning:`
      );
      return true;
    }

    // Check if returning lead
    const last9 = normalizeDigits(phone);
    const allLeads = await sbOptionalGet('leads?select=id,full_name,phone_normalized,interested_course,stage');
    const prevLead = allLeads.find((l) => last9 && normalizeDigits(l.phone_normalized).endsWith(last9));
    sess.linked_phone = phone;
    sess.state = 'idle';
    await saveBotSession(sess);
    await sendMenuMessage(
      botToken,
      chatId,
      prevLead
        ? `Sizning raqamingiz bazamizda so'rov sifatida topildi (${prevLead.full_name} — ${prevLead.interested_course || 'kurs'}). Reception tez orada bog'lanadi!`
        : "Bu raqam hozircha o'quvchilar bazasida topilmadi. Agar farzandingizni ro'yxatga qo'shmoqchi bo'lsangiz, ismini va qaysi kursga qiziqishini yozib yuboring — Reception darhol bog'lanadi!"
    );
    await notifyStaffUsers({
      type: 'lead_new',
      title: `Telegram bot: yangi raqam (${phone})`,
      body: `${senderName}${prevLead ? ` (avvalgi lid: ${prevLead.full_name})` : ' — bazada topilmadi'}`,
      actionUrl: '/reception/leads',
    });
    return true;
  }

  // Handle active parent -> Teacher direct chat relay!
  if (sess.state === 'chat_teacher' && sess.active_teacher_id && sess.active_student_id && text) {
    const child = await loadChildFullContext(sess.active_student_id);
    const teacherId = sess.active_teacher_id;
    const low = sess.active_student_id < teacherId ? sess.active_student_id : teacherId;
    const high = sess.active_student_id < teacherId ? teacherId : sess.active_student_id;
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
          {
            conversation_id: newConvId,
            user_low_id: low,
            user_high_id: high,
            last_message_at: new Date().toISOString(),
          },
          'return=representation'
        );
        if (convIns.ok) convId = strVal(convIns.data?.[0]?.conversation_id || newConvId);
      } else {
        await sbRest(
          'PATCH',
          `direct_conversations?conversation_id=eq.${encodeURIComponent(convId)}`,
          { last_message_at: new Date().toISOString() },
          'return=minimal'
        ).catch(() => {});
      }
    } catch {}
    const prefixedText = `[TG Ota-ona • ${sess.parent_name || senderName}]: ${text}`;
    const ins = await sbRest<any[]>(
      'POST',
      'direct_messages',
      {
        conversation_id: convId,
        sender_user_id: sess.active_student_id,
        recipient_user_id: teacherId,
        chat_key: chatKey,
        message_type: 'text',
        message_text: prefixedText,
        media_meta: {
          via: 'telegram_parent',
          telegramChatId: chatId,
          parentName: sess.parent_name || senderName,
          studentName: child?.fullName || '',
        },
      },
      'return=representation'
    );
    const row = Array.isArray(ins.data) ? ins.data[0] : ins.data;
    const nowParts = getTashkentTimeMeta();
    const staffUsers = await sbOptionalGet('users?is_active=neq.false&select=user_id,role');
    const monitorIds = staffUsers
      .filter((u) => ['reception', 'admin', 'director', 'owner'].includes(strVal(u.role).toLowerCase()))
      .map((u) => strVal(u.user_id))
      .filter((id) => isUUID(id));
    const wsTargets = Array.from(new Set([teacherId, ...monitorIds]));
    broadcastWsEvent(
      'chat:message',
      {
        id: strVal(row?.message_id || crypto.randomUUID()),
        chatKey: child?.displayCode || sess.active_student_id,
        peerChatKey: child?.displayCode || sess.active_student_id,
        isDirect: true,
        senderUuid: sess.active_student_id,
        senderName: `${child?.fullName || "O'quvchi"} (Ota-ona)`,
        text: prefixedText,
        createdAt: new Date().toISOString(),
        message: {
          id: strVal(row?.message_id || crypto.randomUUID()),
          chatId: child?.displayCode || sess.active_student_id,
          sender: `${child?.fullName || "O'quvchi"} (Ota-ona)`,
          senderId: sess.active_student_id,
          role: 'Ota-ona (TG)',
          mine: false,
          me: false,
          status: 'sent',
          text: prefixedText,
          type: 'text',
          date: nowParts.tashkentDateIso,
          time: nowParts.tashkentTimeStr,
          createdAt: new Date().toISOString(),
        },
      },
      wsTargets
    );
    await notifyStaffUsers({
      studentId: child?.studentId || sess.active_student_id,
      groupId: child?.group?.id || null,
      teacherIds: [teacherId],
      type: 'telegram_parent_msg',
      title: `Ota-ona (TG): ${child?.fullName || senderName}`,
      body: text.slice(0, 240),
      actionUrl: `/app/messages?chat=${encodeURIComponent(child?.displayCode || sess.active_student_id)}&tab=direct`,
    });
    await sendMenuMessage(botToken, chatId, "✅ Xabaringiz ustoz va nazorat bo'limiga yuborildi! Javob shu botga keladi.");
    return true;
  }

  // Handle active Reception / Schedule Change request
  if ((sess.state === 'chat_reception' || sess.state === 'change_request') && text) {
    const child = sess.active_student_id ? await loadChildFullContext(sess.active_student_id) : null;
    const reqType = sess.state === 'change_request' ? 'schedule_change' : 'support';
    await sbRest(
      'POST',
      'parent_change_requests',
      {
        id: crypto.randomUUID(),
        student_id: child?.studentId || null,
        group_id: child?.group?.id || null,
        parent_telegram_chat_id: chatId,
        parent_name: sess.parent_name || senderName,
        parent_phone: sess.linked_phone,
        request_type: reqType,
        message_text: text,
        status: 'open',
      },
      'return=minimal'
    ).catch(() => {});
    await sbRest(
      'POST',
      'parent_telegram_messages',
      {
        id: crypto.randomUUID(),
        chat_id: chatId,
        student_id: child?.studentId || null,
        group_id: child?.group?.id || null,
        channel_id: isUUID(channelId) ? channelId : null,
        branch_name: branchName || '',
        parent_name: sess.parent_name || senderName,
        parent_phone: sess.linked_phone || '',
        direction: 'inbound',
        message_type: reqType,
        message_text: text,
        telegram_message_id: String(msg.message_id || ''),
        is_read: false,
      },
      'return=minimal'
    ).catch(() => {});
    broadcastDataChanged('tickets', { action: 'parent_tg_inbound', chatId });
    sess.state = 'idle';
    await saveBotSession(sess);
    await notifyStaffUsers({
      studentId: child?.studentId,
      groupId: child?.group?.id,
      type: 'parent_request',
      title: `Ota-ona murojaati: ${child?.fullName || senderName}`,
      body: text,
      actionUrl: '/reception/messages?tab=parent_tg',
    });
    await sendMenuMessage(botToken, chatId, "✅ So'rovingiz Reception bo'limiga yuborildi. Tez orada shu botga javob berishadi!");
    return true;
  }

  // Menu Commands
  if (text === "📊 Farzandim natijasi") {
    if (!sess.active_student_id) {
      await sendMenuMessage(botToken, chatId, "Avval telefon raqamingizni yuboring:", PHONE_REQUEST_KEYBOARD);
      return true;
    }
    const c = await loadChildFullContext(sess.active_student_id);
    if (!c) {
      await sendMenuMessage(botToken, chatId, "O'quvchi ma'lumotlari topilmadi.");
      return true;
    }
    const dueDay = Number(c.paymentSettings?.monthly_due_day || 5);
    const dueText = c.paidUntilDate
      ? `To'lov amal qilish muddati: ${c.paidUntilDate}`
      : `Oylik to'lov sanasi: har oyning ${dueDay}-kuni`;
    const report = [
      `📊 ${c.fullName}${c.group ? ` (${c.group.code})` : ''}`,
      `⭐️ Reyting: ${c.ratingPct}%`,
      `📅 Davomat: ${c.attPct !== null ? `${c.attPct}%` : '—'} (Keldi: ${c.present}, Sababli: ${c.excused}, Besabab: ${c.unexcused})`,
      `📚 Uyga vazifa: ${c.hwTotal > 0 ? `${c.hwDone}/${c.hwTotal} (${c.hwPct}%)` : "Ma'lumot yo'q"}`,
      `🧠 Lug'at boyligi: ${c.vocabMastered} / ${c.vocabTotal} ta so'z o'zlashtirilgan`,
      c.weakTopic ? `⚠️ Oqsoqlanayotgan mavzu: ${c.weakTopic}` : '',
      c.weakWords.length > 0 ? `🔍 Qayta ko'rish kerak so'zlar: ${c.weakWords.join(', ')}` : '',
      `💰 Qarzdorlik: ${c.debtSom > 0 ? `${c.debtSom.toLocaleString('uz-UZ')} so'm` : "Yo'q (to'langan)"}`,
      `🗓 ${dueText}`,
    ]
      .filter(Boolean)
      .join('\n');
    await sendMenuMessage(botToken, chatId, report);
    return true;
  }

  if (text === "📅 Dars vaqti") {
    if (!sess.active_student_id) {
      await sendMenuMessage(botToken, chatId, "Avval telefon raqamingizni yuboring:", PHONE_REQUEST_KEYBOARD);
      return true;
    }
    const c = await loadChildFullContext(sess.active_student_id);
    if (!c?.group) {
      await sendMenuMessage(botToken, chatId, "Hozircha faol guruh biriktirilmagan.");
      return true;
    }
    const tList = c.teachers.map((t) => `• ${t.roleLabel}: ${t.fullName}`).join('\n');
    await sendMenuMessage(
      botToken,
      chatId,
      `📅 ${c.fullName} — ${c.group.code}\n🗓 Kunlar: ${c.group.schedLabel}\n⏰ Vaqt: ${c.group.startTime}–${c.group.endTime}\n🚪 Xona: ${c.group.room}\n📖 Joriy mavzu: ${c.group.currentUnit}\n\n${tList}`
    );
    return true;
  }

  if (text === "💳 To'lov qilish") {
    if (!sess.active_student_id) {
      await sendMenuMessage(botToken, chatId, "Avval telefon raqamingizni yuboring:", PHONE_REQUEST_KEYBOARD);
      return true;
    }
    const c = await loadChildFullContext(sess.active_student_id);
    const s = c?.paymentSettings;
    const card = strVal(s?.card_number);
    const holder = strVal(s?.card_holder);
    const bank = strVal(s?.bank_name);
    const instr = strVal(s?.instructions_uz || "To'lovni amalga oshirgach, chek suratini yuboring.");
    const monthly = c?.group?.monthlyPrice || 0;
    const cardText = card
      ? `💳 Markaz kartasi:\n${card}\n${holder ? `👤 ${holder}\n` : ''}${bank ? `🏦 ${bank}\n` : ''}`
      : "⚠️ Markaz kartasi hali Reception tomonidan kiritilmagan.";
    const dueDay = Number(s?.monthly_due_day || 5);
    const dueInfo = c?.paidUntilDate
      ? `Amal qilish muddati: ${c.paidUntilDate}`
      : `Oylik to'lov sanasi: har oyning ${dueDay}-kuni`;
    const info = [
      `💰 To'lov — ${c?.fullName || ''}`,
      monthly > 0 ? `Oylik to'lov: ${monthly.toLocaleString('uz-UZ')} so'm` : '',
      c?.debtSom ? `Qarzdorlik: ${c.debtSom.toLocaleString('uz-UZ')} so'm` : '',
      dueInfo,
      '',
      cardText,
      instr,
      '',
      "Necha oy uchun to'lov qildingiz? Tanlang va chekni yuboring:",
    ]
      .filter((x) => x !== undefined)
      .join('\n');

    await sendTgApi(botToken, 'sendMessage', {
      chat_id: chatId,
      text: info,
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✅ 1 oy (To'lov qildim)", callback_data: 'pay_months:1' },
            { text: "3 oy (Oldindan)", callback_data: 'pay_months:3' },
          ],
          [{ text: "6 oy (Oldindan)", callback_data: 'pay_months:6' }],
        ],
      },
    });
    return true;
  }

  if (text === "👨‍🏫 Ustozga yozish") {
    if (!sess.active_student_id) {
      await sendMenuMessage(botToken, chatId, "Avval telefon raqamingizni yuboring:", PHONE_REQUEST_KEYBOARD);
      return true;
    }
    const c = await loadChildFullContext(sess.active_student_id);
    const btns = (c?.teachers || []).map((t) => [
      { text: `${t.roleLabel}: ${t.fullName}`, callback_data: `ask_teacher:${t.userId}` },
    ]);
    btns.push([{ text: "📞 Support / Reception", callback_data: 'support_msg' }]);
    await sendTgApi(botToken, 'sendMessage', {
      chat_id: chatId,
      text: "Qaysi ustozga yozmoqchisiz? (Har bir xabaringiz ustozning chatiga tushadi)",
      reply_markup: { inline_keyboard: btns },
    });
    return true;
  }

  if (text === "🔄 Vaqt / guruh o'zgartirish") {
    sess.state = 'change_request';
    await saveBotSession(sess);
    await sendMenuMessage(
      botToken,
      chatId,
      "Qaysi vaqtga yoki guruhga o'tishni xohlaysiz? Sababi bilan yozing — Reception darhol ko'rib chiqadi."
    );
    return true;
  }

  if (text === "📞 Reception / Support") {
    sess.state = 'chat_reception';
    await saveBotSession(sess);
    await sendMenuMessage(botToken, chatId, "Savolingizni yozing — Reception / Support xodimlari javob beradi.");
    return true;
  }

  if (text === "➕ Bola qo'shish") {
    sess.state = 'add_child_phone';
    await saveBotSession(sess);
    await sendMenuMessage(
      botToken,
      chatId,
      "Yana bir farzandingizni bog'lash uchun uning yoki ota-onaning telefon raqamini yuboring:",
      PHONE_REQUEST_KEYBOARD
    );
    return true;
  }

  // Save any free-text message or reply to payment reminder straight into Reception's Telegram Inbox!
  if (text && !text.startsWith('/')) {
    const child = sess.active_student_id ? await loadChildFullContext(sess.active_student_id) : null;
    const isReply = Boolean(msg.reply_to_message);
    await sbRest(
      'POST',
      'parent_telegram_messages',
      {
        id: crypto.randomUUID(),
        chat_id: chatId,
        student_id: child?.studentId || null,
        group_id: child?.group?.id || null,
        channel_id: isUUID(channelId) ? channelId : null,
        branch_name: branchName || '',
        parent_name: sess.parent_name || senderName,
        parent_phone: sess.linked_phone || '',
        direction: 'inbound',
        message_type: isReply ? 'reminder_reply' : 'general',
        message_text: text,
        telegram_message_id: String(msg.message_id || ''),
        is_read: false,
      },
      'return=minimal'
    ).catch(() => {});
    broadcastDataChanged('tickets', { action: 'parent_tg_inbound', chatId });
    await notifyStaffUsers({
      studentId: child?.studentId,
      groupId: child?.group?.id,
      type: 'parent_request',
      title: `Ota-ona (TG): ${child?.fullName || sess.parent_name || senderName}`,
      body: text.slice(0, 240),
      actionUrl: '/reception/messages?tab=parent_tg',
    });
    await sendMenuMessage(
      botToken,
      chatId,
      "✅ Xabaringiz Reception bo'limiga yetkazildi. Tez orada shu yerga javob yozishadi!"
    );
    return true;
  }

  await sendMenuMessage(botToken, chatId, "Quyidagi tugmalardan birini tanlang:");
  return true;
}

export async function notifyParentReceiptDecisionTelegram(params: {
  chatId: string;
  approved: boolean;
  studentName: string;
  amountUzs: number;
  monthsCovered: number;
  paidUntilDate?: string;
  note?: string;
}): Promise<boolean> {
  if (!params.chatId) return false;
  const tgChannels = await sbOptionalGet(
    'lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token&order=updated_at.desc&limit=1'
  );
  const token = strVal(tgChannels[0]?.access_token);
  if (!token) return false;
  const msg = params.approved
    ? `✅ To'lovingiz tasdiqlandi!\n👤 ${params.studentName}\n💰 ${params.amountUzs.toLocaleString('uz-UZ')} so'm (${params.monthsCovered} oy)${params.paidUntilDate ? `\n📅 Keyingi to'lov: ${params.paidUntilDate}` : ''}`
    : `❌ To'lov cheki rad etildi.\n👤 ${params.studentName}${params.note ? `\nSabab: ${params.note}` : ''}\nIltimos, to'g'ri chekni qayta yuboring yoki Reception bilan bog'laning.`;
  const res = await sendTelegramBotMessage({ botToken: token, chatId: params.chatId, text: msg });
  return res.ok;
}

export async function relayTeacherReplyToParentTelegram(params: {
  studentId: string;
  teacherName: string;
  text: string;
}): Promise<boolean> {
  if (!isUUID(params.studentId) || !params.text) return false;
  const contacts = await sbOptionalGet(
    `student_parent_contacts?student_id=eq.${encodeURIComponent(params.studentId)}&select=parent_telegram_chat_id&limit=1`
  );
  const chatId = strVal(contacts[0]?.parent_telegram_chat_id);
  if (!chatId) return false;
  const tgChannels = await sbOptionalGet(
    'lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token&order=updated_at.desc&limit=1'
  );
  const token = strVal(tgChannels[0]?.access_token);
  if (!token) return false;
  const res = await sendTelegramBotMessage({
    botToken: token,
    chatId,
    text: `👨‍🏫 ${cleanName(params.teacherName, 'Ustoz')}:\n${params.text}`,
  });
  return res.ok;
}

let pollingTimer: NodeJS.Timeout | null = null;
let isPollingBusy = false;
const lastUpdateOffsetByChannel = new Map<string, number>();

export function startTelegramBotPollingLoop(): void {
  if (pollingTimer) return;
  pollingTimer = setInterval(async () => {
    if (isPollingBusy) return;
    isPollingBusy = true;
    try {
      const channels = await sbOptionalGet(
        'lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id,branch_name,access_token'
      );
      for (const ch of channels) {
        const token = strVal(ch.access_token);
        const cid = strVal(ch.id);
        if (!token || !cid) continue;
        const offset = (lastUpdateOffsetByChannel.get(cid) || 0) + 1;
        const resp = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?timeout=0&limit=15&offset=${offset}`,
          { signal: AbortSignal.timeout(5000) }
        ).catch(() => null);
        if (!resp || !resp.ok) continue;
        const json: any = await resp.json().catch(() => null);
        if (!json?.ok || !Array.isArray(json.result)) continue;
        for (const upd of json.result) {
          const uid = Number(upd.update_id || 0);
          if (uid > (lastUpdateOffsetByChannel.get(cid) || 0)) {
            lastUpdateOffsetByChannel.set(cid, uid);
          }
          await processParentTelegramUpdate({
            botToken: token,
            channelId: cid,
            branchName: strVal(ch.branch_name || 'Asosiy filial'),
            update: upd,
          }).catch(() => {});
        }
      }
    } catch {
      // silent retry on next tick
    } finally {
      isPollingBusy = false;
    }
  }, 5000);
}

