/**
 * Pure utilities for 1-hop R2 direct upload compression, book type taxonomy,
 * strict sequential unit progression/merging, single-source-of-truth unit labels,
 * and race-condition-free latest-request-wins guards.
 */

export type BookTypeKey = 'main_textbook' | 'vocabulary' | 'reading' | 'workbook';

export interface BookTypeOption {
  id: BookTypeKey;
  label: string;
  shortLabel: string;
  badgeTone: 'indigo' | 'emerald' | 'amber' | 'sky';
}

export const BOOK_TYPES: readonly BookTypeOption[] = [
  {
    id: 'main_textbook',
    label: 'Asosiy darslik',
    shortLabel: 'Asosiy',
    badgeTone: 'indigo',
  },
  {
    id: 'vocabulary',
    label: "So'z yodlash",
    shortLabel: "Lug'at",
    badgeTone: 'emerald',
  },
  {
    id: 'reading',
    label: "O'qish",
    shortLabel: "O'qish",
    badgeTone: 'sky',
  },
  {
    id: 'workbook',
    label: "Qo'shimcha mashqlar",
    shortLabel: 'Mashqlar',
    badgeTone: 'amber',
  },
] as const;

export function normalizeBookType(raw: unknown): BookTypeKey {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'vocabulary' || clean === 'vocab' || clean.includes("so'z") || clean.includes('lug')) {
    return 'vocabulary';
  }
  if (clean === 'reading' || clean.includes("o'qish")) {
    return 'reading';
  }
  if (clean === 'workbook' || clean === 'extra' || clean.includes('mashq')) {
    return 'workbook';
  }
  return 'main_textbook';
}

export function getBookTypeOption(raw: unknown): BookTypeOption {
  const key = normalizeBookType(raw);
  return BOOK_TYPES.find((t) => t.id === key) || BOOK_TYPES[0];
}

export function getBookTypeLabel(raw: unknown): string {
  return getBookTypeOption(raw).label;
}

export interface UnifiedUnitProgressLike {
  current_unit?: number | null;
  merged_units?: number[] | null;
  total_units?: number | null;
  book_id?: string | null;
  book_title?: string | null;
}

/**
 * Single Source of Truth formatter for a group's active Unit label.
 * Used identically across HomeScreen, MyLessonsScreen, JournalScreen, and HomeworkScreen.
 */
export function formatUnifiedUnitDisplay(
  progress?: UnifiedUnitProgressLike | null,
  fallbackUnitCode?: string | null
): string {
  const curr = Number(progress?.current_unit);
  if (Number.isFinite(curr) && curr >= 1) {
    const rawMerged = Array.isArray(progress?.merged_units)
      ? Array.from(
          new Set(
            progress!.merged_units
              .map((n) => Math.floor(Number(n)))
              .filter((n) => Number.isFinite(n) && n >= curr)
          )
        ).sort((a, b) => a - b)
      : [];
    // Ensure strictly contiguous sequence starting at curr
    const seq: number[] = [curr];
    for (const n of rawMerged) {
      if (n === seq[seq.length - 1] + 1) {
        seq.push(n);
      }
    }
    if (seq.length > 1) {
      return `Unit ${seq[0]}–${seq[seq.length - 1]}`;
    }
    return `Unit ${curr}`;
  }

  const cleanFallback = String(fallbackUnitCode || '').trim();
  if (cleanFallback) return cleanFallback;
  return 'Unit 1';
}

/**
 * Parses an active unit integer from either unified progress or a fallback unitCode string.
 */
export function resolveUnifiedCurrentUnitNumber(
  progress?: UnifiedUnitProgressLike | null,
  fallbackUnitCode?: string | null
): number {
  const curr = Number(progress?.current_unit);
  if (Number.isFinite(curr) && curr >= 1) return Math.floor(curr);
  const match = String(fallbackUnitCode || '').match(/(\d+)/);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 1) return Math.min(60, Math.floor(parsed));
  }
  return 1;
}

/**
 * Returns the next sequential unit that can be merged into today's lesson,
 * or null if already at the end of the book or max merge span (3 consecutive units).
 * Strictly prevents non-sequential jumps (e.g., Unit 1 -> Unit 9).
 */
export function getNextSequentialMergeCandidate(
  currentUnit: number,
  mergedUnits: number[] | null | undefined,
  totalUnits: number,
  maxSpan = 3
): number | null {
  const base = Math.max(1, Math.floor(Number(currentUnit) || 1));
  const maxU = Math.max(base, Math.floor(Number(totalUnits) || 12));
  const seq: number[] = [base];
  if (Array.isArray(mergedUnits)) {
    const sorted = Array.from(
      new Set(mergedUnits.map((n) => Math.floor(Number(n))).filter((n) => n >= base && n <= maxU))
    ).sort((a, b) => a - b);
    for (const n of sorted) {
      if (n === seq[seq.length - 1] + 1) seq.push(n);
    }
  }
  if (seq.length >= maxSpan) return null;
  const candidate = seq[seq.length - 1] + 1;
  return candidate <= maxU ? candidate : null;
}

