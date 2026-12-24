/**
 * Blue Education — Multi-Center Webhooks, Channels & Leads Inbox API Routes
 *
 * Security & Multi-Center Guarantees:
 * - Zero hardcoded tokens or per-center .env configs: every center connects its own
 *   Instagram Page, Telegram Bot, and Website intake inside `public.lead_channels`.
 * - All DB queries go exclusively through `sbRest` / `sbOptionalGet` (zero raw `/rest/v1/`).
 * - Channel secrets (`access_token`) are ALWAYS masked (`****1234`) in API responses.
 * - Meta webhook verifies `hub.verify_token` and optional `X-Hub-Signature-256` HMAC using raw body.
 * - Multi-center isolation: incoming leads are strictly routed to the channel's `branch_name`
 *   and notifications/WS events are sent ONLY to Reception/Admin users of that branch.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  digitsOnly,
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isUUID,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import {
  hashPasswordBcrypt,
  isReceptionOrAdminRole,
  nextRoleDisplayCode,
} from './supabaseFallback.ts';
import {
  buildSmsTemplate,
  generateStrongTempPassword,
  normalizeUzPhone,
  sendSms,
} from './smsService.ts';
import { broadcastDataChanged, broadcastWsEvent } from './wsHub.ts';
import { sendTelegramBotMessage } from './smsService.ts';
import { computeBusinessSlaDueAt } from './migrationAndTelephonyRoutes.ts';
import { generateCenterScopedId } from './centersAndTestsRoutes.ts';
import { validateLeadStageTransition } from './leadStateMachine.ts';
import { processParentTelegramUpdate } from './parentTelegramBot.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface LeadsRoutesDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const VALID_CHANNEL_TYPES = new Set(['instagram_ads', 'instagram_dm', 'telegram_bot', 'website']);
const VALID_LEAD_SOURCES = new Set(['instagram', 'telegram', 'website', 'phone', 'walk_in']);
const VALID_LEAD_STAGES = new Set([
  'new',
  'contacted',
  'trial_booked',
  'trial_attended',
  'payment_pending',
  'enrolled',
  'lost',
]);

export function normalizeLeadStage(raw: unknown): string {
  const s = strVal(raw).toLowerCase().trim();
  if (s === 'callback') return 'contacted';
  if (s === 'trial') return 'trial_booked';
  return VALID_LEAD_STAGES.has(s) ? s : 'new';
}

export const LOST_REASON_PRESETS = [
  'Narxi qimmat',
  "Vaqti to'g'ri kelmadi",
  'Joylashuv uzoq',
  "Onlayn kurs yo'q",
  'Raqobatchiga ketdi',
  'Javob bermadi',
  'Boshqa',
];

function computeTashkentIso(dateStr: string, timeStr: string): string | null {
  const d = strVal(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = strVal(timeStr).match(/^(\d{1,2}):(\d{2})/);
  if (!d || !t) return null;
  const hh = String(t[1]).padStart(2, '0');
  const mm = String(t[2]).padStart(2, '0');
  const parsed = new Date(`${d[1]}-${d[2]}-${d[3]}T${hh}:${mm}:00+05:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
const VALID_LEAD_OUTCOMES = new Set([
  'answered',
  'no_answer',
  'busy',
  'thinking',
  'trial_agreed',
  'declined',
]);

// Lightweight in-memory rate limiter for public website intake webhooks
const intakeRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkIntakeRateLimit(ip: string, maxReq = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const cur = intakeRateBuckets.get(key);
  if (!cur || cur.resetAt <= now) {
    intakeRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (cur.count >= maxReq) return false;
  cur.count += 1;
  return true;
}

export function maskSecretToken(token: unknown): string {
  const raw = strVal(token);
  if (!raw) return '';
  if (raw.length <= 4) return '****';
  return `****${raw.slice(-4)}`;
}

export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string,
  appSecret: string
): boolean {
  if (!appSecret) return true;
  const sig = strVal(signatureHeader);
  if (!sig.startsWith('sha256=')) return false;
  const providedHex = sig.slice(7).trim();
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(providedHex, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveChannelBranchForMetaPage(
  channels: Array<Record<string, any>>,
  pageId: string
): Record<string, any> | null {
  const cleanPageId = strVal(pageId);
  if (!cleanPageId) return null;
  for (const ch of channels || []) {
    if (ch.is_active === false) continue;
    const type = strVal(ch.channel_type).toLowerCase();
    if (type !== 'instagram_ads' && type !== 'instagram_dm') continue;
    if (strVal(ch.external_page_id) === cleanPageId) {
      return ch;
    }
  }
  return null;
}

export function extractUzPhoneFromText(rawText: string): string {
  const text = strVal(rawText);
  if (!text) return '';
  const match = text.match(/(?:\+?998[\s\-()]*)?(?:[35789]\d[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2})/);
  if (!match) return '';
  return normalizeUzPhone(match[0]);
}

export function computeLeadCallUpdate(
  existingLead: Record<string, any>,
  input: {
    outcome: string;
    answerText: string;
    nextCallAt?: string | null;
    stage?: string | null;
    nowIso?: string;
  }
): {
  patch: Record<string, any>;
  logEntry: Record<string, any>;
} {
  const nowIso = input.nowIso || new Date().toISOString();
  const outcome = VALID_LEAD_OUTCOMES.has(strVal(input.outcome))
    ? strVal(input.outcome)
    : 'answered';
  const answerText = strVal(input.answerText).slice(0, 2000);
  const nextCallAt = nullIfEmpty(input.nextCallAt);

  const currentStage = normalizeLeadStage(existingLead.stage || 'new');
  let derivedStage = currentStage;
  if (currentStage === 'enrolled') {
    derivedStage = 'enrolled'; // Terminal state: never revert enrolled lead via call log
  } else if (input.stage) {
    const candidate = normalizeLeadStage(input.stage);
    const transitionCheck = validateLeadStageTransition({
      from: currentStage,
      to: candidate,
      lostReason: input.answerText || 'Qo‘ng‘iroq natijasi',
    });
    if (transitionCheck.ok) derivedStage = transitionCheck.to;
  } else if (outcome === 'trial_agreed') {
    derivedStage = 'trial_booked';
  } else if (outcome === 'declined') {
    derivedStage = 'lost';
  } else if (outcome === 'no_answer' || outcome === 'busy' || outcome === 'thinking' || nextCallAt) {
    if (derivedStage === 'new') derivedStage = 'contacted';
  } else if (outcome === 'answered' && derivedStage === 'new') {
    derivedStage = 'contacted';
  }

  const prevCount = Math.max(0, numVal(existingLead.call_count, 0));
  const patch: Record<string, any> = {
    last_outcome: outcome,
    last_answer: answerText,
    next_call_at: nextCallAt,
    call_count: prevCount + 1,
    last_called_at: nowIso,
    first_called_at: existingLead.first_called_at || nowIso,
    stage: derivedStage,
    updated_at: nowIso,
  };

  const logEntry: Record<string, any> = {
    entry_type: 'call',
    outcome,
    answer_text: answerText,
    next_call_at: nextCallAt,
    created_at: nowIso,
  };

  return { patch, logEntry };
}

function resolveAppBaseUrl(req?: Request): string {
  const fromEnv = strVal(process.env.APP_URL || process.env.PUBLIC_APP_URL).replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  if (req) {
    const proto = strVal(req.headers['x-forwarded-proto']) || req.protocol || 'https';
    const host = strVal(req.headers['x-forwarded-host'] || req.headers.host);
    if (host) return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

function sanitizeChannelForClient(ch: Record<string, any>, baseUrl: string) {
  const type = strVal(ch.channel_type);
  const webhookKey = strVal(ch.webhook_key);
  let webhookUrl = `${baseUrl}/api/webhooks/meta`;
  if (type === 'telegram_bot') {
    webhookUrl = `${baseUrl}/api/webhooks/telegram/${webhookKey}`;
  } else if (type === 'website') {
    webhookUrl = `${baseUrl}/api/webhooks/intake/${webhookKey}`;
  }
  return {
    id: strVal(ch.id),
    branchName: firstNonEmpty(ch.branch_name, 'Asosiy filial'),
    channelType: type,
    displayName: strVal(ch.display_name),
    externalPageId: strVal(ch.external_page_id),
    chatId: strVal(ch.chat_id),
    hasToken: Boolean(strVal(ch.access_token)),
    hasVerifyToken: Boolean(strVal(ch.webhook_verify_token)),
    maskedToken: maskSecretToken(ch.access_token),
    webhookKey,
    webhookUrl,
    isActive: ch.is_active !== false,
    lastEventAt: ch.last_event_at || null,
    createdAt: ch.created_at || null,
    updatedAt: ch.updated_at || null,
  };
}

function formatLeadForClient(row: Record<string, any>) {
  return {
    id: strVal(row.id),
    leadCode: strVal(row.lead_code || ''),
    branchName: firstNonEmpty(row.branch_name, 'Asosiy filial'),
    channelId: strVal(row.channel_id),
    fullName: stripRoleParentheses(strVal(row.full_name)) || 'Yangi mijoz',
    phone: strVal(row.phone),
    phoneNormalized: strVal(row.phone_normalized),
    username: strVal(row.username),
    externalUserId: strVal(row.external_user_id),
    externalLeadId: strVal(row.external_lead_id),
    source: firstNonEmpty(row.source, 'phone'),
    channelType: strVal(row.channel_type || ''),
    sourceDetail: strVal(row.source_detail),
    interestedCourse: strVal(row.interested_course),
    preferredTime: strVal(row.preferred_time),
    stage: normalizeLeadStage(row.stage),
    lostReason: strVal(row.lost_reason),
    lostNote: strVal(row.lost_note),
    trialAt: row.trial_at || null,
    trialReminderSentAt: row.trial_reminder_sent_at || null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    slaDueAt: row.sla_due_at || null,
    firstResponseAt: row.first_response_at || null,
    utmSource: strVal(row.utm_source),
    assignedTo: strVal(row.assigned_to),
    trialLessonId: strVal(row.trial_lesson_id),
    convertedStudentId: strVal(row.converted_student_id),
    lastAnswer: strVal(row.last_answer),
    lastOutcome: strVal(row.last_outcome),
    nextCallAt: row.next_call_at || null,
    callCount: numVal(row.call_count, 0),
    firstCalledAt: row.first_called_at || null,
    lastCalledAt: row.last_called_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

async function resolveActorBranch(actor: any): Promise<{ branchName: string; isGlobalAdmin: boolean }> {
  const role = firstNonEmpty(actor?.dbRole, actor?.role).toLowerCase();
  const isGlobalAdmin = role === 'admin' || role === 'director' || role === 'super_admin' || role === 'owner';
  const uid = strVal(actor?.uuid);
  if (uid && isUUID(uid)) {
    const rows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(uid)}&select=branch_name&limit=1`);
    const branchName = firstNonEmpty(rows[0]?.branch_name, actor?.branchName, 'Asosiy filial');
    return { branchName, isGlobalAdmin };
  }
  return { branchName: firstNonEmpty(actor?.branchName, 'Asosiy filial'), isGlobalAdmin };
}

async function requireReceptionActor(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<any | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const user = await verifyBearerWithGo(authHeader);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return null;
  }
  const role = firstNonEmpty(user.dbRole, user.role);
  if (!isReceptionOrAdminRole(role)) {
    res.status(403).json({
      ok: false,
      error: "Bu bo'lim faqat Reception va rahbariyat uchun ochiq.",
    });
    return null;
  }
  return user;
}

async function notifyBranchReceptionOnNewLead(params: {
  branchName: string;
  lead: Record<string, any>;
  isDuplicateMessage?: boolean;
}) {
  const { branchName, lead, isDuplicateMessage } = params;
  const users = await sbOptionalGet('users?select=user_id,role,is_active,branch_name');
  const recipients = users.filter((u) => {
    if (u.is_active === false) return false;
    const role = strVal(u.role).toLowerCase();
    if (!isReceptionOrAdminRole(role)) return false;
    const isGlobal = role === 'admin' || role === 'director' || role === 'super_admin' || role === 'owner';
    const userBranch = firstNonEmpty(u.branch_name, 'Asosiy filial');
    return isGlobal || userBranch.toLowerCase() === branchName.toLowerCase();
  });

  const targetIds = recipients.map((u) => strVal(u.user_id)).filter(Boolean);
  if (targetIds.length > 0) {
    broadcastWsEvent(
      'lead:new',
      {
        branchName,
        leadId: strVal(lead.id),
        fullName: strVal(lead.full_name),
        source: strVal(lead.source),
        isDuplicateMessage: Boolean(isDuplicateMessage),
        ts: new Date().toISOString(),
      },
      targetIds
    );
    broadcastWsEvent(
      'reception:data_changed',
      { scope: 'leads', branchName, ts: new Date().toISOString() },
      targetIds
    );
  }

  const title = isDuplicateMessage ? 'Liddan yangi xabar' : 'Yangi lid keldi';
  const body = `${strVal(lead.full_name)}${lead.phone ? ` (${lead.phone})` : ''} · ${firstNonEmpty(
    lead.source_detail,
    lead.source
  )}`;
  await Promise.all(
    targetIds.slice(0, 12).map((uid) =>
      sbRest(
        'POST',
        'notifications',
        {
          id: crypto.randomUUID(),
          user_id: uid,
          type: 'lead_new',
          title,
          body,
          action_url: '/reception/leads',
          is_read: false,
        },
        'return=minimal'
      ).catch(() => {})
    )
  );
}

/**
 * Core multi-center lead ingestion helper with deduplication & channel timestamp update.
 * Deduplicates by `external_lead_id`, `phone_normalized`, or `external_user_id` within `branchName`.
 */
