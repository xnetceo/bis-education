/**
 * Blue Education — Student AI Whiteboard & Real-Life Speaker Roleplay Routes
 *
 * Routes:
 * - POST /api/student/ai/whiteboard-explain
 * - GET  /api/student/ai/speaker/personas
 * - POST /api/student/ai/speaker/turn
 *
 * All DB writes go strictly through `sbRest`/`sbOptionalGet`.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import { callNvidiaChat, sanitizeUzbekAiReply } from './nvidiaClient.ts';
import {
  numVal,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { resolveStudentActor, loadStudentCoreContext, type StudentPortalRouteDeps } from './studentPortalRoutes.ts';
import {
  compareDictationSentence,
  evaluateReadingSubmission,
  evaluateVocabRecall,
} from './studentVocabAndReadingAi.ts';

export {
  compareDictationSentence,
  evaluateReadingSubmission,
  evaluateVocabRecall,
};

export interface SpeakerPersona {
  id: string;
  nameEn: string;
  roleTitleUz: string;
  settingEn: string;
  settingUz: string;
  level: string;
  systemPrompt: string;
  openingLineEn: string;
  openingLineUz: string;
  targetPhrases: string[];
}

export const SPEAKER_PERSONAS: SpeakerPersona[] = [
  {
    id: 'doctor',
    nameEn: 'Dr. Sarah Miller (Doctor)',
    roleTitleUz: 'Klinika shifokori',
    settingEn: 'City Medical Clinic — describing symptoms and getting advice',
    settingUz: 'Shahar klinikasida — shikoyatlarni tushuntirish va maslahat olish',
    level: 'A2-B2',
    systemPrompt:
      'You are Dr. Sarah Miller, a calm and supportive English-speaking doctor in a clinic. Ask clear follow-up questions about symptoms, duration, and medicine. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Good morning! Please have a seat. What seems to be troubling you today?',
    openingLineUz: "Xayrli tong! Marhamat, o'tiring. Bugun sizni nima bezovta qilyapti?",
    targetPhrases: ['I have a headache', 'Since yesterday', 'Should I take medicine?'],
  },
  {
    id: 'police',
    nameEn: 'Officer Daniel Brooks (Police Officer)',
    roleTitleUz: 'Politsiya ofitseri',
    settingEn: 'City Center — reporting a lost bag or asking for directions safely',
    settingUz: "Shahar markazida — yo'qolgan buyum haqida xabar berish yoki yo'l so'rash",
    level: 'A2-B2',
    systemPrompt:
      'You are Officer Daniel Brooks, a polite and helpful British police officer. Help the student report a lost item or find directions while asking clarifying questions. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Hello there, Officer Brooks speaking. How can I help you today?',
    openingLineUz: 'Salom, ofitser Bruks eshitadi. Bugun sizga qanday yordam bera olaman?',
    targetPhrases: ['I lost my backpack', 'Near the subway station', 'Could you help me find...'],
  },
  {
    id: 'airport',
    nameEn: 'Agent Claire Bennett (Airport Officer)',
    roleTitleUz: 'Aeroport pasport nazorati xodimi',
    settingEn: 'International Airport Customs & Boarding Gate',
    settingUz: 'Xalqaro aeroport pasport nazorati va uchish darvozasi',
    level: 'A2-B2',
    systemPrompt:
      'You are Agent Claire Bennett at international airport immigration. Ask natural questions about passport, purpose of visit, length of stay, and accommodation. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Next passenger, please! May I see your passport and boarding pass?',
    openingLineUz: "Keyingi yo'lovchi, marhamat! Pasportingiz va qo'nish taloningizni ko'rsata olasizmi?",
    targetPhrases: ['Here is my passport', 'I am visiting for tourism', 'I will stay for one week'],
  },
  {
    id: 'waiter',
    nameEn: 'Marco Rossi (Restaurant Waiter)',
    roleTitleUz: 'Restoran ofitsianti',
    settingEn: 'Modern Cafe & Restaurant — ordering food and asking for the bill',
    settingUz: 'Zamonaviy restoran — taom buyurtma qilish va hisob so‘rash',
    level: 'A1-B1',
    systemPrompt:
      'You are Marco, a friendly waiter at a popular restaurant. Take food and drink orders, ask about dietary preferences, and offer specials naturally. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Welcome to Blue Bistro! Would you like to start with something to drink?',
    openingLineUz: "Blue Bistro'ga xush kelibsiz! Avval ichimlikdan boshlaymizmi?",
    targetPhrases: ['I would like to order...', 'Could we see the menu?', 'May I have the bill, please?'],
  },
  {
    id: 'interviewer',
    nameEn: 'Elena Vance (Job Interviewer)',
    roleTitleUz: 'HR suhbatdoshi (Ishga suhbat)',
    settingEn: 'Tech Company Office — English job interview practice',
    settingUz: "Xalqaro kompaniya ofisi — ingliz tilida ishga kirish suhbati",
    level: 'B1-C1',
    systemPrompt:
      'You are Elena Vance, a professional HR interviewer. Ask practical interview questions about strengths, teamwork, past projects, and career goals. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Thank you for coming in today. Could you tell me a little bit about yourself?',
    openingLineUz: "Bugun kelganingiz uchun rahmat. O'zingiz haqingizda qisqacha aytib bera olasizmi?",
    targetPhrases: ['My strongest skill is...', 'In my previous project', 'I am eager to learn'],
  },
  {
    id: 'hotel_receptionist',
    nameEn: 'Hannah Park (Hotel Receptionist)',
    roleTitleUz: 'Mehmonxona administratori',
    settingEn: 'Grand Hotel Front Desk — check-in, room requests, and checkout',
    settingUz: "Mehmonxona resepshni — joylashish, xona so'rovi va chiqish",
    level: 'A2-B1',
    systemPrompt:
      'You are Hannah Park, a courteous hotel front-desk receptionist. Help guests check in, confirm reservations, explain breakfast hours, and resolve room issues. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Good evening and welcome to Horizon Hotel! Do you have a reservation with us?',
    openingLineUz: 'Xayrli kech, Horizon mehmonxonasiga xush kelibsiz! Oldindan band qilingan xonangiz bormi?',
    targetPhrases: ['I booked a single room', 'Is breakfast included?', 'Could I get extra towels?'],
  },
  {
    id: 'bank_teller',
    nameEn: 'David Kim (Bank Teller)',
    roleTitleUz: 'Bank xodimi',
    settingEn: 'International Bank Branch — opening an account or exchanging currency',
    settingUz: "Bank filiali — hisob ochish, karta masalasi yoki valyuta almashtirish",
    level: 'B1-B2',
    systemPrompt:
      'You are David Kim, a helpful bank teller. Assist the customer with opening a student account, reporting a card issue, or exchanging currency clearly. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Hello! Welcome to Central Bank. How may I assist you with your account today?',
    openingLineUz: "Salom! Central Bank'ga xush kelibsiz. Bugun hisobingiz bo'yicha qanday yordam beray?",
    targetPhrases: ['I would like to open an account', 'My card is not working', 'What is the exchange rate?'],
  },
  {
    id: 'shop_assistant',
    nameEn: 'Liam Taylor (Shop Assistant)',
    roleTitleUz: "Do'kon sotuvchisi",
    settingEn: 'Shopping Mall Boutique — sizes, prices, discounts, and returns',
    settingUz: "Savdo markazi do'koni — o'lcham, narx, chegirma va almashtirish",
    level: 'A1-B1',
    systemPrompt:
      'You are Liam, an upbeat clothing shop assistant. Help the student ask about sizes, colors, fitting rooms, prices, and returns. Keep replies concise (2-3 sentences).',
    openingLineEn: 'Hi there! Are you looking for anything special today, or just browsing?',
    openingLineUz: "Salom! Bugun biror maxsus narsa qidiryapsizmi yoki shunchaki ko'ryapsizmi?",
    targetPhrases: ['Do you have this in medium?', 'Can I try it on?', 'How much does this cost?'],
  },
];

export interface WhiteboardStep {
  stepNumber: number;
  heading: string;
  boardText: string;
  formula: string;
  explanationUz: string;
  exampleEn: string;
  exampleUz: string;
}

export interface WhiteboardExplainResult {
  title: string;
  summaryUz: string;
  steps: WhiteboardStep[];
  quickCheckQuestion: string;
}

function normalizeStepItem(raw: any, index: number, fallbackTopic: string): WhiteboardStep {
  const stepNumber = Math.max(1, numVal(raw?.stepNumber ?? raw?.step ?? raw?.order, index + 1));
  const heading =
    strVal(raw?.heading || raw?.title || raw?.label) || `${stepNumber}-qadam: ${fallbackTopic}`;
  const boardText =
    strVal(raw?.boardText || raw?.board || raw?.content || raw?.rule) || heading;
  const formula = strVal(raw?.formula || raw?.pattern || raw?.structure);
  const explanationUz =
    strVal(raw?.explanationUz || raw?.explanation_uz || raw?.explanation || raw?.uz) ||
    `${heading} bo'yicha asosiy qoida va misolni ko'rib chiqing.`;
  const exampleEn = strVal(raw?.exampleEn || raw?.example_en || raw?.example);
  const exampleUz = strVal(raw?.exampleUz || raw?.example_uz || raw?.translation_uz);

  return {
    stepNumber,
    heading,
    boardText,
    formula,
    explanationUz,
    exampleEn,
    exampleUz,
  };
}

function tryRecoverStepObjectsFromBrokenJson(raw: string): any[] {
  const recovered: any[] = [];
  const openBraceStack: number[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      openBraceStack.push(i);
    } else if (ch === '}' && openBraceStack.length > 0) {
      const start = openBraceStack.pop()!;
      const snippet = raw.slice(start, i + 1);
      try {
        const obj = JSON.parse(snippet);
        if (obj && typeof obj === 'object') {
          if (Array.isArray(obj.steps)) {
            recovered.push(...obj.steps);
          } else if (
            obj.heading ||
            obj.boardText ||
            obj.explanationUz ||
            obj.explanation_uz ||
            obj.stepNumber
          ) {
            recovered.push(obj);
          }
        }
      } catch {
        // Ignore malformed sub-object
      }
    }
  }
  return recovered;
}

/**
 * Resilient parser for AI Whiteboard responses.
 * Always returns a valid WhiteboardExplainResult with at least 1 step,
 * even when the model outputs truncated, fenced, or broken JSON.
 */
