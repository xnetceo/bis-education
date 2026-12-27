/**
 * Blue Education — Student Home Feed, Center Events & Stories, Ranking,
 *                  Coin Shop (+ Reception Management), Referrals & Early Payment Bonus
 *
 * All DB queries use `sbRest` / `sbOptionalGet` exclusively.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  boolVal,
  getTashkentTimeMeta,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';
import {
  loadStudentCoreContext,
  resolveStudentActor,
  type StudentPortalRouteDeps,
} from './studentPortalRoutes.ts';
import { logStudentActivity } from './studentAiRoutes.ts';

const RECEPTION_OR_ADMIN_ROLES = new Set([
  'reception',
  'admin',
  'director',
  'super_admin',
  'owner',
]);

export interface ShopRedemptionCheckInput {
  studentCoins: number;
  itemPriceCoins: number;
  itemStockQty: number;
  itemIsActive: boolean;
}

export type ShopRedemptionCheckResult =
  | {
      ok: true;
      remainingCoins: number;
      remainingStock: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Pure shop redemption validator.
 * Rejects with HTTP 400 when item is inactive, out of stock, or student lacks coins.
 */
export function evaluateShopRedemption(
  input: ShopRedemptionCheckInput
): ShopRedemptionCheckResult {
  const coins = Math.max(0, Math.round(Number(input.studentCoins || 0)));
  const price = Math.max(1, Math.round(Number(input.itemPriceCoins || 0)));
  const stock = Math.max(0, Math.round(Number(input.itemStockQty || 0)));

  if (!input.itemIsActive) {
    return { ok: false, status: 400, error: "Ushbu mahsulot hozircha faol emas." };
  }
  if (stock <= 0) {
    return { ok: false, status: 400, error: "Ushbu mahsulot omborda tugagan." };
  }
  if (coins < price) {
    return {
      ok: false,
      status: 400,
      error: `Coin yetarli emas. Sizda ${coins} coin bor, mahsulot narxi ${price} coin.`,
    };
  }

  return {
    ok: true,
    remainingCoins: coins - price,
    remainingStock: stock - 1,
  };
}

export interface RankingCandidate {
  studentId: string;
  fullName: string;
  displayCode: string;
  avatarUrl?: string;
  branchName?: string;
  totalCoins: number;
  totalCrystals: number;
  totalStars: number;
}

export function computeRankingBoard(
  candidates: RankingCandidate[],
  opts: { metric: 'crystals' | 'stars'; currentStudentId: string }
) {
  const metric = opts.metric === 'stars' ? 'stars' : 'crystals';
  const sorted = [...(candidates || [])].sort((a, b) => {
    const primaryA = metric === 'stars' ? a.totalStars : a.totalCrystals;
    const primaryB = metric === 'stars' ? b.totalStars : b.totalCrystals;
    if (primaryB !== primaryA) return primaryB - primaryA;
    if (b.totalCoins !== a.totalCoins) return b.totalCoins - a.totalCoins;
    return a.fullName.localeCompare(b.fullName);
  });

  const entries = sorted.map((item, idx) => ({
    rank: idx + 1,
    studentId: item.studentId,
    fullName: item.fullName,
    displayCode: item.displayCode,
    avatarUrl: item.avatarUrl || '',
    branchName: item.branchName || '',
    totalCoins: item.totalCoins,
    totalCrystals: item.totalCrystals,
    totalStars: item.totalStars,
    score: metric === 'stars' ? item.totalStars : item.totalCrystals,
    isCurrentUser: item.studentId === opts.currentStudentId,
  }));

  const myEntry = entries.find((e) => e.isCurrentUser) || null;
  return {
    metric,
    topThree: entries.slice(0, 3),
    entries: entries.slice(0, 100),
    myRank: myEntry ? myEntry.rank : null,
    totalParticipants: entries.length,
  };
}

