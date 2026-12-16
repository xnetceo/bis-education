import { callNvidiaChat, sanitizeUzbekAiReply } from './nvidiaClient.ts';
import { sbOptionalGet } from './supabaseFallbackHelpers.ts';

export type WhiteboardStepAction =
  | 'write_title'
  | 'write_formula'
  | 'cross_out_mistake'
  | 'draw_arrow'
  | 'highlight_yellow'
  | 'write_example';

export type WhiteboardColor = 'blue' | 'red' | 'green' | 'amber';

export interface WhiteboardStep {
  id: string;
  action: WhiteboardStepAction;
  color: WhiteboardColor;
  text: string;
  label?: string;
  correction?: string;
  from?: string;
  to?: string;
}

export interface WhiteboardQuickCheck {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface WhiteboardExplanation {
  boardTitle: string;
  speechText: string;
  steps: WhiteboardStep[];
  quickCheck: WhiteboardQuickCheck;
}

export interface WhiteboardHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface WhiteboardExplainRequest {
  question: string;
  bookId?: string;
  unitNumber?: number;
  topic?: string;
  level?: string;
  history?: WhiteboardHistoryTurn[];
}

export interface UnitVocabItem {
  word: string;
  translationUz?: string;
  ipa?: string;
  example?: string;
}

export interface UnitGroundingContext {
  bookId: string;
  unitNumber: number | null;
  unitTitle: string;
  summaryUz: string;
  vocabList: UnitVocabItem[];
  chunksText: string;
  pageRange: string;
  hasGrounding: boolean;
}

export interface WhiteboardExplainResult extends WhiteboardExplanation {
  grounded: boolean;
  unitTitle?: string;
  pageRange?: string;
  source: 'ai' | 'fallback';
}

const VALID_ACTIONS = new Set<WhiteboardStepAction>([
  'write_title',
  'write_formula',
  'cross_out_mistake',
  'draw_arrow',
  'highlight_yellow',
  'write_example',
]);

const VALID_COLORS = new Set<WhiteboardColor>(['blue', 'red', 'green', 'amber']);

function cleanText(val: unknown, maxLen = 600): string {
  const s = String(val ?? '').replace(/\s+/g, ' ').trim();
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function cleanUzbekText(val: unknown, maxLen = 1200): string {
  const raw = String(val ?? '').trim();
  if (!raw) return '';
  const sanitized = sanitizeUzbekAiReply(raw);
  return sanitized.length > maxLen ? sanitized.slice(0, maxLen).trim() : sanitized;
}

/**
 * Extracts unmodified raw text from `callNvidiaChat` response (preserving backticks/JSON structure
 * before `sanitizeUzbekAiReply` converts backticks to apostrophes).
 */
export function extractRawLlmText(
  resp: { text?: string; message?: any } | null | undefined
): string {
  if (!resp) return '';
  const msgContent = resp.message?.content;
  if (Array.isArray(msgContent)) {
    const joined = msgContent
      .map((part: any) => (typeof part === 'string' ? part : String(part?.text || '')))
      .join('');
    if (joined.trim()) return joined.trim();
  } else if (typeof msgContent === 'string' && msgContent.trim()) {
    return msgContent.trim();
  }
  return String(resp.text || '').trim();
}

/**
 * Deterministically extracts and repairs the first valid top-level JSON object from messy LLM text
 * (handles <think> blocks, markdown fences, sanitized ''' fences, leading prose, trailing commas).
 */
export function extractJsonObject(raw: string): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;

  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<o['’`]?ylash>[\s\S]*?<\/o['’`]?ylash>/gi, '')
    .trim();

  // Strip fenced blocks (```json ... ``` or sanitized '''json ... ''')
  const fenceMatch = cleaned.match(/(?:```|''')(?:json)?\s*([\s\S]*?)(?:```|''')/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const candidates: string[] = [];
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    candidates.push(cleaned);
  }

