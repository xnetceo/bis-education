/**
 * Messenger permission, single-reaction-per-user, and per-user soft-delete helpers.
 * Pure functions so they can be shared across Express fallback routes, fast-path handlers,
 * and automated Node.js unit tests.
 */

export const PRIVILEGED_GROUP_MOD_ROLES = new Set([
  'teacher',
  'main_teacher',
  'support_teacher',
  'admin',
  'director',
  'super_admin',
  'owner',
  'ceo',
]);

export function normalizeRole(role?: string | null): string {
  return String(role || '').trim().toLowerCase();
}

/**
 * Only the original author may edit a message's text or media caption,
 * and voice notes cannot be edited.
 */
export function canEditMessageClient(params: {
  isMine: boolean;
  isVoiceMessage?: boolean;
}): boolean {
  return Boolean(params.isMine && !params.isVoiceMessage);
}

export type DeleteScope = 'me' | 'everyone';

export interface DeletePermissionResult {
  allowed: boolean;
  effectiveScope: DeleteScope;
  canChooseScope: boolean;
  requiresAuditArchive: boolean;
  reason?: string;
}

/**
 * Enforces Telegram-style + EdTech moderation delete permissions:
 * - DM (direct chat):
 *   * Author can choose 'me' or 'everyone' (defaults to requestedScope or 'everyone').
 *   * Non-author can ONLY delete for themselves ('me') — never for everyone.
 * - Group chat:
 *   * Author can choose 'me' or 'everyone'.
 *   * Privileged staff (teacher/main_teacher/support_teacher/admin/director/ceo/owner)
 *     can moderate (delete for 'everyone' or 'me'); deleting someone else's message
 *     requires archiving to `chat_messages_archive`.
 *   * Non-author student/parent can ONLY delete for themselves ('me').
 */
export function resolveMessageDeletePermission(params: {
  isAuthor: boolean;
  isGroupChat: boolean;
  userRole?: string | null;
  requestedScope?: string | null;
}): DeletePermissionResult {
  const role = normalizeRole(params.userRole);
  const isPrivilegedMod = PRIVILEGED_GROUP_MOD_ROLES.has(role);
  const reqScope: DeleteScope =
    String(params.requestedScope || '').trim().toLowerCase() === 'me'
      ? 'me'
      : 'everyone';

  if (params.isAuthor) {
    return {
      allowed: true,
      effectiveScope: reqScope,
      canChooseScope: true,
      requiresAuditArchive: reqScope === 'everyone',
    };
  }

  if (params.isGroupChat && isPrivilegedMod) {
    return {
      allowed: true,
      effectiveScope: reqScope,
      canChooseScope: true,
      requiresAuditArchive: reqScope === 'everyone',
    };
  }

  // Non-author in DM or non-privileged non-author in Group: strictly 'me' only
  return {
    allowed: true,
    effectiveScope: 'me',
    canChooseScope: false,
    requiresAuditArchive: false,
    reason: 'non_author_self_delete_only',
  };
}

export interface ExistingUserReactionRow {
  id: string;
  emoji: string;
}

export interface NextReactionPlan {
  action: 'added' | 'removed' | 'replaced';
  toDeleteIds: string[];
  toInsertEmoji: string | null;
  previousEmoji: string | null;
  added: boolean;
}

/**
 * Enforces strict "1 person = 1 sticker/emoji per message":
 * - Clicking the same emoji again removes it (and cleans up any stray duplicates).
 * - Clicking a different emoji deletes all prior reactions by that user on this message
 *   and inserts the new emoji ('replaced').
 * - Having no prior reaction inserts the emoji ('added').
 */
export function computeNextUserReaction(
  existingRows: ExistingUserReactionRow[],
  targetEmoji: string
): NextReactionPlan {
  const emoji = String(targetEmoji || '').trim();
  const rows = Array.isArray(existingRows) ? existingRows : [];
  const exactMatch = rows.find((r) => String(r.emoji || '').trim() === emoji);

  if (exactMatch) {
    return {
      action: 'removed',
      toDeleteIds: rows.map((r) => String(r.id)).filter(Boolean),
      toInsertEmoji: null,
      previousEmoji: emoji,
      added: false,
    };
  }

  if (rows.length > 0) {
    return {
      action: 'replaced',
      toDeleteIds: rows.map((r) => String(r.id)).filter(Boolean),
      toInsertEmoji: emoji || null,
      previousEmoji: String(rows[0].emoji || '').trim() || null,
      added: Boolean(emoji),
    };
  }

  return {
    action: 'added',
    toDeleteIds: [],
    toInsertEmoji: emoji || null,
    previousEmoji: null,
    added: Boolean(emoji),
  };
}

/**
 * Returns true if a message row should be hidden from the given user because
 * it was globally deleted (`is_deleted`) OR soft-deleted specifically for this user
 * (`deleted_for_user_ids` contains `userId`).
 */
export function isMessageHiddenForUser(
  row: {
    is_deleted?: boolean | null;
    deleted_for_user_ids?: string[] | null;
  } | null | undefined,
  userId?: string | null
): boolean {
  if (!row) return true;
  if (row.is_deleted) return true;
  const uid = String(userId || '').trim().toLowerCase();
  if (!uid) return false;
  const hiddenList = Array.isArray(row.deleted_for_user_ids)
    ? row.deleted_for_user_ids
    : [];
  return hiddenList.some((id) => String(id || '').trim().toLowerCase() === uid);
}

/**
 * Safely extracts existing reaction rows regardless of whether the primary key
 * column is `reaction_id` or `id`, and whether the value column is `reaction_value` or `emoji`.
 */
export function extractExistingReactionRows(rows: unknown): ExistingUserReactionRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row: any) => ({
      id: String(row?.reaction_id || row?.id || '').trim(),
      emoji: String(row?.reaction_value || row?.emoji || '').trim(),
    }))
    .filter((r) => Boolean(r.emoji));
}

/**
 * Detects Postgres unique-constraint 23505 / HTTP 409 conflicts on message_reactions
 * (`uq_reaction_direct` / `uq_reaction_group`) so concurrent inserts can recover idempotently.
 */
export function isDuplicateReactionWriteError(
  status: number,
  errorText: string
): boolean {
  const raw = String(errorText || '').toLowerCase();
  if (status === 409) return true;
  return (
    raw.includes('23505') ||
    raw.includes('duplicate key') ||
    raw.includes('uq_reaction_direct') ||
    raw.includes('uq_reaction_group')
  );
}

const serializedKeyQueues = new Map<string, Promise<unknown>>();

/**
 * Serializes async tasks sharing the same key (e.g., `${userId}:${messageId}`)
 * so rapid double-taps or concurrent reaction toggles cannot race on read-delete-insert.
 */
export async function runSerializedByKey<T>(
  key: string,
  task: () => Promise<T>
): Promise<T> {
  const prev = serializedKeyQueues.get(key) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => undefined).then(() => gate);
  serializedKeyQueues.set(key, chained);

  await prev.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (serializedKeyQueues.get(key) === chained) {
      serializedKeyQueues.delete(key);
    }
  }
}

