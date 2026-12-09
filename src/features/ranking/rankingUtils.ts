export interface RawLeaderboardTeacher {
  id?: string | number | null;
  user_id?: string | number | null;
  teacher_id?: string | number | null;
  name?: string | null;
  avatar?: string | null;
  rank?: number | null;
  score?: number | string | null;
  retention?: number | string | null;
  avgScore?: number | string | null;
  isMe?: boolean | null;
  [key: string]: unknown;
}

export interface NormalizedLeaderboardTeacher extends RawLeaderboardTeacher {
  dedupeKey: string;
  rank: number;
  score: number;
  retention: number;
  avgScore: number;
  name: string;
  isMe: boolean;
}

/**
 * Clamp any numeric percentage score safely into the [0, 100] range.
 * Prevents impossible values such as 106% or negative percentages from rendering.
 */
export function clampPercent(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const rounded = Math.round(numeric);
  if (rounded < 0) return 0;
  if (rounded > 100) return 100;
  return rounded;
}

function normalizeTeacherName(name: unknown): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function resolveTeacherDedupeKey(row: RawLeaderboardTeacher): string {
  const canonicalId = String(row.user_id ?? row.teacher_id ?? row.id ?? '').trim();
  if (canonicalId) return `id:${canonicalId.toLowerCase()}`;
  const normalizedName = normalizeTeacherName(row.name);
  if (normalizedName) return `name:${normalizedName}`;
  return '';
}

/**
 * Deduplicates teacher leaderboard rows by canonical user_id/teacher_id/id
 * (falling back to normalized name when IDs are absent), clamps all percentage
 * metrics to [0, 100], preserves `isMe` if any duplicate entry belongs to the
 * current user, sorts descending by score, and reassigns clean 1..N ranks.
 */
export function dedupeLeaderboardTeachers(
  rows: unknown,
  currentUserId?: string | number | null
): NormalizedLeaderboardTeacher[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const cleanCurrentId = String(currentUserId ?? '').trim().toLowerCase();
  const byKey = new Map<string, NormalizedLeaderboardTeacher>();
  const nameToKey = new Map<string, string>();

  rows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as RawLeaderboardTeacher;
    const score = clampPercent(item.score);
    const retention = clampPercent(item.retention);
    const avgScore = clampPercent(item.avgScore);
    const cleanName = String(item.name ?? "O'qituvchi").trim() || "O'qituvchi";
    const normName = normalizeTeacherName(cleanName);

    let key = resolveTeacherDedupeKey(item);
    // Also merge duplicates that share the exact same normalized full name
    // when one record has an ID and another duplicate record lacks one (or has an alternate synthetic ID)
    if (normName && nameToKey.has(normName)) {
      key = nameToKey.get(normName)!;
    } else if (!key) {
      key = `row:${idx}`;
    }

    const rowIdLower = String(item.user_id ?? item.teacher_id ?? item.id ?? '')
      .trim()
      .toLowerCase();
    const isMeFlag = Boolean(item.isMe) || (Boolean(cleanCurrentId) && rowIdLower === cleanCurrentId);

    const existing = byKey.get(key);
    if (!existing) {
      const normalized: NormalizedLeaderboardTeacher = {
        ...item,
        dedupeKey: key,
        name: cleanName,
        rank: Number(item.rank) || idx + 1,
        score,
        retention,
        avgScore,
        isMe: isMeFlag,
      };
      byKey.set(key, normalized);
      if (normName) nameToKey.set(normName, key);
      return;
    }

    // Merge duplicate: keep the stronger/richer record while preserving isMe and avatar
    const keepIncoming = score > existing.score || (score === existing.score && isMeFlag && !existing.isMe);
    const merged: NormalizedLeaderboardTeacher = keepIncoming
      ? {
          ...existing,
          ...item,
          dedupeKey: key,
          name: cleanName || existing.name,
          avatar: item.avatar || existing.avatar || '',
          score,
          retention: Math.max(retention, existing.retention),
          avgScore: Math.max(avgScore, existing.avgScore),
          isMe: existing.isMe || isMeFlag,
          rank: Math.min(Number(item.rank) || 999, existing.rank),
        }
      : {
          ...existing,
          avatar: existing.avatar || item.avatar || '',
          retention: Math.max(existing.retention, retention),
          avgScore: Math.max(existing.avgScore, avgScore),
          isMe: existing.isMe || isMeFlag,
        };

    byKey.set(key, merged);
  });

  const sorted = Array.from(byKey.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.retention !== a.retention) return b.retention - a.retention;
    if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
    return a.name.localeCompare(b.name);
  });

  return sorted.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}
