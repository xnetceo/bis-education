/**
 * Blue Education — Invisible Multi-Center Platform OS Routes
 *
 * Implements the B2C -> B2B2C core loop:
 *  - Public / Free Learner center catalog (`GET /api/public/centers`)
 *  - Real open (non-full) groups & schedules per center (`GET /api/public/centers/:code/open-groups`)
 *  - Center-authored Placement / Mock Tests (`GET /api/public/centers/:code/tests` — strips answers!)
 *  - Server-graded test submission creating a real lead with score (`POST /api/public/centers/:code/tests/:id/submit`)
 *  - Trial / Support inquiry creating a center-scoped lead (`POST /api/public/centers/:code/inquiry`)
 *  - Center profile + 6 payment/tariff slots (4 primary + 2 auxiliary, zero invented prices!)
 *  - Center Placement / Mock Test builder CRUD for staff/director/admin
 *  - Center-scoped non-sequential permanent ID generator (`<CENTER_CODE>-XXXXXX`)
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  digitsOnly,
  firstNonEmpty,
  formatSupabaseError,
  isUUID,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { isReceptionOrAdminRole } from './supabaseFallback.ts';
import { computeBusinessSlaDueAt } from './migrationAndTelephonyRoutes.ts';
import { broadcastDataChanged } from './wsHub.ts';

export interface CentersRoutesDeps {
  verifyBearerWithGo: (authHeader?: string) => Promise<any | null>;
}

const ID_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // 30 unambiguous chars (no 0/O/1/I/L)
const DIRECTOR_ADMIN_ROLES = new Set(['director', 'admin', 'super_admin', 'owner']);

/**
 * Generates a center-scoped, globally unique, non-sequential permanent ID.
 * Example: BIS-4K9M2X, CAMB-7R3N8W. ID never changes when password resets.
 */
