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
import { broadcastWsEvent } from './wsHub.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface LeadsRoutesDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const VALID_CHANNEL_TYPES = new Set(['instagram_ads', 'instagram_dm', 'telegram_bot', 'website']);
const VALID_LEAD_SOURCES = new Set(['instagram', 'telegram', 'website', 'phone', 'walk_in']);
const VALID_LEAD_STAGES = new Set(['new', 'callback', 'trial', 'enrolled', 'lost']);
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

  let derivedStage = strVal(existingLead.stage || 'new');
  if (input.stage && VALID_LEAD_STAGES.has(strVal(input.stage))) {
    derivedStage = strVal(input.stage);
  } else if (outcome === 'trial_agreed') {
    derivedStage = 'trial';
  } else if (outcome === 'declined') {
    derivedStage = 'lost';
  } else if (outcome === 'no_answer' || outcome === 'busy' || outcome === 'thinking' || nextCallAt) {
    if (derivedStage === 'new') derivedStage = 'callback';
  } else if (outcome === 'answered' && derivedStage === 'new') {
    derivedStage = 'callback';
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
    hasToken: Boolean(strVal(ch.access_token)),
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
    branchName: firstNonEmpty(row.branch_name, 'Asosiy filial'),
    channelId: strVal(row.channel_id),
    fullName: stripRoleParentheses(strVal(row.full_name)) || 'Yangi mijoz',
    phone: strVal(row.phone),
    phoneNormalized: strVal(row.phone_normalized),
    username: strVal(row.username),
    externalUserId: strVal(row.external_user_id),
    externalLeadId: strVal(row.external_lead_id),
    source: firstNonEmpty(row.source, 'phone'),
    sourceDetail: strVal(row.source_detail),
    interestedCourse: strVal(row.interested_course),
    preferredTime: strVal(row.preferred_time),
    stage: firstNonEmpty(row.stage, 'new'),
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
          notification_id: crypto.randomUUID(),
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

  const leadId = crypto.randomUUID();
  const payload = {
    id: leadId,
    branch_name: branchName,
    channel_id: nullIfEmpty(params.channelId),
    full_name: fullName,
    phone: phoneNorm || rawPhone,
    phone_normalized: phoneNorm,
    username,
    external_user_id: externalUserId,
    external_lead_id: externalLeadId,
    source,
    source_detail: sourceDetail,
    interested_course: interestedCourse,
    preferred_time: preferredTime,
    stage: 'new',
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
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = strVal(req.query['hub.mode']);
    const token = strVal(req.query['hub.verify_token']);
    const challenge = strVal(req.query['hub.challenge']);
    const expected = strVal(process.env.META_WEBHOOK_VERIFY_TOKEN);

    if (mode !== 'subscribe' || !expected || !token) {
      return res.status(403).send('Forbidden');
    }
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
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
      if (appSecret) {
        const sigHeader = strVal(req.headers['x-hub-signature-256']);
        if (!verifyMetaSignature(rawBuf, sigHeader, appSecret)) {
          return res.status(403).json({ ok: false, error: 'Invalid Meta signature' });
        }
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
            sourceDetail,
            interestedCourse,
          });
          processed += 1;
        }

        // (B) Instagram Direct messaging
        const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
        for (const ev of messaging) {
          const senderId = strVal(ev?.sender?.id);
          const msgText = strVal(ev?.message?.text);
          if (!senderId || ev?.message?.is_echo) continue;
          const extractedPhone = extractUzPhoneFromText(msgText);
          await ingestIncomingLead({
            branchName,
            channelId,
            fullName: firstNonEmpty(ev?.sender?.name, ev?.sender?.username, `Instagram #${senderId.slice(-4)}`),
            username: strVal(ev?.sender?.username),
            phone: extractedPhone,
            externalUserId: senderId,
            source: 'instagram',
            sourceDetail: firstNonEmpty(channel.display_name ? `Instagram Direct (${channel.display_name})` : '', 'Instagram Direct'),
            incomingMessageText: msgText,
          });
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
        `lead_channels?webhook_key=eq.${encodeURIComponent(webhookKey)}&is_active=eq.true&select=id,branch_name,channel_type,display_name,access_token&limit=1`
      );
      const channel = channels[0];
      if (!channel) {
        return res.status(404).json({ ok: false, error: 'Kanal faol emas' });
      }

      const update = req.body && typeof req.body === 'object' ? req.body : {};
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
          sourceDetail: firstNonEmpty(channel.display_name, 'Telegram bot'),
          incomingMessageText: text === '/start' ? '' : text,
        });
      }

      // Send Uzbek confirmation via official Telegram Bot API
      const botToken = strVal(channel.access_token);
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
      const webhookKey = crypto.randomBytes(18).toString('hex');
      const baseUrl = resolveAppBaseUrl(req);

      if ((channelType === 'instagram_ads' || channelType === 'instagram_dm') && !externalPageId) {
        return res.status(400).json({ ok: false, error: 'Facebook / Instagram Page ID kiriting.' });
      }

      let telegramWebhookStatus = '';
      if (channelType === 'telegram_bot') {
        if (!accessToken) {
          return res.status(400).json({ ok: false, error: 'Telegram Bot tokenini kiriting.' });
        }
        // Verify bot via Telegram getMe & configure setWebhook automatically
        try {
          const meRes = await fetch(
            `https://api.telegram.org/bot${encodeURIComponent(accessToken)}/getMe`
          );
          const meJson: any = await meRes.json().catch(() => null);
          if (!meRes.ok || !meJson?.ok) {
            return res.status(400).json({
              ok: false,
              error: "Telegram bot tokeni noto'g'ri yoki faol emas.",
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
              }
            );
            const setJson: any = await setRes.json().catch(() => null);
            telegramWebhookStatus = setJson?.ok ? 'connected' : 'manual_needed';
          }
        } catch {
          return res.status(400).json({
            ok: false,
            error: "Telegram API bilan bog'lanib bo'lmadi. Tokenni tekshiring.",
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

      return res.status(201).json({
        ok: true,
        channel: sanitizeChannelForClient(ins.data?.[0] || record, baseUrl),
        telegramWebhookStatus,
        message: `${displayName} kanali ulandi.`,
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
      return res.json({ ok: true, message: "Kanal o'chirildi." });
    } catch (err: any) {
      console.error('[DELETE /api/reception/channels/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kanalni o'chirishda xatolik." });
    }
  });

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
      const source =
        type === 'telegram_bot' ? 'telegram' : type === 'website' ? 'website' : 'instagram';
      const suffix = String(Date.now()).slice(-4);
      const result = await ingestIncomingLead({
        branchName: firstNonEmpty(ch.branch_name, 'Asosiy filial'),
        channelId: strVal(ch.id),
        fullName: `Sinov mijoz #${suffix}`,
        phone: `+99890${String(1000000 + Math.floor(Math.random() * 8999999))}`,
        source,
        sourceDetail: `${firstNonEmpty(ch.display_name, type)} (Sinov)`,
        interestedCourse: 'General English',
        incomingMessageText: "Assalomu alaykum, kurs narxi va jadvali haqida ma'lumot bersangiz.",
      });

      if (!result.ok) {
        return res.status(500).json({ ok: false, error: result.error });
      }
      return res.json({
        ok: true,
        lead: result.lead ? formatLeadForClient(result.lead) : null,
        message: "Sinov lidi muvaffaqiyatli yaratildi. Lidlar bo'limida ko'rishingiz mumkin.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/channels/:id/test]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Sinov lidini yuborishda xatolik." });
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
      const stageFilter = strVal(req.query.stage || 'all').toLowerCase();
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
        telegram: 0,
        website: 0,
        phone: 0,
      };
      const countsByStage: Record<string, number> = {
        all: allRows.length,
        new: 0,
        callback: 0,
        trial: 0,
        enrolled: 0,
        lost: 0,
      };
      const nowMs = Date.now();
      let overdueCallbacksCount = 0;

      for (const r of allRows) {
        const src = strVal(r.source).toLowerCase();
        if (src === 'instagram') countsBySource.instagram += 1;
        else if (src === 'telegram') countsBySource.telegram += 1;
        else if (src === 'website') countsBySource.website += 1;
        else countsBySource.phone += 1;

        const st = strVal(r.stage || 'new').toLowerCase();
        if (countsByStage[st] !== undefined) countsByStage[st] += 1;

        if (r.next_call_at && st !== 'enrolled' && st !== 'lost') {
          const ts = Date.parse(String(r.next_call_at));
          if (Number.isFinite(ts) && ts <= nowMs) overdueCallbacksCount += 1;
        }
      }

      const filtered = allRows
        .filter((r) => {
          if (sourceFilter && sourceFilter !== 'all') {
            const src = strVal(r.source).toLowerCase();
            if (sourceFilter === 'phone') {
              if (src !== 'phone' && src !== 'walk_in') return false;
            } else if (src !== sourceFilter) {
              return false;
            }
          }
          if (stageFilter && stageFilter !== 'all' && strVal(r.stage).toLowerCase() !== stageFilter) {
            return false;
          }
          if (q) {
            const hay = `${strVal(r.full_name)} ${strVal(r.phone)} ${strVal(r.username)} ${strVal(r.interested_course)} ${strVal(r.source_detail)} ${strVal(r.last_answer)}`.toLowerCase();
            if (!hay.includes(q)) return false;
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

      const { patch, logEntry } = computeLeadCallUpdate(existing, {
        outcome,
        answerText: answerText || outcome,
        nextCallAt,
        stage,
      });

      const logRecord = {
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
      if (body.stage !== undefined && VALID_LEAD_STAGES.has(strVal(body.stage))) {
        patch.stage = strVal(body.stage);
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

      await sbRest(
        'PATCH',
        `leads?id=eq.${encodeURIComponent(id)}`,
        {
          stage: 'trial',
          trial_lesson_id: trialId,
          last_outcome: 'trial_agreed',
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
            notification_id: crypto.randomUUID(),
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

      const allUsers = await sbOptionalGet('users?select=user_id,display_code,role');
      const existingCodes = allUsers.map((u) => strVal(u.display_code)).filter(Boolean);
      const studentCode = nextRoleDisplayCode('student', existingCodes, allUsers.length);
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
        await sbRest(
          'POST',
          'group_enrollments',
          {
            enrollment_id: crypto.randomUUID(),
            group_id: groupId,
            student_id: studentId,
            payment_status: 'unpaid',
            enrolled_at: nowIso,
          },
          'return=minimal'
        ).catch(() => {});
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
}
