/**
 * Pure UX helpers for BIS AI live thinking stream, action history formatting,
 * and In-Book Classroom Reader Artifact extraction (Claude Artifacts / Gemini style).
 */

export interface LiveThinkingContext {
  hasImage?: boolean;
  groupName?: string;
  bookTitle?: string;
  unitLabel?: string;
}

export interface ReaderArtifactContext {
  bookTitle?: string;
  unitLabel?: string;
  page?: number;
}

export type ReaderArtifactKind = 'explanation' | 'examples' | 'game' | 'exercise' | 'plan';

export interface ReaderArtifact {
  id: string;
  title: string;
  subtitle: string;
  kind: ReaderArtifactKind;
  kindLabel: string;
  content: string;
  bookTitle: string;
  unitLabel: string;
  page?: number;
  wordCount: number;
}

export interface ExtractedReaderReply {
  summaryText: string;
  artifact: ReaderArtifact | null;
}

/**
 * Formats thinking elapsed duration into clean Uzbek phrasing:
 * e.g. 14 -> "14 soniya o'yladi", 68 -> "1 daqiqa 8 soniya o'yladi"
 */
export function formatThinkingDurationUz(seconds?: number | null): string {
  const sec = Math.max(1, Math.round(Number(seconds) || 1));
  if (sec < 60) {
    return `${sec} soniya o‘yladi`;
  }
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem === 0) {
    return `${mins} daqiqa o‘yladi`;
  }
  return `${mins} daqiqa ${rem} soniya o‘yladi`;
}

/**
 * Builds clean, context-aware live status lines displayed while BIS AI is working
 * (Gemini / Claude streaming thinking aesthetic — zero fake green checkmarks).
 */
export function buildLiveThinkingLines(ctx: LiveThinkingContext = {}): string[] {
  const lines: string[] = ['O‘ylamoqda...'];
  const book = String(ctx.bookTitle || '').trim();
  const unit = String(ctx.unitLabel || '').trim();
  const group = String(ctx.groupName || '').trim();

  if (ctx.hasImage) {
    lines.push('Yuklangan rasm va matn qismlarini o‘qimoqda...');
  }

  if (book && unit) {
    const cleanUnit = unit.replace(/^unit\s*/i, '');
    lines.push(`${book} ${cleanUnit}-unitini ko‘rmoqda...`);
  } else if (book) {
    lines.push(`${book} darsligini ko‘rmoqda...`);
  } else if (unit) {
    lines.push(`${unit} mavzusini ko‘rmoqda...`);
  }

  if (group) {
    lines.push(`${group} guruhi holatini tekshirmoqda...`);
  } else {
    lines.push('Guruh holatini tekshirmoqda...');
  }

  lines.push('Ustoz xotirasi va dars uslubini hisobga olmoqda...');
  lines.push('Aniq va amaliy javobni tartiblamoqda...');

  return lines;
}

const ARTIFACT_INTENT_RE =
  /\b(tushuntir|misol|o['‘’ʻ`]?yin|mashq|test|savol|taqdimot|slayd|reja|qiziqarli|explain|example|game|quiz|warm[- ]?up|dialogue|dialog|lug['‘’ʻ`]?at|vocabulary|grammar|grammatika|tuzib ber|yozib ber|tayyorla)\b/i;

function detectArtifactKind(prompt: string, reply: string): { kind: ReaderArtifactKind; kindLabel: string } {
  const combined = `${prompt} ${reply.slice(0, 260)}`.toLowerCase();
  if (/\b(o['‘’ʻ`]?yin|game|warm[- ]?up|aktivlik|musobaqa|bingo|kahoot)\b/i.test(combined)) {
    return { kind: 'game', kindLabel: 'Sinf o‘yini' };
  }
  if (/\b(test|quiz|mashq|exercise|topshiriq|savol)\b/i.test(combined)) {
    return { kind: 'exercise', kindLabel: 'Mashq va test' };
  }
  if (/\b(dars rejasi|lesson plan|bosqich|ssenariy)\b/i.test(combined)) {
    return { kind: 'plan', kindLabel: 'Dars materiali' };
  }
  if (/\b(misol|example|gaplar|dialog|dialogue)\b/i.test(combined)) {
    return { kind: 'examples', kindLabel: 'Misollar to‘plami' };
  }
  return { kind: 'explanation', kindLabel: 'Tushuntirish va slayd' };
}

