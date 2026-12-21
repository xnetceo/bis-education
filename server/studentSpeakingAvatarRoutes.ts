/**
 * Blue Education — Student Human Avatar Session & Live Pronunciation Coach Routes
 *
 * Routes:
 * - POST /api/student/avatar/session
 * - POST /api/student/avatar/pronunciation-check
 * - POST /api/student/avatar/speak-turn
 *
 * Tier 1: GPU LivePortrait / MuseTalk (`AVATAR_STREAM_ENDPOINT`) or HeyGen / Simli WebRTC streaming.
 * Tier 2: Three.js WebGL waist-up 3D humanoid (with automatic `.glb` ARKit upgrade if present in `public/avatars/`).
 */

import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import { callNvidiaChat, callNvidiaTts, hasAnyLlmProviderConfigured, sanitizeUzbekAiReply, synthesizeSpeechMultiProvider } from './nvidiaClient.ts';
import { resolveStudentActor } from './studentPortalRoutes.ts';
import { detectHeuristicCorrections, detectPronunciationTips } from './studentAiSpeaker.ts';
import { extractJsonObject, extractRawLlmText } from './studentAiWhiteboard.ts';

export interface StudentSpeakingAvatarRouteDeps {
  verifyBearerWithGo: (authHeader: string | undefined) => Promise<any | null>;
}

export type AvatarPersonaId = 'doctor' | 'police' | 'airport' | 'cafe' | 'interview' | 'ielts';

const PERSONA_ALIASES: Record<string, AvatarPersonaId> = {
  doctor: 'doctor',
  police: 'police',
  airport: 'airport',
  cafe: 'cafe',
  waiter: 'cafe',
  restaurant: 'cafe',
  interview: 'interview',
  interviewer: 'interview',
  hr: 'interview',
  ielts: 'ielts',
};

interface AvatarPersonaSpec {
  id: AvatarPersonaId;
  nameEn: string;
  roleUz: string;
  settingUz: string;
  systemPrompt: string;
  openingEn: string;
  openingUz: string;
  suggestedReplies: string[];
  heygenAvatarId: string;
  simliFaceId: string;
}

