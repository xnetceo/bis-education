import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { getPgPool } from './pgFallback.ts';

export interface AiExecutionContext {
  userId?: string;
  userName?: string;
  userRole?: string;
  task?: string;
}

export class AiLimitExceededError extends Error {
  status: number;
  limitType: string;
  constructor(message: string, status = 429, limitType = 'limit') {
    super(message);
    this.name = 'AiLimitExceededError';
    this.status = status;
    this.limitType = limitType;
  }
}

const aiContextStorage = new AsyncLocalStorage<AiExecutionContext>();

export function runWithAiContext<T>(ctx: AiExecutionContext, fn: () => T): T {
  const prev = aiContextStorage.getStore();
  return aiContextStorage.run({ ...(prev || {}), ...ctx }, fn);
}

export function getAiContext(): AiExecutionContext {
  return aiContextStorage.getStore() || {};
}

export function isSuperAdminRole(role: unknown): boolean {
  const r = String(role || '').trim().toLowerCase();
  return r === 'admin' || r === 'super_admin' || r === 'owner';
}

// Reference pricing (USD per 1M tokens / per audio hour / per 1K chars).
// Models ending in ":free" are $0.00. Rates are clearly labeled as estimates in Admin UI.
const MODEL_PRICING_PER_1M: Record<string, { inUsd: number; outUsd: number }> = {
  'qwen/qwen3.8-27b': { inUsd: 0.29, outUsd: 0.59 },
  'openai/gpt-oss-20b': { inUsd: 0.075, outUsd: 0.30 },
  'openai/gpt-oss-120b': { inUsd: 0.15, outUsd: 0.60 },
  'llama-3.3-70b-versatile': { inUsd: 0.59, outUsd: 0.79 },
  'llama-3.1-8b-instant': { inUsd: 0.05, outUsd: 0.08 },
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning': { inUsd: 0.0, outUsd: 0.0 },
};

export function estimateAiCostUsd(params: {
  provider: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  audioSeconds?: number;
  charsCount?: number;
}): number {
  const model = String(params.model || '').toLowerCase();
  const provider = String(params.provider || '').toLowerCase();
  if (model.includes(':free')) return 0;

  if (model.includes('whisper-large-v3-turbo')) {
    return (Math.max(0, Number(params.audioSeconds) || 0) / 3600) * 0.04;
  }
  if (model.includes('whisper-large-v3')) {
    return (Math.max(0, Number(params.audioSeconds) || 0) / 3600) * 0.111;
  }
  if (model.includes('orpheus')) {
    return (Math.max(0, Number(params.charsCount) || 0) / 1000) * 0.022;
  }
  const matched =
    MODEL_PRICING_PER_1M[model] ||
    Object.entries(MODEL_PRICING_PER_1M).find(([k]) => model.includes(k))?.[1] ||
    (provider === 'nvidia' ? { inUsd: 0, outUsd: 0 } : { inUsd: 0.15, outUsd: 0.60 });

  const inTokens = Math.max(0, Number(params.promptTokens) || 0);
  const outTokens = Math.max(0, Number(params.completionTokens) || 0);
  return (inTokens / 1_000_000) * matched.inUsd + (outTokens / 1_000_000) * matched.outUsd;
}

export interface AiSettingsRow {
  global_enabled: boolean;
  disabled_message: string;
  usd_to_uzs_rate: number;
}

export interface AiLimitRow {
  id?: string;
  scope_type: 'role' | 'user';
  scope_key: string;
  daily_token_limit: number;
  monthly_token_limit: number;
  daily_voice_turns_limit: number;
  monthly_voice_turns_limit: number;
  daily_requests_limit: number;
  is_blocked: boolean;
  block_reason: string;
}

let cachedSettings: { at: number; data: AiSettingsRow } | null = null;
let cachedLimits: { at: number; rows: AiLimitRow[] } | null = null;
let cachedProviderKeys: { at: number; rows: DecryptedProviderKey[] } | null = null;
const CACHE_TTL_MS = 5_000;

export interface DecryptedProviderKey {
  id: string;
  provider: string;
  label: string;
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  priority: number;
}

