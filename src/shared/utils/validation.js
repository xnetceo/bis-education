/**
 * Shared validation, name normalization, strict +998 phone formatting,
 * password/ID standards, and proportional monthly coin distribution helpers.
 * Pure functions — zero DOM/browser dependencies so both frontend and Node tests can import directly.
 */

const ROLE_SUFFIX_RE =
  /\s*\((?:o['’`‘]?quv\s+markaz\w*\s+rahbar\w*|direktor|admin\w*|qabulxona|reception|support\s*ustoz|asosiy\s*ustoz|o['’`‘]?qituvchi|ustoz|teacher|student|o['’`‘]?quvchi|rahbar|super\s*admin|manager)\)\s*$/i;

/**
 * Strips trailing parenthetical role suffixes like "(O'quv markaz rahbari)",
 * "(Support Ustoz)", "(Asosiy Ustoz)", "(Direktor)" from display names.
 */
export function stripRoleParentheses(rawName) {
  let clean = String(rawName || '').trim();
  if (!clean) return '';
  // Repeat up to 3 times in case of nested/stacked role suffixes
  for (let i = 0; i < 3; i += 1) {
    const next = clean.replace(ROLE_SUFFIX_RE, '').trim();
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

/**
 * Extracts at most 9 local Uzbek digits after country code 998.
 */
export function extractUzLocalDigits(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('998')) {
    return digits.slice(3, 12);
  }
  return digits.slice(0, 9);
}

/**
 * Formats user typing into strict `+998 XX XXX XX XX` live input value.
 * Always keeps `+998` prefix once user starts typing.
 */
export function formatUzPhoneInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '+' || trimmed === '+9' || trimmed === '+99') {
    return '';
  }
  const local = extractUzLocalDigits(trimmed);
  if (!local) return '+998 ';
  const p1 = local.slice(0, 2);
  const p2 = local.slice(2, 5);
  const p3 = local.slice(5, 7);
  const p4 = local.slice(7, 9);
  return ['+998', p1, p2, p3, p4].filter(Boolean).join(' ');
}

/**
 * Normalizes a valid Uzbekistan phone to strict `+998XXXXXXXXX` (13 chars, 9 digits after +998).
 * Returns '' if invalid.
 */
export function normalizeStrictUzPhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const digits = s.replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('998')) {
    return `+${digits}`;
  }
  if (digits.length === 9) {
    return `+998${digits}`;
  }
  return '';
}

/**
 * Validates that a phone string matches strict Uzbekistan format:
 * must start with +998 (or 998) and contain exactly 9 subscriber digits.
 */
export function isValidStrictUzPhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  const digits = s.replace(/\D+/g, '');
  return digits.length === 12 && digits.startsWith('998');
}

/**
 * Validates password against Blue security standard:
 * - at least 8 characters
 * - at least 1 uppercase letter
 * - at least 1 lowercase letter
 * - at least 1 digit
 */
export function validatePasswordStandard(password) {
  const pwd = String(password || '');
  if (!pwd) return { valid: false, error: 'Parolni kiriting.' };
  if (pwd.length < 8) {
    return { valid: false, error: "Parol kamida 8 ta belgidan iborat bo'lishi kerak." };
  }
  if (!/[A-Z]/.test(pwd)) {
    return { valid: false, error: "Parolda kamida 1 ta katta harf (A-Z) bo'lishi kerak." };
  }
  if (!/[a-z]/.test(pwd)) {
    return { valid: false, error: "Parolda kamida 1 ta kichik harf (a-z) bo'lishi kerak." };
  }
  if (!/\d/.test(pwd)) {
    return { valid: false, error: "Parolda kamida 1 ta raqam (0-9) bo'lishi kerak." };
  }
  return { valid: true, error: '' };
}

/**
 * Validates login ID / display code format (e.g. 202601, SUP-101, STU-0001, DIR-01).
 */
export function validateDisplayCode(code) {
  const c = String(code || '').trim();
  if (!c) return { valid: false, error: 'ID kodni kiriting.' };
  if (c.length < 3 || c.length > 24) {
    return { valid: false, error: "ID kod 3 dan 24 tagacha belgidan iborat bo'lishi kerak." };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(c)) {
    return { valid: false, error: "ID kodda faqat harf, raqam va '-' bo'lishi mumkin." };
  }
  return { valid: true, error: '' };
}