const AVATAR_PERSONAS: Record<AvatarPersonaId, AvatarPersonaSpec> = {
  doctor: {
    id: 'doctor',
    nameEn: 'Dr. Sarah Miller',
    roleUz: 'Shifokor · Klinika',
    settingUz: 'Shahar klinikasida shikoyatlarni tushuntirish va tibbiy maslahat olish',
    systemPrompt:
      'You are Dr. Sarah Miller, a warm, articulate English-speaking clinic doctor. Ask clear follow-up questions about symptoms, duration, and daily habits. Keep replies to 1-2 natural spoken sentences.',
    openingEn: 'Good morning! Please take a seat. What brings you into the clinic today?',
    openingUz: "Xayrli tong! Marhamat, o'tiring. Bugun klinikaga nima sababdan keldingiz?",
    suggestedReplies: [
      'I have had a sore throat since yesterday morning.',
      'I feel very tired and have a mild headache.',
      'Could you recommend something to help me recover quickly?',
    ],
    heygenAvatarId: 'Anna_public_3_20240108',
    simliFaceId: 'tmp9i8bbq7c',
  },
  police: {
    id: 'police',
    nameEn: 'Officer Daniel Brooks',
    roleUz: 'Politsiyachi · Shahar markazi',
    settingUz: "Yo'qolgan buyum haqida xabar berish yoki shahar ichida yo'l so'rash",
    systemPrompt:
      'You are Officer Daniel Brooks, a calm, polite British police officer on patrol. Help the student report a lost bag or get safe directions. Keep replies to 1-2 natural spoken sentences.',
    openingEn: 'Hello there, Officer Brooks here. Is everything alright? How can I help you today?',
    openingUz: "Salom, men ofitser Bruksman. Hammasi joyidami? Sizga qanday yordam bera olaman?",
    suggestedReplies: [
      'Excuse me, I lost my backpack near the metro station.',
      'Could you tell me the quickest way to the central museum?',
      'It is a black bag with my notebook and charger inside.',
    ],
    heygenAvatarId: 'Wayne_20240711',
    simliFaceId: 'tmp9i8bbq7c',
  },
  airport: {
    id: 'airport',
    nameEn: 'Agent Claire Bennett',
    roleUz: 'Aeroport nazorati · Terminal',
    settingUz: 'Pasport nazorati, safar maqsadi va uchish darvozasi suhbati',
    systemPrompt:
      'You are Agent Claire Bennett at international airport passport control. Ask polite, realistic immigration questions about travel purpose, stay duration, and luggage. Keep replies to 1-2 natural spoken sentences.',
    openingEn: 'Good afternoon! May I see your passport and boarding pass, please?',
    openingUz: "Xayrli kun! Pasportingiz va qo'nish taloningizni ko'rsata olasizmi?",
    suggestedReplies: [
      'Here is my passport. I am traveling to London for a summer course.',
      'I plan to stay for two weeks at a student residence.',
      'No, I only have one carry-on suitcase with me.',
    ],
    heygenAvatarId: 'Kristin_public_2_20240108',
    simliFaceId: 'tmp9i8bbq7c',
  },
  cafe: {
    id: 'cafe',
    nameEn: 'Marco Rossi',
    roleUz: 'Barista · Kafe',
    settingUz: 'Qahva va desert buyurtma qilish, stol so‘rash va hisob to‘lash',
    systemPrompt:
      'You are Marco Rossi, an upbeat barista and cafe host. Take coffee and pastry orders, ask about milk or sugar preferences, and keep the chat warm and natural in 1-2 spoken sentences.',
    openingEn: 'Welcome in! What can I get started for you today — coffee, tea, or something fresh from the bakery?',
    openingUz: "Xush kelibsiz! Bugun nima buyurtma qilasiz — qahva, choy yoki yangi pishiriqmi?",
    suggestedReplies: [
      'I would like a medium iced latte with oat milk, please.',
      'Could I also get a warm croissant to have here?',
      'Thank you! Can I pay by card?',
    ],
    heygenAvatarId: 'Tyler-incasualsuit-20220721',
    simliFaceId: 'tmp9i8bbq7c',
  },
  interview: {
    id: 'interview',
    nameEn: 'Elena Vance',
    roleUz: 'HR Menejer · Ofis',
    settingUz: 'Xalqaro kompaniyada ingliz tilida ishga kirish suhbati',
    systemPrompt:
      'You are Elena Vance, a poised HR interviewer at an international technology company. Ask practical questions about strengths, teamwork, and goals. Keep replies to 1-2 natural spoken sentences.',
    openingEn: 'Thank you for joining me today. To start off, could you briefly introduce yourself and your main strengths?',
    openingUz: "Bugun suhbatga kelganingiz uchun rahmat. Boshlanishiga o'zingiz va kuchli tomonlaringiz haqida qisqacha aytib bera olasizmi?",
    suggestedReplies: [
      'I am a fast learner who enjoys solving practical problems in a team.',
      'Recently I built a project that improved our workflow speed.',
      'I want to grow my skills in an international environment.',
    ],
    heygenAvatarId: 'Monica_public_2_20240108',
    simliFaceId: 'tmp9i8bbq7c',
  },
  ielts: {
    id: 'ielts',
    nameEn: 'Prof. Arthur Sterling',
    roleUz: 'IELTS Imtihonchisi · Imtihon xonasi',
    settingUz: 'IELTS Speaking Part 1–3 akademik savol-javob simulyatsiyasi',
    systemPrompt:
      'You are Professor Arthur Sterling, a calm, encouraging IELTS Speaking examiner. Ask authentic IELTS Part 1–3 questions and follow up naturally in 1-2 concise sentences.',
    openingEn: 'Good morning. Let us begin Speaking Part 1. Do you live in a house or an apartment, and what do you like most about it?',
    openingUz: "Xayrli tong. IELTS Speaking 1-qismni boshlaymiz. Siz hovlida yashaysizmi yoki kvartirada va uning eng yoqadigan jihati nima?",
    suggestedReplies: [
      'I live in a bright apartment near a park, and I love how peaceful it is.',
      'My favorite room is my study desk because I can focus comfortably there.',
      'In the future, I would like to live in a modern house with a small garden.',
    ],
    heygenAvatarId: 'Eric_public_pro2_20230608',
    simliFaceId: 'tmp9i8bbq7c',
  },
};