export function computePaymentReminder(params: {
  monthlyPriceSom: number;
  dueDayOfMonth?: number;
  now?: Date;
}) {
  const now = params.now || new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const dueDay = Math.max(1, Math.min(28, params.dueDayOfMonth ?? 5));

  let dueDate = new Date(Date.UTC(year, month, dueDay));
  if (dueDate.getTime() < now.getTime()) {
    dueDate = new Date(Date.UTC(year, month + 1, dueDay));
  }

  const diffDays = Math.ceil((dueDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  const earlyBonusEligible = diffDays >= 0 && diffDays <= 10;

  const amountUzs = Math.max(0, numVal(params.monthlyPriceSom, 0));
  const dueDateIso = dueDate.toISOString().slice(0, 10);
  const daysUntilDue = Math.max(0, diffDays);
  const earlyBonusCoins = earlyBonusEligible ? 100 : 0;

  return {
    monthlyPriceSom: amountUzs,
    amountUzs,
    dueDateIso,
    dueDateLabel: dueDateIso,
    daysUntilDue,
    daysUntilPayment: daysUntilDue,
    earlyBonusEligible,
    earlyBonusCoins,
    bonusCoins: earlyBonusCoins,
    messageUz: earlyBonusEligible
      ? `To'lov muddatigacha ${daysUntilDue} kun qoldi. Muddatidan oldin to'lab +100 bonus coin oling!`
      : `Keyingi oylik to'lov sanasi: ${dueDateIso}.`,
  };
}

function createReferralRateLimiter(maxHits = 6, windowMs = 10 * 60 * 1000) {
  const hits = new Map<string, number[]>();
  return {
    check(ip: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
      const key = strVal(ip) || 'unknown';
      const cutoff = now - windowMs;
      const list = (hits.get(key) || []).filter((ts) => ts > cutoff);
      if (list.length >= maxHits) {
        hits.set(key, list);
        const oldest = list[0] || now;
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
        };
      }
      list.push(now);
      hits.set(key, list);
      if (hits.size > 1500) {
        for (const [k, v] of hits.entries()) {
          const fresh = v.filter((ts) => ts > cutoff);
          if (fresh.length === 0) hits.delete(k);
          else hits.set(k, fresh);
        }
      }
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}

async function resolveReceptionOrAdmin(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<{ actor: any; userId: string; role: string } | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const actor = await verifyBearerWithGo(authHeader);
  if (!actor) {
    res.status(401).json({ ok: false, error: "Sessiya muddati tugagan. Qayta tizimga kiring." });
    return null;
  }
  const role = strVal(actor.dbRole || actor.role).toLowerCase();
  if (!RECEPTION_OR_ADMIN_ROLES.has(role)) {
    res.status(403).json({ ok: false, error: "Bu amal faqat Reception yoki Admin uchun ruxsat etilgan." });
    return null;
  }
  return { actor, userId: strVal(actor.uuid), role };
}

async function notifyReceptionStaff(params: { title: string; body: string; type: string; groupId?: string | null }) {
  try {
    const staff = await sbOptionalGet(
      'users?role=in.(reception,admin,director,super_admin,owner)&is_active=eq.true&select=user_id&limit=8'
    );
    for (const s of staff) {
      if (!s?.user_id) continue;
      await sbRest('POST', 'notifications', {
        user_id: s.user_id,
        group_id: params.groupId || null,
        type: params.type,
        title: params.title.slice(0, 240),
        body: params.body.slice(0, 1000),
      }).catch(() => {});
    }
  } catch {
    // Non-blocking notification
  }
}

async function ensureStudentReferralCode(studentId: string, existingCode?: string): Promise<string> {
  const cleaned = strVal(existingCode).toUpperCase();
  if (cleaned) return cleaned;
  const generated = `BLUE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(studentId)}`, {
    referral_code: generated,
  }).catch(() => {});
  return generated;
}

export function registerStudentEconomyRoutes(app: Express, deps: StudentPortalRouteDeps): void {
  const jsonParser = express.json({ limit: '2mb' });
  const publicLeadParser = express.json({ limit: '32kb' });
  const referralLimiter = createReferralRateLimiter(6, 10 * 60 * 1000);

  // ============================================================================
  // 1. GET /api/student/home-feed
  // ============================================================================
  app.get('/api/student/home-feed', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup = core.enrolledGroups[0] || null;
      const nowIso = new Date().toISOString();

      const [stories, events, myRegs, unitProgress] = await Promise.all([
        sbOptionalGet('center_stories?is_active=eq.true&select=*&order=created_at.desc&limit=20'),
        sbOptionalGet('center_events?is_active=eq.true&select=*&order=starts_at.asc&limit=25'),
        sbOptionalGet(
          `event_registrations?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*`
        ),
        sbOptionalGet(
          `student_unit_progress?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=updated_at.desc&limit=10`
        ),
      ]);

      const regByEvent = new Map<string, string>();
      for (const r of myRegs) regByEvent.set(strVal(r.event_id), strVal(r.status));

      const activeStories = stories
        .filter((s) => !s.expires_at || Date.parse(strVal(s.expires_at)) > Date.now())
        .map((s) => {
          const ctaUrl = strVal(s.cta_url);
          return {
            id: strVal(s.id),
            title: strVal(s.title),
            badge: strVal(s.branch_name || 'Yangilik'),
            headline: strVal(s.title),
            description: strVal(s.caption),
            caption: strVal(s.caption),
            mediaUrl: strVal(s.media_url),
            mediaType: strVal(s.media_type || 'image'),
            ctaUrl,
            ctaAction: ctaUrl ? (ctaUrl.startsWith('/') ? `route:${ctaUrl}` : ctaUrl) : '',
            ctaLabel: ctaUrl ? "Ko'rish" : 'Yopish',
            branchName: strVal(s.branch_name),
            createdAt: strVal(s.created_at),
          };
        });

      const formattedEvents = events.map((e) => {
        const regStatus = regByEvent.get(strVal(e.id)) || '';
        const isReg = regStatus === 'registered' || regStatus === 'attended';
        const cap = numVal(e.capacity, 50);
        const startsAt = strVal(e.starts_at);
        const dateLabel = startsAt
          ? new Date(startsAt).toLocaleString('uz-UZ', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'Tez kunda';
        return {
          id: strVal(e.id),
          title: strVal(e.title),
          description: strVal(e.description),
          eventType: strVal(e.event_type || 'speaking_club'),
          category: strVal(e.event_type || 'speaking_club').replace(/_/g, ' '),
          location: strVal(e.location),
          startsAt,
          dateLabel,
          endsAt: strVal(e.ends_at),
          capacity: cap,
          seatsLeft: cap,
          coverUrl: strVal(e.cover_url),
          isRegistered: isReg,
          rsvped: isReg,
          registrationStatus: regStatus || null,
        };
      });

      const currentUnitRow =
        unitProgress.find((u) => strVal(u.status) === 'current') || unitProgress[0] || null;
      const curUnitNum = numVal(currentUnitRow?.unit_number, 1);
      const curPct = numVal(currentUnitRow?.progress_pct, 0);
      const currentUnit = currentUnitRow
        ? {
            bookId: strVal(currentUnitRow.book_id),
            unitNumber: curUnitNum,
            unitKey: `${strVal(currentUnitRow.book_id || 'unit')}:${curUnitNum}`,
            title: `Unit ${curUnitNum}`,
            bookTitle: strVal(activeGroup?.group?.name || activeGroup?.level || 'Kurs'),
            completedSteps: Math.round((curPct / 100) * 5),
            totalSteps: 5,
            progressPct: curPct,
            status: strVal(currentUnitRow.status || 'current'),
          }
        : {
            bookId: null,
            unitNumber: 1,
            unitKey: '1',
            title: 'Unit 1',
            bookTitle: strVal(activeGroup?.group?.name || activeGroup?.level || 'Kurs'),
            completedSteps: 0,
            totalSteps: 5,
            progressPct: 0,
            status: 'current',
          };

      const paymentReminder = computePaymentReminder({
        monthlyPriceSom: activeGroup?.monthlyPriceSom || 0,
      });

      return res.json({
        ok: true,
        serverTimeIso: nowIso,
        tashkentDate: getTashkentTimeMeta().tashkentDateIso,
        student: {
          isVerifiedStudent: Boolean(core.user?.is_verified_student),
          verifiedBadgeReason: strVal(core.user?.verified_badge_reason || ''),
        },
        wallet: {
          coins: numVal(core.user?.total_coins, 0),
          crystals: numVal(core.user?.total_crystals, 0),
          stars: numVal(core.user?.total_stars, 0),
        },
        currentUnit,
        paymentReminder,
        stories: activeStories,
        events: formattedEvents,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Home feed xatosi' });
    }
  });

  // ============================================================================
  // 2. POST /api/student/events/:eventId/rsvp
  // ============================================================================
  app.post('/api/student/events/:eventId/rsvp', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const eventId = strVal(req.params.eventId);
      const [events, existingRegs, allRegs] = await Promise.all([
        sbOptionalGet(`center_events?id=eq.${encodeURIComponent(eventId)}&select=*&limit=1`),
        sbOptionalGet(
          `event_registrations?event_id=eq.${encodeURIComponent(eventId)}&student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&limit=1`
        ),
        sbOptionalGet(
          `event_registrations?event_id=eq.${encodeURIComponent(eventId)}&status=eq.registered&select=id`
        ),
      ]);

      const event = events[0];
      if (!event || !boolVal(event.is_active, true)) {
        return res.status(404).json({ ok: false, error: 'Tadbir topilmadi.' });
      }

      const existing = existingRegs[0] || null;
      const currentlyRegistered = existing && strVal(existing.status) === 'registered';
      const nextStatus = currentlyRegistered ? 'cancelled' : 'registered';

      if (nextStatus === 'registered') {
        const capacity = Math.max(1, numVal(event.capacity, 50));
        if (allRegs.length >= capacity) {
          return res.status(400).json({ ok: false, error: "Tadbirga joylar to'lgan." });
        }
      }

      await sbRest(
        'POST',
        'event_registrations?on_conflict=event_id,student_id',
        {
          event_id: eventId,
          student_id: ctx.studentId,
          status: nextStatus,
        },
        'resolution=merge-duplicates,return=minimal'
      );

      return res.json({
        ok: true,
        eventId,
        isRegistered: nextStatus === 'registered',
        status: nextStatus,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'RSVP xatosi' });
    }
  });

  // ============================================================================
  // 3. GET /api/student/ranking?scope=group|center|overall&metric=crystals|stars
  // ============================================================================
  app.get('/api/student/ranking', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const scopeRaw = strVal(req.query.scope || 'group').toLowerCase();
      const scope =
        scopeRaw === 'center' || scopeRaw === 'overall' ? scopeRaw : 'group';
      const metric = strVal(req.query.metric || 'crystals').toLowerCase() === 'stars'
        ? 'stars'
        : 'crystals';

      const core = await loadStudentCoreContext(ctx.studentId);
      const requestedGroupId = strVal(req.query.groupId);
      const activeGroup =
        core.enrolledGroups.find((g) => g.id === requestedGroupId) || core.enrolledGroups[0] || null;

      let candidateUsers = await sbOptionalGet(
        'users?role=eq.student&is_active=eq.true&select=user_id,full_name,display_code,avatar_gcs_url,branch_name,total_coins,total_crystals,total_stars&limit=300'
      );

      if (scope === 'group' && activeGroup) {
        const groupEnrs = await sbOptionalGet(
          `group_enrollments?group_id=eq.${encodeURIComponent(activeGroup.id)}&select=student_id`
        );
        const memberSet = new Set(groupEnrs.map((e) => strVal(e.student_id)));
        candidateUsers = candidateUsers.filter((u) => memberSet.has(strVal(u.user_id)));
      } else if (scope === 'center') {
        const myBranch = strVal(core.user?.branch_name);
        if (myBranch) {
          candidateUsers = candidateUsers.filter((u) => strVal(u.branch_name) === myBranch);
        }
      }

      const candidates: RankingCandidate[] = candidateUsers.map((u) => ({
        studentId: strVal(u.user_id),
        fullName: strVal(u.full_name || "O'quvchi"),
        displayCode: strVal(u.display_code),
        avatarUrl: strVal(u.avatar_gcs_url),
        branchName: strVal(u.branch_name),
        totalCoins: numVal(u.total_coins, 0),
        totalCrystals: numVal(u.total_crystals, 0),
        totalStars: numVal(u.total_stars, 0),
      }));

      const board = computeRankingBoard(candidates, {
        metric,
        currentStudentId: ctx.studentId,
      });

      return res.json({
        ok: true,
        scope,
        groupId: activeGroup?.id || null,
        ...board,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Reyting xatosi' });
    }
  });

  // ============================================================================
  // 4. Student Shop & Reception Shop Management
  // ============================================================================
  app.get('/api/student/shop', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const [core, items, orders] = await Promise.all([
        loadStudentCoreContext(ctx.studentId),
        sbOptionalGet('shop_items?is_active=eq.true&select=*&order=price_coins.asc'),
        sbOptionalGet(
          `shop_orders?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=created_at.desc&limit=50`
        ),
      ]);

      return res.json({
        ok: true,
        wallet: {
          coins: numVal(core.user?.total_coins, 0),
          crystals: numVal(core.user?.total_crystals, 0),
          stars: numVal(core.user?.total_stars, 0),
        },
        items: items.map((i) => ({
          id: strVal(i.id),
          title: strVal(i.title),
          description: strVal(i.description),
          category: strVal(i.category || 'merch'),
          priceCoins: numVal(i.price_coins, 0),
          stockQty: numVal(i.stock_qty, 0),
          imageUrl: strVal(i.image_url),
          branchName: strVal(i.branch_name),
        })),
        orders,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Do'kon yuklash xatosi" });
    }
  });

  app.post('/api/student/shop/:itemId/redeem', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const itemId = strVal(req.params.itemId);
      const [core, itemRows] = await Promise.all([
        loadStudentCoreContext(ctx.studentId),
        sbOptionalGet(`shop_items?id=eq.${encodeURIComponent(itemId)}&select=*&limit=1`),
      ]);

      const item = itemRows[0];
      if (!item) {
        return res.status(404).json({ ok: false, error: 'Mahsulot topilmadi.' });
      }

      const studentCoins = numVal(core.user?.total_coins, 0);
      const priceCoins = numVal(item.price_coins, 0);
      const stockQty = numVal(item.stock_qty, 0);

      const check = evaluateShopRedemption({
        studentCoins,
        itemPriceCoins: priceCoins,
        itemStockQty: stockQty,
        itemIsActive: boolVal(item.is_active, true),
      });

      if (!check.ok) {
        return res.status(check.status).json({ ok: false, error: check.error });
      }

      const orderId = crypto.randomUUID();
      const activeGroup = core.enrolledGroups[0] || null;

      // 1) Write negative coins_ledger entry
      const ledgerRes = await sbRest('POST', 'coins_ledger', {
        student_id: ctx.studentId,
        group_id: activeGroup?.id || null,
        delta_coins: -priceCoins,
        reason_text: `Shop xaridi: ${strVal(item.title)}`,
      });
      if (!ledgerRes.ok) {
        return res.status(500).json({ ok: false, error: ledgerRes.errorText || 'Coin yozish xatosi' });
      }

      // 2) Deduct student total_coins & decrement stock_qty
      const [userUpdRes, stockUpdRes] = await Promise.all([
        sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(ctx.studentId)}`, {
          total_coins: check.remainingCoins,
        }),
        sbRest('PATCH', `shop_items?id=eq.${encodeURIComponent(itemId)}`, {
          stock_qty: check.remainingStock,
          updated_at: new Date().toISOString(),
        }),
      ]);
      if (!userUpdRes.ok || !stockUpdRes.ok) {
        return res.status(500).json({ ok: false, error: 'Xarid balansini yangilashda xatolik' });
      }

      // 3) Create shop_orders row
      const orderCreated = await sbRest(
        'POST',
        'shop_orders',
        {
          id: orderId,
          student_id: ctx.studentId,
          item_id: itemId,
          item_title: strVal(item.title),
          coins_spent: priceCoins,
          status: 'pending',
        },
        'return=representation'
      );
      if (!orderCreated.ok) {
        return res.status(500).json({ ok: false, error: orderCreated.errorText || 'Buyurtma yaratish xatosi' });
      }

      // 4) Log activity & notify Reception
      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'shop_redeem',
        refId: orderId,
        title: `Shop xaridi: ${strVal(item.title)}`,
        coinsDelta: -priceCoins,
        details: { itemId, priceCoins, remainingCoins: check.remainingCoins },
      });

      await notifyReceptionStaff({
        type: 'shop_order',
        groupId: activeGroup?.id,
        title: `Yangi Shop buyurtmasi: ${strVal(item.title)}`,
        body: `${strVal(core.user?.full_name || "O'quvchi")} ${priceCoins} coin evaziga "${strVal(item.title)}" buyurtma qildi.`,
      });

      broadcastWsEvent(
        'student.shop.order_created',
        {
          orderId,
          studentId: ctx.studentId,
          itemTitle: strVal(item.title),
        },
        [ctx.studentId]
      );

      return res.status(201).json({
        ok: true,
        order: Array.isArray(orderCreated.data) ? orderCreated.data[0] : orderCreated.data,
        remainingCoins: check.remainingCoins,
        remainingStock: check.remainingStock,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xarid xatosi' });
    }
  });

  app.post('/api/reception/shop/items', jsonParser, async (req: Request, res: Response) => {
    try {
      const auth = await resolveReceptionOrAdmin(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const title = strVal(body.title).slice(0, 200);
      const priceCoins = Math.round(Number(body.priceCoins ?? body.price_coins ?? 0));
      const stockQty = Math.max(0, Math.round(Number(body.stockQty ?? body.stock_qty ?? 10)));

      if (!title || priceCoins <= 0) {
        return res.status(400).json({ ok: false, error: 'title va priceCoins (> 0) majburiy.' });
      }

      const created = await sbRest(
        'POST',
        'shop_items',
        {
          id: crypto.randomUUID(),
          branch_name: strVal(body.branchName || body.branch_name).slice(0, 120),
          title,
          description: strVal(body.description).slice(0, 1000),
          category: strVal(body.category || 'merch').slice(0, 64),
          price_coins: priceCoins,
          stock_qty: stockQty,
          image_url: strVal(body.imageUrl || body.image_url),
          is_active: boolVal(body.isActive ?? body.is_active, true),
          created_by: auth.userId,
        },
        'return=representation'
      );
      if (!created.ok) {
        return res.status(500).json({ ok: false, error: created.errorText || 'Mahsulot yaratish xatosi' });
      }

      return res.status(201).json({ ok: true, item: Array.isArray(created.data) ? created.data[0] : created.data });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Mahsulot yaratish xatosi' });
    }
  });

  app.patch('/api/reception/shop/items/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const auth = await resolveReceptionOrAdmin(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };

      if (body.title !== undefined) patch.title = strVal(body.title).slice(0, 200);
      if (body.description !== undefined) patch.description = strVal(body.description).slice(0, 1000);
      if (body.category !== undefined) patch.category = strVal(body.category).slice(0, 64);
      if (body.priceCoins !== undefined || body.price_coins !== undefined) {
        const p = Math.round(Number(body.priceCoins ?? body.price_coins));
        if (p <= 0) return res.status(400).json({ ok: false, error: 'priceCoins > 0 bo‘lishi kerak.' });
        patch.price_coins = p;
      }
      if (body.stockQty !== undefined || body.stock_qty !== undefined) {
        patch.stock_qty = Math.max(0, Math.round(Number(body.stockQty ?? body.stock_qty)));
      }
      if (body.imageUrl !== undefined || body.image_url !== undefined) {
        patch.image_url = strVal(body.imageUrl ?? body.image_url);
      }
      if (body.isActive !== undefined || body.is_active !== undefined) {
        patch.is_active = boolVal(body.isActive ?? body.is_active, true);
      }

      const updated = await sbRest(
        'PATCH',
        `shop_items?id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=representation'
      );
      if (!updated.ok) {
        return res.status(500).json({ ok: false, error: updated.errorText || 'Mahsulot yangilash xatosi' });
      }

      return res.json({ ok: true, item: Array.isArray(updated.data) ? updated.data[0] : updated.data });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Mahsulot yangilash xatosi' });
    }
  });

  app.patch('/api/reception/shop/orders/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const auth = await resolveReceptionOrAdmin(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const status = strVal(body.status).toLowerCase();
      if (!['pending', 'approved', 'delivered', 'cancelled'].includes(status)) {
        return res.status(400).json({ ok: false, error: "Noto'g'ri buyurtma holati." });
      }

      const orderRows = await sbOptionalGet(`shop_orders?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      const existing = orderRows[0];
      if (!existing) return res.status(404).json({ ok: false, error: 'Buyurtma topilmadi.' });

      const updated = await sbRest(
        'PATCH',
        `shop_orders?id=eq.${encodeURIComponent(id)}`,
        {
          status,
          reception_note: strVal(body.receptionNote ?? body.note).slice(0, 500),
          handled_by: auth.userId,
          updated_at: new Date().toISOString(),
        },
        'return=representation'
      );
      if (!updated.ok) {
        return res.status(500).json({ ok: false, error: updated.errorText || 'Buyurtma yangilash xatosi' });
      }

      // Refund coins if cancelling an uncancelled order
      if (status === 'cancelled' && strVal(existing.status) !== 'cancelled') {
        const refundCoins = numVal(existing.coins_spent, 0);
        const userRows = await sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(strVal(existing.student_id))}&select=total_coins&limit=1`
        );
        const curCoins = numVal(userRows[0]?.total_coins, 0);
        await Promise.all([
          sbRest('POST', 'coins_ledger', {
            student_id: existing.student_id,
            delta_coins: refundCoins,
            reason_text: `Shop buyurtmasi bekor qilindi (qaytarildi): ${strVal(existing.item_title)}`,
          }),
          sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(strVal(existing.student_id))}`, {
            total_coins: curCoins + refundCoins,
          }),
        ]).catch(() => {});
      }

      return res.json({ ok: true, order: Array.isArray(updated.data) ? updated.data[0] : updated.data });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Buyurtma yangilash xatosi' });
    }
  });

  // ============================================================================
  // 5. Referrals & Public Referral Lead
  // ============================================================================
  app.get('/api/student/referrals', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const referralCode = await ensureStudentReferralCode(
        ctx.studentId,
        strVal(core.user?.referral_code)
      );

      const referrals = await sbOptionalGet(
        `student_referrals?referrer_student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=created_at.desc`
      );

      const appUrl = strVal(process.env.APP_URL || '').replace(/\/+$/, '');
      const inviteUrl = appUrl
        ? `${appUrl}/?ref=${encodeURIComponent(referralCode)}`
        : `/?ref=${encodeURIComponent(referralCode)}`;

      return res.json({
        ok: true,
        referralCode,
        inviteUrl,
        bonusPerActiveFriendCoins: 150,
        stats: {
          totalInvited: referrals.length,
          trialCount: referrals.filter((r) => strVal(r.status) === 'trial').length,
          activeCount: referrals.filter((r) => strVal(r.status) === 'active').length,
          totalBonusCoinsEarned: referrals
            .filter((r) => boolVal(r.bonus_awarded, false))
            .reduce((acc, r) => acc + numVal(r.bonus_coins, 0), 0),
        },
        referrals,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Referal yuklash xatosi' });
    }
  });

  app.post('/api/public/referral-lead', publicLeadParser, async (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      // Honeypot check against automated spam
      if (strVal(body.website || body._gotcha || body.hp)) {
        return res.json({ ok: true, message: "So'rovingiz qabul qilindi." });
      }

      const clientIp = strVal(req.ip || req.socket?.remoteAddress || 'unknown');
      const limitCheck = referralLimiter.check(clientIp);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
        return res.status(429).json({
          ok: false,
          error: "Juda ko'p so'rov yuborildi. Birozdan keyin qayta urinib ko'ring.",
        });
      }

      const fullName = strVal(body.fullName || body.name).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160);
      const phone = strVal(body.phone).replace(/[^\d+\-\s()]/g, '').trim().slice(0, 32);
      const referralCode = strVal(body.referralCode || body.ref).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
      const note = strVal(body.note).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 400);

      if (fullName.length < 2 || phone.replace(/\D/g, '').length < 7) {
        return res.status(400).json({
          ok: false,
          error: "Ism-familiya va to'g'ri telefon raqamini kiriting.",
        });
      }

      let referrerStudent: any = null;
      if (referralCode) {
        const refUsers = await sbOptionalGet(
          `users?referral_code=eq.${encodeURIComponent(referralCode)}&select=user_id,full_name&limit=1`
        );
        referrerStudent = refUsers[0] || null;
      }

      const leadId = crypto.randomUUID();
      const phoneNormalized = phone.replace(/\D/g, '');
      const sourceDetail = referralCode
        ? `ref:${referralCode}${referrerStudent ? `:${referrerStudent.user_id}` : ''}`
        : 'public_referral';
      const leadRes = await sbRest('POST', 'leads', {
        id: leadId,
        full_name: fullName,
        phone,
        phone_normalized: phoneNormalized,
        source: 'website',
        source_detail: sourceDetail,
        last_answer: note,
        stage: 'new',
      });
      if (!leadRes.ok) {
        return res.status(500).json({ ok: false, error: leadRes.errorText || 'Referal lead saqlash xatosi' });
      }

      let referralId: string | null = null;
      if (referrerStudent) {
        referralId = crypto.randomUUID();
        await sbRest('POST', 'student_referrals', {
          id: referralId,
          referrer_student_id: referrerStudent.user_id,
          referral_code: referralCode,
          referred_name: fullName,
          referred_phone: phone,
          lead_id: leadId,
          status: 'trial',
          bonus_coins: 150,
          bonus_awarded: false,
        }).catch(() => {});
      }

      await notifyReceptionStaff({
        type: 'referral_lead',
        title: `Yangi referal so'rovi: ${fullName}`,
        body: `Telefon: ${phone}${referrerStudent ? ` | Taklif qilgan: ${strVal(referrerStudent.full_name)} (${referralCode})` : ''}`,
      });

      return res.status(201).json({
        ok: true,
        leadId,
        referralId,
        status: 'trial',
        message: "Rahmat! So'rovingiz qabul qilindi. Tez orada bepul sinov darsi uchun bog'lanamiz.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Referal saqlash xatosi' });
    }
  });

  app.patch('/api/reception/referrals/:id/convert', jsonParser, async (req: Request, res: Response) => {
    try {
      const auth = await resolveReceptionOrAdmin(req, res, deps.verifyBearerWithGo);
      if (!auth) return;

      const id = strVal(req.params.id);
      const rows = await sbOptionalGet(
        `student_referrals?id=eq.${encodeURIComponent(id)}&select=*&limit=1`
      );
      const ref = rows[0];
      if (!ref) return res.status(404).json({ ok: false, error: 'Referal topilmadi.' });

      const bonusCoins = numVal(ref.bonus_coins, 150);
      const alreadyAwarded = boolVal(ref.bonus_awarded, false);

      const refUpd = await sbRest('PATCH', `student_referrals?id=eq.${encodeURIComponent(id)}`, {
        status: 'active',
        bonus_awarded: true,
        converted_at: new Date().toISOString(),
      });
      if (!refUpd.ok) {
        return res.status(500).json({ ok: false, error: refUpd.errorText || 'Referal yangilash xatosi' });
      }

      if (!alreadyAwarded && bonusCoins > 0) {
        const userRows = await sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(strVal(ref.referrer_student_id))}&select=total_coins&limit=1`
        );
        const curCoins = numVal(userRows[0]?.total_coins, 0);
        await Promise.all([
          sbRest('POST', 'coins_ledger', {
            student_id: ref.referrer_student_id,
            delta_coins: bonusCoins,
            reason_text: `Referal bonusi: ${strVal(ref.referred_name)} faol o'quvchi bo'ldi`,
          }),
          sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(strVal(ref.referrer_student_id))}`, {
            total_coins: curCoins + bonusCoins,
          }),
        ]).catch(() => {});
      }

      return res.json({
        ok: true,
        referralId: id,
        status: 'active',
        bonusAwardedNow: !alreadyAwarded ? bonusCoins : 0,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Referal konvertatsiya xatosi' });
    }
  });

  // ============================================================================
  // 6. POST /api/student/payment-intent (Notifies Reception Finance + Early Bonus)
  // ============================================================================
  app.post('/api/student/payment-intent', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const core = await loadStudentCoreContext(ctx.studentId);
      const activeGroup =
        core.enrolledGroups.find((g) => g.id === strVal(body.groupId)) || core.enrolledGroups[0] || null;

      const amountSom = Math.max(0, Math.round(Number(body.amountSom ?? body.amountUzs ?? activeGroup?.monthlyPriceSom ?? 0)));
      const method = strVal(body.method || body.provider || 'click').slice(0, 40);
      const note = strVal(body.note).slice(0, 400);

      if (amountSom <= 0) {
        return res.status(400).json({ ok: false, error: "To'lov summasini to'g'ri kiriting." });
      }

      const reminder = computePaymentReminder({
        monthlyPriceSom: activeGroup?.monthlyPriceSom || amountSom,
      });

      const intentId = crypto.randomUUID();
      await notifyReceptionStaff({
        type: 'payment_intent',
        groupId: activeGroup?.id,
        title: `To'lov so'rovi: ${strVal(core.user?.full_name || "O'quvchi")}`,
        body: `Summa: ${amountSom.toLocaleString('uz-UZ')} so'm | Usul: ${method}${
          reminder.earlyBonusEligible ? ' | Erta to‘lov bonusi: +100 coin (tasdiqlanganda)' : ''
        }${note ? ` | Izoh: ${note}` : ''}`,
      });

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId: activeGroup?.id,
        activityType: 'payment_intent',
        refId: intentId,
        title: `To'lov niyati (${amountSom} so'm)`,
        details: {
          amountSom,
          method,
          earlyBonusCoinsOnConfirm: reminder.earlyBonusCoins,
        },
      });

      return res.status(201).json({
        ok: true,
        intentId,
        amountSom,
        method,
        earlyBonusEligible: reminder.earlyBonusEligible,
        earlyBonusCoinsOnConfirm: reminder.earlyBonusCoins,
        messageUz: reminder.earlyBonusEligible
          ? "To'lov so'rovingiz qabul bo'limiga yuborildi. Tasdiqlangach +100 erta to'lov bonus coin qo'shiladi!"
          : "To'lov so'rovingiz qabul bo'limiga yuborildi. Tez orada tasdiqlanadi.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "To'lov niyati xatosi" });
    }
  });
}