  // Balanced brace scan that respects JSON string literals
  let start = -1;
  let depth = 0;
  let inString = false;
  let escapeNext = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        candidates.push(cleaned.slice(start, i + 1));
        start = -1;
      }
    }
  }

  // If truncated before final closing brace, attempt light auto-close on the open slice
  if (start !== -1 && depth > 0 && depth <= 4) {
    candidates.push(cleaned.slice(start) + '}'.repeat(depth));
  }

  for (const cand of candidates) {
    const repaired = cand
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
    try {
      const parsed = JSON.parse(repaired);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, any>;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function defaultColorForAction(action: WhiteboardStepAction): WhiteboardColor {
  switch (action) {
    case 'cross_out_mistake':
      return 'red';
    case 'draw_arrow':
    case 'write_example':
      return 'green';
    case 'highlight_yellow':
      return 'amber';
    case 'write_title':
    case 'write_formula':
    default:
      return 'blue';
  }
}

export function normalizeWhiteboardSteps(rawSteps: unknown): WhiteboardStep[] {
  if (!Array.isArray(rawSteps)) return [];
  const normalized: WhiteboardStep[] = [];

  for (let i = 0; i < rawSteps.length && normalized.length < 10; i++) {
    const item = rawSteps[i];
    if (!item || typeof item !== 'object') continue;
    const rawAction = String((item as any).action || '')
      .trim()
      .toLowerCase() as WhiteboardStepAction;
    const action: WhiteboardStepAction = VALID_ACTIONS.has(rawAction)
      ? rawAction
      : i === 0
      ? 'write_title'
      : 'write_example';

    const rawColor = String((item as any).color || '')
      .trim()
      .toLowerCase() as WhiteboardColor;
    const color: WhiteboardColor = VALID_COLORS.has(rawColor)
      ? rawColor
      : defaultColorForAction(action);

    const text = cleanText((item as any).text || (item as any).content || '', 240);
    if (!text) continue;

    const step: WhiteboardStep = {
      id: cleanText((item as any).id, 24) || `s${normalized.length + 1}`,
      action,
      color,
      text,
    };

    const label = cleanText((item as any).label, 80);
    if (label) step.label = label;

    const correction = cleanText((item as any).correction, 240);
    if (correction) step.correction = correction;

    const from = cleanText((item as any).from, 80);
    if (from) step.from = from;

    const to = cleanText((item as any).to, 80);
    if (to) step.to = to;

    normalized.push(step);
  }

  return normalized;
}

export function normalizeQuickCheck(raw: unknown): WhiteboardQuickCheck | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, any>;
  const question = cleanUzbekText(obj.question, 260);
  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const options = rawOptions
    .map((o) => cleanText(o, 120))
    .filter(Boolean)
    .slice(0, 4);

  if (!question || options.length < 2) return null;

  const rawIdx = Number(obj.correctIndex);
  const correctIndex =
    Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;

  const explanation =
    cleanUzbekText(obj.explanation, 320) ||
    `To'g'ri javob: "${options[correctIndex]}". Qoidaga ko'ra aynan shu shakl mos keladi.`;

  return {
    question,
    options,
    correctIndex,
    explanation,
  };
}

export function parseWhiteboardResponse(rawText: string): WhiteboardExplanation | null {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return null;

  const boardTitle = cleanUzbekText(parsed.boardTitle || parsed.title, 140);
  const speechText = cleanUzbekText(parsed.speechText || parsed.explanation, 1500);
  const steps = normalizeWhiteboardSteps(parsed.steps);
  const quickCheck = normalizeQuickCheck(parsed.quickCheck);

  if (!boardTitle || !speechText || steps.length < 2) {
    return null;
  }

  const finalQuickCheck: WhiteboardQuickCheck = quickCheck || {
    question: `${boardTitle} bo'yicha qaysi gap to'g'ri tuzilgan?`,
    options: [
      steps.find((s) => s.action === 'write_example')?.text || 'She studies English every day.',
      steps.find((s) => s.action === 'cross_out_mistake')?.text || 'She study English every day.',
      'She studying English every day.',
    ],
    correctIndex: 0,
    explanation: `Asosiy formulaga muvofiq 1-variant to'g'ri tuzilgan.`,
  };

  return {
    boardTitle,
    speechText,
    steps,
    quickCheck: finalQuickCheck,
  };
}

function parseFrozenVocab(raw: unknown): UnitVocabItem[] {
  let arr: any[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  const result: UnitVocabItem[] = [];
  for (const item of arr) {
    if (result.length >= 24) break;
    if (typeof item === 'string' && item.trim()) {
      result.push({ word: item.trim().slice(0, 80) });
    } else if (item && typeof item === 'object') {
      const word = cleanText((item as any).word || (item as any).term || (item as any).en, 80);
      if (!word) continue;
      result.push({
        word,
        translationUz: cleanText(
          (item as any).translationUz || (item as any).translation_uz || (item as any).uz || (item as any).meaning,
          120
        ) || undefined,
        ipa: cleanText((item as any).ipa || (item as any).pronunciation, 60) || undefined,
        example: cleanText((item as any).example || (item as any).sentence, 200) || undefined,
      });
    }
  }
  return result;
}

/**
 * Loads exact unit kit and textbook chunks strictly via `sbOptionalGet` (sbRest).
 * 100% compatible with self-hosted PostgreSQL fallback without direct REST endpoint calls.
 */
export async function loadUnitGroundingContext(params: {
  bookId?: string;
  unitNumber?: number;
  topic?: string;
  studentId?: string;
}): Promise<UnitGroundingContext> {
  let bookId = cleanText(params.bookId, 80);
  let unitNumber: number | null =
    Number.isInteger(params.unitNumber) && (params.unitNumber as number) > 0 && (params.unitNumber as number) <= 60
      ? (params.unitNumber as number)
      : null;

  // If bookId is omitted but studentId is provided, try resolving student's active group book via sbRest
  if (!bookId && params.studentId) {
    const enrollRows = await sbOptionalGet(
      `group_enrollments?student_id=eq.${encodeURIComponent(params.studentId)}&select=group_id&limit=1`
    );
    const groupId = cleanText(enrollRows[0]?.group_id, 80);
    if (groupId) {
      const grpRows = await sbOptionalGet(
        `groups?id=eq.${encodeURIComponent(groupId)}&select=book_id,current_book_id,current_unit&limit=1`
      );
      const grp = grpRows[0];
      if (grp) {
        bookId = cleanText(grp.book_id || grp.current_book_id, 80);
        if (!unitNumber && Number.isInteger(Number(grp.current_unit)) && Number(grp.current_unit) > 0) {
          unitNumber = Number(grp.current_unit);
        }
      }
    }
  }

  if (!bookId) {
    return {
      bookId: '',
      unitNumber,
      unitTitle: '',
      summaryUz: '',
      vocabList: [],
      chunksText: '',
      pageRange: '',
      hasGrounding: false,
    };
  }

  const kitQuery = unitNumber
    ? `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=unit_number,unit_title,page_start,page_end,summary_uz,frozen_homework_json,frozen_vocab_json&limit=1`
    : `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&select=unit_number,unit_title,page_start,page_end,summary_uz,frozen_homework_json,frozen_vocab_json&order=unit_number.asc&limit=1`;

  const kitRows = await sbOptionalGet(kitQuery);
  const kit = kitRows[0] || null;
  if (kit && !unitNumber && Number.isInteger(Number(kit.unit_number))) {
    unitNumber = Number(kit.unit_number);
  }

  const unitTitle = cleanText(kit?.unit_title, 180);
  const summaryUz = cleanText(kit?.summary_uz, 900);
  const vocabList = parseFrozenVocab(kit?.frozen_vocab_json);
  const pageStart = Number(kit?.page_start) || 0;
  const pageEnd = Number(kit?.page_end) || 0;
  const pageRange = pageStart > 0 && pageEnd >= pageStart ? `${pageStart}-${pageEnd}` : '';

  let chunkRows: any[] = [];
  if (unitNumber) {
    chunkRows = await sbOptionalGet(
      `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=unit_number,page_number,content&order=page_number.asc&limit=8`
    );
  }
  if (chunkRows.length === 0 && pageStart > 0 && pageEnd >= pageStart) {
    chunkRows = await sbOptionalGet(
      `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&page_number=gte.${pageStart}&page_number=lte.${pageEnd}&select=unit_number,page_number,content&order=page_number.asc&limit=8`
    );
  }
  if (chunkRows.length === 0) {
    chunkRows = await sbOptionalGet(
      `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&select=unit_number,page_number,content&order=page_number.asc&limit=5`
    );
  }

  const chunksText = chunkRows
    .map((c) => {
      const page = Number(c?.page_number) || 0;
      const body = cleanText(c?.content, 520);
      if (!body) return '';
      return page > 0 ? `[${page}-bet] ${body}` : body;
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 2600);

  return {
    bookId,
    unitNumber,
    unitTitle,
    summaryUz,
    vocabList,
    chunksText,
    pageRange,
    hasGrounding: Boolean(unitTitle || summaryUz || vocabList.length > 0 || chunksText),
  };
}

interface GrammarTemplate {
  pattern: RegExp;
  data: WhiteboardExplanation;
}

const GRAMMAR_TEMPLATES: GrammarTemplate[] = [
  {
    pattern: /\b(present\s+simple|do\s*\/?\s*does|3-?shaxs|s\/es|har\s+kuni)\b/i,
    data: {
      boardTitle: 'Present Simple — Do / Does va -s/-es qoidasi',
      speechText:
        "Keling, Present Simple zamonini doskada aniq ko'rib chiqamiz. Bu zamon doimiy odatlar va umumiy haqiqatlar uchun ishlatiladi. Eng muhim nuqta: He, She, It bilan fe'l oxiriga -s yoki -es qo'shiladi, savol va inkorda esa Does yordamga keladi va asosiy fe'ldan -s tushib qoladi.",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'Present Simple Formula' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'He / She / It + Verb + s / es',
          label: 'Darak gap (3-shaxs)',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'She go to school every day.',
          correction: 'She goes to school every day.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'Does she',
          to: 'go (s-siz)',
          text: "Does ishlatilganda asosiy fe'ldan -s/-es olib tashlanadi",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Signal so‘zlar: always, usually, often, every day',
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'Does Ali work in Tashkent? — Yes, he works there.',
        },
      ],
      quickCheck: {
        question: "To'g'ri variantni tanlang: He ___ (work) in Tashkent.",
        options: ['work', 'works', 'working'],
        correctIndex: 1,
        explanation: "He — 3-shaxs birlik, shuning uchun Present Simple darak gapda fe'lga -s qo'shiladi.",
      },
    },
  },
  {
    pattern: /\b(past\s+simple|did|o['’`]?tgan\s+zamon|ved|irregular)\b/i,
    data: {
      boardTitle: "Past Simple — O'tgan oddiy zamon",
      speechText:
        "Past Simple o'tmishda aniq bir vaqtda tugagan ish-harakatlarni ifodalaydi. Darak gapda to'g'ri fe'llarga -ed qo'shiladi, noto'g'ri fe'llarning esa 2-shakli (V2) olinadi. Savol va inkorda Did ishlatiladi, Did kelgach fe'l 1-shaklga (V1) qaytadi.",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'Past Simple — V2 va Did' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'Subject + V2 (yoki V-ed) | Did + Subject + V1?',
          label: 'Asosiy qoida',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'Did you went to the cinema yesterday?',
          correction: 'Did you go to the cinema yesterday?',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'Did',
          to: 'go (V1)',
          text: "Did o'tgan zamonni o'ziga oladi, asosiy fe'l V1 da qoladi",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Signal so‘zlar: yesterday, last week, two days ago, in 2022',
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'We visited Samarkand last summer and took many photos.',
        },
      ],
      quickCheck: {
        question: "To'g'risini tanlang: She didn't ___ the email yesterday.",
        options: ['sent', 'send', 'sends'],
        correctIndex: 1,
        explanation: "Didn't dan keyin fe'l doim 1-shaklda (V1 — send) keladi.",
      },
    },
  },
  {
    pattern: /\b(present\s+continuous|progressive|hozirgi\s+davomli|ing|am\s+is\s+are)\b/i,
    data: {
      boardTitle: 'Present Continuous — Ayni damdagi harakat',
      speechText:
        "Present Continuous hozir, aynan gapirayotgan paytimizda davom etayotgan harakatlarni bildiradi. Bunda to be (am, is, are) yordamchi fe'lini unutmaslik juda muhim — faqat V-ing o'zi gap bo'la olmaydi.",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'Present Continuous Formula' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'Subject + am / is / are + Verb-ing',
          label: 'Asosiy formula',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'They playing football right now.',
          correction: 'They are playing football right now.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'They',
          to: 'are + playing',
          text: "To be (am/is/are) har doim -ing dan oldin turishi shart",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Signal so‘zlar: now, right now, at the moment, Look!',
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'Listen! The teacher is explaining a new grammar rule.',
        },
      ],
      quickCheck: {
        question: "Bo'sh joyni to'ldiring: Look! It ___ outside.",
        options: ['rains', 'is raining', 'raining'],
        correctIndex: 1,
        explanation: "'Look!' ayni damdagi jarayonni ko'rsatadi: is + raining.",
      },
    },
  },
  {
    pattern: /\b(present\s+perfect|have\s*\/?\s*has|already|yet|since|for|ever|never)\b/i,
    data: {
      boardTitle: 'Present Perfect — Natija va hayotiy tajriba',
      speechText:
        "Present Perfect o'tmishda sodir bo'lgan, lekin natijasi hozir sezilib turgan ish-harakatlar yoki hayotiy tajribalar uchun qo'llanadi. Aniq o'tgan vaqt (yesterday) aytilmaydi, muhimi — natija!",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'Present Perfect — Have / Has + V3' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'I/You/We/They + have + V3 | He/She/It + has + V3',
          label: 'Asosiy formula',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'I have seen him yesterday.',
          correction: 'I saw him yesterday. / I have already seen him.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'Has',
          to: 'finished (V3)',
          text: "Have/Has dan keyin doim fe'lning 3-shakli (V3) keladi",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Signal so‘zlar: already, just, yet, ever, never, since, for',
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'Malika has already completed her homework.',
        },
      ],
      quickCheck: {
        question: "To'g'ri variantni tanlang: Have you ever ___ to Bukhara?",
        options: ['be', 'been', 'was'],
        correctIndex: 1,
        explanation: "Present Perfect savolida 'be' fe'lining 3-shakli — 'been' ishlatiladi.",
      },
    },
  },
  {
    pattern: /\b(conditional|if\s+clause|shart\s+gap|would|first\s+conditional|second\s+conditional)\b/i,
    data: {
      boardTitle: 'Conditionals — If shart gaplari (1- va 2-tur)',
      speechText:
        "If shart gaplarida eng ko'p uchraydigan xato — If bo'lagida will ishlatib yuborish. 1-tur (real kelajak) da If + Present Simple, natijada will + V1 ishlatiladi. 2-tur (xayoliy holat) da esa If + Past Simple, natijada would + V1 qo'llanadi.",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'First & Second Conditionals' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: '1st: If + Present Simple, will + V1 | 2nd: If + Past Simple, would + V1',
          label: 'Ikkita asosiy shakl',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'If it will rain tomorrow, we will stay home.',
          correction: 'If it rains tomorrow, we will stay home.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'If + rains',
          to: 'will stay',
          text: "If qismida will emas, Present Simple ishlatiladi",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: "Esda tuting: 'If I were you, I would...' — maslahat berishning eng tabiiy shakli",
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'If you study consistently, you will reach Band 7.5.',
        },
      ],
      quickCheck: {
        question: "Gapni to'ldiring: If she ___ harder, she will pass the exam.",
        options: ['will study', 'studies', 'studied'],
        correctIndex: 1,
        explanation: "1-tur shart gapida If qismida Present Simple (studies) ishlatiladi.",
      },
    },
  },
  {
    pattern: /\b(passive|majhul|by\s+someone|be\s*\+\s*v3)\b/i,
    data: {
      boardTitle: 'Passive Voice — Majhul nisbat (be + V3)',
      speechText:
        "Passive Voice da ishni kim bajargani emas, balki nima bajarilgani muhim bo'ladi. Formula juda sodda: kerakli zamondagi 'to be' fe'li va asosiy fe'lning 3-shakli (V3).",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'Passive Voice Formula' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'Object + be (am/is/are/was/were/will be) + V3',
          label: 'Universal formula',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'This book wrote in 1995.',
          correction: 'This book was written in 1995.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'was (o‘tgan zamon)',
          to: 'written (V3)',
          text: "Kitob o'zi yozmaydi — u yozilgan (was written)",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: "Bajaruvchini aytish kerak bo'lsa gap oxiriga 'by ...' qo'shiladi",
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'English is spoken in many countries around the world.',
        },
      ],
      quickCheck: {
        question: "To'g'ri shaklni tanlang: The homework ___ by the teacher every Friday.",
        options: ['checks', 'is checked', 'checked'],
        correctIndex: 1,
        explanation: "Vazifa ustoz tomonidan tekshiriladi — Present Simple Passive: is checked.",
      },
    },
  },
  {
    pattern: /\b(article|artikl|a\s*\/?\s*an|the\b)\b/i,
    data: {
      boardTitle: 'Articles — A / An / The qoidasi',
      speechText:
        "Artikllar ingliz tilida otning aniq yoki noaniq ekanini ko'rsatadi. Birinchi marta tilga olingan sanaladigan birlik ot bilan a/an, suhbatdoshga allaqachon ma'lum yoki yagona narsa bilan esa the ishlatiladi.",
      steps: [
        { id: 's1', action: 'write_title', color: 'blue', text: 'A / An vs The' },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'a + undosh tovush | an + unli tovush | the + aniq/yagona ot',
          label: 'Tovushga qarang, harfga emas',
        },
        {
          id: 's3',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'He waited for a hour at an university.',
          correction: 'He waited for an hour at a university.',
        },
        {
          id: 's4',
          action: 'draw_arrow',
          color: 'green',
          from: 'hour (/aʊər/)',
          to: 'an hour',
          text: "H harfi o'qilmaydi, unli tovush bilan boshlangani uchun 'an' olinadi",
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Yagona obyektlar bilan doim THE: the sun, the internet, the moon',
        },
        {
          id: 's6',
          action: 'write_example',
          color: 'green',
          text: 'I bought a new book yesterday. The book is very useful.',
        },
      ],
      quickCheck: {
        question: "To'g'ri artiklni tanlang: She is ___ honest student.",
        options: ['a', 'an', 'the'],
        correctIndex: 1,
        explanation: "'Honest' so'zida 'h' o'qilmaydi (/ˈɒnɪst/), unli tovush oldidan 'an' qo'yiladi.",
      },
    },
  },
];

