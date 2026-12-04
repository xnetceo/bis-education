/**
 * Shared Exercise Format & Citation Utilities for BIS Education.
 * - Eliminates "A) A)" duplicate option prefixes
 * - Eliminates "Manba: [object Object]" citation bugs
 * - Provides Uzbek labels & styling for all 7+ pedagogy exercise formats
 */

export function stripLeadingOptionPrefix(opt) {
  let clean = String(opt ?? '').trim();
  for (let i = 0; i < 3; i += 1) {
    const next = clean.replace(/^\s*(?:\(?[A-Da-d]\s*[\)\.\:\-]\s*|\d+\s*[\)\.\-]\s*)/, '').trim();
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

export function formatCitationText(citation) {
  if (!citation) return '';
  if (typeof citation === 'string') return citation.trim();
  if (typeof citation === 'object') {
    if (typeof citation.label === 'string' && citation.label.trim()) {
      return citation.label.trim();
    }
    const parts = [];
    if (citation.bookTitle) parts.push(String(citation.bookTitle).trim());
    const uNum = Number(citation.unitNumber ?? citation.unit_number ?? 0);
    if (Number.isFinite(uNum) && uNum >= 1) parts.push(`Unit ${uNum}`);
    const pNum = Number(citation.pageNumber ?? citation.page_number ?? 0);
    if (Number.isFinite(pNum) && pNum >= 1) parts.push(`${pNum}-bet`);
    if (parts.length > 0) return parts.join(', ');
    if (citation.excerpt) return String(citation.excerpt).slice(0, 60).trim();
  }
  return '';
}

export function formatCitationsList(citations = [], maxCount = 3) {
  if (!Array.isArray(citations)) return '';
  const labels = Array.from(
    new Set(citations.map(formatCitationText).filter(Boolean))
  );
  return labels.slice(0, maxCount).join(', ');
}

const EXERCISE_BADGE_MAP = {
  mcq: { label: 'Test (MCQ)', cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' },
  multiple_choice: { label: 'Test (MCQ)', cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' },
  fill_blank: { label: "Bo'sh joyni to'ldirish", cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
  gap_fill: { label: "Bo'sh joyni to'ldirish", cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
  word_bank: { label: "So'zlar banki", cls: 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300' },
  matching: { label: 'Moslashtirish', cls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' },
  sentence_reorder: { label: 'Gap tuzish', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  error_correction: { label: 'Xatoni tuzatish', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
  vocab_audio: { label: 'Audio / Diktant', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
  tfng: { label: 'True / False / NG', cls: 'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300' },
};

export function getExerciseTypeBadge(rawType) {
  const key = String(rawType || 'mcq').toLowerCase().trim();
  return EXERCISE_BADGE_MAP[key] || EXERCISE_BADGE_MAP.mcq;
}
