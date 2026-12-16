import { callNvidiaChat, callNvidiaTts, sanitizeUzbekAiReply } from './nvidiaClient.ts';
import {
  extractJsonObject,
  extractRawLlmText,
  loadUnitGroundingContext,
  type UnitGroundingContext,
} from './studentAiWhiteboard.ts';

export type SpeakingScenario =
  | 'free_talk'
  | 'ielts_part1'
  | 'ielts_part2'
  | 'ielts_part3'
  | 'daily_life'
  | 'travel'
  | 'job_interview'
  | 'unit_practice';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export interface SpeakingCorrection {
  said: string;
  better: string;
  reasonUz: string;
}

export interface PronunciationTip {
  word: string;
  ipa: string;
  tipUz: string;
}

export interface SpeakingFeedback {
  overallScore: number;
  fluencyScore: number;
  grammarScore: number;
  vocabularyScore: number;
  pronunciationScore: number;
  cefrEstimate: CefrLevel;
  ieltsBandEstimate: number;
  praiseUz: string;
  corrections: SpeakingCorrection[];
  pronunciationTips: PronunciationTip[];
}

export interface SpeakingTurnResponse {
  reply: string;
  replyUz: string;
  followUpQuestion: string;
  feedback: SpeakingFeedback;
  suggestedResponses: string[];
  ttsText: string;
  audioBase64?: string;
  audioMimeType?: string;
  grounded: boolean;
  unitTitle?: string;
  source: 'ai' | 'fallback';
}

export interface SpeakingTurnRequest {
  transcript: string;
  scenario?: SpeakingScenario | string;
  level?: string;
  topic?: string;
  bookId?: string;
  unitNumber?: number;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  includeTts?: boolean;
  studentId?: string;
}

export interface PronunciationDrillItem {
  phrase: string;
  ipa: string;
  stressGuide: string;
  translationUz: string;
  tipUz: string;
}

export interface PronunciationDrillResult {
  title: string;
  focusSound: string;
  coachingNoteUz: string;
  items: PronunciationDrillItem[];
  ttsText: string;
  audioBase64?: string;
  audioMimeType?: string;
  source: 'ai' | 'fallback';
}

const VALID_SCENARIOS = new Set<SpeakingScenario>([
  'free_talk',
  'ielts_part1',
  'ielts_part2',
  'ielts_part3',
  'daily_life',
  'travel',
  'job_interview',
  'unit_practice',
]);

const VALID_CEFR = new Set<CefrLevel>(['A1', 'A2', 'B1', 'B2', 'C1']);

