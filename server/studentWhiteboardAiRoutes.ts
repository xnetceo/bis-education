/**
 * Blue Education — Smart Classroom Whiteboard AI Route
 *
 * Route:
 * - POST /api/student/whiteboard/explain
 *
 * Strictly enforces:
 * 1) `shouldDrawOnBoard: boolean`: Casual greetings ("Salom", "Qandaysiz?", "Rahmat")
 *    reply naturally in chat ONLY (`shouldDrawOnBoard: false`, `boardSteps: []`).
 * 2) Notebook-summary board content: Only concise formulas, annotated examples
 *    (`S`, `V-ed`, `Object`, `Time`), red common mistakes, and yellow signal words
 *    that a real teacher writes on a classroom whiteboard for students to copy.
 */

import express, { type Express, type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { callNvidiaChat, getNvidiaApiKey } from './nvidiaClient.ts';
import { strVal } from './supabaseFallbackHelpers.ts';
import { resolveStudentActor, type StudentPortalRouteDeps } from './studentPortalRoutes.ts';

export type PenStepType =
  | 'write_heading'
  | 'write_line'
  | 'draw_box'
  | 'underline'
  | 'cross_out'
  | 'draw_arrow'
  | 'highlight'
  | 'draw_timeline';

export type PenStepColor = 'blue' | 'black' | 'red' | 'green' | 'yellow';

export interface TimelineNode {
  era: string;
  label: string;
  detail?: string;
}

export interface WordAnnotation {
  word: string;
  tag: string;
}

export interface PenBoardStep {
  id: string;
  type: PenStepType;
  color: PenStepColor;
  text: string;
  subtext?: string;
  xHint?: number;
  yHint?: number;
  emphasis?: boolean;
  annotations?: WordAnnotation[];
  timelineNodes?: TimelineNode[];
}

export interface WhiteboardExplainPayload {
  shouldDrawOnBoard: boolean;
  title: string;
  topic: string;
  chatReply: string;
  speechText: string;
  boardSteps: PenBoardStep[];
}

const VALID_TYPES = new Set<PenStepType>([
  'write_heading',
  'write_line',
  'draw_box',
  'underline',
  'cross_out',
  'draw_arrow',
  'highlight',
  'draw_timeline',
]);

const VALID_COLORS = new Set<PenStepColor>(['blue', 'black', 'red', 'green', 'yellow']);

const CASUAL_CHAT_ONLY_PATTERNS: RegExp[] = [
  /^(assalomu?\s*alaykum|salom|privet|hello|hi|hey|salam|hayrli\s*(tong|kun|kech))[\s!?.]*$/i,
  /^(qandaysiz|qalaysiz|yaxshimisiz|ishlar\s*qalay|nima\s*gap|how\s+are\s+you)[\s!?.]*$/i,
  /^(rahmat|raxmat|katta\s*rahmat|thanks|thank\s*you|ok|hop|xo['‘’]?p|tushundim|zo['‘’]?r|ajoyib|xayr|bye)[\s!?.]*$/i,
  /^(sen\s*kimsan|isming\s*nima|nima\s*qila\s*olasan|who\s+are\s+you)[\s!?.]*$/i,
];

const BOARD_TRIGGER_PATTERN =
  /(zamon|tense|past|present|future|simple|continuous|perfect|passive|conditional|have\s+got|has\s+got|artikl|article|modal|gerund|infinitive|reported|preposition|pronoun|adjective|adverb|grammatika|grammar|formula|qoida|farqi|difference|tuzilish|yasali|talaffuz|pronunciation|phonetic|imlo|spelling|tarix|history|old\s+english|middle\s+english|etimologiya|kelib\s+chiq|ielts|doska|yozib\s+ber|chizib\s+ber|tushuntir|misol)/i;

/**
 * Pure intent classifier deciding whether the teacher should pick up a marker
 * and write a structured summary on the classroom board (`true`) or simply
 * answer conversationally in the chat sidebar (`false`).
 */
export function shouldDrawWhiteboardForQuestion(rawQuestion: string): boolean {
  const clean = strVal(rawQuestion);
  if (!clean) return false;
  if (CASUAL_CHAT_ONLY_PATTERNS.some((re) => re.test(clean))) {
    return false;
  }
  if (BOARD_TRIGGER_PATTERN.test(clean)) {
    return true;
  }
  // Very short casual messages (< 18 chars) without any grammar/English keyword stay in chat
  if (clean.length < 18 && !/[+=?]/.test(clean)) {
    return false;
  }
  return true;
}

const SMART_BOARD_SYSTEM_PROMPT = [
  "Sen Blue o'quv markazining ingliz tili (grammatika, zamonlar, leksika, fonetika, IELTS va ingliz tili tarixi) bo'yicha bilimdon, aniq va samimiy AI ustozisan.",
  "1-QAT'IY QOIDA — QACHON DOSKAGA YOZISH (`shouldDrawOnBoard`):",
  "- Agar o'quvchi oddiy salom bersa ('Salom', 'Qandaysiz?', 'Rahmat', 'Tushundim') yoki umumiy suhbat qilsa -> `shouldDrawOnBoard: false` va `boardSteps: []` qaytar! Doskaga keraksiz narsa chizma.",
  "- Agar grammatika qoidasi, zamon formulasi, gap tuzilishi, 2 shakl farqi ('have got vs has got'), talaffuz qoidasi, so'z yasalishi yoki ingliz tili tarixi so'ralsa -> `shouldDrawOnBoard: true`!",
  "2-QAT'IY QOIDA — DOSKADA FAQAT DAFTARGA YOZILADIGAN QISQA KONSPEKT BO'LSIN (UZUN HIKOYA YOZMA!):",
  "- Haqiqiy ingliz tili ustozi darsda doskaga nima yozsa (sarlavha, (+) / (-) / (?) formulalar, 1-2 ta tagi chizilgan yorqin misol, 1 ta qizil xato tuzatish va sariq signal so'zlar), FAQAT shularni qisqa yoz.",
  "- Har bir `boardSteps` elementi 62 belgidan oshmasin!",
  "FAQAT toza JSON qaytar (markdown ``` siz):",
  '{',
  '  "shouldDrawOnBoard": true,',
  '  "title": "Past Simple",',
  '  "topic": "Past Simple",',
  '  "chatReply": "O\'zbek tilida tushunarli, samimiy 2-4 jumlalik tushuntirish.",',
  '  "speechText": "Qisqa va ravon nutq matni.",',
  '  "boardSteps": [',
  '    { "type": "write_heading", "color": "blue", "text": "Past Simple" },',
  '    { "type": "draw_box", "color": "blue", "text": "(+) S + V2 / V-ed + Object (+ Time)" },',
  '    { "type": "underline", "color": "green", "text": "I played football yesterday.", "annotations": [{"word": "I", "tag": "S"}, {"word": "played", "tag": "V-ed"}, {"word": "football", "tag": "Object"}, {"word": "yesterday", "tag": "Time"}] },',
  '    { "type": "write_line", "color": "black", "text": "(-) S + didn\'t + V1 + Object" },',
  '    { "type": "write_line", "color": "blue", "text": "(?) Did + S + V1 + Object?" },',
  '    { "type": "cross_out", "color": "red", "text": "He didn\'t went", "subtext": "He didn\'t go" },',
  '    { "type": "highlight", "color": "yellow", "text": "yesterday · last week · 2 days ago" }',
  '  ]',
  '}',
].join('\n');

function normalizeBoardStep(raw: any, index: number): PenBoardStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawType = strVal(raw.type || raw.action).toLowerCase() as PenStepType;
  const type: PenStepType = VALID_TYPES.has(rawType)
    ? rawType
    : index === 0
      ? 'write_heading'
      : 'write_line';

  const rawColor = strVal(raw.color).toLowerCase() as PenStepColor;
  const defaultColor: PenStepColor =
    type === 'cross_out'
      ? 'red'
      : type === 'highlight'
        ? 'yellow'
        : type === 'underline'
          ? 'green'
          : type === 'write_heading' || type === 'draw_box' || type === 'draw_timeline'
            ? 'blue'
            : 'black';
  const color: PenStepColor = VALID_COLORS.has(rawColor) ? rawColor : defaultColor;

  const text = strVal(raw.text || raw.boardText || raw.content || raw.title || raw.heading).slice(0, 110);
  if (!text) return null;

  const subtext = strVal(raw.subtext || raw.secondaryText || raw.correction || raw.detail).slice(0, 110) || undefined;

  let annotations: WordAnnotation[] | undefined;
  if (Array.isArray(raw.annotations) && raw.annotations.length > 0) {
    annotations = raw.annotations
      .slice(0, 6)
      .map((a: any) => ({
        word: strVal(a?.word).slice(0, 24),
        tag: strVal(a?.tag).slice(0, 16),
      }))
      .filter((a: WordAnnotation) => Boolean(a.word && a.tag));
  }

  let timelineNodes: TimelineNode[] | undefined;
  if (Array.isArray(raw.timelineNodes) && raw.timelineNodes.length > 0) {
    timelineNodes = raw.timelineNodes
      .slice(0, 4)
      .map((n: any) => ({
        era: strVal(n?.era || n?.year || n?.time).slice(0, 24),
        label: strVal(n?.label || n?.title).slice(0, 32),
        detail: strVal(n?.detail || n?.note).slice(0, 40) || undefined,
      }))
      .filter((n: TimelineNode) => Boolean(n.era || n.label));
  }

  return {
    id: `step-${index + 1}`,
    type,
    color,
    text,
    subtext,
    emphasis: Boolean(raw.emphasis),
    annotations: annotations && annotations.length > 0 ? annotations : undefined,
    timelineNodes: timelineNodes && timelineNodes.length > 0 ? timelineNodes : undefined,
  };
}