/**
 * Distributes a monthly center coin pool (e.g. 1000 coins) proportionally across teachers
 * according to their active student counts using largest-remainder allocation so the sum
 * equals `totalCoins` exactly (or respects manual overrides first).
 *
 * @param {number} totalCoins
 * @param {Array<{ teacherId: string, studentsCount: number, manualOverrideCoins?: number | null }>} teachers
 * @returns {Array<{ teacherId: string, allocatedCoins: number, sharePct: number, isManualOverride: boolean }>}
 */
export function distributeMonthlyCoins(totalCoins, teachers) {
  const safeTotal = Math.max(0, Math.round(Number(totalCoins) || 0));
  const list = Array.isArray(teachers) ? teachers : [];
  if (list.length === 0) return [];

  // Separate manual overrides from auto-proportional teachers
  let manualSum = 0;
  const autoEntries = [];
  const results = new Map();

  for (const t of list) {
    const tid = String(t.teacherId || t.id || '');
    if (!tid) continue;
    if (
      t.manualOverrideCoins !== undefined &&
      t.manualOverrideCoins !== null &&
      Number.isFinite(Number(t.manualOverrideCoins)) &&
      Number(t.manualOverrideCoins) >= 0
    ) {
      const val = Math.round(Number(t.manualOverrideCoins));
      manualSum += val;
      results.set(tid, {
        teacherId: tid,
        allocatedCoins: val,
        sharePct: safeTotal > 0 ? Math.round((val / safeTotal) * 100) : 0,
        isManualOverride: true,
      });
    } else {
      autoEntries.push({
        teacherId: tid,
        weight: Math.max(0, Number(t.studentsCount) || 0),
      });
    }
  }

  const remainingPool = Math.max(0, safeTotal - manualSum);

  if (autoEntries.length > 0) {
    const totalWeight = autoEntries.reduce((s, e) => s + e.weight, 0);
    // If no teacher has students yet, split evenly across auto teachers
    const effectiveWeights = autoEntries.map((e) => ({
      teacherId: e.teacherId,
      w: totalWeight > 0 ? e.weight : 1,
    }));
    const denom = totalWeight > 0 ? totalWeight : effectiveWeights.length;

    const floors = effectiveWeights.map((e, idx) => {
      const exact = (remainingPool * e.w) / denom;
      const fl = Math.floor(exact);
      return {
        teacherId: e.teacherId,
        floor: fl,
        remainder: exact - fl,
        idx,
      };
    });

    let left = remainingPool - floors.reduce((s, f) => s + f.floor, 0);
    const byRem = [...floors].sort((a, b) => b.remainder - a.remainder || a.idx - b.idx);
    for (let i = 0; i < byRem.length && left > 0; i += 1) {
      byRem[i].floor += 1;
      left -= 1;
    }

    for (const f of floors) {
      results.set(f.teacherId, {
        teacherId: f.teacherId,
        allocatedCoins: f.floor,
        sharePct: safeTotal > 0 ? Math.round((f.floor / safeTotal) * 100) : 0,
        isManualOverride: false,
      });
    }
  }

  return list
    .map((t) => results.get(String(t.teacherId || t.id || '')))
    .filter(Boolean);
}

/**
 * Formats a 16-digit card number cleanly as `8600 1234 5678 9012`.
 */
export function formatCardNumberDisplay(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

/**
 * Formats raw DB CEFR level enums (e.g., `B1_pre_intermediate`) cleanly for UI.
 */
export function formatLevelUz(raw) {
  const s = String(raw || '').trim();
  if (!s) return '—';
  const map = {
    a1_beginner: 'Beginner (A1)',
    beginner: 'Beginner (A1)',
    a2_elementary: 'Elementary (A2)',
    elementary: 'Elementary (A2)',
    b1_pre_intermediate: 'Pre-Intermediate (B1)',
    pre_intermediate: 'Pre-Intermediate (B1)',
    b1_intermediate: 'Intermediate (B1+)',
    b2_intermediate: 'Intermediate (B2)',
    intermediate: 'Intermediate (B1–B2)',
    b2_upper_intermediate: 'Upper-Intermediate (B2)',
    upper_intermediate: 'Upper-Intermediate (B2)',
    c1_advanced: 'Advanced (C1)',
    advanced: 'Advanced (C1)',
    ielts: 'IELTS',
    kids: 'Kids English',
    general: 'General English',
  };
  const key = s.toLowerCase().replace(/[\s-]+/g, '_');
  if (map[key]) return map[key];
  return s
    .replace(/_/g, ' ')
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Normalizes a room string so "101", "101-xona", and "Xona 101" collide accurately.
 */
export function normalizeRoomKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]*xona\b/g, '')
    .replace(/\b(room|xona)[\s_-]*/g, '')
    .replace(/\s+/g, '');
}