function deriveArtifactTitle(
  prompt: string,
  reply: string,
  ctx: ReaderArtifactContext,
  kindLabel: string
): string {
  // Prefer first markdown heading inside reply if concise
  const headingMatch = reply.match(/^#{1,3}\s+([^\n]{4,72})/m);
  const unitPrefix = ctx.unitLabel
    ? ctx.unitLabel.trim()
    : ctx.page
      ? `${ctx.page}-bet`
      : '';

  if (headingMatch && headingMatch[1]) {
    const cleanHeading = headingMatch[1].replace(/[*_`]/g, '').trim();
    if (unitPrefix && !cleanHeading.toLowerCase().includes(unitPrefix.toLowerCase())) {
      return `${unitPrefix} — ${cleanHeading}`.slice(0, 78);
    }
    return cleanHeading.slice(0, 78);
  }

  // Otherwise derive from prompt or kindLabel
  const cleanPrompt = prompt
    .replace(/^(shu mavzu bo['‘’ʻ`]?yicha|ushbu sahifa bo['‘’ʻ`]?yicha|menga|iltimos)\s+/i, '')
    .replace(/[?!.]+$/, '')
    .trim();

  if (cleanPrompt.length >= 8 && cleanPrompt.length <= 54) {
    const capitalized = cleanPrompt.charAt(0).toUpperCase() + cleanPrompt.slice(1);
    return unitPrefix ? `${unitPrefix} — ${capitalized}` : capitalized;
  }

  return unitPrefix ? `${unitPrefix} — ${kindLabel}` : `${ctx.bookTitle || 'Darslik'} — ${kindLabel}`;
}

export function shouldCreateReaderArtifact(replyText: string, userPrompt = ''): boolean {
  const text = String(replyText || '').trim();
  if (!text) return false;
  if (text.length >= 340) return true;
  const hasStructure =
    /^#{1,3}\s+/m.test(text) ||
    /(?:^|\n)(?:[-*•]|\d+\.)\s+.+(?:\n(?:[-*•]|\d+\.)\s+.+){2,}/m.test(text) ||
    /\|.+\|\n\|[-:| ]+\|/m.test(text);
  if (hasStructure && text.length >= 190) return true;
  if (ARTIFACT_INTENT_RE.test(userPrompt) && text.length >= 210) return true;
  return false;
}

/**
 * Splits a rich in-book AI response into a crisp 1-2 line sidebar summary
 * plus a standalone expandable Artifact Card for side-by-side reading or
 * fullscreen classroom presentation.
 */
export function extractReaderArtifact(
  replyText: string,
  userPrompt = '',
  ctx: ReaderArtifactContext = {}
): ExtractedReaderReply {
  const cleanReply = String(replyText || '').trim();
  if (!shouldCreateReaderArtifact(cleanReply, userPrompt)) {
    return { summaryText: cleanReply, artifact: null };
  }

  const { kind, kindLabel } = detectArtifactKind(userPrompt, cleanReply);
  const title = deriveArtifactTitle(userPrompt, cleanReply, ctx, kindLabel);
  const wordCount = cleanReply.split(/\s+/).filter(Boolean).length;

  // Build concise 1-2 sentence sidebar teaser without dumping the full wall of text
  const paragraphs = cleanReply
    .split(/\n{2,}/)
    .map((p) => p.replace(/^#{1,3}\s+/, '').replace(/[*_`]/g, '').trim())
    .filter((p) => p.length > 24 && !p.startsWith('|'));

  let teaser = paragraphs[0] || '';
  if (teaser.length > 155) {
    const sentenceCut = teaser.slice(0, 155).lastIndexOf('.');
    teaser = sentenceCut > 55 ? teaser.slice(0, sentenceCut + 1) : `${teaser.slice(0, 150).trim()}…`;
  }
  const summaryText =
    teaser ||
    `«${title}» tayyorlandi. O‘quvchilarga ko‘rsatish yoki batafsil ko‘rish uchun pastdagi material kartasini oching.`;

  const subtitleParts = [
    kindLabel,
    ctx.bookTitle ? String(ctx.bookTitle).trim() : '',
    ctx.page ? `${ctx.page}-bet` : '',
  ].filter(Boolean);

  return {
    summaryText,
    artifact: {
      id: `art-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      subtitle: subtitleParts.join(' · '),
      kind,
      kindLabel,
      content: cleanReply,
      bookTitle: String(ctx.bookTitle || 'Darslik').trim(),
      unitLabel: String(ctx.unitLabel || '').trim(),
      page: ctx.page,
      wordCount,
    },
  };
}