/**
 * Concise classroom-board notebook summaries + natural conversational replies when drawing is not needed.
 */
export function buildEncyclopedicFallback(rawQuestion: string): WhiteboardExplainPayload {
  const q = strVal(rawQuestion);
  const lower = q.toLowerCase();

  // 0. Casual chat -> DO NOT DRAW ON BOARD
  if (!shouldDrawWhiteboardForQuestion(q)) {
    let reply =
      "Assalomu alaykum! Yaxshimisiz? Bugun ingliz tilidan qaysi mavzuni — masalan Past Simple, Present Perfect, artikllar yoki ingliz tili tarixini ko'rib chiqamiz? Qoida so'rasangiz, darhol doskaga formula qilib yozib beraman.";
    if (/(rahmat|raxmat|thank)/i.test(lower)) {
      reply = "Arzimaydi! Yana qaysi qoida yoki zamonni doskada tushuntirib beray?";
    } else if (/(tushundim|ok|zo['‘’]?r|ajoyib|hop)/i.test(lower)) {
      reply = "Ajoyib! Endi istasangiz 1-2 ta misol gap tuzib ko'ring yoki keyingi mavzuni so'rang.";
    } else if (/(xayr|bye)/i.test(lower)) {
      reply = "Xayr, omad! Keyingi darsda yana ko'rishamiz.";
    }
    return {
      shouldDrawOnBoard: false,
      title: '',
      topic: '',
      chatReply: reply,
      speechText: '',
      boardSteps: [],
    };
  }

  // 1. Past Simple (exact teacher notebook formula spec)
  if (lower.includes('past simple') || (lower.includes('past') && !lower.includes('zamonlar jadval'))) {
    return {
      shouldDrawOnBoard: true,
      title: 'Past Simple',
      topic: 'Past Simple',
      chatReply:
        "Past Simple o'tmishda aniq vaqtda bajarilib tugagan harakatlarni bildiradi. Darak gapda fe'lning 2-shakli (V2 / V-ed), inkor va so'roq gaplarda esa didn't / Did bilan har doim fe'lning 1-shakli (V1) ishlatiladi. Doskadagi qisqa formulani daftaringizga yozib oling.",
      speechText:
        "Past Simple formulasi: darak gapda ega plus V2 yoki V-ed, inkorda didn't plus V1, so'roqda Did plus ega plus V1.",
      boardSteps: [
        { id: 'ps1', type: 'write_heading', color: 'blue', text: 'Past Simple' },
        { id: 'ps2', type: 'draw_box', color: 'blue', text: '(+)  S + V2 / V-ed + Object (+ Time)' },
        {
          id: 'ps3',
          type: 'underline',
          color: 'green',
          text: 'I played football yesterday.',
          annotations: [
            { word: 'I', tag: 'S' },
            { word: 'played', tag: 'V-ed' },
            { word: 'football', tag: 'Object' },
            { word: 'yesterday', tag: 'Time' },
          ],
        },
        { id: 'ps4', type: 'write_line', color: 'black', text: "(-)  S + didn't + V1 + Object" },
        { id: 'ps5', type: 'write_line', color: 'blue', text: '(?)  Did + S + V1 + Object?' },
        { id: 'ps6', type: 'cross_out', color: 'red', text: "He didn't went", subtext: "He didn't go" },
        { id: 'ps7', type: 'highlight', color: 'yellow', text: 'yesterday · last week · 2 days ago' },
      ],
    };
  }

  // 2. Have got vs Has got
  if (lower.includes('have got') || lower.includes('has got')) {
    return {
      shouldDrawOnBoard: true,
      title: 'have got vs has got',
      topic: 'have got / has got',
      chatReply:
        "Ikkalasi ham 'bor / ega bo'lmoq' ma'nosini bildiradi. Farqi faqat egada: I / You / We / They bilan 'have got', He / She / It bilan esa 'has got' ishlatiladi.",
      speechText: "I, you, we, they bilan have got; he, she, it bilan has got ishlatiladi.",
      boardSteps: [
        { id: 'hg1', type: 'write_heading', color: 'blue', text: 'have got  vs  has got' },
        { id: 'hg2', type: 'draw_box', color: 'blue', text: 'I / You / We / They  →  have got' },
        { id: 'hg3', type: 'draw_box', color: 'black', text: 'He / She / It  →  has got' },
        {
          id: 'hg4',
          type: 'underline',
          color: 'green',
          text: 'She has got a new laptop.',
          annotations: [
            { word: 'She', tag: 'S (3-shaxs)' },
            { word: 'has', tag: 'has got' },
            { word: 'laptop', tag: 'Object' },
          ],
        },
        { id: 'hg5', type: 'cross_out', color: 'red', text: 'He have got two sisters', subtext: 'He has got two sisters' },
        { id: 'hg6', type: 'highlight', color: 'yellow', text: "Inkor: haven't got / hasn't got · So'roq: Have/Has + S + got?" },
      ],
    };
  }

  // 3. Present Perfect
  if (lower.includes('present perfect') || lower.includes('perfect')) {
    return {
      shouldDrawOnBoard: true,
      title: 'Present Perfect',
      topic: 'Present Perfect',
      chatReply:
        "Present Perfect o'tmishda sodir bo'lib, natijasi hozirga ta'sir qilayotgan ishni bildiradi. Aniq o'tgan vaqt (yesterday) qo'yilmaydi — muhimi natija!",
      speechText: "Present Perfect formulasi: ega plus have yoki has plus V3.",
      boardSteps: [
        { id: 'pp1', type: 'write_heading', color: 'blue', text: 'Present Perfect' },
        { id: 'pp2', type: 'draw_box', color: 'blue', text: '(+)  S + have / has + V3 (V-ed) + Object' },
        {
          id: 'pp3',
          type: 'underline',
          color: 'green',
          text: 'She has already finished her homework.',
          annotations: [
            { word: 'She', tag: 'S' },
            { word: 'has', tag: 'Aux' },
            { word: 'finished', tag: 'V3' },
          ],
        },
        { id: 'pp4', type: 'write_line', color: 'black', text: "(-)  S + haven't / hasn't + V3" },
        { id: 'pp5', type: 'write_line', color: 'blue', text: '(?)  Have / Has + S + V3?' },
        { id: 'pp6', type: 'cross_out', color: 'red', text: 'I have seen him yesterday', subtext: 'I saw him yesterday' },
        { id: 'pp7', type: 'highlight', color: 'yellow', text: 'already · just · yet · ever · since · for' },
      ],
    };
  }

  // 4. Passive Voice
  if (lower.includes('passive')) {
    return {
      shouldDrawOnBoard: true,
      title: 'Passive Voice (Majhul nisbat)',
      topic: 'Passive Voice',
      chatReply:
        "Passive Voice da ishni kim qilgani emas, balki nima qilingani (ob'ekt) birinchi o'ringa chiqadi. Formula juda oddiy: be (kerakli zamonda) + V3.",
      speechText: "Passive Voice formulasi: Object plus be plus V3.",
      boardSteps: [
        { id: 'pv1', type: 'write_heading', color: 'blue', text: 'Passive Voice' },
        { id: 'pv2', type: 'draw_box', color: 'blue', text: 'Formula:  Object + be (am/is/are/was/were) + V3' },
        { id: 'pv3', type: 'draw_arrow', color: 'blue', text: 'Active: Tom wrote the book.', subtext: 'Passive: The book was written by Tom.' },
        {
          id: 'pv4',
          type: 'underline',
          color: 'green',
          text: 'English is spoken worldwide.',
          annotations: [
            { word: 'English', tag: 'Object' },
            { word: 'is', tag: 'be' },
            { word: 'spoken', tag: 'V3' },
          ],
        },
        { id: 'pv5', type: 'cross_out', color: 'red', text: 'The letter was send', subtext: 'The letter was sent' },
        { id: 'pv6', type: 'highlight', color: 'yellow', text: 'Present: is/are + V3 · Past: was/were + V3 · Future: will be + V3' },
      ],
    };
  }

  // 5. Conditionals
  if (lower.includes('conditional') || lower.includes('shart gap')) {
    return {
      shouldDrawOnBoard: true,
      title: 'Conditionals (0, 1, 2, 3)',
      topic: 'Conditionals',
      chatReply:
        "Shart gaplar 4 turga bo'linadi: 0-tur (ilmiy haqiqat), 1-tur (real kelajak), 2-tur (xayoliy hozirgi), 3-tur (o'tmishdagi afsus). Doskadagi jadvalni daftarga ko'chirib oling.",
      speechText: "Birinchi shart gapda If plus Present Simple, will plus V1 ishlatiladi.",
      boardSteps: [
        { id: 'cd1', type: 'write_heading', color: 'blue', text: 'Conditionals (Shart gaplar)' },
        { id: 'cd2', type: 'draw_box', color: 'blue', text: '1st (Real):   If + Present Simple,  will + V1' },
        { id: 'cd3', type: 'write_line', color: 'black', text: '2nd (Unreal): If + Past Simple,  would + V1' },
        { id: 'cd4', type: 'write_line', color: 'black', text: '3rd (Past):   If + had + V3,  would have + V3' },
        { id: 'cd5', type: 'underline', color: 'green', text: 'If you study hard, you will pass.' },
        { id: 'cd6', type: 'cross_out', color: 'red', text: 'If it will rain, I stay home', subtext: 'If it rains, I will stay home' },
      ],
    };
  }

  // 6. History of English
  if (
    lower.includes('tarix') ||
    lower.includes('history') ||
    lower.includes('1066') ||
    lower.includes('shakespeare') ||
    lower.includes('old english')
  ) {
    return {
      shouldDrawOnBoard: true,
      title: 'Ingliz tili tarixi',
      topic: 'Ingliz tili tarixi',
      chatReply:
        "Ingliz tili 3 asosiy bosqichdan o'tgan: Old English (450–1066, german qabilalari), Middle English (1066–1500, Norman fransuz ta'siri) va Modern English (1500–bugun, Shakespeare va Global English).",
      speechText: "Ingliz tili Old English, Middle English va Modern English davrlaridan o'tgan.",
      boardSteps: [
        { id: 'h1', type: 'write_heading', color: 'blue', text: 'History of English' },
        {
          id: 'h2',
          type: 'draw_timeline',
          color: 'blue',
          text: '3 asosiy tarixiy davr',
          timelineNodes: [
            { era: '450 – 1066', label: 'Old English', detail: 'Anglo-Saxon' },
            { era: '1066 – 1500', label: 'Middle English', detail: 'Norman fransuz' },
            { era: '1500 – Bugun', label: 'Modern English', detail: 'Shakespeare & Global' },
          ],
        },
        { id: 'h3', type: 'draw_arrow', color: 'blue', text: '1066 Norman istilosi', subtext: 'cow (german) → beef (fransuz)' },
        { id: 'h4', type: 'draw_box', color: 'blue', text: 'Great Vowel Shift (1400–1700): imlo qotdi, talaffuz o‘zgardi' },
        { id: 'h5', type: 'highlight', color: 'yellow', text: 'Lug‘at tarkibi: ~29% lotin · ~29% fransuz · ~26% german' },
      ],
    };
  }

  // 7. Articles (a / an / the)
  if (lower.includes('artikl') || lower.includes('article') || lower.includes('a / an')) {
    return {
      shouldDrawOnBoard: true,
      title: 'Articles: a / an / the',
      topic: 'Articles',
      chatReply:
        "A va AN tanlashda harfga emas, birinchi tovushga qarang: undosh tovush oldidan 'a' (a university), unli tovush oldidan 'an' (an hour). THE esa aniq narsa oldidan qo'yiladi.",
      speechText: "Undosh tovush oldidan a, unli tovush oldidan an, aniq narsa oldidan the qo'yiladi.",
      boardSteps: [
        { id: 'a1', type: 'write_heading', color: 'blue', text: 'Articles: a / an / the' },
        { id: 'a2', type: 'draw_box', color: 'blue', text: 'a + undosh tovush  |  an + unli tovush  |  the + aniq' },
        { id: 'a3', type: 'underline', color: 'green', text: 'I bought a book. The book is great.' },
        { id: 'a4', type: 'cross_out', color: 'red', text: 'an university / a hour', subtext: 'a university · an hour' },
        { id: 'a5', type: 'highlight', color: 'yellow', text: 'Yagona narsalar bilan THE: the sun · the moon · the earth' },
      ],
    };
  }

  // 8. General Tenses Overview
  if (lower.includes('zamon') || lower.includes('tense')) {
    return {
      shouldDrawOnBoard: true,
      title: 'Ingliz tili zamonlari',
      topic: 'Zamonlar',
      chatReply:
        "Zamonlarni vaqt chizig'ida ko'rish eng qulay usul: Past Simple tugagan ish (V2), Present Simple odat (V1/V1-s), Future Simple kelajak (will + V1).",
      speechText: "Past Simple V2, Present Simple V1 yoki V1-s, Future Simple will plus V1.",
      boardSteps: [
        { id: 't1', type: 'write_heading', color: 'blue', text: 'English Tenses' },
        {
          id: 't2',
          type: 'draw_timeline',
          color: 'blue',
          text: 'Past → Present → Future',
          timelineNodes: [
            { era: 'PAST', label: 'V2 / Did + V1', detail: 'yesterday, ago' },
            { era: 'PRESENT', label: 'V1 / V1-s', detail: 'every day, always' },
            { era: 'FUTURE', label: 'will + V1', detail: 'tomorrow, soon' },
          ],
        },
        { id: 't3', type: 'draw_box', color: 'blue', text: 'Present Perfect: S + have / has + V3' },
        { id: 't4', type: 'cross_out', color: 'red', text: 'Did she went?', subtext: 'Did she go?' },
        { id: 't5', type: 'highlight', color: 'yellow', text: 'yesterday · usually · already · tomorrow' },
      ],
    };
  }

  // 9. Concise Grammar / Topic Summary
  const cleanTitle = q.slice(0, 52);
  return {
    shouldDrawOnBoard: true,
    title: cleanTitle,
    topic: cleanTitle,
    chatReply: `"${cleanTitle}" mavzusi bo'yicha asosiy formula va misolni doskaga qisqa konspekt qilib yozdim. Daftaringizga ko'chirib olishingiz mumkin.`,
    speechText: `${cleanTitle} qoidasi: ingliz tilida har doim Ega, Fe'l va To'ldiruvchi tartibini saqlang.`,
    boardSteps: [
      { id: 'g1', type: 'write_heading', color: 'blue', text: cleanTitle },
      { id: 'g2', type: 'draw_box', color: 'blue', text: '(+)  Subject + Verb + Object (+ Time)' },
      {
        id: 'g3',
        type: 'underline',
        color: 'green',
        text: 'She speaks English fluently.',
        annotations: [
          { word: 'She', tag: 'S' },
          { word: 'speaks', tag: 'V-s' },
          { word: 'English', tag: 'Object' },
        ],
      },
      { id: 'g4', type: 'cross_out', color: 'red', text: "She don't knows", subtext: "She doesn't know" },
      { id: 'g5', type: 'highlight', color: 'yellow', text: 'Ega + Fe’l + To’ldiruvchi tartibi qat’iy saqlanadi' },
    ],
  };
}

export function parseWhiteboardExplainPayload(
  rawText: string,
  question: string
): WhiteboardExplainPayload {
  const fallback = buildEncyclopedicFallback(question);

  // Hard deterministic guard: never draw on board for casual greetings
  if (!shouldDrawWhiteboardForQuestion(question)) {
    return fallback;
  }

  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return fallback;

  const candidates: string[] = [cleaned];
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (!parsed || typeof parsed !== 'object') continue;

      if (parsed.shouldDrawOnBoard === false) {
        return {
          shouldDrawOnBoard: false,
          title: '',
          topic: '',
          chatReply: strVal(parsed.chatReply) || fallback.chatReply,
          speechText: '',
          boardSteps: [],
        };
      }

      const rawSteps = Array.isArray(parsed.boardSteps)
        ? parsed.boardSteps
        : Array.isArray(parsed.steps)
          ? parsed.steps
          : [];
      const normalizedSteps = rawSteps
        .map((step: any, idx: number) => normalizeBoardStep(step, idx))
        .filter((s: PenBoardStep | null): s is PenBoardStep => Boolean(s))
        .slice(0, 7);

      if (normalizedSteps.length === 0) continue;

      const title = strVal(parsed.title) || fallback.title;
      const topic = strVal(parsed.topic) || title;
      const chatReply = strVal(parsed.chatReply || parsed.summaryUz) || fallback.chatReply;
      const speechText = strVal(parsed.speechText) || chatReply;

      return {
        shouldDrawOnBoard: true,
        title,
        topic,
        chatReply,
        speechText,
        boardSteps: normalizedSteps,
      };
    } catch {
      // Try next candidate
    }
  }

  return fallback;
}

