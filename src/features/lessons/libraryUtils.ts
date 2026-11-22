export interface ParsedQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  imageUrl?: string;
  formula?: string;
}

/**
 * Parse YouTube links (watch?v=, youtu.be/, shorts/, embed/, live/) into a clean embed URL.
 */
export function getYouTubeEmbedUrl(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  const m = raw.match(
    /(?:youtube\.com\/(?:watch\?.*?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? `https://www.youtube.com/embed/${m[1]}` : '';
}

/**
 * Generate a ready-to-download CSV template for bulk test import (Excel / Sheets compatible).
 */
export function buildTestTemplateCsv(): string {
  const rows = [
    ['Savol', 'A', 'B', 'C', 'D', 'Togri_Javob', 'Formula'],
    ['I ___ to school every day.', 'go', 'goes', 'going', 'went', 'A', ''],
    ['She ___ English for 3 years.', 'study', 'has studied', 'is study', 'studying', 'B', ''],
    ['If x + 5 = 12, what is x?', '5', '6', '7', '8', 'C', 'x = 12 - 5'],
  ];
  return rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === ';' || ch === '\t') && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

/**
 * Parse CSV/TSV/semicolon template text into structured quiz questions.
 * Columns: Savol, A, B, C, D, Togri_Javob (A/B/C/D or 1-4), optional Formula.
 */
export function parseTestTemplateCsv(rawText: string): ParsedQuizQuestion[] {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const questions: ParsedQuizQuestion[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 3) continue;

    // Skip header row
    const firstLower = cols[0].toLowerCase();
    if (i === 0 && (firstLower === 'savol' || firstLower === 'question' || firstLower.includes('savol'))) {
      continue;
    }

    const qText = cols[0].trim();
    const opts = [cols[1] || '', cols[2] || '', cols[3] || '', cols[4] || ''].map((o) => o.trim());
    const filledOpts = opts.filter(Boolean);
    if (!qText || filledOpts.length < 2) continue;

    const ansRaw = String(cols[5] || 'A').trim().toUpperCase();
    let correctIndex = 0;
    if (['A', 'B', 'C', 'D'].includes(ansRaw)) {
      correctIndex = ansRaw.charCodeAt(0) - 65;
    } else if (/^[1-4]$/.test(ansRaw)) {
      correctIndex = Number(ansRaw) - 1;
    }
    if (correctIndex < 0 || correctIndex >= filledOpts.length) {
      correctIndex = 0;
    }

    questions.push({
      question: qText,
      options: opts.slice(0, 4),
      correctIndex,
      formula: cols[6] ? cols[6].trim() : '',
    });
  }
  return questions;
}

/**
 * Pure helper for Instagram-style 1-like-per-user optimistic state toggle.
 */
export function computeLikeToggle(currentLikes: number, currentlyLiked: boolean): {
  likes: number;
  likedByMe: boolean;
} {
  const nextLiked = !currentlyLiked;
  const nextLikes = Math.max(0, (Number(currentLikes) || 0) + (nextLiked ? 1 : -1));
  return { likes: nextLikes, likedByMe: nextLiked };
}

/**
 * Parse PDF/Mock answer key string like "1:A, 2:C, 3:B" or record into normalized map { 0: 'A', 1: 'C', ... }.
 */
export function buildDefaultAnswerKey(count: number): Record<number, string> {
  const safeCount = Math.max(1, Math.min(200, Math.floor(Number(count) || 10)));
  const map: Record<number, string> = {};
  for (let i = 0; i < safeCount; i++) {
    map[i] = 'A';
  }
  return map;
}