export interface PronunciationWordRule {
  word: string;
  syllables: string;
  ipa: string;
  ruleChip: string;
  explanationUz: string;
  acceptedForms: string[];
  wrongTraps: string[];
}

const PRONUNCIATION_RULES: Record<string, PronunciationWordRule> = {
  xiaomi: {
    word: 'Xiaomi',
    syllables: 'SHAO-mee',
    ipa: '/ˈʃaʊmi/',
    ruleChip: 'X = SH',
    explanationUz: "Bu so'zda 'X' harfi 'KS' yoki 'Z' emas, yumshoq 'SH' tovushi bilan o'qiladi.",
    acceptedForms: ['xiaomi', 'shao mee', 'shaomee', 'shaomi', 'show me', 'showme', 'shao mi'],
    wrongTraps: ['ksiomi', 'ksiaomi', 'ziaomi', 'syaomi', 'xiami'],
  },
  wednesday: {
    word: 'Wednesday',
    syllables: 'WENZ-day',
    ipa: '/ˈwenzdeɪ/',
    ruleChip: 'D = jim',
    explanationUz: "O'rtadagi birinchi 'd' va 'e' harflari tushib qoladi: 'Ved-nes-dey' emas, 'WENZ-day' deyiladi.",
    acceptedForms: ['wednesday', 'wenzday', 'wenz day', 'wensday', 'wendsday'],
    wrongTraps: ['vednesdey', 'wed nes day', 'wednesdey'],
  },
  comfortable: {
    word: 'Comfortable',
    syllables: 'KUMF-tuh-buhl',
    ipa: '/ˈkʌmftəbəl/',
    ruleChip: 'OR = tushadi',
    explanationUz: "'Kom-for-tey-bl' emas, 3 bo'g'inda qisqa 'KUMF-tuh-buhl' shaklida talaffuz qilinadi.",
    acceptedForms: ['comfortable', 'kumftabul', 'comftable', 'kumf tuh buhl', 'comfterble'],
    wrongTraps: ['komforteybl', 'com for table', 'comfort table'],
  },
  colonel: {
    word: 'Colonel',
    syllables: 'KUR-nuhl',
    ipa: '/ˈkɜːrnəl/',
    ruleChip: 'OLO = UR',
    explanationUz: "'Ko-lo-nel' deb o'qilmaydi! Ingliz tilida 'kernel' (KUR-nuhl) kabi talaffuz qilinadi.",
    acceptedForms: ['colonel', 'kernel', 'kurnul', 'kur nuhl', 'kernal'],
    wrongTraps: ['kolonel', 'co lo nel', 'colonel l'],
  },
  queue: {
    word: 'Queue',
    syllables: 'KYOO',
    ipa: '/kjuː/',
    ruleChip: 'UEUE = jim',
    explanationUz: "Oxirgi 4 ta harf ('ueue') butunlay o'qilmaydi — xuddi 'Q' harfidek 'KYOO' aytiladi.",
    acceptedForms: ['queue', 'cue', 'q', 'kyoo', 'kyu'],
    wrongTraps: ['kuyu', 'kueue', 'kwewe', 'kuyue'],
  },
  recipe: {
    word: 'Recipe',
    syllables: 'RES-uh-pee',
    ipa: '/ˈresəpi/',
    ruleChip: 'E = EE',
    explanationUz: "Oxirgi 'e' harfi jim emas! 'Resayp' emas, 3 bo'g'inda 'RES-uh-pee' deb o'qiladi.",
    acceptedForms: ['recipe', 'resuhpee', 'res uh pee', 'resipee', 'resipi'],
    wrongTraps: ['resayp', 'resip', 'resep'],
  },
  salmon: {
    word: 'Salmon',
    syllables: 'SAM-uhn',
    ipa: '/ˈsæmən/',
    ruleChip: 'L = jim',
    explanationUz: "'L' harfi talaffuz qilinmaydi — 'Sal-mon' emas, yumshoq 'SAM-uhn' deyiladi.",
    acceptedForms: ['salmon', 'samun', 'sam uhn', 'samon', 'samen'],
    wrongTraps: ['sal mon', 'salmin', 'salman'],
  },
  subtle: {
    word: 'Subtle',
    syllables: 'SUT-uhl',
    ipa: '/ˈsʌtəl/',
    ruleChip: 'B = jim',
    explanationUz: "'B' harfi butunlay tushib qoladi — 'Sabtl' emas, 'SUT-uhl' deb aytiladi.",
    acceptedForms: ['subtle', 'sutul', 'sut uhl', 'suttel', 'sattle'],
    wrongTraps: ['sabtl', 'sub tel', 'subtul'],
  },
  genre: {
    word: 'Genre',
    syllables: 'ZHON-ruh',
    ipa: '/ˈʒɒnrə/',
    ruleChip: 'G = J (yumshoq)',
    explanationUz: "'Gen-re' emas, fransuzcha kelib chiqishiga ko'ra yumshoq 'ZHON-ruh' deb o'qiladi.",
    acceptedForms: ['genre', 'zhonruh', 'zhon ruh', 'jonra', 'zhanra'],
    wrongTraps: ['genre g', 'gen re', 'jenre', 'genri'],
  },
  debris: {
    word: 'Debris',
    syllables: 'duh-BREE',
    ipa: '/dəˈbriː/',
    ruleChip: 'S = jim',
    explanationUz: "Oxirgi 's' harfi aytilmaydi va urg'u 2-bo'g'inga tushadi: 'duh-BREE'.",
    acceptedForms: ['debris', 'duhbree', 'duh bree', 'debree', 'debri'],
    wrongTraps: ['debris s', 'debriss', 'debriz'],
  },
};

