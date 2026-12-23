/**
 * Blue Education — Legacy System Data Migration (Excel/CSV Import),
 * IP-Telephony Ready Webhook (Call Recording!), Lead Tags, Business-Hours SLA,
 * Grouped Waitlist View & Schedule AI Advisor.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  digitsOnly,
  firstNonEmpty,
  isUUID,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { hashPasswordBcrypt, isReceptionOrAdminRole, nextRoleDisplayCode } from './supabaseFallback.ts';
import { broadcastDataChanged } from './wsHub.ts';
import { normalizeUzPhone, generateStrongTempPassword } from './smsService.ts';

export interface MigrationTelephonyDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

/**
 * Computes SLA due time respecting center business hours (Asia/Tashkent, UTC+5).
 * Example: if hours are 08:30–21:00 and a lead arrives at 23:30, the 15-min SLA clock
 * starts at 08:30 the next morning (due 08:45) — NEVER penalizes overnight leads!
 */
export function computeBusinessSlaDueAt(
  arrivedAt: Date,
  slaMinutes = 15,
  workStart = '08:30',
  workEnd = '21:00'
): string {
  const [sh, sm] = workStart.split(':').map((x) => Number(x) || 0);
  const [eh, em] = workEnd.split(':').map((x) => Number(x) || 0);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;

  // Convert UTC date -> Tashkent wall clock (+5h)
  const tzOffsetMs = 5 * 3600_000;
  const local = new Date(arrivedAt.getTime() + tzOffsetMs);
  const curMin = local.getUTCHours() * 60 + local.getUTCMinutes();

  let targetLocal = new Date(local.getTime());
  if (curMin < startMin) {
    targetLocal.setUTCHours(sh, sm, 0, 0);
  } else if (curMin >= endMin) {
    targetLocal.setUTCDate(targetLocal.getUTCDate() + 1);
    targetLocal.setUTCHours(sh, sm, 0, 0);
  }
  const dueLocalMs = targetLocal.getTime() + Math.max(1, slaMinutes) * 60_000;
  return new Date(dueLocalMs - tzOffsetMs).toISOString();
}

