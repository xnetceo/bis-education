/**
 * Blue Education — Strict Automated Lead Funnel State Machine
 *
 * Prevents users from randomly dragging/moving leads into arbitrary stages!
 * Every transition must follow the real CRM lifecycle (or happen automatically
 * when a call is logged, a trial is booked/attended, or a lead is converted).
 */

export type LeadStage =
  | 'new'
  | 'contacted'
  | 'trial_booked'
  | 'trial_attended'
  | 'payment_pending'
  | 'enrolled'
  | 'lost';

export const ALLOWED_LEAD_TRANSITIONS: Record<LeadStage, ReadonlyArray<LeadStage>> = {
  new: ['contacted', 'lost'],
  contacted: ['trial_booked', 'payment_pending', 'lost'],
  trial_booked: ['trial_attended', 'contacted', 'lost'],
  trial_attended: ['payment_pending', 'trial_booked', 'lost'],
  payment_pending: ['enrolled', 'contacted', 'lost'],
  enrolled: [], // Terminal: enrolled students cannot be dragged back into leads
  lost: ['contacted'], // Re-open only via contacting again
};

export const STAGE_LABELS_UZ: Record<LeadStage, string> = {
  new: 'Yangi lid',
  contacted: "Bog'lanildi",
  trial_booked: 'Sinovga yozildi',
  trial_attended: 'Sinovga keldi',
  payment_pending: "To'lov kutilmoqda",
  enrolled: "O'quvchi bo'ldi",
  lost: 'Otkaz',
};

export function normalizeStageStrict(raw: unknown): LeadStage {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'callback') return 'contacted';
  if (s === 'trial') return 'trial_booked';
  if (
    s === 'new' ||
    s === 'contacted' ||
    s === 'trial_booked' ||
    s === 'trial_attended' ||
    s === 'payment_pending' ||
    s === 'enrolled' ||
    s === 'lost'
  ) {
    return s;
  }
  return 'new';
}

export function validateLeadStageTransition(params: {
  from: unknown;
  to: unknown;
  lostReason?: string;
  viaSystemAction?: boolean;
}): { ok: boolean; error?: string; from: LeadStage; to: LeadStage } {
  const from = normalizeStageStrict(params.from);
  const to = normalizeStageStrict(params.to);

  if (from === to) {
    return { ok: true, from, to };
  }

  if (from === 'enrolled') {
    return {
      ok: false,
      from,
      to,
      error: "Bu lid allaqachon o'quvchi bo'lgan — uni boshqa bosqichga qaytarib bo'lmaydi.",
    };
  }

  if (to === 'lost' && !String(params.lostReason || '').trim()) {
    return {
      ok: false,
      from,
      to,
      error: "Otkaz bosqichiga o'tkazish uchun sababini tanlash majburiy.",
    };
  }

  if (params.viaSystemAction) {
    return { ok: true, from, to };
  }

  const allowed = ALLOWED_LEAD_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    const allowedText = allowed.map((st) => STAGE_LABELS_UZ[st]).join(', ') || 'yo\'q';
    return {
      ok: false,
      from,
      to,
      error: `«${STAGE_LABELS_UZ[from]}» bosqichidan to'g'ridan-to'g'ri «${STAGE_LABELS_UZ[to]}» ga o'tkazib bo'lmaydi. Ruxsat etilgan: ${allowedText}.`,
    };
  }

  return { ok: true, from, to };
}