export function buildFallbackWhiteboard(
  params: WhiteboardExplainRequest,
  grounding?: UnitGroundingContext
): WhiteboardExplanation {
  const directQuery = `${params.topic || ''} ${params.question || ''}`.trim();
  for (const tpl of GRAMMAR_TEMPLATES) {
    if (tpl.pattern.test(directQuery)) {
      if (grounding?.hasGrounding && grounding.unitTitle) {
        return {
          ...tpl.data,
          boardTitle: `${grounding.unitTitle}: ${tpl.data.boardTitle}`,
        };
      }
      return tpl.data;
    }
  }

  const unitQuery = `${grounding?.unitTitle || ''}`.trim();
  if (unitQuery) {
    for (const tpl of GRAMMAR_TEMPLATES) {
      if (tpl.pattern.test(unitQuery)) {
        return {
          ...tpl.data,
          boardTitle: `${grounding!.unitTitle}: ${tpl.data.boardTitle}`,
        };
      }
    }
  }

  const focusLabel =
    cleanUzbekText(params.topic, 80) ||
    cleanUzbekText(grounding?.unitTitle, 80) ||
    cleanUzbekText(params.question, 70) ||
    "Ingliz tili mavzusi";

  const unitSummary = grounding?.summaryUz
    ? grounding.summaryUz.slice(0, 220)
    : `"${focusLabel}" mavzusini tushunish uchun avval asosiy strukturani, keyin keng tarqalgan xatoni va jonli misolni bosqichma-bosqich ko'rib chiqamiz.`;

  const sampleVocab = grounding?.vocabList?.[0];
  const exampleSentence =
    sampleVocab?.example ||
    'I practice English every day to speak confidently.';

  return {
    boardTitle: `${focusLabel} — Doska tahlili`,
    speechText: `Keling, "${focusLabel}" mavzusini doskada tartib bilan ko'rib chiqamiz. ${unitSummary} Avval qoidaning qisqa shaklini yodlab oling, so'ng misolda qo'llab ko'ring.`,
    steps: [
      { id: 's1', action: 'write_title', color: 'blue', text: focusLabel },
      {
        id: 's2',
        action: 'write_formula',
        color: 'blue',
        text: 'Subject + Verb + Object + Time / Place',
        label: 'Inglizcha gap tartibi',
      },
      {
        id: 's3',
        action: 'cross_out_mistake',
        color: 'red',
        text: 'I every day English study.',
        correction: 'I study English every day.',
      },
      {
        id: 's4',
        action: 'draw_arrow',
        color: 'green',
        from: 'Subject + Verb',
        to: 'Object',
        text: "Ingliz tilida ega va fe'l yonma-yon turadi, vaqt ko'pincha gap oxiriga o'tadi",
      },
      {
        id: 's5',
        action: 'highlight_yellow',
        color: 'amber',
        text: sampleVocab
          ? `Unit tayanch so'zi: ${sampleVocab.word}${sampleVocab.translationUz ? ` — ${sampleVocab.translationUz}` : ''}`
          : "Qoida eslatmasi: Har bir yangi qoidani kamida 2 ta o'zingiz tuzgan gapda ishlating",
      },
      {
        id: 's6',
        action: 'write_example',
        color: 'green',
        text: exampleSentence,
      },
    ],
    quickCheck: {
      question: "Qaysi inglizcha gap so'z tartibi bo'yicha to'g'ri tuzilgan?",
      options: [
        'I study English every day.',
        'I every day study English.',
        'English I study every day.',
      ],
      correctIndex: 0,
      explanation: "Ingliz tilida asosiy tartib: Ega (I) + Fe'l (study) + To'ldiruvchi (English) + Vaqt (every day).",
    },
  };
}