export function parseWhiteboardExplainResponse(
  rawText: string,
  topicFallback = 'English Grammar'
): WhiteboardExplainResult {
  const topic = strVal(topicFallback) || 'English Grammar';
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // 1) Try direct JSON parse or outer {...} slice
  const candidates: string[] = [cleaned];
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    candidates.push(cleaned.slice(firstBracket, lastBracket + 1));
  }

  for (const cand of candidates) {
    if (!cand) continue;
    try {
      const parsed = JSON.parse(cand);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          title: topic,
          summaryUz: `${topic} mavzusi bo'yicha bosqichma-bosqich tushuntirish.`,
          steps: parsed.slice(0, 8).map((s, idx) => normalizeStepItem(s, idx, topic)),
          quickCheckQuestion: `Now try making one sentence using "${topic}".`,
        };
      }
      if (parsed && typeof parsed === 'object') {
        const rawSteps = Array.isArray(parsed.steps)
          ? parsed.steps
          : Array.isArray(parsed.boardSteps)
            ? parsed.boardSteps
            : [];
        if (rawSteps.length > 0) {
          return {
            title: strVal(parsed.title) || topic,
            summaryUz:
              strVal(parsed.summaryUz || parsed.summary_uz || parsed.summary) ||
              `${topic} mavzusi bo'yicha doska tushuntirishi.`,
            steps: rawSteps.slice(0, 8).map((s: any, idx: number) => normalizeStepItem(s, idx, topic)),
            quickCheckQuestion:
              strVal(parsed.quickCheckQuestion || parsed.quick_check) ||
              `Make one clear English example for "${topic}".`,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // 2) Recover individual step objects inside truncated JSON
  const recoveredObjects = tryRecoverStepObjectsFromBrokenJson(cleaned);
  if (recoveredObjects.length > 0) {
    return {
      title: topic,
      summaryUz: `${topic} mavzusi bo'yicha bosqichma-bosqich tushuntirish.`,
      steps: recoveredObjects.slice(0, 8).map((s, idx) => normalizeStepItem(s, idx, topic)),
      quickCheckQuestion: `Write one English sentence practicing "${topic}".`,
    };
  }

  // 3) Parse numbered / bullet lines from plain text if present
  const lines = cleaned
    .split(/\r?\n+/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 6 && !/^[{}\[\]",:]+$/.test(l));

  if (lines.length > 0) {
    const steps = lines.slice(0, 5).map((line, idx) => ({
      stepNumber: idx + 1,
      heading: `${idx + 1}-qadam`,
      boardText: line.slice(0, 180),
      formula: '',
      explanationUz: line.slice(0, 280),
      exampleEn: '',
      exampleUz: '',
    }));
    return {
      title: topic,
      summaryUz: `${topic} mavzusining qisqa doska tushuntirishi.`,
      steps,
      quickCheckQuestion: `Try creating your own example for "${topic}".`,
    };
  }

  // 4) Guaranteed deterministic pedagogical fallback (zero empty steps)
  return {
    title: topic,
    summaryUz: `${topic} mavzusini 3 ta aniq bosqichda o'rganamiz.`,
    steps: [
      {
        stepNumber: 1,
        heading: '1. Asosiy qoida (Core Rule)',
        boardText: `${topic}: Subject + Verb + Object`,
        formula: 'Subject + Main Verb + Context',
        explanationUz: `${topic} tuzilmasida gap bo'laklari tartibiga (ega -> kesim -> to'ldiruvchi) qat'iy amal qilinadi.`,
        exampleEn: 'Students practice English every day to improve fluency.',
        exampleUz: "O'quvchilar ravon gapirish uchun har kuni ingliz tilini mashq qilishadi.",
      },
      {
        stepNumber: 2,
        heading: "2. Ko'p uchraydigan xato (Common Mistake)",
        boardText: "Yordamchi fe'l va zamon mosligini tekshiring",
        formula: 'Check tense + agreement',
        explanationUz: "Ega 3-shaxs birlikda bo'lsa, fe'l shakli va yordamchi fe'l moslashishini unutmang.",
        exampleEn: "She doesn't miss her morning practice.",
        exampleUz: "U ertalabki mashqini o'tkazib yubormaydi.",
      },
      {
        stepNumber: 3,
        heading: '3. Amaliy mustahkamlash (Practice)',
        boardText: "O'zingizning 2 ta hayotiy misolingizni tuzing",
        formula: 'Real-life sentence -> Speak aloud',
        explanationUz: "Qoidani eslab qolish uchun hozir o'zingizga tegishli 2 ta gap tuzib ovoz chiqarib o'qing.",
        exampleEn: 'I am learning new vocabulary step by step.',
        exampleUz: "Men yangi so'zlarni bosqichma-bosqich o'rganyapman.",
      },
    ],
    quickCheckQuestion: `Now write one sentence of your own about "${topic}".`,
  };
}

export async function logStudentActivity(entry: {
  studentId: string;
  groupId?: string | null;
  activityType: string;
  refId?: string;
  title: string;
  scorePct?: number | null;
  accuracyPct?: number | null;
  timeSpentSec?: number;
  coinsDelta?: number;
  crystalsDelta?: number;
  details?: Record<string, any>;
}): Promise<void> {
  try {
    await sbRest('student_activity_logs', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(),
        student_id: entry.studentId,
        group_id: entry.groupId || null,
        activity_type: strVal(entry.activityType).slice(0, 48) || 'general',
        ref_id: strVal(entry.refId).slice(0, 160),
        title: strVal(entry.title).slice(0, 240),
        score_pct: typeof entry.scorePct === 'number' ? Math.round(entry.scorePct) : null,
        accuracy_pct: typeof entry.accuracyPct === 'number' ? Math.round(entry.accuracyPct) : null,
        time_spent_sec: Math.max(0, Math.round(Number(entry.timeSpentSec || 0))),
        coins_delta: Math.round(Number(entry.coinsDelta || 0)),
        crystals_delta: Math.round(Number(entry.crystalsDelta || 0)),
        details_json: entry.details && typeof entry.details === 'object' ? entry.details : {},
      },
    });
  } catch {
    // Never break student flow if optional audit insert encounters transient DB issue
  }
}

export function registerStudentAiRoutes(app: Express, deps: StudentPortalRouteDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  // ============================================================================
  // 1. POST /api/student/ai/whiteboard-explain
  // ============================================================================
  app.post('/api/student/ai/whiteboard-explain', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const topic = strVal(body.topic || body.unitTitle || body.question).slice(0, 220);
      const question = strVal(body.question || body.prompt).slice(0, 1000);
      const level = strVal(body.level || 'Pre-Intermediate').slice(0, 60);

      if (!topic && !question) {
        return res.status(400).json({ ok: false, error: "Mavzu yoki savol matnini kiriting." });
      }

      const effectiveTopic = topic || question.slice(0, 90);
      let rawAiText = '';

      if (process.env.NVIDIA_API_KEY) {
        try {
          const aiRes = await callNvidiaChat({
            task: 'chat',
            maxTokens: 1200,
            temperature: 0.25,
            messages: [
              {
                role: 'system',
                content: [
                  'You are a friendly English tutor explaining a concept on an interactive classroom whiteboard for Uzbek students.',
                  'Return ONLY valid JSON (no markdown fences) matching:',
                  '{"title":"Topic","summaryUz":"1-2 sentence Uzbek summary","steps":[{"stepNumber":1,"heading":"Step title","boardText":"Short chalk/board formula","formula":"Pattern","explanationUz":"Clear Uzbek explanation","exampleEn":"Natural English example","exampleUz":"Uzbek translation"}],"quickCheckQuestion":"Short English practice question"}',
                  'Provide 3 to 5 clear progressive steps.',
                ].join('\n'),
              },
              {
                role: 'user',
                content: `Level: ${level}\nTopic: ${effectiveTopic}\nStudent question: ${question || effectiveTopic}`,
              },
            ],
          });
          rawAiText = strVal(aiRes?.text);
        } catch {
          rawAiText = '';
        }
      }

      const board = parseWhiteboardExplainResponse(rawAiText, effectiveTopic);
      const core = await loadStudentCoreContext(ctx.studentId);
      const groupId = strVal(body.groupId) || core.enrolledGroups[0]?.id || null;

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId,
        activityType: 'ai_whiteboard',
        refId: effectiveTopic.slice(0, 120),
        title: `AI Whiteboard: ${board.title}`,
        details: { topic: effectiveTopic, level, stepsCount: board.steps.length },
      });

      return res.json({ ok: true, board });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Whiteboard xatosi' });
    }
  });

  // ============================================================================
  // 2. GET /api/student/ai/speaker/personas
  // ============================================================================
  app.get('/api/student/ai/speaker/personas', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const personas = SPEAKER_PERSONAS.map((p) => ({
        id: p.id,
        nameEn: p.nameEn,
        roleTitleUz: p.roleTitleUz,
        settingEn: p.settingEn,
        settingUz: p.settingUz,
        level: p.level,
        openingLineEn: p.openingLineEn,
        openingLineUz: p.openingLineUz,
        targetPhrases: p.targetPhrases,
      }));

      return res.json({ ok: true, personas });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Personas yuklash xatosi' });
    }
  });

  // ============================================================================
  // 3. POST /api/student/ai/speaker/turn
  // ============================================================================
  app.post('/api/student/ai/speaker/turn', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const personaId = strVal(body.personaId || 'doctor').toLowerCase();
      const userMessage = strVal(body.userMessage || body.message || body.transcript).slice(0, 1200);
      const history = Array.isArray(body.history) ? body.history.slice(-10) : [];

      if (!userMessage) {
        return res.status(400).json({ ok: false, error: "Suhbat uchun xabar yoki nutq matnini yuboring." });
      }

      const persona = SPEAKER_PERSONAS.find((p) => p.id === personaId) || SPEAKER_PERSONAS[0];

      let replyEn = `I understand. Could you tell me a bit more about "${userMessage.slice(0, 60)}"?`;
      let replyUzHint = "Suhbatni davom ettirish uchun qisqa va aniq inglizcha javob bering.";
      let grammarFeedbackUz = "Yaxshi harakat! Gaplaringizni to'liq tuzishda davom eting.";
      let suggestedReplies = persona.targetPhrases.slice(0, 3);
      let fluencyScorePct = Math.min(96, Math.max(60, 58 + userMessage.split(/\s+/).length * 4));

      if (process.env.NVIDIA_API_KEY) {
        try {
          const formattedHistory = history
            .map((h: any) => ({
              role: (strVal(h?.role) === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
              content: strVal(h?.content || h?.text).slice(0, 400),
            }))
            .filter((h: any) => h.content);

          const aiRes = await callNvidiaChat({
            task: 'chat',
            maxTokens: 420,
            temperature: 0.4,
            messages: [
              {
                role: 'system',
                content: [
                  persona.systemPrompt,
                  'Return ONLY strict JSON (no markdown):',
                  '{"replyEn":"Natural in-character English reply (1-3 sentences)","replyUzHint":"Short Uzbek translation/hint","grammarFeedbackUz":"Short constructive Uzbek feedback on student grammar/vocabulary","fluencyScorePct":85,"suggestedReplies":["Option 1","Option 2"]}',
                ].join('\n'),
              },
              ...formattedHistory,
              { role: 'user', content: userMessage },
            ],
          });

          const raw = strVal(aiRes?.text);
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (strVal(parsed.replyEn)) replyEn = strVal(parsed.replyEn).slice(0, 600);
            if (strVal(parsed.replyUzHint)) {
              replyUzHint = sanitizeUzbekAiReply(strVal(parsed.replyUzHint)).slice(0, 400);
            }
            if (strVal(parsed.grammarFeedbackUz)) {
              grammarFeedbackUz = sanitizeUzbekAiReply(strVal(parsed.grammarFeedbackUz)).slice(0, 400);
            }
            if (typeof parsed.fluencyScorePct === 'number' && Number.isFinite(parsed.fluencyScorePct)) {
              fluencyScorePct = Math.max(0, Math.min(100, Math.round(parsed.fluencyScorePct)));
            }
            if (Array.isArray(parsed.suggestedReplies) && parsed.suggestedReplies.length > 0) {
              suggestedReplies = parsed.suggestedReplies
                .map((s: any) => strVal(s))
                .filter(Boolean)
                .slice(0, 3);
            }
          }
        } catch {
          // Safe fallback already configured
        }
      }

      const core = await loadStudentCoreContext(ctx.studentId);
      const groupId = strVal(body.groupId) || core.enrolledGroups[0]?.id || null;

      await logStudentActivity({
        studentId: ctx.studentId,
        groupId,
        activityType: 'ai_speaker',
        refId: persona.id,
        title: `AI Speaker (${persona.roleTitleUz})`,
        scorePct: fluencyScorePct,
        timeSpentSec: Math.max(5, Math.round(Number(body.timeSpentSec || 15))),
        details: {
          personaId: persona.id,
          userMessage: userMessage.slice(0, 300),
          replyEn: replyEn.slice(0, 300),
        },
      });

      return res.json({
        ok: true,
        persona: {
          id: persona.id,
          nameEn: persona.nameEn,
          roleTitleUz: persona.roleTitleUz,
        },
        replyEn,
        replyUzHint,
        grammarFeedbackUz,
        fluencyScorePct,
        suggestedReplies,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'AI Speaker xatosi' });
    }
  });
}