/**
 * Computes the next merged_units array when merging the immediately following sequential unit.
 * Rejects any jump to a non-contiguous unit by returning null.
 */
export function computeSequentialMergeUnits(
  currentUnit: number,
  mergedUnits: number[] | null | undefined,
  targetUnitToAdd: number,
  totalUnits: number,
  maxSpan = 3
): number[] | null {
  const candidate = getNextSequentialMergeCandidate(currentUnit, mergedUnits, totalUnits, maxSpan);
  if (candidate === null || Math.floor(Number(targetUnitToAdd)) !== candidate) {
    return null;
  }
  const base = Math.max(1, Math.floor(Number(currentUnit) || 1));
  const seq: number[] = [base];
  if (Array.isArray(mergedUnits)) {
    const sorted = Array.from(
      new Set(mergedUnits.map((n) => Math.floor(Number(n))).filter((n) => n >= base))
    ).sort((a, b) => a - b);
    for (const n of sorted) {
      if (n === seq[seq.length - 1] + 1) seq.push(n);
    }
  }
  seq.push(candidate);
  return seq;
}

/**
 * Monotonic request sequence guard (latest-request-wins).
 * Guarantees out-of-order HTTP responses NEVER overwrite newer UI state.
 */
export interface LatestRequestGuard {
  nextSeq: () => number;
  isLatest: (seq: number) => boolean;
  invalidate: () => void;
  current: () => number;
}

export function createLatestRequestGuard(): LatestRequestGuard {
  let seq = 0;
  return {
    nextSeq: () => {
      seq += 1;
      return seq;
    },
    isLatest: (candidate: number) => candidate === seq,
    invalidate: () => {
      seq += 1;
    },
    current: () => seq,
  };
}

export interface EditableUnitKitRow {
  unit_number: number;
  unit_title: string;
  page_start: number;
  page_end: number;
}

/**
 * Adjusts a book's unit list when a teacher changes the unit count or edits page ranges.
 * Preserves existing titles & page_start..page_end ranges cleanly.
 */
export function buildBookUnitKitsDraft(
  existingKits: Array<{
    unit_number?: number;
    unitNumber?: number;
    unit_title?: string;
    title?: string;
    page_start?: number;
    pageStart?: number;
    page_end?: number;
    pageEnd?: number;
  }>,
  desiredUnitCount: number,
  defaultPagesPerUnit = 8
): EditableUnitKitRow[] {
  const count = Math.max(1, Math.min(60, Math.floor(Number(desiredUnitCount) || 12)));
  const span = Math.max(1, Math.floor(Number(defaultPagesPerUnit) || 8));
  const byNum = new Map<number, EditableUnitKitRow>();
  for (const k of Array.isArray(existingKits) ? existingKits : []) {
    const num = Math.floor(Number(k?.unit_number ?? k?.unitNumber));
    if (!Number.isFinite(num) || num < 1) continue;
    const ps = Math.max(1, Math.floor(Number(k?.page_start ?? k?.pageStart) || (num - 1) * span + 1));
    const pe = Math.max(ps, Math.floor(Number(k?.page_end ?? k?.pageEnd) || ps + span - 1));
    byNum.set(num, {
      unit_number: num,
      unit_title: String(k?.unit_title ?? k?.title ?? `Unit ${num}`).trim() || `Unit ${num}`,
      page_start: ps,
      page_end: pe,
    });
  }

  const out: EditableUnitKitRow[] = [];
  let cursorPage = 1;
  for (let i = 1; i <= count; i++) {
    const found = byNum.get(i);
    if (found) {
      out.push(found);
      cursorPage = found.page_end + 1;
    } else {
      const ps = cursorPage;
      const pe = ps + span - 1;
      out.push({
        unit_number: i,
        unit_title: `Unit ${i}`,
        page_start: ps,
        page_end: pe,
      });
      cursorPage = pe + 1;
    }
  }
  return out;
}

export interface BookTypeMeta extends BookTypeOption {
  color: string;
  bg: string;
  border: string;
}

const TONE_STYLES: Record<BookTypeOption['badgeTone'], { color: string; bg: string; border: string }> = {
  indigo: {
    color: '#6366f1',
    bg: 'rgba(99, 102, 241, 0.12)',
    border: 'rgba(99, 102, 241, 0.32)',
  },
  emerald: {
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.32)',
  },
  sky: {
    color: '#0ea5e9',
    bg: 'rgba(14, 165, 233, 0.12)',
    border: 'rgba(14, 165, 233, 0.32)',
  },
  amber: {
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.32)',
  },
};