export async function ingestIncomingLead(params: {
  branchName: string;
  channelId?: string | null;
  fullName: string;
  phone?: string;
  username?: string;
  externalUserId?: string;
  externalLeadId?: string;
  source: string;
  channelType?: string;
  sourceDetail?: string;
  interestedCourse?: string;
  preferredTime?: string;
  incomingMessageText?: string;
  skipNotify?: boolean;
}): Promise<{ ok: boolean; lead: Record<string, any> | null; duplicate: boolean; error?: string }> {
  const branchName = firstNonEmpty(params.branchName, 'Asosiy filial');
  const fullName = firstNonEmpty(params.fullName, params.username ? `@${params.username}` : 'Yangi mijoz').slice(0, 140);
  const rawPhone = strVal(params.phone);
  const phoneNorm = rawPhone ? normalizeUzPhone(rawPhone) || digitsOnly(rawPhone) : '';
  const username = strVal(params.username).replace(/^@+/, '').slice(0, 80);
  const externalUserId = strVal(params.externalUserId).slice(0, 120);
  const externalLeadId = strVal(params.externalLeadId).slice(0, 120);
  const source = VALID_LEAD_SOURCES.has(strVal(params.source)) ? strVal(params.source) : 'phone';
  const channelType = strVal(params.channelType || '').toLowerCase().slice(0, 32);
  const sourceDetail = strVal(params.sourceDetail).slice(0, 160);
  const interestedCourse = strVal(params.interestedCourse).slice(0, 160);
  const preferredTime = strVal(params.preferredTime).slice(0, 120);
  const msgText = strVal(params.incomingMessageText).slice(0, 2000);
  const nowIso = new Date().toISOString();

  // Deduplication lookup scoped strictly to this branch
  const existingBranchLeads = await sbOptionalGet(
    `leads?branch_name=eq.${encodeURIComponent(branchName)}&select=id,branch_name,full_name,phone,phone_normalized,username,external_user_id,external_lead_id,source,source_detail,stage,last_answer,call_count&order=updated_at.desc&limit=300`
  );
  const existing = existingBranchLeads.find((l) => {
    if (externalLeadId && strVal(l.external_lead_id) === externalLeadId) return true;
    if (phoneNorm && strVal(l.phone_normalized) === phoneNorm) return true;
    if (externalUserId && strVal(l.external_user_id) === externalUserId) return true;
    return false;
  });

  if (params.channelId) {
    await sbRest(
      'PATCH',
      `lead_channels?id=eq.${encodeURIComponent(params.channelId)}`,
      { last_event_at: nowIso, updated_at: nowIso },
      'return=minimal'
    ).catch(() => {});
  }

  if (existing) {
    const noteText =
      msgText ||
      `Takroriy murojaat (${firstNonEmpty(sourceDetail, source)})${interestedCourse ? ` · ${interestedCourse}` : ''}`;
    await sbRest(
      'POST',
      'lead_call_logs',
      {
        id: crypto.randomUUID(),
        lead_id: strVal(existing.id),
        actor_name: fullName,
        entry_type: 'incoming_message',
        outcome: '',
        answer_text: noteText,
        created_at: nowIso,
      },
      'return=minimal'
    ).catch(() => {});

    const leadPatch: Record<string, any> = { updated_at: nowIso };
    if (phoneNorm && !strVal(existing.phone)) {
      leadPatch.phone = phoneNorm;
      leadPatch.phone_normalized = phoneNorm;
    }
    if (msgText) {
      leadPatch.last_answer = msgText;
    }
    await sbRest(
      'PATCH',
      `leads?id=eq.${encodeURIComponent(strVal(existing.id))}`,
      leadPatch,
      'return=minimal'
    ).catch(() => {});

    if (!params.skipNotify) {
      await notifyBranchReceptionOnNewLead({
        branchName,
        lead: { ...existing, ...leadPatch },
        isDuplicateMessage: true,
      });
    }
    return { ok: true, lead: { ...existing, ...leadPatch }, duplicate: true };
  }

  const existingCodesRows = await sbOptionalGet('leads?select=lead_code&limit=5000');
  const usedLeadCodes = new Set(existingCodesRows.map((r) => strVal(r.lead_code).toUpperCase()).filter(Boolean));
  let leadSeq = 100001 + usedLeadCodes.size;
  while (usedLeadCodes.has(`LD-${leadSeq}`)) leadSeq++;
  const leadCode = `LD-${leadSeq}`;

  const leadId = crypto.randomUUID();
  const payload = {
    id: leadId,
    lead_code: leadCode,
    branch_name: branchName,
    channel_id: nullIfEmpty(params.channelId),
    full_name: fullName,
    phone: phoneNorm || rawPhone,
    phone_normalized: phoneNorm,
    username,
    external_user_id: externalUserId,
    external_lead_id: externalLeadId,
    source,
    channel_type: channelType,
    source_detail: sourceDetail,
    interested_course: interestedCourse,
    preferred_time: preferredTime,
    stage: 'new',
    sla_due_at: computeBusinessSlaDueAt(new Date()),
    last_answer: msgText,
    last_outcome: '',
    call_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const ins = await sbRest<any[]>('POST', 'leads', payload, 'return=representation');
  if (!ins.ok) {
    return {
      ok: false,
      lead: null,
      duplicate: false,
      error: formatSupabaseError(ins, "Lidni saqlab bo'lmadi").message,
    };
  }
  const saved = ins.data?.[0] || payload;

  if (msgText) {
    await sbRest(
      'POST',
      'lead_call_logs',
      {
        id: crypto.randomUUID(),
        lead_id: leadId,
        actor_name: fullName,
        entry_type: 'incoming_message',
        outcome: '',
        answer_text: msgText,
        created_at: nowIso,
      },
      'return=minimal'
    ).catch(() => {});
  }

  if (!params.skipNotify) {
    await notifyBranchReceptionOnNewLead({ branchName, lead: saved, isDuplicateMessage: false });
  }
  return { ok: true, lead: saved, duplicate: false };
}

export function registerLeadsRoutes(app: Express, deps: LeadsRoutesDeps): void {
  const jsonParser = express.json({ limit: '2mb' });
  const rawMetaParser = express.raw({ type: 'application/json', limit: '2mb' });

  // ============================================================================
  // 1. UNIFIED META WEBHOOK (Instagram Lead Ads & Direct — Multi-Center)
  // ============================================================================
  app.get('/api/webhooks/meta', async (req: Request, res: Response) => {
    const mode = strVal(req.query['hub.mode']);
    const token = strVal(req.query['hub.verify_token']);
    const challenge = strVal(req.query['hub.challenge']);
    if (mode !== 'subscribe' || !token) {
      return res.status(403).send('Forbidden');
    }

    const candidates: string[] = [];
    const envTok = strVal(process.env.META_WEBHOOK_VERIFY_TOKEN);
    if (envTok) candidates.push(envTok);
    const chRows = await sbOptionalGet(
      'lead_channels?is_active=eq.true&channel_type=in.(instagram_ads,instagram_dm)&select=webhook_verify_token'
    );
    for (const r of chRows) {
      const vt = strVal(r?.webhook_verify_token);
      if (vt) candidates.push(vt);
    }

    const a = Buffer.from(token, 'utf8');
    const matched = candidates.some((expected) => {
      const b = Buffer.from(expected, 'utf8');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
    if (!matched) {
      return res.status(403).send('Forbidden');
    }
    return res.status(200).type('text/plain').send(challenge);
  });

  app.post('/api/webhooks/meta', rawMetaParser, async (req: Request, res: Response) => {
    try {
      const rawBuf = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');
      const appSecret = strVal(process.env.META_APP_SECRET);
      if (!appSecret) {
        return res.status(503).json({ ok: false, error: 'META_APP_SECRET not configured' });
      }
      const sigHeader = strVal(req.headers['x-hub-signature-256']);
      if (!verifyMetaSignature(rawBuf, sigHeader, appSecret)) {
        return res.status(403).json({ ok: false, error: 'Invalid Meta signature' });
      }

      let body: any = {};
      try {
        body = JSON.parse(rawBuf.toString('utf8') || '{}');
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
      }

      const entries = Array.isArray(body.entry) ? body.entry : [];
      if (entries.length === 0) {
        return res.status(200).json({ ok: true, processed: 0 });
      }

      const channels = await sbOptionalGet(
        'lead_channels?is_active=eq.true&select=id,branch_name,channel_type,display_name,external_page_id,access_token,is_active'
      );

      let processed = 0;

      for (const entry of entries) {
        const pageId = strVal(entry?.id);
        const channel = resolveChannelBranchForMetaPage(channels, pageId);
        if (!channel) continue;

        const branchName = firstNonEmpty(channel.branch_name, 'Asosiy filial');
        const channelId = strVal(channel.id);
        const pageToken = strVal(channel.access_token);

        // (A) Lead Ads: changes[].field === 'leadgen'
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const ch of changes) {
          if (strVal(ch?.field) !== 'leadgen') continue;
          const val = ch?.value || {};
          const leadgenId = strVal(val.leadgen_id);
          if (!leadgenId) continue;

          let fullName = firstNonEmpty(val.full_name, val.name, 'Instagram mijoz');
          let phone = strVal(val.phone_number || val.phone);
          let interestedCourse = strVal(val.course || val.interested_course);
          let sourceDetail = firstNonEmpty(
            val.campaign_name,
            val.ad_name,
            channel.display_name,
            'Instagram Target'
          );

          // Fetch lead field_data from Meta Graph API using this center's own Page Access Token
          if (pageToken && !val.field_data) {
            try {
              const graphUrl = `https://graph.facebook.com/v20.0/${encodeURIComponent(leadgenId)}?fields=field_data,ad_name,campaign_name,created_time&access_token=${encodeURIComponent(pageToken)}`;
              const graphRes = await fetch(graphUrl);
              if (graphRes.ok) {
                const gData: any = await graphRes.json();
                const fields = Array.isArray(gData?.field_data) ? gData.field_data : [];
                for (const f of fields) {
                  const fname = strVal(f?.name).toLowerCase();
                  const fval = Array.isArray(f?.values) ? strVal(f.values[0]) : '';
                  if (!fval) continue;
                  if (fname.includes('full_name') || fname === 'name' || fname.includes('ism')) {
                    fullName = fval;
                  } else if (fname.includes('phone') || fname.includes('tel')) {
                    phone = fval;
                  } else if (fname.includes('course') || fname.includes('kurs') || fname.includes('level')) {
                    interestedCourse = fval;
                  }
                }
                sourceDetail = firstNonEmpty(gData?.campaign_name, gData?.ad_name, sourceDetail);
              }
            } catch {
              // Fall back to webhook payload fields if Graph API is unreachable
            }
          } else if (Array.isArray(val.field_data)) {
            for (const f of val.field_data) {
              const fname = strVal(f?.name).toLowerCase();
              const fval = Array.isArray(f?.values) ? strVal(f.values[0]) : '';
              if (!fval) continue;
              if (fname.includes('full_name') || fname === 'name' || fname.includes('ism')) fullName = fval;
              else if (fname.includes('phone') || fname.includes('tel')) phone = fval;
              else if (fname.includes('course') || fname.includes('kurs')) interestedCourse = fval;
            }
          }

          await ingestIncomingLead({
            branchName,
            channelId,
            fullName,
            phone,
            externalLeadId: leadgenId,
            source: 'instagram',
            channelType: 'instagram_ads',
            sourceDetail,
            interestedCourse,
          });
          processed += 1;
        }

        // (B) Instagram Direct messaging (persisted into channel_messages inbox!)
        const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
        for (const ev of messaging) {
          const senderId = strVal(ev?.sender?.id);
          const msgText = strVal(ev?.message?.text);
          const extMsgId = strVal(ev?.message?.mid);
          if (!senderId || ev?.message?.is_echo) continue;
          const extractedPhone = extractUzPhoneFromText(msgText);
          let senderName = firstNonEmpty(ev?.sender?.name, ev?.sender?.username);
          let senderUsername = strVal(ev?.sender?.username);
          if (!senderName && pageToken) {
            try {
              const profRes = await fetch(
                `https://graph.facebook.com/v21.0/${encodeURIComponent(senderId)}?fields=name,username&access_token=${encodeURIComponent(pageToken)}`,
                { signal: AbortSignal.timeout(5000) }
              );
              if (profRes.ok) {
                const prof: any = await profRes.json().catch(() => null);
                senderName = firstNonEmpty(prof?.name, prof?.username);
                senderUsername = strVal(prof?.username);
              }
            } catch {
              // ignore optional Graph profile lookup error
            }
          }
          const finalName = senderName || `Instagram #${senderId.slice(-4)}`;
          const ingested = await ingestIncomingLead({
            branchName,
            channelId,
            fullName: finalName,
            username: senderUsername,
            phone: extractedPhone,
            externalUserId: senderId,
            source: 'instagram',
            channelType: 'instagram_dm',
            sourceDetail: firstNonEmpty(channel.display_name ? `Instagram Direct (${channel.display_name})` : '', 'Instagram Direct'),
            incomingMessageText: msgText,
          });
          await sbRest(
            'POST',
            'channel_messages',
            {
              id: crypto.randomUUID(),
              channel_id: channelId || null,
              lead_id: ingested.lead?.id || null,
              platform: 'instagram_dm',
              external_thread_id: senderId,
              external_message_id: extMsgId,
              sender_id: senderId,
              sender_username: senderUsername,
              sender_name: finalName,
              direction: 'inbound',
              message_text: msgText,
              delivery_status: 'received',
              raw_payload: ev,
            },
            'return=minimal'
          ).catch(() => {});
          broadcastDataChanged('leads', { action: 'ig_dm', threadId: senderId });
          processed += 1;
        }
      }

      return res.status(200).json({ ok: true, processed });
    } catch (err: any) {
      console.error('[POST /api/webhooks/meta]:', err?.message || err);
      return res.status(200).json({ ok: true, processed: 0 });
    }
  });

  // ============================================================================
  // 2. TELEGRAM BOT WEBHOOK (Per-center via webhookKey)
  // ============================================================================
  app.post('/api/webhooks/telegram/:webhookKey', jsonParser, async (req: Request, res: Response) => {
    try {
      const webhookKey = strVal(req.params.webhookKey);
      if (!webhookKey || webhookKey.length < 8) {
        return res.status(404).json({ ok: false, error: 'Kanal topilmadi' });
      }
      const channels = await sbOptionalGet(
        `lead_channels?webhook_key=eq.${encodeURIComponent(webhookKey)}&is_active=eq.true&select=id,branch_name,channel_type,display_name,access_token,chat_id&limit=1`
      );
      const channel = channels[0];
      if (!channel) {
        return res.status(404).json({ ok: false, error: 'Kanal faol emas' });
      }

      const update = req.body && typeof req.body === 'object' ? req.body : {};
      const botToken = strVal(channel.access_token);
      if (botToken && (update.message || update.edited_message || update.callback_query)) {
        await processParentTelegramUpdate({
          botToken,
          channelId: strVal(channel.id),
          branchName: firstNonEmpty(channel.branch_name, 'Asosiy filial'),
          update,
        });
        return res.status(200).json({ ok: true });
      }
      const msg = update.message || update.edited_message;
      if (!msg || !msg.from) {
        return res.status(200).json({ ok: true });
      }

      const chatId = strVal(msg.chat?.id || msg.from?.id);
      const fullName = [strVal(msg.from.first_name), strVal(msg.from.last_name)]
        .filter(Boolean)
        .join(' ') || strVal(msg.from.username) || 'Telegram foydalanuvchi';
      const username = strVal(msg.from.username);
      const text = strVal(msg.text || msg.caption);
      const contactPhone = strVal(msg.contact?.phone_number);
      const phone = contactPhone ? normalizeUzPhone(contactPhone) : extractUzPhoneFromText(text);

      // Ignore bare /start with no contact — still greet user politely
      if (text !== '/start' || phone) {
        await ingestIncomingLead({
          branchName: firstNonEmpty(channel.branch_name, 'Asosiy filial'),
          channelId: strVal(channel.id),
          fullName,
          phone,
          username,
          externalUserId: chatId,
          source: 'telegram',
          channelType: 'telegram_bot',
          sourceDetail: firstNonEmpty(channel.display_name, 'Telegram bot'),
          incomingMessageText: text === '/start' ? '' : text,
        });
        // Forward alert to center's configured Telegram Chat ID
        const adminChatId = strVal(channel.chat_id);
        const botTokenFwd = strVal(channel.access_token);
        if (adminChatId && botTokenFwd && adminChatId !== chatId) {
          void sendTelegramBotMessage({
            botToken: botTokenFwd,
            chatId: adminChatId,
            text: `📩 Yangi Telegram lid\n👤 ${fullName}${username ? ` (@${username})` : ''}\n📞 ${phone || 'Telefon kiritilmagan'}\n💬 ${text || '/start'}`,
          });
        }
      }

      // Send Uzbek confirmation via official Telegram Bot API
      if (botToken && chatId) {
        const replyText =
          text === '/start'
            ? "Assalomu alaykum! Qaysi kursga qiziqayotganingiz va telefon raqamingizni yozib qoldiring — tez orada bog'lanamiz."
            : "Rahmat! Murojaatingiz qabul qilindi, tez orada bog'lanamiz.";
        fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: replyText }),
        }).catch(() => {});
      }

      return res.status(200).json({ ok: true });
    } catch (err: any) {
      console.error('[POST /api/webhooks/telegram/:webhookKey]:', err?.message || err);
      return res.status(200).json({ ok: true });
    }
  });

  // ============================================================================
  // 3. WEBSITE / EXTERNAL FORM INTAKE WEBHOOK
  // ============================================================================
  app.post('/api/webhooks/intake/:webhookKey', jsonParser, async (req: Request, res: Response) => {
    try {
      const clientIp = strVal(req.ip || req.socket?.remoteAddress || 'unknown');
      if (!checkIntakeRateLimit(clientIp)) {
        return res.status(429).json({ ok: false, error: "Juda ko'p so'rov. Biroz kuting." });
      }
      const webhookKey = strVal(req.params.webhookKey);
      const channels = await sbOptionalGet(
        `lead_channels?webhook_key=eq.${encodeURIComponent(webhookKey)}&is_active=eq.true&select=id,branch_name,display_name&limit=1`
      );
      const channel = channels[0];
      if (!channel) {
        return res.status(404).json({ ok: false, error: 'Kanal topilmadi' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = firstNonEmpty(body.fullName, body.full_name, body.name);
      const phone = firstNonEmpty(body.phone, body.phoneNumber, body.tel);
      if (!fullName && !phone) {
        return res.status(400).json({ ok: false, error: 'Ism yoki telefon raqami majburiy.' });
      }

      const result = await ingestIncomingLead({
        branchName: firstNonEmpty(channel.branch_name, 'Asosiy filial'),
        channelId: strVal(channel.id),
        fullName: fullName || phone,
        phone,
        source: VALID_LEAD_SOURCES.has(strVal(body.source)) ? strVal(body.source) : 'website',
        sourceDetail: firstNonEmpty(body.sourceDetail, channel.display_name, 'Sayt formasi'),
        interestedCourse: firstNonEmpty(body.interestedCourse, body.course),
        preferredTime: firstNonEmpty(body.preferredTime, body.time),
        incomingMessageText: firstNonEmpty(body.note, body.message),
      });
      if (!result.ok) {
        return res.status(500).json({ ok: false, error: result.error });
      }
      return res.status(201).json({
        ok: true,
        leadId: strVal(result.lead?.id),
        duplicate: result.duplicate,
      });
    } catch (err: any) {
      console.error('[POST /api/webhooks/intake/:webhookKey]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "So'rovni qabul qilishda xatolik." });
    }
  });

  // ============================================================================
  // 3B. PUBLIC WEB-FORM / INSTAGRAM BIO LINK INTAKE (/api/public/apply)
  // ============================================================================
  app.post('/api/public/apply', jsonParser, async (req: Request, res: Response) => {
    try {
      const clientIp = strVal(req.ip || req.socket?.remoteAddress || 'unknown');
      if (!checkIntakeRateLimit(clientIp, 20, 60_000)) {
        return res.status(429).json({ ok: false, error: "Juda ko'p so'rov yuborildi. 1 daqiqadan so'ng qayta urinib ko'ring." });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = firstNonEmpty(body.fullName, body.full_name, body.name).slice(0, 120);
      const phone = firstNonEmpty(body.phone, body.phoneNumber, body.tel).slice(0, 40);
      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Ismingizni kiriting.' });
      }
      if (digitsOnly(phone).length < 7) {
        return res.status(400).json({ ok: false, error: "To'g'ri telefon raqamingizni kiriting." });
      }
      const srcRaw = strVal(body.source || 'website').toLowerCase();
      const source = VALID_LEAD_SOURCES.has(srcRaw) ? srcRaw : 'website';
      const result = await ingestIncomingLead({
        branchName: firstNonEmpty(body.branchName, body.branch, 'Asosiy filial'),
        fullName,
        phone,
        source,
        sourceDetail: firstNonEmpty(body.sourceDetail, 'Online ariza (/apply)'),
        interestedCourse: firstNonEmpty(body.interestedCourse, body.course),
        preferredTime: firstNonEmpty(body.preferredTime, body.time),
        incomingMessageText: firstNonEmpty(body.note, body.message),
      });
      if (!result.ok) {
        return res.status(500).json({ ok: false, error: result.error });
      }
      broadcastDataChanged('leads', { action: 'public_apply', leadId: strVal(result.lead?.id) });
      return res.status(201).json({
        ok: true,
        duplicate: result.duplicate,
        leadCode: strVal(result.lead?.lead_code || ''),
        message: "Arizangiz qabul qilindi! Tez orada menejerimiz siz bilan bog'lanadi.",
      });
    } catch (err: any) {
      console.error('[POST /api/public/apply]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Arizani yuborishda xatolik yuz berdi." });
    }
  });

  // ============================================================================
  // 4. RECEPTION CHANNELS MANAGEMENT (GET / POST / PATCH / DELETE / TEST)
  // ============================================================================
  app.get('/api/reception/channels', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const { branchName, isGlobalAdmin } = await resolveActorBranch(actor);
      const filter = isGlobalAdmin
        ? 'lead_channels?select=*&order=created_at.desc'
        : `lead_channels?branch_name=eq.${encodeURIComponent(branchName)}&select=*&order=created_at.desc`;
      const rows = await sbOptionalGet(filter);
      const baseUrl = resolveAppBaseUrl(req);

      return res.json({
        ok: true,
        branchName,
        metaWebhookUrl: `${baseUrl}/api/webhooks/meta`,
        items: rows.map((ch) => sanitizeChannelForClient(ch, baseUrl)),
      });
    } catch (err: any) {
      console.error('[GET /api/reception/channels]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kanallarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/reception/channels', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const channelType = strVal(body.channelType).toLowerCase();
      if (!VALID_CHANNEL_TYPES.has(channelType)) {
        return res.status(400).json({ ok: false, error: "Kanal turi noto'g'ri." });
      }

      const { branchName: actorBranch, isGlobalAdmin } = await resolveActorBranch(actor);
      const branchName = isGlobalAdmin
        ? firstNonEmpty(body.branchName, actorBranch, 'Asosiy filial')
        : actorBranch;
      let displayName = strVal(body.displayName);
      const externalPageId = strVal(body.externalPageId);
      const accessToken = strVal(body.accessToken);
      const chatId = strVal(body.chatId);
      const webhookVerifyToken = strVal(body.webhookVerifyToken);
      const webhookKey = crypto.randomBytes(18).toString('hex');
      const baseUrl = resolveAppBaseUrl(req);

      if ((channelType === 'instagram_ads' || channelType === 'instagram_dm') && (!externalPageId || !accessToken)) {
        return res.status(400).json({
          ok: false,
          error: "Instagram ulash uchun ham Page / IG Business Account ID, ham Meta Page Access Token majburiy (soxta ulanish ruxsat etilmaydi).",
        });
      }

      let telegramWebhookStatus = '';
      if (channelType === 'telegram_bot') {
        if (!accessToken) {
          return res.status(400).json({ ok: false, error: 'Telegram Bot tokenini kiriting.' });
        }
        try {
          const meRes = await fetch(
            `https://api.telegram.org/bot${encodeURIComponent(accessToken)}/getMe`,
            { signal: AbortSignal.timeout(8000) }
          );
          const meJson: any = await meRes.json().catch(() => null);
          if (!meRes.ok || !meJson?.ok) {
            return res.status(400).json({
              ok: false,
              error: `Telegram bot tokeni noto'g'ri yoki faol emas${meJson?.description ? `: ${meJson.description}` : '.'}`,
            });
          }
          if (!displayName) {
            displayName = meJson.result?.username
              ? `@${meJson.result.username}`
              : firstNonEmpty(meJson.result?.first_name, 'Telegram Bot');
          }
          if (baseUrl.startsWith('https://')) {
            const whUrl = `${baseUrl}/api/webhooks/telegram/${webhookKey}`;
            const setRes = await fetch(
              `https://api.telegram.org/bot${encodeURIComponent(accessToken)}/setWebhook`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: whUrl }),
                signal: AbortSignal.timeout(8000),
              }
            );
            const setJson: any = await setRes.json().catch(() => null);
            telegramWebhookStatus = setJson?.ok ? 'connected' : 'manual_needed';
          } else {
            telegramWebhookStatus = 'polling_ready';
          }
        } catch (err: any) {
          return res.status(400).json({
            ok: false,
            error: `Telegram API bilan bog'lanib bo'lmadi: ${strVal(err?.message || 'timeout')}`,
          });
        }
      }

      if (!displayName) {
        displayName =
          channelType === 'website'
            ? 'Sayt formasi'
            : channelType === 'instagram_dm'
              ? `Instagram Direct (${externalPageId})`
              : `Instagram Target (${externalPageId})`;
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const record = {
        id,
        branch_name: branchName,
        channel_type: channelType,
        display_name: displayName,
        external_page_id: externalPageId,
        access_token: accessToken,
        chat_id: chatId,
        webhook_verify_token: webhookVerifyToken,
        webhook_key: webhookKey,
        is_active: true,
        created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const ins = await sbRest<any[]>('POST', 'lead_channels', record, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Kanalni ulab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('channels', { action: 'created', channelId: id });

      return res.status(201).json({
        ok: true,
        channel: sanitizeChannelForClient(ins.data?.[0] || record, baseUrl),
        telegramWebhookStatus,
        message:
          telegramWebhookStatus === 'polling_ready'
            ? `${displayName} saqlandi va tasdiqlandi. HTTPS webhook yo'qligi sababli "Telegramdan yangilash" tugmasi bilan xabarlarni olishingiz mumkin.`
            : `${displayName} kanali ulandi va tekshirildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/channels]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kanal qo'shishda xatolik." });
    }
  });

  app.patch('/api/reception/channels/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      if (body.displayName !== undefined) patch.display_name = strVal(body.displayName);
      if (body.externalPageId !== undefined) patch.external_page_id = strVal(body.externalPageId);
      if (body.chatId !== undefined) patch.chat_id = strVal(body.chatId);
      if (body.webhookVerifyToken !== undefined) patch.webhook_verify_token = strVal(body.webhookVerifyToken);
      if (body.accessToken !== undefined && strVal(body.accessToken)) {
        patch.access_token = strVal(body.accessToken);
      }
      if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);

      const upd = await sbRest<any[]>(
        'PATCH',
        `lead_channels?id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=representation'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Kanalni yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      const baseUrl = resolveAppBaseUrl(req);
      return res.json({
        ok: true,
        channel: upd.data?.[0] ? sanitizeChannelForClient(upd.data[0], baseUrl) : null,
        message: 'Kanal yangilandi.',
      });
    } catch (err: any) {
      console.error('[PATCH /api/reception/channels/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Kanalni yangilashda xatolik.' });
    }
  });

  app.delete('/api/reception/channels/:id', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const del = await sbRest(
        'DELETE',
        `lead_channels?id=eq.${encodeURIComponent(id)}`,
        undefined,
        'return=minimal'
      );
      if (!del.ok) {
        const { httpStatus, message } = formatSupabaseError(del, "Kanalni o'chirib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('channels', { action: 'deleted', channelId: id });
      return res.json({ ok: true, message: "Kanal o'chirildi." });
    } catch (err: any) {
      console.error('[DELETE /api/reception/channels/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kanalni o'chirishda xatolik." });
    }
  });

  // Real connection test (ZERO fake/synthetic leads!)
  app.post('/api/reception/channels/:id/test', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const rows = await sbOptionalGet(
        `lead_channels?id=eq.${encodeURIComponent(id)}&select=*&limit=1`
      );
      const ch = rows[0];
      if (!ch) return res.status(404).json({ ok: false, error: 'Kanal topilmadi.' });

      const type = strVal(ch.channel_type);
      const token = strVal(ch.access_token);
      const targetChatId = strVal(req.body?.chatId || ch.chat_id);

      if (type === 'telegram_bot') {
        if (!token) {
          return res.status(400).json({ ok: false, error: 'Telegram Bot Token kiritilmagan.' });
        }
        if (targetChatId) {
          const sent = await sendTelegramBotMessage({
            botToken: token,
            chatId: targetChatId,
            text: `✅ Blue CRM test xabari!\nKanal: ${firstNonEmpty(ch.display_name, 'Telegram Bot')}\nVaqt: ${new Date().toLocaleString('uz-UZ')}`,
          });
          if (!sent.ok) {
            return res.status(400).json({ ok: false, error: `Telegram xato: ${sent.error}` });
          }
          return res.json({ ok: true, message: `Haqiqiy test xabar Chat ID (${targetChatId}) ga yuborildi.` });
        }
        const meRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, {
          signal: AbortSignal.timeout(8000),
        });
        const meJson: any = await meRes.json().catch(() => null);
        if (!meRes.ok || !meJson?.ok) {
          return res.status(400).json({ ok: false, error: `Telegram bot javob bermadi: ${strVal(meJson?.description || meRes.status)}` });
        }
        return res.json({
          ok: true,
          botUsername: meJson.result?.username ? `@${meJson.result.username}` : '',
          message: `Bot faol (@${meJson.result?.username || 'bot'}). Test xabar yuborish uchun Chat ID kiriting.`,
        });
      }

      if (type === 'instagram_ads' || type === 'instagram_dm') {
        const pageId = strVal(ch.external_page_id);
        if (!token || !pageId) {
          return res.status(400).json({ ok: false, error: 'Instagram API ulanmagan: Page ID va Meta Access Token kiriting.' });
        }
        const gRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}?fields=id,name&access_token=${encodeURIComponent(token)}`,
          { signal: AbortSignal.timeout(8000) }
        );
        const gJson: any = await gRes.json().catch(() => null);
        if (!gRes.ok || !gJson?.id) {
          return res.status(400).json({
            ok: false,
            error: `Meta Graph API rad etdi: ${strVal(gJson?.error?.message || `HTTP ${gRes.status}`)}`,
          });
        }
        return res.json({
          ok: true,
          message: `Meta API tasdiqlandi: ${firstNonEmpty(gJson.name, gJson.id)}`,
        });
      }

      return res.json({
        ok: true,
        message: 'Sayt webhook manzili tayyor. Tashqi formadan POST yuborishingiz mumkin.',
      });
    } catch (err: any) {
      console.error('[POST /api/reception/channels/:id/test]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kanalni tekshirishda xatolik." });
    }
  });

  // Real Telegram getUpdates polling sync (works on HTTP/local deployments without HTTPS webhook!)
  app.post('/api/reception/channels/:id/sync-telegram', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const rows = await sbOptionalGet(
        `lead_channels?id=eq.${encodeURIComponent(id)}&channel_type=eq.telegram_bot&select=*&limit=1`
      );
      const ch = rows[0];
      if (!ch) return res.status(404).json({ ok: false, error: 'Telegram bot kanali topilmadi.' });
      const token = strVal(ch.access_token);
      if (!token) return res.status(400).json({ ok: false, error: 'Telegram Bot Token kiritilmagan.' });

      const updRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=30`, {
        signal: AbortSignal.timeout(10000),
      });
      const updJson: any = await updRes.json().catch(() => null);
      if (!updRes.ok || !updJson?.ok) {
        return res.status(400).json({
          ok: false,
          error: `Telegram getUpdates xatosi: ${strVal(updJson?.description || updRes.status)}`,
        });
      }
      const updates = Array.isArray(updJson.result) ? updJson.result : [];
      let imported = 0;
      for (const u of updates) {
        const handled = await processParentTelegramUpdate({
          botToken: token,
          channelId: strVal(ch.id),
          branchName: firstNonEmpty(ch.branch_name, 'Asosiy filial'),
          update: u,
        }).catch(() => false);
        if (handled) {
          imported += 1;
          continue;
        }
        const msg = u.message || u.edited_message;
        if (!msg || !msg.from) continue;
        const chatId = strVal(msg.chat?.id || msg.from?.id);
        const text = strVal(msg.text || msg.caption);
        const phone = msg.contact?.phone_number
          ? normalizeUzPhone(msg.contact.phone_number)
          : extractUzPhoneFromText(text);
        const fullName = [strVal(msg.from.first_name), strVal(msg.from.last_name)].filter(Boolean).join(' ')
          || strVal(msg.from.username) || 'Telegram foydalanuvchi';
        if (text === '/start' && !phone) continue;
        await ingestIncomingLead({
          branchName: firstNonEmpty(ch.branch_name, 'Asosiy filial'),
          channelId: strVal(ch.id),
          fullName,
          phone,
          username: strVal(msg.from.username),
          externalUserId: chatId,
          source: 'telegram',
          channelType: 'telegram_bot',
          sourceDetail: firstNonEmpty(ch.display_name, 'Telegram bot'),
          incomingMessageText: text,
        });
        imported += 1;
      }
      broadcastDataChanged('leads', { action: 'telegram_sync', imported });
      return res.json({
        ok: true,
        imported,
        message: imported > 0 ? `${imported} ta Telegram xabari yuklandi.` : 'Yangi xabarlar topilmadi.',
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Telegram sinxronizatsiya xatosi.' });
    }
  });

  // Real Meta Instagram Direct Threads & Replies (ZERO fake chats!)
  app.get('/api/reception/instagram/threads', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const igChannels = await sbOptionalGet(
        'lead_channels?channel_type=eq.instagram_dm&is_active=eq.true&select=id,display_name,external_page_id,access_token,last_event_at'
      );
      const connectedChannel = igChannels.find((c) => strVal(c.access_token) && strVal(c.external_page_id)) || null;
      const messages = await sbOptionalGet(
        'channel_messages?platform=eq.instagram_dm&select=*&order=created_at.desc&limit=300'
      );

      const threadMap = new Map<string, any>();
      for (const m of messages) {
        const tid = strVal(m.external_thread_id);
        if (!tid) continue;
        if (!threadMap.has(tid)) {
          threadMap.set(tid, {
            threadId: tid,
            channelId: strVal(m.channel_id),
            leadId: strVal(m.lead_id),
            senderName: firstNonEmpty(m.sender_name, m.sender_username, `Instagram #${tid.slice(-4)}`),
            senderUsername: strVal(m.sender_username),
            lastMessage: strVal(m.message_text),
            lastDirection: strVal(m.direction),
            lastAt: m.created_at,
            messagesCount: 1,
          });
        } else {
          threadMap.get(tid).messagesCount += 1;
        }
      }

      return res.json({
        ok: true,
        connected: Boolean(connectedChannel),
        channelName: connectedChannel ? strVal(connectedChannel.display_name) : '',
        setupHint: connectedChannel
          ? ''
          : "Instagram API ulanmagan — Kanallar bo'limida Meta Page Access Token, IG Business Account ID va Webhook Verify Token ulang.",
        threads: Array.from(threadMap.values()),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Instagram Direct xabarlarini yuklab bo‘lmadi.' });
    }
  });

  app.get('/api/reception/instagram/threads/:threadId/messages', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const threadId = strVal(req.params.threadId);
      const msgs = await sbOptionalGet(
        `channel_messages?platform=eq.instagram_dm&external_thread_id=eq.${encodeURIComponent(threadId)}&select=*&order=created_at.asc&limit=200`
      );
      return res.json({ ok: true, items: msgs });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xabarlarni yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/reception/instagram/threads/:threadId/reply', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const threadId = strVal(req.params.threadId);
      const text = strVal(req.body?.text).trim();
      if (!text) return res.status(400).json({ ok: false, error: 'Javob matnini kiriting.' });

      const lastThreadRows = await sbOptionalGet(
        `channel_messages?platform=eq.instagram_dm&external_thread_id=eq.${encodeURIComponent(threadId)}&select=channel_id,lead_id,sender_username&order=created_at.desc&limit=1`
      );
      const lastThreadMsg = lastThreadRows[0] || {};
      const preferredChannelId = strVal(lastThreadMsg.channel_id);
      const igChannels = await sbOptionalGet(
        'lead_channels?channel_type=eq.instagram_dm&is_active=eq.true&select=*&order=updated_at.desc'
      );
      const ch =
        (preferredChannelId && igChannels.find((c) => strVal(c.id) === preferredChannelId && strVal(c.access_token))) ||
        igChannels.find((c) => strVal(c.access_token) && strVal(c.external_page_id));
      if (!ch) {
        return res.status(400).json({
          ok: false,
          error: 'Instagram API ulanmagan — Meta Page Access Token ulang.',
        });
      }

      const sendResp = await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(strVal(ch.access_token))}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: threadId },
            message: { text },
          }),
          signal: AbortSignal.timeout(10000),
        }
      );
      const sendJson: any = await sendResp.json().catch(() => null);
      if (!sendResp.ok || sendJson?.error) {
        return res.status(400).json({
          ok: false,
          error: `Meta API javob bermadi: ${strVal(sendJson?.error?.message || `HTTP ${sendResp.status}`)}`,
        });
      }

      const row = {
        id: crypto.randomUUID(),
        channel_id: strVal(ch.id),
        lead_id: nullIfEmpty(lastThreadMsg.lead_id),
        platform: 'instagram_dm',
        external_thread_id: threadId,
        external_message_id: strVal(sendJson?.message_id),
        sender_id: strVal(ch.external_page_id),
        sender_username: strVal(lastThreadMsg.sender_username),
        sender_name: stripRoleParentheses(strVal(actor.name || 'Reception')),
        direction: 'outbound',
        message_text: text,
        delivery_status: 'sent',
      };
      const saveRes = await sbRest('POST', 'channel_messages', row, 'return=minimal');
      if (!saveRes.ok) {
        console.error('[IG reply save failed]:', saveRes.status, saveRes.errorText);
      }
      broadcastDataChanged('leads', { action: 'ig_dm_reply', threadId });
      return res.json({ ok: true, message: row });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Instagram javob yuborishda xatolik.' });
    }
  });

  // Start a new outbound Instagram Direct message (by recipient IGSID)
  app.post('/api/reception/instagram/send-direct', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const recipientId = strVal(req.body?.recipientId || req.body?.threadId).trim();
      const recipientUsername = strVal(req.body?.username || '').trim().replace(/^@+/, '');
      const recipientName = firstNonEmpty(req.body?.recipientName, recipientUsername, recipientId ? `Instagram #${recipientId.slice(-4)}` : 'Instagram foydalanuvchi');
      const text = strVal(req.body?.text || req.body?.message).trim();
      if (!recipientId || !text) {
        return res.status(400).json({ ok: false, error: 'Qabul qiluvchi ID (IGSID) va xabar matnini kiriting.' });
      }
      const igChannels = await sbOptionalGet(
        'lead_channels?channel_type=eq.instagram_dm&is_active=eq.true&select=*&order=updated_at.desc'
      );
      const ch = igChannels.find((c) => strVal(c.access_token) && strVal(c.external_page_id));
      if (!ch) {
        return res.status(400).json({
          ok: false,
          notConnected: true,
          error: "Instagram API ulanmagan — avval Kanallar bo'limida Meta Page Access Token va IG Business Account ID ulang.",
        });
      }
      const sendResp = await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(strVal(ch.access_token))}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: recipientId },
            message: { text },
          }),
          signal: AbortSignal.timeout(10000),
        }
      );
      const sendJson: any = await sendResp.json().catch(() => null);
      if (!sendResp.ok || sendJson?.error) {
        return res.status(400).json({
          ok: false,
          error: `Meta API javob bermadi: ${strVal(sendJson?.error?.message || `HTTP ${sendResp.status}`)}`,
        });
      }
      const row = {
        id: crypto.randomUUID(),
        channel_id: strVal(ch.id),
        platform: 'instagram_dm',
        external_thread_id: recipientId,
        external_message_id: strVal(sendJson?.message_id),
        sender_id: strVal(ch.external_page_id),
        sender_username: recipientUsername,
        sender_name: recipientName,
        direction: 'outbound',
        message_text: text,
        delivery_status: 'sent',
      };
      await sbRest('POST', 'channel_messages', row, 'return=minimal').catch(() => {});
      broadcastDataChanged('leads', { action: 'ig_dm_direct', threadId: recipientId });
      return res.json({
        ok: true,
        threadId: recipientId,
        message: 'Instagram Direct xabar yuborildi!',
        item: row,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Instagram Direct xabar yuborishda xatolik.' });
    }
  });

  // ============================================================================
  // 5. RECEPTION LEADS INBOX & CALL ANSWER LOGS
  // ============================================================================
  app.get('/api/reception/leads', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const { branchName, isGlobalAdmin } = await resolveActorBranch(actor);
      const sourceFilter = strVal(req.query.source || 'all').toLowerCase();
      const channelTypeFilter = strVal(req.query.channelType || 'all').toLowerCase();
      const stageFilterRaw = strVal(req.query.stage || 'all').toLowerCase();
      const stageFilter = stageFilterRaw === 'all' ? 'all' : normalizeLeadStage(stageFilterRaw);
      const lostReasonFilter = strVal(req.query.lostReason || '').trim().toLowerCase();
      const q = strVal(req.query.q).toLowerCase();
      const branchFilter = strVal(req.query.branch);

      const queryPath =
        isGlobalAdmin && !branchFilter
          ? 'leads?select=*&order=updated_at.desc&limit=500'
          : `leads?branch_name=eq.${encodeURIComponent(
              isGlobalAdmin && branchFilter ? branchFilter : branchName
            )}&select=*&order=updated_at.desc&limit=500`;
      const allRows = await sbOptionalGet(queryPath);

      const countsBySource = {
        all: allRows.length,
        instagram: 0,
        instagram_ads: 0,
        instagram_dm: 0,
        telegram: 0,
        website: 0,
        phone: 0,
      };
      const countsByStage: Record<string, number> = {
        all: allRows.length,
        new: 0,
        contacted: 0,
        trial_booked: 0,
        trial_attended: 0,
        payment_pending: 0,
        enrolled: 0,
        lost: 0,
      };
      const lostReasonCounts: Record<string, number> = {};
      const nowMs = Date.now();
      let overdueCallbacksCount = 0;

      for (const r of allRows) {
        const src = strVal(r.source).toLowerCase();
        const ct = strVal(r.channel_type).toLowerCase();
        const detail = strVal(r.source_detail).toLowerCase();
        if (src === 'instagram') {
          countsBySource.instagram += 1;
          if (ct === 'instagram_dm' || detail.includes('direct')) countsBySource.instagram_dm += 1;
          else countsBySource.instagram_ads += 1;
        } else if (src === 'telegram') countsBySource.telegram += 1;
        else if (src === 'website') countsBySource.website += 1;
        else countsBySource.phone += 1;

        const st = normalizeLeadStage(r.stage);
        if (countsByStage[st] !== undefined) countsByStage[st] += 1;
        if (st === 'lost') {
          const reasonKey = firstNonEmpty(r.lost_reason, "Ko'rsatilmagan");
          lostReasonCounts[reasonKey] = (lostReasonCounts[reasonKey] || 0) + 1;
        }

        if (r.next_call_at && st !== 'enrolled' && st !== 'lost') {
          const ts = Date.parse(String(r.next_call_at));
          if (Number.isFinite(ts) && ts <= nowMs) overdueCallbacksCount += 1;
        }
      }

      const filtered = allRows
        .filter((r) => {
          const src = strVal(r.source).toLowerCase();
          const ct = strVal(r.channel_type).toLowerCase();
          const detail = strVal(r.source_detail).toLowerCase();
          const normStage = normalizeLeadStage(r.stage);
          if (channelTypeFilter && channelTypeFilter !== 'all') {
            if (channelTypeFilter === 'instagram_dm') {
              if (ct !== 'instagram_dm' && !detail.includes('direct')) return false;
            } else if (channelTypeFilter === 'instagram_ads') {
              if (src !== 'instagram' || ct === 'instagram_dm' || detail.includes('direct')) return false;
            } else if (ct !== channelTypeFilter) {
              return false;
            }
          }
          if (sourceFilter && sourceFilter !== 'all') {
            if (sourceFilter === 'phone') {
              if (src !== 'phone' && src !== 'walk_in') return false;
            } else if (sourceFilter === 'instagram_ads') {
              if (src !== 'instagram' || ct === 'instagram_dm' || detail.includes('direct')) return false;
            } else if (sourceFilter === 'instagram_dm') {
              if (ct !== 'instagram_dm' && !detail.includes('direct')) return false;
            } else if (src !== sourceFilter) {
              return false;
            }
          }
          if (stageFilter && stageFilter !== 'all' && normStage !== stageFilter) {
            return false;
          }
          if (lostReasonFilter && lostReasonFilter !== 'all') {
            const lr = firstNonEmpty(r.lost_reason, "ko'rsatilmagan").toLowerCase();
            if (lr !== lostReasonFilter) return false;
          }
          if (q) {
            const qDigits = digitsOnly(q);
            const hay = `${strVal(r.full_name)} ${strVal(r.phone)} ${strVal(r.username)} ${strVal(r.interested_course)} ${strVal(r.source_detail)} ${strVal(r.last_answer)} ${strVal(r.lost_reason)} ${strVal(r.lead_code)}`.toLowerCase();
            const phoneDigits = digitsOnly(`${strVal(r.phone)} ${strVal(r.phone_normalized)}`);
            const matchedText = hay.includes(q);
            const matchedPhone = qDigits.length >= 3 && phoneDigits.includes(qDigits);
            if (!matchedText && !matchedPhone) return false;
          }
          return true;
        })
        .map(formatLeadForClient);

      return res.json({
        ok: true,
        branchName,
        items: filtered,
        countsBySource,
        countsByStage,
        lostReasonCounts,
        overdueCallbacksCount,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/leads]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Lidlarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/reception/leads', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = strVal(body.fullName);
      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Mijoz ismini kiriting.' });
      }
      const { branchName: actorBranch, isGlobalAdmin } = await resolveActorBranch(actor);
      const branchName = isGlobalAdmin
        ? firstNonEmpty(body.branchName, actorBranch, 'Asosiy filial')
        : actorBranch;

      const result = await ingestIncomingLead({
        branchName,
        fullName,
        phone: strVal(body.phone),
        username: strVal(body.username),
        source: VALID_LEAD_SOURCES.has(strVal(body.source)) ? strVal(body.source) : 'phone',
        sourceDetail: firstNonEmpty(body.sourceDetail, "Qo'lda kiritilgan"),
        interestedCourse: strVal(body.interestedCourse),
        preferredTime: strVal(body.preferredTime),
        incomingMessageText: strVal(body.note),
        skipNotify: true,
      });

      if (!result.ok) {
        return res.status(500).json({ ok: false, error: result.error });
      }
      return res.status(201).json({
        ok: true,
        lead: result.lead ? formatLeadForClient(result.lead) : null,
        duplicate: result.duplicate,
        message: result.duplicate
          ? "Bu raqamli lid allaqachon mavjud — tarixga qo'shildi."
          : "Yangi lid qo'shildi.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/leads]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Lid qo'shishda xatolik." });
    }
  });

  app.get('/api/reception/leads/:id', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const [leadRows, logRows] = await Promise.all([
        sbOptionalGet(`leads?id=eq.${encodeURIComponent(id)}&select=*&limit=1`),
        sbOptionalGet(
          `lead_call_logs?lead_id=eq.${encodeURIComponent(id)}&select=*&order=created_at.desc&limit=100`
        ),
      ]);
      if (!leadRows[0]) return res.status(404).json({ ok: false, error: 'Lid topilmadi.' });

      return res.json({
        ok: true,
        lead: formatLeadForClient(leadRows[0]),
        logs: logRows.map((l) => ({
          id: strVal(l.id),
          leadId: strVal(l.lead_id),
          actorName: stripRoleParentheses(strVal(l.actor_name)) || 'Qabulxona',
          entryType: firstNonEmpty(l.entry_type, 'call'),
          outcome: strVal(l.outcome),
          answerText: strVal(l.answer_text),
          recordingUrl: strVal(l.recording_url),
          durationSec: numVal(l.duration_sec, 0),
          callDirection: strVal(l.call_direction),
          nextCallAt: l.next_call_at || null,
          createdAt: l.created_at || null,
        })),
      });
    } catch (err: any) {
      console.error('[GET /api/reception/leads/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Lid ma'lumotini yuklab bo'lmadi." });
    }
  });

  app.post('/api/reception/leads/:id/calls', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const outcome = strVal(body.outcome || 'answered');
      const answerText = strVal(body.answerText ?? body.notes ?? body.answer);
      const nextCallAt = nullIfEmpty(body.nextCallAt);
      const stage = nullIfEmpty(body.stage);

      if (!VALID_LEAD_OUTCOMES.has(outcome)) {
        return res.status(400).json({ ok: false, error: "Qo'ng'iroq natijasi noto'g'ri." });
      }
      if (!answerText && outcome === 'answered') {
        return res.status(400).json({ ok: false, error: 'Mijoz javobini kiriting.' });
      }

      const existingRows = await sbOptionalGet(`leads?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      const existing = existingRows[0];
      if (!existing) return res.status(404).json({ ok: false, error: 'Lid topilmadi.' });

      if (stage) {
        const reqCheck = validateLeadStageTransition({
          from: existing.stage,
          to: normalizeLeadStage(stage),
          lostReason: answerText || outcome,
        });
        if (!reqCheck.ok) {
          return res.status(400).json({ ok: false, error: reqCheck.error });
        }
      }

      const { patch, logEntry } = computeLeadCallUpdate(existing, {
        outcome,
        answerText: answerText || outcome,
        nextCallAt,
        stage,
      });
      if (!existing.first_response_at) {
        patch.first_response_at = new Date().toISOString();
      }

      const logRecord: Record<string, any> = {
        id: crypto.randomUUID(),
        lead_id: id,
        actor_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
        actor_name: stripRoleParentheses(firstNonEmpty(actor.name, 'Qabulxona')),
        ...logEntry,
      };

      const insLog = await sbRest<any[]>('POST', 'lead_call_logs', logRecord, 'return=representation');
      if (!insLog.ok) {
        const { httpStatus, message } = formatSupabaseError(insLog, "Qo'ng'iroqni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const updLead = await sbRest<any[]>(
        'PATCH',
        `leads?id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=representation'
      );
      if (!updLead.ok) {
        const { httpStatus, message } = formatSupabaseError(updLead, "Lidni yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      return res.json({
        ok: true,
        lead: formatLeadForClient(updLead.data?.[0] || { ...existing, ...patch }),
        log: {
          id: strVal(insLog.data?.[0]?.id || logRecord.id),
          leadId: id,
          actorName: logRecord.actor_name,
          entryType: logRecord.entry_type,
          outcome: logRecord.outcome,
          answerText: logRecord.answer_text,
          nextCallAt: logRecord.next_call_at,
          createdAt: logRecord.created_at,
        },
        message: "Qo'ng'iroq javobi saqlandi.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/leads/:id/calls]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Qo'ng'iroqni saqlashda xatolik." });
    }
  });

  app.patch('/api/reception/leads/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const existingLeadRows = await sbOptionalGet(`leads?id=eq.${encodeURIComponent(id)}&select=id,stage,lost_reason,first_response_at&limit=1`);
      const existingLead = existingLeadRows[0];
      if (!existingLead) {
        return res.status(404).json({ ok: false, error: 'Lid topilmadi.' });
      }
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };

      if (body.fullName !== undefined) patch.full_name = strVal(body.fullName);
      if (body.phone !== undefined) {
        const p = strVal(body.phone);
        const norm = p ? normalizeUzPhone(p) || digitsOnly(p) : '';
        patch.phone = norm || p;
        patch.phone_normalized = norm;
      }
      if (body.interestedCourse !== undefined) patch.interested_course = strVal(body.interestedCourse);
      if (body.preferredTime !== undefined) patch.preferred_time = strVal(body.preferredTime);
      if (body.sourceDetail !== undefined) patch.source_detail = strVal(body.sourceDetail);
      if (body.lostNote !== undefined) patch.lost_note = strVal(body.lostNote).slice(0, 1000);
      if (body.trialAt !== undefined) patch.trial_at = nullIfEmpty(body.trialAt);
      if (body.stage !== undefined) {
        const nextStage = normalizeLeadStage(body.stage);
        const reason = strVal(body.lostReason ?? body.lost_reason ?? existingLead.lost_reason).trim();
        const check = validateLeadStageTransition({
          from: existingLead.stage,
          to: nextStage,
          lostReason: reason,
        });
        if (!check.ok) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        if (nextStage === 'lost') {
          patch.lost_reason = reason.slice(0, 160);
        } else if (body.lostReason !== undefined) {
          patch.lost_reason = strVal(body.lostReason).slice(0, 160);
        }
        if (nextStage !== 'new' && !existingLead.first_response_at) {
          patch.first_response_at = new Date().toISOString();
        }
        patch.stage = check.to;
      } else if (body.lostReason !== undefined) {
        patch.lost_reason = strVal(body.lostReason).slice(0, 160);
      }

      const upd = await sbRest<any[]>(
        'PATCH',
        `leads?id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=representation'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Lidni yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('leads', { action: 'updated', leadId: id, stage: patch.stage });
      return res.json({
        ok: true,
        lead: upd.data?.[0] ? formatLeadForClient(upd.data[0]) : null,
        message: 'Lid yangilandi.',
      });
    } catch (err: any) {
      console.error('[PATCH /api/reception/leads/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Lidni yangilashda xatolik.' });
    }
  });

  app.post('/api/reception/leads/:id/book-trial', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rows = await sbOptionalGet(`leads?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      const lead = rows[0];
      if (!lead) return res.status(404).json({ ok: false, error: 'Lid topilmadi.' });
      if (normalizeLeadStage(lead.stage) === 'enrolled') {
        return res.status(400).json({
          ok: false,
          error: "O'quvchiga aylangan lidni sinov darsiga qayta yozib bo'lmaydi.",
        });
      }

      const groupId = nullIfEmpty(body.groupId);
      let teacherId = nullIfEmpty(body.teacherId);
      let groupCode = '';
      if (groupId) {
        const gRows = await sbOptionalGet(
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id&limit=1`
        );
        if (gRows[0]) {
          groupCode = strVal(gRows[0].group_code);
          if (!teacherId) teacherId = nullIfEmpty(gRows[0].main_teacher_id);
        }
      }

      const trialDate = firstNonEmpty(body.trialDate, getTashkentTimeMeta().tashkentDateIso);
      const trialTime = firstNonEmpty(body.trialTime, '14:00');
      const trialId = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      const insTrial = await sbRest<any[]>(
        'POST',
        'trial_lessons',
        {
          id: trialId,
          student_name: strVal(lead.full_name),
          student_phone: strVal(lead.phone),
          teacher_id: teacherId,
          group_id: groupId,
          trial_date: trialDate,
          trial_time: trialTime,
          contact_note: firstNonEmpty(body.note, lead.last_answer, lead.interested_course),
          status: 'scheduled',
          created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        'return=representation'
      );
      if (!insTrial.ok) {
        const { httpStatus, message } = formatSupabaseError(insTrial, "Sinov darsiga yozib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const trialAtIso = computeTashkentIso(trialDate, trialTime);
      await sbRest(
        'PATCH',
        `leads?id=eq.${encodeURIComponent(id)}`,
        {
          stage: 'trial_booked',
          trial_lesson_id: trialId,
          trial_at: trialAtIso,
          trial_reminder_sent_at: null,
          last_outcome: 'trial_agreed',
          updated_at: nowIso,
        },
        'return=minimal'
      );
      broadcastDataChanged('leads', { action: 'trial_booked', leadId: id });

      await sbRest(
        'POST',
        'lead_call_logs',
        {
          id: crypto.randomUUID(),
          lead_id: id,
          actor_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          actor_name: stripRoleParentheses(firstNonEmpty(actor.name, 'Qabulxona')),
          entry_type: 'trial_booked',
          outcome: 'trial_agreed',
          answer_text: `Sinov darsiga yozildi: ${trialDate} ${trialTime}${groupCode ? ` (${groupCode})` : ''}`,
          created_at: nowIso,
        },
        'return=minimal'
      ).catch(() => {});

      if (teacherId) {
        await sbRest(
          'POST',
          'notifications',
          {
            id: crypto.randomUUID(),
            user_id: teacherId,
            group_id: groupId,
            type: 'trial_scheduled',
            title: 'Yangi sinov darsi',
            body: `${strVal(lead.full_name)} · ${trialDate} ${trialTime}${groupCode ? ` (${groupCode})` : ''}`,
            action_url: '/app/home',
            is_read: false,
          },
          'return=minimal'
        ).catch(() => {});
      }

      if (body.sendSms && strVal(lead.phone)) {
        await sendSms({
          phone: strVal(lead.phone),
          message: `Blue: Assalomu alaykum, ${strVal(lead.full_name)}! Siz ${trialDate} soat ${trialTime} da sinov darsiga yozildingiz. Kutib qolamiz!`,
          smsType: 'trial_invite',
        }).catch(() => {});
      }

      return res.json({
        ok: true,
        trialId,
        message: `${strVal(lead.full_name)} sinov darsiga yozildi (${trialDate} ${trialTime}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/leads/:id/book-trial]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Sinov darsiga yozishda xatolik.' });
    }
  });

  app.post('/api/reception/leads/:id/convert-student', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rows = await sbOptionalGet(`leads?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      const lead = rows[0];
      if (!lead) return res.status(404).json({ ok: false, error: 'Lid topilmadi.' });
      if (normalizeLeadStage(lead.stage) === 'enrolled') {
        return res.status(400).json({
          ok: false,
          error: "Bu lid allaqachon o'quvchiga aylantirilgan.",
        });
      }

      const allUsers = await sbOptionalGet('users?select=user_id,display_code,role');
      const existingCodes = allUsers.map((u) => strVal(u.display_code)).filter(Boolean);
      const centerRows = lead.center_id
        ? await sbOptionalGet(`centers?center_id=eq.${encodeURIComponent(strVal(lead.center_id))}&select=center_id,center_code&limit=1`)
        : await sbOptionalGet("centers?center_code=eq.BIS&select=center_id,center_code&limit=1");
      const centerCode = strVal(centerRows[0]?.center_code || 'BIS');
      const centerId = centerRows[0]?.center_id || null;
      const studentCode = generateCenterScopedId(centerCode, existingCodes);
      const tempPassword = generateStrongTempPassword(8);
      const passwordHash = await hashPasswordBcrypt(tempPassword);
      const studentId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const phone = firstNonEmpty(body.phone, lead.phone);

      const insUser = await sbRest<any[]>(
        'POST',
        'users',
        {
          user_id: studentId,
          display_code: studentCode,
          full_name: strVal(lead.full_name),
          role: 'student',
          phone,
          password_hash: passwordHash,
          is_active: true,
          center_id: centerId,
          membership_locked_by_center: true,
          branch_name: firstNonEmpty(lead.branch_name, 'Asosiy filial'),
        },
        'return=representation'
      );
      if (!insUser.ok) {
        const { httpStatus, message } = formatSupabaseError(insUser, "O'quvchi yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const groupId = nullIfEmpty(body.groupId);
      if (groupId) {
        const enrRes = await sbRest(
          'POST',
          'group_enrollments',
          {
            enrollment_id: crypto.randomUUID(),
            group_id: groupId,
            student_id: studentId,
            payment_status: 'debtor',
            enrolled_at: nowIso,
          },
          'return=minimal'
        );
        if (!enrRes.ok) {
          console.warn('[convert-student] enrollment insert failed:', enrRes.status, enrRes.errorText);
        }
      }

      await sbRest(
        'PATCH',
        `leads?id=eq.${encodeURIComponent(id)}`,
        {
          stage: 'enrolled',
          converted_student_id: studentId,
          updated_at: nowIso,
        },
        'return=minimal'
      );

      await sbRest(
        'POST',
        'lead_call_logs',
        {
          id: crypto.randomUUID(),
          lead_id: id,
          actor_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          actor_name: stripRoleParentheses(firstNonEmpty(actor.name, 'Qabulxona')),
          entry_type: 'enrolled',
          outcome: 'answered',
          answer_text: `Doimiy o'quvchi qilindi · ID: ${studentCode}`,
          created_at: nowIso,
        },
        'return=minimal'
      ).catch(() => {});

      if (body.sendSms !== false && phone) {
        const baseUrl = resolveAppBaseUrl(req);
        const smsText = buildSmsTemplate('credentials', {
          loginUrl: `${baseUrl}/login/student`,
          displayCode: studentCode,
          tempPassword,
        });
        await sendSms({
          phone,
          message: smsText,
          smsType: 'credentials',
          recipientUserId: studentId,
        }).catch(() => {});
      }

      return res.status(201).json({
        ok: true,
        student: {
          id: studentId,
          displayCode: studentCode,
          fullName: strVal(lead.full_name),
          phone,
          tempPassword,
        },
        message: `${strVal(lead.full_name)} doimiy o'quvchi qilindi (ID: ${studentCode}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/leads/:id/convert-student]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "O'quvchiga aylantirishda xatolik." });
    }
  });

  // ============================================================================
  // 6. UNIFIED CALLER LOOKUP (last digits or full phone or name across ALL tables)
  //    + Save Additional Phone Number to Student Profile
  // ============================================================================
  app.get('/api/reception/caller-lookup', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const rawQ = strVal(req.query.q).trim();
      if (rawQ.length < 2) {
        return res.json({ ok: true, query: rawQ, leads: [], students: [], trials: [] });
      }
      const qLow = rawQ.toLowerCase();
      const qDigits = digitsOnly(rawQ);
      const matchPhoneOrName = (name: string, phones: string[]) => {
        if (name && name.toLowerCase().includes(qLow)) return true;
        if (qDigits.length >= 3) {
          return phones.some((p) => {
            const pd = digitsOnly(p);
            return pd && pd.includes(qDigits);
          });
        }
        return phones.some((p) => strVal(p).toLowerCase().includes(qLow));
      };

      const [leadsRows, usersRows, contactsRows, enrollRows, groupsRows, trialsRows] = await Promise.all([
        sbOptionalGet('leads?select=*&order=updated_at.desc&limit=500'),
        sbOptionalGet('users?role=eq.student&select=user_id,display_code,full_name,phone,is_active,created_at'),
        sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone,guardian_phone,extra_phones,parent_telegram,parent_telegram_chat_id'),
        sbOptionalGet('group_enrollments?select=student_id,group_id,status_tag,debt_amount_som,paid_until_date,last_payment_date,enrolled_at,left_at'),
        sbOptionalGet('groups?select=group_id,group_code,level'),
        sbOptionalGet('trial_lessons?select=id,student_name,student_phone,parent_name,parent_phone,trial_date,trial_time,status,group_id&order=trial_date.desc&limit=200'),
      ]);

      const groupMap = new Map(groupsRows.map((g) => [strVal(g.group_id), g]));
      const contactMap = new Map(contactsRows.map((c) => [strVal(c.student_id), c]));
      const enrByStu = new Map<string, any[]>();
      for (const e of enrollRows) {
        const sid = strVal(e.student_id);
        const list = enrByStu.get(sid) || [];
        list.push(e);
        enrByStu.set(sid, list);
      }

      const matchedLeads = leadsRows
        .filter((l) =>
          matchPhoneOrName(strVal(l.full_name), [strVal(l.phone), strVal(l.phone_normalized)])
        )
        .slice(0, 20)
        .map(formatLeadForClient);

      const matchedStudents = usersRows
        .filter((u) => {
          const sid = strVal(u.user_id);
          const c = contactMap.get(sid) || {};
          const extras = Array.isArray(c.extra_phones)
            ? c.extra_phones.map((p: any) => (typeof p === 'string' ? p : strVal(p?.phone)))
            : [];
          return matchPhoneOrName(strVal(u.full_name) + ' ' + strVal(c.father_name) + ' ' + strVal(c.mother_name), [
            strVal(u.phone),
            strVal(u.display_code),
            strVal(c.father_phone),
            strVal(c.mother_phone),
            strVal(c.guardian_phone),
            ...extras,
          ]);
        })
        .slice(0, 20)
        .map((u) => {
          const sid = strVal(u.user_id);
          const c = contactMap.get(sid) || {};
          const enrs = enrByStu.get(sid) || [];
          const activeEnr = enrs.find((e) => !['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())) || enrs[0] || null;
          const grp = activeEnr ? groupMap.get(strVal(activeEnr.group_id)) : null;
          const extras = Array.isArray(c.extra_phones)
            ? c.extra_phones.map((p: any) => (typeof p === 'string' ? { phone: p, label: "Qo'shimcha" } : p))
            : [];
          const isFormer =
            u.is_active === false ||
            (enrs.length > 0 && enrs.every((e) => ['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())));
          return {
            studentId: sid,
            displayCode: strVal(u.display_code),
            fullName: stripRoleParentheses(strVal(u.full_name)) || "O'quvchi",
            phone: strVal(u.phone).startsWith('no-phone:') ? '' : strVal(u.phone),
            isFormer,
            statusLabel: isFormer ? "Oldin o'qigan (sobiq)" : "Hozir o'qiyapti",
            groupCode: strVal(grp?.group_code || 'Guruhsiz'),
            debtSom: numVal(activeEnr?.debt_amount_som, 0),
            paidUntilDate: strVal(activeEnr?.paid_until_date).slice(0, 10),
            joinedAt: firstNonEmpty(activeEnr?.enrolled_at, u.created_at),
            extraPhones: extras,
            hasTelegram: Boolean(strVal(c.parent_telegram_chat_id)),
          };
        });

      const matchedTrials = trialsRows
        .filter((t) =>
          matchPhoneOrName(`${strVal(t.student_name)} ${strVal(t.parent_name)}`, [
            strVal(t.student_phone),
            strVal(t.parent_phone),
          ])
        )
        .slice(0, 15)
        .map((t) => ({
          id: strVal(t.id),
          studentName: strVal(t.student_name),
          phone: firstNonEmpty(t.student_phone, t.parent_phone),
          trialDate: strVal(t.trial_date),
          trialTime: strVal(t.trial_time),
          status: strVal(t.status),
          groupCode: strVal(groupMap.get(strVal(t.group_id))?.group_code || '—'),
        }));

      return res.json({
        ok: true,
        query: rawQ,
        leads: matchedLeads,
        students: matchedStudents,
        trials: matchedTrials,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Qidirishda xatolik.' });
    }
  });

  app.post('/api/reception/students/:id/extra-phone', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const studentId = strVal(req.params.id);
      const phone = strVal(req.body?.phone).trim();
      const label = firstNonEmpty(req.body?.label, "Qo'shimcha raqam").slice(0, 60);
      if (!phone || digitsOnly(phone).length < 7) {
        return res.status(400).json({ ok: false, error: "To'g'ri telefon raqamini kiriting." });
      }
      const rows = await sbOptionalGet(
        `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&limit=1`
      );
      if (rows[0]) {
        const extras = Array.isArray(rows[0].extra_phones) ? [...rows[0].extra_phones] : [];
        const d = digitsOnly(phone).slice(-9);
        if (!extras.some((p: any) => digitsOnly(typeof p === 'string' ? p : strVal(p?.phone)).slice(-9) === d)) {
          extras.push({ phone, label, addedAt: new Date().toISOString() });
        }
        await sbRest(
          'PATCH',
          `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}`,
          { extra_phones: extras, updated_at: new Date().toISOString() },
          'return=minimal'
        );
      } else {
        await sbRest(
          'POST',
          'student_parent_contacts',
          {
            student_id: studentId,
            extra_phones: [{ phone, label, addedAt: new Date().toISOString() }],
          },
          'return=minimal'
        );
      }
      broadcastDataChanged('students', { action: 'extra_phone_added', studentId });
      return res.json({ ok: true, message: "Qo'shimcha raqam saqlandi." });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Qo'shimcha raqam saqlanmadi." });
    }
  });

  // Lightweight 2-hour-prior trial reminder tick (only sends real SMS; never fakes delivery)
  const runTrialReminderTick = async () => {
    try {
      const dueRows = await sbOptionalGet(
        'leads?stage=eq.trial_booked&trial_reminder_sent_at=is.null&trial_at=not.is.null&select=id,full_name,phone,trial_at,branch_name&limit=50'
      );
      const nowMs = Date.now();
      const windowEndMs = nowMs + 130 * 60_000;
      for (const lead of dueRows) {
        const trialMs = Date.parse(String(lead.trial_at || ''));
        if (!Number.isFinite(trialMs) || trialMs <= nowMs || trialMs > windowEndMs) continue;
        const phone = strVal(lead.phone).trim();
        if (!phone) continue;
        const tTime = new Date(trialMs).toLocaleTimeString('uz-UZ', {
          timeZone: 'Asia/Tashkent',
          hour: '2-digit',
          minute: '2-digit',
        });
        const smsRes = await sendSms({
          phone,
          message: `Blue: Eslatma! Bugun soat ${tTime} da sizning sinov darsingiz bo'lib o'tadi. Kutib qolamiz, ${strVal(lead.full_name)}!`,
          smsType: 'trial_reminder',
        }).catch(() => ({ ok: false, skipped: true }));
        if ((smsRes as any)?.ok) {
          await sbRest(
            'PATCH',
            `leads?id=eq.${encodeURIComponent(strVal(lead.id))}`,
            { trial_reminder_sent_at: new Date().toISOString() },
            'return=minimal'
          ).catch(() => {});
        }
      }
    } catch {
      // non-fatal background tick
    }
  };
  const globalAny = globalThis as any;
  if (!globalAny.__bisTrialReminderTimer) {
    globalAny.__bisTrialReminderTimer = setInterval(() => {
      void runTrialReminderTick();
    }, 5 * 60_000);
    if (typeof globalAny.__bisTrialReminderTimer.unref === 'function') {
      globalAny.__bisTrialReminderTimer.unref();
    }
  }
}