export function generateCenterScopedId(centerCode: string, existingCodes: string[]): string {
  const cleanCode = strVal(centerCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'BIS';
  const used = new Set(existingCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const makeSuffix = (len: number) => {
    const buf = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += ID_ALPHABET[buf[i] % ID_ALPHABET.length];
    }
    return out;
  };
  for (let i = 0; i < 200; i++) {
    const candidate = `${cleanCode}-${makeSuffix(i < 100 ? 6 : 8)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${cleanCode}-${makeSuffix(10)}`;
}

function sanitizeQuestionsForLearner(questions: any[]): any[] {
  return (Array.isArray(questions) ? questions : []).map((q, idx) => ({
    index: idx,
    prompt: strVal(q?.prompt),
    options: Array.isArray(q?.options) ? q.options.map((o: any) => strVal(o)) : [],
  }));
}

export function gradePlacementSubmission(
  questions: Array<{ prompt: string; options: string[]; correctIndex: number }>,
  answers: Array<number | null>,
  passingScorePct: number
): { correctCount: number; totalQuestions: number; scorePct: number; passed: boolean } {
  const totalQuestions = Math.max(0, questions.length);
  if (totalQuestions === 0) {
    return { correctCount: 0, totalQuestions: 0, scorePct: 0, passed: false };
  }
  let correctCount = 0;
  for (let i = 0; i < totalQuestions; i++) {
    const expected = Number(questions[i]?.correctIndex);
    const chosen = answers[i] !== null && answers[i] !== undefined ? Number(answers[i]) : -1;
    if (Number.isFinite(expected) && chosen === expected) {
      correctCount += 1;
    }
  }
  const scorePct = Math.round((correctCount / totalQuestions) * 100);
  return { correctCount, totalQuestions, scorePct, passed: scorePct >= passingScorePct };
}

export function registerCentersAndTestsRoutes(app: Express, deps: CentersRoutesDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  async function resolveCenterByCode(code: string) {
    const clean = strVal(code).trim().toUpperCase();
    if (!clean) return null;
    const rows = await sbOptionalGet(
      `centers?center_code=eq.${encodeURIComponent(clean)}&is_active=eq.true&limit=1`
    );
    return rows[0] || null;
  }

  async function resolveActorCenter(actor: any) {
    const uid = strVal(actor?.uuid);
    if (isUUID(uid)) {
      const uRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(uid)}&select=center_id&limit=1`);
      if (uRows[0]?.center_id) {
        const cRows = await sbOptionalGet(`centers?center_id=eq.${encodeURIComponent(strVal(uRows[0].center_id))}&limit=1`);
        if (cRows[0]) return cRows[0];
      }
    }
    const def = await sbOptionalGet("centers?center_code=eq.BIS&limit=1");
    return def[0] || null;
  }

  // =========================================================================
  // 1. PUBLIC CENTER CATALOG (for free learners with no center yet)
  // =========================================================================
  app.get('/api/public/centers', async (_req: Request, res: Response) => {
    try {
      const [centers, groups, enrolls, tests] = await Promise.all([
        sbOptionalGet('centers?is_active=eq.true&is_public=eq.true&order=name.asc'),
        sbOptionalGet('groups?is_active=eq.true&select=group_id,center_id,max_capacity'),
        sbOptionalGet('group_enrollments?select=group_id,status_tag'),
        sbOptionalGet('placement_tests?is_active=eq.true&select=id,center_id'),
      ]);

      const countByGroup = new Map<string, number>();
      for (const e of enrolls) {
        if (['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())) continue;
        const gid = strVal(e.group_id);
        countByGroup.set(gid, (countByGroup.get(gid) || 0) + 1);
      }

      const items = centers.map((c) => {
        const cid = strVal(c.center_id);
        const cGroups = groups.filter((g) => strVal(g.center_id) === cid);
        const openGroupsCount = cGroups.filter((g) => {
          const cap = Math.max(1, numVal(g.max_capacity, 15));
          const enrolled = countByGroup.get(strVal(g.group_id)) || 0;
          return enrolled < cap;
        }).length;
        const testsCount = tests.filter((t) => strVal(t.center_id) === cid).length;
        return {
          centerId: cid,
          centerCode: strVal(c.center_code),
          name: strVal(c.name),
          city: strVal(c.city),
          address: strVal(c.address),
          phone: strVal(c.phone),
          description: strVal(c.description),
          openGroupsCount,
          testsCount,
        };
      });
      return res.json({ ok: true, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Markazlarni yuklab bo'lmadi." });
    }
  });

  // Real OPEN (non-full) groups & schedule times for a chosen center
  app.get('/api/public/centers/:code/open-groups', async (req: Request, res: Response) => {
    try {
      const center = await resolveCenterByCode(String(req.params.code || ''));
      if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
      const cid = strVal(center.center_id);

      const [groups, enrolls] = await Promise.all([
        sbOptionalGet(
          `groups?center_id=eq.${encodeURIComponent(cid)}&is_active=eq.true&select=group_id,group_code,level,direction,schedule_type,lesson_start_time,lesson_end_time,room_number,max_capacity,monthly_price_som`
        ),
        sbOptionalGet('group_enrollments?select=group_id,status_tag'),
      ]);
      const countByGroup = new Map<string, number>();
      for (const e of enrolls) {
        if (['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())) continue;
        const gid = strVal(e.group_id);
        countByGroup.set(gid, (countByGroup.get(gid) || 0) + 1);
      }

      const openGroups = groups
        .map((g) => {
          const cap = Math.max(1, numVal(g.max_capacity, 15));
          const enrolled = countByGroup.get(strVal(g.group_id)) || 0;
          const spotsLeft = Math.max(0, cap - enrolled);
          return {
            groupId: strVal(g.group_id),
            groupCode: strVal(g.group_code),
            level: strVal(g.level),
            direction: strVal(g.direction),
            scheduleType: strVal(g.schedule_type),
            startTime: strVal(g.lesson_start_time).slice(0, 5),
            endTime: strVal(g.lesson_end_time).slice(0, 5),
            maxCapacity: cap,
            enrolledCount: enrolled,
            spotsLeft,
            monthlyFeeSom: numVal(g.monthly_price_som, 0) || null,
          };
        })
        .filter((g) => g.spotsLeft > 0);

      return res.json({
        ok: true,
        center: {
          centerCode: strVal(center.center_code),
          name: strVal(center.name),
          city: strVal(center.city),
          description: strVal(center.description),
        },
        items: openGroups,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Guruhlarni yuklab bo'lmadi." });
    }
  });

  // Public placement/mock tests for a center (answer keys stripped!)
  app.get('/api/public/centers/:code/tests', async (req: Request, res: Response) => {
    const center = await resolveCenterByCode(String(req.params.code || ''));
    if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
    const rows = await sbOptionalGet(
      `placement_tests?center_id=eq.${encodeURIComponent(strVal(center.center_id))}&is_active=eq.true&order=created_at.desc`
    );
    return res.json({
      ok: true,
      items: rows.map((t) => ({
        id: strVal(t.id),
        title: strVal(t.title),
        levelTarget: strVal(t.level_target),
        description: strVal(t.description),
        passingScorePct: numVal(t.passing_score_pct, 60),
        questionsCount: Array.isArray(t.questions_json) ? t.questions_json.length : 0,
        questions: sanitizeQuestionsForLearner(t.questions_json),
      })),
    });
  });

  // Submit test answers -> server grades -> optionally creates real center-scoped lead!
  app.post('/api/public/centers/:code/tests/:testId/submit', jsonParser, async (req: Request, res: Response) => {
    try {
      const center = await resolveCenterByCode(String(req.params.code || ''));
      if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
      const testRows = await sbOptionalGet(
        `placement_tests?id=eq.${encodeURIComponent(String(req.params.testId || ''))}&center_id=eq.${encodeURIComponent(strVal(center.center_id))}&limit=1`
      );
      const test = testRows[0];
      if (!test) return res.status(404).json({ ok: false, error: 'Test topilmadi.' });

      const questions = Array.isArray(test.questions_json) ? test.questions_json : [];
      const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
      const result = gradePlacementSubmission(questions, answers, numVal(test.passing_score_pct, 60));

      const candidateName = strVal(req.body?.fullName).trim();
      const candidatePhone = strVal(req.body?.phone).trim();
      const preferredGroupCode = strVal(req.body?.groupCode).trim();

      let leadId: string | null = null;
      if (candidateName.length >= 2 && digitsOnly(candidatePhone).length >= 7) {
        leadId = crypto.randomUUID();
        await sbRest('POST', 'leads', {
          id: leadId,
          center_id: strVal(center.center_id),
          branch_name: strVal(center.name),
          full_name: candidateName,
          phone: candidatePhone,
          phone_normalized: candidatePhone,
          source: 'website',
          source_detail: `Placement test (${strVal(test.title)})`,
          interested_course: `${strVal(test.level_target)}${preferredGroupCode ? ` · ${preferredGroupCode}` : ''}`,
          stage: 'new',
          sla_due_at: computeBusinessSlaDueAt(new Date()),
          placement_score_pct: result.scorePct,
          placement_passed: result.passed,
          last_answer: `Test natijasi: ${result.scorePct}% (${result.correctCount}/${result.totalQuestions}) — ${result.passed ? "O'tdi" : "O'tmadi"}`,
        }, 'return=minimal').catch(() => {});
        broadcastDataChanged('leads', { action: 'placement_test_lead', leadId });
      }

      await sbRest('POST', 'placement_test_attempts', {
        id: crypto.randomUUID(),
        test_id: strVal(test.id),
        center_id: strVal(center.center_id),
        candidate_name: candidateName,
        candidate_phone: candidatePhone,
        score_pct: result.scorePct,
        correct_count: result.correctCount,
        total_questions: result.totalQuestions,
        passed: result.passed,
        lead_id: leadId,
        answers_json: answers,
      }, 'return=minimal').catch(() => {});

      return res.json({
        ok: true,
        ...result,
        passingScorePct: numVal(test.passing_score_pct, 60),
        leadCreated: Boolean(leadId),
        message: result.passed
          ? `Tabriklaymiz! ${result.scorePct}% natija bilan «${strVal(test.level_target)}» darajasiga o'tdingiz.`
          : `Natijangiz: ${result.scorePct}%. Ushbu darajaga o'tish uchun kamida ${numVal(test.passing_score_pct, 60)}% kerak.`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Testni tekshirishda xatolik.' });
    }
  });

  // Trial booking or Support inquiry straight from center explorer
  app.post('/api/public/centers/:code/inquiry', jsonParser, async (req: Request, res: Response) => {
    const center = await resolveCenterByCode(String(req.params.code || ''));
    if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
    const fullName = strVal(req.body?.fullName).trim();
    const phone = strVal(req.body?.phone).trim();
    if (fullName.length < 2 || digitsOnly(phone).length < 7) {
      return res.status(400).json({ ok: false, error: "Ism va telefon raqamingizni kiriting." });
    }
    const leadId = crypto.randomUUID();
    await sbRest('POST', 'leads', {
      id: leadId,
      center_id: strVal(center.center_id),
      branch_name: strVal(center.name),
      full_name: fullName,
      phone,
      phone_normalized: phone,
      source: 'website',
      source_detail: strVal(req.body?.kind) === 'support' ? 'Markaz support murojaati' : 'Ochiq guruh so\'rovi',
      interested_course: strVal(req.body?.groupCode || req.body?.course),
      stage: 'new',
      sla_due_at: computeBusinessSlaDueAt(new Date()),
      last_answer: strVal(req.body?.note).slice(0, 800),
    }, 'return=minimal');
    broadcastDataChanged('leads', { action: 'center_inquiry', leadId });
    return res.status(201).json({
      ok: true,
      leadId,
      message: `So'rovingiz «${strVal(center.name)}» markaziga yuborildi. Tez orada bog'lanishadi.`,
    });
  });

  // =========================================================================
  // 2. CENTER SETTINGS & 6 PAYMENT/TARIFF SLOTS (4 primary + 2 auxiliary, no fake prices!)
  // =========================================================================
  app.get('/api/centers/current', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!DIRECTOR_ADMIN_ROLES.has(firstNonEmpty(actor.dbRole, actor.role).toLowerCase())) {
      return res.status(403).json({ ok: false, error: 'Faqat Direktor va Admin uchun.' });
    }
    const center = await resolveActorCenter(actor);
    if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
    return res.json({ ok: true, center });
  });

  app.patch('/api/centers/current', jsonParser, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!DIRECTOR_ADMIN_ROLES.has(firstNonEmpty(actor.dbRole, actor.role).toLowerCase())) {
      return res.status(403).json({ ok: false, error: 'Faqat Direktor va Admin uchun.' });
    }
    const center = await resolveActorCenter(actor);
    if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
    const b = req.body || {};
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.name !== undefined && strVal(b.name).trim()) patch.name = strVal(b.name).trim();
    if (b.city !== undefined) patch.city = strVal(b.city).trim();
    if (b.address !== undefined) patch.address = strVal(b.address).trim();
    if (b.phone !== undefined) patch.phone = strVal(b.phone).trim();
    if (b.description !== undefined) patch.description = strVal(b.description).trim();
    if (b.isPublic !== undefined) patch.is_public = Boolean(b.isPublic);
    if (b.usePlatformCatalog !== undefined) patch.use_platform_catalog = Boolean(b.usePlatformCatalog);
    if (Array.isArray(b.paymentMethods) && b.paymentMethods.length === 6) {
      patch.payment_methods_json = b.paymentMethods.map((m: any, idx: number) => ({
        slot: idx + 1,
        tier: idx < 4 ? 'primary' : 'auxiliary',
        code: strVal(m?.code || `method_${idx + 1}`),
        label: strVal(m?.label || `${idx + 1}-usul`).slice(0, 80),
        enabled: Boolean(m?.enabled),
        price_som: m?.price_som === null || m?.price_som === '' || m?.price_som === undefined ? null : Math.max(0, Math.round(Number(m.price_som) || 0)),
      }));
    }
    const upd = await sbRest<any[]>('PATCH', `centers?center_id=eq.${encodeURIComponent(strVal(center.center_id))}`, patch, 'return=representation');
    if (!upd.ok) {
      const { httpStatus, message } = formatSupabaseError(upd, "Markaz sozlamalarini saqlab bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    return res.json({ ok: true, center: upd.data?.[0], message: 'Markaz sozlamalari saqlandi.' });
  });

  // =========================================================================
  // 3. CENTER PLACEMENT / MOCK TESTS CRUD (manual or Blue Support upload!)
  // =========================================================================
  app.get('/api/centers/placement-tests', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!isReceptionOrAdminRole(firstNonEmpty(actor.dbRole, actor.role)) && !['main_teacher', 'support_teacher'].includes(firstNonEmpty(actor.dbRole, actor.role).toLowerCase())) {
      return res.status(403).json({ ok: false, error: 'Ruxsat yo‘q.' });
    }
    const center = await resolveActorCenter(actor);
    if (!center) return res.json({ ok: true, items: [] });
    const rows = await sbOptionalGet(
      `placement_tests?center_id=eq.${encodeURIComponent(strVal(center.center_id))}&order=created_at.desc`
    );
    return res.json({ ok: true, items: rows });
  });

  app.post('/api/centers/placement-tests', jsonParser, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!isReceptionOrAdminRole(firstNonEmpty(actor.dbRole, actor.role)) && !['main_teacher'].includes(firstNonEmpty(actor.dbRole, actor.role).toLowerCase())) {
      return res.status(403).json({ ok: false, error: 'Faqat Ustoz, Reception yoki rahbariyat test qo‘sha oladi.' });
    }
    const center = await resolveActorCenter(actor);
    if (!center) return res.status(404).json({ ok: false, error: 'Markaz topilmadi.' });
    const b = req.body || {};
    const title = strVal(b.title).trim();
    const questions = (Array.isArray(b.questions) ? b.questions : [])
      .map((q: any) => ({
        prompt: strVal(q?.prompt).trim(),
        options: (Array.isArray(q?.options) ? q.options : []).map((o: any) => strVal(o).trim()).filter(Boolean),
        correctIndex: Math.max(0, Math.round(Number(q?.correctIndex) || 0)),
      }))
      .filter((q: any) => q.prompt && q.options.length >= 2);

    if (title.length < 2 || questions.length === 0) {
      return res.status(400).json({ ok: false, error: 'Test nomi va kamida 1 ta savol (kamida 2 variant bilan) kiriting.' });
    }
    const ins = await sbRest<any[]>('POST', 'placement_tests', {
      id: crypto.randomUUID(),
      center_id: strVal(center.center_id),
      title,
      level_target: firstNonEmpty(b.levelTarget, 'Elementary'),
      description: strVal(b.description).slice(0, 600),
      passing_score_pct: Math.max(0, Math.min(100, Math.round(numVal(b.passingScorePct, 60)))),
      questions_json: questions,
      created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
      is_active: true,
    }, 'return=representation');
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "Testni saqlab bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    return res.status(201).json({ ok: true, item: ins.data?.[0], message: 'Placement / Mock test qo‘shildi.' });
  });

  app.delete('/api/centers/placement-tests/:id', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!DIRECTOR_ADMIN_ROLES.has(firstNonEmpty(actor.dbRole, actor.role).toLowerCase())) {
      return res.status(403).json({ ok: false, error: 'Faqat rahbariyat testni o‘chira oladi.' });
    }
    await sbRest('DELETE', `placement_tests?id=eq.${encodeURIComponent(String(req.params.id || ''))}`, undefined, 'return=minimal');
    return res.json({ ok: true });
  });
}

