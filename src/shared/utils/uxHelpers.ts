export interface ReactionUser {
  id?: string;
  name?: string;
  avatar?: string;
}

export interface GroupedReaction {
  emoji: string;
  kind?: string;
  users: ReactionUser[];
}

/**
 * Infers the payment network label shown on the BIS PAYROLL card from the 16-digit PAN prefix.
 */
export function detectCardNetwork(cardNumber: string | null | undefined): string {
  const digits = String(cardNumber || '').replace(/\D/g, '');
  if (digits.length < 4) return 'PAYROLL';
  if (digits.startsWith('8600') || digits.startsWith('5614')) return 'UZCARD';
  if (digits.startsWith('9860')) return 'HUMO';
  if (digits.startsWith('4')) return 'VISA';
  if (
    digits.startsWith('51') ||
    digits.startsWith('52') ||
    digits.startsWith('53') ||
    digits.startsWith('54') ||
    digits.startsWith('55') ||
    digits.startsWith('22')
  ) {
    return 'MASTERCARD';
  }
  if (digits.startsWith('62')) return 'UNIONPAY';
  return 'PAYROLL';
}

/**
 * Converts backend or network error strings into clean, human-friendly Uzbek UX messages.
 * Never leaks raw database / Supabase / PostgREST error codes to the teacher UI.
 */
export function humanizeApiError(
  rawError: unknown,
  fallback = "Saqlanmadi, qayta urinib ko'ring"
): string {
  const raw = String(rawError || '').trim();
  if (!raw) return fallback;

  const cleaned = raw
    .replace(/^bazaga yozilmadi:\s*/i, '')
    .replace(/^xabar bazaga yozilmadi:\s*/i, '')
    .replace(/^noto'g'ri ma'lumot kiritildi:\s*/i, '')
    .trim();

  const lower = cleaned.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('econnrefused') ||
    lower.includes('err_connection') ||
    lower.includes('load failed')
  ) {
    return "Server bilan aloqa uzildi. Internetni tekshirib qayta urinib ko'ring.";
  }

  if (
    lower.includes('pgrst') ||
    lower.includes('sqlstate') ||
    lower.includes('violates check constraint') ||
    lower.includes('invalid input syntax') ||
    lower.includes('relation "') ||
    lower.includes('column "')
  ) {
    return fallback;
  }

  if (lower === 'internal server error' || lower === 'bad gateway') {
    return "Serverda ichki xatolik yuz berdi. Birozdan so'ng qayta urinib ko'ring.";
  }

  return cleaned || fallback;
}

/**
 * Telegram-style single-reaction-per-user reducer.
 * - Clicking the same emoji toggles it off.
 * - Clicking a different emoji removes the user's previous reaction and replaces it with the new one.
 * - Also supports legacy string[] reaction arrays gracefully by normalizing them.
 */
export function applySingleUserReaction(
  existingReactions: Array<string | GroupedReaction> | null | undefined,
  targetEmoji: string,
  currentUser: ReactionUser
): GroupedReaction[] {
  const emoji = String(targetEmoji || '').trim();
  if (!emoji) return [];

  const userId = String(currentUser?.id || '').trim();
  const userName = String(currentUser?.name || '').trim();

  const isSameUser = (u: ReactionUser): boolean => {
    if (userId && u?.id) return String(u.id) === userId;
    if (userName && u?.name) return String(u.name).toLowerCase() === userName.toLowerCase();
    return false;
  };

  // Normalize any legacy string entries to GroupedReaction objects
  const normalized: GroupedReaction[] = (Array.isArray(existingReactions) ? existingReactions : [])
    .map((item) => {
      if (typeof item === 'string') {
        return {
          emoji: item,
          kind: 'emoji',
          users: [{ id: userId || 'me', name: userName || 'Ustoz', avatar: currentUser?.avatar || '' }],
        };
      }
      return {
        emoji: item.emoji,
        kind: item.kind || 'emoji',
        users: Array.isArray(item.users) ? [...item.users] : [],
      };
    })
    .filter((r) => Boolean(r.emoji));

  const targetBucket = normalized.find((r) => r.emoji === emoji);
  const alreadyHasTarget = Boolean(targetBucket && targetBucket.users.some(isSameUser));

  // Remove current user from ALL existing reaction buckets first (enforces 1 reaction per user per message)
  const stripped: GroupedReaction[] = normalized
    .map((bucket) => ({
      ...bucket,
      users: bucket.users.filter((u) => !isSameUser(u)),
    }))
    .filter((bucket) => bucket.users.length > 0);

  if (alreadyHasTarget) {
    // Same reaction clicked -> toggled off
    return stripped;
  }

  const userObj: ReactionUser = {
    id: userId || 'me',
    name: userName || 'Ustoz',
    avatar: currentUser?.avatar || '',
  };

  const existingAfterStrip = stripped.find((r) => r.emoji === emoji);
  if (existingAfterStrip) {
    existingAfterStrip.users = [...existingAfterStrip.users, userObj];
    return stripped;
  }

  return [...stripped, { emoji, kind: 'emoji', users: [userObj] }];
}