export function getBookTypeMeta(raw: unknown): BookTypeMeta {
  const opt = getBookTypeOption(raw);
  const style = TONE_STYLES[opt.badgeTone] || TONE_STYLES.indigo;
  return {
    ...opt,
    ...style,
  };
}

export function parseUnitNumberFromCode(unitCode: unknown): number | null {
  if (typeof unitCode === 'number' && Number.isFinite(unitCode) && unitCode >= 1) {
    return Math.min(60, Math.floor(unitCode));
  }
  const m = String(unitCode || '').match(/(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? Math.min(60, Math.floor(n)) : null;
}

export function computeSequentialMergeState(params: {
  currentUnit: number;
  totalUnits: number;
  mergedUnits?: number[] | null;
  action: 'merge_next' | 'unmerge_next';
}): { currentUnit: number; mergedUnits: number[] } {
  const curr = Math.max(1, Math.floor(Number(params.currentUnit) || 1));
  const total = Math.max(curr, Math.floor(Number(params.totalUnits) || 12));
  if (params.action === 'unmerge_next') {
    return { currentUnit: curr, mergedUnits: [] };
  }
  const next = curr + 1;
  if (next > total) {
    return { currentUnit: curr, mergedUnits: [] };
  }
  return {
    currentUnit: curr,
    mergedUnits: [curr, next],
  };
}

export function computeSequentialUnitStatus(
  unitNum: number,
  currentUnit: number,
  mergedUnits?: number[] | null
): 'completed' | 'active' | 'merged' | 'upcoming' {
  const u = Math.floor(Number(unitNum) || 1);
  const curr = Math.max(1, Math.floor(Number(currentUnit) || 1));
  if (u < curr) return 'completed';
  if (u === curr) return 'active';
  if (Array.isArray(mergedUnits) && mergedUnits.includes(u) && u === curr + 1) {
    return 'merged';
  }
  return 'upcoming';
}

export const normalizeEditableUnitPageRanges = buildBookUnitKitsDraft;

/**
 * Client-side HTML5 Canvas image compression -> WebP (quality 0.78) to prevent storage bloat.
 * Leaves PDFs, DOCX, EPUB, audio, and animated GIF/SVG files completely untouched.
 */
export async function compressImageToWebP(
  file: File,
  optionsOrQuality: { quality?: number; maxDimension?: number } | number = {}
): Promise<{ file: File; compressed: boolean; originalBytes: number; finalBytes: number }> {
  const options =
    typeof optionsOrQuality === 'number'
      ? { quality: optionsOrQuality }
      : optionsOrQuality || {};
  const originalBytes = Number(file?.size) || 0;
  if (
    !file ||
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    typeof File === 'undefined'
  ) {
    return { file, compressed: false, originalBytes, finalBytes: originalBytes };
  }

  const mime = String(file.type || '').toLowerCase();
  const isCompressibleImage =
    mime.startsWith('image/') &&
    mime !== 'image/gif' &&
    mime !== 'image/svg+xml' &&
    mime !== 'image/webp';

  if (!isCompressibleImage || originalBytes < 20 * 1024) {
    return { file, compressed: false, originalBytes, finalBytes: originalBytes };
  }

  const quality = Math.max(0.4, Math.min(0.95, Number(options.quality) || 0.78));
  const maxDim = Math.max(640, Math.min(4096, Number(options.maxDimension) || 2048));

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      let targetW = img.naturalWidth || img.width;
      let targetH = img.naturalHeight || img.height;
      if (targetW <= 0 || targetH <= 0) {
        return { file, compressed: false, originalBytes, finalBytes: originalBytes };
      }

      if (targetW > maxDim || targetH > maxDim) {
        const scale = Math.min(maxDim / targetW, maxDim / targetH);
        targetW = Math.round(targetW * scale);
        targetH = Math.round(targetH * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { file, compressed: false, originalBytes, finalBytes: originalBytes };
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', quality)
      );
      if (!blob || blob.size <= 0 || blob.size >= originalBytes) {
        return { file, compressed: false, originalBytes, finalBytes: originalBytes };
      }

      const webpName = file.name.replace(/\.[^.]+$/, '') + '.webp';
      const compressedFile = new File([blob], webpName, {
        type: 'image/webp',
        lastModified: Date.now(),
      });
      return {
        file: compressedFile,
        compressed: true,
        originalBytes,
        finalBytes: compressedFile.size,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return { file, compressed: false, originalBytes, finalBytes: originalBytes };
  }
}

export function formatBytesCompact(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}