export function registerMigrationAndTelephonyRoutes(app: Express, deps: MigrationTelephonyDeps): void {
  const jsonParser = express.json({ limit: '6mb' });

  async function requireReception(req: Request, res: Response) {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) {
      res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan.' });
      return null;
    }
    if (!isReceptionOrAdminRole(firstNonEmpty(actor.dbRole, actor.role))) {
      res.status(403).json({ ok: false, error: 'Faqat Reception va rahbariyat uchun.' });
      return null;
    }
    return actor;
  }

  // =========================================================================
  // 1. LEAD TAGS (colored, persisted, preserved when converted to student)
  // =========================================================================
  app.get('/api/reception/lead-tags', async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const rows = await sbOptionalGet('lead_tags?order=name.asc');
    return res.json({ ok: true, items: rows });
  });

  app.post('/api/reception/lead-tags', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const name = strVal(req.body?.name).trim().slice(0, 40);
    const color = /^#[0-9a-fA-F]{6}$/.test(strVal(req.body?.color)) ? strVal(req.body.color) : '#2563EB';
    if (!name) return res.status(400).json({ ok: false, error: 'Teg nomini kiriting.' });
    const ins = await sbRest<any[]>('POST', 'lead_tags', { name, color }, 'return=representation');
    if (!ins.ok) return res.status(400).json({ ok: false, error: 'Bu teg allaqachon mavjud.' });
    return res.status(201).json({ ok: true, item: ins.data?.[0] });
  });

  app.post('/api/reception/leads/:id/tags', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const tags = Array.isArray(req.body?.tags)
      ? Array.from(new Set(req.body.tags.map((t: any) => strVal(t).trim()).filter(Boolean))).slice(0, 10)
      : [];
    await sbRest('PATCH', `leads?id=eq.${encodeURIComponent(strVal(req.params.id))}`, { tags, updated_at: new Date().toISOString() }, 'return=minimal');
    broadcastDataChanged('leads', { action: 'tags_updated', leadId: strVal(req.params.id) });
    return res.json({ ok: true, tags });
  });

  // =========================================================================
  // 2. GROUPED WAITLIST VIEW (batch leads by course + preferred time!)
  // =========================================================================
  app.get('/api/reception/leads/grouped-waitlist', async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const leads = await sbOptionalGet('leads?select=id,full_name,phone,interested_course,preferred_time,stage,tags,source,next_call_at');
    const waiting = leads.filter((l) => !['enrolled', 'lost'].includes(strVal(l.stage).toLowerCase()));
    const buckets = new Map<string, any>();
    for (const l of waiting) {
      const course = firstNonEmpty(l.interested_course, 'Belgilanmagan kurs');
      const prefTime = firstNonEmpty(l.preferred_time, 'Istalgan vaqt');
      const key = `${course.toLowerCase()}||${prefTime.toLowerCase()}`;
      if (!buckets.has(key)) {
        buckets.set(key, { key, course, preferredTime: prefTime, count: 0, leads: [] });
      }
      const b = buckets.get(key);
      b.count += 1;
      b.leads.push({ id: strVal(l.id), fullName: strVal(l.full_name), phone: strVal(l.phone), stage: strVal(l.stage) });
    }
    const items = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
    return res.json({ ok: true, totalWaiting: waiting.length, items });
  });

  // =========================================================================
  // 3. SCHEDULE AI ADVISOR (real DB empty rooms, empty slots, waiting demand)
  // =========================================================================
  app.get('/api/reception/schedule/ai-advisor', async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    try {
      const [groups, teachers, leads] = await Promise.all([
        sbOptionalGet('groups?is_active=eq.true&select=group_id,group_code,room_number,schedule_type,lesson_start_time,lesson_end_time,main_teacher_id'),
        sbOptionalGet('users?role=in.(main_teacher,support_teacher)&is_active=eq.true&select=user_id,full_name'),
        sbOptionalGet('leads?stage=in.(new,contacted,trial_booked,trial_attended,payment_pending)&select=interested_course,preferred_time'),
      ]);

      const timeSlots = ['08:30', '10:00', '11:30', '14:00', '15:30', '17:00', '18:30'];
      const rooms = Array.from(new Set(groups.map((g) => strVal(g.room_number).trim()).filter(Boolean)));
      if (rooms.length === 0) rooms.push('1-xona', '2-xona');
      const daySets = [
        { key: 'odd', label: 'Du–Cho–Ju' },
        { key: 'even', label: 'Se–Pa–Sh' },
      ];

      const occupied = new Set(
        groups.map((g) => {
          const isEven = /even|juft|sesh/i.test(strVal(g.schedule_type));
          const slot = strVal(g.lesson_start_time).slice(0, 5);
          return `${isEven ? 'even' : 'odd'}|${strVal(g.room_number).trim()}|${slot}`;
        })
      );

      const freeSlots: Array<{ days: string; room: string; time: string }> = [];
      for (const ds of daySets) {
        for (const room of rooms) {
          for (const slot of timeSlots) {
            if (!occupied.has(`${ds.key}|${room}|${slot}`) && freeSlots.length < 18) {
              freeSlots.push({ days: ds.label, room, time: slot });
            }
          }
        }
      }

      const teacherLoad = teachers
        .map((t) => ({
          teacherId: strVal(t.user_id),
          fullName: strVal(t.full_name),
          groupsCount: groups.filter((g) => strVal(g.main_teacher_id) === strVal(t.user_id)).length,
        }))
        .sort((a, b) => a.groupsCount - b.groupsCount);

      const demandMap = new Map<string, number>();
      for (const l of leads) {
        const k = `${firstNonEmpty(l.interested_course, 'Kurs belgilanmagan')} (${firstNonEmpty(l.preferred_time, 'Istalgan vaqt')})`;
        demandMap.set(k, (demandMap.get(k) || 0) + 1);
      }
      const demandSuggestions = Array.from(demandMap.entries())
        .map(([label, waitingCount]) => ({ label, waitingCount, readyToOpenGroup: waitingCount >= 3 }))
        .sort((a, b) => b.waitingCount - a.waitingCount)
        .slice(0, 8);

      return res.json({
        ok: true,
        freeSlots,
        teacherLoad,
        demandSuggestions,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Tavsiyalarni hisoblab bo‘lmadi.' });
    }
  });

  // =========================================================================
  // 4. LEGACY SYSTEM BULK IMPORT ("Eski tizimdan ko'chirish" — Preview + Import)
  // =========================================================================
  app.post('/api/reception/migration/import', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    try {
      const target = strVal(req.body?.target || 'students').toLowerCase(); // students | leads
      const dryRun = req.body?.dryRun !== false;
      const rows: Array<Record<string, any>> = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 2000) : [];
      if (rows.length === 0) {
        return res.status(400).json({ ok: false, error: 'Import uchun kamida 1 ta qator yuklang.' });
      }

      const [existingUsers, existingLeads, existingGroups] = await Promise.all([
        sbOptionalGet('users?select=user_id,display_code,role,phone'),
        sbOptionalGet('leads?select=id,phone_normalized'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const usedPhonesUsers = new Set(existingUsers.map((u) => digitsOnly(u.phone).slice(-9)).filter((d) => d.length >= 9));
      const usedPhonesLeads = new Set(existingLeads.map((l) => digitsOnly(l.phone_normalized).slice(-9)).filter((d) => d.length >= 9));
      const groupByCode = new Map(existingGroups.map((g) => [strVal(g.group_code).toLowerCase(), strVal(g.group_id)]));

      const preview: Array<Record<string, any>> = [];
      let totalOpeningDebtSom = 0;
      let duplicates = 0;
      let invalid = 0;
      let valid = 0;
      let imported = 0;

      const existingCodes = existingUsers.map((u) => strVal(u.display_code)).filter(Boolean);
      let stuCount = existingUsers.filter((u) => strVal(u.role).toLowerCase() === 'student').length;

      for (const r of rows) {
        const fullName = firstNonEmpty(r.fullName, r.full_name, r.name, r.ism).trim();
        const rawPhone = firstNonEmpty(r.phone, r.telefon, r.tel).trim();
        const normPhone = rawPhone ? normalizeUzPhone(rawPhone) : '';
        const phoneKey = digitsOnly(normPhone || rawPhone).slice(-9);
        const groupCode = firstNonEmpty(r.groupCode, r.group_code, r.group, r.guruh).trim();
        const debtSom = Math.max(0, Math.round(numVal(r.debtSom ?? r.debt ?? r.qarz ?? 0, 0)));
        const course = firstNonEmpty(r.course, r.kurs, r.interestedCourse).trim();
        const source = firstNonEmpty(r.source, r.manba, 'excel_import').toLowerCase();

        if (fullName.length < 2) {
          invalid += 1;
          preview.push({ fullName, phone: rawPhone, status: 'invalid', reason: 'Ism bo‘sh' });
          continue;
        }
        const isDup =
          target === 'leads'
            ? phoneKey.length >= 9 && usedPhonesLeads.has(phoneKey)
            : phoneKey.length >= 9 && usedPhonesUsers.has(phoneKey);
        if (isDup) {
          duplicates += 1;
          preview.push({ fullName, phone: normPhone || rawPhone, status: 'duplicate', reason: 'Bazada mavjud' });
          continue;
        }

        valid += 1;
        totalOpeningDebtSom += debtSom;
        preview.push({ fullName, phone: normPhone || rawPhone, groupCode, debtSom, course, status: 'ready' });

        if (!dryRun) {
          if (target === 'leads') {
            const leadId = crypto.randomUUID();
            const dueAt = computeBusinessSlaDueAt(new Date());
            const ins = await sbRest('POST', 'leads', {
              id: leadId,
              branch_name: firstNonEmpty(r.branch, 'Asosiy filial'),
              full_name: fullName,
              phone: normPhone || rawPhone,
              phone_normalized: normPhone || rawPhone,
              source: ['instagram', 'telegram', 'website', 'phone', 'walk_in'].includes(source) ? source : 'phone',
              source_detail: 'Excel import',
              interested_course: course,
              stage: 'new',
              sla_due_at: dueAt,
              created_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
            }, 'return=minimal');
            if (ins.ok) {
              imported += 1;
              if (phoneKey.length >= 9) usedPhonesLeads.add(phoneKey);
            }
          } else {
            const code = nextRoleDisplayCode('student', existingCodes, stuCount);
            existingCodes.push(code);
            stuCount += 1;
            const userId = crypto.randomUUID();
            const pwHash = await hashPasswordBcrypt(generateStrongTempPassword(8));
            const insU = await sbRest('POST', 'users', {
              user_id: userId,
              display_code: code,
              full_name: fullName,
              role: 'student',
              phone: normPhone || rawPhone || `no-phone:${code}`,
              password_hash: pwHash,
              is_active: true,
              branch_name: firstNonEmpty(r.branch, 'Asosiy filial'),
            }, 'return=minimal');
            if (insU.ok) {
              imported += 1;
              if (phoneKey.length >= 9) usedPhonesUsers.add(phoneKey);
              const gid = groupCode ? groupByCode.get(groupCode.toLowerCase()) : null;
              if (gid) {
                await sbRest('POST', 'group_enrollments', {
                  enrollment_id: crypto.randomUUID(),
                  group_id: gid,
                  student_id: userId,
                  payment_status: debtSom > 0 ? 'debtor' : 'paid',
                  debt_amount_som: debtSom,
                  enrolled_at: new Date().toISOString(),
                }, 'return=minimal').catch(() => {});
              }
            }
          }
        }
      }

      if (!dryRun && imported > 0) {
        broadcastDataChanged(target === 'leads' ? 'leads' : 'students', { action: 'migration_import', imported });
      }

      return res.json({
        ok: true,
        target,
        dryRun,
        summary: { total: rows.length, valid, duplicates, invalid, imported, totalOpeningDebtSom },
        preview: preview.slice(0, 100),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Import jarayonida xatolik." });
    }
  });

  // =========================================================================
  // 5. IP-TELEPHONY READY CONFIG & CALL RECORDING WEBHOOK (OnlinePBX/Sipuni/Utel)
  // =========================================================================
  app.get('/api/reception/telephony', async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const rows = await sbOptionalGet("telephony_config?id=eq.default&limit=1");
    const cfg = rows[0] || {};
    const baseUrl = strVal(process.env.APP_URL || process.env.PUBLIC_APP_URL).replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
    const provider = firstNonEmpty(cfg.provider, 'onlinepbx');
    return res.json({
      ok: true,
      connected: Boolean(cfg.is_active && strVal(cfg.api_url)),
      provider,
      apiUrl: strVal(cfg.api_url),
      hasApiKey: Boolean(strVal(cfg.api_key)),
      callerId: strVal(cfg.caller_id),
      isActive: Boolean(cfg.is_active),
      webhookUrl: `${baseUrl}/api/telephony/webhook/${provider}`,
    });
  });

  app.patch('/api/reception/telephony', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireReception(req, res);
    if (!actor) return;
    const b = req.body || {};
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.provider) patch.provider = strVal(b.provider).toLowerCase();
    if (b.apiUrl !== undefined) patch.api_url = strVal(b.apiUrl).trim();
    if (b.apiKey !== undefined && strVal(b.apiKey).trim()) patch.api_key = strVal(b.apiKey).trim();
    if (b.webhookSecret !== undefined && strVal(b.webhookSecret).trim()) patch.webhook_secret = strVal(b.webhookSecret).trim();
    if (b.callerId !== undefined) patch.caller_id = strVal(b.callerId).trim();
    if (b.isActive !== undefined) patch.is_active = Boolean(b.isActive);
    await sbRest('PATCH', 'telephony_config?id=eq.default', patch, 'return=minimal');
    return res.json({ ok: true, message: 'IP-telefoniya sozlamalari saqlandi.' });
  });

  // Plug-and-play SIP/PBX webhook saving real call audio `recording_url` directly to the lead's history!
  app.post('/api/telephony/webhook/:provider', jsonParser, async (req: Request, res: Response) => {
    try {
      const cfgRows = await sbOptionalGet("telephony_config?id=eq.default&limit=1");
      const cfg = cfgRows[0] || {};
      const secret = strVal(cfg.webhook_secret);
      if (secret) {
        const provided = strVal(req.headers['x-telephony-secret'] || req.query.secret || req.body?.secret);
        if (provided !== secret) {
          return res.status(403).json({ ok: false, error: 'Invalid webhook secret' });
        }
      }
      const b = req.body || {};
      const rawPhone = firstNonEmpty(b.phone, b.client_number, b.caller, b.callee);
      const normPhone = digitsOnly(rawPhone).slice(-9);
      const recordingUrl = firstNonEmpty(b.recording_url, b.download_url, b.record_link, b.audioUrl);
      const durationSec = Math.max(0, Math.round(numVal(b.duration ?? b.duration_sec ?? 0, 0)));
      const direction = strVal(b.direction || 'inbound').toLowerCase() === 'outbound' ? 'outbound' : 'inbound';
      const extCallId = firstNonEmpty(b.call_id, b.uuid, b.id);

      if (!normPhone) return res.status(200).json({ ok: true, skipped: 'no_phone' });

      const leads = await sbOptionalGet('leads?select=id,phone_normalized,full_name&limit=500');
      const matched = leads.find((l) => digitsOnly(l.phone_normalized).slice(-9) === normPhone);
      if (matched) {
        await sbRest('POST', 'lead_call_logs', {
          id: crypto.randomUUID(),
          lead_id: strVal(matched.id),
          actor_name: `IP-Telefoniya (${strVal(req.params.provider)})`,
          entry_type: 'call',
          outcome: durationSec > 0 ? 'answered' : 'no_answer',
          answer_text: `${direction === 'inbound' ? 'Kiruvchi' : 'Chiquvchi'} qo‘ng‘iroq · ${durationSec} soniya`,
          recording_url: recordingUrl,
          duration_sec: durationSec,
          call_direction: direction,
          telephony_call_id: extCallId,
        }, 'return=minimal').catch(() => {});
        broadcastDataChanged('leads', { action: 'call_recorded', leadId: strVal(matched.id) });
      }
      return res.status(200).json({ ok: true, matchedLeadId: matched ? strVal(matched.id) : null });
    } catch (err: any) {
      return res.status(200).json({ ok: true, error: strVal(err?.message) });
    }
  });
}
