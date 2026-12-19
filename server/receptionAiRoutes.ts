/**
 * Blue Reception AI Copilot Route (`POST /api/reception/ai/chat`)
 *
 * Features:
 * - Strict Reception / Admin / Director RBAC
 * - 12-message conversation history window
 * - Fast greeting path & security boundary guardrails
 * - Real 6-tool NVIDIA NIM loop (`runNvidiaToolLoop`)
 * - Deterministic real-database fallback when LLM API key is absent so the
 *   dispatcher panel is always immediately useful and grounded in live data.
 */

import express, { type Express, type Request, type Response } from 'express';
import { firstNonEmpty, getTashkentTimeMeta, isUUID, strVal } from './supabaseFallbackHelpers.ts';
import { isReceptionOrAdminRole, persistAIMessagePairDirect } from './supabaseFallback.ts';
import { getPgPool } from './pgFallback.ts';
import { getNvidiaApiKey, runNvidiaToolLoop, sanitizeUzbekAiReply } from './nvidiaClient.ts';
import {
  buildParentCallScriptUz,
  detectReceptionSecurityRefusal,
  executeReceptionTool,
  getReceptionAiToolDefinitions,
  type ReceptionToolExecutionContext,
} from './receptionAiTools.ts';

export interface ReceptionAiRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const FAST_GREETING_RE =
  /^\s*(salom|assalomu?\s*alaykum|hayrli\s*(tong|kun|kech)|hello|hi|привет)[!?. ]*$/i;

function buildReceptionSystemPrompt(actorName: string): string {
  const now = getTashkentTimeMeta();
  return [
    "Siz Blue Reception AI — o'quv markazi Reception bo'limining tezkor dispetcher yordamchisisiz.",
    `Bugungi sana (Toshkent): ${now.tashkentDateIso}, soat: ${now.tashkentTimeStr}, xodim: ${actorName}.`,
    '',
    'QAT\'IY QOIDALAR:',
    "1. Faqat toza, ravon, qisqa o'zbek tilida (lotin alifbosida) javob bering. Robotik kirish so'zlar va emojilarsiz.",
    "2. Har doim aniq ma'lumot berish uchun mavjud vositalarni (tools) chaqiring — hech qachon raqam yoki ism to'qimang.",
    "3. XAVFSIZLIK: Hech qachon ochiq parol bermang, o'quvchini butunlay o'chirmang va moliyaviy yozuvlarni o'zgartirmang.",
    "4. SMS yuborish, Supportga yozish, lid javobini saqlash yoki lidni sinov darsiga yozish so'ralganda mos tasdiqlash kartasi yarating (`propose_reception_action` yoki `log_lead_call_or_propose_trial`).",
    "5. Lidlar bo'yicha `list_unanswered_leads`, bo'sh o'rinli mos guruh uchun `match_lead_to_group_and_room`, bugungi darslar va xonalar bandligi uchun `get_today_schedule_and_rooms` vositalaridan foydalaning.",
    "6. Davomat belgilanmagan darsda xonada o'tirganlar sonini taxmin qilmang — aniq \"Davomat kutilmoqda\" deb yozing.",
  ].join('\n');
}

