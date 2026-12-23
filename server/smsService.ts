/**
 * Unified Blue SMS Gateway Service
 * Provider priority:
 *   1) Android Traccar SMS Gateway (sequential queue with 3000ms anti-spam gap)
 *   2) Eskiz.uz (cached JWT token)
 *   3) PlayMobile
 *   4) Safe keyless fallback (`simulated_queued`) persisted to public.sms_delivery_logs
 *
 * Uses `sbRest` exclusively for full Supabase + Self-Hosted PostgreSQL compatibility.
 */
import crypto from 'node:crypto';
import { sbRest, strVal } from './supabaseFallbackHelpers.ts';

export type SmsProviderName = 'traccar' | 'eskiz' | 'playmobile' | 'console';

export type SmsType =
  | 'credentials'
  | 'password_reset'
  | 'absence_alert'
  | 'tuition_reminder'
  | 'support_booking'
  | 'trial_invite'
  | 'trial_reminder'
  | 'custom';

export type SmsDeliveryStatus = 'sent' | 'queued' | 'simulated_queued' | 'failed';

export interface SendSmsParams {
  phone: string;
  message: string;
  smsType?: SmsType;
  recipientUserId?: string | null;
  createdBy?: string | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  traccarDelayMs?: number;
  skipDbLog?: boolean;
}

export interface SendSmsResult {
  ok: boolean;
  logId: string | null;
  phone: string;
  provider: SmsProviderName;
  status: SmsDeliveryStatus;
  messagePreview: string;
  providerResponse: string;
  error?: string;
}

const DEFAULT_TRACCAR_URL = 'https://www.traccar.org/sms/';
const TRACCAR_QUEUE_GAP_MS = 3000;

let traccarQueueTail: Promise<void> = Promise.resolve();
let lastTraccarSentAt = 0;

let cachedEskizToken = '';
let cachedEskizTokenExpiresAt = 0;

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueTraccar<T>(gapMs: number, task: () => Promise<T>): Promise<T> {
  const run = async () => {
    const elapsed = Date.now() - lastTraccarSentAt;
    if (lastTraccarSentAt > 0 && elapsed < gapMs) {
      await sleepMs(gapMs - elapsed);
    }
    try {
      return await task();
    } finally {
      lastTraccarSentAt = Date.now();
    }
  };
  const next = traccarQueueTail.then(run, run);
  traccarQueueTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function resetSmsInternalStateForTests(): void {
  lastTraccarSentAt = 0;
  cachedEskizToken = '';
  cachedEskizTokenExpiresAt = 0;
}

/**
 * Normalizes any Uzbekistan phone number into canonical `+998XXXXXXXXX` format.
 */
export function normalizeUzPhone(rawPhone: unknown): string {
  const raw = strVal(rawPhone);
  if (!raw) return '';
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 9) {
    return `+998${digits}`;
  }
  if (digits.length === 10 && digits.startsWith('8')) {
    return `+998${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('998')) {
    return `+${digits}`;
  }
  if (digits.length === 13 && digits.startsWith('0998')) {
    return `+${digits.slice(1)}`;
  }
  if (raw.startsWith('+') && digits.length >= 10) {
    return `+${digits}`;
  }
  if (digits.length > 9 && digits.startsWith('998')) {
    return `+${digits.slice(0, 12)}`;
  }
  return digits.length >= 9 ? `+998${digits.slice(-9)}` : '';
}

export function generateStrongTempPassword(length = 8): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const targetLen = Math.max(8, length);
  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    digits[crypto.randomInt(digits.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function resolveSmsProvider(env: NodeJS.ProcessEnv = process.env): SmsProviderName {
  const explicit = strVal(env.SMS_PROVIDER).toLowerCase();
  const hasTraccar = Boolean(strVal(env.TRACCAR_SMS_TOKEN) || strVal(env.TRACCAR_SMS_URL));
  const hasEskiz = Boolean(strVal(env.ESKIZ_EMAIL) && strVal(env.ESKIZ_PASSWORD));
  const hasPlaymobile = Boolean(strVal(env.PLAYMOBILE_LOGIN) && strVal(env.PLAYMOBILE_PASSWORD));

  if (explicit === 'traccar') return hasTraccar ? 'traccar' : 'console';
  if (explicit === 'eskiz') return hasEskiz ? 'eskiz' : 'console';
  if (explicit === 'playmobile') return hasPlaymobile ? 'playmobile' : 'console';
  if (explicit === 'console') return 'console';

  if (hasTraccar) return 'traccar';
  if (hasEskiz) return 'eskiz';
  if (hasPlaymobile) return 'playmobile';
  return 'console';
}

export function buildSmsTemplate(
  type: SmsType,
  vars: {
    loginUrl?: string;
    displayCode?: string;
    tempPassword?: string;
    studentName?: string;
    groupCode?: string;
    date?: string;
    time?: string;
    room?: string;
    supportTeacherName?: string;
    topic?: string;
    amountUzs?: number | string;
    customMessage?: string;
  }
): string {
  const loginUrl =
    strVal(vars.loginUrl) ||
    strVal(process.env.APP_URL) ||
    'https://blue.edu.uz/login';

  switch (type) {
    case 'credentials':
      return `Blue platformasiga xush kelibsiz! Kirish: ${loginUrl} | ID: ${strVal(vars.displayCode)} | Parol: ${strVal(vars.tempPassword)}`;
    case 'password_reset':
      return `Blue parolingiz yangilandi. ID: ${strVal(vars.displayCode)} | Yangi parol: ${strVal(vars.tempPassword)}`;
    case 'absence_alert':
      return `Assalomu alaykum! Blue o'quv markazi: ${strVal(vars.studentName) || "O'quvchi"} bugungi (${strVal(vars.date) || 'bugun'}) ${strVal(vars.groupCode) || ''} darsiga kelmadi. Iltimos, sababini ma'lum qiling.`;
    case 'tuition_reminder':
      return `Assalomu alaykum! Blue o'quv markazi: ${strVal(vars.studentName) || "O'quvchi"} (${strVal(vars.groupCode) || ''}) uchun oylik to'lov eslatmasi${vars.amountUzs ? `: ${vars.amountUzs} so'm` : ''}.`;
    case 'support_booking':
      return `Blue Support: ${strVal(vars.studentName) || "O'quvchi"} uchun qo'shimcha dars belgilandi. Sana: ${strVal(vars.date)} ${strVal(vars.time)}, Xona: ${strVal(vars.room) || 'Support xona'}${vars.topic ? `, Mavzu: ${strVal(vars.topic)}` : ''}.`;
    case 'trial_invite':
      return `Blue: ${strVal(vars.studentName) || "Hurmatli mijoz"}, siz sinov darsiga taklif etildingiz. Sana: ${strVal(vars.date)} ${strVal(vars.time)}${vars.groupCode ? `, Guruh: ${strVal(vars.groupCode)}` : ''}.`;
    case 'custom':
    default:
      return strVal(vars.customMessage);
  }
}

