/**
 * Shared formatting helpers for rendering structured homework & classroom exercises.
 */

const EXERCISE_BADGE_MAP = {
  mcq: {
    label: 'ABCD test',
    cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200',
  },
  fill_blank: {
    label: "Bo'sh joy",
    cls: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200',
  },
  word_bank: {
    label: "So'z banki",
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  },
  error_correction: {
    label: 'Xato tuzatish',
    cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
  },
  matching: {
    label: 'Moslashtirish',
    cls: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200',
  },
  short_answer: {
    label: 'Qisqa javob',
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
  },
  true_false: {
    label: "To'g'ri / Noto'g'ri",
    cls: 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-200',
  },
};

export function getExerciseTypeBadge(rawType) {
  const key = String(rawType || 'mcq')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return (
    EXERCISE_BADGE_MAP[key] || {
      label: 'Mashq',
      cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700/60 dark:text-slate-200',
    }
  );
}

export function stripLeadingOptionPrefix(rawOption) {
  const text = String(rawOption ?? '').trim();
  if (!text) return '';
  return text.replace(/^(?:[A-Ha-h]|[1-8])\s*[).:\-–]\s+/, '').trim();
}

export function formatCitationsList(citations, maxCount = 3) {
  if (!Array.isArray(citations) || citations.length === 0) return '';
  const items = citations
    .map((c) => {
      if (typeof c === 'string') return c.trim();
      if (!c || typeof c !== 'object') return '';
      const title = String(c.bookTitle || c.title || c.label || '').trim();
      const page = c.page || c.pageNumber || c.page_ref || '';
      if (title && page) return `${title} (${page}-bet)`;
      if (title) return title;
      if (page) return `${page}-bet`;
      return '';
    })
    .filter(Boolean);
  if (items.length === 0) return '';
  const unique = Array.from(new Set(items));
  return unique.slice(0, Math.max(1, Number(maxCount) || 3)).join(', ');
}
