/**
 * Blue Education — Universal Telegram Security & Password Delivery Bot
 *
 * Works for EVERY role (Student, Parent, Teacher, Support, Reception, Director, Admin).
 * Flow:
 *  1. User opens the center's Telegram bot and sends /start -> bot replies with
 *     a native `request_contact: true` button ("Raqamni ulash").
 *  2. User taps it -> Telegram sends `msg.contact`. We STRICTLY verify
 *     `msg.contact.user_id === msg.from.id` to prevent spoofing someone else's phone.
 *  3. Matches last 9 digits against `public.users.phone` (any active role).
 *  4. Stores `telegram_chat_id`, `telegram_handle`, `telegram_linked_at` on `public.users`.
 *  5. Every password change or reset sends an instant real security message directly
 *     to `users.telegram_chat_id` (returns honest delivery status — never fakes).
 */

import type { Express, Request, Response } from 'express';
import {
  digitsOnly,
  firstNonEmpty,
  isUUID,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { sendTelegramBotMessage } from './smsService.ts';

async function sendTgJson(botToken: string, method: string, payload: Record<string, any>) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

export async function getActiveCenterBot(): Promise<{ botToken: string; displayName: string; botUsername: string }> {
  const rows = await sbOptionalGet(
    `lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token,display_name&order=updated_at.desc&limit=1`
  );
  const botToken = strVal(rows[0]?.access_token);
  const displayName = strVal(rows[0]?.display_name);
  const botUsername = displayName.startsWith('@') ? displayName.slice(1).trim() : '';
  return { botToken, displayName, botUsername };
}

/**
 * Handles `/start`, `/unlink`, and `msg.contact` phone-linking for ANY Blue user.
 * Returns `true` if the update was handled by the Security Bot.
 */
export async function handleTelegramSecurityLinkUpdate(params: {
  botToken: string;
  update: any;
}): Promise<boolean> {
  const { botToken, update } = params;
  if (!botToken || !update) return false;
  const msg = update.message;
  if (!msg || !msg.from) return false;

  const chatId = strVal(msg.chat?.id || msg.from?.id);
  const fromId = strVal(msg.from?.id);
  if (!chatId) return false;
  const text = strVal(msg.text).trim();
  const handle = strVal(msg.from?.username) ? `@${strVal(msg.from.username)}` : '';

  // 1. Contact shared -> STRICT anti-spoofing check + link ANY matching user
  if (msg.contact && msg.contact.phone_number) {
    const contactUserId = strVal(msg.contact.user_id);
    if (!contactUserId || contactUserId !== fromId) {
      await sendTgJson(botToken, 'sendMessage', {
        chat_id: chatId,
        text: "⚠️ Xavfsizlik uchun faqat o'zingizning shaxsiy telefon raqamingizni tugma orqali yuboring.",
      });
      return true;
    }

    const tail9 = digitsOnly(msg.contact.phone_number).slice(-9);
    if (tail9.length < 9) {
      await sendTgJson(botToken, 'sendMessage', {
        chat_id: chatId,
        text: "⚠️ Telefon raqami noto'g'ri formatda. Qaytadan urinib ko'ring.",
      });
      return true;
    }

    const allUsers = await sbOptionalGet(
      'users?is_active=eq.true&select=user_id,display_code,full_name,role,phone'
    );
    const matched = allUsers.filter((u) => digitsOnly(u.phone).slice(-9) === tail9);

    if (matched.length === 0) {
      await sendTgJson(botToken, 'sendMessage', {
        chat_id: chatId,
        text:
          "Bu telefon raqam Blue tizimidagi hech bir akkauntga biriktirilmagan.\n" +
          "Agar siz o'quvchi, ota-ona yoki xodim bo'lsangiz — markaz qabulxonasiga murojaat qilib raqamingizni bazaga qo'shtiring.",
      });
      return true;
    }

    const nowIso = new Date().toISOString();
    const linkedLines: string[] = [];
    for (const u of matched) {
      await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(strVal(u.user_id))}`,
        {
          telegram_chat_id: chatId,
          ...(handle ? { telegram_handle: handle } : {}),
          telegram_linked_at: nowIso,
          updated_at: nowIso,
        },
        'return=minimal'
      ).catch(() => {});
      linkedLines.push(`• ${strVal(u.full_name)} — Doimiy ID: ${strVal(u.display_code)} · Tel: ${strVal(u.phone)}`);
    }

    await sendTgJson(botToken, 'sendMessage', {
      chat_id: chatId,
      reply_markup: { remove_keyboard: true },
      text:
        `✅ Telegram xavfsizlik kanali ulandi!\n\n` +
        `${linkedLines.join('\n')}\n\n` +
        `ID raqamingiz o'zgarmasdir. Har safar parol o'zgartirilganda yoki tiklanganda doimiy ID va yangi parol xabari shu yerga yuboriladi.\n` +
        `Aloqani uzish: /unlink`,
    });
    return true;
  }

  // 2. /unlink -> disconnect safely
  if (text === '/unlink') {
    const linkedUsers = await sbOptionalGet(
      `users?telegram_chat_id=eq.${encodeURIComponent(chatId)}&select=user_id,full_name`
    );
    for (const u of linkedUsers) {
      await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(strVal(u.user_id))}`,
        { telegram_chat_id: '', telegram_linked_at: null },
        'return=minimal'
      ).catch(() => {});
    }
    await sendTgJson(botToken, 'sendMessage', {
      chat_id: chatId,
      text: linkedUsers.length > 0
        ? "Telegram xavfsizlik aloqasi uzildi. Qayta ulash uchun /start bosing."
        : "Bu Telegram akkaunt hech qaysi profilga ulanmagan.",
    });
    return true;
  }

  // 3. /start (including deep-link `/start link` or `/start security`)
  if (text === '/start' || text.startsWith('/start ')) {
    await sendTgJson(botToken, 'sendMessage', {
      chat_id: chatId,
      text:
        "🔐 Blue Education — Xavfsizlik va Parol Boti\n\n" +
        "Akkauntingizni ulash uchun pastdagi «📱 Raqamni ulash» tugmasini bosing.\n" +
        "Ulanganingizdan so'ng parol o'zgartirilganda yoki tiklanganda xabarlar darhol shu yerga yuboriladi.",
      reply_markup: {
        keyboard: [[{ text: '📱 Raqamni ulash', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });
    return true;
  }

  return false;
}

/**
 * Automatically delivers password change / reset notifications to ANY user's
 * linked `users.telegram_chat_id`. Never fakes delivery!
 */
export async function notifyUserPasswordEventTelegram(params: {
  userId: string;
  eventType: 'changed' | 'reset' | 'created';
  newPassword?: string;
}): Promise<{ ok: boolean; status: string; error?: string }> {
  try {
    if (!isUUID(strVal(params.userId))) {
      return { ok: false, status: 'invalid_user' };
    }
    const [uRows, bot] = await Promise.all([
      sbOptionalGet(
        `users?user_id=eq.${encodeURIComponent(params.userId)}&select=user_id,display_code,full_name,telegram_chat_id&limit=1`
      ),
      getActiveCenterBot(),
    ]);
    const user = uRows[0];
    if (!user) return { ok: false, status: 'user_not_found' };
    const chatId = strVal(user.telegram_chat_id).trim();
    if (!bot.botToken) return { ok: false, status: 'bot_not_configured', error: 'Telegram bot ulanmagan.' };
    if (!chatId) return { ok: false, status: 'user_not_linked', error: "Foydalanuvchi Telegram botga raqamini ulamagan." };

    const timeStr = new Date().toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' });
    const displayCode = strVal(user.display_code);
    const fullName = firstNonEmpty(user.full_name, 'Foydalanuvchi');

    let text = '';
    if (params.eventType === 'reset') {
      text =
        `🔐 Blue — Parolingiz tiklandi\n\n` +
        `👤 ${fullName}\n` +
        `🆔 Login ID: ${displayCode}\n` +
        (params.newPassword ? `🔑 Yangi parol: ${params.newPassword}\n` : '') +
        `🕒 Vaqt: ${timeStr}\n\n` +
        `Agar bu amal sizning so'rovingiz bo'lmasa, darhol markaz ma'muriyatiga xabar bering.`;
    } else if (params.eventType === 'created') {
      text =
        `✅ Blue — Akkauntingiz yaratildi\n\n` +
        `👤 ${fullName}\n` +
        `🆔 Login ID: ${displayCode}\n` +
        (params.newPassword ? `🔑 Parol: ${params.newPassword}\n` : '') +
        `🕒 Vaqt: ${timeStr}`;
    } else {
      text =
        `🔐 Blue — Parolingiz o'zgartirildi\n\n` +
        `👤 ${fullName} (ID: ${displayCode})\n` +
        `🕒 Vaqt: ${timeStr}\n\n` +
        `Agar buni siz bajarmagan bo'lsangiz, darhol qabulxona yoki rahbariyatga xabar bering.`;
    }

    const res = await sendTelegramBotMessage({ botToken: bot.botToken, chatId, text });
    if (!res.ok) return { ok: false, status: 'send_failed', error: res.error };
    return { ok: true, status: 'sent' };
  } catch (err: any) {
    return { ok: false, status: 'error', error: strVal(err?.message) };
  }
}

export function registerTelegramSecurityRoutes(
  app: Express,
  deps: { verifyBearerWithGo: (authHeader: string) => Promise<any | null> }
): void {
  app.get('/api/auth/telegram-status', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });

    const uid = strVal(actor.uuid);
    const [uRows, bot] = await Promise.all([
      isUUID(uid)
        ? sbOptionalGet(
            `users?user_id=eq.${encodeURIComponent(uid)}&select=telegram_chat_id,telegram_handle,telegram_linked_at,phone&limit=1`
          )
        : Promise.resolve([]),
      getActiveCenterBot(),
    ]);
    const u = uRows[0] || {};
    const linked = Boolean(strVal(u.telegram_chat_id).trim());
    return res.json({
      ok: true,
      linked,
      telegramHandle: strVal(u.telegram_handle),
      linkedAt: u.telegram_linked_at || null,
      botConfigured: Boolean(bot.botToken),
      botUsername: bot.botUsername,
      botDeepLink: bot.botUsername ? `https://t.me/${bot.botUsername}?start=link` : '',
    });
  });
}

