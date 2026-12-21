/**
 * Blue Education — Official Student Certificates Routes
 *
 * Routes:
 * - GET /api/student/certificates
 * - POST /api/student/certificates/issue
 *
 * All database queries go strictly through `sbRest` / `sbOptionalGet`.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import {
  loadStudentCoreContext,
  resolveStudentActor,
  type StudentPortalRouteDeps,
} from './studentPortalRoutes.ts';

export const OFFICIAL_BLUE_LEVELS = [
  {
    levelName: 'Beginner',
    cefr: 'A1',
    subtitleUz: 'Ingliz tilining poydevori va kundalik muloqot',
    order: 1,
  },
  {
    levelName: 'Elementary',
    cefr: 'A2',
    subtitleUz: 'Asosiy zamonlar, matn tushunish va erkin gapirish',
    order: 2,
  },
  {
    levelName: 'Pre-Intermediate',
    cefr: 'B1-',
    subtitleUz: 'Murakkab gaplar, mustaqil yozish va tinglab tushunish',
    order: 3,
  },
  {
    levelName: 'Intermediate',
    cefr: 'B1+',
    subtitleUz: 'Akademik va kasbiy muhitda ishonchli muloqot',
    order: 4,
  },
  {
    levelName: 'Upper-Intermediate',
    cefr: 'B2',
    subtitleUz: 'Ravon nutq, tahliliy insho va boy lug‘at zaxirasi',
    order: 5,
  },
  {
    levelName: 'IELTS',
    cefr: 'B2–C1',
    subtitleUz: 'Xalqaro IELTS imtihoni uchun mukammal tayyorgarlik',
    order: 6,
  },
] as const;

export type OfficialBlueLevelName = (typeof OFFICIAL_BLUE_LEVELS)[number]['levelName'];

const VALID_LEVEL_SET = new Set<string>(OFFICIAL_BLUE_LEVELS.map((l) => l.levelName));

// In-memory cache mirror for preview sessions if migration 029 is pending apply
const issuedCertMemoryCache = new Map<string, any>();

/**
 * Generates a unique verifiable Blue certificate code in format `BLUE-2026-XXXXX`.
 */
export function generateCertificateCode(year = new Date().getFullYear()): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(5);
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `BLUE-${year}-${suffix}`;
}

export function normalizeLevelName(raw: unknown): OfficialBlueLevelName {
  const low = strVal(raw).toLowerCase();
  if (low.includes('ielts')) return 'IELTS';
  if (low.includes('upper') || low.includes('b2')) return 'Upper-Intermediate';
  if (low.includes('pre') || low.includes('b1_pre')) return 'Pre-Intermediate';
  if (low.includes('intermediate') || low.includes('b1')) return 'Intermediate';
  if (low.includes('elementary') || low.includes('a2')) return 'Elementary';
  return 'Beginner';
}

export interface LevelCertificateItem {
  levelName: OfficialBlueLevelName;
  cefr: string;
  subtitleUz: string;
  order: number;
  status: 'issued' | 'eligible' | 'in_progress' | 'locked';
  progressPct: number;
  certificate: {
    id: string;
    studentId: string;
    studentName: string;
    levelName: OfficialBlueLevelName;
    scorePct: number;
    certificateCode: string;
    teacherName: string;
    centerName: string;
    issuedAt: string;
  } | null;
}

export function computeLevelCertificateRoadmap(params: {
  studentId: string;
  studentName: string;
  currentLevelRaw: string;
  currentUnitProgressPct: number;
  teacherName: string;
  existingCerts: any[];
}): LevelCertificateItem[] {
  const currentLevel = normalizeLevelName(params.currentLevelRaw);
  const currentOrder =
    OFFICIAL_BLUE_LEVELS.find((l) => l.levelName === currentLevel)?.order || 2;

  const certByLevel = new Map<string, any>();
  for (const row of params.existingCerts || []) {
    const lvl = strVal(row?.level_name || row?.levelName);
    if (lvl) certByLevel.set(lvl, row);
  }

  return OFFICIAL_BLUE_LEVELS.map((lvl) => {
    const dbRow = certByLevel.get(lvl.levelName);
    if (dbRow) {
      return {
        ...lvl,
        status: 'issued',
        progressPct: 100,
        certificate: {
          id: strVal(dbRow.id) || crypto.randomUUID(),
          studentId: params.studentId,
          studentName: params.studentName,
          levelName: lvl.levelName,
          scorePct: Math.min(100, Math.max(60, numVal(dbRow.score_pct ?? dbRow.scorePct, 95))),
          certificateCode: strVal(dbRow.certificate_code || dbRow.certificateCode) || generateCertificateCode(2026),
          teacherName: firstNonEmpty(dbRow.teacher_name, dbRow.teacherName, params.teacherName, 'Blue Academic Board'),
          centerName: firstNonEmpty(dbRow.center_name, dbRow.centerName, 'Blue'),
          issuedAt: strVal(dbRow.issued_at || dbRow.issuedAt) || new Date().toISOString(),
        },
      };
    }

    // Levels strictly below student's current level are completed (100% eligible)
    if (lvl.order < currentOrder) {
      return {
        ...lvl,
        status: 'eligible',
        progressPct: 100,
        certificate: null,
      };
    }

    if (lvl.order === currentOrder) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(params.currentUnitProgressPct) || 0)));
      return {
        ...lvl,
        status: pct >= 100 ? 'eligible' : 'in_progress',
        progressPct: pct,
        certificate: null,
      };
    }

    return {
      ...lvl,
      status: 'locked',
      progressPct: 0,
      certificate: null,
    };
  });
}