function getEncKeyBuffer(): Buffer {
  const seed = String(
    process.env.AI_KEY_ENC_SECRET ||
      process.env.JWT_SECRET ||
      process.env.UPLOAD_SIGNING_SECRET ||
      'bis-edu-local-aes-key-v1'
  );
  return crypto.createHash('sha256').update(seed).digest();
}

export function encryptApiKeySecret(plain: string): { enc: string; hint: string } {
  const clean = String(plain || '').trim();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const hint =
    clean.length <= 10
      ? '****' + clean.slice(-3)
      : `${clean.slice(0, 4)}...${clean.slice(-4)}`;
  return {
    enc: `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`,
    hint,
  };
}

export function decryptApiKeySecret(enc: string): string {
  try {
    const parts = String(enc || '').split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncKeyBuffer(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return '';
  }
}

export async function getActiveProviderKeys(): Promise<DecryptedProviderKey[]> {
  if (cachedProviderKeys && Date.now() - cachedProviderKeys.at < 10_000) {
    return cachedProviderKeys.rows;
  }
  const pool = getPgPool();
  if (!pool) return [];
  try {
    const { rows } = await pool.query(
      `SELECT id, provider, label, api_key_enc, base_url, default_model, priority
       FROM public.ai_provider_keys
       WHERE is_active = TRUE
       ORDER BY priority ASC, created_at ASC`
    );
    const out: DecryptedProviderKey[] = [];
    for (const r of rows) {
      const apiKey = decryptApiKeySecret(r.api_key_enc);
      if (!apiKey) continue;
      out.push({
        id: String(r.id),
        provider: String(r.provider || '').toLowerCase(),
        label: String(r.label || ''),
        apiKey,
        baseUrl: String(r.base_url || '').replace(/\/+$/, ''),
        defaultModel: String(r.default_model || '').trim(),
        priority: Number(r.priority) || 10,
      });
    }
    cachedProviderKeys = { at: Date.now(), rows: out };
    return out;
  } catch {
    return [];
  }
}

export function invalidateAiGovernanceCache(): void {
  cachedSettings = null;
  cachedLimits = null;
  cachedProviderKeys = null;
}

async function loadAiSettings(): Promise<AiSettingsRow> {
  if (cachedSettings && Date.now() - cachedSettings.at < CACHE_TTL_MS) {
    return cachedSettings.data;
  }
  const pool = getPgPool();
  if (!pool) {
    return {
      global_enabled: true,
      disabled_message: "AI tizimi vaqtincha to'xtatilgan.",
      usd_to_uzs_rate: 12800,
    };
  }
  try {
    const { rows } = await pool.query(
      'SELECT global_enabled, disabled_message, usd_to_uzs_rate FROM public.ai_settings WHERE id = 1 LIMIT 1'
    );
    const data: AiSettingsRow = rows[0]
      ? {
          global_enabled: rows[0].global_enabled !== false,
          disabled_message: String(rows[0].disabled_message || "AI tizimi vaqtincha to'xtatilgan."),
          usd_to_uzs_rate: Math.max(1000, Number(rows[0].usd_to_uzs_rate) || 12800),
        }
      : {
          global_enabled: true,
          disabled_message: "AI tizimi vaqtincha to'xtatilgan.",
          usd_to_uzs_rate: 12800,
        };
    cachedSettings = { at: Date.now(), data };
    return data;
  } catch {
    return {
      global_enabled: true,
      disabled_message: "AI tizimi vaqtincha to'xtatilgan.",
      usd_to_uzs_rate: 12800,
    };
  }
}

async function loadAiLimits(): Promise<AiLimitRow[]> {
  if (cachedLimits && Date.now() - cachedLimits.at < CACHE_TTL_MS) {
    return cachedLimits.rows;
  }
  const pool = getPgPool();
  if (!pool) return [];
  try {
    const { rows } = await pool.query('SELECT * FROM public.ai_limits');
    const normalized: AiLimitRow[] = rows.map((r: any) => ({
      id: r.id,
      scope_type: r.scope_type === 'user' ? 'user' : 'role',
      scope_key: String(r.scope_key || ''),
      daily_token_limit: Math.max(0, Number(r.daily_token_limit) || 0),
      monthly_token_limit: Math.max(0, Number(r.monthly_token_limit) || 0),
      daily_voice_turns_limit: Math.max(0, Number(r.daily_voice_turns_limit) || 0),
      monthly_voice_turns_limit: Math.max(0, Number(r.monthly_voice_turns_limit) || 0),
      daily_requests_limit: Math.max(0, Number(r.daily_requests_limit) || 0),
      is_blocked: Boolean(r.is_blocked),
      block_reason: String(r.block_reason || ''),
    }));
    cachedLimits = { at: Date.now(), rows: normalized };
    return normalized;
  } catch {
    return [];
  }
}

export async function checkAiLimitBeforeCall(
  kind: 'chat' | 'stt' | 'tts'
): Promise<{ allowed: boolean; status?: number; reason?: string; limitType?: string }> {
  const ctx = getAiContext();
  if (isSuperAdminRole(ctx.userRole)) return { allowed: true };

  const settings = await loadAiSettings();
  if (!settings.global_enabled) {
    return {
      allowed: false,
      status: 503,
      limitType: 'global_disabled',
      reason: settings.disabled_message || "AI tizimi administrator tomonidan vaqtincha to'xtatilgan.",
    };
  }

  const userId = String(ctx.userId || '').trim();
  const userRole = String(ctx.userRole || '').trim().toLowerCase();
  if (!userId) return { allowed: true };

  const limits = await loadAiLimits();
  const userRule = limits.find((l) => l.scope_type === 'user' && l.scope_key === userId);
  const roleRule = limits.find((l) => l.scope_type === 'role' && l.scope_key === userRole);
  const eff = userRule || roleRule;
  if (!eff) return { allowed: true };

  if (eff.is_blocked) {
    return {
      allowed: false,
      status: 403,
      limitType: 'blocked',
      reason: eff.block_reason || "AI dan foydalanishingiz administrator tomonidan vaqtincha cheklangan.",
    };
  }

  const hasAnyCap =
    eff.daily_token_limit > 0 ||
    eff.monthly_token_limit > 0 ||
    eff.daily_voice_turns_limit > 0 ||
    eff.monthly_voice_turns_limit > 0 ||
    eff.daily_requests_limit > 0;
  if (!hasAnyCap) return { allowed: true };

  const pool = getPgPool();
  if (!pool) return { allowed: true };
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
  if (!isUuid) return { allowed: true };

  try {
    const { rows } = await pool.query(
      `SELECT
         COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS today_tokens,
         COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS month_tokens,
         COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS today_requests,
         COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false AND task IN ('stt','voice_turn')), 0)::int AS today_voice,
         COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false AND task IN ('stt','voice_turn')), 0)::int AS month_voice
       FROM public.ai_usage_logs
       WHERE user_id = $1
         AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent'`,
      [userId]
    );
    const u = rows[0] || {};
    const todayTokens = Number(u.today_tokens) || 0;
    const monthTokens = Number(u.month_tokens) || 0;
    const todayReqs = Number(u.today_requests) || 0;
    const todayVoice = Number(u.today_voice) || 0;
    const monthVoice = Number(u.month_voice) || 0;

    const isVoiceCheck = kind === 'stt' || String(ctx.task || '') === 'voice_turn';
    if (isVoiceCheck && eff.daily_voice_turns_limit > 0 && todayVoice >= eff.daily_voice_turns_limit) {
      return {
        allowed: false,
        status: 429,
        limitType: 'daily_voice',
        reason: `Bugungi ovozli AI suhbat limitingiz tugadi (${todayVoice}/${eff.daily_voice_turns_limit}). Ertaga qayta urinib ko'ring yoki ma'muriyatga murojaat qiling.`,
      };
    }
    if (isVoiceCheck && eff.monthly_voice_turns_limit > 0 && monthVoice >= eff.monthly_voice_turns_limit) {
      return {
        allowed: false,
        status: 429,
        limitType: 'monthly_voice',
        reason: `Oylik ovozli AI suhbat limitingiz tugadi (${monthVoice}/${eff.monthly_voice_turns_limit}). Ma'muriyatga murojaat qiling.`,
      };
    }
    if (eff.daily_token_limit > 0 && todayTokens >= eff.daily_token_limit) {
      return {
        allowed: false,
        status: 429,
        limitType: 'daily_tokens',
        reason: `Bugungi AI token limitingiz tugadi (${todayTokens.toLocaleString('uz-UZ')}/${eff.daily_token_limit.toLocaleString('uz-UZ')}). Ertaga yangilanadi.`,
      };
    }
    if (eff.monthly_token_limit > 0 && monthTokens >= eff.monthly_token_limit) {
      return {
        allowed: false,
        status: 429,
        limitType: 'monthly_tokens',
        reason: `Oylik AI token limitingiz tugadi (${monthTokens.toLocaleString('uz-UZ')}/${eff.monthly_token_limit.toLocaleString('uz-UZ')}). Ma'muriyatga murojaat qiling.`,
      };
    }
    if (eff.daily_requests_limit > 0 && todayReqs >= eff.daily_requests_limit) {
      return {
        allowed: false,
        status: 429,
        limitType: 'daily_requests',
        reason: `Bugungi AI so'rovlar limitingiz tugadi (${todayReqs}/${eff.daily_requests_limit}). Ertaga yangilanadi.`,
      };
    }
  } catch {
    // Non-fatal fallback
  }
  return { allowed: true };
}

export async function assertAiAllowedOrThrow(kind: 'chat' | 'stt' | 'tts'): Promise<void> {
  const check = await checkAiLimitBeforeCall(kind);
  if (!check.allowed) {
    throw new AiLimitExceededError(check.reason || "AI limitingiz tugadi.", check.status || 429, check.limitType || 'limit');
  }
}

export function logAiUsage(params: {
  provider: string;
  model: string;
  task?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  isEstimated?: boolean;
  audioSeconds?: number;
  charsCount?: number;
  latencyMs?: number;
  isError?: boolean;
  statusCode?: number;
}): void {
  const pool = getPgPool();
  if (!pool) return;
  const ctx = getAiContext();
  const rawUid = String(ctx.userId || '').trim();
  const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawUid)
    ? rawUid
    : null;
  const promptTokens = Math.max(0, Math.round(Number(params.promptTokens) || 0));
  const completionTokens = Math.max(0, Math.round(Number(params.completionTokens) || 0));
  const totalTokens = Math.max(0, Math.round(Number(params.totalTokens) || promptTokens + completionTokens));
  const audioSeconds = Math.max(0, Number(params.audioSeconds) || 0);
  const charsCount = Math.max(0, Math.round(Number(params.charsCount) || 0));
  const task = String(ctx.task || params.task || 'chat').slice(0, 40);
  const cost = params.isError
    ? 0
    : estimateAiCostUsd({
        provider: params.provider,
        model: params.model,
        promptTokens,
        completionTokens,
        audioSeconds,
        charsCount,
      });

  pool
    .query(
      `INSERT INTO public.ai_usage_logs
        (user_id, user_name, user_role, provider, model, task, prompt_tokens, completion_tokens, total_tokens, is_estimated, audio_seconds, chars_count, estimated_cost_usd, latency_ms, is_error, status_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        userId,
        String(ctx.userName || '').slice(0, 160),
        String(ctx.userRole || 'unknown').toLowerCase().slice(0, 32),
        String(params.provider || 'unknown').slice(0, 32),
        String(params.model || 'unknown').slice(0, 140),
        task,
        promptTokens,
        completionTokens,
        totalTokens,
        Boolean(params.isEstimated),
        audioSeconds,
        charsCount,
        cost,
        Math.max(0, Math.round(Number(params.latencyMs) || 0)),
        Boolean(params.isError),
        Math.round(Number(params.statusCode) || 200),
      ]
    )
    .catch((err) => {
      console.warn('[aiGovernance] logAiUsage warning:', err?.message || err);
    });
}

