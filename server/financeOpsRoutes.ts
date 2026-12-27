/**
 * Blue Education — Complete Financial Operations, Expenses, Marketing ROI,
 * P&L, Debt Aging, Prorated Refunds & Non-Teacher Staff Payroll + KPI Routes.
 *
 * Strictly backed by live PostgreSQL tables (`cashboxes`, `expense_categories`,
 * `expenses`, `staff_kpi_settings`, `staff_payroll_profiles`,
 * `staff_payroll_adjustments`, `staff_payroll_payouts`, `student_refunds`,
 * `student_tuition_payments`, `group_enrollments`, `leads`).
 * ZERO fake/hardcoded numbers. Mandatory cancel reason on every financial reversal.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  formatSupabaseError,
  isUUID,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastDataChanged } from './wsHub.ts';
import { assertMonthUnlocked, Phase3GuardError } from './phase3ProtectionRoutes.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface FinanceOpsDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const FINANCE_READ_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);
const DIRECTOR_ROLES = new Set(['director', 'admin', 'super_admin', 'owner']);

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function monthOf(raw: unknown): string {
  const s = strVal(raw);
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
}

function currentMonthIso(): string {
  return new Date().toISOString().slice(0, 7);
}

async function requireRole(
  req: Request,
  res: Response,
  verify: FinanceOpsDeps['verifyBearerWithGo'],
  allowed: Set<string>
): Promise<any | null> {
  const actor = await verify(String(req.headers.authorization || ''));
  if (!actor) {
    res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return null;
  }
  const role = firstNonEmpty(actor.dbRole, actor.role).toLowerCase();
  if (!allowed.has(role)) {
    res.status(403).json({ ok: false, error: "Bu bo'lim uchun ruxsatingiz yetarli emas." });
    return null;
  }
  return actor;
}

export function computeDebtAgingBucket(paidUntilDate: string, todayIso: string): 'current' | 'overdue' | 'doubtful' | 'bad' {
  if (!paidUntilDate) return 'overdue';
  const dueMs = Date.parse(`${paidUntilDate.slice(0, 10)}T00:00:00Z`);
  const nowMs = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(nowMs)) return 'overdue';
  const daysLate = Math.floor((nowMs - dueMs) / 86_400_000);
  if (daysLate <= 0) return 'current';
  if (daysLate <= 30) return 'overdue';
  if (daysLate <= 60) return 'doubtful';
  return 'bad';
}

export function computeStaffKpiBreakdown(params: {
  profile: Record<string, any>;
  billingMonth: string;
  settings: { leadKpiPct: number; paymentKpiPct: number; cutoffDay: number };
  leads: Array<Record<string, any>>;
  payments: Array<Record<string, any>>;
  adjustments: Array<Record<string, any>>;
  payouts: Array<Record<string, any>>;
}) {
  const { profile, billingMonth, settings, leads, payments, adjustments, payouts } = params;
  const fixedSalarySom = Math.max(0, numVal(profile.fixed_salary_som, 0));
  const loginUserId = strVal(profile.user_id);
  const hasLogin = Boolean(loginUserId && isUUID(loginUserId));

  let leadKpiSom = 0;
  let paymentKpiSom = 0;
  const leadKpiItems: Array<Record<string, any>> = [];
  const paymentKpiItems: Array<Record<string, any>> = [];

  if (hasLogin) {
    // Lead KPI: % of FIRST payment of students converted from leads created/owned by this staff
    if (settings.leadKpiPct > 0) {
      const myLeads = leads.filter(
        (l) => strVal(l.created_by_user_id) === loginUserId || strVal(l.assigned_to) === loginUserId
      );
      const myStudentIds = new Set(myLeads.map((l) => strVal(l.converted_student_id)).filter(Boolean));
      for (const sid of myStudentIds) {
        const stuPayments = payments
          .filter((p) => strVal(p.student_id) === sid && !['cancelled', 'refunded'].includes(strVal(p.payment_status).toLowerCase()))
          .sort((a, b) => Date.parse(String(a.paid_at || a.created_at)) - Date.parse(String(b.paid_at || b.created_at)));
        const firstPay = stuPayments[0];
        if (!firstPay) continue;
        if (monthOf(firstPay.paid_at || firstPay.billing_month || firstPay.created_at) !== billingMonth) continue;
        const amt = Math.max(0, numVal(firstPay.paid_amount_som, 0));
        const bonus = Math.round((amt * settings.leadKpiPct) / 100);
        leadKpiSom += bonus;
        leadKpiItems.push({
          studentId: sid,
          paidAt: firstPay.paid_at,
          amountSom: amt,
          kpiSom: bonus,
        });
      }
    }

    // Payment KPI: % of tuition payments accepted by this staff on or before cutoff day of billingMonth
    if (settings.paymentKpiPct > 0) {
      for (const p of payments) {
        if (['cancelled', 'refunded'].includes(strVal(p.payment_status).toLowerCase())) continue;
        if (strVal(p.recorded_by_user_id) !== loginUserId) continue;
        const paidAtStr = firstNonEmpty(p.paid_at, p.created_at);
        if (monthOf(paidAtStr) !== billingMonth) continue;
        const day = Number(paidAtStr.slice(8, 10));
        if (!Number.isFinite(day) || day > settings.cutoffDay) continue;
        const amt = Math.max(0, numVal(p.paid_amount_som, 0));
        const bonus = Math.round((amt * settings.paymentKpiPct) / 100);
        paymentKpiSom += bonus;
        paymentKpiItems.push({
          paymentId: strVal(p.payment_id),
          studentId: strVal(p.student_id),
          paidAt: paidAtStr,
          amountSom: amt,
          kpiSom: bonus,
        });
      }
    }
  }

  const profileId = strVal(profile.id);
  const myAdj = adjustments.filter(
    (a) => strVal(a.staff_profile_id) === profileId && strVal(a.billing_month) === billingMonth
  );
  const bonusSom = myAdj
    .filter((a) => strVal(a.adj_type) === 'bonus')
    .reduce((acc, a) => acc + Math.max(0, numVal(a.amount_som, 0)), 0);
  const fineSom = myAdj
    .filter((a) => strVal(a.adj_type) === 'fine')
    .reduce((acc, a) => acc + Math.max(0, numVal(a.amount_som, 0)), 0);

  const myPayouts = payouts.filter(
    (p) => strVal(p.staff_profile_id) === profileId && strVal(p.billing_month) === billingMonth
  );
  const paidSom = myPayouts
    .filter((p) => strVal(p.status) === 'active')
    .reduce((acc, p) => acc + Math.max(0, numVal(p.amount_som, 0)), 0);

  const totalEarnedSom = Math.max(0, fixedSalarySom + leadKpiSom + paymentKpiSom + bonusSom - fineSom);
  const remainingSom = totalEarnedSom - paidSom;

  return {
    id: profileId,
    userId: loginUserId || null,
    hasLogin,
    fullName: strVal(profile.full_name),
    positionTitle: strVal(profile.position_title),
    branchName: strVal(profile.branch_name),
    isActive: profile.is_active !== false,
    fixedSalarySom,
    leadKpiSom,
    paymentKpiSom,
    bonusSom,
    fineSom,
    totalEarnedSom,
    paidSom,
    remainingSom,
    leadKpiItems,
    paymentKpiItems,
    adjustments: myAdj.map((a) => ({
      id: strVal(a.id),
      type: strVal(a.adj_type),
      amountSom: numVal(a.amount_som, 0),
      reason: strVal(a.reason),
      createdAt: a.created_at,
    })),
    payouts: myPayouts.map((p) => ({
      id: strVal(p.id),
      amountSom: numVal(p.amount_som, 0),
      cashboxId: strVal(p.cashbox_id),
      paymentMethod: strVal(p.payment_method),
      payoutDate: strVal(p.payout_date),
      note: strVal(p.note),
      status: strVal(p.status),
      cancelReason: strVal(p.cancel_reason),
      createdAt: p.created_at,
    })),
  };
}

export function registerFinanceOpsRoutes(app: Express, deps: FinanceOpsDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  // =========================================================================
  // 1. CASHBOXES & BALANCES
  // =========================================================================
  app.get('/api/finance/cashboxes', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    try {
      const [boxes, payments, expenses, payouts, refunds] = await Promise.all([
        sbOptionalGet('cashboxes?order=created_at.asc'),
        sbOptionalGet('student_tuition_payments?select=paid_amount_som,payment_method,payment_status'),
        sbOptionalGet('expenses?status=eq.active&select=cashbox_id,amount_som'),
        sbOptionalGet('staff_payroll_payouts?status=eq.active&select=cashbox_id,amount_som'),
        sbOptionalGet('student_refunds?select=cashbox_id,refund_amount_som'),
      ]);

      const validPayments = payments.filter((p) => !['cancelled', 'refunded'].includes(strVal(p.payment_status).toLowerCase()));
      const cashIn = validPayments
        .filter((p) => strVal(p.payment_method).toLowerCase() === 'cash')
        .reduce((acc, p) => acc + Math.max(0, numVal(p.paid_amount_som, 0)), 0);
      const nonCashIn = validPayments
        .filter((p) => strVal(p.payment_method).toLowerCase() !== 'cash')
        .reduce((acc, p) => acc + Math.max(0, numVal(p.paid_amount_som, 0)), 0);

      const items = boxes.map((b) => {
        const bid = strVal(b.id);
        const isCash = strVal(b.cashbox_type).toLowerCase() === 'cash';
        const expOut = expenses.filter((e) => strVal(e.cashbox_id) === bid).reduce((acc, e) => acc + numVal(e.amount_som, 0), 0);
        const payOut = payouts.filter((p) => strVal(p.cashbox_id) === bid).reduce((acc, p) => acc + numVal(p.amount_som, 0), 0);
        const refOut = refunds.filter((r) => strVal(r.cashbox_id) === bid).reduce((acc, r) => acc + numVal(r.refund_amount_som, 0), 0);
        const inflow = isCash ? cashIn : nonCashIn;
        const opening = numVal(b.opening_balance_som, 0);
        return {
          id: bid,
          name: strVal(b.name),
          branchName: strVal(b.branch_name),
          type: strVal(b.cashbox_type),
          openingBalanceSom: opening,
          inflowSom: inflow,
          expensesOutSom: expOut,
          payrollOutSom: payOut,
          refundsOutSom: refOut,
          balanceSom: opening + inflow - expOut - payOut - refOut,
          isActive: b.is_active !== false,
        };
      });
      return res.json({ ok: true, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Kassalarni yuklab bo‘lmadi.' });
    }
  });

  // =========================================================================
  // 2. EXPENSE CATEGORIES (configurable, soft-delete preserving history)
  // =========================================================================
  app.get('/api/finance/expense-categories', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    const rows = await sbOptionalGet('expense_categories?order=name.asc');
    return res.json({
      ok: true,
      items: rows.map((r) => ({
        id: strVal(r.id),
        name: strVal(r.name),
        isMarketing: Boolean(r.is_marketing),
        isActive: r.is_active !== false,
      })),
    });
  });

  app.post('/api/finance/expense-categories', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const name = strVal(req.body?.name).trim();
    if (name.length < 2) return res.status(400).json({ ok: false, error: 'Xarajat turi nomini kiriting.' });
    const ins = await sbRest<any[]>('POST', 'expense_categories', {
      name,
      is_marketing: Boolean(req.body?.isMarketing),
      is_active: true,
    }, 'return=representation');
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "Xarajat turini qo'shib bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    return res.status(201).json({ ok: true, item: ins.data?.[0] });
  });

  app.patch('/api/finance/expense-categories/:id', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const id = strVal(req.params.id);
    const patch: Record<string, any> = {};
    if (req.body?.isActive !== undefined) patch.is_active = Boolean(req.body.isActive);
    if (req.body?.name !== undefined && strVal(req.body.name).trim()) patch.name = strVal(req.body.name).trim();
    if (req.body?.isMarketing !== undefined) patch.is_marketing = Boolean(req.body.isMarketing);
    await sbRest('PATCH', `expense_categories?id=eq.${encodeURIComponent(id)}`, patch, 'return=minimal');
    return res.json({ ok: true });
  });

  // =========================================================================
  // 3. EXPENSES (branch/central, marketing source, mandatory-reason cancel!)
  // =========================================================================
  app.get('/api/finance/expenses', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    try {
      const from = strVal(req.query.from);
      const to = strVal(req.query.to);
      const category = strVal(req.query.category);
      const branch = strVal(req.query.branch);
      const status = strVal(req.query.status || 'all');

      const [rows, boxes] = await Promise.all([
        sbOptionalGet('expenses?order=expense_date.desc,created_at.desc&limit=500'),
        sbOptionalGet('cashboxes?select=id,name'),
      ]);
      const boxMap = new Map(boxes.map((b) => [strVal(b.id), strVal(b.name)]));

      const filtered = rows.filter((r) => {
        const d = strVal(r.expense_date).slice(0, 10);
        if (from && d < from) return false;
        if (to && d > to) return false;
        if (category && category !== 'all' && strVal(r.category_name).toLowerCase() !== category.toLowerCase()) return false;
        if (branch && branch !== 'all' && strVal(r.branch_name).toLowerCase() !== branch.toLowerCase()) return false;
        if (status && status !== 'all' && strVal(r.status) !== status) return false;
        return true;
      });

      const byCategory: Record<string, number> = {};
      let activeTotalSom = 0;
      for (const r of filtered) {
        if (strVal(r.status) !== 'active') continue;
        const amt = Math.max(0, numVal(r.amount_som, 0));
        activeTotalSom += amt;
        const cname = firstNonEmpty(r.category_name, 'Boshqa');
        byCategory[cname] = (byCategory[cname] || 0) + amt;
      }

      return res.json({
        ok: true,
        activeTotalSom,
        byCategory,
        items: filtered.map((r) => ({
          id: strVal(r.id),
          categoryId: strVal(r.category_id),
          categoryName: strVal(r.category_name),
          cashboxId: strVal(r.cashbox_id),
          cashboxName: boxMap.get(strVal(r.cashbox_id)) || 'Bosh kassa',
          branchName: strVal(r.branch_name) || 'Markaziy (umumiy)',
          marketingSource: strVal(r.marketing_source),
          amountSom: numVal(r.amount_som, 0),
          expenseDate: strVal(r.expense_date).slice(0, 10),
          note: strVal(r.note),
          status: strVal(r.status),
          cancelReason: strVal(r.cancel_reason),
          cancelledAt: r.cancelled_at || null,
          createdAt: r.created_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xarajatlarni yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/finance/expenses', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    const body = req.body || {};
    const amountSom = Math.round(numVal(body.amountSom, 0));
    const categoryName = firstNonEmpty(body.categoryName, 'Boshqa xarajat');
    if (amountSom <= 0) {
      return res.status(400).json({ ok: false, error: "Xarajat summasi 0 dan katta bo'lishi kerak." });
    }
    const expenseDate = firstNonEmpty(body.expenseDate, new Date().toISOString().slice(0, 10));
    try {
      await assertMonthUnlocked(expenseDate);
    } catch (err: any) {
      if (err instanceof Phase3GuardError) {
        return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
      }
      return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
    }
    const ins = await sbRest<any[]>(
      'POST',
      'expenses',
      {
        id: crypto.randomUUID(),
        category_id: nullIfEmpty(body.categoryId),
        category_name: categoryName,
        cashbox_id: nullIfEmpty(body.cashboxId),
        branch_name: strVal(body.branchName),
        marketing_source: strVal(body.marketingSource).toLowerCase(),
        amount_som: amountSom,
        expense_date: expenseDate,
        note: strVal(body.note).slice(0, 1000),
        status: 'active',
        created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
      },
      'return=representation'
    );
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "Xarajatni saqlab bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    broadcastDataChanged('finance', { action: 'expense_created' });
    return res.status(201).json({ ok: true, item: ins.data?.[0], message: 'Xarajat kiritildi.' });
  });

  app.post('/api/finance/expenses/:id/cancel', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const id = strVal(req.params.id);
    const reason = strVal(req.body?.reason).trim();
    if (reason.length < 3) {
      return res.status(400).json({ ok: false, error: "Bekor qilish sababini yozish majburiy." });
    }
    const existingExp = await sbOptionalGet(`expenses?id=eq.${encodeURIComponent(id)}&select=expense_date&limit=1`);
    const expDate = strVal(existingExp[0]?.expense_date);
    if (expDate) {
      try {
        await assertMonthUnlocked(expDate);
      } catch (err: any) {
        if (err instanceof Phase3GuardError) {
          return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
        }
        return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
      }
    }
    const upd = await sbRest<any[]>(
      'PATCH',
      `expenses?id=eq.${encodeURIComponent(id)}&status=eq.active`,
      {
        status: 'cancelled',
        cancel_reason: reason.slice(0, 500),
        cancelled_at: new Date().toISOString(),
        cancelled_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
      },
      'return=representation'
    );
    if (!upd.ok || !upd.data?.[0]) {
      return res.status(400).json({ ok: false, error: 'Xarajat topilmadi yoki allaqachon bekor qilingan.' });
    }
    broadcastDataChanged('finance', { action: 'expense_cancelled' });
    return res.json({ ok: true, message: 'Xarajat bekor qilindi va mablag‘ kassaga qaytarildi.' });
  });

  // =========================================================================
  // 4. MARKETING ROI (CPL / CAC by source) + PROFIT & LOSS (P&L) + DEBT AGING
  // =========================================================================
  app.get('/api/finance/pnl', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const month = monthOf(req.query.month) || currentMonthIso();
      const [payments, expenses, staffPayouts, refunds, leads] = await Promise.all([
        sbOptionalGet('student_tuition_payments?select=paid_amount_som,paid_at,billing_month,created_at,payment_status'),
        sbOptionalGet('expenses?status=eq.active&select=category_name,marketing_source,amount_som,expense_date,branch_name'),
        sbOptionalGet('staff_payroll_payouts?status=eq.active&select=amount_som,billing_month,payout_date'),
        sbOptionalGet('student_refunds?select=refund_amount_som,refund_date'),
        sbOptionalGet('leads?select=source,stage,created_at,lost_reason'),
      ]);

      const revenueSom = payments
        .filter((p) => !['cancelled', 'refunded'].includes(strVal(p.payment_status).toLowerCase()))
        .filter((p) => monthOf(p.billing_month || p.paid_at || p.created_at) === month)
        .reduce((acc, p) => acc + Math.max(0, numVal(p.paid_amount_som, 0)), 0);

      const monthExpenses = expenses.filter((e) => monthOf(e.expense_date) === month);
      const expensesTotalSom = monthExpenses.reduce((acc, e) => acc + Math.max(0, numVal(e.amount_som, 0)), 0);
      const expensesByCategory: Record<string, number> = {};
      const adSpendBySource: Record<string, number> = {};
      for (const e of monthExpenses) {
        const cn = firstNonEmpty(e.category_name, 'Boshqa');
        const amt = Math.max(0, numVal(e.amount_som, 0));
        expensesByCategory[cn] = (expensesByCategory[cn] || 0) + amt;
        const ms = strVal(e.marketing_source).toLowerCase();
        if (ms) adSpendBySource[ms] = (adSpendBySource[ms] || 0) + amt;
      }

      const staffPayrollPaidSom = staffPayouts
        .filter((p) => strVal(p.billing_month) === month || monthOf(p.payout_date) === month)
        .reduce((acc, p) => acc + Math.max(0, numVal(p.amount_som, 0)), 0);

      const refundsTotalSom = refunds
        .filter((r) => monthOf(r.refund_date) === month)
        .reduce((acc, r) => acc + Math.max(0, numVal(r.refund_amount_som, 0)), 0);

      const netProfitSom = revenueSom - expensesTotalSom - staffPayrollPaidSom - refundsTotalSom;

      // Marketing ROI by source (real spend + real leads -> CPL & CAC)
      const monthLeads = leads.filter((l) => monthOf(l.created_at) === month);
      const allSources = Array.from(new Set([...Object.keys(adSpendBySource), ...monthLeads.map((l) => strVal(l.source).toLowerCase() || 'other')]));
      const marketingRoi = allSources.map((src) => {
        const spendSom = adSpendBySource[src] || 0;
        const srcLeads = monthLeads.filter((l) => (strVal(l.source).toLowerCase() || 'other') === src);
        const enrolledCount = srcLeads.filter((l) => strVal(l.stage).toLowerCase() === 'enrolled').length;
        return {
          source: src,
          spendSom,
          leadsCount: srcLeads.length,
          enrolledCount,
          cplSom: srcLeads.length > 0 && spendSom > 0 ? Math.round(spendSom / srcLeads.length) : null,
          cacSom: enrolledCount > 0 && spendSom > 0 ? Math.round(spendSom / enrolledCount) : null,
        };
      });

      return res.json({
        ok: true,
        month,
        revenueSom,
        expensesTotalSom,
        expensesByCategory,
        staffPayrollPaidSom,
        refundsTotalSom,
        netProfitSom,
        marketingRoi,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Foyda va zarar hisobotini yuklab bo‘lmadi.' });
    }
  });

  app.get('/api/finance/debt-aging', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const [enrs, users, groups] = await Promise.all([
        sbOptionalGet('group_enrollments?select=enrollment_id,student_id,group_id,debt_amount_som,paid_until_date,status_tag'),
        sbOptionalGet('users?role=eq.student&select=user_id,full_name,display_code,phone'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));

      const buckets = { current: 0, overdue: 0, doubtful: 0, bad: 0 };
      const items: Array<Record<string, any>> = [];
      let totalDebtSom = 0;

      for (const e of enrs) {
        const debt = Math.max(0, numVal(e.debt_amount_som, 0));
        if (debt <= 0) continue;
        const paidUntil = strVal(e.paid_until_date).slice(0, 10);
        const bucket = computeDebtAgingBucket(paidUntil, todayIso);
        buckets[bucket] += debt;
        totalDebtSom += debt;
        const u = userMap.get(strVal(e.student_id));
        items.push({
          enrollmentId: strVal(e.enrollment_id),
          studentId: strVal(e.student_id),
          studentName: stripRoleParentheses(strVal(u?.full_name)) || "O'quvchi",
          displayCode: strVal(u?.display_code),
          phone: strVal(u?.phone),
          groupId: strVal(e.group_id),
          groupCode: grpMap.get(strVal(e.group_id)) || '—',
          paidUntilDate: paidUntil,
          debtSom: debt,
          bucket,
        });
      }
      items.sort((a, b) => b.debtSom - a.debtSom);
      return res.json({ ok: true, totalDebtSom, buckets, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Qarzlar tahlilini yuklab bo‘lmadi.' });
    }
  });

  // =========================================================================
  // 5. PRORATED REFUNDS (mid-month withdrawal)
  // =========================================================================
  app.post('/api/finance/refunds', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const body = req.body || {};
    const studentId = strVal(body.studentId);
    const reason = strVal(body.reason).trim();
    const totalLessons = Math.max(1, Math.round(numVal(body.totalLessons, 12)));
    const attendedLessons = Math.max(0, Math.min(totalLessons, Math.round(numVal(body.attendedLessons, 0))));
    const paidAmountSom = Math.max(0, Math.round(numVal(body.paidAmountSom, 0)));
    const suggestedRefund = Math.round(paidAmountSom * ((totalLessons - attendedLessons) / totalLessons));
    const refundAmountSom = body.refundAmountSom !== undefined ? Math.max(0, Math.round(numVal(body.refundAmountSom, 0))) : suggestedRefund;

    if (!isUUID(studentId)) return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
    if (reason.length < 3) return res.status(400).json({ ok: false, error: 'Qaytarish sababini kiriting.' });

    const groupId = nullIfEmpty(body.groupId);
    const refundDateIso = new Date().toISOString().slice(0, 10);
    try {
      await assertMonthUnlocked(refundDateIso);
    } catch (err: any) {
      if (err instanceof Phase3GuardError) {
        return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
      }
      return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
    }
    const ins = await sbRest<any[]>(
      'POST',
      'student_refunds',
      {
        id: crypto.randomUUID(),
        student_id: studentId,
        group_id: groupId,
        cashbox_id: nullIfEmpty(body.cashboxId),
        attended_lessons: attendedLessons,
        total_lessons: totalLessons,
        paid_amount_som: paidAmountSom,
        refund_amount_som: refundAmountSom,
        reason: reason.slice(0, 500),
        refund_date: refundDateIso,
        created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
      },
      'return=representation'
    );
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "Qaytarishni saqlab bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }

    // Automatically adjust matching teacher_monthly_payouts.refunded_som & flag for review
    let teacherPayoutUpdated = false;
    let teacherShareAdjustmentSom = 0;
    if (groupId && isUUID(groupId) && refundAmountSom > 0) {
      const billingMonthStart = `${refundDateIso.slice(0, 7)}-01`;
      const payoutRows = await sbOptionalGet(
        `teacher_monthly_payouts?group_id=eq.${encodeURIComponent(groupId)}&billing_month=eq.${encodeURIComponent(billingMonthStart)}&select=payout_id,refunded_som,applied_share_pct,status`
      );
      for (const pRow of payoutRows) {
        if (strVal(pRow.status).toLowerCase() === 'locked') continue;
        const nextRefunded = Math.max(0, numVal(pRow.refunded_som, 0)) + refundAmountSom;
        const sharePct = Math.max(0, numVal(pRow.applied_share_pct, 0));
        teacherShareAdjustmentSom += Math.round((refundAmountSom * sharePct) / 100);
        const updP = await sbRest(
          'PATCH',
          `teacher_monthly_payouts?payout_id=eq.${encodeURIComponent(strVal(pRow.payout_id))}`,
          {
            refunded_som: nextRefunded,
            needs_review: true,
            updated_at: new Date().toISOString(),
          },
          'return=minimal'
        );
        if (updP.ok) teacherPayoutUpdated = true;
      }
    }

    broadcastDataChanged('finance', { action: 'refund_created', studentId, groupId });
    return res.status(201).json({
      ok: true,
      refund: ins.data?.[0],
      suggestedRefundSom: suggestedRefund,
      teacherPayoutUpdated,
      teacherShareAdjustmentSom,
      message: teacherPayoutUpdated
        ? `${refundAmountSom.toLocaleString('uz-UZ')} so'm qaytarish qayd etildi va ustoz oyligi qayta ko'rib chiqishga belgilandi.`
        : `${refundAmountSom.toLocaleString('uz-UZ')} so'm qaytarish qayd etildi.`,
    });
  });

  // =========================================================================
  // 6. NON-TEACHER STAFF PAYROLL & KPI (CloudoEDU PDF spec — 100% real PG!)
  // =========================================================================
  app.get('/api/payroll/staff', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    try {
      const billingMonth = monthOf(req.query.month) || currentMonthIso();
      const [settingsRows, profiles, leads, payments, adjustments, payouts] = await Promise.all([
        sbOptionalGet("staff_kpi_settings?id=eq.default&limit=1"),
        sbOptionalGet('staff_payroll_profiles?order=created_at.asc'),
        sbOptionalGet('leads?select=id,created_by_user_id,assigned_to,converted_student_id'),
        sbOptionalGet('student_tuition_payments?select=payment_id,student_id,recorded_by_user_id,paid_amount_som,paid_at,billing_month,created_at,payment_status'),
        sbOptionalGet('staff_payroll_adjustments?order=created_at.desc'),
        sbOptionalGet('staff_payroll_payouts?order=created_at.desc'),
      ]);
      const rawSet = settingsRows[0] || {};
      const settings = {
        leadKpiPct: numVal(rawSet.lead_kpi_pct, 10),
        paymentKpiPct: numVal(rawSet.payment_kpi_pct, 1),
        cutoffDay: Math.max(1, Math.min(31, numVal(rawSet.payment_kpi_cutoff_day, 7))),
        workHoursStart: firstNonEmpty(rawSet.work_hours_start, '08:30'),
        workHoursEnd: firstNonEmpty(rawSet.work_hours_end, '21:00'),
        leadSlaMinutes: Math.max(1, numVal(rawSet.lead_sla_minutes, 15)),
      };

      const items = profiles.map((profile) =>
        computeStaffKpiBreakdown({
          profile,
          billingMonth,
          settings,
          leads,
          payments,
          adjustments,
          payouts,
        })
      );

      const totals = items.reduce(
        (acc, it) => ({
          totalEarnedSom: acc.totalEarnedSom + it.totalEarnedSom,
          totalPaidSom: acc.totalPaidSom + it.paidSom,
          totalRemainingSom: acc.totalRemainingSom + it.remainingSom,
        }),
        { totalEarnedSom: 0, totalPaidSom: 0, totalRemainingSom: 0 }
      );

      return res.json({ ok: true, billingMonth, settings, totals, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xodimlar maoshini yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/payroll/staff', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const body = req.body || {};
    const userId = nullIfEmpty(body.userId);
    let fullName = strVal(body.fullName).trim();
    let positionTitle = firstNonEmpty(body.positionTitle, 'Xodim');
    let branchName = firstNonEmpty(body.branchName, 'Asosiy filial');
    if (userId && isUUID(userId)) {
      const uRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(userId)}&select=full_name,role,branch_name&limit=1`);
      if (uRows[0]) {
        fullName = fullName || stripRoleParentheses(strVal(uRows[0].full_name));
        positionTitle = firstNonEmpty(body.positionTitle, uRows[0].role, 'Xodim');
        branchName = firstNonEmpty(body.branchName, uRows[0].branch_name, 'Asosiy filial');
      }
    }
    if (fullName.length < 2) return res.status(400).json({ ok: false, error: 'Xodim ismini kiriting.' });
    const ins = await sbRest<any[]>(
      'POST',
      'staff_payroll_profiles',
      {
        id: crypto.randomUUID(),
        user_id: userId && isUUID(userId) ? userId : null,
        full_name: fullName,
        position_title: positionTitle,
        branch_name: branchName,
        fixed_salary_som: Math.max(0, Math.round(numVal(body.fixedSalarySom, 0))),
        effective_from_month: currentMonthIso(),
        is_active: true,
      },
      'return=representation'
    );
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "Xodimni qo'shib bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    return res.status(201).json({ ok: true, item: ins.data?.[0], message: "Xodim ro'yxatga qo'shildi." });
  });

  app.patch('/api/payroll/staff/:id', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const id = strVal(req.params.id);
    const body = req.body || {};
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (body.fullName !== undefined) patch.full_name = strVal(body.fullName).trim();
    if (body.positionTitle !== undefined) patch.position_title = strVal(body.positionTitle).trim();
    if (body.branchName !== undefined) patch.branch_name = strVal(body.branchName).trim();
    if (body.fixedSalarySom !== undefined) {
      patch.fixed_salary_som = Math.max(0, Math.round(numVal(body.fixedSalarySom, 0)));
      patch.effective_from_month = currentMonthIso();
    }
    if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);
    await sbRest('PATCH', `staff_payroll_profiles?id=eq.${encodeURIComponent(id)}`, patch, 'return=minimal');
    return res.json({ ok: true, message: "Xodim ma'lumoti yangilandi." });
  });

  app.patch('/api/payroll/kpi-settings', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const b = req.body || {};
    const patch: Record<string, any> = { updated_at: new Date().toISOString(), updated_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null };
    if (b.leadKpiPct !== undefined) patch.lead_kpi_pct = Math.max(0, Math.min(100, numVal(b.leadKpiPct, 0)));
    if (b.paymentKpiPct !== undefined) patch.payment_kpi_pct = Math.max(0, Math.min(100, numVal(b.paymentKpiPct, 0)));
    if (b.cutoffDay !== undefined) patch.payment_kpi_cutoff_day = Math.max(1, Math.min(31, Math.round(numVal(b.cutoffDay, 7))));
    if (b.workHoursStart) patch.work_hours_start = strVal(b.workHoursStart).slice(0, 5);
    if (b.workHoursEnd) patch.work_hours_end = strVal(b.workHoursEnd).slice(0, 5);
    if (b.leadSlaMinutes !== undefined) patch.lead_sla_minutes = Math.max(1, Math.round(numVal(b.leadSlaMinutes, 15)));
    await sbRest('PATCH', 'staff_kpi_settings?id=eq.default', patch, 'return=minimal');
    return res.json({ ok: true, message: 'KPI va ish vaqti sozlamalari saqlandi (joriy oydan amal qiladi).' });
  });

  app.post('/api/payroll/staff/:id/adjustments', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const staffProfileId = strVal(req.params.id);
    const adjType = strVal(req.body?.type) === 'fine' ? 'fine' : 'bonus';
    const amountSom = Math.round(numVal(req.body?.amountSom, 0));
    const reason = strVal(req.body?.reason).trim();
    const billingMonth = monthOf(req.body?.billingMonth) || currentMonthIso();
    if (amountSom <= 0) return res.status(400).json({ ok: false, error: 'Summani kiriting.' });
    if (reason.length < 2) return res.status(400).json({ ok: false, error: 'Sababini kiriting.' });
    try {
      await assertMonthUnlocked(billingMonth);
    } catch (err: any) {
      if (err instanceof Phase3GuardError) {
        return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
      }
      return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
    }
    const ins = await sbRest<any[]>('POST', 'staff_payroll_adjustments', {
      id: crypto.randomUUID(),
      staff_profile_id: staffProfileId,
      billing_month: billingMonth,
      adj_type: adjType,
      amount_som: amountSom,
      reason: reason.slice(0, 400),
      created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
    }, 'return=representation');
    if (!ins.ok) return res.status(500).json({ ok: false, error: 'Saqlab bo‘lmadi.' });
    return res.status(201).json({ ok: true, item: ins.data?.[0] });
  });

  app.delete('/api/payroll/adjustments/:adjId', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const adjId = strVal(req.params.adjId);
    const existingAdj = await sbOptionalGet(`staff_payroll_adjustments?id=eq.${encodeURIComponent(adjId)}&select=billing_month&limit=1`);
    const adjMonth = strVal(existingAdj[0]?.billing_month);
    if (adjMonth) {
      try {
        await assertMonthUnlocked(adjMonth);
      } catch (err: any) {
        if (err instanceof Phase3GuardError) {
          return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
        }
        return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
      }
    }
    await sbRest('DELETE', `staff_payroll_adjustments?id=eq.${encodeURIComponent(adjId)}`, undefined, 'return=minimal');
    return res.json({ ok: true });
  });

  app.post('/api/payroll/staff/:id/payouts', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const staffProfileId = strVal(req.params.id);
    const amountSom = Math.round(numVal(req.body?.amountSom, 0));
    const billingMonth = monthOf(req.body?.billingMonth) || currentMonthIso();
    if (amountSom <= 0) return res.status(400).json({ ok: false, error: 'Summani kiriting.' });
    try {
      await assertMonthUnlocked(billingMonth);
    } catch (err: any) {
      if (err instanceof Phase3GuardError) {
        return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
      }
      return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
    }
    const ins = await sbRest<any[]>('POST', 'staff_payroll_payouts', {
      id: crypto.randomUUID(),
      staff_profile_id: staffProfileId,
      cashbox_id: nullIfEmpty(req.body?.cashboxId),
      billing_month: billingMonth,
      amount_som: amountSom,
      payment_method: firstNonEmpty(req.body?.paymentMethod, 'cash'),
      payout_date: firstNonEmpty(req.body?.payoutDate, new Date().toISOString().slice(0, 10)),
      note: strVal(req.body?.note).slice(0, 400),
      status: 'active',
      created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
    }, 'return=representation');
    if (!ins.ok) return res.status(500).json({ ok: false, error: "Maosh to'lovini saqlab bo'lmadi." });
    broadcastDataChanged('finance', { action: 'staff_payout' });
    return res.status(201).json({ ok: true, item: ins.data?.[0], message: "Maosh/avans to'lovi qayd etildi." });
  });

  app.post('/api/payroll/payouts/:payoutId/cancel', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;
    const reason = strVal(req.body?.reason).trim();
    if (reason.length < 3) return res.status(400).json({ ok: false, error: 'Bekor qilish sababi majburiy.' });
    const payoutId = strVal(req.params.payoutId);
    const existingPayout = await sbOptionalGet(`staff_payroll_payouts?id=eq.${encodeURIComponent(payoutId)}&select=billing_month,payout_date&limit=1`);
    const pMonth = firstNonEmpty(existingPayout[0]?.billing_month, existingPayout[0]?.payout_date);
    if (pMonth) {
      try {
        await assertMonthUnlocked(pMonth);
      } catch (err: any) {
        if (err instanceof Phase3GuardError) {
          return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
        }
        return res.status(500).json({ ok: false, error: "Oy yopilish holatini tekshirib bo'lmadi." });
      }
    }
    const upd = await sbRest<any[]>(
      'PATCH',
      `staff_payroll_payouts?id=eq.${encodeURIComponent(payoutId)}&status=eq.active`,
      {
        status: 'cancelled',
        cancel_reason: reason.slice(0, 500),
        cancelled_at: new Date().toISOString(),
        cancelled_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
      },
      'return=representation'
    );
    if (!upd.ok || !upd.data?.[0]) return res.status(400).json({ ok: false, error: "To'lov topilmadi yoki allaqachon bekor qilingan." });
    broadcastDataChanged('finance', { action: 'staff_payout_cancelled' });
    return res.json({ ok: true, message: "To'lov bekor qilindi va mablag' kassaga qaytdi." });
  });

  // =========================================================================
  // 7. EXCEL/CSV EXPORT (Debtors & Payments with monthly totals + safe escaping)
  // =========================================================================
  app.get('/api/finance/export/:kind', async (req: Request, res: Response) => {
    const actor = await requireRole(req, res, deps.verifyBearerWithGo, FINANCE_READ_ROLES);
    if (!actor) return;
    const kind = strVal(req.params.kind).toLowerCase();
    try {
      if (kind === 'debtors') {
        const [enrs, users, groups] = await Promise.all([
          sbOptionalGet('group_enrollments?select=student_id,group_id,debt_amount_som,paid_until_date'),
          sbOptionalGet('users?role=eq.student&select=user_id,full_name,display_code,phone'),
          sbOptionalGet('groups?select=group_id,group_code'),
        ]);
        const uMap = new Map(users.map((u) => [strVal(u.user_id), u]));
        const gMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));
        const lines = [['ID', "O'quvchi", 'Telefon', 'Guruh', 'Muddat', 'Qarz (so\'m)'].map(csvCell).join(',')];
        let sum = 0;
        for (const e of enrs) {
          const d = Math.max(0, numVal(e.debt_amount_som, 0));
          if (d <= 0) continue;
          sum += d;
          const u = uMap.get(strVal(e.student_id));
          lines.push([u?.display_code, stripRoleParentheses(strVal(u?.full_name)), u?.phone, gMap.get(strVal(e.group_id)), strVal(e.paid_until_date).slice(0, 10), d].map(csvCell).join(','));
        }
        lines.push(['', 'JAMI', '', '', '', sum].map(csvCell).join(','));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="blue-qarzdorlar.csv"');
        return res.send('\uFEFF' + lines.join('\n'));
      }
      const [payments, users, groups] = await Promise.all([
        sbOptionalGet('student_tuition_payments?order=paid_at.desc&limit=2000'),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const uMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const gMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));
      const lines = [['Chek', 'Sana', 'Oy', 'ID', "O'quvchi", 'Guruh', 'Usul', 'Holat', "Summa (so'm)"].map(csvCell).join(',')];
      let sum = 0;
      for (const p of payments) {
        const amt = numVal(p.paid_amount_som, 0);
        if (!['cancelled', 'refunded'].includes(strVal(p.payment_status).toLowerCase())) sum += amt;
        const u = uMap.get(strVal(p.student_id));
        lines.push([p.receipt_no, strVal(p.paid_at).slice(0, 10), strVal(p.billing_month).slice(0, 7), u?.display_code, stripRoleParentheses(strVal(u?.full_name)), gMap.get(strVal(p.group_id)), p.payment_method, p.payment_status, amt].map(csvCell).join(','));
      }
      lines.push(['', '', '', '', 'JAMI', '', '', '', sum].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="blue-tolovlar.csv"');
      return res.send('\uFEFF' + lines.join('\n'));
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Eksportda xatolik.' });
    }
  });
}

