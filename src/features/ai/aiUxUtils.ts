/**
 * Pure UX helpers for BIS AI live thinking stream, action history formatting,
 * and In-Book Classroom Reader Artifact extraction (Claude Artifacts / Gemini style).
 */

export interface LiveThinkingContext {
  prompt?: string;
  detectedMode?: 'agent' | 'chat';
  detectedIntent?: string;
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
 * Builds accurate, prompt-specific live status lines while Blue AI is thinking.
 * NEVER fabricates unrelated book/unit lookups when the teacher asked a general or non-book question.
 */
export function buildLiveThinkingLines(ctx: LiveThinkingContext = {}): string[] {
  const intent = String(ctx.detectedIntent || '').trim();
  const prompt = String(ctx.prompt || '').trim();
  const book = String(ctx.bookTitle || '').trim();
  const unit = String(ctx.unitLabel || '').trim();
  const group = String(ctx.groupName || '').trim();

  if (ctx.hasImage || intent === 'vision') {
    return [
      'Yuklangan rasm o‘qilmoqda...',
      'Matn va muhim qismlar tahlil qilinmoqda...',
      'Aniq izoh tayyorlanmoqda...',
    ];
  }

  if (intent === 'casual') {
    return ['Javob yozilmoqda...'];
  }

  if (intent === 'navigation') {
    return [
      'Kerakli bo‘lim aniqlanmoqda...',
      'Sahifaga o‘tish bajarilmoqda...',
    ];
  }

  if (intent === 'book') {
    const cleanUnit = unit ? unit.replace(/^unit\s*/i, '') : '';
    const bookStep =
      book && cleanUnit
        ? `${book} (${cleanUnit}-unit) bo‘yicha qidirilmoqda...`
        : book
          ? `${book} darsligi tekshirilmoqda...`
          : 'Darslik va kutubxona bo‘yicha qidirilmoqda...';
    return [
      'So‘ralgan darslik va sahifa aniqlanmoqda...',
      bookStep,
      'Natija va javob tayyorlanmoqda...',
    ];
  }

  if (intent === 'attendance') {
    return [
      group ? `${group} guruhi davomati tekshirilmoqda...` : 'Guruh davomati tekshirilmoqda...',
      'O‘quvchilar holati va sabablari solishtirilmoqda...',
      'Xulosa tayyorlanmoqda...',
    ];
  }

  if (intent === 'chat_ops') {
    return [
      'Chat xabarlari va suhbatlar tekshirilmoqda...',
      'Tegishli o‘quvchi va guruh konteksti aniqlanmoqda...',
      'Harakat va javob tayyorlanmoqda...',
    ];
  }

  if (intent === 'risk_finance') {
    return [
      group ? `${group} bo‘yicha xavf va qarzdorlik tekshirilmoqda...` : 'Guruhlar bo‘yicha xavf va qarzdorlik tekshirilmoqda...',
      'Ustuvor ro‘yxat shakllantirilmoqda...',
      'Amaliy tavsiyalar tayyorlanmoqda...',
    ];
  }

  if (intent === 'homework') {
    return [
      group ? `${group} uchun uyga vazifa loyihalanmoqda...` : 'Uyga vazifa topshiriqlari tuzilmoqda...',
      'Tizimga saqlashga tayyorlanmoqda...',
    ];
  }

  if (intent === 'ceo') {
    return [
      'Murojaat mazmuni tartiblanmoqda...',
      'Rahbariyatga yuborish tayyorlanmoqda...',
    ];
  }

  if (intent === 'schedule_brief') {
    return [
      'Bugungi darslar va faol guruhlar ko‘rib chiqilmoqda...',
      'Qisqa ish rejasi tuzilmoqda...',
    ];
  }

  // Pure conversational / pedagogical question — NEVER pretend to open a unit/book
  if (prompt.length > 0 && ctx.detectedMode === 'chat') {
    return [
      'Savol tahlil qilinmoqda...',
      'Aniq misol va tushunarli javob tuzilmoqda...',
    ];
  }

  // Fallback for explicit general / legacy callers (e.g., in-book reader context)
  const lines: string[] = ['Savol tahlil qilinmoqda...'];
  if (book && unit) {
    const cleanUnit = unit.replace(/^unit\s*/i, '');
    lines.push(`${book} ${cleanUnit}-unit konteksti ko‘rilmoqda...`);
  } else if (group) {
    lines.push(`${group} guruhi konteksti tekshirilmoqda...`);
  }
  lines.push('Aniq va amaliy javob tayyorlanmoqda...');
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