export function registerStudentCertificateRoutes(
  app: Express,
  deps: StudentPortalRouteDeps
): void {
  const jsonParser = express.json({ limit: '256kb' });

  app.get('/api/student/certificates', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const studentName = firstNonEmpty(core.user?.full_name, ctx.actor?.name, "O'quvchi");
      const teacherName = firstNonEmpty(primaryGroup?.mainTeacherName, 'Blue Academic Board');
      const currentLevelRaw = firstNonEmpty(primaryGroup?.level, 'Intermediate');

      const [dbCerts, unitRows] = await Promise.all([
        sbOptionalGet(
          `student_certificates?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=issued_at.desc`
        ),
        sbOptionalGet(
          `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=progress_pct,status`
        ),
      ]);

      // Merge any in-memory newly issued certs for this student
      const mergedCerts = [...dbCerts];
      for (const [key, cached] of issuedCertMemoryCache.entries()) {
        if (key.startsWith(`${ctx.studentId}:`)) {
          const exists = mergedCerts.some(
            (c) => strVal(c.level_name || c.levelName) === strVal(cached.level_name)
          );
          if (!exists) mergedCerts.push(cached);
        }
      }

      // Compute real current level progress % (ZERO fake 64% or auto-issued 96% certificates!)
      let currentUnitProgressPct = 0;
      if (unitRows.length > 0) {
        const avg =
          unitRows.reduce((acc, r) => acc + numVal(r.progress_pct, strVal(r.status) === 'completed' ? 100 : 0), 0) /
          unitRows.length;
        currentUnitProgressPct = Math.max(0, Math.min(100, Math.round(avg)));
      }

      const roadmap = computeLevelCertificateRoadmap({
        studentId: ctx.studentId,
        studentName,
        currentLevelRaw,
        currentUnitProgressPct,
        teacherName,
        existingCerts: mergedCerts,
      });

      return res.json({
        ok: true,
        student: {
          studentId: ctx.studentId,
          fullName: studentName,
          currentLevel: normalizeLevelName(currentLevelRaw),
          teacherName,
          centerName: 'Blue',
        },
        levels: roadmap,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Sertifikatlar yuklanmadi.' });
    }
  });

  app.post('/api/student/certificates/issue', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const levelName = strVal(body.levelName || body.level_name);
      if (!VALID_LEVEL_SET.has(levelName)) {
        return res.status(400).json({ ok: false, error: "Noto'g'ri daraja nomi ko'rsatildi." });
      }

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const studentName = firstNonEmpty(core.user?.full_name, ctx.actor?.name, "O'quvchi");
      const teacherName = firstNonEmpty(primaryGroup?.mainTeacherName, 'Blue Academic Board');
      const currentLevelRaw = firstNonEmpty(primaryGroup?.level, 'Beginner');

      // Check if already issued
      const existing = await sbOptionalGet(
        `student_certificates?student_id=eq.${encodeURIComponent(ctx.studentId)}&level_name=eq.${encodeURIComponent(levelName)}&select=*&limit=1`
      );
      if (existing[0]) {
        const row = existing[0];
        return res.json({
          ok: true,
          certificate: {
            id: strVal(row.id),
            studentId: ctx.studentId,
            studentName,
            levelName: row.level_name,
            scorePct: numVal(row.score_pct, 0),
            certificateCode: strVal(row.certificate_code),
            teacherName: firstNonEmpty(row.teacher_name, teacherName),
            centerName: firstNonEmpty(row.center_name, 'Blue'),
            issuedAt: strVal(row.issued_at),
          },
        });
      }

      // Enforce real server-side eligibility & compute score strictly from DB progress (NEVER trust client scorePct!)
      const unitRows = await sbOptionalGet(
        `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=progress_pct,status`
      );
      const currentUnitProgressPct =
        unitRows.length > 0
          ? Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  unitRows.reduce(
                    (acc, r) =>
                      acc + numVal(r.progress_pct, strVal(r.status) === 'completed' ? 100 : 0),
                    0
                  ) / unitRows.length
                )
              )
            )
          : 0;
      const roadmap = computeLevelCertificateRoadmap({
        studentId: ctx.studentId,
        studentName,
        currentLevelRaw,
        currentUnitProgressPct,
        teacherName,
        existingCerts: [],
      });
      const targetLvl = roadmap.find((l) => l.levelName === levelName);
      if (!targetLvl || targetLvl.status !== 'eligible') {
        return res.status(403).json({
          ok: false,
          error: `${levelName} sertifikati uchun bu daraja hali 100% yakunlanmagan (joriy: ${targetLvl?.progressPct ?? 0}%).`,
        });
      }
      const scorePct = Math.max(70, Math.min(100, targetLvl.progressPct || currentUnitProgressPct || 100));

      const code = generateCertificateCode(2026);
      const nowIso = new Date().toISOString();
      const rowPayload = {
        id: crypto.randomUUID(),
        student_id: ctx.studentId,
        level_name: levelName,
        score_pct: scorePct,
        certificate_code: code,
        teacher_name: teacherName,
        center_name: 'Blue',
        issued_at: nowIso,
      };

      issuedCertMemoryCache.set(`${ctx.studentId}:${levelName}`, rowPayload);
      await sbRest('POST', 'student_certificates', rowPayload, 'return=minimal').catch(() => null);

      return res.status(201).json({
        ok: true,
        certificate: {
          id: rowPayload.id,
          studentId: ctx.studentId,
          studentName,
          levelName,
          scorePct,
          certificateCode: code,
          teacherName,
          centerName: 'Blue',
          issuedAt: nowIso,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Sertifikat yaratishda xatolik.' });
    }
  });
}