function cleanStr(val: unknown, maxLen = 500): string {
  const s = String(val ?? '').replace(/\s+/g, ' ').trim();
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function cleanUz(val: unknown, maxLen = 600): string {
  const raw = String(val ?? '').trim();
  if (!raw) return '';
  const s = sanitizeUzbekAiReply(raw);
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function clampScore(val: unknown, fallback = 72): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function scoreToCefr(score: number): CefrLevel {
  if (score >= 88) return 'C1';
  if (score >= 76) return 'B2';
  if (score >= 62) return 'B1';
  if (score >= 46) return 'A2';
  return 'A1';
}

function scoreToIeltsBand(score: number): number {
  const raw = 3.5 + (score / 100) * 5.0;
  return Math.max(4.0, Math.min(8.5, Math.round(raw * 2) / 2));
}

export function normalizeScenario(raw: unknown): SpeakingScenario {
  const val = String(raw || '')
    .trim()
    .toLowerCase() as SpeakingScenario;
  return VALID_SCENARIOS.has(val) ? val : 'free_talk';
}

const TRICKY_PRONUNCIATION_BANK: Array<{ re: RegExp; tip: PronunciationTip }> = [
  {
    re: /\b(think|thank|three|through|both|month|birthday)\b/i,
    tip: {
      word: 'think / three',
      ipa: '/θɪŋk/',
      tipUz: "'th' tovushida til uchini yuqori va pastki tishlar orasiga yengil qo'yib, havo chiqaring ('s' emas!).",
    },
  },
  {
    re: /\b(this|that|they|there|weather|mother|brother|the)\b/i,
    tip: {
      word: 'this / they',
      ipa: '/ðɪs/',
      tipUz: "Jarangli 'th' (/ð/) da til uchi tishlar orasida turadi va ovoz paychalari titraydi ('z' yoki 'd' emas).",
    },
  },
  {
    re: /\b(world|work|word|water|want|weekend|watch|weather)\b/i,
    tip: {
      word: 'work / world',
      ipa: '/wɜːrk/',
      tipUz: "'w' tovushida lablarni dumaloq qiling, tish pastki labga tegmasin ('v' bilan adashtirmang).",
    },
  },
  {
    re: /\b(comfortable|vegetable|interesting|different|chocolate)\b/i,
    tip: {
      word: 'comfortable',
      ipa: '/ˈkʌmftəbəl/',
      tipUz: "O'rtadagi bo'g'in yutiladi: 'kom-for-tey-bl' emas, qisqa 'kamf-ta-bl' deb ayting.",
    },
  },
  {
    re: /\b(hour|honest|island|know|listen|often|castle)\b/i,
    tip: {
      word: 'listen / hour',
      ipa: '/ˈlɪsən/',
      tipUz: "Silent letters: 'listen' da 't', 'hour' da 'h', 'island' da 's' harfi talaffuz qilinmaydi.",
    },
  },
  {
    re: /\b(clothes|month|months|sixth|asked)\b/i,
    tip: {
      word: 'clothes',
      ipa: '/kloʊðz/',
      tipUz: "'clothes' so'zi ko'pincha bitta bo'g'inda (/kloʊz/ ga yaqin) yumshoq aytiladi.",
    },
  },
];

export function detectHeuristicCorrections(transcript: string): SpeakingCorrection[] {
  const corrections: SpeakingCorrection[] = [];
  const text = cleanStr(transcript, 1000);
  if (!text) return corrections;

  const rules: Array<{
    re: RegExp;
    build: (m: RegExpMatchArray) => SpeakingCorrection;
  }> = [
    {
      re: /\b(he|she|it)\s+(go|work|play|study|live|like|want|have|do)\b/i,
      build: (m) => {
        const subj = m[1];
        const verb = m[2].toLowerCase();
        const fixedMap: Record<string, string> = {
          go: 'goes',
          do: 'does',
          have: 'has',
          study: 'studies',
        };
        const fixedVerb = fixedMap[verb] || `${verb}s`;
        return {
          said: m[0],
          better: `${subj} ${fixedVerb}`,
          reasonUz: `Present Simple da 3-shaxs birlik (${subj}) bilan fe'lga -s/-es qo'shiladi.`,
        };
      },
    },
    {
      re: /\bi\s+am\s+agree\b/i,
      build: (m) => ({
        said: m[0],
        better: 'I agree',
        reasonUz: "'agree' mustaqil fe'l, oldidan 'am' qo'yilmaydi.",
      }),
    },
    {
      re: /\bi\s+very\s+(like|love|want|enjoy)\b/i,
      build: (m) => ({
        said: m[0],
        better: `I really ${m[1].toLowerCase()}`,
        reasonUz: "Fe'l oldidan 'very' emas, 'really' (yoki gap oxirida 'very much') ishlatiladi.",
      }),
    },
    {
      re: /\bdid\s+(you|he|she|we|they|i)\s+(went|saw|ate|came|did|bought|made|took)\b/i,
      build: (m) => {
        const v1Map: Record<string, string> = {
          went: 'go',
          saw: 'see',
          ate: 'eat',
          came: 'come',
          did: 'do',
          bought: 'buy',
          made: 'make',
          took: 'take',
        };
        const base = v1Map[m[2].toLowerCase()] || m[2].toLowerCase();
        return {
          said: m[0],
          better: `did ${m[1]} ${base}`,
          reasonUz: "Savolda 'did' ishlatilganda asosiy fe'l 1-shaklda (V1) qoladi.",
        };
      },
    },
    {
      re: /\b(i|we|they|you)\s+is\b/i,
      build: (m) => {
        const subj = m[1];
        const verb = subj.toLowerCase() === 'i' ? 'am' : 'are';
        return {
          said: m[0],
          better: `${subj} ${verb}`,
          reasonUz: `'${subj}' egasi bilan 'is' emas, '${verb}' ishlatiladi.`,
        };
      },
    },
    {
      re: /\bmore\s+(better|faster|bigger|easier|cheaper)\b/i,
      build: (m) => ({
        said: m[0],
        better: m[1].toLowerCase(),
        reasonUz: `'${m[1].toLowerCase()}' allaqachon qiyosiy daraja, oldidan 'more' qo'shilmaydi.`,
      }),
    },
    {
      re: /\bi\s+have\s+(\d+)\s+years?\s+old\b/i,
      build: (m) => ({
        said: m[0],
        better: `I am ${m[1]} years old`,
        reasonUz: "Yoshni aytishda 'have' emas, 'to be' (I am ... years old) ishlatiladi.",
      }),
    },
  ];

  for (const rule of rules) {
    const match = text.match(rule.re);
    if (match) {
      corrections.push(rule.build(match));
      if (corrections.length >= 4) break;
    }
  }

  return corrections;
}

export function detectPronunciationTips(transcript: string): PronunciationTip[] {
  const tips: PronunciationTip[] = [];
  for (const entry of TRICKY_PRONUNCIATION_BANK) {
    if (entry.re.test(transcript)) {
      tips.push(entry.tip);
      if (tips.length >= 3) break;
    }
  }
  if (tips.length === 0) {
    tips.push({
      word: 'intonation',
      ipa: '/ˌɪntəˈneɪʃən/',
      tipUz: "Gap oxirida fikringiz tugaganda ohangni biroz pasaytiring, ha/yo'q savollarida esa ko'taring.",
    });
  }
  return tips;
}

export function parseSpeakingTurnResponse(
  rawText: string,
  transcript: string
): Omit<SpeakingTurnResponse, 'grounded' | 'unitTitle' | 'source' | 'audioBase64' | 'audioMimeType'> | null {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return null;

  const reply = cleanStr(parsed.reply || parsed.coachReply, 700);
  if (!reply) return null;

  const replyUz =
    cleanUz(parsed.replyUz || parsed.translationUz, 500) ||
    "Javobingiz qabul qilindi. Quyidagi keyingi savolga batafsilroq javob berib ko'ring.";

  const followUpQuestion =
    cleanStr(parsed.followUpQuestion || parsed.nextQuestion, 260) ||
    'Could you tell me a bit more about that and give an example?';

  const fb = (parsed.feedback && typeof parsed.feedback === 'object' ? parsed.feedback : {}) as Record<
    string,
    any
  >;
  const fluencyScore = clampScore(fb.fluencyScore, 74);
  const grammarScore = clampScore(fb.grammarScore, 72);
  const vocabularyScore = clampScore(fb.vocabularyScore, 73);
  const pronunciationScore = clampScore(fb.pronunciationScore, 75);
  const overallScore = clampScore(
    fb.overallScore,
    Math.round((fluencyScore + grammarScore + vocabularyScore + pronunciationScore) / 4)
  );

  const rawCefr = String(fb.cefrEstimate || '')
    .trim()
    .toUpperCase() as CefrLevel;
  const cefrEstimate: CefrLevel = VALID_CEFR.has(rawCefr) ? rawCefr : scoreToCefr(overallScore);

  const rawBand = Number(fb.ieltsBandEstimate);
  const ieltsBandEstimate =
    Number.isFinite(rawBand) && rawBand >= 3.0 && rawBand <= 9.0
      ? Math.round(rawBand * 2) / 2
      : scoreToIeltsBand(overallScore);

  const corrections: SpeakingCorrection[] = Array.isArray(fb.corrections)
    ? fb.corrections
        .filter((c: any) => c && typeof c === 'object' && cleanStr(c.said, 160) && cleanStr(c.better, 180))
        .slice(0, 4)
        .map((c: any) => ({
          said: cleanStr(c.said, 160),
          better: cleanStr(c.better, 180),
          reasonUz: cleanUz(c.reasonUz || c.reason, 220) || "Tabiiyroq grammatik shakl.",
        }))
    : detectHeuristicCorrections(transcript);

  const pronunciationTips: PronunciationTip[] = Array.isArray(fb.pronunciationTips)
    ? fb.pronunciationTips
        .filter((p: any) => p && typeof p === 'object' && cleanStr(p.word, 80))
        .slice(0, 3)
        .map((p: any) => ({
          word: cleanStr(p.word, 80),
          ipa: cleanStr(p.ipa, 60) || `/${cleanStr(p.word, 30).toLowerCase()}/`,
          tipUz: cleanUz(p.tipUz || p.tip, 220) || "Urg'uli bo'g'inni aniqroq talaffuz qiling.",
        }))
    : detectPronunciationTips(transcript);

  const praiseUz =
    cleanUz(fb.praiseUz || fb.strengths, 300) ||
    "Fikringizni ingliz tilida bemalol bildira oldingiz — gaplaringizni yana bir misol bilan kengaytirsangiz yanada tabiiy eshitiladi.";

  const suggestedResponses = Array.isArray(parsed.suggestedResponses)
    ? parsed.suggestedResponses
        .map((s: any) => cleanStr(s, 200))
        .filter(Boolean)
        .slice(0, 3)
    : [
        'In my opinion, it is very useful because it helps me every day.',
        'For example, last week I practiced this with my friends.',
      ];

  const ttsText =
    cleanStr(parsed.ttsText, 700) ||
    (reply.includes(followUpQuestion) ? reply : `${reply} ${followUpQuestion}`).slice(0, 700);

  return {
    reply,
    replyUz,
    followUpQuestion,
    feedback: {
      overallScore,
      fluencyScore,
      grammarScore,
      vocabularyScore,
      pronunciationScore,
      cefrEstimate,
      ieltsBandEstimate,
      praiseUz,
      corrections,
      pronunciationTips,
    },
    suggestedResponses,
    ttsText,
  };
}

export function buildFallbackSpeakingResponse(
  params: SpeakingTurnRequest,
  grounding?: UnitGroundingContext
): Omit<SpeakingTurnResponse, 'grounded' | 'unitTitle' | 'source' | 'audioBase64' | 'audioMimeType'> {
  const transcript = cleanStr(params.transcript, 900);
  const scenario = normalizeScenario(params.scenario);
  const words = transcript.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const uniqueWords = new Set(words.map((w) => w.toLowerCase().replace(/[^a-z']/g, '')).filter(Boolean));
  const corrections = detectHeuristicCorrections(transcript);
  const pronunciationTips = detectPronunciationTips(transcript);

  const fluencyScore = clampScore(52 + Math.min(34, wordCount * 2.1), 68);
  const grammarScore = clampScore(84 - corrections.length * 11 - (wordCount < 4 ? 10 : 0), 70);
  const vocabularyScore = clampScore(54 + Math.min(34, uniqueWords.size * 2.4), 68);
  const pronunciationScore = clampScore(74 + (wordCount >= 8 ? 6 : 0), 75);
  const overallScore = Math.round(
    (fluencyScore + grammarScore + vocabularyScore + pronunciationScore) / 4
  );

  const scenarioFollowUps: Record<SpeakingScenario, { reply: string; replyUz: string; q: string }> = {
    ielts_part1: {
      reply: "That's a clear answer! You shared a nice personal detail.",
      replyUz: "Aniq javob berdingiz va shaxsiy fikringizni yaxshi ifodaladingiz.",
      q: 'How often do you do this in your free time, and why do you enjoy it?',
    },
    ielts_part2: {
      reply: 'Good progress on your long turn. Try linking your ideas with words like "firstly", "after that", and "as a result".',
      replyUz: "Monologingiz yaxshi boshlandi. Fikrlarni 'firstly', 'after that', 'as a result' bilan bog'lasangiz yanada ravon bo'ladi.",
      q: 'What made this experience memorable for you in the end?',
    },
    ielts_part3: {
      reply: 'You made a thoughtful point. In Part 3, supporting your opinion with a wider social example boosts your score.',
      replyUz: "Yaxshi fikr bildirdingiz. Part 3 da fikringizni jamiyatdan misol bilan mustahkamlash balingizni oshiradi.",
      q: 'Do you think young people today view this differently from older generations?',
    },
    daily_life: {
      reply: 'Sounds interesting! It is great to hear about your daily routine.',
      replyUz: "Qiziqarli! Kundalik hayotingiz haqida eshitish yoqimli.",
      q: 'What part of your day do you usually enjoy the most?',
    },
    travel: {
      reply: 'That sounds like a wonderful travel idea!',
      replyUz: "Ajoyib sayohat rejasi ekan!",
      q: 'Which city or country would you like to visit next, and what would you do there?',
    },
    job_interview: {
      reply: 'Thank you for sharing that. Explaining one specific achievement makes your interview answer much stronger.',
      replyUz: "Rahmat. Suhbatda bitta aniq yutug'ingizni misol keltirish javobingizni kuchaytiradi.",
      q: 'Can you describe a challenge you solved and what you learned from it?',
    },
    unit_practice: {
      reply: grounding?.unitTitle
        ? `Nice job practicing ${grounding.unitTitle}! Let's use one more key phrase from this unit.`
        : 'Nice job practicing your unit topic! Keep building full sentences.',
      replyUz: grounding?.unitTitle
        ? `${grounding.unitTitle} mavzusini yaxshi mashq qilyapsiz! Shu bo'limdan yana bir tayanch iborani ishlatib ko'ramiz.`
        : "Dars mavzusini yaxshi mashq qilyapsiz! To'liq gaplar tuzishda davom eting.",
      q: grounding?.vocabList?.[0]?.word
        ? `Can you make a short sentence using the word "${grounding.vocabList[0].word}"?`
        : 'Can you give one more example from your own life using today’s grammar?',
    },
    free_talk: {
      reply: 'Thanks for sharing your thoughts! You expressed your main idea clearly.',
      replyUz: "Fikringiz bilan o'rtoqlashganingiz uchun rahmat! Asosiy g'oyangiz tushunarli bo'ldi.",
      q: 'Why is that important to you, and can you give a short example?',
    },
  };

  const selected = scenarioFollowUps[scenario];
  const praiseUz =
    corrections.length === 0
      ? wordCount >= 10
        ? "Juda yaxshi! Gaplaringiz ravon va grammatik xatosiz tuzildi."
        : "To'g'ri boshladingiz! Endi javobingizni 2-3 ta gapga kengaytirib ko'ring."
      : `Fikringiz tushunarli chiqdi; ${corrections.length} ta kichik grammatik nuqtani to'g'rilasangiz yanada ravon gapirasiz.`;

  return {
    reply: selected.reply,
    replyUz: selected.replyUz,
    followUpQuestion: selected.q,
    feedback: {
      overallScore,
      fluencyScore,
      grammarScore,
      vocabularyScore,
      pronunciationScore,
      cefrEstimate: scoreToCefr(overallScore),
      ieltsBandEstimate: scoreToIeltsBand(overallScore),
      praiseUz,
      corrections,
      pronunciationTips,
    },
    suggestedResponses: [
      'I usually do this three times a week because it helps me stay focused.',
      'For example, last weekend I spent two hours practicing with my friends.',
      'In my opinion, regular practice is the best way to improve quickly.',
    ],
    ttsText: `${selected.reply} ${selected.q}`,
  };
}

export async function runStudentSpeakingTurn(
  params: SpeakingTurnRequest,
  deps: {
    callChat?: typeof callNvidiaChat;
    callTts?: typeof callNvidiaTts;
    loadGrounding?: typeof loadUnitGroundingContext;
  } = {}
): Promise<SpeakingTurnResponse> {
  const callChat = deps.callChat || callNvidiaChat;
  const callTts = deps.callTts || callNvidiaTts;
  const loadGrounding = deps.loadGrounding || loadUnitGroundingContext;

  const transcript = cleanStr(params.transcript, 1200);
  const scenario = normalizeScenario(params.scenario);
  const level = cleanStr(params.level, 40) || 'A2-B1';
  const topic = cleanStr(params.topic, 160);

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

  if (params.bookId || params.unitNumber || scenario === 'unit_practice') {
    try {
      grounding = await loadGrounding({
        bookId: params.bookId,
        unitNumber: params.unitNumber,
        topic,
        studentId: params.studentId,
      });
    } catch {
      // Non-blocking
    }
  }

  const unitContext = grounding.hasGrounding
    ? [
        '<UNIT_CONTEXT>',
        grounding.unitTitle ? `Unit: ${grounding.unitTitle}` : '',
        grounding.summaryUz ? `Summary: ${grounding.summaryUz}` : '',
        grounding.vocabList.length > 0
          ? `Target Vocabulary: ${grounding.vocabList
              .slice(0, 10)
              .map((v) => v.word)
              .join(', ')}`
          : '',
        '</UNIT_CONTEXT>',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const systemPrompt = [
    'You are an encouraging, skilled English Speaking Coach & Conversation Partner for Uzbek students.',
    `Active speaking scenario: ${scenario}. Student target level: ${level}.${topic ? ` Topic: ${topic}.` : ''}`,
    'Respond naturally in English to keep the conversation flowing, AND give concise, actionable coaching feedback in natural literary Uzbek (Latin script, zero emojis).',
    'Return ONLY a single valid JSON object (no markdown fences) matching this exact schema:',
    '{',
    '  "reply": "Warm 1-2 sentence natural English response acknowledging what the student said",',
    '  "replyUz": "Short Uzbek translation of your English reply",',
    '  "followUpQuestion": "One engaging next English question suitable for the scenario",',
    '  "feedback": {',
    '    "overallScore": 78,',
    '    "fluencyScore": 76,',
    '    "grammarScore": 74,',
    '    "vocabularyScore": 80,',
    '    "pronunciationScore": 78,',
    '    "cefrEstimate": "B1",',
    '    "ieltsBandEstimate": 6.0,',
    '    "praiseUz": "1-2 sentence encouraging Uzbek feedback on strengths",',
    '    "corrections": [',
    '      { "said": "exact phrase with error", "better": "natural corrected phrase", "reasonUz": "short Uzbek grammar reason" }',
    '    ],',
    '    "pronunciationTips": [',
    '      { "word": "tricky word from transcript", "ipa": "/.../", "tipUz": "short Uzbek pronunciation tip" }',
    '    ]',
    '  },',
    '  "suggestedResponses": ["Natural model answer 1", "Natural model answer 2"],',
    '  "ttsText": "Clean combined English reply + follow-up question for text-to-speech"',
    '}',
    'Rules:',
    '- If the student has no grammar errors, return an empty corrections array [].',
    '- Keep corrections focused (max 3), kind, and practical.',
    unitContext,
  ]
    .filter(Boolean)
    .join('\n');

  const history = Array.isArray(params.history)
    ? params.history
        .slice(-6)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && cleanStr(h.content, 360))
        .map((h) => ({ role: h.role, content: cleanStr(h.content, 360) }))
    : [];

  let result: Omit<SpeakingTurnResponse, 'grounded' | 'unitTitle' | 'source' | 'audioBase64' | 'audioMimeType'> | null =
    null;
  let source: 'ai' | 'fallback' = 'fallback';

  try {
    const llmResp = await callChat({
      task: 'chat',
      messages: [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: `Student spoken response: "${transcript}"` },
      ],
      maxTokens: 1100,
      temperature: 0.3,
    });
    const raw = extractRawLlmText(llmResp);
    const parsed = parseSpeakingTurnResponse(raw, transcript);
    if (parsed) {
      result = parsed;
      source = 'ai';
    }
  } catch {
    // Fallback below
  }

  if (!result) {
    result = buildFallbackSpeakingResponse(params, grounding);
    source = 'fallback';
  }

  let audioBase64: string | undefined;
  let audioMimeType: string | undefined;
  if (params.includeTts && result.ttsText) {
    try {
      const tts = await callTts(result.ttsText.slice(0, 500));
      if (tts?.buffer && tts.buffer.length > 0) {
        audioBase64 = tts.buffer.toString('base64');
        audioMimeType = tts.mimeType || 'audio/mpeg';
      }
    } catch {
      // Optional TTS — client smoothly uses Web Speech API
    }
  }

  return {
    ...result,
    audioBase64,
    audioMimeType,
    grounded: grounding.hasGrounding,
    unitTitle: grounding.unitTitle || undefined,
    source,
  };
}

export async function generatePronunciationDrill(
  params: {
    targetText?: string;
    focusSound?: string;
    level?: string;
    bookId?: string;
    unitNumber?: number;
    includeTts?: boolean;
    studentId?: string;
  },
  deps: {
    callChat?: typeof callNvidiaChat;
    callTts?: typeof callNvidiaTts;
    loadGrounding?: typeof loadUnitGroundingContext;
  } = {}
): Promise<PronunciationDrillResult> {
  const callChat = deps.callChat || callNvidiaChat;
  const callTts = deps.callTts || callNvidiaTts;
  const loadGrounding = deps.loadGrounding || loadUnitGroundingContext;

  const targetText = cleanStr(params.targetText, 300);
  const focusSound = cleanStr(params.focusSound, 80) || '/θ/ and /ð/ (th sounds)';
  const level = cleanStr(params.level, 32) || 'A2-B1';

  let grounding: UnitGroundingContext | null = null;
  if (params.bookId || params.unitNumber) {
    try {
      grounding = await loadGrounding({
        bookId: params.bookId,
        unitNumber: params.unitNumber,
        studentId: params.studentId,
      });
    } catch {
      grounding = null;
    }
  }

  const prompt = [
    'Create a short English pronunciation & shadowing drill for an Uzbek student.',
    `Target level: ${level}.`,
    targetText ? `Target text/words to practice: "${targetText}".` : `Focus sound: ${focusSound}.`,
    grounding?.vocabList?.length
      ? `Unit words to include if helpful: ${grounding.vocabList
          .slice(0, 6)
          .map((v) => v.word)
          .join(', ')}.`
      : '',
    'Return ONLY valid JSON:',
    '{',
    '  "title": "Short Uzbek + English drill title",',
    '  "focusSound": "/θ/ /ð/",',
    '  "coachingNoteUz": "1-2 sentence Uzbek mouth/tongue articulation tip",',
    '  "items": [',
    '    { "phrase": "English phrase", "ipa": "/.../", "stressGuide": "CAP-i-tal-ized STRESS", "translationUz": "Uzbek meaning", "tipUz": "short Uzbek tip" }',
    '  ]',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  let parsedResult: Omit<PronunciationDrillResult, 'audioBase64' | 'audioMimeType' | 'source'> | null = null;
  let source: 'ai' | 'fallback' = 'fallback';

  try {
    const resp = await callChat({
      task: 'chat',
      messages: [
        { role: 'system', content: 'You are an expert English phonetics coach. Output strict JSON only.' },
        { role: 'user', content: prompt },
      ],
      maxTokens: 900,
      temperature: 0.25,
    });
    const obj = extractJsonObject(extractRawLlmText(resp));
    if (obj && Array.isArray(obj.items) && obj.items.length > 0) {
      const items: PronunciationDrillItem[] = obj.items
        .filter((it: any) => it && cleanStr(it.phrase, 180))
        .slice(0, 6)
        .map((it: any) => ({
          phrase: cleanStr(it.phrase, 180),
          ipa: cleanStr(it.ipa, 120) || '',
          stressGuide: cleanStr(it.stressGuide, 180) || cleanStr(it.phrase, 180),
          translationUz: cleanUz(it.translationUz, 180) || '',
          tipUz: cleanUz(it.tipUz, 200) || "Urg'uli bo'g'inni aniqroq ayting.",
        }));
      if (items.length > 0) {
        parsedResult = {
          title: cleanUz(obj.title, 120) || 'Talaffuz mashqi',
          focusSound: cleanStr(obj.focusSound, 80) || focusSound,
          coachingNoteUz:
            cleanUz(obj.coachingNoteUz, 320) ||
            "Har bir iborani avval sekin, keyin tabiiy tezlikda ovoz chiqarib 3 marta takrorlang.",
          items,
          ttsText: items.map((i) => i.phrase).join('. '),
        };
        source = 'ai';
      }
    }
  } catch {
    // Fallback below
  }

  if (!parsedResult) {
    const fallbackItems: PronunciationDrillItem[] = targetText
      ? [
          {
            phrase: targetText,
            ipa: `/${targetText.toLowerCase().slice(0, 48)}/`,
            stressGuide: targetText,
            translationUz: "Tanlangan inglizcha iborani aniq urg'u bilan takrorlash",
            tipUz: "So'zlarni dona-dona emas, bir nafasda ravon bog'lab ayting.",
          },
          {
            phrase: 'I think this method is really helpful.',
            ipa: '/aɪ θɪŋk ðɪs ˈmeθəd ɪz ˈrɪəli ˈhelpfəl/',
            stressGuide: 'I THINK this METH-od is REAL-ly HELP-ful.',
            translationUz: "Menimcha, bu usul juda foydali.",
            tipUz: "'think' da jangsiz /θ/, 'this' da jarangli /ð/ tovushiga e'tibor bering.",
          },
        ]
      : [
          {
            phrase: 'I think three things through.',
            ipa: '/aɪ θɪŋk θriː θɪŋz θruː/',
            stressGuide: 'I THINK THREE things THROUGH.',
            translationUz: "Men uchta narsani yaxshilab o'ylab ko'raman.",
            tipUz: "Til uchini tishlar orasiga qo'yib /θ/ tovushini yumshoq chiqaring.",
          },
          {
            phrase: 'This weather is better than yesterday.',
            ipa: '/ðɪs ˈweðər ɪz ˈbetər ðæn ˈjestərdeɪ/',
            stressGuide: 'THIS WEA-ther is BET-ter than YES-ter-day.',
            translationUz: "Bugungi ob-havo kechagidan yaxshiroq.",
            tipUz: "'this' va 'weather' dagi /ð/ tovushini ovoz bilan ayting.",
          },
          {
            phrase: 'We work with wonderful people.',
            ipa: '/wiː wɜːrk wɪð ˈwʌndərfəl ˈpiːpəl/',
            stressGuide: 'We WORK with WON-der-ful PEO-ple.',
            translationUz: "Biz ajoyib insonlar bilan ishlaymiz.",
            tipUz: "'w' harfida lablarni oldinga cho'zib dumaloqlang ('v' demang).",
          },
        ];

    parsedResult = {
      title: targetText ? 'Shaxsiy talaffuz mashqi' : 'Talaffuz va Shadowing mashqi',
      focusSound,
      coachingNoteUz:
        "Ingliz tilida aniq talaffuz uchun urg'uli bo'g'inni balandroq va cho'ziqroq ayting, qolgan bo'g'inlarni yengil o'tkazing.",
      items: fallbackItems,
      ttsText: fallbackItems.map((i) => i.phrase).join('. '),
    };
  }

  let audioBase64: string | undefined;
  let audioMimeType: string | undefined;
  if (params.includeTts && parsedResult.ttsText) {
    try {
      const tts = await callTts(parsedResult.ttsText.slice(0, 500));
      if (tts?.buffer && tts.buffer.length > 0) {
        audioBase64 = tts.buffer.toString('base64');
        audioMimeType = tts.mimeType || 'audio/mpeg';
      }
    } catch {
      // Optional TTS
    }
  }

  return {
    ...parsedResult,
    audioBase64,
    audioMimeType,
    source,
  };
}

export async function synthesizeSpeakerAudio(
  text: string,
  deps: { callTts?: typeof callNvidiaTts } = {}
): Promise<{
  ok: boolean;
  ttsText: string;
  audioBase64?: string;
  mimeType?: string;
  fallbackToBrowserSpeech: boolean;
}> {
  const clean = cleanStr(text, 600);
  const callTts = deps.callTts || callNvidiaTts;
  if (!clean) {
    return { ok: false, ttsText: '', fallbackToBrowserSpeech: true };
  }
  try {
    const res = await callTts(clean);
    if (res?.buffer && res.buffer.length > 0) {
      return {
        ok: true,
        ttsText: clean,
        audioBase64: res.buffer.toString('base64'),
        mimeType: res.mimeType || 'audio/mpeg',
        fallbackToBrowserSpeech: false,
      };
    }
  } catch {
    // Graceful fallback to browser speech synthesis
  }
  return {
    ok: true,
    ttsText: clean,
    fallbackToBrowserSpeech: true,
  };
}