async function runDeterministicReceptionFallback(
  prompt: string,
  ctx: ReceptionToolExecutionContext
): Promise<string> {
  const low = prompt.toLowerCase();

  if (/(sms|skript|matn|qo['’`]?ng['’`]?iroq\s*matn|xabar\s*yoz)/.test(low)) {
    const absInfo = await executeReceptionTool('list_unexcused_absences_with_parents', {}, ctx);
    const firstCard = ctx.studentCards[0];
    const scripts = buildParentCallScriptUz({
      studentName: firstCard?.studentName,
      groupCode: firstCard?.groupCode,
      parentName: firstCard?.parentName,
    });
    if (firstCard && firstCard.parentPhone) {
      await executeReceptionTool(
        'propose_reception_action',
        {
          action_type: 'send_sms',
          student_query: firstCard.studentName,
          phone: firstCard.parentPhone,
          message: scripts.smsScript,
        },
        ctx
      );
    }
    return [
      "Ota-onaga qo'ng'iroq skripti:",
      `"${scripts.callScript}"`,
      '',
      'Tayyor SMS matni:',
      `"${scripts.smsScript}"`,
      '',
      firstCard ? absInfo.split('\n')[0] : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (/(mos\s*guruh|qaysi\s*guruh|bo['’`]?sh\s*guruh)/.test(low)) {
    return await executeReceptionTool('match_lead_to_group_and_room', {}, ctx);
  }

  if (/(lid|instagram|telegram|qayta\s*qo['’`]?ng['’`]?iroq|javob\s*berilmagan|javobsiz)/.test(low)) {
    return await executeReceptionTool('list_unanswered_leads', {}, ctx);
  }

  if (/(xona|bo['’`]?sh\s*o['’`]?rin|bugungi\s*dars|jadval|nechta\s*odam)/.test(low)) {
    return await executeReceptionTool('get_today_schedule_and_rooms', {}, ctx);
  }

  if (/(besabab|kelmagan|davomat|qo['’`]?ng['’`]?iroq)/.test(low)) {
    return await executeReceptionTool('list_unexcused_absences_with_parents', {}, ctx);
  }

  if (/(xavf|ketib|qarzdor|ustoz|faollik)/.test(low)) {
    return await executeReceptionTool('audit_teachers_and_risk_students', {}, ctx);
  }

  if (/(support|shikoyat|murojaat)/.test(low)) {
    return await executeReceptionTool('list_support_and_complaints', {}, ctx);
  }

  return await executeReceptionTool('get_reception_live_brief', {}, ctx);
}

export function registerReceptionAiRoutes(app: Express, deps: ReceptionAiRouteDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  app.get('/api/reception/ai/sessions', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const user = await deps.verifyBearerWithGo(authHeader);
      if (!user) return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan.' });
      const role = firstNonEmpty(user.dbRole, user.role);
      if (!isReceptionOrAdminRole(role)) {
        return res.status(403).json({ ok: false, error: 'Ruxsat yo‘q.' });
      }
      const actorId = strVal(user.uuid || user.user_id);
      const pool = getPgPool();
      if (!pool || !isUUID(actorId)) return res.json({ ok: true, items: [] });
      const rows = await pool.query(
        `SELECT conversation_id, title, updated_at FROM public.ai_conversations
         WHERE user_id = $1::uuid ORDER BY updated_at DESC LIMIT 30`,
        [actorId]
      );
      return res.json({
        ok: true,
        items: (rows.rows || []).map((r: any) => ({
          id: String(r.conversation_id),
          title: String(r.title || 'Reception AI'),
          updatedAt: r.updated_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Tarixni yuklab bo‘lmadi.' });
    }
  });

  app.get('/api/reception/ai/history', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const user = await deps.verifyBearerWithGo(authHeader);
      if (!user) {
        return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan.' });
      }
      const role = firstNonEmpty(user.dbRole, user.role);
      if (!isReceptionOrAdminRole(role)) {
        return res.status(403).json({
          ok: false,
          error: "Blue Reception AI faqat Reception va rahbariyat uchun ochiq.",
        });
      }
      const actorId = strVal(user.uuid || user.user_id);
      const requestedConvId = strVal(req.query.conversationId);
      const pool = getPgPool();
      if (!pool || !isUUID(actorId)) {
        return res.json({ ok: true, conversationId: '', messages: [] });
      }

      let convRes = requestedConvId && isUUID(requestedConvId)
        ? await pool.query(
            `SELECT conversation_id, title, updated_at FROM public.ai_conversations
             WHERE conversation_id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
            [requestedConvId, actorId]
          )
        : null;
      if (!convRes || !convRes.rows?.[0]) {
        convRes = await pool.query(
          `SELECT conversation_id, title, updated_at FROM public.ai_conversations
           WHERE user_id = $1::uuid ORDER BY updated_at DESC LIMIT 1`,
          [actorId]
        );
      }

      const conv = convRes.rows?.[0];
      if (!conv?.conversation_id) {
        return res.json({ ok: true, conversationId: '', messages: [] });
      }

      const msgRes = await pool.query(
        `SELECT ai_message_id, sender_role, content_text, created_at
         FROM public.ai_messages
         WHERE conversation_id = $1::uuid
         ORDER BY created_at ASC
         LIMIT 120`,
        [conv.conversation_id]
      );

      return res.json({
        ok: true,
        conversationId: String(conv.conversation_id),
        title: String(conv.title || 'Reception AI'),
        messages: (msgRes.rows || []).map((m: any) => ({
          id: String(m.ai_message_id),
          role: m.sender_role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content_text || ''),
          createdAt: m.created_at,
        })),
      });
    } catch (err: any) {
      console.error('[GET /api/reception/ai/history]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'AI suhbat tarixini yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/reception/ai/chat', jsonParser, async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const user = await deps.verifyBearerWithGo(authHeader);
      if (!user) {
        return res.status(401).json({ ok: false, error: "Sessiya muddati tugagan." });
      }
      const role = firstNonEmpty(user.dbRole, user.role);
      if (!isReceptionOrAdminRole(role)) {
        return res.status(403).json({
          ok: false,
          error: "Blue Reception AI faqat Reception va rahbariyat uchun ochiq.",
        });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const message = strVal(body.message || body.prompt);
      if (!message) {
        return res.status(400).json({ ok: false, error: 'Savol yoki buyruq kiriting.' });
      }

      // 1) Security guardrail check
      const securityRefusal = detectReceptionSecurityRefusal(message);
      if (securityRefusal) {
        return res.json({
          ok: true,
          reply: securityRefusal,
          studentCards: [],
          actionCard: null,
          toolsUsed: [],
        });
      }

      // 2) Instant greeting fast path
      if (FAST_GREETING_RE.test(message)) {
        return res.json({
          ok: true,
          reply:
            "Assalomu alaykum! Bugungi besabab kelmaganlar, ota-onaga qo'ng'iroq skriptlari, ketib qolish xavfidagi o'quvchilar yoki Support navbati bo'yicha yordam berishga tayyorman. Nimadan boshlaymiz?",
          studentCards: [],
          actionCard: null,
          toolsUsed: [],
        });
      }

      const ctx: ReceptionToolExecutionContext = {
        actorId: strVal(user.uuid),
        actorName: firstNonEmpty(user.name, 'Reception'),
        studentCards: [],
        actionCard: null,
        clientActions: [],
        toolsUsed: [],
      };

      const rawHistory = Array.isArray(body.history) ? body.history.slice(-12) : [];
      const historyMessages = rawHistory
        .map((m: any) => ({
          role: (strVal(m?.role) === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: strVal(m?.content || m?.text),
        }))
        .filter((m: any) => m.content);

      let reply = '';
      if (getNvidiaApiKey() || process.env.EXPLABS_API_KEY || process.env.GROQ_API_KEY) {
        const result = await runNvidiaToolLoop({
          task: 'reasoning',
          messages: [
            { role: 'system', content: buildReceptionSystemPrompt(ctx.actorName) },
            ...historyMessages,
            { role: 'user', content: message },
          ],
          tools: getReceptionAiToolDefinitions(),
          maxRounds: 5,
          maxTokens: 900,
          temperature: 0.2,
          onExecuteTool: async (tc) => executeReceptionTool(tc.name, tc.arguments || {}, ctx),
        });
        reply = sanitizeUzbekAiReply(result.reply);
      }

      if (!reply) {
        reply = await runDeterministicReceptionFallback(message, ctx);
      }

      let conversationId = strVal(body.conversationId);
      if (isUUID(ctx.actorId)) {
        try {
          const savedConvId = await persistAIMessagePairDirect({
            teacherUUID: ctx.actorId,
            conversationId: isUUID(conversationId) ? conversationId : '',
            title: `[Reception] ${message}`.slice(0, 64),
            userText: message,
            assistantText: reply,
          });
          if (savedConvId) conversationId = savedConvId;
        } catch (persistErr: any) {
          console.warn('[Reception AI persist warning]:', persistErr?.message || persistErr);
        }
      }

      return res.json({
        ok: true,
        conversationId,
        reply,
        studentCards: ctx.studentCards.slice(0, 8),
        actionCard: ctx.actionCard,
        clientActions: ctx.clientActions,
        toolsUsed: ctx.toolsUsed,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/ai/chat]:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: "Blue Reception AI bilan bog'lanishda xatolik yuz berdi.",
      });
    }
  });
}
