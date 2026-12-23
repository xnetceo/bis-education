import type { Express, Request, Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getPgPool } from './pgFallback.ts';
import {
  decryptApiKeySecret,
  encryptApiKeySecret,
  invalidateAiGovernanceCache,
  isSuperAdminRole,
} from './aiGovernance.ts';
import { getAiRouterStatus } from './nvidiaClient.ts';
import { queryUserActivityReport } from './wsHub.ts';
import { notifyUserPasswordEventTelegram } from './telegramSecurityBot.ts';

interface AdminRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const jsonParser = express.json({ limit: '512kb' });

async function requireSuperAdmin(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<any | null> {
  const actor = await verifyBearerWithGo(String(req.headers.authorization || '').trim());
  if (!actor) {
    res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    return null;
  }
  const role = String(actor.dbRole || actor.role || '').trim().toLowerCase();
  if (!isSuperAdminRole(role)) {
    // Return 403 without exposing any admin details
    res.status(403).json({ ok: false, error: 'Kirish taqiqlangan.' });
    return null;
  }
  return actor;
}

function resolveMonthRange(rawMonth: unknown): { monthKey: string; startIso: string; endIso: string } {
  const m = String(rawMonth || '').trim();
  const now = new Date();
  const tashkentNow = new Date(now.getTime() + 5 * 3600 * 1000);
  const defaultMonth = `${tashkentNow.getUTCFullYear()}-${String(tashkentNow.getUTCMonth() + 1).padStart(2, '0')}`;
  const valid = /^\d{4}-\d{2}$/.test(m) ? m : defaultMonth;
  const [yr, mo] = valid.split('-').map(Number);
  const start = new Date(Date.UTC(yr, mo - 1, 1, -5, 0, 0)); // 00:00 Asia/Tashkent
  const end = new Date(Date.UTC(yr, mo, 1, -5, 0, 0));
  return { monthKey: valid, startIso: start.toISOString(), endIso: end.toISOString() };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function registerAdminRoutes(app: Express, deps: AdminRouteDeps) {
  // 1. Overview KPIs
  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    try {
      const [usersAgg, groupsAgg, aiAgg, settingsRes, onlineUsers] = await Promise.all([
        pool.query(`
          SELECT
            COUNT(*)::int AS total_users,
            COUNT(*) FILTER (WHERE role::text = 'student' AND is_active = true)::int AS students,
            COUNT(*) FILTER (WHERE role::text IN ('main_teacher','support_teacher') AND is_active = true)::int AS teachers,
            COUNT(*) FILTER (WHERE role::text = 'reception' AND is_active = true)::int AS reception,
            COUNT(*) FILTER (WHERE role::text = 'director' AND is_active = true)::int AS directors,
            COUNT(*) FILTER (WHERE is_hidden = true)::int AS hidden_admins
          FROM public.users
        `),
        pool.query(`
          SELECT
            COUNT(*) FILTER (WHERE is_active = true AND COALESCE(approval_status,'active') = 'active')::int AS active_groups,
            COUNT(*) FILTER (WHERE approval_status = 'pending_approval')::int AS pending_groups,
            COUNT(*) FILTER (WHERE approval_status = 'recruiting')::int AS recruiting_groups
          FROM public.groups
        `),
        pool.query(`
          SELECT
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS today_requests,
            COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::bigint AS today_tokens,
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false AND task IN ('stt','voice_turn')), 0)::int AS today_voice_turns,
            COALESCE(SUM(estimated_cost_usd) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::float AS today_cost_usd,
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS month_requests,
            COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::bigint AS month_tokens,
            COALESCE(SUM(estimated_cost_usd) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::float AS month_cost_usd,
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = true), 0)::int AS today_errors
          FROM public.ai_usage_logs
        `),
        pool.query('SELECT global_enabled, disabled_message, usd_to_uzs_rate FROM public.ai_settings WHERE id = 1 LIMIT 1'),
        queryUserActivityReport({ includeHidden: false }),
      ]);

      const settings = settingsRes.rows[0] || { global_enabled: true, usd_to_uzs_rate: 12800 };
      const usdRate = Number(settings.usd_to_uzs_rate) || 12800;
      const ai = aiAgg.rows[0] || {};
      const onlineCount = onlineUsers.filter((u: any) => Boolean(u.is_online)).length;

      res.json({
        ok: true,
        users: usersAgg.rows[0],
        groups: groupsAgg.rows[0],
        onlineNow: onlineCount,
        ai: {
          globalEnabled: settings.global_enabled !== false,
          usdToUzsRate: usdRate,
          todayRequests: Number(ai.today_requests) || 0,
          todayTokens: Number(ai.today_tokens) || 0,
          todayVoiceTurns: Number(ai.today_voice_turns) || 0,
          todayCostUsd: Number(ai.today_cost_usd) || 0,
          todayCostUzs: Math.round((Number(ai.today_cost_usd) || 0) * usdRate),
          monthRequests: Number(ai.month_requests) || 0,
          monthTokens: Number(ai.month_tokens) || 0,
          monthCostUsd: Number(ai.month_cost_usd) || 0,
          monthCostUzs: Math.round((Number(ai.month_cost_usd) || 0) * usdRate),
          todayErrors: Number(ai.today_errors) || 0,
        },
        aiRouter: getAiRouterStatus(),
      });
    } catch (err: any) {
      console.error('[GET /api/admin/overview]:', err?.message || err);
      res.status(500).json({ ok: false, error: "Admin ma'lumotlarini yuklashda xatolik." });
    }
  });

  // 2. AI Token Usage & Monthly Accounting Breakdown
  app.get('/api/admin/ai-usage', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const { monthKey, startIso, endIso } = resolveMonthRange(req.query.month);
    try {
      const [settingsRes, summaryRes, byUserRes, byModelRes, byRoleRes, dailyRes, recentRes, allLimitsRes] = await Promise.all([
        pool.query('SELECT usd_to_uzs_rate, global_enabled FROM public.ai_settings WHERE id = 1 LIMIT 1'),
        pool.query(
          `SELECT
             COALESCE(COUNT(*) FILTER (WHERE is_error = false), 0)::int AS requests,
             COALESCE(COUNT(*) FILTER (WHERE is_error = true), 0)::int AS errors,
             COALESCE(SUM(prompt_tokens) FILTER (WHERE is_error = false), 0)::bigint AS prompt_tokens,
             COALESCE(SUM(completion_tokens) FILTER (WHERE is_error = false), 0)::bigint AS completion_tokens,
             COALESCE(SUM(total_tokens) FILTER (WHERE is_error = false), 0)::bigint AS total_tokens,
             COALESCE(COUNT(*) FILTER (WHERE is_error = false AND task IN ('stt','voice_turn')), 0)::int AS voice_turns,
             COALESCE(SUM(audio_seconds) FILTER (WHERE is_error = false), 0)::float AS audio_seconds,
             COALESCE(SUM(estimated_cost_usd) FILTER (WHERE is_error = false), 0)::float AS cost_usd,
             COALESCE(AVG(latency_ms) FILTER (WHERE is_error = false AND latency_ms > 0), 0)::int AS avg_latency_ms
           FROM public.ai_usage_logs
           WHERE created_at >= $1 AND created_at < $2`,
          [startIso, endIso]
        ),
        pool.query(
          `SELECT
             l.user_id,
             COALESCE(NULLIF(MAX(u.full_name), ''), NULLIF(MAX(l.user_name), ''), 'Tizim / Noma''lum') AS full_name,
             COALESCE(NULLIF(MAX(u.display_code), ''), '') AS display_code,
             COALESCE(NULLIF(MAX(u.role::text), ''), NULLIF(MAX(l.user_role), ''), 'unknown') AS role,
             COUNT(*) FILTER (WHERE l.is_error = false)::int AS requests,
             COUNT(*) FILTER (WHERE l.is_error = true)::int AS errors,
             COALESCE(SUM(l.prompt_tokens) FILTER (WHERE l.is_error = false), 0)::bigint AS prompt_tokens,
             COALESCE(SUM(l.completion_tokens) FILTER (WHERE l.is_error = false), 0)::bigint AS completion_tokens,
             COALESCE(SUM(l.total_tokens) FILTER (WHERE l.is_error = false), 0)::bigint AS total_tokens,
             COALESCE(COUNT(*) FILTER (WHERE l.is_error = false AND l.task IN ('stt','voice_turn')), 0)::int AS voice_turns,
             COALESCE(SUM(l.audio_seconds) FILTER (WHERE l.is_error = false), 0)::float AS audio_seconds,
             COALESCE(SUM(l.estimated_cost_usd) FILTER (WHERE l.is_error = false), 0)::float AS cost_usd,
             (ARRAY_AGG(l.provider || ':' || l.model ORDER BY l.created_at DESC) FILTER (WHERE l.is_error = false))[1] AS last_model,
             MAX(l.created_at) AS last_used_at
           FROM public.ai_usage_logs l
           LEFT JOIN public.users u ON u.user_id = l.user_id
           WHERE l.created_at >= $1 AND l.created_at < $2
           GROUP BY l.user_id
           ORDER BY total_tokens DESC, requests DESC
           LIMIT 200`,
          [startIso, endIso]
        ),
        pool.query(
          `SELECT
             provider,
             model,
             COUNT(*) FILTER (WHERE is_error = false)::int AS requests,
             COUNT(*) FILTER (WHERE is_error = true)::int AS errors,
             COALESCE(SUM(prompt_tokens) FILTER (WHERE is_error = false), 0)::bigint AS prompt_tokens,
             COALESCE(SUM(completion_tokens) FILTER (WHERE is_error = false), 0)::bigint AS completion_tokens,
             COALESCE(SUM(total_tokens) FILTER (WHERE is_error = false), 0)::bigint AS total_tokens,
             COALESCE(SUM(audio_seconds) FILTER (WHERE is_error = false), 0)::float AS audio_seconds,
             COALESCE(SUM(chars_count) FILTER (WHERE is_error = false), 0)::bigint AS chars_count,
             COALESCE(SUM(estimated_cost_usd) FILTER (WHERE is_error = false), 0)::float AS cost_usd,
             COALESCE(AVG(latency_ms) FILTER (WHERE is_error = false AND latency_ms > 0), 0)::int AS avg_latency_ms
           FROM public.ai_usage_logs
           WHERE created_at >= $1 AND created_at < $2
           GROUP BY provider, model
           ORDER BY total_tokens DESC, requests DESC`,
          [startIso, endIso]
        ),
        pool.query(
          `SELECT
             user_role AS role,
             COUNT(*) FILTER (WHERE is_error = false)::int AS requests,
             COALESCE(SUM(total_tokens) FILTER (WHERE is_error = false), 0)::bigint AS total_tokens,
             COALESCE(COUNT(*) FILTER (WHERE is_error = false AND task IN ('stt','voice_turn')), 0)::int AS voice_turns,
             COALESCE(SUM(estimated_cost_usd) FILTER (WHERE is_error = false), 0)::float AS cost_usd
           FROM public.ai_usage_logs
           WHERE created_at >= $1 AND created_at < $2
           GROUP BY user_role
           ORDER BY total_tokens DESC`,
          [startIso, endIso]
        ),
        pool.query(
          `SELECT
             to_char(created_at AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD') AS day,
             COUNT(*) FILTER (WHERE is_error = false)::int AS requests,
             COALESCE(SUM(total_tokens) FILTER (WHERE is_error = false), 0)::bigint AS total_tokens,
             COALESCE(SUM(estimated_cost_usd) FILTER (WHERE is_error = false), 0)::float AS cost_usd
           FROM public.ai_usage_logs
           WHERE created_at >= $1 AND created_at < $2
           GROUP BY day
           ORDER BY day ASC`,
          [startIso, endIso]
        ),
        pool.query(
          `SELECT
             l.id, l.user_id, COALESCE(NULLIF(u.full_name, ''), NULLIF(l.user_name, ''), 'Tizim') AS user_name,
             COALESCE(NULLIF(u.role::text, ''), l.user_role) AS user_role,
             l.provider, l.model, l.task, l.prompt_tokens, l.completion_tokens, l.total_tokens,
             l.is_estimated, l.audio_seconds, l.estimated_cost_usd, l.latency_ms, l.is_error, l.status_code, l.created_at
           FROM public.ai_usage_logs l
           LEFT JOIN public.users u ON u.user_id = l.user_id
           WHERE l.created_at >= $1 AND l.created_at < $2
           ORDER BY l.created_at DESC
           LIMIT 100`,
          [startIso, endIso]
        ),
        pool.query('SELECT scope_type, scope_key, is_blocked, daily_token_limit, monthly_token_limit, daily_voice_turns_limit FROM public.ai_limits'),
      ]);

      const usdRate = Number(settingsRes.rows[0]?.usd_to_uzs_rate) || 12800;
      const limitByUser = new Map<string, any>();
      for (const lr of allLimitsRes.rows) {
        if (lr.scope_type === 'user') limitByUser.set(String(lr.scope_key), lr);
      }

      const s = summaryRes.rows[0] || {};
      res.json({
        ok: true,
        month: monthKey,
        usdToUzsRate: usdRate,
        globalEnabled: settingsRes.rows[0]?.global_enabled !== false,
        summary: {
          requests: Number(s.requests) || 0,
          errors: Number(s.errors) || 0,
          promptTokens: Number(s.prompt_tokens) || 0,
          completionTokens: Number(s.completion_tokens) || 0,
          totalTokens: Number(s.total_tokens) || 0,
          voiceTurns: Number(s.voice_turns) || 0,
          audioSeconds: Number(s.audio_seconds) || 0,
          costUsd: Number(s.cost_usd) || 0,
          costUzs: Math.round((Number(s.cost_usd) || 0) * usdRate),
          avgLatencyMs: Number(s.avg_latency_ms) || 0,
        },
        byUser: byUserRes.rows.map((r: any) => {
          const lim = r.user_id ? limitByUser.get(String(r.user_id)) : null;
          return {
            userId: r.user_id,
            fullName: r.full_name,
            displayCode: r.display_code,
            role: r.role,
            requests: Number(r.requests) || 0,
            errors: Number(r.errors) || 0,
            promptTokens: Number(r.prompt_tokens) || 0,
            completionTokens: Number(r.completion_tokens) || 0,
            totalTokens: Number(r.total_tokens) || 0,
            voiceTurns: Number(r.voice_turns) || 0,
            audioSeconds: Number(r.audio_seconds) || 0,
            costUsd: Number(r.cost_usd) || 0,
            costUzs: Math.round((Number(r.cost_usd) || 0) * usdRate),
            lastModel: r.last_model || '',
            lastUsedAt: r.last_used_at,
            isBlocked: Boolean(lim?.is_blocked),
          };
        }),
        byModel: byModelRes.rows.map((r: any) => ({
          provider: r.provider,
          model: r.model,
          requests: Number(r.requests) || 0,
          errors: Number(r.errors) || 0,
          promptTokens: Number(r.prompt_tokens) || 0,
          completionTokens: Number(r.completion_tokens) || 0,
          totalTokens: Number(r.total_tokens) || 0,
          audioSeconds: Number(r.audio_seconds) || 0,
          charsCount: Number(r.chars_count) || 0,
          costUsd: Number(r.cost_usd) || 0,
          costUzs: Math.round((Number(r.cost_usd) || 0) * usdRate),
          avgLatencyMs: Number(r.avg_latency_ms) || 0,
        })),
        byRole: byRoleRes.rows.map((r: any) => ({
          role: r.role,
          requests: Number(r.requests) || 0,
          totalTokens: Number(r.total_tokens) || 0,
          voiceTurns: Number(r.voice_turns) || 0,
          costUsd: Number(r.cost_usd) || 0,
          costUzs: Math.round((Number(r.cost_usd) || 0) * usdRate),
        })),
        dailySeries: dailyRes.rows.map((r: any) => ({
          day: r.day,
          requests: Number(r.requests) || 0,
          totalTokens: Number(r.total_tokens) || 0,
          costUsd: Number(r.cost_usd) || 0,
        })),
        recentLogs: recentRes.rows.map((r: any) => ({
          id: r.id,
          userId: r.user_id,
          userName: r.user_name,
          userRole: r.user_role,
          provider: r.provider,
          model: r.model,
          task: r.task,
          promptTokens: Number(r.prompt_tokens) || 0,
          completionTokens: Number(r.completion_tokens) || 0,
          totalTokens: Number(r.total_tokens) || 0,
          isEstimated: Boolean(r.is_estimated),
          audioSeconds: Number(r.audio_seconds) || 0,
          costUsd: Number(r.estimated_cost_usd) || 0,
          latencyMs: Number(r.latency_ms) || 0,
          isError: Boolean(r.is_error),
          statusCode: Number(r.status_code) || 200,
          createdAt: r.created_at,
        })),
      });
    } catch (err: any) {
      console.error('[GET /api/admin/ai-usage]:', err?.message || err);
      res.status(500).json({ ok: false, error: "AI sarfini yuklashda xatolik." });
    }
  });

  // 2B. Export Monthly AI Usage CSV
  app.get('/api/admin/ai-usage/export.csv', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).send('Database unavailable');
      return;
    }
    const { monthKey, startIso, endIso } = resolveMonthRange(req.query.month);
    const { rows } = await pool.query(
      `SELECT l.created_at, COALESCE(NULLIF(u.full_name,''), l.user_name, 'Tizim') AS user_name,
              COALESCE(u.role::text, l.user_role) AS user_role,
              l.provider, l.model, l.task, l.prompt_tokens, l.completion_tokens, l.total_tokens,
              l.audio_seconds, l.estimated_cost_usd, l.latency_ms, l.status_code
       FROM public.ai_usage_logs l
       LEFT JOIN public.users u ON u.user_id = l.user_id
       WHERE l.created_at >= $1 AND l.created_at < $2
       ORDER BY l.created_at DESC`,
      [startIso, endIso]
    );
    const header = ['Vaqt', 'Foydalanuvchi', 'Rol', 'Provayder', 'Model', 'Vazifa', 'Prompt Tokens', 'Completion Tokens', 'Jami Tokens', 'Audio (sek)', 'Taxminiy USD', 'Latency (ms)', 'HTTP'];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push([
        new Date(r.created_at).toISOString(),
        r.user_name,
        r.user_role,
        r.provider,
        r.model,
        r.task,
        r.prompt_tokens,
        r.completion_tokens,
        r.total_tokens,
        r.audio_seconds,
        r.estimated_cost_usd,
        r.latency_ms,
        r.status_code,
      ].map(csvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="blue-ai-usage-${monthKey}.csv"`);
    res.send('\uFEFF' + lines.join('\n'));
  });

  // 3. AI Settings & Limits (GET / PUT / DELETE)
  app.get('/api/admin/ai-limits', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    try {
      const [settingsRes, limitsRes, usersRes, usageRes] = await Promise.all([
        pool.query('SELECT global_enabled, disabled_message, usd_to_uzs_rate, updated_at FROM public.ai_settings WHERE id = 1 LIMIT 1'),
        pool.query('SELECT * FROM public.ai_limits ORDER BY scope_type ASC, scope_key ASC'),
        pool.query(`SELECT user_id, full_name, display_code, role::text AS role, is_active, COALESCE(is_hidden, false) AS is_hidden FROM public.users WHERE COALESCE(is_hidden, false) = false ORDER BY role, full_name`),
        pool.query(`
          SELECT
            user_id,
            COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::bigint AS today_tokens,
            COALESCE(SUM(total_tokens) FILTER (WHERE is_error = false), 0)::bigint AS month_tokens,
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false), 0)::int AS today_requests,
            COALESCE(COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AND is_error = false AND task IN ('stt','voice_turn')), 0)::int AS today_voice,
            COALESCE(COUNT(*) FILTER (WHERE is_error = false AND task IN ('stt','voice_turn')), 0)::int AS month_voice
          FROM public.ai_usage_logs
          WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent'
          GROUP BY user_id
        `),
      ]);

      const usageMap = new Map<string, any>();
      for (const u of usageRes.rows) {
        if (u.user_id) usageMap.set(String(u.user_id), u);
      }
      const userMap = new Map<string, any>();
      for (const u of usersRes.rows) userMap.set(String(u.user_id), u);

      const roleLimits = limitsRes.rows
        .filter((r: any) => r.scope_type === 'role')
        .map((r: any) => ({
          id: r.id,
          scopeType: 'role',
          scopeKey: r.scope_key,
          dailyTokenLimit: Number(r.daily_token_limit) || 0,
          monthlyTokenLimit: Number(r.monthly_token_limit) || 0,
          dailyVoiceTurnsLimit: Number(r.daily_voice_turns_limit) || 0,
          monthlyVoiceTurnsLimit: Number(r.monthly_voice_turns_limit) || 0,
          dailyRequestsLimit: Number(r.daily_requests_limit) || 0,
          isBlocked: Boolean(r.is_blocked),
          blockReason: String(r.block_reason || ''),
        }));

      const userOverrides = limitsRes.rows
        .filter((r: any) => r.scope_type === 'user')
        .map((r: any) => {
          const u = userMap.get(String(r.scope_key)) || {};
          const ug = usageMap.get(String(r.scope_key)) || {};
          return {
            id: r.id,
            scopeType: 'user',
            scopeKey: r.scope_key,
            fullName: u.full_name || 'Foydalanuvchi',
            displayCode: u.display_code || '',
            role: u.role || '',
            dailyTokenLimit: Number(r.daily_token_limit) || 0,
            monthlyTokenLimit: Number(r.monthly_token_limit) || 0,
            dailyVoiceTurnsLimit: Number(r.daily_voice_turns_limit) || 0,
            monthlyVoiceTurnsLimit: Number(r.monthly_voice_turns_limit) || 0,
            dailyRequestsLimit: Number(r.daily_requests_limit) || 0,
            isBlocked: Boolean(r.is_blocked),
            blockReason: String(r.block_reason || ''),
            todayTokens: Number(ug.today_tokens) || 0,
            monthTokens: Number(ug.month_tokens) || 0,
            todayRequests: Number(ug.today_requests) || 0,
            todayVoice: Number(ug.today_voice) || 0,
            monthVoice: Number(ug.month_voice) || 0,
          };
        });

      const allUsersWithUsage = usersRes.rows.map((u: any) => {
        const ug = usageMap.get(String(u.user_id)) || {};
        return {
          userId: u.user_id,
          fullName: u.full_name,
          displayCode: u.display_code,
          role: u.role,
          isActive: u.is_active !== false,
          todayTokens: Number(ug.today_tokens) || 0,
          monthTokens: Number(ug.month_tokens) || 0,
          todayVoice: Number(ug.today_voice) || 0,
          monthVoice: Number(ug.month_voice) || 0,
        };
      });

      const st = settingsRes.rows[0] || { global_enabled: true, disabled_message: '', usd_to_uzs_rate: 12800 };
      res.json({
        ok: true,
        settings: {
          globalEnabled: st.global_enabled !== false,
          disabledMessage: String(st.disabled_message || ''),
          usdToUzsRate: Number(st.usd_to_uzs_rate) || 12800,
        },
        roleLimits,
        userOverrides,
        users: allUsersWithUsage,
      });
    } catch (err: any) {
      console.error('[GET /api/admin/ai-limits]:', err?.message || err);
      res.status(500).json({ ok: false, error: "Limitlarni yuklashda xatolik." });
    }
  });

  app.put('/api/admin/ai-settings', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const globalEnabled = body.globalEnabled !== false;
    const disabledMessage = String(body.disabledMessage || "AI tizimi administrator tomonidan vaqtincha to'xtatilgan.").slice(0, 400);
    const usdToUzsRate = Math.max(1000, Math.min(100000, Number(body.usdToUzsRate) || 12800));
    await pool.query(
      `INSERT INTO public.ai_settings (id, global_enabled, disabled_message, usd_to_uzs_rate, updated_at, updated_by)
       VALUES (1, $1, $2, $3, NOW(), $4)
       ON CONFLICT (id) DO UPDATE SET
         global_enabled = EXCLUDED.global_enabled,
         disabled_message = EXCLUDED.disabled_message,
         usd_to_uzs_rate = EXCLUDED.usd_to_uzs_rate,
         updated_at = NOW(),
         updated_by = EXCLUDED.updated_by`,
      [globalEnabled, disabledMessage, usdToUzsRate, actor.uuid || actor.user_id || null]
    );
    invalidateAiGovernanceCache();
    res.json({ ok: true, message: "AI sozlamalari saqlandi." });
  });

  app.put('/api/admin/ai-limits', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const scopeType = body.scopeType === 'user' ? 'user' : 'role';
    const scopeKey = String(body.scopeKey || '').trim();
    if (!scopeKey) {
      res.status(400).json({ ok: false, error: 'Limit nishoni (rol yoki foydalanuvchi) ko‘rsatilmagan.' });
      return;
    }
    const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
    const { rows } = await pool.query(
      `INSERT INTO public.ai_limits
         (scope_type, scope_key, daily_token_limit, monthly_token_limit, daily_voice_turns_limit, monthly_voice_turns_limit, daily_requests_limit, is_blocked, block_reason, updated_at, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),$10)
       ON CONFLICT (scope_type, scope_key) DO UPDATE SET
         daily_token_limit = EXCLUDED.daily_token_limit,
         monthly_token_limit = EXCLUDED.monthly_token_limit,
         daily_voice_turns_limit = EXCLUDED.daily_voice_turns_limit,
         monthly_voice_turns_limit = EXCLUDED.monthly_voice_turns_limit,
         daily_requests_limit = EXCLUDED.daily_requests_limit,
         is_blocked = EXCLUDED.is_blocked,
         block_reason = EXCLUDED.block_reason,
         updated_at = NOW(),
         updated_by = EXCLUDED.updated_by
       RETURNING *`,
      [
        scopeType,
        scopeKey,
        n(body.dailyTokenLimit),
        n(body.monthlyTokenLimit),
        n(body.dailyVoiceTurnsLimit),
        n(body.monthlyVoiceTurnsLimit),
        n(body.dailyRequestsLimit),
        Boolean(body.isBlocked),
        String(body.blockReason || '').slice(0, 300),
        actor.uuid || actor.user_id || null,
      ]
    );
    invalidateAiGovernanceCache();
    res.json({ ok: true, limit: rows[0], message: 'Limit muvaffaqiyatli saqlandi.' });
  });

  app.delete('/api/admin/ai-limits/:id', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    await pool.query(`DELETE FROM public.ai_limits WHERE id = $1 AND scope_type = 'user'`, [String(req.params.id || '')]);
    invalidateAiGovernanceCache();
    res.json({ ok: true, message: "Shaxsiy limit o'chirildi (rol standarti qo'llanadi)." });
  });

  // 4. Full Users Control (includes hidden admins for Super-Admin ONLY)
  app.get('/api/admin/users', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    try {
      const [usersRes, activity] = await Promise.all([
        pool.query(`
          SELECT user_id, display_code, full_name, role::text AS role, phone, email, branch_name, is_active, COALESCE(is_hidden, false) AS is_hidden, last_login_at, created_at
          FROM public.users
          ORDER BY COALESCE(is_hidden, false) DESC, role, full_name
        `),
        queryUserActivityReport({ includeHidden: true }),
      ]);
      const actMap = new Map<string, any>();
      for (const a of activity) actMap.set(String(a.user_id), a);
      const items = usersRes.rows.map((u: any) => {
        const a = actMap.get(String(u.user_id)) || {};
        return {
          userId: u.user_id,
          displayCode: u.display_code || '',
          fullName: u.full_name || '',
          role: u.role,
          phone: String(u.phone || '').startsWith('no-phone:') ? '' : String(u.phone || ''),
          email: u.email || '',
          branchName: u.branch_name || '',
          isActive: u.is_active !== false,
          isHidden: Boolean(u.is_hidden),
          isOnline: Boolean(a.is_online),
          lastSeenAt: a.last_seen_at || u.last_login_at || null,
          todaySeconds: Number(a.today_seconds) || 0,
          totalSeconds: Number(a.total_seconds) || 0,
          createdAt: u.created_at,
        };
      });
      res.json({ ok: true, items });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Xatolik' });
    }
  });

  app.post('/api/admin/users/:id/toggle-active', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    if (targetId === String(actor.uuid || actor.user_id || '')) {
      res.status(400).json({ ok: false, error: "O'zingizning profilingizni bloklay olmaysiz." });
      return;
    }
    const nextActive = Boolean(req.body?.isActive);
    await pool.query('UPDATE public.users SET is_active = $1, updated_at = NOW() WHERE user_id = $2', [nextActive, targetId]);
    res.json({ ok: true, isActive: nextActive, message: nextActive ? 'Foydalanuvchi faollashtirildi.' : "Foydalanuvchi vaqtincha bloklandi." });
  });

  app.post('/api/admin/users/:id/reset-password', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const newPassword = String(req.body?.password || '').trim();
    if (newPassword.length < 6) {
      res.status(400).json({ ok: false, error: "Parol kamida 6 ta belgidan iborat bo'lishi kerak." });
      return;
    }
    const hash = await bcrypt.hash(newPassword, 10);
    const targetUserId = String(req.params.id || '');
    await pool.query('UPDATE public.users SET password_hash = $1, updated_at = NOW() WHERE user_id = $2', [hash, targetUserId]);
    const tgNotify = await notifyUserPasswordEventTelegram({
      userId: targetUserId,
      eventType: 'reset',
      newPassword,
    }).catch(() => ({ ok: false, status: 'error' }));
    res.json({
      ok: true,
      telegramNotified: Boolean(tgNotify.ok),
      telegramStatus: tgNotify.status,
      message: tgNotify.ok
        ? 'Parol yangilandi va foydalanuvchining Telegram botiga yuborildi.'
        : 'Parol muvaffaqiyatli yangilandi.',
    });
  });

  // 5. System Health & Infrastructure Snapshot
  app.get('/api/admin/system', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    try {
      const [pgSettings, connCount, groupsRes] = await Promise.all([
        pool.query(`SELECT name, setting, unit FROM pg_settings WHERE name IN ('max_connections','shared_buffers','effective_cache_size','work_mem') ORDER BY name`),
        pool.query(`SELECT COUNT(*)::int AS active_pg_connections FROM pg_stat_activity`),
        pool.query(`SELECT group_code, level::text AS level, room_number, is_active, COALESCE(approval_status,'active') AS approval_status FROM public.groups ORDER BY created_at DESC LIMIT 30`),
      ]);
      const mem = process.memoryUsage();
      res.json({
        ok: true,
        node: {
          version: process.version,
          uptimeSec: Math.round(process.uptime()),
          rssMb: Math.round(mem.rss / 1048576),
          heapUsedMb: Math.round(mem.heapUsed / 1048576),
          heapTotalMb: Math.round(mem.heapTotal / 1048576),
        },
        postgres: {
          activeConnections: Number(connCount.rows[0]?.active_pg_connections) || 0,
          settings: pgSettings.rows,
        },
        aiRouter: getAiRouterStatus(),
        groups: groupsRes.rows,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Xatolik' });
    }
  });

  // 6. AI Provider API Keys Manager (Encrypted AES-256-GCM at rest — ZERO full key leaks!)
  app.get('/api/admin/api-keys', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const { rows } = await pool.query(`
      SELECT id, provider, label, api_key_hint, base_url, default_model, priority, is_active, last_test_ok, last_test_at, last_test_error, created_at
      FROM public.ai_provider_keys
      ORDER BY priority ASC, created_at DESC
    `);
    const envKeys = [
      { provider: 'groq', configured: Boolean(String(process.env.GROQ_API_KEY || '').trim()), source: 'env' },
      { provider: 'explabs', configured: Boolean(String(process.env.EXPLABS_API_KEY || '').trim()), source: 'env' },
      { provider: 'nvidia', configured: Boolean(String(process.env.NVIDIA_API_KEY || '').trim()), source: 'env' },
      { provider: 'gemini', configured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()), source: 'env' },
    ];
    res.json({
      ok: true,
      envKeys,
      items: rows.map((r: any) => ({
        id: r.id,
        provider: r.provider,
        label: r.label,
        hint: r.api_key_hint,
        baseUrl: r.base_url,
        defaultModel: r.default_model,
        priority: Number(r.priority) || 10,
        isActive: r.is_active !== false,
        lastTestOk: r.last_test_ok,
        lastTestAt: r.last_test_at,
        lastTestError: r.last_test_error || '',
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/admin/api-keys', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const provider = String(body.provider || '').trim().toLowerCase();
    const allowed = ['groq', 'explabs', 'nvidia', 'openai', 'anthropic', 'custom'];
    if (!allowed.includes(provider)) {
      res.status(400).json({ ok: false, error: "Provayder noto'g'ri (groq, explabs, nvidia, openai, anthropic, custom)." });
      return;
    }
    const rawKey = String(body.apiKey || '').trim();
    if (rawKey.length < 8) {
      res.status(400).json({ ok: false, error: "API kalit juda qisqa." });
      return;
    }
    const { enc, hint } = encryptApiKeySecret(rawKey);
    const label = String(body.label || `${provider.toUpperCase()} kalit`).trim().slice(0, 100);
    const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '').slice(0, 300);
    const defaultModel = String(body.defaultModel || '').trim().slice(0, 140);
    const priority = Math.max(1, Math.min(100, Math.round(Number(body.priority) || 10)));
    const { rows } = await pool.query(
      `INSERT INTO public.ai_provider_keys (provider, label, api_key_enc, api_key_hint, base_url, default_model, priority, is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8)
       RETURNING id, provider, label, api_key_hint, base_url, default_model, priority, is_active, created_at`,
      [provider, label, enc, hint, baseUrl, defaultModel, priority, actor.uuid || actor.user_id || null]
    );
    invalidateAiGovernanceCache();
    res.json({ ok: true, item: rows[0], message: 'API kalit shifrlangan holda saqlandi va darhol faollashtirildi.' });
  });

  app.patch('/api/admin/api-keys/:id', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const id = String(req.params.id || '').trim();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const sets: string[] = ['updated_at = NOW()'];
    const vals: any[] = [];
    const push = (col: string, v: any) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (body.label !== undefined) push('label', String(body.label).trim().slice(0, 100));
    if (body.baseUrl !== undefined) push('base_url', String(body.baseUrl).trim().replace(/\/+$/, '').slice(0, 300));
    if (body.defaultModel !== undefined) push('default_model', String(body.defaultModel).trim().slice(0, 140));
    if (body.priority !== undefined) push('priority', Math.max(1, Math.min(100, Math.round(Number(body.priority) || 10))));
    if (body.isActive !== undefined) push('is_active', Boolean(body.isActive));
    if (body.apiKey && String(body.apiKey).trim().length >= 8) {
      const { enc, hint } = encryptApiKeySecret(String(body.apiKey).trim());
      push('api_key_enc', enc);
      push('api_key_hint', hint);
    }
    vals.push(id);
    await pool.query(`UPDATE public.ai_provider_keys SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    invalidateAiGovernanceCache();
    res.json({ ok: true, message: 'API kalit yangilandi.' });
  });

  app.delete('/api/admin/api-keys/:id', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    await pool.query('DELETE FROM public.ai_provider_keys WHERE id = $1', [String(req.params.id || '')]);
    invalidateAiGovernanceCache();
    res.json({ ok: true, message: "API kalit o'chirildi." });
  });

  app.post('/api/admin/api-keys/:id/test', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const id = String(req.params.id || '').trim();
    const { rows } = await pool.query('SELECT * FROM public.ai_provider_keys WHERE id = $1 LIMIT 1', [id]);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ ok: false, error: 'API kalit topilmadi.' });
      return;
    }
    const apiKey = decryptApiKeySecret(row.api_key_enc);
    const provider = String(row.provider || '').toLowerCase();
    const defaultBase =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1'
        : provider === 'explabs'
          ? 'https://api.experientiallabs.ai/v1'
          : provider === 'nvidia'
            ? 'https://integrate.api.nvidia.com/v1'
            : provider === 'openai'
              ? 'https://api.openai.com/v1'
              : provider === 'anthropic'
                ? 'https://api.anthropic.com/v1'
                : String(row.base_url || '');
    const base = (String(row.base_url || '').trim() || defaultBase).replace(/\/+$/, '');
    if (!base || !apiKey) {
      res.status(400).json({ ok: false, error: 'Base URL yoki kalit yaroqsiz.' });
      return;
    }
    let testOk = false;
    let testErr = '';
    let modelCount = 0;
    try {
      const headers: Record<string, string> =
        provider === 'anthropic'
          ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
          : { Authorization: `Bearer ${apiKey}` };
      const resp = await fetch(`${base}/models`, {
        headers,
        signal: AbortSignal.timeout(9000),
      });
      if (resp.ok) {
        const j: any = await resp.json().catch(() => ({}));
        modelCount = Array.isArray(j?.data) ? j.data.length : 0;
        testOk = true;
      } else {
        testErr = `HTTP ${resp.status}`;
      }
    } catch (e: any) {
      testErr = String(e?.message || 'Timeout').slice(0, 180);
    }
    await pool.query(
      'UPDATE public.ai_provider_keys SET last_test_ok = $1, last_test_at = NOW(), last_test_error = $2 WHERE id = $3',
      [testOk, testErr, id]
    );
    res.json({
      ok: testOk,
      modelCount,
      error: testErr || undefined,
      message: testOk ? `Kalit ishlayapti (${modelCount} ta model topildi).` : `Ulanish xatosi: ${testErr}`,
    });
  });

  // 7. No-Code Platform Settings + Public App Downloads Config
  app.get('/api/public/app-config', async (_req: Request, res: Response) => {
    const pool = getPgPool();
    if (!pool) {
      res.json({ ok: true, centerName: 'Blue Education', downloads: {}, rawDownloads: {} });
      return;
    }
    try {
      const { rows } = await pool.query('SELECT * FROM public.platform_settings WHERE id = 1 LIMIT 1');
      const s = rows[0] || {};
      const toProxyIfBinary = (platform: string, raw: string) => {
        const clean = String(raw || '').trim();
        if (!clean) return '';
        if (/apps\.apple\.com|testflight\.apple\.com/i.test(clean)) return clean;
        return `/api/public/installers/download/${platform}`;
      };
      res.json({
        ok: true,
        centerName: s.center_name || 'Blue Education',
        supportPhone: s.support_phone || '',
        telegramBotUrl: s.telegram_bot_url || '',
        instagramUrl: s.instagram_url || '',
        workingHours: s.working_hours || '08:00 – 20:00',
        announcementBanner: s.announcement_banner || '',
        maintenanceMode: Boolean(s.maintenance_mode),
        downloads: {
          android: toProxyIfBinary('android', s.app_android_apk_url),
          windows: toProxyIfBinary('windows', s.app_windows_exe_url),
          macos: toProxyIfBinary('macos', s.app_macos_dmg_url),
          ios: toProxyIfBinary('ios', s.app_ios_url),
        },
        rawDownloads: {
          android: s.app_android_apk_url || '',
          windows: s.app_windows_exe_url || '',
          macos: s.app_macos_dmg_url || '',
          ios: s.app_ios_url || '',
        },
      });
    } catch {
      res.json({ ok: true, centerName: 'Blue Education', downloads: {}, rawDownloads: {} });
    }
  });

  app.get('/api/admin/settings', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const { rows } = await pool.query('SELECT * FROM public.platform_settings WHERE id = 1 LIMIT 1');
    const s = rows[0] || {};
    res.json({
      ok: true,
      settings: {
        centerName: s.center_name || 'Blue Education',
        supportPhone: s.support_phone || '',
        telegramBotUrl: s.telegram_bot_url || '',
        instagramUrl: s.instagram_url || '',
        workingHours: s.working_hours || '08:00 – 20:00',
        defaultMonthlyPrice: Number(s.default_monthly_price) || 550000,
        defaultMinStudents: Number(s.default_min_students) || 4,
        maintenanceMode: Boolean(s.maintenance_mode),
        announcementBanner: s.announcement_banner || '',
        appAndroidApkUrl: s.app_android_apk_url || '',
        appWindowsExeUrl: s.app_windows_exe_url || '',
        appMacosDmgUrl: s.app_macos_dmg_url || '',
        appIosUrl: s.app_ios_url || '',
      },
    });
  });

  app.put('/api/admin/settings', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    await pool.query(
      `INSERT INTO public.platform_settings (
         id, center_name, support_phone, telegram_bot_url, instagram_url, working_hours,
         default_monthly_price, default_min_students, maintenance_mode, announcement_banner,
         app_android_apk_url, app_windows_exe_url, app_macos_dmg_url, app_ios_url, updated_at, updated_by
       ) VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(),$14)
       ON CONFLICT (id) DO UPDATE SET
         center_name = EXCLUDED.center_name,
         support_phone = EXCLUDED.support_phone,
         telegram_bot_url = EXCLUDED.telegram_bot_url,
         instagram_url = EXCLUDED.instagram_url,
         working_hours = EXCLUDED.working_hours,
         default_monthly_price = EXCLUDED.default_monthly_price,
         default_min_students = EXCLUDED.default_min_students,
         maintenance_mode = EXCLUDED.maintenance_mode,
         announcement_banner = EXCLUDED.announcement_banner,
         app_android_apk_url = EXCLUDED.app_android_apk_url,
         app_windows_exe_url = EXCLUDED.app_windows_exe_url,
         app_macos_dmg_url = EXCLUDED.app_macos_dmg_url,
         app_ios_url = EXCLUDED.app_ios_url,
         updated_at = NOW(),
         updated_by = EXCLUDED.updated_by`,
      [
        String(b.centerName || 'Blue Education').slice(0, 120),
        String(b.supportPhone || '').slice(0, 40),
        String(b.telegramBotUrl || '').slice(0, 300),
        String(b.instagramUrl || '').slice(0, 300),
        String(b.workingHours || '08:00 – 20:00').slice(0, 80),
        Math.max(0, Math.round(Number(b.defaultMonthlyPrice) || 550000)),
        Math.max(1, Math.min(60, Math.round(Number(b.defaultMinStudents) || 4))),
        Boolean(b.maintenanceMode),
        String(b.announcementBanner || '').slice(0, 300),
        String(b.appAndroidApkUrl || '').slice(0, 500),
        String(b.appWindowsExeUrl || '').slice(0, 500),
        String(b.appMacosDmgUrl || '').slice(0, 500),
        String(b.appIosUrl || '').slice(0, 500),
        actor.uuid || actor.user_id || null,
      ]
    );
    res.json({ ok: true, message: 'Platforma sozlamalari saqlandi.' });
  });

  // 8. Admin Create / Edit / Delete Users (zero SQL needed!)
  app.post('/api/admin/users', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const fullName = String(b.fullName || '').trim();
    const role = String(b.role || 'main_teacher').trim().toLowerCase();
    const password = String(b.password || '').trim();
    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Ism-familiya kiriting.' });
      return;
    }
    if (!['student', 'main_teacher', 'support_teacher', 'reception', 'director', 'admin'].includes(role)) {
      res.status(400).json({ ok: false, error: "Rol noto'g'ri." });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ ok: false, error: "Parol kamida 6 ta belgidan iborat bo'lsin." });
      return;
    }
    const prefixMap: Record<string, string> = {
      student: 'S',
      main_teacher: 'TC',
      support_teacher: 'SP',
      reception: 'RC',
      director: 'DR',
      admin: 'ADM',
    };
    const randSuffix = Math.floor(10000 + Math.random() * 89999);
    const displayCode = String(b.displayCode || `${prefixMap[role] || 'U'}-${randSuffix}`).trim().toUpperCase();
    const phone = String(b.phone || `no-phone:${displayCode.toLowerCase()}`).trim();
    const email = String(b.email || '').trim() || null;
    const isHidden = role === 'admin' ? Boolean(b.isHidden !== false) : Boolean(b.isHidden);
    const hash = await bcrypt.hash(password, 10);
    try {
      const { rows } = await pool.query(
        `INSERT INTO public.users (display_code, full_name, role, phone, email, branch_name, password_hash, is_active, is_hidden)
         VALUES ($1,$2,$3::user_role,$4,$5,$6,$7,true,$8)
         RETURNING user_id, display_code, full_name, role::text AS role, is_hidden`,
        [displayCode, fullName, role, phone, email, String(b.branchName || 'Asosiy filial'), hash, isHidden]
      );
      res.json({ ok: true, user: rows[0], message: `${fullName} (${displayCode}) yaratildi.` });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err?.message?.includes('duplicate') ? 'Bu ID, telefon yoki email allaqachon mavjud.' : (err?.message || 'Yaratishda xatolik.') });
    }
  });

  app.delete('/api/admin/users/:id', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: "PostgreSQL ulanishi mavjud emas." });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    if (targetId === String(actor.uuid || actor.user_id || '')) {
      res.status(400).json({ ok: false, error: "O'zingizning profilingizni o'chira olmaysiz." });
      return;
    }
    try {
      await pool.query('DELETE FROM public.users WHERE user_id = $1', [targetId]);
      res.json({ ok: true, message: "Foydalanuvchi o'chirildi." });
    } catch {
      await pool.query('UPDATE public.users SET is_active = false, updated_at = NOW() WHERE user_id = $1', [targetId]);
      res.json({ ok: true, message: "Tarixiy bog'lanishlar sabab profil arxivlandi (bloklandi)." });
    }
  });

  // 9. App Installer Upload & Public Download (persistent /app/uploads/installers volume!)
  const INSTALLERS_DIR = path.resolve(process.cwd(), 'uploads', 'installers');
  const ALLOWED_INSTALLER_EXTS = new Set(['.apk', '.exe', '.msi', '.dmg', '.pkg', '.ipa', '.zip', '.deb', '.appimage']);
  const PLATFORM_COL_MAP: Record<string, string> = {
    android: 'app_android_apk_url',
    windows: 'app_windows_exe_url',
    macos: 'app_macos_dmg_url',
    ios: 'app_ios_url',
  };

  app.post(
    '/api/admin/upload-installer',
    express.raw({ type: '*/*', limit: '100mb' }),
    async (req: Request, res: Response) => {
      const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const pool = getPgPool();
      if (!pool) {
        res.status(503).json({ ok: false, error: 'PostgreSQL ulanishi mavjud emas.' });
        return;
      }
      const platform = String(req.query.platform || '').trim().toLowerCase();
      const targetCol = PLATFORM_COL_MAP[platform];
      if (!targetCol) {
        res.status(400).json({ ok: false, error: "Platforma noto'g'ri (android, windows, macos, ios)." });
        return;
      }
      const origName = path.basename(String(req.query.filename || `blue-${platform}`));
      const ext = path.extname(origName).toLowerCase();
      if (!ALLOWED_INSTALLER_EXTS.has(ext)) {
        res.status(400).json({
          ok: false,
          error: "Faqat .apk, .exe, .msi, .dmg, .pkg, .ipa, .zip, .deb yoki .AppImage fayllari ruxsat etiladi.",
        });
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buf || buf.length < 16) {
        res.status(400).json({ ok: false, error: "Fayl bo'sh yoki noto'g'ri yuborildi." });
        return;
      }
      try {
        if (!fs.existsSync(INSTALLERS_DIR)) {
          fs.mkdirSync(INSTALLERS_DIR, { recursive: true });
        }
        const safeBase = origName
          .replace(/[^a-zA-Z0-9._-]+/g, '-')
          .replace(/-+/g, '-')
          .slice(0, 80);
        const finalName = `${platform}-${Date.now()}-${safeBase}`;
        const destPath = path.join(INSTALLERS_DIR, finalName);
        fs.writeFileSync(destPath, buf);

        const publicUrl = `/api/public/installers/${encodeURIComponent(finalName)}`;
        await pool.query(
          `INSERT INTO public.platform_settings (id, ${targetCol}, updated_at, updated_by)
           VALUES (1, $1, NOW(), $2)
           ON CONFLICT (id) DO UPDATE SET ${targetCol} = EXCLUDED.${targetCol}, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
          [publicUrl, actor.uuid || actor.user_id || null]
        );
        res.json({
          ok: true,
          platform,
          fileName: finalName,
          sizeBytes: buf.length,
          url: publicUrl,
          message: `${platform.toUpperCase()} ilova fayli yuklandi va kabinetlarga ulandi!`,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err?.message || 'Faylni saqlashda xatolik.' });
      }
    }
  );

  app.get('/api/public/installers/download/:platform', async (req: Request, res: Response) => {
    const platform = String(req.params.platform || '').trim().toLowerCase();
    const targetCol = PLATFORM_COL_MAP[platform];
    if (!targetCol) {
      res.status(400).json({ ok: false, error: "Platforma noto'g'ri." });
      return;
    }
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: 'Database unavailable' });
      return;
    }
    try {
      const { rows } = await pool.query(`SELECT ${targetCol} AS u FROM public.platform_settings WHERE id = 1 LIMIT 1`);
      const rawUrl = String(rows[0]?.u || '').trim();
      if (!rawUrl) {
        res.status(404).json({ ok: false, error: `${platform} ilova fayli hali yuklanmagan.` });
        return;
      }

      const defaultNameMap: Record<string, string> = {
        android: 'Blue-Android.apk',
        windows: 'Blue-Setup.exe',
        macos: 'Blue-macOS.dmg',
        ios: 'Blue-iOS.ipa',
      };
      const mimeMap: Record<string, string> = {
        '.apk': 'application/vnd.android.package-archive',
        '.ipa': 'application/octet-stream',
        '.exe': 'application/vnd.microsoft.portable-executable',
        '.msi': 'application/x-msi',
        '.dmg': 'application/x-apple-diskimage',
        '.pkg': 'application/octet-stream',
        '.zip': 'application/zip',
        '.deb': 'application/vnd.debian.binary-package',
      };

      // Local persistent file in /app/uploads/installers/ -> zero-copy sendFile with HTTP Range (resume + fast multi-stream)
      if (rawUrl.startsWith('/api/public/installers/')) {
        const safeName = path.basename(decodeURIComponent(rawUrl.replace('/api/public/installers/', '')));
        const fullPath = path.join(INSTALLERS_DIR, safeName);
        if (!fs.existsSync(fullPath)) {
          res.status(404).json({ ok: false, error: 'Installer fayli serverda topilmadi.' });
          return;
        }
        const ext = path.extname(safeName).toLowerCase();
        const dlName = defaultNameMap[platform]
          ? path.extname(defaultNameMap[platform]).toLowerCase() === ext
            ? defaultNameMap[platform]
            : safeName
          : safeName;
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${dlName}"`);
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('X-Accel-Buffering', 'no');
        res.sendFile(fullPath, { acceptRanges: true, dotfiles: 'deny' }, (err) => {
          if (err && !res.headersSent) {
            res.status(500).json({ ok: false, error: 'Yuklab olishda xatolik.' });
          }
        });
        return;
      }

      // Remote HTTPS binary URL (e.g. R2 / GitHub Release) -> stream through our server so user NEVER leaves our site!
      if (/^https?:\/\//i.test(rawUrl)) {
        const parsed = new URL(rawUrl);
        if (/apps\.apple\.com|testflight\.apple\.com/i.test(parsed.hostname)) {
          res.redirect(302, rawUrl);
          return;
        }
        const upstream = await fetch(rawUrl, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
        if (!upstream.ok || !upstream.body) {
          res.status(502).json({ ok: false, error: "Ilova faylini yuklab bo'lmadi." });
          return;
        }
        const urlExt = path.extname(parsed.pathname).toLowerCase();
        const dlName = urlExt && mimeMap[urlExt]
          ? `Blue-${platform}${urlExt}`
          : (defaultNameMap[platform] || `Blue-${platform}`);
        res.setHeader('Content-Type', mimeMap[urlExt] || upstream.headers.get('content-type') || 'application/octet-stream');
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        res.setHeader('Content-Disposition', `attachment; filename="${dlName}"`);
        const reader = upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(Buffer.from(value));
        }
        res.end();
        return;
      }

      res.status(400).json({ ok: false, error: "Installer havolasi noto'g'ri." });
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: err?.message || 'Yuklab olishda xatolik.' });
      }
    }
  });

  app.get('/api/public/installers/:fileName', (req: Request, res: Response) => {
    const raw = String(req.params.fileName || '');
    const safeName = path.basename(raw);
    if (!safeName || safeName !== raw || safeName.includes('..')) {
      res.status(400).send('Invalid filename');
      return;
    }
    const fullPath = path.join(INSTALLERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ ok: false, error: 'Installer fayli topilmadi.' });
      return;
    }
    const ext = path.extname(safeName).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.apk': 'application/vnd.android.package-archive',
      '.ipa': 'application/octet-stream',
      '.exe': 'application/vnd.microsoft.portable-executable',
      '.msi': 'application/x-msi',
      '.dmg': 'application/x-apple-diskimage',
      '.pkg': 'application/octet-stream',
      '.zip': 'application/zip',
      '.deb': 'application/vnd.debian.binary-package',
    };
    res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    fs.createReadStream(fullPath).pipe(res);
  });

  app.delete('/api/admin/installers/:platform', async (req: Request, res: Response) => {
    const actor = await requireSuperAdmin(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const pool = getPgPool();
    if (!pool) {
      res.status(503).json({ ok: false, error: 'PostgreSQL ulanishi mavjud emas.' });
      return;
    }
    const platform = String(req.params.platform || '').trim().toLowerCase();
    const targetCol = PLATFORM_COL_MAP[platform];
    if (!targetCol) {
      res.status(400).json({ ok: false, error: "Platforma noto'g'ri." });
      return;
    }
    const cur = await pool.query(`SELECT ${targetCol} AS u FROM public.platform_settings WHERE id = 1`);
    const curUrl = String(cur.rows[0]?.u || '');
    if (curUrl.startsWith('/api/public/installers/')) {
      const fname = path.basename(decodeURIComponent(curUrl.replace('/api/public/installers/', '')));
      const fp = path.join(INSTALLERS_DIR, fname);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
    await pool.query(`UPDATE public.platform_settings SET ${targetCol} = '', updated_at = NOW(), updated_by = $1 WHERE id = 1`, [actor.uuid || actor.user_id || null]);
    res.json({ ok: true, message: "Installer olib tashlandi (kabinetlar PWA rejimiga qaytdi)." });
  });
}