function strVal(v: unknown, maxLen = 800): string {
  const s = String(v ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function normalizePersonaId(raw: unknown): AvatarPersonaId {
  const key = strVal(raw, 40).toLowerCase();
  return PERSONA_ALIASES[key] || 'doctor';
}

function normalizeSpeechToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllowedUpstreamUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectLiveSpokenMistake(transcript: string): {
  wrong: string;
  right: string;
  headlineUz: string;
  reasonUz: string;
} | null {
  const text = strVal(transcript, 800);
  if (!text) return null;

  const extraRules: Array<{
    re: RegExp;
    build: (m: RegExpMatchArray) => { wrong: string; right: string; reasonUz: string };
  }> = [
    {
      re: /\b(he|she|it|i|you|we|they)\s+well\s+(writes?|speaks?|plays?|cooks?|drives?|sings?|works?|reads?)\b/i,
      build: (m) => ({
        wrong: m[0],
        right: `${m[1]} ${m[2]} well`,
        reasonUz: "Ingliz tilida 'well' ravishi asosiy fe'ldan oldin emas, keyin qo'yiladi.",
      }),
    },
    {
      re: /\bi\s+am\s+go(ing\s+to\s+home)?\b/i,
      build: (m) => ({
        wrong: m[0],
        right: m[1] ? 'I am going home' : 'I go',
        reasonUz: m[1]
          ? "'home' oldidan 'to' predlogi qo'yilmaydi: 'going home'."
          : "Doimiy odatda 'am' qo'yilmaydi — oddiy 'I go' yoki hozir bo'lsa 'I am going'.",
      }),
    },
    {
      re: /\bgo\s+to\s+home\b/i,
      build: (m) => ({
        wrong: m[0],
        right: 'go home',
        reasonUz: "'home' so'zi oldidan 'to' predlogi ishlatilmaydi.",
      }),
    },
    {
      re: /\b(in|at)\s+(yesterday|tomorrow|today)\b/i,
      build: (m) => ({
        wrong: m[0],
        right: m[2].toLowerCase(),
        reasonUz: "'yesterday', 'today', 'tomorrow' oldidan 'in' yoki 'at' predlogi qo'yilmaydi.",
      }),
    },
    {
      re: /\bshe\s+don'?t\b|\bhe\s+don'?t\b|\bit\s+don'?t\b/i,
      build: (m) => {
        const subj = m[0].split(/\s+/)[0];
        return {
          wrong: m[0],
          right: `${subj} doesn't`,
          reasonUz: `3-shaxs birlik (${subj}) bilan 'don't' emas, 'doesn't' ishlatiladi.`,
        };
      },
    },
    {
      re: /\bi\s+have\s+went\b/i,
      build: (m) => ({
        wrong: m[0],
        right: 'I went / I have gone',
        reasonUz: "'have' dan keyin 2-shakl (went) emas, 3-shakl (gone) qo'llanadi.",
      }),
    },
    {
      re: /\b(ksiomi|vednesdey|komforteybl|kolonel|sabtl)\b/i,
      build: (m) => {
        const map: Record<string, { right: string; reasonUz: string }> = {
          ksiomi: { right: 'Xiaomi (SHAO-mee)', reasonUz: "'X' harfi bu so'zda 'SH' deb o'qiladi." },
          vednesdey: { right: 'Wednesday (WENZ-day)', reasonUz: "'Wednesday' so'zida o'rtadagi 'd' o'qilmaydi." },
          komforteybl: { right: 'Comfortable (KUMF-tuh-buhl)', reasonUz: "Qisqa 3 bo'g'inda 'KUMF-tuh-buhl' deyiladi." },
          kolonel: { right: 'Colonel (KUR-nuhl)', reasonUz: "'Colonel' so'zi 'KUR-nuhl' tarzida o'qiladi." },
          sabtl: { right: 'Subtle (SUT-uhl)', reasonUz: "'Subtle' so'zidagi 'b' harfi jim turadi." },
        };
        const hit = map[m[1].toLowerCase()];
        return {
          wrong: m[0],
          right: hit.right,
          reasonUz: hit.reasonUz,
        };
      },
    },
  ];

  for (const rule of extraRules) {
    const match = text.match(rule.re);
    if (match) {
      const built = rule.build(match);
      return {
        wrong: built.wrong,
        right: built.right,
        headlineUz: "Bunday aytilmaydi!",
        reasonUz: built.reasonUz,
      };
    }
  }

  const sharedCorrections = detectHeuristicCorrections(text);
  if (sharedCorrections.length > 0) {
    const first = sharedCorrections[0];
    return {
      wrong: first.said,
      right: first.better,
      headlineUz: "Bunday aytilmaydi!",
      reasonUz: first.reasonUz,
    };
  }

  return null;
}

export function evaluatePronunciationAttempt(params: {
  word: string;
  spokenText: string;
  targetSyllables?: string;
  targetIpa?: string;
  ruleChip?: string;
  confidence?: number;
}): {
  isCorrect: boolean;
  score: number;
  headlineUz: string;
  explanationUz: string;
  correctSyllables: string;
  ipa: string;
  ruleChip: string;
  spokenHeard: string;
  speakCoachText: string;
} {
  const cleanWord = strVal(params.word, 60);
  const key = cleanWord.toLowerCase();
  const rule = PRONUNCIATION_RULES[key];
  const spokenHeard = strVal(params.spokenText, 120);
  const normalizedSpoken = normalizeSpeechToken(spokenHeard);

  const correctSyllables = rule?.syllables || strVal(params.targetSyllables, 80) || cleanWord.toUpperCase();
  const ipa = rule?.ipa || strVal(params.targetIpa, 60) || `/${key}/`;
  const ruleChip = rule?.ruleChip || strVal(params.ruleChip, 40) || 'Aniq urg‘u';
  const explanationUz =
    rule?.explanationUz ||
    `To'g'ri urg'u va bo'g'in ajratish bilan "${correctSyllables}" tarzida aniq talaffuz qiling.`;

  const confidence = typeof params.confidence === 'number' && Number.isFinite(params.confidence)
    ? Math.max(0, Math.min(1, params.confidence))
    : 0.85;

  const isExplicitTrap =
    Boolean(rule) &&
    rule.wrongTraps.some((trap) => normalizedSpoken.includes(normalizeSpeechToken(trap)));

  const matchesAccepted =
    !isExplicitTrap &&
    Boolean(normalizedSpoken) &&
    (rule
      ? rule.acceptedForms.some((form) => {
          const nf = normalizeSpeechToken(form);
          return normalizedSpoken === nf || normalizedSpoken.includes(nf);
        })
      : normalizedSpoken === normalizeSpeechToken(cleanWord) ||
        normalizedSpoken.includes(normalizeSpeechToken(cleanWord)));

  const isCorrect = matchesAccepted && confidence >= 0.52;
  const score = isCorrect
    ? Math.max(82, Math.min(99, Math.round(78 + confidence * 20)))
    : isExplicitTrap
      ? 36
      : normalizedSpoken
        ? 48
        : 30;

  if (isCorrect) {
    return {
      isCorrect: true,
      score,
      headlineUz: `Ajoyib! To'g'ri talaffuz: ${correctSyllables}`,
      explanationUz,
      correctSyllables,
      ipa,
      ruleChip,
      spokenHeard: spokenHeard || cleanWord,
      speakCoachText: `Great job! ${cleanWord}, pronounced ${correctSyllables.replace(/-/g, ' ')}.`,
    };
  }

  return {
    isCorrect: false,
    score,
    headlineUz: `Bunday o'qilmaydi! To'g'ri talaffuzi: ${correctSyllables}`,
    explanationUz,
    correctSyllables,
    ipa,
    ruleChip,
    spokenHeard: spokenHeard || "(Aniq eshitilmadi)",
    speakCoachText: `Not quite! The correct pronunciation is ${cleanWord}: ${correctSyllables.replace(/-/g, ' ')}.`,
  };
}

export function registerStudentSpeakingAvatarRoutes(
  app: Express,
  deps: StudentSpeakingAvatarRouteDeps
): void {
  const jsonParser = express.json({ limit: '512kb' });

  // ==========================================================================
  // 1. POST /api/student/avatar/session
  // Tier 1: GPU LivePortrait/MuseTalk (`AVATAR_STREAM_ENDPOINT`) or HeyGen/Simli
  // Tier 2: Three.js 3D Waist-Up Humanoid (auto-upgrades if `public/avatars/<id>.glb` exists)
  // ==========================================================================
  app.post('/api/student/avatar/session', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const personaId = normalizePersonaId(body.personaId);
      const spec = AVATAR_PERSONAS[personaId];

      // Tier 1A: Custom 8xGPU LivePortrait / MuseTalk streaming server
      const gpuEndpoint = strVal(process.env.AVATAR_STREAM_ENDPOINT, 300);
      if (gpuEndpoint && isAllowedUpstreamUrl(gpuEndpoint)) {
        try {
          const resp = await fetch(`${gpuEndpoint.replace(/\/$/, '')}/session`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(process.env.AVATAR_STREAM_API_KEY
                ? { Authorization: `Bearer ${process.env.AVATAR_STREAM_API_KEY}` }
                : {}),
            },
            body: JSON.stringify({ personaId, studentId: ctx.studentId }),
            signal: AbortSignal.timeout(4500),
          });
          if (resp.ok) {
            const data: any = await resp.json().catch(() => ({}));
            if (data?.streamUrl || data?.webrtcUrl || data?.token) {
              return res.json({
                ok: true,
                tier: 'video_webrtc',
                provider: 'gpu_liveportrait',
                personaId,
                persona: {
                  id: spec.id,
                  nameEn: spec.nameEn,
                  roleUz: spec.roleUz,
                  openingEn: spec.openingEn,
                  openingUz: spec.openingUz,
                },
                sessionToken: strVal(data.token || data.sessionToken, 500) || null,
                videoStreamUrl: strVal(data.streamUrl || data.webrtcUrl, 500) || null,
                iceServers: Array.isArray(data.iceServers) ? data.iceServers : [],
                glbUrl: null,
              });
            }
          }
        } catch {
          // Gracefully degrade to Tier 2 WebGL 3D avatar if GPU endpoint is offline
        }
      }

      // Tier 1B: HeyGen Streaming Avatar (short-lived token only; never exposes API key)
      const heygenKey = strVal(process.env.HEYGEN_API_KEY, 200);
      if (heygenKey) {
        try {
          const resp = await fetch('https://api.heygen.com/v1/streaming.create_token', {
            method: 'POST',
            headers: {
              'x-api-key': heygenKey,
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(4500),
          });
          if (resp.ok) {
            const data: any = await resp.json().catch(() => ({}));
            const token = strVal(data?.data?.token, 600);
            if (token) {
              return res.json({
                ok: true,
                tier: 'video_webrtc',
                provider: 'heygen',
                personaId,
                avatarId: spec.heygenAvatarId,
                sessionToken: token,
                videoStreamUrl: null,
                glbUrl: null,
                persona: {
                  id: spec.id,
                  nameEn: spec.nameEn,
                  roleUz: spec.roleUz,
                  openingEn: spec.openingEn,
                  openingUz: spec.openingUz,
                },
              });
            }
          }
        } catch {
          // Graceful fallback to Tier 2
        }
      }

      // Tier 1C: Simli Real-Time Video Avatar
      const simliKey = strVal(process.env.SIMLI_API_KEY, 200);
      if (simliKey) {
        try {
          const resp = await fetch('https://api.simli.ai/startAudioToVideoSession', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              apiKey: simliKey,
              faceId: spec.simliFaceId,
              syncAudio: true,
            }),
            signal: AbortSignal.timeout(4500),
          });
          if (resp.ok) {
            const data: any = await resp.json().catch(() => ({}));
            const sessionToken = strVal(data?.session_token || data?.sessionToken, 600);
            if (sessionToken) {
              return res.json({
                ok: true,
                tier: 'video_webrtc',
                provider: 'simli',
                personaId,
                faceId: spec.simliFaceId,
                sessionToken,
                videoStreamUrl: strVal(data?.url, 500) || null,
                glbUrl: null,
                persona: {
                  id: spec.id,
                  nameEn: spec.nameEn,
                  roleUz: spec.roleUz,
                  openingEn: spec.openingEn,
                  openingUz: spec.openingUz,
                },
              });
            }
          }
        } catch {
          // Graceful fallback to Tier 2
        }
      }

      // Tier 2: Instant Three.js WebGL 3D Humanoid Studio
      // Only advertise `glbUrl` when `public/avatars/<personaId>.glb` actually exists on disk (zero 404s!)
      const glbDiskPath = path.resolve(process.cwd(), 'public', 'avatars', `${personaId}.glb`);
      const hasGlbOnDisk = fs.existsSync(glbDiskPath);

      return res.json({
        ok: true,
        tier: 'webgl_3d',
        provider: hasGlbOnDisk ? 'threejs_glb_arkit' : 'threejs_humanoid_rig',
        personaId,
        glbUrl: hasGlbOnDisk ? `/avatars/${personaId}.glb` : null,
        videoStreamUrl: null,
        sessionToken: null,
        persona: {
          id: spec.id,
          nameEn: spec.nameEn,
          roleUz: spec.roleUz,
          settingUz: spec.settingUz,
          openingEn: spec.openingEn,
          openingUz: spec.openingUz,
          suggestedReplies: spec.suggestedReplies,
        },
        capabilities: {
          walkIn: true,
          blinking: true,
          listeningNod: true,
          lipSync: true,
        },
      });
    } catch (err: any) {
      console.error('[Student Avatar Session Error]', String(err?.message || err));
      return res.status(500).json({ ok: false, error: 'Avatar sessiyasini yaratishda xatolik yuz berdi' });
    }
  });

  // ==========================================================================
  // 2. POST /api/student/avatar/pronunciation-check
  // Evaluates spoken pronunciation and returns instant "Bunday o'qilmaydi!" coaching
  // ==========================================================================
  app.post('/api/student/avatar/pronunciation-check', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const word = strVal(body.word, 60);
      if (!word) {
        return res.status(400).json({ ok: false, error: "Tekshirish uchun so'z yuborilishi shart" });
      }

      const evaluation = evaluatePronunciationAttempt({
        word,
        spokenText: strVal(body.spokenText || body.transcript, 140),
        targetSyllables: strVal(body.targetSyllables, 80) || undefined,
        targetIpa: strVal(body.targetIpa, 60) || undefined,
        ruleChip: strVal(body.ruleChip, 40) || undefined,
        confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
      });

      return res.json({ ok: true, ...evaluation });
    } catch (err: any) {
      console.error('[Student Pronunciation Check Error]', String(err?.message || err));
      return res.status(500).json({ ok: false, error: 'Talaffuzni tekshirishda xatolik yuz berdi' });
    }
  });

  // ==========================================================================
  // 3. POST /api/student/avatar/speak-turn
  // Conversational avatar turn + instant "Bunday aytilmaydi -> To'g'risi" card
  // ==========================================================================
  app.post('/api/student/avatar/speak-turn', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const personaId = normalizePersonaId(body.personaId);
      const spec = AVATAR_PERSONAS[personaId];
      const transcript = strVal(body.transcript || body.message || body.userMessage, 1000);
      const level = strVal(body.level, 32) || 'intermediate';
      const includeTts = Boolean(body.includeTts);

      if (!transcript) {
        return res.status(400).json({ ok: false, error: "Inglizcha gap yoki matn yuborilishi shart" });
      }

      const history = Array.isArray(body.history)
        ? body.history
            .slice(-8)
            .map((h: any) => ({
              role: (strVal(h?.role, 20) === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
              content: strVal(h?.content || h?.text, 320),
            }))
            .filter((h: any) => h.content)
        : [];

      let liveCorrection = detectLiveSpokenMistake(transcript);
      const pronunciationTips = detectPronunciationTips(transcript);

      let replyEn = `I see! Thank you for telling me that. Could you share one more detail so I can help you best?`;
      let replyUz = "Tushunarli! Sizga yaxshiroq yordam berishim uchun yana bitta tafsilot aytib bera olasizmi?";
      let suggestedReplies = spec.suggestedReplies.slice(0, 3);
      let fluencyScore = Math.min(96, Math.max(58, 66 + transcript.split(/\s+/).length * 3 - (liveCorrection ? 10 : 0)));

      if (hasAnyLlmProviderConfigured()) {
        try {
          const aiResp = await callNvidiaChat({
            task: 'chat',
            maxTokens: 520,
            temperature: 0.35,
            messages: [
              {
                role: 'system',
                content: [
                  spec.systemPrompt,
                  `Student English level: ${level}.`,
                  'If the student made ANY grammar, word-order, or vocabulary error in their English sentence, populate "liveCorrection" with exact wrong phrase, natural corrected phrase, and short Uzbek explanation. If their sentence is completely natural and correct, set "liveCorrection": null.',
                  'Return ONLY a single strict JSON object (no markdown fences):',
                  '{',
                  '  "replyEn": "Natural 1-2 sentence in-character English reply",',
                  '  "replyUz": "Natural Uzbek translation of replyEn",',
                  '  "liveCorrection": null OR { "wrong": "exact mistaken phrase", "right": "natural corrected phrase", "reasonUz": "short clear Uzbek rule" },',
                  '  "suggestedReplies": ["Natural next reply 1", "Natural next reply 2"],',
                  '  "fluencyScore": 84',
                  '}',
                ].join('\n'),
              },
              ...history,
              { role: 'user', content: transcript },
            ],
          });

          const parsed = extractJsonObject(extractRawLlmText(aiResp));
          if (parsed) {
            if (strVal(parsed.replyEn, 500)) replyEn = strVal(parsed.replyEn, 500);
            if (strVal(parsed.replyUz, 450)) replyUz = sanitizeUzbekAiReply(strVal(parsed.replyUz, 450));
            if (Array.isArray(parsed.suggestedReplies) && parsed.suggestedReplies.length > 0) {
              suggestedReplies = parsed.suggestedReplies
                .map((s: any) => strVal(s, 180))
                .filter(Boolean)
                .slice(0, 3);
            }
            if (typeof parsed.fluencyScore === 'number' && Number.isFinite(parsed.fluencyScore)) {
              fluencyScore = Math.max(40, Math.min(100, Math.round(parsed.fluencyScore)));
            }
            if (parsed.liveCorrection && typeof parsed.liveCorrection === 'object') {
              const w = strVal(parsed.liveCorrection.wrong, 160);
              const r = strVal(parsed.liveCorrection.right, 180);
              const reason = sanitizeUzbekAiReply(strVal(parsed.liveCorrection.reasonUz, 240));
              if (w && r && w.toLowerCase() !== r.toLowerCase()) {
                liveCorrection = {
                  wrong: w,
                  right: r,
                  headlineUz: "Bunday aytilmaydi!",
                  reasonUz: reason || "Ingliz tilida bu fikr mana shunday tabiiyroq aytiladi.",
                };
              }
            }
          }
        } catch {
          // Safe fallback already prepared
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
          // Optional cloud TTS — frontend falls back smoothly to Web Speech API
        }
      }

      return res.json({
        ok: true,
        personaId,
        replyEn,
        replyUz,
        ttsText: replyEn,
        liveCorrection,
        pronunciationTips,
        suggestedReplies,
        fluencyScore,
        audioBase64,
        audioMimeType,
      });
    } catch (err: any) {
      console.error('[Student Avatar Speak Turn Error]', String(err?.message || err));
      return res.status(500).json({ ok: false, error: 'Suhbat javobini tayyorlashda xatolik yuz berdi' });
    }
  });
}