async function generateWhiteboardViaGemini(question: string, historyText: string): Promise<string> {
  const apiKey = strVal(process.env.GEMINI_API_KEY);
  if (!apiKey) return '';

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const userPrompt = historyText
    ? `Oldingi suhbat qisqacha:\n${historyText}\n\nO'quvchining yangi xabari: ${question}`
    : `O'quvchining xabari: ${question}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction: SMART_BOARD_SYSTEM_PROMPT,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          shouldDrawOnBoard: { type: Type.BOOLEAN },
          title: { type: Type.STRING },
          topic: { type: Type.STRING },
          chatReply: { type: Type.STRING },
          speechText: { type: Type.STRING },
          boardSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                color: { type: Type.STRING },
                text: { type: Type.STRING },
                subtext: { type: Type.STRING },
                emphasis: { type: Type.BOOLEAN },
                annotations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      word: { type: Type.STRING },
                      tag: { type: Type.STRING },
                    },
                  },
                },
                timelineNodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      era: { type: Type.STRING },
                      label: { type: Type.STRING },
                      detail: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  return strVal(response.text);
}

export function registerStudentWhiteboardAiRoutes(
  app: Express,
  deps: StudentPortalRouteDeps
): void {
  const jsonParser = express.json({ limit: '1mb' });

  app.post('/api/student/whiteboard/explain', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const question = strVal(body.question || body.prompt || body.topic).slice(0, 1000);
      if (!question) {
        return res.status(400).json({
          ok: false,
          error: "Iltimos, savol yoki xabar yozing.",
        });
      }

      // Fast-path: casual greeting -> never call LLM to draw useless diagrams
      if (!shouldDrawWhiteboardForQuestion(question)) {
        const chatOnly = buildEncyclopedicFallback(question);
        return res.json({ ok: true, ...chatOnly });
      }

      const historyArr = Array.isArray(body.history) ? body.history.slice(-4) : [];
      const historyText = historyArr
        .map((m: any) => `${m?.role === 'assistant' ? 'Ustoz' : "O'quvchi"}: ${strVal(m?.text).slice(0, 220)}`)
        .filter(Boolean)
        .join('\n');

      let rawText = '';

      if (strVal(process.env.GEMINI_API_KEY)) {
        try {
          rawText = await generateWhiteboardViaGemini(question, historyText);
        } catch {
          rawText = '';
        }
      }

      if (!rawText && getNvidiaApiKey()) {
        try {
          const aiRes = await callNvidiaChat({
            maxTokens: 900,
            temperature: 0.3,
            messages: [
              { role: 'system', content: SMART_BOARD_SYSTEM_PROMPT },
              {
                role: 'user',
                content: historyText
                  ? `Oldingi suhbat:\n${historyText}\n\nSavol: ${question}`
                  : `Savol: ${question}`,
              },
            ],
          });
          rawText = strVal(aiRes?.text);
        } catch {
          rawText = '';
        }
      }

      const payload = parseWhiteboardExplainPayload(rawText, question);
      return res.json({
        ok: true,
        ...payload,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Doska AI javobini tayyorlashda xatolik yuz berdi.",
      });
    }
  });
}
