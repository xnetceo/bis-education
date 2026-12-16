/**
 * Blue Education — Unified Student AI Suite, Calendar & Dialogue Lab Routes
 *
 * Routes:
 * - POST /api/student/ai/whiteboard       (5-stage classroom grid board + strict shouldDrawOnBoard gate)
 * - GET  /api/student/ai/speaking/modes   (3 mood personas + 8 real-life human studio roles — NO minute lockouts)
 * - POST /api/student/ai/speaking/turn    (unlimited-time speaking turn + instant correction)
 * - GET  /api/student/ai/pronunciation/deck
 * - POST /api/student/ai/pronunciation/check
 * - GET  /api/student/calendar            (main lessons + support sessions + center events)
 * - POST /api/student/media-lab/:id/check-dialogue (audio/video gap-fill dialogue grading + rankDelta)
 *
 * All DB queries strictly use `sbRest` / `sbOptionalGet` helpers for full self-hosted Postgres parity.
 */

import express, { type Express, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { callNvidiaChat, callNvidiaTts, getNvidiaApiKey, sanitizeUzbekAiReply } from './nvidiaClient.ts';
import { numVal, sbOptionalGet, sbRest, strVal } from './supabaseFallbackHelpers.ts';
import {
  loadStudentCoreContext,
  resolveStudentActor,
  type StudentPortalRouteDeps,
} from './studentPortalRoutes.ts';
import { logStudentActivity } from './studentAiRoutes.ts';
import {
  shouldDrawWhiteboardForQuestion,
  type PenBoardStep,
} from './studentWhiteboardAiRoutes.ts';
import { detectLiveSpokenMistake } from './studentSpeakingAvatarRoutes.ts';
import { extractJsonObject, extractRawLlmText } from './studentAiWhiteboard.ts';

// ============================================================================
// 1. 5-STAGE CLASSROOM WHITEBOARD AI (Strict `shouldDrawOnBoard` Gate)
// ============================================================================

export interface WhiteboardStage {
  id: string;
  index: number;
  label: string;
  speechUz: string;
  highlightWords?: string[];
  boardActions: PenBoardStep[];
}

export interface FiveStageWhiteboardPayload {
  shouldDrawOnBoard: boolean;
  title: string;
  topic: string;
  chatReply: string;
  speechText: string;
  stages: WhiteboardStage[];
  boardSteps: PenBoardStep[];
  notes: string[];
  transcript: string;
}

const ERROR_SENTENCE_PATTERN =
  /\b(i\s+spokes?|didn'?t\s+went|she\s+don'?t|he\s+don'?t|he\s+have\s+got|i\s+am\s+go\b|go\s+to\s+home|more\s+better|was\s+send|have\s+went|did\s+she\s+went|an\s+university|a\s+hour)\b/i;

export function classifyWhiteboardIntent(rawQuestion: string): {
  shouldDrawOnBoard: boolean;
  category: 'casual_chat' | 'error_analysis' | 'history' | 'grammar_formula';
} {
  const clean = strVal(rawQuestion);
  if (!clean) return { shouldDrawOnBoard: false, category: 'casual_chat' };
  if (ERROR_SENTENCE_PATTERN.test(clean)) {
    return { shouldDrawOnBoard: true, category: 'error_analysis' };
  }
  if (!shouldDrawWhiteboardForQuestion(clean)) {
    return { shouldDrawOnBoard: false, category: 'casual_chat' };
  }
  const lower = clean.toLowerCase();
  if (/(tarix|history|1066|old\s+english|middle\s+english|shakespeare|etimologiya)/i.test(lower)) {
    return { shouldDrawOnBoard: true, category: 'history' };
  }
  return { shouldDrawOnBoard: true, category: 'grammar_formula' };
}

function flattenStages(stages: WhiteboardStage[]): PenBoardStep[] {
  const out: PenBoardStep[] = [];
  for (const st of stages) {
    for (const act of st.boardActions) {
      out.push(act);
    }
  }
  return out;
}

export function buildFiveStageWhiteboardLesson(rawQuestion: string): FiveStageWhiteboardPayload {
  const q = strVal(rawQuestion);
  const lower = q.toLowerCase();
  const intent = classifyWhiteboardIntent(q);

  // Strict gate: casual greetings / thanks NEVER trigger board drawing
  if (!intent.shouldDrawOnBoard) {
    let reply =
      "Assalomu alaykum! Yaxshimisiz? Bugun qaysi mavzuni — masalan Past Simple, Present Perfect, xato gap tahlili yoki ingliz tili tarixini doskada ko'rib chiqamiz? Savolingizni yozsangiz, darhol 5 qadamda chizib tushuntirib beraman.";
    if (/(rahmat|raxmat|thank)/i.test(lower)) {
      reply = "Arzimaydi! Yana qaysi qoida, zamon yoki gapdagi xatoni doskada ko'rib chiqamiz?";
    } else if (/(tushundim|ok|zo['‘’]?r|ajoyib|hop)/i.test(lower)) {
      reply = "Ajoyib! Endi o'zingiz 1 ta inglizcha gap yozib yuboring — xatosi bo'lsa doskada birga tekshiramiz.";
    } else if (/(xayr|bye)/i.test(lower)) {
      reply = "Xayr, omad! Keyingi darsda yana ko'rishamiz.";
    }
    return {
      shouldDrawOnBoard: false,
      title: '',
      topic: '',
      chatReply: reply,
      speechText: '',
      stages: [],
      boardSteps: [],
      notes: [],
      transcript: reply,
    };
  }

  // Error analysis showcase (e.g. "I spokes English" or "He didn't went")
  if (lower.includes('spoke') || lower.includes('spokes')) {
    const stages: WhiteboardStage[] = [
      {
        id: 'st-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Keling, siz yozgan gapni diqqat bilan tekshiramiz: 'I spokes English'.",
        highlightWords: ['I spokes English'],
        boardActions: [
          { id: 'sp-1', type: 'write_heading', color: 'blue', text: 'Gap tahlili: speak (Present / Past)' },
        ],
      },
      {
        id: 'st-2',
        index: 2,
        label: 'Xatoni topamiz',
        speechUz: "Qarang: 'spokes' degan fe'l shakli yo'q! Hozirgi zamonda 'I speak', o'tgan zamonda esa 'I spoke' bo'ladi.",
        highlightWords: ['spokes', 'speak', 'spoke'],
        boardActions: [
          {
            id: 'sp-2',
            type: 'cross_out',
            color: 'red',
            text: 'I spokes English.',
            subtext: 'I speak / spoke English.',
          },
        ],
      },
      {
        id: 'st-3',
        index: 3,
        label: 'Qoida',
        speechUz: "Ingliz tilida 'I' egasi bilan fe'lga -s qo'shilmaydi; -s faqat He, She, It bilan ishlatiladi.",
        highlightWords: ['He, She, It', 'V1 + s'],
        boardActions: [
          { id: 'sp-3', type: 'draw_box', color: 'blue', text: 'I / You / We / They  +  speak   |   Past: spoke (V2)' },
        ],
      },
      {
        id: 'st-4',
        index: 4,
        label: 'Misol',
        speechUz: "To'g'ri misolni ko'ring: 'I speak English every day' va o'tgan zamonda 'I spoke English yesterday'.",
        highlightWords: ['I speak', 'I spoke'],
        boardActions: [
          {
            id: 'sp-4',
            type: 'underline',
            color: 'green',
            text: 'I speak English every day.',
            annotations: [
              { word: 'I', tag: 'S' },
              { word: 'speak', tag: 'V1' },
              { word: 'English', tag: 'Object' },
            ],
          },
          { id: 'sp-5', type: 'write_line', color: 'black', text: 'O‘tgan zamon: I spoke English yesterday.' },
        ],
      },
      {
        id: 'st-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Eslab qoling: 'speak — spoke — spoken' noto'g'ri fe'l. Hech qachon 'spokes' demang!",
        highlightWords: ['speak — spoke — spoken'],
        boardActions: [
          { id: 'sp-6', type: 'highlight', color: 'yellow', text: 'speak (V1) → spoke (V2) → spoken (V3)' },
        ],
      },
    ];
    const transcript = stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n');
    return {
      shouldDrawOnBoard: true,
      title: 'Xato tahlili: I speak / I spoke',
      topic: 'Verb Forms (speak)',
      chatReply:
        "'I spokes English' gapida fe'l shakli noto'g'ri: 'I' bilan fe'lga -s qo'shilmaydi. Hozirgi zamonda 'I speak English', o'tgan zamonda esa 'I spoke English' deyiladi.",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: flattenStages(stages),
      notes: [
        "I / You / We / They + speak (fe'lga -s qo'shilmaydi)",
        "He / She / It + speaks (3-shaxs birlikda -s)",
        "Noto'g'ri fe'l shakllari: speak → spoke → spoken",
      ],
      transcript,
    };
  }

  // History of English (Timeline)
  if (intent.category === 'history') {
    const stages: WhiteboardStage[] = [
      {
        id: 'hs-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Bugun ingliz tili qanday paydo bo'lgani va nega yozilishi talaffuzidan farq qilishini chizib ko'ramiz.",
        highlightWords: ['Old English', 'Middle English', 'Modern English'],
        boardActions: [
          { id: 'h-1', type: 'write_heading', color: 'blue', text: 'History of English (450 – Bugun)' },
        ],
      },
      {
        id: 'hs-2',
        index: 2,
        label: '3 asosiy davr',
        speechUz: "Ingliz tili 3 katta davrdan o'tgan: Old English, Middle English va Modern English.",
        highlightWords: ['450–1066', '1066–1500', '1500–Bugun'],
        boardActions: [
          {
            id: 'h-2',
            type: 'draw_timeline',
            color: 'blue',
            text: 'Ingliz tilining 3 bosqichi',
            timelineNodes: [
              { era: '450 – 1066', label: 'Old English', detail: 'Anglo-Saxon (german)' },
              { era: '1066 – 1500', label: 'Middle English', detail: 'Norman fransuz ta’siri' },
              { era: '1500 – Bugun', label: 'Modern English', detail: 'Shakespeare & Global' },
            ],
          },
        ],
      },
      {
        id: 'hs-3',
        index: 3,
        label: 'Qoida',
        speechUz: "1066-yilda Normanlar kelgach, 10 mingdan ortiq fransuz so'zi kirib keldi: masalan 'cow' german, 'beef' fransuzcha.",
        highlightWords: ['1066', 'cow → beef'],
        boardActions: [
          { id: 'h-3', type: 'draw_arrow', color: 'blue', text: '1066 Norman istilosi', subtext: 'cow (german) → beef (fransuz)' },
        ],
      },
      {
        id: 'hs-4',
        index: 4,
        label: 'Misol',
        speechUz: "Great Vowel Shift davrida bosmaxona imloni qotirib qo'ydi, ammo odamlar talaffuzi o'zgarib ketdi — shuning uchun 'knight' kabi so'zlar boshqacha o'qiladi.",
        highlightWords: ['Great Vowel Shift', 'knight'],
        boardActions: [
          { id: 'h-4', type: 'draw_box', color: 'blue', text: 'Great Vowel Shift (1400–1700): imlo qotdi, talaffuz o‘zgardi' },
          { id: 'h-5', type: 'cross_out', color: 'red', text: 'k-n-i-g-h-t (harflab)', subtext: 'knight → /naɪt/' },
        ],
      },
      {
        id: 'hs-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Xulosa: bugungi ingliz lug'ati taxminan 29% lotin, 29% fransuz va 26% german so'zlaridan iborat.",
        highlightWords: ['29% lotin', '29% fransuz', '26% german'],
        boardActions: [
          { id: 'h-6', type: 'highlight', color: 'yellow', text: 'Lug‘at: ~29% lotin · ~29% fransuz · ~26% german' },
        ],
      },
    ];
    return {
      shouldDrawOnBoard: true,
      title: 'Ingliz tili tarixi',
      topic: 'History of English',
      chatReply:
        "Ingliz tili 3 asosiy bosqichdan o'tgan: Old English (450–1066), Middle English (1066–1500) va Modern English (1500–bugun). Doskada vaqt chizig'ini chizib qo'ydim.",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: flattenStages(stages),
      notes: [
        'Old English (450–1066): Anglo-Saxon german ildizlari (house, water, day)',
        'Middle English (1066–1500): Norman fransuz ta’siri (beef, royal, court)',
        'Great Vowel Shift: imlo qotib qolgani uchun talaffuz yozilishdan farq qiladi',
      ],
      transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
    };
  }

  // Have got vs Has got
  if (lower.includes('have got') || lower.includes('has got')) {
    const stages: WhiteboardStage[] = [
      {
        id: 'hg-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Bugun 'have got' va 'has got' qachon ishlatilishini aniq farqlab olamiz.",
        highlightWords: ['have got', 'has got'],
        boardActions: [
          { id: 'hg1', type: 'write_heading', color: 'blue', text: 'have got  vs  has got' },
        ],
      },
      {
        id: 'hg-2',
        index: 2,
        label: 'Xatoni topamiz',
        speechUz: "Ko'p o'quvchilar 'He have got' deb xato qiladi. 3-shaxs birlikda har doim 'has got' bo'ladi!",
        highlightWords: ['He have got', 'He has got'],
        boardActions: [
          { id: 'hg2', type: 'cross_out', color: 'red', text: 'He have got two sisters.', subtext: 'He has got two sisters.' },
        ],
      },
      {
        id: 'hg-3',
        index: 3,
        label: 'Qoida',
        speechUz: "Formula juda oson: I, You, We, They bilan 'have got'; He, She, It bilan 'has got'.",
        highlightWords: ['I / You / We / They', 'He / She / It'],
        boardActions: [
          { id: 'hg3', type: 'draw_box', color: 'blue', text: 'I / You / We / They → have got  |  He / She / It → has got' },
        ],
      },
      {
        id: 'hg-4',
        index: 4,
        label: 'Misol',
        speechUz: "Misolni daftarga yozing: 'She has got a new laptop' va 'I have got a question'.",
        highlightWords: ['She has got', 'laptop'],
        boardActions: [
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
          { id: 'hg5', type: 'write_line', color: 'black', text: "(?) Has she got a car?  —  Yes, she has." },
        ],
      },
      {
        id: 'hg-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Inkor shaklda haven't got / hasn't got, so'roqda esa Have yoki Has gap boshiga chiqadi.",
        highlightWords: ["haven't got", "hasn't got"],
        boardActions: [
          { id: 'hg6', type: 'highlight', color: 'yellow', text: "Inkor: haven't got / hasn't got · So'roq: Have/Has + S + got?" },
        ],
      },
    ];
    return {
      shouldDrawOnBoard: true,
      title: 'have got vs has got',
      topic: 'have got / has got',
      chatReply:
        "Ikkalasi ham 'bor / ega bo'lmoq' ma'nosida. I/You/We/They bilan 'have got', He/She/It bilan 'has got' ishlatiladi.",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: flattenStages(stages),
      notes: [
        'I / You / We / They → have got',
        'He / She / It → has got',
        "Qisqa javob: Yes, she has. / No, she hasn't.",
      ],
      transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
    };
  }

  // Present Perfect
  if (lower.includes('present perfect') || lower.includes('perfect')) {
    const stages: WhiteboardStage[] = [
      {
        id: 'pp-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Present Perfect o'tmishda bajarilib, natijasi hozir ko'rinib turgan harakatlarni bildiradi.",
        highlightWords: ['Present Perfect', 'natija'],
        boardActions: [{ id: 'pp1', type: 'write_heading', color: 'blue', text: 'Present Perfect' }],
      },
      {
        id: 'pp-2',
        index: 2,
        label: 'Xatoni topamiz',
        speechUz: "Eng ko'p uchraydigan xato: 'yesterday' bilan Present Perfect ishlatish! Aniq o'tgan vaqt bo'lsa Past Simple qo'yiladi.",
        highlightWords: ['yesterday', 'I saw him'],
        boardActions: [
          { id: 'pp2', type: 'cross_out', color: 'red', text: 'I have seen him yesterday.', subtext: 'I saw him yesterday.' },
        ],
      },
      {
        id: 'pp-3',
        index: 3,
        label: 'Qoida',
        speechUz: "Asosiy formula: Ega plus have yoki has plus fe'lning 3-shakli (V3).",
        highlightWords: ['have / has', 'V3'],
        boardActions: [
          { id: 'pp3', type: 'draw_box', color: 'blue', text: '(+)  S + have / has + V3 (V-ed) + Object' },
          { id: 'pp4', type: 'write_line', color: 'black', text: "(-)  S + haven't / hasn't + V3   |   (?) Have/Has + S + V3?" },
        ],
      },
      {
        id: 'pp-4',
        index: 4,
        label: 'Misol',
        speechUz: "Yorqin misol: 'She has already finished her homework' — uyga vazifa hozir tayyor!",
        highlightWords: ['has already finished'],
        boardActions: [
          {
            id: 'pp5',
            type: 'underline',
            color: 'green',
            text: 'She has already finished her homework.',
            annotations: [
              { word: 'She', tag: 'S' },
              { word: 'has', tag: 'Aux' },
              { word: 'finished', tag: 'V3' },
            ],
          },
        ],
      },
      {
        id: 'pp-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Signal so'zlarni yodlab oling: already, just, yet, ever, never, since, for.",
        highlightWords: ['already', 'just', 'yet', 'since', 'for'],
        boardActions: [
          { id: 'pp6', type: 'highlight', color: 'yellow', text: 'already · just · yet · ever · since · for' },
        ],
      },
    ];
    return {
      shouldDrawOnBoard: true,
      title: 'Present Perfect',
      topic: 'Present Perfect',
      chatReply:
        "Present Perfect formulasini 5 qadamda doskaga chiqardim: S + have/has + V3. Aniq o'tgan vaqt (yesterday) bilan ishlatilmasligini unutmang!",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: flattenStages(stages),
      notes: [
        'Formula: S + have / has + V3',
        "Aniq o'tgan vaqt (yesterday, last week) bilan ishlatilmaydi",
        'Signal so‘zlar: already, just, yet, ever, since, for',
      ],
      transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
    };
  }

  // Passive Voice
  if (lower.includes('passive')) {
    const stages: WhiteboardStage[] = [
      {
        id: 'pv-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Passive Voice da ishni kim bajargani emas, balki nima bajarilgani birinchi o'ringa chiqadi.",
        highlightWords: ['Passive Voice', 'Object'],
        boardActions: [{ id: 'pv1', type: 'write_heading', color: 'blue', text: 'Passive Voice (Majhul nisbat)' }],
      },
      {
        id: 'pv-2',
        index: 2,
        label: 'Xatoni topamiz',
        speechUz: "E'tibor bering: 'was send' xato! Passive da 'be' dan keyin har doim V3 ('sent') turadi.",
        highlightWords: ['was send', 'was sent'],
        boardActions: [
          { id: 'pv2', type: 'cross_out', color: 'red', text: 'The letter was send.', subtext: 'The letter was sent.' },
        ],
      },
      {
        id: 'pv-3',
        index: 3,
        label: 'Qoida',
        speechUz: "Yagona oltin formula: Object plus kerakli zamondagi 'be' plus V3.",
        highlightWords: ['Object + be + V3'],
        boardActions: [
          { id: 'pv3', type: 'draw_box', color: 'blue', text: 'Formula:  Object + be (am/is/are/was/were) + V3' },
        ],
      },
      {
        id: 'pv-4',
        index: 4,
        label: 'Misol',
        speechUz: "Active gapni Passive ga o'tkazamiz: 'Tom wrote the book' -> 'The book was written by Tom'.",
        highlightWords: ['was written'],
        boardActions: [
          { id: 'pv4', type: 'draw_arrow', color: 'blue', text: 'Tom wrote the book.', subtext: 'The book was written by Tom.' },
          {
            id: 'pv5',
            type: 'underline',
            color: 'green',
            text: 'English is spoken worldwide.',
            annotations: [
              { word: 'English', tag: 'Object' },
              { word: 'is', tag: 'be' },
              { word: 'spoken', tag: 'V3' },
            ],
          },
        ],
      },
      {
        id: 'pv-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Present: is/are + V3, Past: was/were + V3, Future: will be + V3.",
        highlightWords: ['is/are + V3', 'was/were + V3', 'will be + V3'],
        boardActions: [
          { id: 'pv6', type: 'highlight', color: 'yellow', text: 'Present: is/are+V3 · Past: was/were+V3 · Future: will be+V3' },
        ],
      },
    ];
    return {
      shouldDrawOnBoard: true,
      title: 'Passive Voice (Majhul nisbat)',
      topic: 'Passive Voice',
      chatReply: "Passive Voice formulasini (Object + be + V3) va Active -> Passive o'tish misolini doskaga yozib berdim.",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: flattenStages(stages),
      notes: [
        'Asosiy formula: Object + be + V3',
        'Active: Tom wrote the book → Passive: The book was written by Tom',
        'Har qanday zamonda faqat "be" o‘zgaradi, V3 doimiy qoladi',
      ],
      transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
    };
  }

  // Past Simple (default hero showcase or explicit Past Simple query)
  const isPastSimple = lower.includes('past') || lower.includes('didn');
  const title = isPastSimple ? 'Past Simple' : q.slice(0, 50);
  const stages: WhiteboardStage[] = isPastSimple
    ? [
        {
          id: 'ps-1',
          index: 1,
          label: 'Tekshirish',
          speechUz: "Bugun Past Simple — o'tmishda aniq vaqtda bajarilib tugagan harakatlar zamonini o'rganamiz.",
          highlightWords: ['Past Simple', "o'tmishda"],
          boardActions: [{ id: 'ps1', type: 'write_heading', color: 'blue', text: 'Past Simple' }],
        },
        {
          id: 'ps-2',
          index: 2,
          label: 'Xatoni topamiz',
          speechUz: "Eng keng tarqalgan xato: 'didn't' dan keyin yana V2 ('went') qo'yish! 'didn't' o'tgan zamonni oladi, fe'l V1 ('go') ga qaytadi.",
          highlightWords: ["didn't went", "didn't go"],
          boardActions: [
            { id: 'ps2', type: 'cross_out', color: 'red', text: "He didn't went to school.", subtext: "He didn't go to school." },
          ],
        },
        {
          id: 'ps-3',
          index: 3,
          label: 'Qoida',
          speechUz: "Formulani daftarga yozib oling: darakda S + V2 / V-ed, inkorda S + didn't + V1, so'roqda Did + S + V1.",
          highlightWords: ['S + V2 / V-ed', "didn't + V1", 'Did + S + V1'],
          boardActions: [
            { id: 'ps3', type: 'draw_box', color: 'blue', text: '(+)  S + V2 / V-ed + Object (+ Time)' },
            { id: 'ps4', type: 'write_line', color: 'black', text: "(-)  S + didn't + V1   |   (?)  Did + S + V1?" },
          ],
        },
        {
          id: 'ps-4',
          index: 4,
          label: 'Misol',
          speechUz: "To'liq tarkibli misolni ko'ring: 'I played football yesterday' — Ega, V-ed, To'ldiruvchi va Vaqt.",
          highlightWords: ['I', 'played', 'football', 'yesterday'],
          boardActions: [
            {
              id: 'ps5',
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
          ],
        },
        {
          id: 'ps-5',
          index: 5,
          label: 'Yakun',
          speechUz: "Kalit so'zlarni eslab qoling: yesterday, last week, 2 days ago, in 2022.",
          highlightWords: ['yesterday', 'last week', 'ago'],
          boardActions: [
            { id: 'ps6', type: 'highlight', color: 'yellow', text: 'yesterday · last week · 2 days ago · in 2022' },
          ],
        },
      ]
    : [
        {
          id: 'gn-1',
          index: 1,
          label: 'Tekshirish',
          speechUz: `Keling, "${title}" mavzusini aniq qoida va misollar bilan doskada ko'rib chiqamiz.`,
          highlightWords: [title],
          boardActions: [{ id: 'g1', type: 'write_heading', color: 'blue', text: title }],
        },
        {
          id: 'gn-2',
          index: 2,
          label: 'Xatoni topamiz',
          speechUz: "Avval eng ko'p uchraydigan tipik xatoni qizil chiziq bilan ajratib tuzatamiz.",
          highlightWords: ["don't knows", "doesn't know"],
          boardActions: [
            { id: 'g2', type: 'cross_out', color: 'red', text: "She don't knows the answer.", subtext: "She doesn't know the answer." },
          ],
        },
        {
          id: 'gn-3',
          index: 3,
          label: 'Qoida',
          speechUz: "Ingliz tilida gap tartibi qat'iy: Ega + Fe'l + To'ldiruvchi (+ Vaqt).",
          highlightWords: ['Subject', 'Verb', 'Object'],
          boardActions: [
            { id: 'g3', type: 'draw_box', color: 'blue', text: '(+)  Subject + Verb + Object (+ Time)' },
          ],
        },
        {
          id: 'gn-4',
          index: 4,
          label: 'Misol',
          speechUz: "Misol gapda har bir bo'lakning o'rnini belgilab oldik: She speaks English fluently.",
          highlightWords: ['She', 'speaks', 'English'],
          boardActions: [
            {
              id: 'g4',
              type: 'underline',
              color: 'green',
              text: 'She speaks English fluently.',
              annotations: [
                { word: 'She', tag: 'S' },
                { word: 'speaks', tag: 'V-s' },
                { word: 'English', tag: 'Object' },
              ],
            },
          ],
        },
        {
          id: 'gn-5',
          index: 5,
          label: 'Yakun',
          speechUz: "Formula va misolni daftaringizga yozib oling — keyingi mashqda darhol qo'llaysiz.",
          highlightWords: ['Ega + Fe’l + To’ldiruvchi'],
          boardActions: [
            { id: 'g5', type: 'highlight', color: 'yellow', text: 'Qoida: Ega + Fe’l + To’ldiruvchi tartibi qat’iy saqlanadi' },
          ],
        },
      ];

  return {
    shouldDrawOnBoard: true,
    title,
    topic: title,
    chatReply: isPastSimple
      ? "Past Simple formulasini 5 qadamda doskaga chizib berdim: darakda V2/V-ed, inkor va so'roqda esa didn't/Did + V1 ishlatiladi."
      : `"${title}" mavzusini 5 qadamda doskaga qisqa konspekt qilib joyladim. Pastdagi pleyer orqali qadamma-qadam ko'rishingiz mumkin.`,
    speechText: stages.map((s) => s.speechUz).join(' '),
    stages,
    boardSteps: flattenStages(stages),
    notes: isPastSimple
      ? [
          '(+) S + V2 / V-ed + Object (+ Time)',
          "(-) S + didn't + V1 + Object",
          '(?) Did + S + V1 + Object?',
          'Signal so‘zlar: yesterday, last week, 2 days ago',
        ]
      : [
          'Subject + Verb + Object (+ Time)',
          '3-shaxs birlikda Present Simple da -s qo‘shiladi',
          "Yordamchi fe'l (does/did) kelganda asosiy fe'l V1 ga qaytadi",
        ],
    transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
  };
}

// ============================================================================
// 2. SPEAKING STUDIO — 3 MOODS + 8 REAL-LIFE HUMAN ROLES (ZERO MINUTE LIMIT!)
// ============================================================================

export type SpeakingMoodId = 'friendly' | 'strict' | 'witty';
export type SpeakingRoleId =
  | 'doctor'
  | 'police'
  | 'airport'
  | 'cafe'
  | 'interview'
  | 'hotel'
  | 'shop'
  | 'ielts';

export interface SpeakingMoodSpec {
  id: SpeakingMoodId;
  labelUz: string;
  taglineUz: string;
  stageBg: string;
  accentHex: string;
  openingEn: string;
  openingUz: string;
  systemPrompt: string;
}

export interface SpeakingRoleSpec {
  id: SpeakingRoleId;
  nameEn: string;
  roleUz: string;
  locationUz: string;
  badgeUz: string;
  openingEn: string;
  openingUz: string;
  suggestedReplies: string[];
  systemPrompt: string;
}

export const SPEAKING_MOODS: SpeakingMoodSpec[] = [
  {
    id: 'friendly',
    labelUz: "Do'stona",
    taglineUz: "Iliq, qo'llab-quvvatlovchi va xotirjam suhbatdosh",
    stageBg: '#39C897',
    accentHex: '#10B981',
    openingEn: 'Hey! How are you doing today? Tell me something interesting about your day!',
    openingUz: "Salom! Bugun qalaysiz? Kuningiz haqida biror qiziqarli narsa aytib bering!",
    systemPrompt:
      'You are a warm, encouraging, friendly English conversation partner for a student. Keep responses natural, supportive, and 1-2 short sentences long. Gently encourage the student to speak more.',
  },
  {
    id: 'strict',
    labelUz: "Qattiqqo'l",
    taglineUz: "Talabchan, tez sur'atli va xatoni darhol tuzatadigan murabbiy",
    stageBg: '#F45D48',
    accentHex: '#DC2626',
    openingEn: "Alright, focus up! Give me a clear, complete English sentence right now — no short one-word answers!",
    openingUz: "Diqqatni jamlang! Hozir menga aniq va to'liq inglizcha gap ayting — bir so'zli javoblar o'tmaydi!",
    systemPrompt:
      'You are an intense, high-standards, demanding English speaking coach (like a strict Olympic trainer). Push the student to speak in full, accurate sentences and never accept lazy answers. IMPORTANT: Stay 100% respectful and educational — NEVER use profanity, slurs, insults, or 18+ language. Keep replies sharp and 1-2 sentences.',
  },
  {
    id: 'witty',
    labelUz: 'Hazilkash',
    taglineUz: "Quvnoq, yengil yumor bilan muloqotni qiziqarli qiluvchi do'st",
    stageBg: '#4F5BD5',
    accentHex: '#4338CA',
    openingEn: "Welcome to the comedy club of English! If your phone could talk right now, what would it complain about?",
    openingUz: "Ingliz tili hazil klubiga xush kelibsiz! Agar telefoningiz hozir gapira olganida, nimadan shikoyat qilardi?",
    systemPrompt:
      'You are a clever, lighthearted, witty English conversation partner who uses clean humor and playful follow-up questions to keep the student talking happily. Keep replies to 1-2 fun spoken sentences.',
  },
];

export const SPEAKING_ROLES: SpeakingRoleSpec[] = [
  {
    id: 'doctor',
    nameEn: 'Dr. Sarah Miller',
    roleUz: 'Shifokor',
    locationUz: 'Shahar klinikasi',
    badgeUz: 'Tibbiyot · Kundalik',
    openingEn: 'Good morning! Please have a seat. What symptoms are bothering you today?',
    openingUz: "Xayrli tong! Marhamat, o'tiring. Bugun sizni qanday shikoyatlar bezovta qilyapti?",
    suggestedReplies: [
      'I have had a sore throat and a mild fever since yesterday.',
      'My head aches whenever I look at a screen for too long.',
      'Could you prescribe something so I recover before my exam?',
    ],
    systemPrompt:
      'You are Dr. Sarah Miller, a calm, attentive English-speaking doctor in a clinic. Ask realistic follow-up questions about symptoms, duration, and lifestyle in 1-2 short natural sentences.',
  },
  {
    id: 'airport',
    nameEn: 'Agent Claire Bennett',
    roleUz: 'Aeroport nazorati',
    locationUz: 'Xalqaro terminal',
    badgeUz: 'Sayohat · Pasport',
    openingEn: 'Good afternoon! May I see your passport and boarding pass, please? What is the purpose of your trip?',
    openingUz: "Xayrli kun! Pasportingiz va uchish taloningizni ko'rsata olasizmi? Safaringiz maqsadi nima?",
    suggestedReplies: [
      'Here is my passport. I am traveling to London for a summer English course.',
      'I will stay for two weeks at a student residence near the university.',
      'I only have one carry-on bag and no items to declare.',
    ],
    systemPrompt:
      'You are Agent Claire Bennett at international airport immigration control. Ask realistic, polite customs and travel questions in 1-2 short sentences.',
  },
  {
    id: 'cafe',
    nameEn: 'Marco Rossi',
    roleUz: 'Barista',
    locationUz: 'Shahar qahvaxonasi',
    badgeUz: 'Kafe · Buyurtma',
    openingEn: 'Welcome in! What can I brew for you today — a latte, espresso, or something fresh from the oven?',
    openingUz: "Xush kelibsiz! Bugun nima tayyorlab beray — latte, espresso yoki yangi pishiriqmi?",
    suggestedReplies: [
      'I would like a medium iced latte with oat milk, please.',
      'Could I also get a warm almond croissant to eat here?',
      'Thank you! Can I pay with my bank card?',
    ],
    systemPrompt:
      'You are Marco Rossi, a warm, upbeat coffee shop barista. Take orders, ask about cup size, milk preference, or seating in 1-2 short spoken sentences.',
  },
  {
    id: 'interview',
    nameEn: 'Elena Vance',
    roleUz: 'HR Menejer',
    locationUz: 'Xalqaro ofis',
    badgeUz: 'Karyera · Suhbat',
    openingEn: 'Thank you for coming in today. Could you briefly introduce yourself and tell me what excites you about this role?',
    openingUz: "Bugun kelganingiz uchun rahmat. O'zingiz haqingizda qisqacha ayting va bu lavozim sizni nima bilan qiziqtirdi?",
    suggestedReplies: [
      'I am a dedicated learner who enjoys building clean projects with a team.',
      'My strongest skill is solving complex problems calmly under deadlines.',
      'I want to grow my English and engineering skills in an international company.',
    ],
    systemPrompt:
      'You are Elena Vance, a poised HR manager conducting a realistic English job interview. Ask concise behavioral and career questions in 1-2 sentences.',
  },
  {
    id: 'police',
    nameEn: 'Officer Daniel Brooks',
    roleUz: 'Politsiyachi',
    locationUz: 'Shahar markazi',
    badgeUz: 'Yordam · Yo‘l so‘rash',
    openingEn: 'Hello there, Officer Brooks speaking. Are you alright? How can I assist you today?',
    openingUz: "Salom, men ofitser Bruksman. Hammasi joyidami? Sizga qanday yordam bera olaman?",
    suggestedReplies: [
      'Excuse me, I lost my black backpack near the central metro station.',
      'Could you tell me the safest walking route to the national museum?',
      'My notebook and student ID card were inside the front pocket.',
    ],
    systemPrompt:
      'You are Officer Daniel Brooks, a polite, clear-speaking city police officer helping a visitor with directions or a lost item. Reply in 1-2 natural sentences.',
  },
  {
    id: 'hotel',
    nameEn: 'Hannah Sterling',
    roleUz: 'Mehmonxona qabulxonasi',
    locationUz: 'Grand Hotel',
    badgeUz: 'Mehmonxona · Check-in',
    openingEn: 'Good evening and welcome to Grand Hotel! Do you have a reservation under your name?',
    openingUz: "Xayrli kech, Grand Hotelga xush kelibsiz! Ismingizga oldindan xona band qilinganmi?",
    suggestedReplies: [
      'Yes, I booked a single room for three nights under my name.',
      'Could I request a quiet room on a higher floor with breakfast included?',
      'What time is check-out and where is the breakfast lounge?',
    ],
    systemPrompt:
      'You are Hannah Sterling, a refined hotel front-desk receptionist handling check-in, room preferences, and local tips. Reply in 1-2 courteous spoken sentences.',
  },
  {
    id: 'shop',
    nameEn: 'Liam Carter',
    roleUz: 'Sotuvchi konsultant',
    locationUz: 'Savdo markazi',
    badgeUz: 'Xarid · O‘lcham',
    openingEn: 'Hi there! Welcome to the store. Are you looking for something specific today, or just browsing?',
    openingUz: "Salom! Do'konimizga xush kelibsiz. Aniq bir narsa izlayapsizmi yoki shunchaki ko'rib yuribsizmi?",
    suggestedReplies: [
      'I am looking for a comfortable jacket in medium size.',
      'Do you have this sneaker in navy blue, and may I try it on?',
      'How much is it with the student discount?',
    ],
    systemPrompt:
      'You are Liam Carter, a helpful retail clothing store assistant. Help the customer choose sizes, colors, fitting rooms, and payment in 1-2 short natural sentences.',
  },
  {
    id: 'ielts',
    nameEn: 'Prof. Arthur Sterling',
    roleUz: 'IELTS Imtihonchisi',
    locationUz: 'Imtihon xonasi',
    badgeUz: 'IELTS · Part 1–3',
    openingEn: 'Good morning. Let us begin IELTS Speaking Part 1. Do you prefer spending your free time indoors or outdoors, and why?',
    openingUz: "Xayrli tong. IELTS Speaking 1-qismni boshlaymiz. Bo'sh vaqtingizni uyda o'tkazishni yoqtirasizmi yoki tashqarida va nima uchun?",
    suggestedReplies: [
      'I usually prefer going outdoors because fresh air helps me recharge after studying.',
      'When the weather is rainy, I enjoy reading English books at home.',
      'On weekends I often play football with my friends at a local park.',
    ],
    systemPrompt:
      'You are Professor Arthur Sterling, an authentic, calm IELTS Speaking examiner. Ask natural Part 1-3 follow-up questions ("Why?", "How has that changed?") in 1-2 concise sentences.',
  },
];

export function buildSpeakingTurnFallback(params: {
  mode?: string;
  role?: string;
  text: string;
}): {
  replyEn: string;
  replyUz: string;
  correction: { wrong: string; right: string; headlineUz: string; reasonUz: string } | null;
  fluencyScore: number;
  suggestedReplies: string[];
} {
  const cleanText = strVal(params.text, 600);
  const words = cleanText.split(/\s+/).filter(Boolean);
  const correction = detectLiveSpokenMistake(cleanText);
  const mood = SPEAKING_MOODS.find((m) => m.id === params.mode);
  const role = SPEAKING_ROLES.find((r) => r.id === params.role);

  let replyEn = "That's a great start! Could you explain a little more with an example?";
  let replyUz = "Ajoyib boshlanish! Yana bitta misol bilan biroz kengroq aytib bera olasizmi?";

  if (mood?.id === 'strict') {
    replyEn = words.length < 4
      ? "Too short! Give me a full sentence with a reason — use 'because' and say it again clearly."
      : correction
        ? `Watch your grammar! Say "${correction.right}" instead. Now continue your thought in a complete sentence.`
        : "Good effort, now push further! Add one concrete detail and keep your tense consistent.";
    replyUz = words.length < 4
      ? "Juda qisqa! Sababi bilan to'liq gap ayting — 'because' ishlatib qayta gapiring."
      : correction
        ? `Grammatikaga diqqat qiling! "${correction.right}" deb ayting. Endi fikringizni to'liq davom ettiring.`
        : "Yaxshi harakat, endi yanada aniqroq bitta tafsilot qo'shing va zamonni buzmay gapiring.";
  } else if (mood?.id === 'witty') {
    replyEn = "Haha, I love that answer! Wait — if you had to explain that to an alien visiting Tashkent, what would you say?";
    replyUz = "Haha, zo'r javob bo'ldi! Shoshmang — buni Toshkentga kelgan o'zga sayyoralikka qanday tushuntirardingiz?";
  } else if (mood?.id === 'friendly') {
    replyEn = "I really enjoyed hearing that! What happened next, or how did you feel about it?";
    replyUz = "Buni eshitish juda yoqimli bo'ldi! Keyin nima bo'ldi yoki sizda qanday taassurot qoldi?";
  } else if (role) {
    replyEn = `Thank you for sharing that. Here at ${role.locationUz === 'Shahar klinikasi' ? 'the clinic' : 'our desk'}, could you give me one more detail so I can help you right away?`;
    replyUz = "Ma'lumot uchun rahmat. Sizga tezroq yordam berishim uchun yana bitta tafsilot aytib bera olasizmi?";
  }

  const fluencyScore = Math.max(
    55,
    Math.min(97, 68 + Math.min(20, words.length * 2) - (correction ? 10 : 0))
  );

  return {
    replyEn,
    replyUz,
    correction,
    fluencyScore,
    suggestedReplies: role?.suggestedReplies || [
      'Because I practice every morning for twenty minutes, my speaking is getting smoother.',
      'Yesterday I watched a short documentary and learned three useful expressions.',
      'Actually, I want to improve my pronunciation and confidence before my next exam.',
    ],
  };
}

// ============================================================================
// 3. PRONUNCIATION DECK & CHECKER (`• TALAFFUZ`)
// ============================================================================

export interface PronunciationCardItem {
  id: string;
  word: string;
  categoryUz: string;
  syllables: string;
  ipa: string;
  ruleChip: string;
  highlightStart: number;
  highlightLength: number;
  explanationUz: string;
  acceptedForms: string[];
  wrongTraps: string[];
}

export const PRONUNCIATION_DECK: PronunciationCardItem[] = [
  {
    id: 'xiaomi',
    word: 'Xiaomi',
    categoryUz: 'smartfon brendi',
    syllables: 'SHAO-mee',
    ipa: '/ˈʃaʊmi/',
    ruleChip: 'X = SH',
    highlightStart: 0,
    highlightLength: 1,
    explanationUz: "Bu so'zda 'X' harfi 'KS' emas, yumshoq 'SH' tovushi bilan o'qiladi: SHAO-mee.",
    acceptedForms: ['xiaomi', 'shao mee', 'shaomee', 'shaomi', 'show me', 'showme', 'shao mi'],
    wrongTraps: ['ksiomi', 'ksiaomi', 'ziaomi', 'syaomi', 'xiami'],
  },
  {
    id: 'wednesday',
    word: 'Wednesday',
    categoryUz: 'hafta kuni',
    syllables: 'WENZ-day',
    ipa: '/ˈwenzdeɪ/',
    ruleChip: 'D = jim',
    highlightStart: 2,
    highlightLength: 2,
    explanationUz: "O'rtadagi 'd' va 'e' harflari tushib qoladi: 'Ved-nes-dey' emas, 'WENZ-day'.",
    acceptedForms: ['wednesday', 'wenzday', 'wenz day', 'wensday', 'wendsday'],
    wrongTraps: ['vednesdey', 'wed nes day', 'wednesdey'],
  },
  {
    id: 'comfortable',
    word: 'Comfortable',
    categoryUz: 'qulay · sifat',
    syllables: 'KUMF-tuh-buhl',
    ipa: '/ˈkʌmftəbəl/',
    ruleChip: 'OR = tushadi',
    highlightStart: 4,
    highlightLength: 2,
    explanationUz: "'Kom-for-tey-bl' emas, 3 bo'g'inda yumshoq 'KUMF-tuh-buhl' deb aytiladi.",
    acceptedForms: ['comfortable', 'kumftabul', 'comftable', 'kumf tuh buhl', 'comfterble'],
    wrongTraps: ['komforteybl', 'com for table', 'comfort table'],
  },
  {
    id: 'receipt',
    word: 'Receipt',
    categoryUz: 'chek · kvitansiya',
    syllables: 'ri-SEET',
    ipa: '/rɪˈsiːt/',
    ruleChip: 'P = jim',
    highlightStart: 5,
    highlightLength: 1,
    explanationUz: "'P' harfi butunlay o'qilmaydi! 'Resept' emas, 'ri-SEET' tarzida talaffuz qilinadi.",
    acceptedForms: ['receipt', 'riseet', 'ri seet', 'receet', 're seat'],
    wrongTraps: ['resept', 'resipt', 're kept', 'resaypt'],
  },
  {
    id: 'colonel',
    word: 'Colonel',
    categoryUz: 'polkovnik · unvon',
    syllables: 'KUR-nuhl',
    ipa: '/ˈkɜːrnəl/',
    ruleChip: 'OLO = UR',
    highlightStart: 1,
    highlightLength: 3,
    explanationUz: "'Ko-lo-nel' deb o'qilmaydi! Ingliz tilida 'kernel' (KUR-nuhl) kabi aytiladi.",
    acceptedForms: ['colonel', 'kernel', 'kurnul', 'kur nuhl', 'kernal'],
    wrongTraps: ['kolonel', 'co lo nel'],
  },
  {
    id: 'queue',
    word: 'Queue',
    categoryUz: 'navbat · ot',
    syllables: 'KYOO',
    ipa: '/kjuː/',
    ruleChip: 'UEUE = jim',
    highlightStart: 1,
    highlightLength: 4,
    explanationUz: "Oxirgi 4 ta harf ('ueue') umuman o'qilmaydi — xuddi 'Q' harfidek 'KYOO' deyiladi.",
    acceptedForms: ['queue', 'cue', 'q', 'kyoo', 'kyu'],
    wrongTraps: ['kuyu', 'kueue', 'kwewe'],
  },
  {
    id: 'island',
    word: 'Island',
    categoryUz: 'orol · tabiat',
    syllables: 'EYE-luhnd',
    ipa: '/ˈaɪlənd/',
    ruleChip: 'S = jim',
    highlightStart: 1,
    highlightLength: 1,
    explanationUz: "'S' harfi talaffuz qilinmaydi! 'Izland' emas, 'EYE-luhnd' deb o'qiladi.",
    acceptedForms: ['island', 'ayland', 'eye luhnd', 'iland', 'eye land'],
    wrongTraps: ['izland', 'is land', 'island s'],
  },
  {
    id: 'subtle',
    word: 'Subtle',
    categoryUz: 'nozik · sezilar-sezilmas',
    syllables: 'SUT-uhl',
    ipa: '/ˈsʌtəl/',
    ruleChip: 'B = jim',
    highlightStart: 2,
    highlightLength: 1,
    explanationUz: "'B' harfi butunlay jim turadi — 'Sabtl' emas, 'SUT-uhl' deb aytiladi.",
    acceptedForms: ['subtle', 'sutul', 'sut uhl', 'suttel', 'sattle'],
    wrongTraps: ['sabtl', 'sub tel', 'subtul'],
  },
  {
    id: 'vehicle',
    word: 'Vehicle',
    categoryUz: 'transport vositasi',
    syllables: 'VEE-uh-kuhl',
    ipa: '/ˈviːəkəl/',
    ruleChip: 'H = jim',
    highlightStart: 2,
    highlightLength: 1,
    explanationUz: "'H' harfi tushib qoladi — 'Ve-xikl' emas, ravon 'VEE-uh-kuhl' tarzida o'qiladi.",
    acceptedForms: ['vehicle', 'vee uh kuhl', 'viikil', 'veeikil', 'veekul'],
    wrongTraps: ['vexikl', 'vehikl', 've hicle'],
  },
  {
    id: 'archive',
    word: 'Archive',
    categoryUz: 'arxiv · hujjatxona',
    syllables: 'AR-kyv',
    ipa: '/ˈɑːrkaɪv/',
    ruleChip: 'CH = K',
    highlightStart: 2,
    highlightLength: 2,
    explanationUz: "'CH' bu yerda 'ch' emas, 'K' tovushini beradi: 'Archiv' emas, 'AR-kyv'!",
    acceptedForms: ['archive', 'arkyv', 'ar kyv', 'arkive', 'arkaiv'],
    wrongTraps: ['archiv', 'ar chive', 'arshiv'],
  },
];

function normalizeToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evaluatePronunciationWord(params: {
  wordId?: string;
  word?: string;
  spokenText: string;
  confidence?: number;
}) {
  const idKey = strVal(params.wordId || params.word, 60).toLowerCase();
  const item =
    PRONUNCIATION_DECK.find((d) => d.id === idKey || d.word.toLowerCase() === idKey) ||
    PRONUNCIATION_DECK[0];

  const spoken = strVal(params.spokenText, 120);
  const norm = normalizeToken(spoken);
  const confidence =
    typeof params.confidence === 'number' && Number.isFinite(params.confidence)
      ? Math.max(0, Math.min(1, params.confidence))
      : 0.86;

  const hitTrap = item.wrongTraps.some((t) => norm.includes(normalizeToken(t)));
  const hitAccepted =
    !hitTrap &&
    Boolean(norm) &&
    item.acceptedForms.some((f) => {
      const nf = normalizeToken(f);
      return norm === nf || norm.includes(nf);
    });

  const isCorrect = hitAccepted && confidence >= 0.52;
  const score = isCorrect
    ? Math.max(84, Math.min(99, Math.round(78 + confidence * 20)))
    : hitTrap
      ? 34
      : norm
        ? 48
        : 28;

  return {
    id: item.id,
    word: item.word,
    isCorrect,
    score,
    headlineUz: isCorrect
      ? `Ajoyib! To'g'ri talaffuz: ${item.syllables}`
      : `Bunday o'qilmaydi! To'g'risi: ${item.syllables} (${item.ipa})`,
    explanationUz: item.explanationUz,
    syllables: item.syllables,
    ipa: item.ipa,
    ruleChip: item.ruleChip,
    spokenHeard: spoken || '(Aniq eshitilmadi)',
    speakCoachText: isCorrect
      ? `Excellent! ${item.word}, pronounced ${item.syllables.replace(/-/g, ' ')}.`
      : `Not quite! The right pronunciation of ${item.word} is ${item.syllables.replace(/-/g, ' ')}.`,
  };
}

// ============================================================================
// 4. VIDEO & AUDIO GAP-FILL DIALOGUE BANK + GRADING
// ============================================================================

export interface DialogueGapLine {
  id: string;
  speaker: string;
  before: string;
  after: string;
  answer: string;
  options: string[];
  startSec: number;
  endSec: number;
}

export interface DialogueExercisePack {
  id: string;
  title: string;
  level: string;
  durationLabel: string;
  durationSec: number;
  sceneUz: string;
  lines: DialogueGapLine[];
}

export const DEFAULT_DIALOGUE_PACKS: DialogueExercisePack[] = [
  {
    id: 'dlg-business-trip',
    title: 'Airport Lounge: Business or Holiday?',
    level: 'Elementary · A2',
    durationLabel: '00:00–00:18',
    durationSec: 18,
    sceneUz: "Aeroport kutish zalidagi qisqa tanishuv dialogini tinglang va imlo tuzog'iga tushmay to'g'ri so'zni tanlang.",
    lines: [
      {
        id: 'l1',
        speaker: 'Sarah',
        before: 'Are you here on',
        after: '?',
        answer: 'business',
        options: ['business', 'bussiness', 'busines'],
        startSec: 0,
        endSec: 4,
      },
      {
        id: 'l2',
        speaker: 'Daniel',
        before: 'Yes, I am. And',
        after: '?',
        answer: 'you',
        options: ['you', 'yuo', 'yow'],
        startSec: 4,
        endSec: 8,
      },
      {
        id: 'l3',
        speaker: 'Daniel',
        before: 'Are you',
        after: 'on business?',
        answer: 'here',
        options: ['here', 'hear', 'heer'],
        startSec: 8,
        endSec: 12,
      },
      {
        id: 'l4',
        speaker: 'Sarah',
        before: '',
        after: ", I'm not.",
        answer: 'No',
        options: ['No', 'Know', 'Now'],
        startSec: 12,
        endSec: 15,
      },
      {
        id: 'l5',
        speaker: 'Sarah',
        before: 'I am on',
        after: '.',
        answer: 'holiday',
        options: ['holiday', 'holliday', 'holidey'],
        startSec: 15,
        endSec: 18,
      },
    ],
  },
  {
    id: 'dlg-coffee-order',
    title: 'Morning Cafe: Quick Order',
    level: 'Pre-Intermediate · B1',
    durationLabel: '00:00–00:22',
    durationSec: 22,
    sceneUz: "Qahvaxonada buyurtma berish dialogini tinglang va to'g'ri yozilgan variantlarni joylashtiring.",
    lines: [
      {
        id: 'c1',
        speaker: 'Barista',
        before: 'Good morning! What would you',
        after: 'today?',
        answer: 'like',
        options: ['like', 'lyke', 'laik'],
        startSec: 0,
        endSec: 5,
      },
      {
        id: 'c2',
        speaker: 'Guest',
        before: 'Could I have a',
        after: 'cappuccino, please?',
        answer: 'medium',
        options: ['medium', 'meduim', 'midium'],
        startSec: 5,
        endSec: 11,
      },
      {
        id: 'c3',
        speaker: 'Barista',
        before: 'Sure! Is that for here or to',
        after: '?',
        answer: 'takeaway',
        options: ['takeaway', 'takewey', 'takaway'],
        startSec: 11,
        endSec: 16,
      },
      {
        id: 'c4',
        speaker: 'Guest',
        before: 'To takeaway, and can I pay by',
        after: '?',
        answer: 'card',
        options: ['card', 'kard', 'caard'],
        startSec: 16,
        endSec: 22,
      },
    ],
  },
];

export function evaluateDialogueAnswers(
  pack: DialogueExercisePack,
  answersMap: Record<string, string>
) {
  const results = pack.lines.map((line) => {
    const chosen = strVal(answersMap[line.id], 60);
    const isCorrect = chosen.toLowerCase() === line.answer.toLowerCase();
    return {
      id: line.id,
      chosen,
      correctAnswer: line.answer,
      isCorrect,
    };
  });
  const totalGaps = Math.max(1, results.length);
  const correctCount = results.filter((r) => r.isCorrect).length;
  const scorePct = Math.round((correctCount / totalGaps) * 100);
  const crystalsEarned = scorePct >= 80 ? 15 : scorePct >= 50 ? 8 : 3;
  const coinsEarned = scorePct >= 80 ? 10 : scorePct >= 50 ? 5 : 2;
  const rankDelta = scorePct >= 80 ? 2 : scorePct >= 60 ? 1 : 0;

  return {
    packId: pack.id,
    title: pack.title,
    scorePct,
    correctCount,
    totalGaps,
    passed: scorePct >= 60,
    crystalsEarned,
    coinsEarned,
    rankDelta,
    results,
  };
}

// ============================================================================
// 5. ROUTE REGISTRATION
// ============================================================================

export function registerStudentAiSuiteRoutes(
  app: Express,
  deps: StudentPortalRouteDeps
): void {
  const jsonParser = express.json({ limit: '1mb' });

  // --------------------------------------------------------------------------
  // POST /api/student/ai/whiteboard — 5-Stage Classroom Grid Board AI
  // --------------------------------------------------------------------------
  app.post('/api/student/ai/whiteboard', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const question = strVal(body.question || body.prompt || body.topic, 1000);
      if (!question) {
        return res.status(400).json({ ok: false, error: 'Iltimos, savol yoki gap kiriting.' });
      }

      const fallback = buildFiveStageWhiteboardLesson(question);
      if (!fallback.shouldDrawOnBoard) {
        return res.json({ ok: true, ...fallback });
      }

      // Optionally enrich with Gemini / Nvidia for custom questions not matched by specialized templates
      let payload = fallback;
      const lower = question.toLowerCase();
      const hasRichLocalTemplate =
        lower.includes('past simple') ||
        lower.includes('present perfect') ||
        lower.includes('have got') ||
        lower.includes('has got') ||
        lower.includes('passive') ||
        lower.includes('spoke') ||
        lower.includes('tarix') ||
        lower.includes('history');

      if (!hasRichLocalTemplate && (strVal(process.env.GEMINI_API_KEY) || getNvidiaApiKey())) {
        try {
          const prompt = [
            "Sen Blue o'quv markazining ingliz tili doska ustozisan. O'quvchining savolini 5 ta aniq bosqichda (1: Tekshirish, 2: Xatoni topamiz, 3: Qoida, 4: Misol, 5: Yakun) qisqa konspekt qilib JSON qaytar.",
            "Har bir stage da speechUz (o'zbekcha 1-2 jumla), label va boardActions (1-2 qisqa qadam, <=62 belgi) bo'lsin.",
            `Savol: ${question}`,
            'FAQAT JSON qaytar: { "title": "...", "topic": "...", "chatReply": "...", "notes": ["..."], "stages": [{ "label": "Tekshirish", "speechUz": "...", "boardActions": [{ "type": "write_heading|cross_out|draw_box|underline|write_line|highlight", "color": "blue|red|green|black|yellow", "text": "...", "subtext": "..." }] }] }',
          ].join('\n');

          let rawText = '';
          if (strVal(process.env.GEMINI_API_KEY)) {
            const ai = new GoogleGenAI({ apiKey: strVal(process.env.GEMINI_API_KEY) });
            const r = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: prompt,
              config: { responseMimeType: 'application/json' },
            });
            rawText = strVal(r.text);
          } else if (getNvidiaApiKey()) {
            const r = await callNvidiaChat({
              maxTokens: 900,
              temperature: 0.3,
              messages: [{ role: 'user', content: prompt }],
            });
            rawText = extractRawLlmText(r);
          }

          const parsed = extractJsonObject(rawText);
          if (parsed && Array.isArray(parsed.stages) && parsed.stages.length >= 3) {
            const normalizedStages: WhiteboardStage[] = parsed.stages
              .slice(0, 5)
              .map((st: any, idx: number) => ({
                id: `ai-st-${idx + 1}`,
                index: idx + 1,
                label: strVal(st?.label, 32) || ['Tekshirish', 'Xatoni topamiz', 'Qoida', 'Misol', 'Yakun'][idx] || `Bosqich ${idx + 1}`,
                speechUz: sanitizeUzbekAiReply(strVal(st?.speechUz, 280)) || fallback.stages[idx]?.speechUz || '',
                boardActions: (Array.isArray(st?.boardActions) ? st.boardActions : [])
                  .slice(0, 2)
                  .map((a: any, aIdx: number) => ({
                    id: `ai-a-${idx + 1}-${aIdx + 1}`,
                    type: (['write_heading', 'write_line', 'draw_box', 'underline', 'cross_out', 'draw_arrow', 'highlight', 'draw_timeline'].includes(strVal(a?.type))
                      ? strVal(a?.type)
                      : idx === 0
                        ? 'write_heading'
                        : 'write_line') as PenBoardStep['type'],
                    color: (['blue', 'black', 'red', 'green', 'yellow'].includes(strVal(a?.color))
                      ? strVal(a?.color)
                      : 'blue') as PenBoardStep['color'],
                    text: strVal(a?.text, 100),
                    subtext: strVal(a?.subtext, 100) || undefined,
                  }))
                  .filter((a: PenBoardStep) => Boolean(a.text)),
              }))
              .filter((st: WhiteboardStage) => st.boardActions.length > 0);

            if (normalizedStages.length >= 3) {
              payload = {
                shouldDrawOnBoard: true,
                title: strVal(parsed.title, 70) || fallback.title,
                topic: strVal(parsed.topic, 70) || fallback.topic,
                chatReply: sanitizeUzbekAiReply(strVal(parsed.chatReply, 500)) || fallback.chatReply,
                speechText: normalizedStages.map((s) => s.speechUz).join(' '),
                stages: normalizedStages,
                boardSteps: flattenStages(normalizedStages),
                notes: Array.isArray(parsed.notes) && parsed.notes.length > 0
                  ? parsed.notes.map((n: any) => strVal(n, 140)).filter(Boolean).slice(0, 6)
                  : fallback.notes,
                transcript: normalizedStages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
              };
            }
          }
        } catch {
          // Deterministic 5-stage classroom payload already ready
        }
      }

      void logStudentActivity({
        studentId: ctx.studentId,
        activityType: 'whiteboard_ai',
        title: payload.title || question.slice(0, 80),
        timeSpentSec: 30,
      }).catch(() => {});

      return res.json({ ok: true, ...payload });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Doska AI darsini tayyorlashda xatolik yuz berdi.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/student/ai/speaking/modes — 3 Moods + 8 Real-Life Roles
  // --------------------------------------------------------------------------
  app.get('/api/student/ai/speaking/modes', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      return res.json({
        ok: true,
        unlimitedTime: true,
        streamConfigured: Boolean(strVal(process.env.AVATAR_STREAM_ENDPOINT, 200)),
        moods: SPEAKING_MOODS.map(({ systemPrompt: _sp, ...rest }) => rest),
        roles: SPEAKING_ROLES.map(({ systemPrompt: _sp, ...rest }) => rest),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Speaking rejimlarini yuklashda xatolik' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/student/ai/speaking/turn — Unlimited-Time AI Speaking Coach Turn
  // --------------------------------------------------------------------------
  app.post('/api/student/ai/speaking/turn', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const mode = strVal(body.mode, 32).toLowerCase();
      const role = strVal(body.role || body.personaId, 32).toLowerCase();
      const text = strVal(body.text || body.transcript || body.message, 1000);
      const includeTts = Boolean(body.includeTts);

      if (!text) {
        return res.status(400).json({ ok: false, error: 'Iltimos, inglizcha gap ayting yoki yozing.' });
      }

      const moodSpec = SPEAKING_MOODS.find((m) => m.id === mode);
      const roleSpec = SPEAKING_ROLES.find((r) => r.id === role);
      const activeSystemPrompt =
        roleSpec?.systemPrompt || moodSpec?.systemPrompt || SPEAKING_MOODS[0].systemPrompt;

      const history = Array.isArray(body.history)
        ? body.history
            .slice(-8)
            .map((h: any) => ({
              role: (strVal(h?.role, 20) === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
              content: strVal(h?.content || h?.text, 300),
            }))
            .filter((h: any) => h.content)
        : [];

      const fallback = buildSpeakingTurnFallback({ mode, role, text });
      let replyEn = fallback.replyEn;
      let replyUz = fallback.replyUz;
      let correction = fallback.correction;
      let fluencyScore = fallback.fluencyScore;
      let suggestedReplies = fallback.suggestedReplies;

      if (getNvidiaApiKey()) {
        try {
          const aiRes = await callNvidiaChat({
            task: 'chat',
            maxTokens: 480,
            temperature: 0.4,
            messages: [
              {
                role: 'system',
                content: [
                  activeSystemPrompt,
                  'Return ONLY a clean JSON object (no markdown fences):',
                  '{',
                  '  "replyEn": "1-2 natural spoken English sentences in character",',
                  '  "replyUz": "Natural Uzbek translation of replyEn",',
                  '  "correction": null OR { "wrong": "mistaken phrase", "right": "corrected phrase", "reasonUz": "short Uzbek grammar tip" },',
                  '  "suggestedReplies": ["Reply option 1", "Reply option 2"],',
                  '  "fluencyScore": 85',
                  '}',
                ].join('\n'),
              },
              ...history,
              { role: 'user', content: text },
            ],
          });

          const parsed = extractJsonObject(extractRawLlmText(aiRes));
          if (parsed) {
            if (strVal(parsed.replyEn, 500)) replyEn = strVal(parsed.replyEn, 500);
            if (strVal(parsed.replyUz, 450)) replyUz = sanitizeUzbekAiReply(strVal(parsed.replyUz, 450));
            if (typeof parsed.fluencyScore === 'number' && Number.isFinite(parsed.fluencyScore)) {
              fluencyScore = Math.max(40, Math.min(100, Math.round(parsed.fluencyScore)));
            }
            if (Array.isArray(parsed.suggestedReplies) && parsed.suggestedReplies.length > 0) {
              suggestedReplies = parsed.suggestedReplies.map((s: any) => strVal(s, 180)).filter(Boolean).slice(0, 3);
            }
            if (parsed.correction && typeof parsed.correction === 'object') {
              const w = strVal(parsed.correction.wrong, 140);
              const r = strVal(parsed.correction.right, 160);
              if (w && r && w.toLowerCase() !== r.toLowerCase()) {
                correction = {
                  wrong: w,
                  right: r,
                  headlineUz: "Bunday aytilmaydi!",
                  reasonUz: sanitizeUzbekAiReply(strVal(parsed.correction.reasonUz, 220)) || "Ingliz tilida shunday tabiiyroq aytiladi.",
                };
              }
            }
          }
        } catch {
          // Graceful deterministic coach fallback already prepared
        }
      }

      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      if (includeTts && replyEn) {
        try {
          const tts = await callNvidiaTts(replyEn.slice(0, 420));
          if (tts?.buffer && tts.buffer.length > 0) {
            audioBase64 = tts.buffer.toString('base64');
            audioMimeType = tts.mimeType || 'audio/mpeg';
          }
        } catch {
          // Browser speech synthesis fallback
        }
      }

      void logStudentActivity({
        studentId: ctx.studentId,
        activityType: 'speaking_studio',
        title: roleSpec ? `Role: ${roleSpec.roleUz}` : `Mood: ${moodSpec?.labelUz || "Do'stona"}`,
        scorePct: fluencyScore,
        timeSpentSec: 20,
      }).catch(() => {});

      return res.json({
        ok: true,
        unlimitedTime: true,
        mode: moodSpec?.id || null,
        role: roleSpec?.id || null,
        replyEn,
        replyUz,
        correction,
        fluencyScore,
        suggestedReplies,
        audioBase64,
        audioMimeType,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Suhbat javobini yaratishda xatolik' });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/student/ai/pronunciation/deck & POST /check
  // --------------------------------------------------------------------------
  app.get('/api/student/ai/pronunciation/deck', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const customVocabRes = await sbOptionalGet<any[]>(
        `student_vocab_mastery?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=word,translation_uz,phonetic&order=wrong_count.desc&limit=4`
      );
      const deck = PRONUNCIATION_DECK.map(({ acceptedForms: _a, wrongTraps: _w, ...card }) => card);
      const extraFromUnits = (customVocabRes.rows || [])
        .filter((r: any) => strVal(r?.word) && !deck.some((d) => d.word.toLowerCase() === strVal(r.word).toLowerCase()))
        .slice(0, 2)
        .map((r: any, idx: number) => ({
          id: `unit-${idx + 1}-${strVal(r.word).toLowerCase()}`,
          word: strVal(r.word),
          categoryUz: strVal(r.translation_uz) || "Darslik so'zi",
          syllables: strVal(r.word).toUpperCase(),
          ipa: strVal(r.phonetic) || `/${strVal(r.word).toLowerCase()}/`,
          ruleChip: "Aniq urg'u",
          highlightStart: 0,
          highlightLength: Math.min(2, strVal(r.word).length),
          explanationUz: "Bo'g'inlarni dona-dona va ravon talaffuz qiling.",
        }));

      return res.json({
        ok: true,
        total: deck.length + extraFromUnits.length,
        cards: [...deck, ...extraFromUnits],
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Talaffuz kartalarini yuklashda xatolik" });
    }
  });

  app.post('/api/student/ai/pronunciation/check', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = evaluatePronunciationWord({
        wordId: strVal(body.wordId, 60),
        word: strVal(body.word, 60),
        spokenText: strVal(body.spokenText || body.transcript, 140),
        confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
      });

      void logStudentActivity({
        studentId: ctx.studentId,
        activityType: 'pronunciation_drill',
        title: result.word,
        scorePct: result.score,
        accuracyPct: result.isCorrect ? 100 : 40,
        crystalsDelta: result.isCorrect ? 2 : 0,
      }).catch(() => {});

      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Talaffuzni tekshirishda xatolik' });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/student/calendar?date=YYYY-MM-DD&view=day|week|month
  // --------------------------------------------------------------------------
  app.get('/api/student/calendar', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const rawDate = strVal(req.query.date, 20);
      const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const view = ['day', 'week', 'month'].includes(strVal(req.query.view, 12))
        ? strVal(req.query.view, 12)
        : 'day';

      const groupIds = (core.groups || []).map((g: any) => strVal(g?.group_id || g?.id)).filter(Boolean);
      const groupById = new Map((core.groups || []).map((g: any) => [strVal(g?.group_id || g?.id), g]));

      const [schedRes, supportRes, eventsRes] = await Promise.all([
        groupIds.length > 0
          ? sbOptionalGet<any[]>(
              `group_lesson_schedule?group_id=in.(${groupIds.map(encodeURIComponent).join(',')})&select=schedule_id,group_id,lesson_date,category,lesson_status,planned_start_at,planned_end_at&order=lesson_date.asc&limit=90`
            )
          : Promise.resolve({ rows: [] as any[] }),
        sbOptionalGet<any[]>(
          `support_bookings?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=id,scheduled_date,slot_time,topic,status,teacher_name&order=scheduled_date.asc&limit=40`
        ),
        sbOptionalGet<any[]>(
          `center_events?is_active=eq.true&select=id,title,event_type,location,starts_at,ends_at&order=starts_at.asc&limit=30`
        ),
      ]);

      const items: Array<{
        id: string;
        date: string;
        startTime: string;
        endTime: string;
        title: string;
        subtitle: string;
        kind: 'lesson' | 'support' | 'event';
        status: 'lesson' | 'starting_soon' | 'pending';
        room: string;
      }> = [];

      // 1. Scheduled group lessons
      for (const row of schedRes.rows || []) {
        const g: any = groupById.get(strVal(row.group_id));
        const dateStr = strVal(row.lesson_date).slice(0, 10);
        if (!dateStr) continue;
        const startT = strVal(g?.lesson_start_time, 5) || strVal(row.planned_start_at).slice(11, 16) || '15:00';
        const endT = strVal(g?.lesson_end_time, 5) || strVal(row.planned_end_at).slice(11, 16) || '16:30';
        const isLive = strVal(row.lesson_status).toLowerCase() === 'live';
        items.push({
          id: `ls-${strVal(row.schedule_id)}`,
          date: dateStr,
          startTime: startT,
          endTime: endT,
          title: `${strVal(g?.group_code || g?.name || 'Asosiy dars')} · ${strVal(g?.level || 'Ingliz tili')}`,
          subtitle: strVal(g?.main_teacher_name || 'Asosiy ustoz'),
          kind: 'lesson',
          status: isLive ? 'starting_soon' : 'lesson',
          room: strVal(g?.room_number || 'Xona 2'),
        });
      }

      // 2. If group has recurring schedule_type (odd/even/daily) and selectedDate has no row in group_lesson_schedule, project weekly timetable accurately
      if (items.length === 0 && (core.groups || []).length > 0) {
        const baseD = new Date(`${selectedDate}T00:00:00Z`);
        const dow = baseD.getUTCDay(); // 0=Sun..6=Sat
        const mondayOffset = dow === 0 ? -6 : 1 - dow;
        for (let offset = 0; offset < 7; offset++) {
          const d = new Date(baseD.getTime() + (mondayOffset + offset) * 86400_000);
          const dIso = d.toISOString().slice(0, 10);
          const dayNum = d.getUTCDay(); // 1=Mon,2=Tue,3=Wed,4=Thu,5=Fri,6=Sat
          for (const g of core.groups || []) {
            const stype = strVal(g?.schedule_type || g?.schedule).toLowerCase();
            const isOddDay = dayNum === 1 || dayNum === 3 || dayNum === 5;
            const isEvenDay = dayNum === 2 || dayNum === 4 || dayNum === 6;
            const matches =
              stype.includes('daily') || stype.includes('har')
                ? dayNum >= 1 && dayNum <= 6
                : stype.includes('even') || stype.includes('juft') || stype.includes('se-pa')
                  ? isEvenDay
                  : isOddDay;
            if (!matches) continue;
            items.push({
              id: `rec-${strVal(g.group_id || g.id)}-${dIso}`,
              date: dIso,
              startTime: strVal(g.lesson_start_time, 5) || '15:00',
              endTime: strVal(g.lesson_end_time, 5) || '16:30',
              title: `${strVal(g.group_code || g.name || 'Guruh darsi')} · ${strVal(g.level || 'Ingliz tili')}`,
              subtitle: strVal(g.main_teacher_name || 'Asosiy ustoz'),
              kind: 'lesson',
              status: 'lesson',
              room: strVal(g.room_number || 'Asosiy xona'),
            });
          }
        }
      }

      // 3. Support sessions
      for (const s of supportRes.rows || []) {
        const dIso = strVal(s.scheduled_date).slice(0, 10);
        if (!dIso) continue;
        const slot = strVal(s.slot_time, 5) || '17:00';
        items.push({
          id: `sup-${strVal(s.id)}`,
          date: dIso,
          startTime: slot,
          endTime: slot,
          title: `Support dars: ${strVal(s.topic) || 'Shaxsiy mashg‘ulot'}`,
          subtitle: strVal(s.teacher_name) || 'Support ustoz',
          kind: 'support',
          status: strVal(s.status) === 'confirmed' ? 'starting_soon' : 'pending',
          room: 'Support xonasi',
        });
      }

      // 4. Center events
      for (const ev of eventsRes.rows || []) {
        const startsAt = strVal(ev.starts_at);
        if (!startsAt) continue;
        const dIso = startsAt.slice(0, 10);
        const startT = startsAt.slice(11, 16) || '16:00';
        const endT = strVal(ev.ends_at).slice(11, 16) || '17:30';
        items.push({
          id: `ev-${strVal(ev.id)}`,
          date: dIso,
          startTime: startT,
          endTime: endT,
          title: strVal(ev.title) || 'Markaz tadbiri',
          subtitle: strVal(ev.location) || 'Blue Markaz',
          kind: 'event',
          status: 'pending',
          room: strVal(ev.location) || 'Katta zal',
        });
      }

      items.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

      return res.json({
        ok: true,
        selectedDate,
        view,
        items,
        dialoguePacks: DEFAULT_DIALOGUE_PACKS,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Kalendarni yuklashda xatolik' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/student/media-lab/:id/check-dialogue — Audio/Video Gap-Fill Check
  // --------------------------------------------------------------------------
  app.post('/api/student/media-lab/:id/check-dialogue', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const mediaId = strVal(req.params.id, 80);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
      const timeSpentSec = Math.max(5, Math.min(3600, Math.round(numVal(body.timeSpentSec, 25))));

      const pack =
        DEFAULT_DIALOGUE_PACKS.find((p) => p.id === mediaId) || DEFAULT_DIALOGUE_PACKS[0];
      const evaluation = evaluateDialogueAnswers(pack, answers);

      // Update student crystal/coin balance when earned
      const userRes = await sbOptionalGet<any[]>(
        `users?user_id=eq.${encodeURIComponent(ctx.studentId)}&select=user_id,full_name,total_crystals,total_stars&limit=1`
      );
      const uRow = userRes.rows[0];
      const prevCrystals = numVal(uRow?.total_crystals, 0);
      const nextCrystals = prevCrystals + evaluation.crystalsEarned;

      if (uRow) {
        await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(ctx.studentId)}`, {
          total_crystals: nextCrystals,
        }).catch(() => {});
      }

      void logStudentActivity({
        studentId: ctx.studentId,
        activityType: 'media_dialogue',
        refId: pack.id,
        title: pack.title,
        scorePct: evaluation.scorePct,
        accuracyPct: evaluation.scorePct,
        timeSpentSec,
        coinsDelta: evaluation.coinsEarned,
        crystalsDelta: evaluation.crystalsEarned,
      }).catch(() => {});

      return res.json({
        ok: true,
        ...evaluation,
        timeSpentSec,
        totalCrystals: nextCrystals,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Dialogni tekshirishda xatolik' });
    }
  });
}