export async function generateWhiteboardExplanation(
  params: WhiteboardExplainRequest & { studentId?: string },
  deps: {
    callChat?: typeof callNvidiaChat;
    loadGrounding?: typeof loadUnitGroundingContext;
  } = {}
): Promise<WhiteboardExplainResult> {
  const callChat = deps.callChat || callNvidiaChat;
  const loadGrounding = deps.loadGrounding || loadUnitGroundingContext;

  const question = cleanText(params.question, 900);
  const topic = cleanText(params.topic, 160);
  const level = cleanText(params.level, 40) || 'A2-B1';

  let grounding: UnitGroundingContext = {
    bookId: '',
    unitNumber: null,
    unitTitle: '',
    summaryUz: '',
    vocabList: [],
    chunksText: '',
    pageRange: '',
    hasGrounding: false,
  };

  try {
    grounding = await loadGrounding({
      bookId: params.bookId,
      unitNumber: params.unitNumber,
      topic,
      studentId: params.studentId,
    });
  } catch {
    // Non-blocking: continue without grounding if DB unavailable
  }

  const groundingBlock = grounding.hasGrounding
    ? [
        '<UNIT_TEXTBOOK_CONTEXT>',
        grounding.unitNumber ? `Unit: ${grounding.unitNumber}` : '',
        grounding.unitTitle ? `Unit Title: ${grounding.unitTitle}` : '',
        grounding.pageRange ? `Pages: ${grounding.pageRange}` : '',
        grounding.summaryUz ? `Unit Summary: ${grounding.summaryUz}` : '',
        grounding.vocabList.length > 0
          ? `Key Vocabulary: ${grounding.vocabList
              .slice(0, 12)
              .map((v) => `${v.word}${v.translationUz ? ` (${v.translationUz})` : ''}`)
              .join(', ')}`
          : '',
        grounding.chunksText ? `Textbook Excerpts:\n${grounding.chunksText}` : '',
        '</UNIT_TEXTBOOK_CONTEXT>',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const systemPrompt = [
    'You are an expert English teacher in Uzbekistan explaining a concept visually on a digital classroom whiteboard.',
    'Explain clearly in natural literary Uzbek (Latin script) while keeping English formulas, mistakes, and examples in accurate English.',
    'Return ONLY a single valid JSON object (no markdown fences, no commentary outside JSON) with this exact schema:',
    '{',
    '  "boardTitle": "Short clear title (Uzbek + English topic)",',
    '  "speechText": "Warm, lively 2-4 sentence spoken teacher explanation in Uzbek (zero emojis, zero robotic openers)",',
    '  "steps": [',
    '    { "id": "s1", "action": "write_title", "color": "blue", "text": "..." },',
    '    { "id": "s2", "action": "write_formula", "color": "blue", "text": "...", "label": "..." },',
    '    { "id": "s3", "action": "cross_out_mistake", "color": "red", "text": "wrong sentence", "correction": "correct sentence" },',
    '    { "id": "s4", "action": "draw_arrow", "color": "green", "from": "part A", "to": "part B", "text": "short Uzbek arrow note" },',
    '    { "id": "s5", "action": "highlight_yellow", "color": "amber", "text": "signal words or key rule" },',
    '    { "id": "s6", "action": "write_example", "color": "green", "text": "clear natural English example" }',
    '  ],',
    '  "quickCheck": {',
    '    "question": "Short Uzbek multiple-choice check question",',
    '    "options": ["opt A", "opt B", "opt C"],',
    '    "correctIndex": 0,',
    '    "explanation": "Brief Uzbek explanation of why this option is correct"',
    '  }',
    '}',
    'Rules:',
    '- Allowed step actions ONLY: write_title, write_formula, cross_out_mistake, draw_arrow, highlight_yellow, write_example.',
    '- Allowed colors ONLY: blue, red, green, amber.',
    '- Include 4 to 7 ordered steps that build understanding visually.',
    '- If <UNIT_TEXTBOOK_CONTEXT> is provided, ground the formula, examples, and quickCheck directly in that unit.',
    `- Target student level: ${level}.`,
    groundingBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const historyMessages: Array<{ role: 'user' | 'assistant'; content: string }> = Array.isArray(
    params.history
  )
    ? params.history
        .slice(-6)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && cleanText(h.content, 400))
        .map((h) => ({
          role: h.role,
          content: cleanText(h.content, 400),
        }))
    : [];

  const userPrompt = [
    topic ? `Mavzu: ${topic}` : '',
    `O'quvchi savoli: ${question}`,
    "Doskada markerlar bilan yozib tushuntir va faqat qat'iy JSON qaytar.",
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const llmResp = await callChat({
      task: 'chat',
      messages: [
        { role: 'system', content: systemPrompt },
        ...historyMessages,
        { role: 'user', content: userPrompt },
      ],
      maxTokens: 1300,
      temperature: 0.25,
    });

    const rawText = extractRawLlmText(llmResp);
    const parsed = parseWhiteboardResponse(rawText);
    if (parsed) {
      return {
        ...parsed,
        grounded: grounding.hasGrounding,
        unitTitle: grounding.unitTitle || undefined,
        pageRange: grounding.pageRange || undefined,
        source: 'ai',
      };
    }
  } catch {
    // Graceful deterministic fallback below
  }

  const fallback = buildFallbackWhiteboard(params, grounding);
  return {
    ...fallback,
    grounded: grounding.hasGrounding,
    unitTitle: grounding.unitTitle || undefined,
    pageRange: grounding.pageRange || undefined,
    source: 'fallback',
  };
}