export function buildTraccarRequest(
  phone: string,
  message: string,
  env: NodeJS.ProcessEnv = process.env
): {
  url: string;
  headers: Record<string, string>;
  body: { to: string; message: string };
} {
  const url = strVal(env.TRACCAR_SMS_URL) || DEFAULT_TRACCAR_URL;
  const token = strVal(env.TRACCAR_SMS_TOKEN);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = token;
  }
  return {
    url,
    headers,
    body: {
      to: normalizeUzPhone(phone),
      message: strVal(message),
    },
  };
}

async function dispatchTraccar(
  phone: string,
  message: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
  gapMs: number
): Promise<{ ok: boolean; status: SmsDeliveryStatus; providerResponse: string }> {
  const req = buildTraccarRequest(phone, message, env);
  return enqueueTraccar(gapMs, async () => {
    try {
      const resp = await fetchImpl(req.url, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await resp.text().catch(() => '');
      if (resp.ok) {
        return {
          ok: true,
          status: 'sent',
          providerResponse: text.slice(0, 400) || `HTTP ${resp.status}`,
        };
      }
      return {
        ok: false,
        status: 'failed',
        providerResponse: `HTTP ${resp.status}: ${text.slice(0, 320)}`,
      };
    } catch (err: any) {
      return {
        ok: false,
        status: 'failed',
        providerResponse: String(err?.message || err || 'Traccar network error').slice(0, 320),
      };
    }
  });
}

async function getEskizToken(
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch
): Promise<string> {
  if (cachedEskizToken && Date.now() < cachedEskizTokenExpiresAt) {
    return cachedEskizToken;
  }
  const email = strVal(env.ESKIZ_EMAIL);
  const password = strVal(env.ESKIZ_PASSWORD);
  if (!email || !password) return '';
  const form = new URLSearchParams({ email, password });
  const resp = await fetchImpl('https://notify.eskiz.uz/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return '';
  const json: any = await resp.json().catch(() => null);
  const tok = strVal(json?.data?.token);
  if (tok) {
    cachedEskizToken = tok;
    cachedEskizTokenExpiresAt = Date.now() + 20 * 24 * 60 * 60 * 1000;
  }
  return tok;
}

async function dispatchEskiz(
  phone: string,
  message: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; status: SmsDeliveryStatus; providerResponse: string }> {
  try {
    const token = await getEskizToken(env, fetchImpl);
    if (!token) {
      return { ok: false, status: 'failed', providerResponse: 'Eskiz auth token olinmadi' };
    }
    const mobile = phone.replace(/^\+/, '');
    const form = new URLSearchParams({
      mobile_phone: mobile,
      message,
      from: strVal(env.ESKIZ_FROM) || '4546',
    });
    const resp = await fetchImpl('https://notify.eskiz.uz/api/message/sms/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await resp.text().catch(() => '');
    if (resp.ok) {
      return { ok: true, status: 'sent', providerResponse: text.slice(0, 400) || `HTTP ${resp.status}` };
    }
    if (resp.status === 401) {
      cachedEskizToken = '';
      cachedEskizTokenExpiresAt = 0;
    }
    return { ok: false, status: 'failed', providerResponse: `HTTP ${resp.status}: ${text.slice(0, 320)}` };
  } catch (err: any) {
    return {
      ok: false,
      status: 'failed',
      providerResponse: String(err?.message || err || 'Eskiz network error').slice(0, 320),
    };
  }
}

async function dispatchPlayMobile(
  phone: string,
  message: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; status: SmsDeliveryStatus; providerResponse: string }> {
  try {
    const login = strVal(env.PLAYMOBILE_LOGIN);
    const password = strVal(env.PLAYMOBILE_PASSWORD);
    const originator = strVal(env.PLAYMOBILE_ORIGINATOR) || '3700';
    const basic = Buffer.from(`${login}:${password}`).toString('base64');
    const recipient = phone.replace(/^\+/, '');
    const payload = {
      messages: [
        {
          recipient,
          'message-id': `blue-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          sms: {
            originator,
            content: { text: message },
          },
        },
      ],
    };
    const resp = await fetchImpl('https://send.smsxabar.uz/broker-api/send', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await resp.text().catch(() => '');
    if (resp.ok) {
      return { ok: true, status: 'sent', providerResponse: text.slice(0, 400) || `HTTP ${resp.status}` };
    }
    return { ok: false, status: 'failed', providerResponse: `HTTP ${resp.status}: ${text.slice(0, 320)}` };
  } catch (err: any) {
    return {
      ok: false,
      status: 'failed',
      providerResponse: String(err?.message || err || 'PlayMobile network error').slice(0, 320),
    };
  }
}

export async function sendSms(params: SendSmsParams): Promise<SendSmsResult> {
  const env = params.env || process.env;
  const fetchImpl = params.fetchImpl || fetch;
  const normalizedPhone = normalizeUzPhone(params.phone);
  const message = strVal(params.message);
  const smsType: SmsType = params.smsType || 'custom';
  const provider = resolveSmsProvider(env);

  if (!normalizedPhone) {
    return {
      ok: false,
      logId: null,
      phone: strVal(params.phone),
      provider,
      status: 'failed',
      messagePreview: message.slice(0, 280),
      providerResponse: "Telefon raqami noto'g'ri formatda",
      error: "To'g'ri O'zbekiston telefon raqamini kiriting (+998XXXXXXXXX)",
    };
  }
  if (!message) {
    return {
      ok: false,
      logId: null,
      phone: normalizedPhone,
      provider,
      status: 'failed',
      messagePreview: '',
      providerResponse: "SMS matni bo'sh",
      error: 'SMS matnini kiriting',
    };
  }

  let status: SmsDeliveryStatus = 'simulated_queued';
  let providerResponse = 'SMS provayder kaliti kiritilmagan (xavfsiz navbat rejimi)';
  let ok = true;

  if (provider === 'traccar') {
    const gapMs = params.traccarDelayMs !== undefined ? params.traccarDelayMs : TRACCAR_QUEUE_GAP_MS;
    const dispatched = await dispatchTraccar(normalizedPhone, message, env, fetchImpl, gapMs);
    ok = dispatched.ok;
    status = dispatched.status;
    providerResponse = dispatched.providerResponse;
  } else if (provider === 'eskiz') {
    const dispatched = await dispatchEskiz(normalizedPhone, message, env, fetchImpl);
    ok = dispatched.ok;
    status = dispatched.status;
    providerResponse = dispatched.providerResponse;
  } else if (provider === 'playmobile') {
    const dispatched = await dispatchPlayMobile(normalizedPhone, message, env, fetchImpl);
    ok = dispatched.ok;
    status = dispatched.status;
    providerResponse = dispatched.providerResponse;
  } else {
    status = 'simulated_queued';
    ok = true;
  }

  const messagePreview = message.slice(0, 500);
  let logId: string | null = null;

  if (!params.skipDbLog) {
    const rowPayload: Record<string, any> = {
      phone: normalizedPhone,
      sms_type: smsType,
      message_preview: messagePreview,
      provider,
      status,
      provider_response: providerResponse,
    };
    if (params.recipientUserId) rowPayload.recipient_user_id = params.recipientUserId;
    if (params.createdBy) rowPayload.created_by = params.createdBy;

    const ins = await sbRest<any[]>('POST', 'sms_delivery_logs', rowPayload, 'return=representation').catch(() => ({
      ok: false,
      status: 500,
      data: null,
      errorText: '',
    }));
    if (ins.ok && Array.isArray(ins.data) && ins.data[0]?.id) {
      logId = strVal(ins.data[0].id);
    }
  }

  return {
    ok,
    logId,
    phone: normalizedPhone,
    provider,
    status,
    messagePreview,
    providerResponse,
    ...(ok ? {} : { error: providerResponse || "SMS yuborib bo'lmadi" }),
  };
}

export async function retrySmsLog(
  logId: string,
  actorUserId?: string | null,
  options?: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; traccarDelayMs?: number }
): Promise<SendSmsResult & { found: boolean }> {
  const cleanId = strVal(logId);
  if (!cleanId) {
    return {
      found: false,
      ok: false,
      logId: null,
      phone: '',
      provider: resolveSmsProvider(options?.env),
      status: 'failed',
      messagePreview: '',
      providerResponse: 'SMS yozuvi ID kiritilmadi',
      error: 'SMS yozuvi topilmadi',
    };
  }

  const existingRes = await sbRest<any[]>(
    'GET',
    `sms_delivery_logs?id=eq.${encodeURIComponent(cleanId)}&select=*&limit=1`
  );
  const row = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data[0] : null;
  if (!row) {
    return {
      found: false,
      ok: false,
      logId: cleanId,
      phone: '',
      provider: resolveSmsProvider(options?.env),
      status: 'failed',
      messagePreview: '',
      providerResponse: 'SMS yozuvi topilmadi',
      error: 'SMS yozuvi topilmadi',
    };
  }

  const resent = await sendSms({
    phone: strVal(row.phone),
    message: strVal(row.message_preview),
    smsType: (strVal(row.sms_type) as SmsType) || 'custom',
    recipientUserId: row.recipient_user_id || null,
    createdBy: actorUserId || row.created_by || null,
    env: options?.env,
    fetchImpl: options?.fetchImpl,
    traccarDelayMs: options?.traccarDelayMs,
    skipDbLog: true,
  });

  await sbRest(
    'PATCH',
    `sms_delivery_logs?id=eq.${encodeURIComponent(cleanId)}`,
    {
      provider: resent.provider,
      status: resent.status,
      provider_response: resent.providerResponse,
    },
    'return=minimal'
  ).catch(() => {});

  return {
    ...resent,
    logId: cleanId,
    found: true,
  };
}

export async function sendTelegramBotMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
}): Promise<{ ok: boolean; status: string; messageId?: number; error?: string }> {
  const token = strVal(params.botToken);
  const chatId = strVal(params.chatId);
  const text = strVal(params.text);
  if (!token) {
    return { ok: false, status: 'not_configured', error: 'Telegram Bot Token sozlanmagan.' };
  }
  if (!chatId) {
    return { ok: false, status: 'missing_chat_id', error: 'Foydalanuvchi Telegram Chat ID kiritilmagan.' };
  }
  if (!text) {
    return { ok: false, status: 'empty_text', error: 'Xabar matni bo‘sh.' };
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10000),
    });
    const json: any = await resp.json().catch(() => ({}));
    if (resp.ok && json?.ok) {
      return {
        ok: true,
        status: 'sent',
        messageId: json?.result?.message_id,
      };
    }
    return {
      ok: false,
      status: 'failed',
      error: strVal(json?.description || `Telegram HTTP ${resp.status}`),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 'network_error',
      error: strVal(err?.message || 'Telegram serveriga ulanib bo‘lmadi.'),
    };
  }
}
