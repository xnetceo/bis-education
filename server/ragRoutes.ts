/**
 * BIS English School — Unified Library RAG, Lesson Unit Scheduler, Homework AI Review
 * & Permanent Supabase Storage Media API Routes.
 *
 * Strictly protected by Bearer authentication and per-teacher isolation (`teacher_id`).
 * Never exposes internal AI model names or database table names in public responses.
 */

import { hasServerDatabaseWriteAccess as __bisHasDb } from './supabaseFallbackHelpers.ts';
import type { Express, Request, Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildSupabaseAuthHeaders, sbRest as sbUnifiedRest } from './supabaseFallbackHelpers.ts';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import { validateUploadedBuffer } from './uploadValidation.ts';
import { ensureAutoHomeworkForGroupUnit } from './autoHomeworkService.ts';
import { broadcastWsEvent } from './wsHub.ts';
import {
  extractTextFromBuffer,
  detectUnitsAndChunkText,
  retrieveTopRagChunks,
  filterChunksByPageRange,
  extractKeyVocabularyFromChunks,
  buildBookPacingSchedule,
  computeHomeworkEvidenceMetrics,
  normalizeAllowedExerciseTypes,
  sanitizeAndValidateQuestions,
  buildGroundedExercisesFromPassages,
  ALL_CLASSROOM_EXERCISE_TYPES,
  isGarbledBinaryText,
  sanitizeExtractedText,
} from './ragEngine.ts';
import {
  extractBookStructureAndPages,
  buildSubUnitsForUnit,
  type ExtractedSubUnit,
} from './bookStructureExtractor.ts';
import { generateClassroomVisual } from './imageGenService.ts';
import {
  callNvidiaChat,
  callNvidiaEmbeddings,
  callNvidiaParseDocument,
  callNvidiaRerank,
  callNvidiaTts,
  getTashkentNow,
  parseMultipartBuffer,
  sanitizeUzbekAiReply,
} from './nvidiaClient.ts';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  uploadBufferToR2Detailed,
  uploadExactDedupBufferToR2,
  getR2PresignedUrl,
  getObjectBufferFromR2,
  deleteObjectFromR2,
  deletePrefixFromR2,
  extractR2KeyFromReference,
  isR2Configured,
  normalizeR2Prefix,
  createR2PresignedPutUrl,
  headObjectInR2,
  testR2Roundtrip,
} from './r2Storage.ts';
import {
  buildDedupObjectKey,
  buildPermanentMediaStreamUrl,
  computeBufferSha256Hex,
  lookupMediaBlobBySha256,
  normalizeSha256Hex,
  recordMediaBlob,
} from './mediaDedupService.ts';
import {
  getGroupUnitProgress,
  listAllGroupUnitProgress,
  upsertGroupUnitProgress,
} from './teacherMemory.ts';
import { formatSupabaseError } from './supabaseFallbackHelpers.ts';
import { emitTeacherNotification } from './notificationScheduler.ts';
import {
  buildCatalogUnitKits,
  getCatalogBookByR2Key,
  getCatalogBookBySlug,
} from '../shared/catalogBooksData.ts';

const execFileAsync = promisify(execFile);

export interface RagRouteDeps {
  uploadsDir: string;
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
  ensureSupabaseBucket: (url: string, serviceKey: string, bucket: string, isPublic?: boolean) => Promise<boolean>;
}

const PRIVATE_MEDIA_BUCKETS = new Set([
  'chat-media',
  'library-books',
  'course-books',
  'catalog-books',
  'homework-files',
  'bis-chat-media',
  'bis-library',
  'bis-avatars',
]);

export function buildFrozenBookUnitKits(params: {
  bookId: string;
  bookTitle: string;
  units: Array<{
    unitNumber: number;
    title?: string;
    label?: string;
    pageStart?: number;
    pageEnd?: number;
    sampleExcerpt?: string;
    subUnits?: ExtractedSubUnit[];
  }>;
  chunks: Array<{ unitNumber: number; pageApprox?: number; contentText: string; keywords?: string[] }>;
}): Array<Record<string, any>> {
  const safeUnits = params.units.length > 0
    ? params.units
    : [{ unitNumber: 1, title: `${params.bookTitle} — Unit 1`, pageStart: 1, pageEnd: 8, sampleExcerpt: '' }];

  const chunksByUnit = new Map<number, typeof params.chunks>();
  for (const ch of params.chunks) {
    const uNum = Math.max(1, Number(ch.unitNumber) || 1);
    const arr = chunksByUnit.get(uNum) || [];
    arr.push(ch);
    chunksByUnit.set(uNum, arr);
  }

  return safeUnits.slice(0, 45).map((u) => {
    const uNum = Math.max(1, Number(u.unitNumber) || 1);
    const unitChunks = chunksByUnit.get(uNum) || [];
    const pageStart = Math.max(1, Number(u.pageStart) || (uNum - 1) * 8 + 1);
    const pageEnd = Math.max(pageStart, Number(u.pageEnd) || pageStart + 7);
    const unitTitle = String(u.title || u.label || `Unit ${uNum}`).trim().slice(0, 220);
    const subUnits =
      Array.isArray(u.subUnits) && u.subUnits.length > 0
        ? u.subUnits
        : buildSubUnitsForUnit({
            unitNumber: uNum,
            unitTitle,
            pageStart,
            pageEnd,
          });

    const vocabSet = new Set<string>();
    for (const ch of unitChunks) {
      for (const kw of ch.keywords || []) {
        const cleanKw = String(kw || '').trim();
        if (cleanKw.length >= 3 && /^[A-Za-z\u0400-\u04FF'-]+$/.test(cleanKw) && vocabSet.size < 16) {
          vocabSet.add(cleanKw);
        }
      }
    }
    const baseWords = Array.from(vocabSet);
    const fallbackWords = ['practice', 'summary', 'dialogue', 'grammar', 'context', 'example', 'review', 'fluency'];
    while (baseWords.length < 6) {
      baseWords.push(fallbackWords[baseWords.length % fallbackWords.length]);
    }

    const frozenVocab = baseWords.slice(0, 14).map((word, idx) => ({
      id: idx + 1,
      word,
      unit: uNum,
      translation_uz: `${unitTitle} faol so‘zi`,
      example: `We use "${word}" accurately when discussing ${unitTitle}.`,
      dictation_sentence: `Write and pronounce "${word}" clearly in context for ${unitTitle}.`,
      prompt: `Use "${word}" in a complete sentence related to ${unitTitle}.`,
    }));

    const rawExcerpt = String(u.sampleExcerpt || unitChunks[0]?.contentText || '');
    const excerpt = sanitizeExtractedText(rawExcerpt)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);

    const w0 = baseWords[0];
    const w1 = baseWords[1];
    const w2 = baseWords[2];
    const w3 = baseWords[3];
    const w4 = baseWords[4];
    const w5 = baseWords[5];

    const standardQuestions = [
      {
        id: `u${uNum}-std-1`,
        type: 'mcq',
        prompt: `Which key term from ${unitTitle} best fits an everyday classroom example?`,
        options: [w0, 'unrelated term', 'random number', 'none of the above'],
        answer: 'A',
        explanation_uz: `"${w0}" — ${unitTitle} (${pageStart}–${pageEnd}-betlar) bo‘limining asosiy atamalaridan biridir.`,
        page_ref: `${pageStart}-bet`,
      },
      {
        id: `u${uNum}-std-2`,
        type: 'mcq',
        prompt: `In ${unitTitle}, choose the word that correctly pairs with "${w1}" in context:`,
        options: [w2, 'yesterdayly', 'walkedly', 'unbook'],
        answer: 'A',
        explanation_uz: `"${w1}" va "${w2}" ushbu bo‘lim mashqlarida birga qo‘llaniladi.`,
        page_ref: `${Math.min(pageEnd, pageStart + 1)}-bet`,
      },
      {
        id: `u${uNum}-std-3`,
        type: 'mcq',
        prompt: `Complete the sentence from ${unitTitle}: "Students should review _____ before the next lesson."`,
        options: [w3, 'nothing at all', 'never write', 'forgot completely'],
        answer: 'A',
        explanation_uz: `Darslikning ${pageStart}–${pageEnd}-betlaridagi mustahkamlash qoidasi bo‘yicha to‘g‘ri variant.`,
        page_ref: `${Math.min(pageEnd, pageStart + 2)}-bet`,
      },
      {
        id: `u${uNum}-std-4`,
        type: 'mcq',
        prompt: `Which statement best summarizes the goal of ${unitTitle}?`,
        options: [
          `Build accuracy with "${w0}" and "${w4}" in short dialogues`,
          'Skip all speaking practice',
          'Ignore reading passages completely',
          'Memorize only punctuation marks',
        ],
        answer: 'A',
        explanation_uz: `${unitTitle} mavzusi og‘zaki va yozma amaliyotni mustahkamlashga qaratilgan.`,
        page_ref: `${pageStart}–${pageEnd}-bet`,
      },
    ];

    const intermediateQuestions = [
      {
        id: `u${uNum}-int-1`,
        type: 'mcq',
        prompt: `Select the most natural sentence using "${w0}" and "${w1}" according to ${unitTitle}:`,
        options: [
          `During our discussion on ${unitTitle}, we applied ${w0} to clarify ${w1}.`,
          `We was applying ${w0} without no ${w1}.`,
          `${w0} are very much ${w1} yesterday.`,
          `Applying ${w0} did went to ${w1}.`,
        ],
        answer: 'A',
        explanation_uz: `Grammatik uyg‘unlik va ${unitTitle} kontekstiga to‘liq mos keladigan variant.`,
        page_ref: `${pageStart + 1}-bet`,
      },
      {
        id: `u${uNum}-int-2`,
        type: 'mcq',
        prompt: `Identify the error-free paraphrase reflecting ${unitTitle} (${pageStart}–${pageEnd}-betlar):`,
        options: [
          `Understanding ${w2} helps learners express ideas about ${w3} clearly.`,
          `Understand ${w2} helping learners expresses ${w3}.`,
          `Understanding ${w2} are help learners for ${w3}.`,
          `To understanding ${w2} help ${w3} clear.`,
        ],
        answer: 'A',
        explanation_uz: `Gerund ega ("Understanding...") bilan birlikdagi fe'l ("helps") to‘g‘ri bog‘langan.`,
        page_ref: `${Math.min(pageEnd, pageStart + 3)}-bet`,
      },
      {
        id: `u${uNum}-int-3`,
        type: 'mcq',
        prompt: `Which connector best links two contrasting examples about "${w4}" in ${unitTitle}?`,
        options: ['However', 'And also too', 'Because although', 'Despite of'],
        answer: 'A',
        explanation_uz: `"However" zidlikni aniq va akademik uslubda ifodalaydi.`,
        page_ref: `${Math.min(pageEnd, pageStart + 4)}-bet`,
      },
      {
        id: `u${uNum}-int-4`,
        type: 'mcq',
        prompt: `Choose the best follow-up question to practice "${w5}" in pair work:`,
        options: [
          `How does ${w5} change the way you approach ${unitTitle}?`,
          `Does ${w5} is yes or no?`,
          `What ${w5} did you went?`,
          `Why ${w5} no work?`,
        ],
        answer: 'A',
        explanation_uz: `To‘g‘ri so‘roq gapi tartibi (How + does + subject + base verb).`,
        page_ref: `${pageEnd}-bet`,
      },
    ];

    const ieltsHardQuestions = [
      {
        id: `u${uNum}-ielts-1`,
        type: 'mcq',
        prompt: `[IELTS Reading / Academic] Which inference is best supported by ${unitTitle} (${pageStart}–${pageEnd}-betlar)?`,
        options: [
          `Mastering "${w0}" alongside "${w2}" improves precision in both spoken and written responses.`,
          `Contextual vocabulary like "${w0}" is irrelevant to coherent argumentation.`,
          `Memorizing isolated translations guarantees Band 8 fluency.`,
          `Grammar structures in ${unitTitle} should never be combined with discourse markers.`,
        ],
        answer: 'A',
        explanation_uz: `IELTS mezonlarida Lexical Resource va Coherence birgalikda baholanadi.`,
        page_ref: `${pageStart}–${pageEnd}-bet`,
      },
      {
        id: `u${uNum}-ielts-2`,
        type: 'mcq',
        prompt: `[IELTS Grammar / Band 7.5+] Select the sentence with accurate complex clause structure using "${w1}":`,
        options: [
          `Not only does "${w1}" sharpen clarity, but it also strengthens academic register in ${unitTitle}.`,
          `Not only "${w1}" sharpens clarity, also it strengthen register.`,
          `Although "${w1}" is useful, but it cannot be used formally.`,
          `Had learners practiced "${w1}", they would achieved higher score.`,
        ],
        answer: 'A',
        explanation_uz: `"Not only + auxiliary + subject + verb, but ... also" inversiya qoidasi to‘g‘ri qo‘llangan.`,
        page_ref: `${Math.min(pageEnd, pageStart + 3)}-bet`,
      },
      {
        id: `u${uNum}-ielts-3`,
        type: 'mcq',
        prompt: `[IELTS Lexical Precision] Which academic collocation best upgrades "${w3}" in an essay paragraph?`,
        options: [
          `A systematic approach to ${w3} and ${w4}`,
          `A very big thing of ${w3} and ${w4}`,
          `Doing good stuff with ${w3} and ${w4}`,
          `Making nice ${w3} lot of ${w4}`,
        ],
        answer: 'A',
        explanation_uz: `Akademik collocation ("systematic approach to...") Band 7+ yozma uslub talabiga javob beradi.`,
        page_ref: `${Math.min(pageEnd, pageStart + 5)}-bet`,
      },
      {
        id: `u${uNum}-ielts-4`,
        type: 'mcq',
        prompt: `[IELTS Speaking Part 3] Which response structure gives the most balanced answer on "${w5}"?`,
        options: [
          `State a clear position, support it with a concrete example of ${w5}, and acknowledge a contrasting view.`,
          `Repeat the examiner's question word for word and stop.`,
          `Answer with a single "yes" or "no" without elaboration.`,
          `Switch to an unrelated memorized speech.`,
        ],
        answer: 'A',
        explanation_uz: `Part 3 da fikr + aniq misol + muqobil qarashni qisqa tahlil qilish eng yuqori ball beradi.`,
        page_ref: `${pageEnd}-bet`,
      },
    ];

    const lessonPlanSections = [
      {
        stage: 'Warm-up va oldingi darsni bog‘lash',
        duration_min: 10,
        objective: `O‘quvchilarni ${unitTitle} mavzusiga olib kirish va faol lug‘atni uyg‘otish`,
        teacher_script_uz: `Doskaga "${w0}", "${w1}" va "${w2}" so‘zlarini yozing. Juftlikda 2 daqiqa ichida ulardan foydalanib qisqa fikr tuzishni so‘rang.`,
        activity: `Tezkor savol-javob (${pageStart}-bet kirish qismi)`,
      },
      {
        stage: 'Asosiy taqdimot va qoida tushuntirish',
        duration_min: 20,
        objective: `${unitTitle} (${pageStart}–${pageEnd}-betlar) dagi asosiy grammatika va matn tuzilmasini tushuntirish`,
        teacher_script_uz: `Kitobdagi misollar orqali qoidani tushuntiring, 3 ta jonli misol keltiring va o‘quvchilardan o‘z misollarini so‘rang.`,
        activity: `Darslik matni va asosiy qoidalar tahlili (${pageStart}–${Math.min(pageEnd, pageStart + 3)}-betlar)`,
      },
      {
        stage: 'Boshqariladigan amaliyot (Controlled Practice)',
        duration_min: 25,
        objective: `Yangi mavzuni xatosiz qo‘llashni mashq qilish`,
        teacher_script_uz: `O‘quvchilar juftlikda darslik mashqlarini bajaradi, ustoz qatorlar oralab talaffuz va grammatik xatolarni yumshoq tuzatadi.`,
        activity: `Juftlik mashqlari va lug‘at mustahkamlash (${w3}, ${w4}, ${w5})`,
      },
      {
        stage: 'Erkin muloqot (Speaking Production) va yakun',
        duration_min: 25,
        objective: `O‘rganilgan bilimni real vaziyatda mustaqil qo‘llash`,
        teacher_script_uz: `Mini-debat yoki rol o‘yini o‘tkazing. Har bir o‘quvchi kamida 3 ta yangi so‘zni nutqda ishlatsin, yakunda 3 daqiqa xulosa qiling.`,
        activity: `Guruhli speaking topshirig‘i va qisqa refleksiya (${pageEnd}-bet)`,
      },
    ];

    return {
      book_id: params.bookId,
      unit_number: uNum,
      unit_title: unitTitle,
      page_start: pageStart,
      page_end: pageEnd,
      summary_uz: excerpt
        ? `${unitTitle} (${pageStart}–${pageEnd}-betlar): ${excerpt}`
        : `${params.bookTitle} darsligining ${unitTitle} bo‘limi (${pageStart}–${pageEnd}-betlar).`,
      recommended_test_types: [
        'vocabulary_match',
        'reading_quiz',
        'grammar_practice',
        'speaking_prompts',
        'dictation',
      ],
      frozen_homework_json: {
        unitNumber: uNum,
        unitTitle,
        pageRange: `${pageStart}-${pageEnd}`,
        sub_units: subUnits,
        shuffle_per_student: true,
        lesson_plan: {
          title: `${params.bookTitle} · ${unitTitle}: Sinf dars rejasi`,
          summary_uz: `${unitTitle} (${pageStart}–${pageEnd}-betlar) uchun 80 daqiqalik tayyor sinf ssenariysi.`,
          lesson_sections: lessonPlanSections,
        },
        tiers: {
          standard: {
            label: 'Standart',
            title: `${unitTitle}: Standart mashq va test`,
            description_uz: `Darslikning ${pageStart}–${pageEnd}-betlari asosida asosiy mustahkamlash testi.`,
            questions: standardQuestions,
          },
          intermediate: {
            label: "O'rtacha",
            title: `${unitTitle}: O'rtacha darajadagi test`,
            description_uz: `Kontekst, grammatika va bog‘lovchilar bo‘yicha chuqurroq mustahkamlash.`,
            questions: intermediateQuestions,
          },
          ielts_hard: {
            label: 'Chuqurlashtirilgan / IELTS',
            title: `${unitTitle}: Chuqurlashtirilgan / IELTS testi`,
            description_uz: `Akademik lug‘at, murakkab grammatika va IELTS Reading/Speaking savollari.`,
            questions: ieltsHardQuestions,
          },
        },
        tasks: [
          {
            type: 'vocabulary',
            title: `${unitTitle} lug‘at mashqi`,
            targetWords: baseWords.slice(0, 10),
          },
          {
            type: 'practice',
            title: `${unitTitle} (${pageStart}–${pageEnd}-betlar) mustahkamlash savollari`,
            instructionsUz: `Darslikning ${pageStart}–${pageEnd}-betlaridagi asosiy qoida va matn asosida 5 ta qisqa javob yozing.`,
          },
        ],
      },
      frozen_vocab_json: frozenVocab,
    };
  });
}

const BLOCKED_EXECUTABLE_EXTS = new Set([
  '.svg', '.svgz', '.html', '.htm', '.xhtml', '.xml',
  '.exe', '.bat', '.cmd', '.com', '.msi', '.dll', '.scr', '.pif',
  '.sh', '.bash', '.zsh', '.ps1', '.vbs', '.vbe', '.wsf', '.hta',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.php', '.py', '.rb', '.pl', '.jar',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.docx', '.doc', '.ppt', '.pptx', '.xls', '.xlsx',
  '.odt', '.ods', '.odp', '.rtf', '.txt', '.md', '.csv', '.json',
  '.epub', '.djvu', '.fb2',
  '.zip', '.rar', '.7z',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif',
  '.mp3', '.wav', '.m4a', '.ogg', '.webm', '.mp4', '.mov',
]);

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const LOCAL_STORE_PATH = path.resolve(process.cwd(), '.bis-rag-fallback-store.json');

interface LocalFallbackStore {
  books: any[];
  chunks: any[];
  schedules: any[];
  assignments: any[];
  submissions: any[];
  reviews: any[];
  comments: any[];
}

function readLocalStore(): LocalFallbackStore {
  const empty: LocalFallbackStore = {
    books: [],
    chunks: [],
    schedules: [],
    assignments: [],
    submissions: [],
    reviews: [],
    comments: [],
  };
  const parsed = readLocalJsonStore<Partial<LocalFallbackStore> | null>(LOCAL_STORE_PATH, null);
  if (!parsed || typeof parsed !== 'object') return empty;
  return {
    books: Array.isArray(parsed.books) ? parsed.books : [],
    chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
    schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
    assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
    submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
    reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
    comments: Array.isArray(parsed.comments) ? parsed.comments : [],
  };
}

function writeLocalStore(store: LocalFallbackStore): void {
  writeLocalJsonStoreAtomic(LOCAL_STORE_PATH, store);
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(val || '').trim()
  );
}

function resolveTeacherUuid(user: any): string {
  const candidates = [user?.uuid, user?.user_id, user?.id];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (isUuid(s)) return s;
  }
  return String(user?.uuid || user?.user_id || user?.id || '').trim();
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(String(raw || 'file')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'file';
}

export function resolveSafeExt(fileName: string, mimeType: string): string {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext && BLOCKED_EXECUTABLE_EXTS.has(ext)) return '';
  if (ext && ALLOWED_EXTENSIONS.has(ext)) return ext;
  const mimeMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-powerpoint': '.ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/epub+zip': '.epub',
    'application/rtf': '.rtf',
    'text/plain': '.txt',
    'text/markdown': '.md',
    'text/csv': '.csv',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/heic': '.heic',
    'image/heif': '.heif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/mp4': '.m4a',
    'audio/x-m4a': '.m4a',
    'audio/aac': '.aac',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
  };
  const m = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (mimeMap[m]) return mimeMap[m];
  return '';
}

export function validateStoragePath(rawPath: string): {
  valid: boolean;
  bucket: string;
  objectPath: string;
  ownerPrefix: string;
} {
  const cleaned = String(rawPath || '').trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || /[\x00-\x1f]/.test(cleaned)) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx <= 0 || slashIdx >= cleaned.length - 1) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const bucket = cleaned.slice(0, slashIdx);
  const objectPath = cleaned.slice(slashIdx + 1);
  if (!PRIVATE_MEDIA_BUCKETS.has(bucket) || !objectPath || objectPath.startsWith('/')) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const ownerPrefix = objectPath.split('/')[0] || '';
  return { valid: true, bucket, objectPath, ownerPrefix };
}

/**
 * Strictly extracts an 11-character YouTube video ID from official YouTube URLs only.
 * Rejects arbitrary https:// links, malformed IDs, and non-YouTube domains.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let id = '';
  if (host === 'youtu.be') {
    id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      id = parsed.searchParams.get('v') || '';
    } else if (
      parsed.pathname.startsWith('/embed/') ||
      parsed.pathname.startsWith('/shorts/') ||
      parsed.pathname.startsWith('/live/')
    ) {
      id = parsed.pathname.split('/')[2] || '';
    }
  } else {
    return null;
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export interface BookAnalysisResult {
  level: string;
  targetAudienceUz: string;
  summaryUz: string;
  totalUnits: number;
  unitTitles: string[];
  compatibleTestTypes: string[];
  incompatibleTestTypes: Array<{ type: string; reasonUz: string }>;
  analyzedAt: string;
}

export function buildDeterministicBookAnalysis(params: {
  title: string;
  level?: string;
  subject?: string;
  description?: string;
  totalUnits?: number;
  unitTitles?: string[];
  sampleText?: string;
}): BookAnalysisResult {
  const title = String(params.title || 'Darslik').trim();
  const low = `${title} ${params.level || ''} ${params.subject || ''} ${params.description || ''} ${String(params.sampleText || '').slice(0, 1000)}`.toLowerCase();
  const isIelts = low.includes('ielts') || low.includes('band') || low.includes('academic');
  const isKids = low.includes('kids') || low.includes('starter') || low.includes('beginner') || low.includes('a1');
  const isTechOrDoc =
    low.includes('whitepaper') || low.includes('report') || low.includes('paper') || low.includes('manual') || low.includes('documentation');
  const level =
    params.level ||
    (isIelts ? 'IELTS / B2–C1' : isKids ? 'Beginner (A1)' : low.includes('b2') ? 'Upper-Intermediate (B2)' : 'Pre-Intermediate (A2–B1)');
  const totalUnits = Math.max(4, Math.min(24, Number(params.totalUnits) || (params.unitTitles?.length || 12)));
  const unitTitles =
    Array.isArray(params.unitTitles) && params.unitTitles.length > 0
      ? params.unitTitles.slice(0, 24)
      : Array.from({ length: totalUnits }, (_, idx) => `Unit ${idx + 1}: ${title} — ${idx + 1}-bo‘lim`);

  const compatibleTestTypes = ['reading_quiz', 'vocabulary_match', 'gap_fill'];
  if (!isTechOrDoc) {
    compatibleTestTypes.push('grammar_practice', 'speaking_prompts', 'dictation');
  }
  if (isIelts || (!isKids && !isTechOrDoc)) {
    compatibleTestTypes.push('ielts_tfng');
  }

  const incompatibleTestTypes: Array<{ type: string; reasonUz: string }> = [];
  if (isKids) {
    incompatibleTestTypes.push({
      type: 'ielts_tfng',
      reasonUz: "Boshlang'ich daraja darsligi uchun akademik IELTS True/False/Not Given formati murakkablik qiladi.",
    });
  }
  if (isTechOrDoc) {
    incompatibleTestTypes.push({
      type: 'speaking_prompts',
      reasonUz: "Hujjat ko'proq o'qib tushunish va atamalar tahliliga mos; jonli muloqot topshiriqlari cheklangan.",
    });
  }
  if (incompatibleTestTypes.length === 0) {
    incompatibleTestTypes.push({
      type: 'listening_raw',
      reasonUz: "Kitobda alohida audio trek biriktirilmagan; og'zaki diktant rejimi tavsiya etiladi.",
    });
  }

  return {
    level,
    targetAudienceUz: isIelts
      ? "IELTS imtihoniga tayyorlanayotgan B2–C1 o‘quvchilar"
      : isKids
        ? "Ingliz tilini yangi boshlayotgan A1 o‘quvchilar"
        : `${level} darajadagi guruh o‘quvchilari`,
    summaryUz:
      params.description && params.description.trim().length > 20
        ? params.description.trim().slice(0, 260)
        : `“${title}” materiali ${totalUnits} ta asosiy bo‘limdan iborat bo‘lib, ${level} darajadagi o‘quvchilarning o‘qish, lug‘at va amaliy ko‘nikmalarini rivojlantirishga mo‘ljallangan.`,
    totalUnits,
    unitTitles,
    compatibleTestTypes,
    incompatibleTestTypes,
    analyzedAt: getTashkentNow().iso,
  };
}

function isAllowedRemoteStorageUrl(rawUrl: string, sbUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    if (h.endsWith('.r2.cloudflarestorage.com') || h.endsWith('.r2.dev') || h.endsWith('.supabase.co')) {
      return true;
    }
    if (sbUrl) {
      const sbHost = new URL(sbUrl).hostname.toLowerCase();
      if (h === sbHost) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function sbRest(
  _cfg: { url: string; serviceKey: string },
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathQuery: string,
  payload?: any,
  prefer = ''
): Promise<{ ok: boolean; status: number; data: any; errText: string }> {
  const res = await sbUnifiedRest(method, pathQuery, payload, prefer);
  return { ok: res.ok, status: res.status, data: res.data, errText: res.errorText };
}

function isMissingTableError(res: { status: number; data: any; errText?: string }): boolean {
  const code = String(res.data?.code || '').trim();
  const txt = `${res.errText || ''} ${res.data?.message || ''}`.toLowerCase();
  return (
    res.status === 404 ||
    code === '42P01' ||
    code === 'PGRST205' ||
    txt.includes('could not find the table') ||
    txt.includes('does not exist')
  );
}

async function uploadToSupabaseStorage(
  deps: RagRouteDeps,
  bucket: string,
  objectPath: string,
  buffer: Buffer,
  contentType: string
): Promise<{ storagePath: string; signedUrl: string; expiresIn: number } | null> {
  const cfg = deps.resolveSupabaseConfig();
  if (!cfg.url || !cfg.serviceKey) return null;

  const isPublic = bucket.startsWith('bis-') && bucket !== 'bis-archive';
  await deps.ensureSupabaseBucket(cfg.url, cfg.serviceKey, bucket, isPublic);

  const encodedObject = objectPath.split('/').map(encodeURIComponent).join('/');
  const uploadUrl = `${cfg.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedObject}`;
  try {
    const resp = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        ...buildSupabaseAuthHeaders(cfg.serviceKey),
        'Content-Type': contentType || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(25000),
    });
    if (!resp.ok) return null;
    const signed = await createSupabaseSignedUrl(cfg, bucket, objectPath, 3600);
    return {
      storagePath: `${bucket}/${objectPath}`,
      signedUrl: signed || `${cfg.url}/storage/v1/object/public/${bucket}/${objectPath}`,
      expiresIn: 3600,
    };
  } catch {
    return null;
  }
}

async function uploadMediaR2First(
  deps: RagRouteDeps,
  bucketOrPrefix: string,
  ownerFolder: string,
  fileName: string,
  buffer: Buffer,
  contentType: string,
  expiresIn = 3600
): Promise<{
  storage: 'r2' | 'supabase';
  bucket: string;
  storagePath: string;
  signedUrl: string;
  expiresIn: number;
} | null> {
  const normalizedPrefix = normalizeR2Prefix(bucketOrPrefix);
  // Strict policy: when Cloudflare R2 env vars ARE configured, NEVER silently fall back to Supabase or local disk.
  if (isR2Configured()) {
    const r2Result = await uploadBufferToR2Detailed({
      prefix: normalizedPrefix,
      ownerFolder,
      fileName,
      buffer,
      contentType,
      expiresInSeconds: expiresIn,
    });
    if (r2Result.ok) {
      return {
        storage: 'r2',
        bucket: normalizedPrefix,
        storagePath: r2Result.storagePath,
        signedUrl: r2Result.signedUrl,
        expiresIn: r2Result.expiresIn,
      };
    }
    const err: any = new Error(r2Result.error);
    err.code = r2Result.code;
    err.httpStatus = r2Result.httpStatus;
    err.isR2Error = true;
    throw err;
  }

  const ext = resolveSafeExt(fileName, contentType) || '.bin';
  const storedFileName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
  const sbBucket = PRIVATE_MEDIA_BUCKETS.has(bucketOrPrefix) ? bucketOrPrefix : normalizedPrefix;
  const sbUploaded = await uploadToSupabaseStorage(
    deps,
    sbBucket,
    `${ownerFolder}/${storedFileName}`,
    buffer,
    contentType
  );
  if (!sbUploaded) return null;
  return {
    storage: 'supabase',
    bucket: sbBucket,
    storagePath: sbUploaded.storagePath,
    signedUrl: sbUploaded.signedUrl,
    expiresIn: sbUploaded.expiresIn,
  };
}

async function createSupabaseSignedUrl(
  cfg: { url: string; serviceKey: string },
  bucket: string,
  objectPath: string,
  expiresIn = 3600
): Promise<string | null> {
  if (!cfg.url || !cfg.serviceKey) return null;
  const encodedObject = objectPath.split('/').map(encodeURIComponent).join('/');
  try {
    const resp = await fetch(
      `${cfg.url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedObject}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json().catch(() => ({}));
    const rel = String(data?.signedURL || data?.signedUrl || '').trim();
    if (!rel) return null;
    if (rel.startsWith('http://') || rel.startsWith('https://')) return rel;
    return `${cfg.url}/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`;
  } catch {
    return null;
  }
}

function buildLessonUnitScheduleRows(params: {
  bookId: string;
  groupId: string;
  teacherId: string;
  totalLessons: number;
  unitCount: number;
  startDate: string;
  unitsMeta?: Array<{ unitNumber: number; title?: string; pageStart?: number; pageEnd?: number }>;
}): Array<{
  id: string;
  book_id: string;
  group_id: string;
  teacher_id: string;
  lesson_index: number;
  lesson_date: string;
  unit_title: string;
  page_range: string;
  status: 'planned';
}> {
  const safeLessons = Math.max(1, Math.min(120, Math.round(params.totalLessons || 12)));
  const safeUnits = Math.max(1, Math.min(60, Math.round(params.unitCount || 12)));
  const basePacing = buildBookPacingSchedule({
    bookTitle: 'Kitob',
    units: (params.unitsMeta || []).map((u, idx) => ({
      unitNumber: u.unitNumber || idx + 1,
      label: `Unit ${u.unitNumber || idx + 1}`,
      title: u.title || `Unit ${u.unitNumber || idx + 1}`,
      startChunkIndex: 0,
      endChunkIndex: 0,
      pageStart: u.pageStart || 1,
      pageEnd: u.pageEnd || 1,
      sampleExcerpt: '',
    })),
    totalLessons: safeLessons,
    unitsCountOverride: safeUnits,
    scheduleDays: 'Du-Cho-Ju',
    startDateIso: params.startDate || getTashkentNow().date,
  });

  return basePacing.map((item, idx) => {
    const unitMeta = params.unitsMeta?.[Math.min(idx, (params.unitsMeta?.length || 1) - 1)];
    const pageRange =
      unitMeta && unitMeta.pageStart && unitMeta.pageEnd
        ? `${unitMeta.pageStart}-${unitMeta.pageEnd}`
        : `${idx * 4 + 1}-${idx * 4 + 4}`;
    return {
      id: crypto.randomUUID(),
      book_id: params.bookId,
      group_id: params.groupId || '',
      teacher_id: params.teacherId,
      lesson_index: item.lessonNumber,
      lesson_date: item.dateIso,
      unit_title: `${item.unitRange}: ${item.topicTitle}`.slice(0, 180),
      page_range: pageRange,
      status: 'planned',
    };
  });
}

function parseJsonSafely(text: string): any | null {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function registerRagAndHomeworkRoutes(app: Express, deps: RagRouteDeps): void {
  const jsonLimit = express.json({ limit: '35mb' });
  const rawMultipartLimit = express.raw({
    type: (req) => String(req.headers['content-type'] || '').toLowerCase().includes('multipart/form-data'),
    limit: '50mb',
  });

  // ==========================================================================
  // 1. PERMANENT CLOUDFLARE R2 DIRECT PRESIGNED PUT & MEDIA ROUTES
  //    POST /api/media/presign-upload (1-hop browser -> R2 direct PUT)
  //    POST /api/media/upload
  //    GET  /api/media/url?path=chat-media/<uid>/<file>
  // ==========================================================================
  app.post('/api/media/presign-upload', express.json({ limit: '64kb' }), async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherId = resolveTeacherUuid(user);
    if (!teacherId) {
      res.status(400).json({ ok: false, error: "O'qituvchi identifikatori aniqlanmadi" });
      return;
    }

    const body = req.body || {};
    const rawFileName = String(body.fileName || body.file_name || 'document.pdf').trim();
    const rawContentType = String(body.contentType || body.content_type || body.mimeType || 'application/pdf').trim();
    const fileSize = Number(body.fileSize ?? body.file_size ?? 0);
    const requestedPrefix = String(body.prefix || body.bucket || 'course-books').trim();

    if (!rawFileName) {
      res.status(400).json({ ok: false, error: 'Fayl nomi ko‘rsatilishi shart' });
      return;
    }
    const maxPresignBytes = 150 * 1024 * 1024; // 150 MB
    if (Number.isFinite(fileSize) && fileSize > maxPresignBytes) {
      res.status(413).json({ ok: false, error: 'Fayl hajmi 150 MB dan oshmasligi kerak' });
      return;
    }

    const ext = resolveSafeExt(rawFileName, rawContentType);
    if (!ext) {
      res.status(400).json({ ok: false, error: "Bu turdagi faylni yuklab bo'lmaydi" });
      return;
    }

    const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeOrigName = sanitizeFileName(rawFileName);
    const finalName = safeOrigName.includes('.') ? safeOrigName : `${safeOrigName}${ext}`;
    const prefix = normalizeR2Prefix(requestedPrefix);

    const presigned = await createR2PresignedPutUrl({
      prefix,
      ownerFolder,
      fileName: finalName,
      contentType: rawContentType || 'application/octet-stream',
      expiresInSeconds: 900,
    });

    if (!presigned.ok || !presigned.uploadUrl || !presigned.storageKey) {
      console.error('[ragRoutes] R2 presign-upload failed:', presigned.code, presigned.httpStatus, presigned.error);
      res.status(presigned.httpStatus || 503).json({
        ok: false,
        code: presigned.code || 'R2_CONFIG_ERROR',
        httpStatus: presigned.httpStatus || 503,
        error: presigned.error || 'R2 ulanish/CORS xatosi: Presigned URL yaratib bo‘lmadi.',
      });
      return;
    }

    res.json({
      ok: true,
      uploadUrl: presigned.uploadUrl,
      upload_url: presigned.uploadUrl,
      key: presigned.storageKey,
      storageKey: presigned.storageKey,
      storage_key: presigned.storageKey,
      storagePath: presigned.storageKey,
      contentType: presigned.contentType,
      expiresIn: presigned.expiresIn,
      bucket: presigned.bucket,
    });
  });

  app.get('/api/media/r2-status', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const diag = await testR2Roundtrip();
    res.status(diag.connected || !diag.configured ? 200 : diag.httpStatus || 502).json({
      ok: diag.connected,
      ...diag,
    });
  });

  // Content-Addressable SHA-256 pre-check (0-byte instant deduplication)
  app.post('/api/media/check-hash', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const sha256 = normalizeSha256Hex(String(req.body?.sha256 || req.body?.hash || ''));
    if (!sha256) {
      res.status(400).json({ ok: false, error: "Yaroqli SHA-256 xesh ko'rsatilmadi" });
      return;
    }

    const existing = await lookupMediaBlobBySha256(sha256);
    if (!existing) {
      res.json({
        ok: true,
        exists: false,
        deduplicated: false,
        sha256,
      });
      return;
    }

    const streamUrl = buildPermanentMediaStreamUrl(existing.storagePath);
    res.json({
      ok: true,
      exists: true,
      deduplicated: true,
      sha256: existing.sha256,
      bucket: existing.bucket,
      storagePath: existing.storagePath,
      storage_path: existing.storagePath,
      url: streamUrl,
      signedUrl: streamUrl,
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
      fileName: String(req.body?.fileName || existing.originalName || 'file'),
    });
  });

  app.post('/api/media/upload', rawMultipartLimit, jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherId = resolveTeacherUuid(user);
    const ownerFolder = (teacherId || 'shared').replace(/[^a-zA-Z0-9_-]/g, '');
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    let buffer: Buffer | null = null;
    let fileName = 'media';
    let mimeType = 'application/octet-stream';
    let requestedBucket = 'chat-media';

    if (contentType.includes('multipart/form-data') && Buffer.isBuffer(req.body)) {
      const parsed = parseMultipartBuffer(req.body, String(req.headers['content-type'] || ''));
      const file = parsed.files[0];
      if (!file) {
        res.status(400).json({ ok: false, error: 'Fayl biriktirilmagan' });
        return;
      }
      buffer = file.buffer;
      fileName = file.fileName;
      mimeType = file.mimeType;
      if (parsed.fields.bucket) requestedBucket = parsed.fields.bucket.trim();
    } else {
      const body = req.body || {};
      requestedBucket = String(body.bucket || 'chat-media').trim();
      fileName = String(body.fileName || 'media');
      const dataUrl = String(body.dataUrl || body.base64 || '').trim();
      if (dataUrl.startsWith('data:')) {
        const comma = dataUrl.indexOf(',');
        if (comma > 0) {
          mimeType = String(body.mimeType || dataUrl.slice(5, comma).split(';')[0] || '').toLowerCase();
          buffer = Buffer.from(dataUrl.slice(comma + 1), 'base64');
        }
      } else if (dataUrl) {
        mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();
        buffer = Buffer.from(dataUrl, 'base64');
      }
    }

    if (!buffer || buffer.length === 0) {
      res.status(400).json({ ok: false, error: "Bo'sh fayl yuklanmaydi" });
      return;
    }
    const validated = validateUploadedBuffer({
      buffer,
      fileName,
      mimeType,
      maxBytes: MAX_FILE_BYTES,
    });
    if (!validated.ok) {
      res.status(validated.httpStatus).json({ ok: false, code: validated.code, error: validated.error });
      return;
    }
    const ext = validated.ext;
    mimeType = validated.mimeType;

    const bucket = PRIVATE_MEDIA_BUCKETS.has(requestedBucket) ? requestedBucket : 'chat-media';
    const safeOrigName = sanitizeFileName(fileName);
    const finalName = safeOrigName.includes('.') ? safeOrigName : `${safeOrigName}${ext}`;

    // 1) SHA-256 content-addressable deduplication check
    const sha256 = computeBufferSha256Hex(buffer);
    const existingBlob = await lookupMediaBlobBySha256(sha256);
    if (existingBlob?.storagePath) {
      const streamUrl = buildPermanentMediaStreamUrl(existingBlob.storagePath);
      res.json({
        ok: true,
        deduplicated: true,
        sha256,
        storage: 'r2',
        bucket: existingBlob.bucket,
        storage_path: existingBlob.storagePath,
        storagePath: existingBlob.storagePath,
        signedUrl: streamUrl,
        url: streamUrl,
        fileName: safeOrigName,
        mimeType: existingBlob.mimeType || mimeType,
        sizeBytes: existingBlob.sizeBytes || buffer.length,
      });
      return;
    }

    // 2) Upload new content-addressed object to R2 (or fallback to standard upload)
    let uploadedStorage: 'r2' | 'supabase' = 'r2';
    let uploadedBucket = normalizeR2Prefix(bucket);
    let uploadedPath = '';

    if (isR2Configured()) {
      const dedupKey = buildDedupObjectKey(bucket, sha256, ext);
      const r2Res = await uploadExactDedupBufferToR2({
        objectKey: dedupKey,
        buffer,
        contentType: mimeType,
        expiresInSeconds: 3600,
      });
      if (!r2Res.ok) {
        res.status(r2Res.httpStatus || 502).json({
          ok: false,
          code: r2Res.code || 'R2_UPLOAD_FAILED',
          httpStatus: r2Res.httpStatus || 502,
          error: r2Res.error || 'Cloudflare R2 ga yuklashda xatolik yuz berdi.',
        });
        return;
      }
      uploadedStorage = 'r2';
      uploadedBucket = normalizeR2Prefix(bucket);
      uploadedPath = r2Res.storagePath;
    } else {
      let uploaded: Awaited<ReturnType<typeof uploadMediaR2First>> = null;
      try {
        uploaded = await uploadMediaR2First(deps, bucket, ownerFolder, finalName, buffer, mimeType, 3600);
      } catch (r2Err: any) {
        res.status(r2Err?.httpStatus || 502).json({
          ok: false,
          code: r2Err?.code || 'R2_UPLOAD_FAILED',
          httpStatus: r2Err?.httpStatus || 502,
          error: r2Err?.message || 'Cloudflare R2 ga yuklashda xatolik yuz berdi.',
        });
        return;
      }
      if (!uploaded) {
        res.status(503).json({
          ok: false,
          code: 'STORAGE_NOT_CONFIGURED',
          error: 'Bulutli xotira ulanmagan. Iltimos, R2 yoki Supabase Storage sozlamalarini tekshiring.',
        });
        return;
      }
      uploadedStorage = uploaded.storage as 'r2' | 'supabase';
      uploadedBucket = normalizeR2Prefix(uploaded.bucket || bucket);
      uploadedPath = uploaded.storagePath;
    }

    await recordMediaBlob({
      sha256,
      storagePath: uploadedPath,
      bucket: uploadedBucket,
      mimeType,
      sizeBytes: buffer.length,
      originalName: safeOrigName,
      uploadedBy: teacherId,
    });

    const streamUrl = buildPermanentMediaStreamUrl(uploadedPath);
    res.json({
      ok: true,
      deduplicated: false,
      sha256,
      storage: uploadedStorage,
      bucket: uploadedBucket,
      storage_path: uploadedPath,
      storagePath: uploadedPath,
      signedUrl: streamUrl,
      url: streamUrl,
      fileName: safeOrigName,
      mimeType,
      sizeBytes: buffer.length,
    });
  });

  app.get('/api/media/url', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const rawPath = String(req.query.path || '').trim();
    const check = validateStoragePath(rawPath);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: "Noto'g'ri fayl manzili" });
      return;
    }

    const teacherId = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '');
    const loginId = String(user?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner', 'reception', 'manager'].includes(role);
    const isSharedCenterBook =
      (check.bucket === 'library-books' || check.bucket === 'course-books' || check.bucket === 'catalog-books' || check.bucket === 'bis-library');
    const isChatShared =
      check.bucket === 'chat-media' ||
      check.bucket === 'bis-chat-media' ||
      check.bucket === 'bis-avatars' ||
      check.bucket === 'avatars' ||
      check.bucket === 'homework-uploads';
    const isOwner = check.ownerPrefix === teacherId || (Boolean(loginId) && check.ownerPrefix === loginId);

    if (!isAdmin && !isSharedCenterBook && !isChatShared && !isOwner) {
      res.status(403).json({ ok: false, error: "Ushbu faylga kirish huquqi yo'q" });
      return;
    }

    const expiresIn = Math.min(86400, Math.max(300, Number(req.query.expiresIn) || 3600));
    const canonicalPath = `${check.bucket}/${check.objectPath}`;

    // Primary: Cloudflare R2 presigned URL when configured
    if (isR2Configured()) {
      const r2Url = await getR2PresignedUrl(canonicalPath, expiresIn);
      if (r2Url) {
        res.json({
          ok: true,
          storage: 'r2',
          storage_path: canonicalPath,
          storagePath: canonicalPath,
          signedUrl: r2Url,
          url: r2Url,
          expiresIn,
        });
        return;
      }
    }

    // Fallback: Supabase Storage signed URL
    const cfg = deps.resolveSupabaseConfig();
    const signedUrl = await createSupabaseSignedUrl(cfg, check.bucket, check.objectPath, expiresIn);
    if (!signedUrl) {
      res.status(404).json({ ok: false, error: 'Fayl uchun imzolangan havola yaratib bolmadi' });
      return;
    }

    res.json({
      ok: true,
      storage: 'supabase',
      storage_path: canonicalPath,
      storagePath: canonicalPath,
      signedUrl,
      url: signedUrl,
      expiresIn,
    });
  });

  // Delete an uploaded orphan object from Cloudflare R2 when user cancels an upload
  app.delete('/api/media/object', express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const rawPath = String(req.body?.storagePath || req.body?.path || req.query.path || '').trim();
    const check = validateStoragePath(rawPath);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: "Noto'g'ri fayl manzili" });
      return;
    }
    const teacherId = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '');
    const loginId = String(user?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(role);
    const isOwner = check.ownerPrefix === teacherId || (Boolean(loginId) && check.ownerPrefix === loginId);
    if (!isAdmin && !isOwner) {
      res.status(403).json({ ok: false, error: "Ushbu faylni o'chirish huquqi yo'q" });
      return;
    }
    const canonicalPath = `${check.bucket}/${check.objectPath}`;
    const deleted = isR2Configured() ? await deleteObjectFromR2(canonicalPath) : false;
    res.json({ ok: true, deleted, storagePath: canonicalPath });
  });

  // Authenticated raw media/PDF byte stream proxy for PDF.js <canvas> rendering (supports both path, materialId & :bookId, zero SSRF)
  const handleMediaStream = async (req: Request, res: Response) => {
    const authHeader =
      String(req.headers.authorization || '').trim() ||
      (req.query.token ? `Bearer ${String(req.query.token).trim()}` : '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    const materialId = String(req.params.bookId || req.query.materialId || '').trim();
    let rawPath = String(req.query.path || '').trim();
    let directRemoteUrl = '';
    let localUploadRelative = '';

    // Resolve materialId safely on server from library_materials or library_books
    if (materialId && !rawPath) {
      if (isUuid(materialId)) {
        const [matRes, bookRes] = await Promise.all([
          sbRest(cfg, 'GET', `library_materials?material_id=eq.${encodeURIComponent(materialId)}&limit=1`),
          sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(materialId)}&limit=1`),
        ]);
        const mat = matRes.ok && Array.isArray(matRes.data) ? matRes.data[0] : null;
        const bk = bookRes.ok && Array.isArray(bookRes.data) ? bookRes.data[0] : null;
        if (mat) {
          const metaPath = String(mat?.metadata_json?.storagePath || mat?.metadata_json?.storage_path || '').trim();
          const fUrl = String(mat?.file_url || '').trim();
          if (metaPath) rawPath = metaPath;
          else if (fUrl.startsWith('/uploads/')) localUploadRelative = fUrl;
          else if (fUrl.startsWith('http://') || fUrl.startsWith('https://')) {
            const sbPubIdx = fUrl.indexOf('/storage/v1/object/public/');
            if (sbPubIdx !== -1) {
              rawPath = decodeURIComponent(fUrl.slice(sbPubIdx + '/storage/v1/object/public/'.length).split('?')[0]);
            } else {
              directRemoteUrl = fUrl;
            }
          }
        } else if (bk) {
          rawPath = String(bk.file_path || '').trim();
        }
      }
      if (!rawPath && !directRemoteUrl && !localUploadRelative) {
        const localBook = readLocalStore().books.find((b) => b.id === materialId);
        if (localBook?.file_path) rawPath = String(localBook.file_path);
      }
    }

    if (localUploadRelative) {
      const safeLocal = path.basename(localUploadRelative);
      const localFull = path.resolve(deps.uploadsDir, safeLocal);
      if (localFull.startsWith(path.resolve(deps.uploadsDir)) && fs.existsSync(localFull)) {
        const ext = path.extname(safeLocal).toLowerCase();
        res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : 'application/octet-stream');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Cache-Control', 'private, max-age=1800');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.sendFile(localFull);
        return;
      }
    }

    if (directRemoteUrl && isAllowedRemoteStorageUrl(directRemoteUrl, cfg.url)) {
      try {
        const upstream = await fetch(directRemoteUrl, { signal: AbortSignal.timeout(20000) });
        if (upstream.ok) {
          const buf = Buffer.from(await upstream.arrayBuffer());
          res.setHeader(
            'Content-Type',
            String(upstream.headers.get('content-type') || 'application/pdf').split(';')[0]
          );
          res.setHeader('Content-Disposition', 'inline');
          res.setHeader('Cache-Control', 'private, max-age=1800');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.send(buf);
          return;
        }
      } catch {
        // Fall through to path check
      }
    }

    const check = validateStoragePath(rawPath);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: "Noto'g'ri fayl manzili" });
      return;
    }

    const teacherId = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '');
    const loginId = String(user?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner', 'reception', 'manager'].includes(role);
    const isLibraryBucket =
      check.bucket === 'library-books' ||
      check.bucket === 'course-books' ||
      check.bucket === 'catalog-books' ||
      check.bucket === 'bis-library';
    const isChatShared =
      check.bucket === 'chat-media' ||
      check.bucket === 'bis-chat-media' ||
      check.bucket === 'bis-avatars' ||
      check.bucket === 'avatars' ||
      check.bucket === 'homework-uploads';
    const isOwner = check.ownerPrefix === teacherId || (Boolean(loginId) && check.ownerPrefix === loginId);

    if (!isAdmin && !isLibraryBucket && !isChatShared && !isOwner) {
      res.status(403).json({ ok: false, error: "Ushbu faylga kirish huquqi yo'q" });
      return;
    }

    const sendBufferWithRange = (buf: Buffer, contentType: string) => {
      const total = buf.length;
      const rangeHeader = String(req.headers.range || '').trim();
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
        const start = rawStart ? Number.parseInt(rawStart, 10) : 0;
        const end = rawEnd ? Number.parseInt(rawEnd, 10) : total - 1;
        if (
          Number.isFinite(start) &&
          Number.isFinite(end) &&
          start >= 0 &&
          end >= start &&
          start < total
        ) {
          const safeEnd = Math.min(total - 1, end);
          const slice = buf.subarray(start, safeEnd + 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${total}`);
          res.setHeader('Content-Length', String(slice.length));
          res.send(slice);
          return;
        }
      }

      res.setHeader('Content-Length', String(total));
      res.send(buf);
    };

    const canonicalPath = `${check.bucket}/${check.objectPath}`;
    const ext = path.extname(check.objectPath).toLowerCase();
    const fallbackMime =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === '.doc'
        ? 'application/msword'
        : ext === '.pptx'
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : ext === '.epub'
        ? 'application/epub+zip'
        : ext === '.txt' || ext === '.md'
        ? 'text/plain; charset=utf-8'
        : ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
        ? 'image/gif'
        : ext === '.heic'
        ? 'image/heic'
        : ext === '.mp3'
        ? 'audio/mpeg'
        : ext === '.webm'
        ? 'audio/webm'
        : ext === '.ogg' || ext === '.oga' || ext === '.opus'
        ? 'audio/ogg'
        : ext === '.m4a'
        ? 'audio/mp4'
        : ext === '.wav'
        ? 'audio/wav'
        : ext === '.mp4'
        ? 'video/mp4'
        : ext === '.mov'
        ? 'video/quicktime'
        : 'application/octet-stream';

    // 1) Primary: Cloudflare R2 direct object fetch
    if (isR2Configured()) {
      const obj = await getObjectBufferFromR2(canonicalPath);
      if (obj && obj.buffer.length > 0) {
        sendBufferWithRange(obj.buffer, obj.contentType || fallbackMime);
        return;
      }
    }

    // 2) Fallback: Supabase Storage authenticated download
    if (cfg.url && cfg.serviceKey) {
      const encodedObj = check.objectPath.split('/').map(encodeURIComponent).join('/');
      const sbUrl = `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(check.bucket)}/${encodedObj}`;
      try {
        const resp = await fetch(sbUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cfg.serviceKey}`,
            apikey: cfg.serviceKey,
          },
          signal: AbortSignal.timeout(20000),
        });
        if (resp.ok) {
          const buf = Buffer.from(await resp.arrayBuffer());
          sendBufferWithRange(buf, String(resp.headers.get('content-type') || fallbackMime).split(';')[0]);
          return;
        }
      } catch {
        // fall through to local file check
      }
    }

    // 3) Tertiary: Local uploads directory (strict basename confinement)
    const safeLocalName = path.basename(check.objectPath);
    const localFullPath = path.resolve(deps.uploadsDir, safeLocalName);
    if (localFullPath.startsWith(path.resolve(deps.uploadsDir)) && fs.existsSync(localFullPath)) {
      const buf = fs.readFileSync(localFullPath);
      sendBufferWithRange(buf, fallbackMime);
      return;
    }

    if (check.bucket === 'catalog-books') {
      res.status(404).json({
        ok: false,
        code: 'R2_PDF_NOT_UPLOADED',
        r2Key: canonicalPath,
        error: `Ushbu darslik PDF fayli hali Cloudflare R2 omboriga yuklanmagan (${canonicalPath})`,
      });
      return;
    }

    res.status(404).json({ ok: false, error: 'Fayl topilmadi' });
  };

  app.get('/api/media/stream', handleMediaStream);
  app.get('/api/media/stream/:bookId', handleMediaStream);

  // ==========================================================================
  // 1A. STRICT YOUTUBE LINK VALIDATOR (oEmbed verification)
  //     POST /api/library/validate-youtube
  // ==========================================================================
  app.post('/api/library/validate-youtube', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const rawUrl = String(req.body?.url || '').trim();
    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) {
      res.status(400).json({
        ok: false,
        valid: false,
        error: "Faqat haqiqiy YouTube havolasini kiriting (masalan: https://www.youtube.com/watch?v=... yoki https://youtu.be/...).",
      });
      return;
    }
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}`;
    const thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    try {
      const oembedResp = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!oembedResp.ok) {
        res.status(400).json({
          ok: false,
          valid: false,
          error: "Bu YouTube videosi topilmadi yoki yopiq. Iltimos, mavjud va ochiq video havolasini kiriting.",
        });
        return;
      }
      const meta: any = await oembedResp.json().catch(() => ({}));
      res.json({
        ok: true,
        valid: true,
        videoId,
        watchUrl,
        embedUrl,
        title: String(meta?.title || '').trim(),
        authorName: String(meta?.author_name || '').trim(),
        thumbnailUrl: String(meta?.thumbnail_url || thumbnailUrl),
      });
    } catch {
      res.status(400).json({
        ok: false,
        valid: false,
        error: "YouTube videosini tekshirib bo'lmadi. Havola to'g'riligini qayta tekshiring.",
      });
    }
  });

  const canWriteCurriculum = (u: any): boolean => {
    const r = String(u?.dbRole || u?.role || '').trim().toLowerCase();
    return ['admin', 'director', 'super_admin', 'owner', 'reception', 'main_teacher', 'support_teacher', 'teacher', 'head_teacher'].includes(r);
  };

  // ==========================================================================
  // 1B. FROZEN BOOK INTELLIGENCE (Analyzes ONCE, caches in DB permanently)
  //     POST /api/library/books/:bookId/analyze
  // ==========================================================================
  app.post('/api/library/books/:bookId/analyze', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!canWriteCurriculum(user)) {
      res.status(403).json({ ok: false, error: "Bu amal faqat ustoz va ma'muriyat uchun ruxsat etilgan." });
      return;
    }
    const bookId = String(req.params.bookId || '').trim();
    const force = Boolean(req.body?.force);
    const bodyTitle = String(req.body?.title || '').trim();
    const bodyLevel = String(req.body?.level || '').trim();
    const bodySubject = String(req.body?.subject || '').trim();
    const bodyDescription = String(req.body?.description || '').trim();
    const bodyUnits = Number(req.body?.totalUnits || 0);

    const cfg = deps.resolveSupabaseConfig();
    let bookRow: any = null;
    let matRow: any = null;
    let sampleText = '';

    if (isUuid(bookId)) {
      const [bRes, mRes, cRes] = await Promise.all([
        sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `library_materials?material_id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&select=unit_number,content&order=page_number.asc&limit=10`),
      ]);
      bookRow = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
      matRow = mRes.ok && Array.isArray(mRes.data) ? mRes.data[0] : null;
      if (cRes.ok && Array.isArray(cRes.data) && cRes.data.length > 0) {
        sampleText = cRes.data.map((c: any) => `[Unit ${c.unit_number}] ${String(c.content || '').slice(0, 350)}`).join('\n');
      }
    }

    const cachedAnalysis =
      bookRow?.analysis_json && typeof bookRow.analysis_json === 'object' && bookRow.analysis_json.summaryUz
        ? bookRow.analysis_json
        : matRow?.metadata_json?.bookAnalysis && matRow.metadata_json.bookAnalysis.summaryUz
          ? matRow.metadata_json.bookAnalysis
          : null;

    if (cachedAnalysis && !force) {
      res.json({ ok: true, cached: true, analysis: cachedAnalysis });
      return;
    }

    const resolvedTitle = bookRow?.title || matRow?.title || bodyTitle || 'Darslik';
    const resolvedLevel = matRow?.level || bodyLevel || '';
    const resolvedSubject = matRow?.subject || bodySubject || '';
    const resolvedDesc = matRow?.description || bodyDescription || '';
    const resolvedUnits = Number(bookRow?.total_units || bodyUnits || 12);

    let analysis: BookAnalysisResult = buildDeterministicBookAnalysis({
      title: resolvedTitle,
      level: resolvedLevel,
      subject: resolvedSubject,
      description: resolvedDesc,
      totalUnits: resolvedUnits,
      sampleText,
    });

    try {
      const prompt = [
        `Kitob nomi: ${resolvedTitle}`,
        resolvedLevel ? `Daraja: ${resolvedLevel}` : '',
        resolvedSubject ? `Fan: ${resolvedSubject}` : '',
        resolvedDesc ? `Tavsif: ${resolvedDesc}` : '',
        `Taxminiy Unit soni: ${resolvedUnits}`,
        sampleText ? `Kitobdan parchalar:\n${sampleText.slice(0, 2600)}` : '',
        '',
        'Return ONLY valid JSON (literary Uzbek, zero emojis, zero model names):',
        '{',
        '  "level": "A2 / B1 / B2 / IELTS ...",',
        '  "targetAudienceUz": "Kimlar uchun mo‘ljallangan (1 qisqa jumla)",',
        '  "summaryUz": "Kitob mazmuni va o‘quv qiymati (2 jumla)",',
        '  "totalUnits": 12,',
        '  "unitTitles": ["Unit 1: ...", "Unit 2: ..."],',
        '  "compatibleTestTypes": ["reading_quiz", "vocabulary_match", "gap_fill", "grammar_practice", "ielts_tfng", "speaking_prompts", "dictation"],',
        '  "incompatibleTestTypes": [{"type": "listening_raw", "reasonUz": "Nega mos emas"}]',
        '}',
      ]
        .filter(Boolean)
        .join('\n');

      const aiRes = await callNvidiaChat({
        task: 'chat',
        messages: [
          {
            role: 'system',
            content:
              'You are an EdTech curriculum analyst. Analyze the textbook ONCE into clean structured JSON in literary Uzbek. Return JSON only.',
          },
          { role: 'user', content: prompt },
        ],
        maxTokens: 1100,
        temperature: 0.2,
      });
      const parsed = aiRes?.text ? parseJsonSafely(aiRes.text) : null;
      if (parsed && parsed.summaryUz) {
        analysis = {
          level: sanitizeUzbekAiReply(parsed.level || analysis.level),
          targetAudienceUz: sanitizeUzbekAiReply(parsed.targetAudienceUz || analysis.targetAudienceUz),
          summaryUz: sanitizeUzbekAiReply(parsed.summaryUz),
          totalUnits: Math.max(1, Math.min(30, Number(parsed.totalUnits) || analysis.totalUnits)),
          unitTitles:
            Array.isArray(parsed.unitTitles) && parsed.unitTitles.length > 0
              ? parsed.unitTitles.slice(0, 30).map((t: any) => sanitizeUzbekAiReply(t))
              : analysis.unitTitles,
          compatibleTestTypes:
            Array.isArray(parsed.compatibleTestTypes) && parsed.compatibleTestTypes.length > 0
              ? parsed.compatibleTestTypes.map(String)
              : analysis.compatibleTestTypes,
          incompatibleTestTypes: Array.isArray(parsed.incompatibleTestTypes)
            ? parsed.incompatibleTestTypes.slice(0, 5).map((x: any) => ({
                type: String(x?.type || 'other'),
                reasonUz: sanitizeUzbekAiReply(x?.reasonUz || ''),
              }))
            : analysis.incompatibleTestTypes,
          analyzedAt: getTashkentNow().iso,
        };
      }
    } catch {
      // Deterministic analysis already ready
    }

    // Freeze into DB so future views cost 0 tokens
    if (isUuid(bookId)) {
      if (bookRow) {
        await sbRest(
          cfg,
          'PATCH',
          `library_books?id=eq.${encodeURIComponent(bookId)}`,
          { analysis_json: analysis, total_units: analysis.totalUnits },
          'return=minimal'
        ).catch(() => {});
      }
      if (matRow) {
        const nextMeta = { ...(matRow.metadata_json || {}), bookAnalysis: analysis };
        await sbRest(
          cfg,
          'PATCH',
          `library_materials?material_id=eq.${encodeURIComponent(bookId)}`,
          { metadata_json: nextMeta },
          'return=minimal'
        ).catch(() => {});
      }
    }

    res.json({ ok: true, cached: false, analysis });
  });

  // ==========================================================================
  // 1C. SMART COURSE PACING PLANNER (Uses frozen units + group cadence)
  //     POST /api/library/books/:bookId/pacing-plan
  // ==========================================================================
  app.post('/api/library/books/:bookId/pacing-plan', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = String(req.params.bookId || '').trim();
    const {
      groupId = '',
      groupName = 'Guruh',
      groupLevel = 'Elementary',
      bookTitle = 'Darslik',
      scheduleDays = 'Du-Cho-Ju',
      currentUnit = 1,
      totalUnits = 12,
      lessonsPerUnit = 1,
      studentCount = 0,
      startDate = getTashkentNow().date,
    } = req.body || {};

    const cfg = deps.resolveSupabaseConfig();
    let unitTitles: string[] = [];
    let kitPageRanges: Record<number, string> = {};
    if (isUuid(bookId)) {
      const [bRes, kitsRes] = await Promise.all([
        sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&order=unit_number.asc&limit=60`),
      ]);
      const bk = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
      const kits = kitsRes.ok && Array.isArray(kitsRes.data) ? kitsRes.data : [];
      if (kits.length > 0) {
        unitTitles = kits.map((k: any) => String(k.unit_title || `Unit ${k.unit_number}`).trim());
        kits.forEach((k: any) => {
          const uNum = Number(k.unit_number) || 1;
          kitPageRanges[uNum] = `${k.page_start || (uNum - 1) * 8 + 1}-${k.page_end || uNum * 8}`;
        });
      } else if (Array.isArray(bk?.analysis_json?.unitTitles)) {
        unitTitles = bk.analysis_json.unitTitles;
      } else if (Array.isArray(bk?.analysis_json?.units)) {
        unitTitles = bk.analysis_json.units.map((u: any, idx: number) =>
          String(u?.title || `Unit ${u?.unit_number || idx + 1}`).trim()
        );
      }
    }

    const safeTotal = Math.max(1, Math.min(60, unitTitles.length || Number(totalUnits) || 12));
    const safeCurrent = Math.max(1, Math.min(safeTotal, Number(currentUnit) || 1));
    const safePerUnit = Math.max(1, Math.min(4, Number(lessonsPerUnit) || 1));
    const remainingUnits = safeTotal - safeCurrent + 1;
    const totalLessonsNeeded = remainingUnits * safePerUnit;

    const unitsInput = Array.from({ length: remainingUnits }, (_, idx) => {
      const uNum = safeCurrent + idx;
      const knownTitle = unitTitles[uNum - 1] || `Unit ${uNum} — ${bookTitle}`;
      return {
        unitNumber: uNum,
        label: `Unit ${uNum}`,
        title: knownTitle,
        startChunkIndex: 0,
        endChunkIndex: 0,
        pageStart: (uNum - 1) * 8 + 1,
        pageEnd: uNum * 8,
        sampleExcerpt: '',
      };
    });

    const pacing = buildBookPacingSchedule({
      bookTitle: String(bookTitle),
      units: unitsInput,
      totalLessons: totalLessonsNeeded,
      unitsCountOverride: remainingUnits,
      scheduleDays: String(scheduleDays || 'Du-Cho-Ju'),
      startDateIso: String(startDate || getTashkentNow().date),
    });

    const daysPerWeek = String(scheduleDays || '').toLowerCase().includes('har') ? 5 : 3;
    const weeksEstimate = Math.max(1, Math.ceil(totalLessonsNeeded / daysPerWeek));
    const finishDate = pacing[pacing.length - 1]?.dateIso || startDate;

    const unifiedSlots = pacing.map((item, idx) => {
      const uNum = safeCurrent + Math.min(remainingUnits - 1, Math.floor(idx / safePerUnit));
      const realTitle = unitTitles[uNum - 1] || item.topicTitle || `Unit ${uNum}`;
      const pageRange = kitPageRanges[uNum] || `${(uNum - 1) * 8 + 1}-${uNum * 8}`;
      return {
        lessonIndex: idx + 1,
        lessonNumber: idx + 1,
        unitNumber: uNum,
        dateIso: item.dateIso,
        unitRange: item.unitRange || `Unit ${uNum}`,
        unitTitle: realTitle,
        topicTitle: realTitle,
        pageRange,
      };
    });

    res.json({
      ok: true,
      bookId,
      groupId: String(groupId),
      summaryUz: `${groupName} (${groupLevel}, ${studentCount || 'faol'} o‘quvchi) uchun Unit ${safeCurrent} dan Unit ${safeTotal} gacha ${totalLessonsNeeded} ta dars (${weeksEstimate} hafta, yakun: ${finishDate}) taqsimlandi.`,
      currentUnit: safeCurrent,
      totalUnits: safeTotal,
      totalLessons: totalLessonsNeeded,
      totalRemainingLessons: totalLessonsNeeded,
      lessonsPerMonth: daysPerWeek * 4,
      finishDate,
      estimatedFinishDate: finishDate,
      slots: unifiedSlots,
      schedule: unifiedSlots,
    });
  });

  // ==========================================================================
  // 1D. LIBRARY BOOK COMMENTS (Persisted per book/material in library_book_comments)
  //     GET  /api/library/materials/:id/comments
  //     POST /api/library/materials/:id/comments
  // ==========================================================================
  app.get('/api/library/materials/:id/comments', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = String(req.params.id || '').trim();
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori kerak' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const collected: Array<{
      id: string;
      bookId: string;
      materialId: string;
      authorName: string;
      authorRole: string;
      body: string;
      bodyText: string;
      commentText: string;
      createdAt: string;
    }> = [];
    const seenIds = new Set<string>();

    const pushComment = (c: any) => {
      const id = String(c?.id || '');
      const text = String(c?.body || c?.body_text || c?.bodyText || c?.commentText || '').trim();
      if (!id || !text || seenIds.has(id)) return;
      seenIds.add(id);
      collected.push({
        id,
        bookId: String(c?.book_id || c?.material_id || bookId),
        materialId: String(c?.book_id || c?.material_id || bookId),
        authorName: String(c?.author_name || c?.authorName || "O'qituvchi"),
        authorRole: String(c?.author_role || c?.authorRole || "O'qituvchi"),
        body: text,
        bodyText: text,
        commentText: text,
        createdAt: String(c?.created_at || c?.createdAt || ''),
      });
    };

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const qPrimary = await sbRest(
        cfg,
        'GET',
        `library_book_comments?book_id=eq.${encodeURIComponent(bookId)}&order=created_at.desc&limit=50`
      );
      if (qPrimary.ok && Array.isArray(qPrimary.data)) {
        qPrimary.data.forEach(pushComment);
      }
      const qLegacy = await sbRest(
        cfg,
        'GET',
        `library_material_comments?material_id=eq.${encodeURIComponent(bookId)}&order=created_at.desc&limit=50`
      );
      if (qLegacy.ok && Array.isArray(qLegacy.data)) {
        qLegacy.data.forEach(pushComment);
      }
    }

    const store = readLocalStore();
    for (const lc of store.comments) {
      if (String(lc?.book_id || lc?.material_id || '') === bookId) {
        pushComment(lc);
      }
    }

    collected.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ ok: true, comments: collected });
  });

  app.post('/api/library/materials/:id/comments', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = String(req.params.id || '').trim();
    const bodyText = String(req.body?.body || req.body?.bodyText || req.body?.commentText || req.body?.text || '').trim();
    if (!bookId || bodyText.length < 2) {
      res.status(400).json({ ok: false, error: 'Izoh matnini kamida 2 ta belgidan iborat qilib kiriting' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const commentId = crypto.randomUUID();
    const authorName = String(user.name || user.fullName || "O'qituvchi").slice(0, 80);
    const authorRole = String(user.role || "O'qituvchi").slice(0, 40);
    const cleanBody = bodyText.slice(0, 2000);
    const createdAt = getTashkentNow().iso;

    const cfg = deps.resolveSupabaseConfig();
    let persistedRemote = false;

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      // 1. Primary table from migration 015: library_book_comments
      const primaryRecord = {
        id: commentId,
        book_id: bookId,
        teacher_id: isUuid(teacherId) ? teacherId : crypto.randomUUID(),
        author_name: authorName,
        body: cleanBody,
        created_at: createdAt,
      };
      const insPrimary = await sbRest(cfg, 'POST', 'library_book_comments', primaryRecord, 'return=representation');
      if (insPrimary.ok) {
        persistedRemote = true;
      } else {
        // 2. Fallback legacy table: library_material_comments
        const legacyRecord = {
          id: commentId,
          material_id: bookId,
          author_id: teacherId || 'teacher',
          author_name: authorName,
          author_role: authorRole,
          body_text: cleanBody,
          created_at: createdAt,
        };
        const insLegacy = await sbRest(cfg, 'POST', 'library_material_comments', legacyRecord, 'return=representation');
        if (insLegacy.ok) {
          persistedRemote = true;
        }
      }
    }

    if (!persistedRemote) {
      const store = readLocalStore();
      store.comments.unshift({
        id: commentId,
        book_id: bookId,
        material_id: bookId,
        teacher_id: teacherId || 'teacher',
        author_name: authorName,
        author_role: authorRole,
        body: cleanBody,
        body_text: cleanBody,
        created_at: createdAt,
      });
      writeLocalStore(store);
    }

    res.status(201).json({
      ok: true,
      persistedRemote,
      comment: {
        id: commentId,
        bookId,
        materialId: bookId,
        authorName,
        authorRole,
        body: cleanBody,
        bodyText: cleanBody,
        commentText: cleanBody,
        createdAt,
      },
    });
  });

  // ==========================================================================
  // 1B. GROUP UNIT PROGRESS TRACKER (Darslarim Curriculum Center — Single Source of Truth)
  //     GET  /api/groups/unit-progress-all
  //     GET  /api/groups/:groupId/unit-progress
  //     POST /api/groups/:groupId/unit-progress
  // ==========================================================================
  app.get('/api/groups/unit-progress-all', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const cfg = deps.resolveSupabaseConfig();
    const list = await listAllGroupUnitProgress(cfg, teacherId);
    const byGroup: Record<string, any> = {};
    for (const item of list) {
      if (item.group_id) byGroup[item.group_id] = item;
    }
    res.json({ ok: true, items: list, byGroup });
  });

  app.get('/api/groups/:groupId/unit-progress', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.params.groupId || '').trim();
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanishi shart' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const progress = await getGroupUnitProgress(cfg, teacherId, groupId);
    res.json({ ok: true, progress });
  });

  app.post('/api/groups/:groupId/unit-progress', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const userRoleLow = String(user?.dbRole || user?.role || '').toLowerCase();
    const canEditAnyGroup = ['admin', 'director', 'super_admin', 'owner', 'reception'].includes(userRoleLow);
    const isTeacherRole = ['main_teacher', 'support_teacher', 'teacher', 'head_teacher'].includes(userRoleLow);
    if (!canEditAnyGroup && !isTeacherRole) {
      res.status(403).json({ ok: false, error: "Unit progressini faqat ustoz yoki admin o'zgartira oladi" });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.params.groupId || '').trim();
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanishi shart' });
      return;
    }
    const body = req.body || {};
    const cfg = deps.resolveSupabaseConfig();
    if (!canEditAnyGroup && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const encGid = encodeURIComponent(groupId);
      const qFilter = isUuid(groupId) ? `group_id=eq.${encGid}` : `group_code=eq.${encGid}`;
      const gCheck = await sbRest(cfg, 'GET', `groups?${qFilter}&select=main_teacher_id,support_teacher_id,third_teacher_id&limit=1`);
      const gRow = Array.isArray(gCheck.data) ? gCheck.data[0] : null;
      if (
        !gRow ||
        (String(gRow.main_teacher_id || '') !== teacherId &&
          String(gRow.support_teacher_id || '') !== teacherId &&
          String(gRow.third_teacher_id || '') !== teacherId)
      ) {
        res.status(403).json({ ok: false, error: "Faqat o'z guruhingizdagi Unit progressini yangilashingiz mumkin" });
        return;
      }
    }
    const progress = await upsertGroupUnitProgress(cfg, teacherId, {
      groupId,
      bookId: body.bookId ?? body.book_id,
      bookTitle: body.bookTitle ?? body.book_title,
      currentUnit: body.currentUnit ?? body.current_unit,
      mergedUnits: body.mergedUnits ?? body.merged_units,
      totalUnits: body.totalUnits ?? body.total_units,
      completedUnits: body.completedUnits ?? body.completed_units,
      extraUnits: body.extraUnits ?? body.extra_units,
    });

    // Sync canonical unit string back to groups table in Supabase so Home/Journal/Homework/Darslarim match 100%
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const mergedArr = Array.isArray(progress.merged_units) ? progress.merged_units : [];
      const canonicalUnitCode =
        mergedArr.length > 1
          ? `Unit ${mergedArr[0]}–${mergedArr[mergedArr.length - 1]}`
          : `Unit ${progress.current_unit}`;
      const encGid = encodeURIComponent(groupId);
      const encTid = encodeURIComponent(teacherId);
      const groupFilter = isUuid(groupId)
        ? (canEditAnyGroup ? `group_id=eq.${encGid}` : `group_id=eq.${encGid}&main_teacher_id=eq.${encTid}`)
        : (canEditAnyGroup ? `group_code=eq.${encGid}` : `group_code=eq.${encGid}&main_teacher_id=eq.${encTid}`);
      await sbRest(
        cfg,
        'PATCH',
        `groups?${groupFilter}`,
        {
          current_unit_code: canonicalUnitCode,
          current_unit_title: canonicalUnitCode,
          merged_unit_codes: mergedArr.length > 1 ? mergedArr.map((n) => `Unit ${n}`) : [],
        },
        'return=minimal'
      ).catch(() => {});
      broadcastWsEvent('lesson:live_changed', { action: 'unit_updated', groupId, currentUnit: progress.current_unit });

      // Ensure unit homework exists automatically when currentUnit is set/advanced
      if (Number(progress.current_unit) >= 1) {
        void ensureAutoHomeworkForGroupUnit(cfg, {
          teacherId,
          groupId,
          bookId: progress.book_id || undefined,
          bookTitle: progress.book_title || undefined,
          unitNumber: Number(progress.current_unit),
        }).catch(() => {});
      }
    }

    res.json({ ok: true, progress });
  });

  // ==========================================================================
  // 1C. MAGPIE TTS AUDIO ENDPOINT (Dictation & Pronunciation Studio)
  //     POST /api/library/tts
  // ==========================================================================
  app.post('/api/library/tts', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 1200);
    if (!text) {
      res.status(400).json({ ok: false, error: 'Ovozga aylantirish uchun matn kiriting' });
      return;
    }
    const audio = await callNvidiaTts(text);
    if (!audio) {
      res.json({
        ok: true,
        fallbackWebSpeech: true,
        text,
      });
      return;
    }
    res.json({
      ok: true,
      fallbackWebSpeech: false,
      mimeType: audio.mimeType,
      audioDataUrl: `data:${audio.mimeType};base64,${audio.buffer.toString('base64')}`,
    });
  });

  // ==========================================================================
  // 2. LIBRARY BOOKS UPLOAD, PARSE, EMBED & AUTO-UNIT SCHEDULING
  //    POST /api/library/books
  //    GET  /api/library/books?groupId=...
  // ==========================================================================
  app.post('/api/library/books', rawMultipartLimit, jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!canWriteCurriculum(user)) {
      res.status(403).json({ ok: false, error: "Darslik yuklash faqat ustoz va ma'muriyat uchun." });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    if (!teacherId) {
      res.status(400).json({ ok: false, error: "O'qituvchi identifikatori aniqlanmadi" });
      return;
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let title = '';
    let groupId = '';
    let totalUnits = 12;
    let totalLessons = 12;
    let isCenterBook = false;
    let rawTextInput = '';
    let fileBuffer: Buffer | null = null;
    let fileName = 'textbook.pdf';
    let mimeType = 'application/pdf';
    let preuploadedStoragePath = '';
    let preuploadedFileUrl = '';

    if (contentType.includes('multipart/form-data') && Buffer.isBuffer(req.body)) {
      const parsed = parseMultipartBuffer(req.body, String(req.headers['content-type'] || ''));
      title = String(parsed.fields.title || '').trim();
      groupId = String(parsed.fields.groupId || parsed.fields.group_id || '').trim();
      totalUnits = Math.max(1, Math.min(60, Number(parsed.fields.totalUnits || parsed.fields.total_units) || 12));
      totalLessons = Math.max(1, Math.min(120, Number(parsed.fields.totalLessons || parsed.fields.total_lessons) || 12));
      isCenterBook = String(parsed.fields.isCenterBook || '').toLowerCase() === 'true';
      rawTextInput = String(parsed.fields.text || '').trim();
      preuploadedStoragePath = String(parsed.fields.storagePath || parsed.fields.storage_path || '').trim();
      preuploadedFileUrl = String(parsed.fields.fileUrl || parsed.fields.file_url || '').trim();
      const uploadedFile = parsed.files[0];
      if (uploadedFile) {
        fileBuffer = uploadedFile.buffer;
        fileName = uploadedFile.fileName;
        mimeType = uploadedFile.mimeType;
      }
    } else {
      const body = req.body || {};
      title = String(body.title || '').trim();
      groupId = String(body.groupId || body.group_id || '').trim();
      totalUnits = Math.max(1, Math.min(60, Number(body.totalUnits || body.total_units) || 12));
      totalLessons = Math.max(1, Math.min(120, Number(body.totalLessons || body.total_lessons) || 12));
      isCenterBook = Boolean(body.isCenterBook);
      rawTextInput = String(body.text || body.content || '').trim();
      fileName = String(body.fileName || 'textbook.pdf');
      mimeType = String(body.mimeType || 'application/pdf');
      preuploadedStoragePath = String(body.storagePath || body.storage_path || '').trim();
      preuploadedFileUrl = String(body.fileUrl || body.file_url || '').trim();
      if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:')) {
        const comma = body.dataUrl.indexOf(',');
        if (comma > 0) {
          mimeType = String(body.mimeType || body.dataUrl.slice(5, comma).split(';')[0] || mimeType).toLowerCase();
          fileBuffer = Buffer.from(body.dataUrl.slice(comma + 1), 'base64');
        }
      }
    }

    if (!fileBuffer && !rawTextInput && !preuploadedStoragePath && !preuploadedFileUrl) {
      res.status(400).json({ ok: false, error: 'Kitob fayli yoki matni kiritilishi shart' });
      return;
    }

    const bookId = crypto.randomUUID();
    const safeTitle = title || path.basename(fileName, path.extname(fileName)) || 'Yangi darslik';
    const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
    let storagePath = preuploadedStoragePath;
    let signedUrl = preuploadedFileUrl;
    let storageProvider: 'r2' | 'supabase' | 'external' = storagePath ? 'r2' : 'external';

    if (fileBuffer && fileBuffer.length > 0) {
      const validatedBook = validateUploadedBuffer({
        buffer: fileBuffer,
        fileName,
        mimeType,
        maxBytes: MAX_FILE_BYTES,
        allowedCategories: ['pdf', 'document'],
      });
      if (!validatedBook.ok) {
        res.status(validatedBook.httpStatus).json({
          ok: false,
          code: validatedBook.code,
          error: validatedBook.error,
        });
        return;
      }
      const ext = validatedBook.ext;
      mimeType = validatedBook.mimeType;
      const bookFileName = `${bookId}-${sanitizeFileName(fileName).replace(/\.[^.]+$/, '')}${ext}`;
      try {
        const uploaded = await uploadMediaR2First(
          deps,
          'library-books',
          ownerFolder,
          bookFileName,
          fileBuffer,
          mimeType,
          3600
        );
        if (uploaded) {
          storagePath = uploaded.storagePath;
          signedUrl = uploaded.signedUrl;
          storageProvider = uploaded.storage;
        }
      } catch (r2Err: any) {
        res.status(r2Err?.httpStatus || 502).json({
          ok: false,
          code: r2Err?.code || 'R2_UPLOAD_FAILED',
          httpStatus: r2Err?.httpStatus || 502,
          error: r2Err?.message || 'Kitobni Cloudflare R2 xotirasiga yuklab bo‘lmadi.',
        });
        return;
      }
    } else if (storagePath && !signedUrl && isR2Configured()) {
      signedUrl = (await getR2PresignedUrl(storagePath, 7 * 24 * 3600)) || '';
    }

    // Fast immediate persistence (<300ms): save book & initial unit schedule right away!
    const quickText =
      rawTextInput ||
      (fileBuffer && fileBuffer.length <= 2 * 1024 * 1024
        ? extractTextFromBuffer(fileBuffer, fileName, mimeType)
        : '');
    const initialParsed = detectUnitsAndChunkText(
      quickText && quickText.trim().length >= 20
        ? quickText
        : `${safeTitle}\nUnit 1: Asosiy mavzu va mashqlar.`,
      safeTitle
    );
    const detectedUnits = Math.max(totalUnits, initialParsed.units.length || 1);

    const bookCategory =
      String(req.body?.bookCategory || req.body?.book_category || '').trim().toLowerCase() === 'library'
        ? 'library'
        : 'coursebook';
    const nowIso = getTashkentNow().iso;
    const bookRecord = {
      id: bookId,
      teacher_id: teacherId,
      group_id: groupId,
      is_center_book: isCenterBook && ['admin', 'director', 'reception'].includes(String(user.dbRole || user.role || '').toLowerCase()),
      book_category: bookCategory,
      title: safeTitle,
      file_path: storagePath || signedUrl,
      total_units: detectedUnits,
      total_lessons: totalLessons,
      status: 'indexing',
      created_at: nowIso,
    };

    const scheduleRows = buildLessonUnitScheduleRows({
      bookId,
      groupId,
      teacherId,
      totalLessons,
      unitCount: detectedUnits,
      startDate: getTashkentNow().date,
      unitsMeta: initialParsed.units,
    });

    const cfg = deps.resolveSupabaseConfig();
    let persistedToSupabase = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const bIns = await sbRest(cfg, 'POST', 'library_books', bookRecord, 'return=representation');
      if (bIns.ok) {
        persistedToSupabase = true;
        if (scheduleRows.length > 0) {
          sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=minimal').catch(() => {});
        }
      } else if (!isMissingTableError(bIns)) {
        console.error('[ragRoutes] library_books insert failed:', bIns.status, bIns.errText);
        const mapped = formatSupabaseError(bIns, "Kitob bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      } else {
        console.warn('[ragRoutes] library_books table missing in Supabase; falling back to local store');
      }
    }

    if (!persistedToSupabase) {
      const store = readLocalStore();
      store.books.unshift(bookRecord);
      store.schedules.push(...scheduleRows);
      writeLocalStore(store);
    }

    // Respond IMMEDIATELY to UI (1-3s, zero 1-hour spinner!)
    res.status(201).json({
      ok: true,
      storage: storageProvider,
      book: {
        ...bookRecord,
        storagePath: storagePath || undefined,
        signedUrl: signedUrl || undefined,
        streamUrl: `/api/media/stream/${encodeURIComponent(bookId)}`,
      },
      chunksIndexed: initialParsed.chunks.length,
      unitsDetected: detectedUnits,
      schedule: scheduleRows,
    });

    // Background async RAG parsing + NVIDIA embeddings + frozen book_unit_kits + book_indexed notification
    void (async () => {
      try {
        let extractedText = quickText;
        let sourceBuf = fileBuffer;
        if (!extractedText && !sourceBuf && storagePath && isR2Configured()) {
          const r2Obj = await getObjectBufferFromR2(storagePath);
          if (r2Obj?.buffer) sourceBuf = r2Obj.buffer;
        }
        if (!extractedText && sourceBuf) {
          const nimParsed = await callNvidiaParseDocument({
            buffer: sourceBuf,
            mimeType,
            fileName,
          }).catch(() => null);
          extractedText = nimParsed || extractTextFromBuffer(sourceBuf, fileName, mimeType);
        }
        if (!extractedText || extractedText.trim().length < 20) {
          extractedText = `${safeTitle}\nUnit 1: Asosiy mavzu va mashqlar.`;
        }
        const parsedFull = detectUnitsAndChunkText(extractedText, safeTitle);
        const limitedChunks = parsedFull.chunks.slice(0, 100);
        let detectedUnitsList = parsedFull.units;

        // If regex found fewer than 2 units, try AI TOC extraction ONCE from the opening pages/title
        if (detectedUnitsList.length < 2) {
          try {
            const tocSample = extractedText.slice(0, 4500);
            const aiToc = await callNvidiaChat({
              task: 'fast_router',
              maxTokens: 900,
              temperature: 0.2,
              messages: [
                {
                  role: 'system',
                  content:
                    'You extract the real Table of Contents / Units list of a textbook. Return STRICT JSON ONLY: {"total_units": number, "units": [{"unit_number": 1, "title": "Real Unit Title", "page_start": 1, "page_end": 10}]}. Use actual unit titles from the text or standard syllabus for this named book. Maximum 24 units.',
                },
                {
                  role: 'user',
                  content: `Book title: "${safeTitle}"\nExcerpt:\n${tocSample}`,
                },
              ],
            }).catch(() => null);
            const parsedToc = parseJsonSafely(aiToc?.text || '');
            if (Array.isArray(parsedToc?.units) && parsedToc.units.length >= 2) {
              detectedUnitsList = parsedToc.units.slice(0, 30).map((u: any, idx: number) => ({
                unitNumber: Number(u.unit_number) || idx + 1,
                label: `Unit ${Number(u.unit_number) || idx + 1}`,
                title: String(u.title || `Unit ${idx + 1}`).trim(),
                startChunkIndex: 0,
                endChunkIndex: 0,
                pageStart: Math.max(1, Number(u.page_start) || idx * 8 + 1),
                pageEnd: Math.max(1, Number(u.page_end) || (idx + 1) * 8),
                sampleExcerpt: '',
              }));
            }
          } catch {
            // fallback cleanly to regex units
          }
        }

        const finalUnitsCount = Math.max(1, detectedUnitsList.length || detectedUnits);

        const embeddings: Array<number[] | null> = new Array(limitedChunks.length).fill(null);
        const batchSize = 16;
        for (let i = 0; i < limitedChunks.length; i += batchSize) {
          const slice = limitedChunks.slice(i, i + batchSize);
          const vecs = await callNvidiaEmbeddings(
            slice.map((c) => c.contentText),
            'passage'
          ).catch(() => null);
          if (vecs) {
            for (let j = 0; j < vecs.length; j++) {
              embeddings[i + j] = vecs[j];
            }
          }
        }
        const chunkRows = limitedChunks.map((c, idx) => ({
          id: crypto.randomUUID(),
          book_id: bookId,
          teacher_id: teacherId,
          group_id: groupId,
          unit_number: c.unitNumber || 1,
          page_number: c.pageApprox || 1,
          content: c.contentText,
          embedding: embeddings[idx] ? `[${embeddings[idx]!.join(',')}]` : null,
          metadata: {
            unitLabel: c.unitLabel,
            chunkIndex: c.chunkIndex,
            keywords: c.keywords,
          },
        }));

        const frozenKits = buildFrozenBookUnitKits({
          bookId,
          bookTitle: safeTitle,
          units: detectedUnitsList,
          chunks: limitedChunks,
        });

        const frozenAnalysis = {
          level: 'Pre-Intermediate',
          cefr_level: 'Pre-Intermediate',
          summaryUz: `${safeTitle} darsligi ${finalUnitsCount} ta Unit bo‘yicha indekslangan va dars/uyga vazifa uchun tayyor.`,
          summary_uz: `${safeTitle} darsligi ${finalUnitsCount} ta Unit bo‘yicha indekslangan va dars/uyga vazifa uchun tayyor.`,
          totalUnits: finalUnitsCount,
          total_units: finalUnitsCount,
          unitTitles: frozenKits.map((k) => String(k.unit_title)),
          units: frozenKits.map((k) => ({
            unit_number: k.unit_number,
            title: k.unit_title,
            page_start: k.page_start,
            page_end: k.page_end,
            focus: k.summary_uz,
          })),
          compatibleTestTypes: ['vocabulary_match', 'reading_quiz', 'grammar_practice', 'speaking_prompts', 'dictation'],
          compatible_test_types: [
            "Lug'at va Dictation",
            'Reading va tushunish testi',
            'Grammatika mashqlari',
            'Speaking savollari',
          ],
          analyzedAt: getTashkentNow().iso,
        };

        if (persistedToSupabase) {
          if (chunkRows.length > 0) {
            for (let i = 0; i < chunkRows.length; i += 25) {
              await sbRest(cfg, 'POST', 'library_chunks', chunkRows.slice(i, i + 25), 'return=minimal').catch(() => {});
            }
          }
          if (frozenKits.length > 0) {
            await sbRest(
              cfg,
              'POST',
              'book_unit_kits?on_conflict=book_id,unit_number',
              frozenKits,
              'resolution=merge-duplicates,return=minimal'
            ).catch(() => {});
          }
          await sbRest(
            cfg,
            'PATCH',
            `library_books?id=eq.${encodeURIComponent(bookId)}`,
            {
              status: 'ready',
              total_units: finalUnitsCount,
              analysis_json: frozenAnalysis,
            },
            'return=minimal'
          ).catch(() => {});
        } else {
          const store = readLocalStore();
          if (chunkRows.length > 0) {
            store.chunks.push(...chunkRows.map((c) => ({ ...c, embedding: null })));
          }
          const idx = store.books.findIndex((b) => b.id === bookId);
          if (idx >= 0) {
            store.books[idx].status = 'ready';
            store.books[idx].total_units = finalUnitsCount;
          }
          writeLocalStore(store);
        }

        // Notify teacher that background indexing + unit freezing completed
        await emitTeacherNotification({
          teacherId,
          groupId: groupId || undefined,
          type: 'book_indexed',
          categoryTag: 'Kutubxona',
          title: `"${safeTitle}" kitobi tayyor (${finalUnitsCount} ta Unit)`,
          body: `"${safeTitle}" darsligi to‘liq tahlil qilindi: ${finalUnitsCount} ta Unit va ${chunkRows.length} ta bo‘lim bazaga saqlandi.`,
          actionUrl: '/app/my-lessons',
        }).catch(() => {});
      } catch (bgErr: any) {
        console.warn('[ragRoutes] Background book chunk indexing warning:', bgErr?.message || bgErr);
        if (persistedToSupabase) {
          await sbRest(
            cfg,
            'PATCH',
            `library_books?id=eq.${encodeURIComponent(bookId)}`,
            { status: 'ready' },
            'return=minimal'
          ).catch(() => {});
        }
      }
    })();
  });

  /**
   * Optional background PDF optimization using qpdf or gs if installed on the server.
   * Uses execFile with shell: false and strict os.tmpdir() paths (zero shell injection).
   */
  async function tryOptimizePdfBuffer(sourceBuf: Buffer): Promise<Buffer | null> {
    if (!sourceBuf || sourceBuf.length < 150 * 1024) return null;
    const tmpId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const inPath = path.join(os.tmpdir(), `bis-in-${tmpId}.pdf`);
    const outPath = path.join(os.tmpdir(), `bis-out-${tmpId}.pdf`);
    try {
      await fs.promises.writeFile(inPath, sourceBuf);
      let optimized = false;
      try {
        await execFileAsync('qpdf', ['--linearize', '--object-streams=generate', inPath, outPath], {
          timeout: 25000,
        });
        optimized = fs.existsSync(outPath);
      } catch {
        try {
          await execFileAsync(
            'gs',
            [
              '-sDEVICE=pdfwrite',
              '-dCompatibilityLevel=1.4',
              '-dPDFSETTINGS=/ebook',
              '-dNOPAUSE',
              '-dQUIET',
              '-dBATCH',
              `-sOutputFile=${outPath}`,
              inPath,
            ],
            { timeout: 30000 }
          );
          optimized = fs.existsSync(outPath);
        } catch {
          optimized = false;
        }
      }
      if (!optimized) return null;
      const outBuf = await fs.promises.readFile(outPath);
      if (outBuf.length > 512 && outBuf.length < sourceBuf.length * 0.94) {
        return outBuf;
      }
      return null;
    } catch {
      return null;
    } finally {
      await fs.promises.unlink(inPath).catch(() => {});
      await fs.promises.unlink(outPath).catch(() => {});
    }
  }

  // ==========================================================================
  // 2A. CONFIRM DIRECT PRESIGNED R2 BOOK UPLOAD (1-hop -> HeadObject verify -> DB metadata -> Async RAG)
  //     POST /api/library/books/confirm
  // ==========================================================================
  app.post('/api/library/books/confirm', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    if (!teacherId) {
      res.status(400).json({ ok: false, error: "O'qituvchi identifikatori aniqlanmadi" });
      return;
    }

    const body = req.body || {};
    const storageKey = String(body.storageKey || body.storage_key || body.r2_key || body.storagePath || '').trim();
    const rawTitle = String(body.title || '').trim();
    const groupId = String(body.groupId || body.group_id || '').trim();
    const rawBookType = String(body.bookType || body.book_type || 'main_textbook').trim().toLowerCase();
    const allowedBookTypes = new Set(['main_textbook', 'vocabulary', 'reading', 'workbook']);
    const bookType = allowedBookTypes.has(rawBookType) ? rawBookType : 'main_textbook';
    const fileName = String(body.fileName || body.file_name || path.basename(storageKey) || 'textbook.pdf').trim();
    const mimeType = String(body.mimeType || body.contentType || 'application/pdf').trim();
    const totalUnits = Math.max(1, Math.min(60, Number(body.totalUnits || body.total_units) || 12));
    const totalLessons = Math.max(1, Math.min(120, Number(body.totalLessons || body.total_lessons) || 12));
    const isCenterBook =
      Boolean(body.isCenterBook) &&
      ['admin', 'director'].includes(String(user.dbRole || user.role || '').toLowerCase());

    const pathCheck = validateStoragePath(storageKey);
    if (!pathCheck.valid) {
      res.status(400).json({ ok: false, error: "Noto'g'ri R2 storage key" });
      return;
    }

    const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
    const loginId = String(user?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const isOwner = pathCheck.ownerPrefix === ownerFolder || (Boolean(loginId) && pathCheck.ownerPrefix === loginId);
    if (!isOwner) {
      res.status(403).json({ ok: false, error: 'Ushbu faylni tasdiqlash huquqi yo‘q' });
      return;
    }

    const canonicalStorageKey = `${pathCheck.bucket}/${pathCheck.objectPath}`;
    const headCheck = await headObjectInR2(canonicalStorageKey);
    if (!headCheck.exists || (headCheck.contentLength !== undefined && headCheck.contentLength <= 0)) {
      console.error('[ragRoutes] R2 HeadObject verification failed:', canonicalStorageKey, headCheck.errorCode, headCheck.error);
      res.status(headCheck.httpStatus || 422).json({
        ok: false,
        code: headCheck.errorCode || 'R2_OBJECT_NOT_FOUND',
        httpStatus: headCheck.httpStatus || 422,
        error: headCheck.error || `R2 ulanish/CORS xatosi: Fayl Cloudflare R2 xotirasida tasdiqlanmadi (HeadObject failed).`,
      });
      return;
    }

    const bookId = crypto.randomUUID();
    const safeTitle = rawTitle || path.basename(fileName, path.extname(fileName)) || 'Yangi darslik';
    const nowIso = getTashkentNow().iso;
    const bookTypeLabelMap: Record<string, string> = {
      main_textbook: 'Asosiy darslik',
      vocabulary: "So'z yodlash",
      reading: "O'qish",
      workbook: "Qo'shimcha mashqlar",
    };

    const fileSha256 = String(body.fileSha256 || body.sha256 || '').trim().toLowerCase();
    const startingUnit = Math.max(1, Math.min(60, Number(body.startingUnit || body.starting_unit) || 1));
    const requestedTotalUnits = Number(body.totalUnits || body.total_units) || 0;
    const initialUnitsCount = requestedTotalUnits > 0 ? Math.min(60, requestedTotalUnits) : 1;
    const initialAnalysis = {
      bookType,
      book_type: bookType,
      bookTypeLabel: bookTypeLabelMap[bookType] || 'Asosiy darslik',
      fileSizeBytes: headCheck.contentLength || Number(body.fileSize || 0) || 0,
      fileSha256: fileSha256 || undefined,
      mimeType: headCheck.contentType || mimeType,
      r2_key: canonicalStorageKey,
      startingUnit,
      starting_unit: startingUnit,
      totalUnits: initialUnitsCount,
      total_units: initialUnitsCount,
      curriculumSource: isCenterBook ? 'center_standard' : 'teacher',
      courseDurationMonths: Number(body.courseDurationMonths || 0) || undefined,
      levelCode: String(body.level || '').trim() || undefined,
    };

    const confirmBookCategory =
      String(req.body?.bookCategory || req.body?.book_category || '').trim().toLowerCase() === 'library'
        ? 'library'
        : 'coursebook';
    const bookRecord = {
      id: bookId,
      teacher_id: teacherId,
      group_id: groupId,
      is_center_book: isCenterBook,
      book_category: confirmBookCategory,
      title: safeTitle,
      file_path: canonicalStorageKey,
      total_units: initialUnitsCount,
      total_lessons: totalLessons,
      status: 'indexing',
      analysis_json: initialAnalysis,
      created_at: nowIso,
    };

    const scheduleRows = buildLessonUnitScheduleRows({
      bookId,
      groupId,
      teacherId,
      totalLessons,
      unitCount: totalUnits,
      startDate: getTashkentNow().date,
    });

    const cfg = deps.resolveSupabaseConfig();
    let persistedToSupabase = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const bIns = await sbRest(cfg, 'POST', 'library_books', bookRecord, 'return=representation');
      if (bIns.ok) {
        persistedToSupabase = true;
        if (scheduleRows.length > 0) {
          sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=minimal').catch(() => {});
        }
      } else if (!isMissingTableError(bIns)) {
        // Fallback without analysis_json if column doesn't exist on older schema
        const { analysis_json: _omit, ...minimalBookRecord } = bookRecord;
        const retryIns = await sbRest(cfg, 'POST', 'library_books', minimalBookRecord, 'return=representation');
        if (retryIns.ok) {
          persistedToSupabase = true;
        } else {
          const mapped = formatSupabaseError(retryIns, "Kitob bazaga saqlanmadi. Qayta urinib ko'ring.");
          res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
          return;
        }
      }
    }

    // Also mirror in local store so book_type metadata is always available immediately
    const localStore = readLocalStore();
    localStore.books.unshift(bookRecord);
    if (!persistedToSupabase) {
      localStore.schedules.push(...scheduleRows);
    }
    writeLocalStore(localStore);

    const signedUrl = (await getR2PresignedUrl(canonicalStorageKey, 7 * 24 * 3600)) || '';

    res.status(201).json({
      ok: true,
      storage: 'r2',
      verifiedInR2: true,
      contentLength: headCheck.contentLength,
      book: {
        ...bookRecord,
        bookType,
        book_type: bookType,
        bookTypeLabel: bookTypeLabelMap[bookType] || 'Asosiy darslik',
        r2_key: canonicalStorageKey,
        storagePath: canonicalStorageKey,
        signedUrl: signedUrl || undefined,
        streamUrl: `/api/media/stream/${encodeURIComponent(bookId)}`,
      },
      schedule: scheduleRows,
    });

    // Background async worker: fetch R2 object, extract REAL page count, Units & Sub-units (5.1, 5.2),
    // cleanly handle scanned PDFs via Ghostscript TOC OCR, and NEVER write binary garbage!
    void (async () => {
      try {
        const r2Obj = await getObjectBufferFromR2(canonicalStorageKey);
        const sourceBuf = r2Obj?.buffer || null;

        let totalPagesDetected = 1;
        let detectedUnitsList: Array<{
          unitNumber: number;
          label: string;
          title: string;
          pageStart: number;
          pageEnd: number;
          sampleExcerpt: string;
          subUnits?: ExtractedSubUnit[];
        }> = [];
        let limitedChunks: Array<{
          unitNumber: number;
          unitLabel: string;
          pageApprox: number;
          contentText: string;
          chunkIndex: number;
          keywords: string[];
        }> = [];
        let extractionMethod = 'single_unit';
        let isScannedPdf = false;

        if (sourceBuf && sourceBuf.length > 0) {
          const structured = await extractBookStructureAndPages(sourceBuf, {
            bookTitle: safeTitle,
            fileName,
            mimeType,
            useAiToc: true,
          });
          totalPagesDetected = Math.max(1, structured.totalPages || 1);
          extractionMethod = structured.extractionMethod;
          isScannedPdf = structured.isScanned;
          detectedUnitsList = structured.units.map((u) => ({
            unitNumber: u.unitNumber,
            label: u.label,
            title: u.title,
            pageStart: u.pageStart,
            pageEnd: u.pageEnd,
            sampleExcerpt: sanitizeExtractedText(u.sampleExcerpt || ''),
            subUnits: u.subUnits,
          }));
          limitedChunks = structured.chunks.slice(0, 120).map((ch, idx) => ({
            unitNumber: ch.unitNumber,
            unitLabel: `Unit ${ch.unitNumber}`,
            pageApprox: ch.pageNumber,
            contentText: sanitizeExtractedText(ch.content),
            chunkIndex: idx,
            keywords: [],
          }));
        }

        if (detectedUnitsList.length === 0) {
          detectedUnitsList = [
            {
              unitNumber: 1,
              label: 'Unit 1',
              title: `${safeTitle} (1–${totalPagesDetected}-bet)`,
              pageStart: 1,
              pageEnd: totalPagesDetected,
              sampleExcerpt: '',
            },
          ];
        }

        const finalUnitsCount = Math.max(1, detectedUnitsList.length);

        const chunkRows = limitedChunks
          .filter((c) => c.contentText.trim().length > 10)
          .map((c) => ({
            id: crypto.randomUUID(),
            book_id: bookId,
            teacher_id: teacherId,
            group_id: groupId,
            unit_number: c.unitNumber || 1,
            page_number: c.pageApprox || 1,
            content: c.contentText,
            embedding: null,
            metadata: {
              unitLabel: c.unitLabel,
              chunkIndex: c.chunkIndex,
              keywords: c.keywords,
            },
          }));

        const frozenKits = buildFrozenBookUnitKits({
          bookId,
          bookTitle: safeTitle,
          units: detectedUnitsList,
          chunks: limitedChunks,
        });

        const frozenAnalysis = {
          ...initialAnalysis,
          level: String(body.level || 'Pre-Intermediate'),
          cefr_level: String(body.level || 'Pre-Intermediate'),
          summaryUz: `${safeTitle} (${totalPagesDetected} bet · ${finalUnitsCount} ta Unit).`,
          summary_uz: `${safeTitle} (${totalPagesDetected} bet · ${finalUnitsCount} ta Unit).`,
          totalPages: totalPagesDetected,
          total_pages: totalPagesDetected,
          totalUnits: finalUnitsCount,
          total_units: finalUnitsCount,
          isScanned: isScannedPdf,
          extractionMethod,
          unitTitles: frozenKits.map((k) => String(k.unit_title)),
          units: frozenKits.map((k) => ({
            unit_number: k.unit_number,
            title: k.unit_title,
            page_start: k.page_start,
            page_end: k.page_end,
            sub_units: k.frozen_homework_json?.sub_units || [],
            focus: k.summary_uz,
          })),
          analyzedAt: getTashkentNow().iso,
        };

        if (persistedToSupabase) {
          if (chunkRows.length > 0) {
            await sbRest(cfg, 'DELETE', `library_chunks?book_id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal').catch(() => {});
            for (let i = 0; i < chunkRows.length; i += 25) {
              await sbRest(cfg, 'POST', 'library_chunks', chunkRows.slice(i, i + 25), 'return=minimal').catch(() => {});
            }
          }
          if (frozenKits.length > 0) {
            // Wipe any stale/old kit rows first so exact real unit count (e.g. 14 or 20) replaces everything cleanly
            await sbRest(cfg, 'DELETE', `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal').catch(() => {});
            await sbRest(
              cfg,
              'POST',
              'book_unit_kits?on_conflict=book_id,unit_number',
              frozenKits,
              'resolution=merge-duplicates,return=minimal'
            ).catch(() => {});
          }
          const patchRes = await sbRest(
            cfg,
            'PATCH',
            `library_books?id=eq.${encodeURIComponent(bookId)}`,
            {
              status: 'ready',
              total_units: finalUnitsCount,
              analysis_json: frozenAnalysis,
            },
            'return=minimal'
          ).catch(() => ({ ok: false }));
          if (!patchRes.ok) {
            // Retry without analysis_json if older schema doesn't expose it, so status NEVER gets stuck on 'indexing'!
            await sbRest(
              cfg,
              'PATCH',
              `library_books?id=eq.${encodeURIComponent(bookId)}`,
              { status: 'ready', total_units: finalUnitsCount },
              'return=minimal'
            ).catch(() => {});
          }
        }

        // Automatically bind main_textbook total_units & startingUnit to group_unit_progress
        if (groupId && bookType === 'main_textbook') {
          await upsertGroupUnitProgress(cfg, teacherId, {
            groupId,
            bookId,
            currentUnit: Math.min(finalUnitsCount, startingUnit),
            totalUnits: finalUnitsCount,
            bookTitle: safeTitle,
          }).catch(() => {});
        }

        const st = readLocalStore();
        const bIdx = st.books.findIndex((b) => b.id === bookId);
        if (bIdx >= 0) {
          st.books[bIdx].status = 'ready';
          st.books[bIdx].total_units = finalUnitsCount;
          (st.books[bIdx] as any).analysis_json = frozenAnalysis;
        }
        if (!persistedToSupabase && chunkRows.length > 0) {
          st.chunks.push(...chunkRows);
        }
        writeLocalStore(st);
      } catch (err: any) {
        console.warn('[ragRoutes] Confirm background indexing warning:', err?.message || err);
        if (persistedToSupabase) {
          await sbRest(
            cfg,
            'PATCH',
            `library_books?id=eq.${encodeURIComponent(bookId)}`,
            { status: 'ready' },
            'return=minimal'
          ).catch(() => {});
        }
        const st = readLocalStore();
        const bIdx = st.books.findIndex((b) => b.id === bookId);
        if (bIdx >= 0) {
          st.books[bIdx].status = 'ready';
          writeLocalStore(st);
        }
      }
    })();
  });

  // SHA-256 Content-Hash Deduplication: if identical book file already exists in R2/DB,
  // bind it & clone its already-scanned book_unit_kits in <300ms WITHOUT re-uploading a single byte!
  app.post('/api/library/books/check-duplicate', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const body = req.body || {};
    const sha256 = String(body.sha256 || body.fileSha256 || '').trim().toLowerCase();
    const fileSize = Number(body.fileSize || body.fileSizeBytes || 0);
    const groupId = String(body.groupId || '').trim() || null;
    const attachIfFound = body.attachIfFound !== false;

    if (!sha256 || sha256.length < 32) {
      res.json({ ok: true, deduplicated: false });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let matchedBook: any = null;

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const bRes = await sbRest(
        cfg,
        'GET',
        `library_books?or=(teacher_id.eq.${encodeURIComponent(teacherId)},is_center_book.eq.true)&order=created_at.desc&limit=120`
      );
      if (bRes.ok && Array.isArray(bRes.data)) {
        matchedBook = bRes.data.find((b: any) => {
          const storedHash = String(b?.analysis_json?.fileSha256 || '').trim().toLowerCase();
          if (!storedHash || storedHash !== sha256) return false;
          const storedSize = Number(b?.analysis_json?.fileSizeBytes || 0);
          return !fileSize || !storedSize || storedSize === fileSize;
        });
      }
    }

    if (!matchedBook) {
      const localStore = readLocalStore();
      matchedBook = localStore.books.find((b: any) => {
        const storedHash = String(b?.analysis_json?.fileSha256 || '').trim().toLowerCase();
        if (!storedHash || storedHash !== sha256) return false;
        const storedSize = Number(b?.analysis_json?.fileSizeBytes || 0);
        return !fileSize || !storedSize || storedSize === fileSize;
      });
    }

    if (!matchedBook) {
      res.json({ ok: true, deduplicated: false });
      return;
    }

    const canonicalKey = extractR2KeyFromReference(matchedBook?.analysis_json?.r2_key || matchedBook?.file_path);
    if (!canonicalKey) {
      res.json({ ok: true, deduplicated: false });
      return;
    }

    // Verify object genuinely still exists in R2 before deduplicating
    if (isR2Configured()) {
      const head = await headObjectInR2(canonicalKey);
      if (!head.exists) {
        res.json({ ok: true, deduplicated: false });
        return;
      }
    }

    if (!attachIfFound || !groupId) {
      res.json({ ok: true, deduplicated: true, existingBook: matchedBook });
      return;
    }

    // Reuse existing R2 file + clone already-extracted book_unit_kits immediately!
    const newBookId = crypto.randomUUID();
    const rawBookType = String(body.bookType || body.book_type || matchedBook?.analysis_json?.bookType || 'main_textbook').toLowerCase();
    const allowedBookTypes = new Set(['main_textbook', 'vocabulary', 'reading', 'workbook']);
    const bookType = allowedBookTypes.has(rawBookType) ? rawBookType : 'main_textbook';
    const startingUnit = Math.max(1, Math.min(60, Number(body.startingUnit || body.starting_unit) || 1));
    const safeTitle = String(body.title || matchedBook.title || 'Darslik').trim();
    const nowIso = getTashkentNow().iso;

    const clonedAnalysis = {
      ...(matchedBook.analysis_json || {}),
      bookType,
      book_type: bookType,
      startingUnit,
      starting_unit: startingUnit,
      r2_key: canonicalKey,
      fileSha256: sha256,
      deduplicatedFromBookId: matchedBook.id,
    };

    const clonedRecord = {
      id: newBookId,
      teacher_id: teacherId,
      group_id: groupId,
      is_center_book: false,
      title: safeTitle,
      file_path: canonicalKey,
      total_units: Math.max(1, Number(matchedBook.total_units || clonedAnalysis.totalUnits) || 1),
      total_lessons: Math.max(1, Number(matchedBook.total_lessons) || 12),
      status: 'ready',
      analysis_json: clonedAnalysis,
      created_at: nowIso,
    };

    let copiedKitsCount = 0;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const ins = await sbRest(cfg, 'POST', 'library_books', clonedRecord, 'return=representation');
      if (!ins.ok && !isMissingTableError(ins)) {
        const { analysis_json: _omit, ...minRec } = clonedRecord;
        await sbRest(cfg, 'POST', 'library_books', minRec, 'return=minimal').catch(() => {});
      }
      if (isUuid(matchedBook.id)) {
        const srcKits = await sbRest(
          cfg,
          'GET',
          `book_unit_kits?book_id=eq.${encodeURIComponent(matchedBook.id)}&order=unit_number.asc&limit=60`
        );
        if (srcKits.ok && Array.isArray(srcKits.data) && srcKits.data.length > 0) {
          const clonedKits = srcKits.data.map((k: any) => ({
            ...k,
            id: crypto.randomUUID(),
            book_id: newBookId,
            book_title: safeTitle,
          }));
          copiedKitsCount = clonedKits.length;
          await sbRest(
            cfg,
            'POST',
            'book_unit_kits?on_conflict=book_id,unit_number',
            clonedKits,
            'resolution=merge-duplicates,return=minimal'
          ).catch(() => {});
        }
      }
      if (bookType === 'main_textbook') {
        await upsertGroupUnitProgress(cfg, teacherId, {
          groupId,
          bookId: newBookId,
          currentUnit: Math.min(clonedRecord.total_units, startingUnit),
          totalUnits: clonedRecord.total_units,
          bookTitle: safeTitle,
        }).catch(() => {});
      }
    }

    const st = readLocalStore();
    st.books.unshift(clonedRecord);
    writeLocalStore(st);

    res.status(201).json({
      ok: true,
      deduplicated: true,
      copiedKitsCount,
      book: {
        ...clonedRecord,
        bookType,
        book_type: bookType,
        r2_key: canonicalKey,
        streamUrl: `/api/media/stream/${encodeURIComponent(newBookId)}`,
      },
    });
  });

  // Delete book + R2 object + DB rows (supports cancel/cleanup and library removal)
  app.delete('/api/library/books/:bookId', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(role);
    const bookId = String(req.params.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori kerak' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let filePath = '';
    let r2KeyCandidate = '';

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(bookId)) {
      const existing = await sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`);
      const row = existing.ok && Array.isArray(existing.data) ? existing.data[0] : null;
      if (row) {
        if (!isAdmin && String(row.teacher_id || '') !== teacherId) {
          res.status(403).json({ ok: false, error: "Ushbu kitobni o'chirish huquqi yo'q" });
          return;
        }
        filePath = String(row.file_path || '').trim();
        r2KeyCandidate = extractR2KeyFromReference(row?.analysis_json?.r2_key || filePath);
        await Promise.all([
          sbRest(cfg, 'DELETE', `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal').catch(() => {}),
          sbRest(cfg, 'DELETE', `library_chunks?book_id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal').catch(() => {}),
          sbRest(cfg, 'DELETE', `lesson_unit_schedule?book_id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal').catch(() => {}),
        ]);
        await sbRest(cfg, 'DELETE', `library_books?id=eq.${encodeURIComponent(bookId)}`, undefined, 'return=minimal');
      }
    }

    const store = readLocalStore();
    const localBook = store.books.find((b) => b.id === bookId);
    if (localBook && (isAdmin || localBook.teacher_id === teacherId)) {
      if (!filePath) filePath = String(localBook.file_path || '').trim();
      if (!r2KeyCandidate) {
        r2KeyCandidate = extractR2KeyFromReference((localBook as any)?.analysis_json?.r2_key || filePath);
      }
      store.books = store.books.filter((b) => b.id !== bookId);
      store.chunks = store.chunks.filter((c) => c.book_id !== bookId);
      store.schedules = store.schedules.filter((s) => s.book_id !== bookId);
      writeLocalStore(store);
    }

    // Reference-counted R2 deletion: delete original PDF from R2 if NO other group/book references it,
    // and ALWAYS purge this book's rendered page cache prefix from R2!
    let r2Deleted = false;
    let r2CacheDeleted = 0;
    if (isR2Configured()) {
      const cleanBookSeg = bookId.replace(/[^a-zA-Z0-9._-]/g, '_');
      r2CacheDeleted = await deletePrefixFromR2(`book-pages-cache/${cleanBookSeg}/`);
      const targetKey = r2KeyCandidate || extractR2KeyFromReference(filePath);
      if (targetKey) {
        let stillReferencedElsewhere = false;
        if ((__bisHasDb() || (cfg.url && cfg.serviceKey))) {
          const refs = await sbRest(
            cfg,
            'GET',
            `library_books?file_path=eq.${encodeURIComponent(targetKey)}&select=id&limit=1`
          ).catch(() => ({ ok: false, data: [] }));
          if (refs.ok && Array.isArray(refs.data) && refs.data.length > 0) {
            stillReferencedElsewhere = true;
          }
        }
        if (!stillReferencedElsewhere) {
          const stNow = readLocalStore();
          if (stNow.books.some((b) => b.id !== bookId && extractR2KeyFromReference(b.file_path) === targetKey)) {
            stillReferencedElsewhere = true;
          }
        }
        if (!stillReferencedElsewhere) {
          r2Deleted = await deleteObjectFromR2(targetKey);
        }
      }
    }

    res.json({ ok: true, id: bookId, r2Deleted, r2CacheDeleted });
  });

  app.get('/api/library/books', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.query.groupId || '').trim();
    const scope = String(req.query.scope || '').trim().toLowerCase(); // 'group' | 'center' | ''
    const cfg = deps.resolveSupabaseConfig();

    let books: any[] = [];
    let schedules: any[] = [];

    if (isUuid(teacherId)) {
      const encUid = encodeURIComponent(teacherId);
      const bRes = await sbRest(
        cfg,
        'GET',
        `library_books?or=(teacher_id.eq.${encUid},is_center_book.eq.true)&order=created_at.desc&limit=80`
      );
      if (bRes.ok && Array.isArray(bRes.data)) {
        books = bRes.data;
        if (scope === 'group' && groupId) {
          books = books.filter(
            (b) => String(b.group_id || '') === groupId && b.is_center_book !== true
          );
        } else if (scope === 'teacher_all') {
          // Deduplicate teacher's own books across all groups for 1-click cross-group reuse
          const seenKeys = new Set<string>();
          books = books.filter((b) => {
            if (b.teacher_id !== teacherId && b.is_center_book !== true) return false;
            const dedupeKey = String(b.file_path || b.title || b.id).trim().toLowerCase();
            if (seenKeys.has(dedupeKey)) return false;
            seenKeys.add(dedupeKey);
            return true;
          });
        } else if (scope === 'center') {
          books = books.filter((b) => b.is_center_book === true && !b.group_id);
        } else if (groupId) {
          books = books.filter(
            (b) => !b.group_id || b.group_id === groupId || b.is_center_book === true
          );
        }
        const sFilters = [`teacher_id=eq.${encUid}`, 'order=lesson_index.asc', 'limit=250'];
        if (groupId) sFilters.push(`group_id=eq.${encodeURIComponent(groupId)}`);
        const sRes = await sbRest(cfg, 'GET', `lesson_unit_schedule?${sFilters.join('&')}`);
        if (sRes.ok && Array.isArray(sRes.data)) {
          schedules = sRes.data;
        }
      }
    }

    if (books.length === 0) {
      const store = readLocalStore();
      books = store.books.filter((b) => {
        if (scope === 'group' && groupId) {
          return b.teacher_id === teacherId && b.group_id === groupId && b.is_center_book !== true;
        }
        if (scope === 'teacher_all') {
          return b.teacher_id === teacherId || b.is_center_book === true;
        }
        if (scope === 'center') {
          return b.is_center_book === true && !b.group_id;
        }
        return (
          (b.teacher_id === teacherId || b.is_center_book === true) &&
          (!groupId || !b.group_id || b.group_id === groupId || b.is_center_book === true)
        );
      });
      if (scope === 'teacher_all') {
        const seen = new Set<string>();
        books = books.filter((b) => {
          const k = String(b.file_path || b.title || b.id).trim().toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      schedules = store.schedules.filter(
        (s) => s.teacher_id === teacherId && (!groupId || s.group_id === groupId)
      );
    }

    const scheduleByBook = new Map<string, any[]>();
    for (const s of schedules) {
      const list = scheduleByBook.get(s.book_id) || [];
      list.push(s);
      scheduleByBook.set(s.book_id, list);
    }

    const localStoreForMeta = readLocalStore();
    const localBookById = new Map<string, any>();
    for (const lb of localStoreForMeta.books) {
      if (lb?.id) localBookById.set(lb.id, lb);
    }

    res.json({
      ok: true,
      books: books.map((b) => {
        const localMatch = localBookById.get(b.id);
        const rawType = String(
          b.book_type ||
            b.analysis_json?.bookType ||
            b.analysis_json?.book_type ||
            localMatch?.analysis_json?.bookType ||
            'main_textbook'
        );
        const catalogSlug = String(
          b.catalog_slug ||
            b.analysis_json?.catalogSlug ||
            localMatch?.catalog_slug ||
            localMatch?.analysis_json?.catalogSlug ||
            ''
        ).trim();
        const pageOffset = Number.isFinite(Number(b.page_offset))
          ? Math.floor(Number(b.page_offset))
          : Number.isFinite(Number(b.analysis_json?.pageOffset))
            ? Math.floor(Number(b.analysis_json.pageOffset))
            : 0;
        const pairedCatalogSlug = String(
          b.analysis_json?.pairedCatalogSlug ||
            localMatch?.analysis_json?.pairedCatalogSlug ||
            ''
        ).trim();
        return {
          ...b,
          bookType: rawType,
          book_type: rawType,
          catalogSlug: catalogSlug || undefined,
          catalog_slug: catalogSlug || undefined,
          pageOffset,
          page_offset: pageOffset,
          pairedCatalogSlug: pairedCatalogSlug || undefined,
          unitTitles:
            Array.isArray(b.analysis_json?.unitTitles) && b.analysis_json.unitTitles.length > 0
              ? b.analysis_json.unitTitles
              : Array.isArray(b.analysis_json?.units)
                ? b.analysis_json.units.map((u: any) => String(u?.title || '').trim()).filter(Boolean)
                : undefined,
          schedule: scheduleByBook.get(b.id) || [],
        };
      }),
    });
  });

  // ==========================================================================
  // 2A. CROSS-GROUP BOOK REUSE (Attach an already-uploaded book to another group
  //     WITHOUT re-uploading the PDF to Cloudflare R2!)
  //     POST /api/library/books/:bookId/attach-group
  // ==========================================================================
  app.post('/api/library/books/:bookId/attach-group', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!canWriteCurriculum(user)) {
      res.status(403).json({ ok: false, error: "Kitobni guruhga biriktirish faqat ustoz va ma'muriyat uchun." });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const sourceBookId = String(req.params.bookId || '').trim();
    const targetGroupId = String(req.body?.groupId || req.body?.group_id || '').trim();
    if (!sourceBookId || !targetGroupId) {
      res.status(400).json({ ok: false, error: 'Kitob va guruh tanlanishi shart' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let sourceBook: any = null;
    if (isUuid(sourceBookId) && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const bRes = await sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(sourceBookId)}&limit=1`);
      if (bRes.ok && Array.isArray(bRes.data) && bRes.data[0]) {
        sourceBook = bRes.data[0];
      }
    }
    if (!sourceBook) {
      const local = readLocalStore();
      sourceBook = local.books.find((b) => String(b?.id) === sourceBookId) || null;
    }
    if (!sourceBook) {
      res.status(404).json({ ok: false, error: 'Manba kitob topilmadi' });
      return;
    }
    const attachRole = String((user as any)?.dbRole || (user as any)?.role || '').trim().toLowerCase();
    const isCenterStaff = ['reception', 'admin', 'director', 'super_admin', 'owner'].includes(attachRole);
    if (
      !isCenterStaff &&
      sourceBook.is_center_book !== true &&
      sourceBook.teacher_id &&
      String(sourceBook.teacher_id) !== teacherId
    ) {
      res.status(403).json({ ok: false, error: 'Ushbu kitobdan foydalanish huquqi yo‘q' });
      return;
    }

    const allowedBookTypes = new Set(['main_textbook', 'vocabulary', 'reading', 'workbook']);
    const reqBookType = String(
      req.body?.bookType ||
        req.body?.book_type ||
        sourceBook.analysis_json?.bookType ||
        sourceBook.book_type ||
        'main_textbook'
    )
      .trim()
      .toLowerCase();
    const bookType = allowedBookTypes.has(reqBookType) ? reqBookType : 'main_textbook';
    const totalUnits = Math.max(
      1,
      Number(sourceBook.total_units || sourceBook.analysis_json?.total_units || 1)
    );
    const startingUnit = Math.max(
      1,
      Math.min(totalUnits, Number(req.body?.startingUnit || req.body?.starting_unit || 1))
    );
    const newBookId = crypto.randomUUID();
    const nowIso = getTashkentNow().iso;

    const clonedAnalysis = {
      ...(sourceBook.analysis_json && typeof sourceBook.analysis_json === 'object'
        ? sourceBook.analysis_json
        : {}),
      bookType,
      book_type: bookType,
      startingUnit,
      starting_unit: startingUnit,
      clonedFromBookId: sourceBookId,
      attachedAt: nowIso,
    };

    const clonedRecord = {
      id: newBookId,
      teacher_id: teacherId,
      group_id: targetGroupId,
      is_center_book: false,
      title: String(sourceBook.title || 'Darslik'),
      file_path: String(sourceBook.file_path || ''),
      total_units: totalUnits,
      total_lessons: Number(sourceBook.total_lessons) || totalUnits,
      status: 'ready',
      analysis_json: clonedAnalysis,
      created_at: nowIso,
    };

    let persistedToSupabase = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const ins = await sbRest(cfg, 'POST', 'library_books', clonedRecord, 'return=representation');
      if (ins.ok) {
        persistedToSupabase = true;
      } else if (!isMissingTableError(ins)) {
        const { analysis_json: _omit, ...minimal } = clonedRecord;
        const retry = await sbRest(cfg, 'POST', 'library_books', minimal, 'return=representation');
        if (retry.ok) persistedToSupabase = true;
      }
    }

    // Clone frozen unit kits cleanly so the target group has instant 0ms unit roadmap & page ranges
    const sourceKits = await loadOrSeedFrozenUnitKits(
      cfg,
      sourceBookId,
      clonedRecord.title,
      totalUnits
    );
    const clonedKits = sourceKits.map((k: any) => ({
      ...k,
      id: crypto.randomUUID(),
      book_id: newBookId,
    }));
    if (persistedToSupabase && clonedKits.length > 0) {
      await sbRest(
        cfg,
        'POST',
        'book_unit_kits?on_conflict=book_id,unit_number',
        clonedKits,
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});
    }

    const scheduleRows = buildLessonUnitScheduleRows({
      bookId: newBookId,
      groupId: targetGroupId,
      teacherId,
      totalLessons: Math.max(1, totalUnits - startingUnit + 1),
      unitCount: totalUnits,
      startDate: getTashkentNow().date,
      unitsMeta: clonedKits.map((k: any) => ({
        unitNumber: Number(k.unit_number) || 1,
        title: String(k.unit_title || ''),
        pageStart: Number(k.page_start) || 1,
        pageEnd: Number(k.page_end) || 1,
      })),
    });

    if (persistedToSupabase && scheduleRows.length > 0) {
      await sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=minimal').catch(() => {});
    }

    const localStore = readLocalStore();
    localStore.books.unshift(clonedRecord);
    if (!persistedToSupabase) {
      localStore.schedules.push(...scheduleRows);
    }
    writeLocalStore(localStore);

    if (bookType === 'main_textbook') {
      await upsertGroupUnitProgress(cfg, teacherId, {
        groupId: targetGroupId,
        bookId: newBookId,
        bookTitle: clonedRecord.title,
        currentUnit: startingUnit,
        totalUnits,
      }).catch(() => {});
    }

    res.status(201).json({
      ok: true,
      reusedExistingFile: true,
      book: {
        ...clonedRecord,
        bookType,
        book_type: bookType,
        startingUnit,
        storagePath: clonedRecord.file_path,
        r2_key: clonedRecord.file_path,
      },
      kitsCount: clonedKits.length,
      schedule: scheduleRows,
    });
  });

  // ==========================================================================
  // 2B. FROZEN BOOK UNIT KITS BANK (Zero-token instant read + auto-seed once)
  //     GET /api/library/books/:bookId/kits
  //     PUT /api/library/books/:bookId/kits (Manual Unit Count & Page Range Editor)
  //     GET /api/library/books/:bookId
  // ==========================================================================
  async function loadOrSeedFrozenUnitKits(
    cfg: { url: string; serviceKey: string },
    bookId: string,
    bookTitleFallback = 'Darslik',
    totalUnitsFallback = 1,
    knownUnitTitles: string[] = [],
    totalPagesFallback = 1
  ): Promise<any[]> {
    if (isUuid(bookId)) {
      const existingRes = await sbRest(
        cfg,
        'GET',
        `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&order=unit_number.asc&limit=60`
      );
      if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        // Ensure every kit has 3-tier structure (upgrade older Phase 1 kits on the fly without AI tokens)
        const needsTierUpgrade = existingRes.data.some(
          (k: any) => !k?.frozen_homework_json?.tiers?.standard?.questions?.length
        );
        if (!needsTierUpgrade) {
          return existingRes.data;
        }
        const upgraded = buildFrozenBookUnitKits({
          bookId,
          bookTitle: bookTitleFallback,
          units: existingRes.data.map((k: any) => ({
            unitNumber: Number(k.unit_number) || 1,
            title: String(k.unit_title || `Unit ${k.unit_number}`),
            pageStart: Number(k.page_start) || 1,
            pageEnd: Number(k.page_end) || 8,
            sampleExcerpt: String(k.summary_uz || ''),
          })),
          chunks: existingRes.data.map((k: any) => ({
            unitNumber: Number(k.unit_number) || 1,
            pageApprox: Number(k.page_start) || 1,
            contentText: String(k.summary_uz || ''),
            keywords: Array.isArray(k.frozen_vocab_json)
              ? k.frozen_vocab_json.map((v: any) => String(v?.word || v || '')).filter(Boolean)
              : [],
          })),
        });
        await sbRest(
          cfg,
          'POST',
          'book_unit_kits?on_conflict=book_id,unit_number',
          upgraded,
          'resolution=merge-duplicates,return=minimal'
        ).catch(() => {});
        return upgraded;
      }

      // Seed ONLY if book is not currently indexing; NEVER invent fake 12-unit / 96-page ranges!
      const chunksRes = await sbRest(
        cfg,
        'GET',
        `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&select=unit_number,page_number,content,metadata&order=page_number.asc&limit=80`
      );
      const dbChunks = chunksRes.ok && Array.isArray(chunksRes.data) ? chunksRes.data : [];
      const realTotalPages = Math.max(1, Number(totalPagesFallback) || 1);
      const unitCount = Math.max(
        1,
        Math.min(40, knownUnitTitles.length || Number(totalUnitsFallback) || 1)
      );
      const pagesPerUnit = Math.max(1, Math.floor(realTotalPages / unitCount));
      const unitsToBuild = Array.from({ length: unitCount }, (_, idx) => {
        const uNum = idx + 1;
        const unitCh = dbChunks.find((c: any) => Number(c.unit_number) === uNum);
        const calcStart = Number(unitCh?.page_number) || idx * pagesPerUnit + 1;
        const calcEnd =
          idx === unitCount - 1
            ? Math.max(calcStart, realTotalPages)
            : Math.max(calcStart, Math.min(realTotalPages, (idx + 1) * pagesPerUnit));
        return {
          unitNumber: uNum,
          title:
            knownUnitTitles[idx] ||
            String(unitCh?.metadata?.unitLabel || `Unit ${uNum}`),
          pageStart: Math.min(realTotalPages, calcStart),
          pageEnd: Math.min(realTotalPages, calcEnd),
          sampleExcerpt: String(unitCh?.content || '').slice(0, 240),
        };
      });
      const seeded = buildFrozenBookUnitKits({
        bookId,
        bookTitle: bookTitleFallback,
        units: unitsToBuild,
        chunks: dbChunks.map((c: any) => ({
          unitNumber: Number(c.unit_number) || 1,
          pageApprox: Number(c.page_number) || 1,
          contentText: String(c.content || ''),
          keywords: Array.isArray(c.metadata?.keywords) ? c.metadata.keywords : [],
        })),
      });
      await sbRest(
        cfg,
        'POST',
        'book_unit_kits?on_conflict=book_id,unit_number',
        seeded,
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});
      return seeded;
    }

    // Non-UUID library material fallback (deterministic, 0 AI tokens, honest page span)
    const realTotalPages = Math.max(1, Number(totalPagesFallback) || 1);
    const safeCount = Math.max(1, Math.min(40, knownUnitTitles.length || Number(totalUnitsFallback) || 1));
    const perUnit = Math.max(1, Math.floor(realTotalPages / safeCount));
    return buildFrozenBookUnitKits({
      bookId,
      bookTitle: bookTitleFallback,
      units: Array.from({ length: safeCount }, (_, idx) => ({
        unitNumber: idx + 1,
        title: knownUnitTitles[idx] || `Unit ${idx + 1}`,
        pageStart: Math.min(realTotalPages, idx * perUnit + 1),
        pageEnd: idx === safeCount - 1 ? realTotalPages : Math.min(realTotalPages, (idx + 1) * perUnit),
      })),
      chunks: [],
    });
  }

  app.get('/api/library/books/:bookId/kits', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const bookId = String(req.params.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori kerak' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    let bookTitle = 'Darslik';
    let totalUnits = 1;
    let totalPages = 1;
    let bookStatus = 'ready';
    let knownTitles: string[] = [];
    let resolvedCatalogSlug = '';
    let resolvedFilePath = '';

    if (isUuid(bookId)) {
      const [bRes, mRes] = await Promise.all([
        sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `library_materials?material_id=eq.${encodeURIComponent(bookId)}&limit=1`),
      ]);
      const bk = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
      const mat = mRes.ok && Array.isArray(mRes.data) ? mRes.data[0] : null;
      if (bk && bk.is_center_book !== true && bk.teacher_id && bk.teacher_id !== teacherId) {
        res.status(403).json({ ok: false, error: 'Ushbu kitobga ruxsat yo‘q' });
        return;
      }
      bookTitle = String(bk?.title || mat?.title || bookTitle);
      bookStatus = String(bk?.status || 'ready').toLowerCase();
      resolvedCatalogSlug = String(bk?.catalog_slug || bk?.analysis_json?.catalogSlug || '').trim();
      resolvedFilePath = String(bk?.file_path || '').trim();
      totalPages = Math.max(
        1,
        Number(bk?.analysis_json?.totalPages || bk?.analysis_json?.total_pages || mat?.pages || 1)
      );
      totalUnits = Math.max(
        1,
        Number(bk?.total_units || bk?.analysis_json?.total_units || bk?.analysis_json?.totalUnits || 1)
      );
      if (Array.isArray(bk?.analysis_json?.unitTitles)) {
        knownTitles = bk.analysis_json.unitTitles;
      } else if (Array.isArray(bk?.analysis_json?.units)) {
        knownTitles = bk.analysis_json.units.map((u: any) => String(u?.title || '').trim()).filter(Boolean);
      } else if (Array.isArray(mat?.analysis_json?.units)) {
        knownTitles = mat.analysis_json.units.map((u: any) => String(u?.title || '').trim()).filter(Boolean);
      }

      // If book is still indexing in background, NEVER poison book_unit_kits with fake 12-unit/96-page rows!
      if (bookStatus === 'indexing') {
        const curRes = await sbRest(
          cfg,
          'GET',
          `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&order=unit_number.asc&limit=60`
        );
        if (!curRes.ok || !Array.isArray(curRes.data) || curRes.data.length === 0) {
          res.json({
            ok: true,
            bookId,
            bookTitle,
            indexing: true,
            totalUnits: 0,
            kits: [],
          });
          return;
        }
      }
    }

    if (!resolvedCatalogSlug) {
      const localMatch = readLocalStore().books.find((b: any) => b?.id === bookId);
      if (localMatch) {
        resolvedCatalogSlug = String(localMatch.catalog_slug || localMatch.analysis_json?.catalogSlug || '').trim();
        resolvedFilePath = resolvedFilePath || String(localMatch.file_path || '').trim();
        if (localMatch.title && bookTitle === 'Darslik') bookTitle = String(localMatch.title);
      }
    }

    const catalogBook =
      getCatalogBookBySlug(resolvedCatalogSlug) ||
      getCatalogBookBySlug(bookId) ||
      getCatalogBookByR2Key(resolvedFilePath);
    if (catalogBook) {
      const catalogKits = buildCatalogUnitKits(bookId, catalogBook);
      res.json({
        ok: true,
        bookId,
        bookTitle: catalogBook.title,
        catalogSlug: catalogBook.slug,
        indexing: false,
        totalUnits: catalogKits.length,
        kits: catalogKits,
        revisions: catalogBook.revisions,
      });
      return;
    }

    const rawKits = await loadOrSeedFrozenUnitKits(cfg, bookId, bookTitle, totalUnits, knownTitles, totalPages);
    // Scrub any legacy binary/Latin-1 garbled summary_uz rows on read and hydrate sub_units
    const kits = rawKits.map((k: any) => {
      const uNum = Math.max(1, Number(k?.unit_number) || 1);
      const pStart = Math.max(1, Number(k?.page_start) || 1);
      const pEnd = Math.max(pStart, Number(k?.page_end) || pStart);
      const uTitle = String(k?.unit_title || `Unit ${uNum}`).trim();
      const rawSummary = String(k?.summary_uz || '').trim();
      const cleanSummary =
        !rawSummary || isGarbledBinaryText(rawSummary)
          ? `${bookTitle} · ${uTitle} (${pStart}–${pEnd}-betlar)`
          : rawSummary;
      const existingSubs = Array.isArray(k?.sub_units)
        ? k.sub_units
        : Array.isArray(k?.frozen_homework_json?.sub_units)
          ? k.frozen_homework_json.sub_units
          : buildSubUnitsForUnit({
              unitNumber: uNum,
              unitTitle: uTitle,
              pageStart: pStart,
              pageEnd: pEnd,
            });
      return {
        ...k,
        page_range: k?.page_range || `${pStart}–${pEnd}`,
        summary_uz: cleanSummary,
        sub_units: existingSubs,
      };
    });
    res.json({
      ok: true,
      bookId,
      bookTitle,
      indexing: false,
      totalUnits: kits.length || totalUnits,
      kits,
    });
  });

  app.put('/api/library/books/:bookId/kits', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(role);
    const bookId = String(req.params.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori kerak' });
      return;
    }

    const body = req.body || {};
    const rawKits = Array.isArray(body.kits) ? body.kits : Array.isArray(body.units) ? body.units : [];
    if (rawKits.length === 0 || rawKits.length > 60) {
      res.status(400).json({ ok: false, error: "Unitlar ro'yxati 1 tadan 60 tagacha bo'lishi kerak" });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let bookRow: any = null;
    if (isUuid(bookId)) {
      const bRes = await sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`);
      bookRow = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
      if (bookRow && !isAdmin && bookRow.teacher_id && String(bookRow.teacher_id) !== teacherId) {
        res.status(403).json({ ok: false, error: "Ushbu kitob Unitlarini tahrirlash huquqi yo'q" });
        return;
      }
    }

    const bookTitle = String(bookRow?.title || body.bookTitle || 'Darslik');
    const sanitizedUnits = rawKits.map((k: any, idx: number) => {
      const unitNumber = Math.max(1, Math.min(60, Number(k.unit_number ?? k.unitNumber) || idx + 1));
      const pageStart = Math.max(1, Math.min(2000, Math.floor(Number(k.page_start ?? k.pageStart) || (unitNumber - 1) * 8 + 1)));
      const pageEnd = Math.max(pageStart, Math.min(2000, Math.floor(Number(k.page_end ?? k.pageEnd) || pageStart + 7)));
      const rawTitle = String(k.unit_title ?? k.title ?? `Unit ${unitNumber}`).trim().slice(0, 180);
      return {
        unitNumber,
        title: rawTitle || `Unit ${unitNumber}`,
        pageStart,
        pageEnd,
        sampleExcerpt: String(k.summary_uz || ''),
      };
    });

    const builtKits = buildFrozenBookUnitKits({
      bookId,
      bookTitle,
      units: sanitizedUnits,
      chunks: [],
    });

    const totalUnits = builtKits.length;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(bookId)) {
      await sbRest(
        cfg,
        'DELETE',
        `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&unit_number=gt.${totalUnits}`,
        undefined,
        'return=minimal'
      ).catch(() => {});
      await sbRest(
        cfg,
        'POST',
        'book_unit_kits?on_conflict=book_id,unit_number',
        builtKits,
        'resolution=merge-duplicates,return=minimal'
      ).catch(() => {});

      const nextAnalysis = {
        ...(bookRow?.analysis_json || {}),
        totalUnits,
        total_units: totalUnits,
        unitTitles: builtKits.map((k) => String(k.unit_title)),
        units: builtKits.map((k) => ({
          unit_number: k.unit_number,
          title: k.unit_title,
          page_start: k.page_start,
          page_end: k.page_end,
          focus: k.summary_uz,
        })),
      };
      await sbRest(
        cfg,
        'PATCH',
        `library_books?id=eq.${encodeURIComponent(bookId)}`,
        {
          total_units: totalUnits,
          analysis_json: nextAnalysis,
        },
        'return=minimal'
      ).catch(() => {});

      // Re-tag library_chunks unit_number according to updated page_start..page_end ranges
      for (const u of sanitizedUnits) {
        await sbRest(
          cfg,
          'PATCH',
          `library_chunks?book_id=eq.${encodeURIComponent(bookId)}&page_number=gte.${u.pageStart}&page_number=lte.${u.pageEnd}`,
          { unit_number: u.unitNumber },
          'return=minimal'
        ).catch(() => {});
      }
    }

    const store = readLocalStore();
    const lbIdx = store.books.findIndex((b) => b.id === bookId);
    if (lbIdx >= 0) {
      store.books[lbIdx].total_units = totalUnits;
      (store.books[lbIdx] as any).analysis_json = {
        ...((store.books[lbIdx] as any).analysis_json || {}),
        totalUnits,
        total_units: totalUnits,
        unitTitles: builtKits.map((k) => String(k.unit_title)),
        units: builtKits.map((k) => ({
          unit_number: k.unit_number,
          title: k.unit_title,
          page_start: k.page_start,
          page_end: k.page_end,
        })),
      };
      writeLocalStore(store);
    }

    res.json({
      ok: true,
      bookId,
      totalUnits,
      kits: builtKits,
    });
  });

  app.get('/api/library/books/:bookId', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const bookId = String(req.params.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori kerak' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    let bookRow: any = null;
    let matRow: any = null;
    let scheduleRows: any[] = [];

    if (isUuid(bookId)) {
      const [bRes, mRes, sRes] = await Promise.all([
        sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `library_materials?material_id=eq.${encodeURIComponent(bookId)}&limit=1`),
        sbRest(cfg, 'GET', `lesson_unit_schedule?book_id=eq.${encodeURIComponent(bookId)}&order=lesson_index.asc&limit=100`),
      ]);
      bookRow = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
      matRow = mRes.ok && Array.isArray(mRes.data) ? mRes.data[0] : null;
      scheduleRows = sRes.ok && Array.isArray(sRes.data) ? sRes.data : [];
    }

    if (bookRow && bookRow.is_center_book !== true && bookRow.teacher_id && bookRow.teacher_id !== teacherId) {
      res.status(403).json({ ok: false, error: 'Ushbu kitobga ruxsat yo‘q' });
      return;
    }

    if (!bookRow && !matRow) {
      const store = readLocalStore();
      bookRow = store.books.find((b) => b.id === bookId && (b.teacher_id === teacherId || b.is_center_book === true)) || null;
      if (!bookRow) {
        res.status(404).json({ ok: false, error: 'Kitob topilmadi' });
        return;
      }
    }

    const title = String(bookRow?.title || matRow?.title || 'Darslik');
    const analysis = bookRow?.analysis_json || matRow?.analysis_json || null;
    const knownTitles = Array.isArray(analysis?.unitTitles)
      ? analysis.unitTitles
      : Array.isArray(analysis?.units)
        ? analysis.units.map((u: any) => String(u?.title || '').trim()).filter(Boolean)
        : [];
    const totalUnits = Number(bookRow?.total_units || analysis?.total_units || analysis?.totalUnits || knownTitles.length || 12);
    const kits = await loadOrSeedFrozenUnitKits(cfg, bookId, title, totalUnits, knownTitles);

    res.json({
      ok: true,
      book: {
        id: bookId,
        title,
        level: String(matRow?.level || analysis?.cefr_level || analysis?.level || 'Pre-Intermediate'),
        subject: String(matRow?.subject || 'Ingliz tili'),
        desc: String(matRow?.description || analysis?.summary_uz || analysis?.summaryUz || ''),
        cover: String(matRow?.cover_url || ''),
        fileUrl: String(matRow?.file_url || bookRow?.file_path || ''),
        storagePath: String(bookRow?.file_path || ''),
        fileName: String(matRow?.file_name || ''),
        fileSize: String(matRow?.file_size || ''),
        author: String(matRow?.author_name || "O'qituvchi"),
        isCenterBook: Boolean(bookRow?.is_center_book ?? !bookRow?.group_id),
        groupId: String(bookRow?.group_id || ''),
        status: String(bookRow?.status || 'ready'),
        totalUnits: kits.length || totalUnits,
        unitTitles: kits.map((k: any) => String(k.unit_title)),
        streamUrl: `/api/media/stream/${encodeURIComponent(bookId)}`,
        analysis,
        schedule: scheduleRows,
      },
      kits,
    });
  });

  // ==========================================================================
  // 3. LESSON UNIT SCHEDULE PLANNER
  //    POST /api/library/plan
  // ==========================================================================
  app.post('/api/library/plan', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const { bookId, groupId, totalLessons, unitCount, totalUnits, startDate, startDateIso, slots } = req.body || {};
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob tanlanishi shart' });
      return;
    }

    const scheduleRows =
      Array.isArray(slots) && slots.length > 0
        ? slots.slice(0, 120).map((slot: any, idx: number) => ({
            id: crypto.randomUUID(),
            book_id: String(bookId),
            group_id: String(groupId || ''),
            teacher_id: teacherId,
            lesson_index: Number(slot.lessonIndex || slot.lessonNumber) || idx + 1,
            lesson_date: String(slot.dateIso || slot.lesson_date || startDateIso || startDate || getTashkentNow().date).slice(0, 10),
            unit_title: String(slot.unitTitle || slot.topicTitle || `Unit ${slot.unitNumber || idx + 1}`).slice(0, 180),
            page_range: String(slot.pageRange || `${idx * 4 + 1}-${idx * 4 + 4}`).slice(0, 40),
            status: 'planned' as const,
          }))
        : buildLessonUnitScheduleRows({
            bookId: String(bookId),
            groupId: String(groupId || ''),
            teacherId,
            totalLessons: Number(totalLessons) || 12,
            unitCount: Number(unitCount || totalUnits) || 12,
            startDate: String(startDate || startDateIso || getTashkentNow().date),
          });

    const cfg = deps.resolveSupabaseConfig();
    let savedToSupabase = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId) && isUuid(String(bookId))) {
      const delFilter = [
        `book_id=eq.${encodeURIComponent(String(bookId))}`,
        `teacher_id=eq.${encodeURIComponent(teacherId)}`,
      ];
      if (groupId) delFilter.push(`group_id=eq.${encodeURIComponent(String(groupId))}`);
      await sbRest(cfg, 'DELETE', `lesson_unit_schedule?${delFilter.join('&')}`);
      const ins = await sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=representation');
      if (ins.ok) {
        savedToSupabase = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] lesson_unit_schedule save failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Dars rejasi bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
    }

    if (!savedToSupabase) {
      const store = readLocalStore();
      store.schedules = store.schedules.filter(
        (s) => !(s.book_id === String(bookId) && s.teacher_id === teacherId && (!groupId || s.group_id === String(groupId)))
      );
      store.schedules.push(...scheduleRows);
      writeLocalStore(store);
    }

    res.json({
      ok: true,
      bookId: String(bookId),
      groupId: String(groupId || ''),
      totalLessons: scheduleRows.length,
      schedule: scheduleRows,
    });
  });

  // ==========================================================================
  // 4. REAL 3-TIER PEDAGOGICAL STUDIO (lesson_plan | homework | ielts_test | voice_dictation)
  //    Supports Unit OR Exact Page Range (pageStart..pageEnd), On-Demand Book Indexing,
  //    Strict Structured JSON Preview, Zero Fake Stubs & Magpie TTS Audio
  //    POST /api/library/generate
  // ==========================================================================
  app.post('/api/library/generate', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!canWriteCurriculum(user)) {
      res.status(403).json({ ok: false, error: "Material yaratish faqat ustoz va ma'muriyat uchun." });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const {
      bookId,
      bookTitle: requestedBookTitle = '',
      groupId = '',
      groupName = '',
      scopeMode = 'unit',
      unitNumber,
      pageStart,
      pageEnd,
      type = 'lesson_plan',
      difficulty = 'standard',
      questionCount = 10,
      exerciseTypes = [],
      topic = '',
      fallbackText = '',
      pageContextText = '',
    } = req.body || {};

    const requestedExerciseTypes = normalizeAllowedExerciseTypes(exerciseTypes);

    if (!bookId && !String(topic || '').trim()) {
      res.status(400).json({ ok: false, error: 'Kitob yoki mavzu tanlanishi shart' });
      return;
    }

    const rawType = String(type || 'lesson_plan').trim().toLowerCase();
    const genType: 'lesson_plan' | 'homework' | 'ielts_test' | 'voice_dictation' =
      rawType === 'exercises' || rawType === 'homework'
        ? 'homework'
        : rawType === 'ielts_test'
        ? 'ielts_test'
        : rawType === 'voice_test' || rawType === 'voice_dictation' || rawType === 'dictation'
        ? 'voice_dictation'
        : 'lesson_plan';

    const rawDiff = String(difficulty || 'standard').trim().toLowerCase();
    const genDiff: 'standard' | 'intermediate' | 'ielts_hard' =
      rawDiff === 'ielts_hard'
        ? 'ielts_hard'
        : rawDiff === 'intermediate'
        ? 'intermediate'
        : 'standard';

    const safeCount = Math.max(5, Math.min(20, Math.round(Number(questionCount) || 10)));
    const isPagesScope =
      scopeMode === 'pages' ||
      (pageStart != null && pageStart !== '') ||
      (pageEnd != null && pageEnd !== '');
    const pStart = pageStart != null && pageStart !== '' ? Math.max(1, Math.floor(Number(pageStart))) : null;
    const pEnd = pageEnd != null && pageEnd !== '' ? Math.max(1, Math.floor(Number(pageEnd))) : null;
    const unitNum =
      !isPagesScope && unitNumber != null && unitNumber !== '' ? Number(unitNumber) : null;

    const cfg = deps.resolveSupabaseConfig();
    let resolvedBookTitle = String(requestedBookTitle || '').trim();
    let bookRow: any = null;
    let candidateChunks: Array<{ unit_number: number; page_number: number; content: string; book_id: string }> = [];

    // Resolve book metadata from BOTH library_books AND library_materials for title & on-demand indexing
    if (bookId && isUuid(String(bookId))) {
      const [bMeta, mMeta] = await Promise.all([
        sbRest(cfg, 'GET', `library_books?id=eq.${encodeURIComponent(String(bookId))}&limit=1`),
        sbRest(cfg, 'GET', `library_materials?material_id=eq.${encodeURIComponent(String(bookId))}&limit=1`),
      ]);
      if (bMeta.ok && Array.isArray(bMeta.data) && bMeta.data[0]) {
        bookRow = bMeta.data[0];
        if (!resolvedBookTitle) resolvedBookTitle = String(bookRow.title || '');
      } else if (mMeta.ok && Array.isArray(mMeta.data) && mMeta.data[0]) {
        const mat = mMeta.data[0];
        bookRow = {
          id: mat.material_id,
          title: mat.title,
          file_path: mat.metadata_json?.storagePath || mat.metadata_json?.storage_path || '',
          file_url: mat.file_url || '',
          total_units: mat.metadata_json?.bookAnalysis?.totalUnits || 12,
          description: mat.description || '',
        };
        if (!resolvedBookTitle) resolvedBookTitle = String(mat.title || '');
      }
    }

    const searchQuery =
      String(topic || '').trim() ||
      (isPagesScope
        ? `${resolvedBookTitle} pages ${pStart ?? 1}-${pEnd ?? pStart ?? 5} ${genType} ${genDiff}`
        : `${resolvedBookTitle} Unit ${unitNum ?? 1} ${genType} ${genDiff}`);

    // Step 1: Retrieve chunks strictly by page range OR unit's exact page_start..page_end from book_unit_kits
    let unitKitPageStart: number | null = pStart;
    let unitKitPageEnd: number | null = pEnd;

    if (bookId && (__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId) && isUuid(String(bookId))) {
      // Look up exact page_start..page_end for unitNum from book_unit_kits so AI never leaks another unit's pages
      if (!isPagesScope && unitNum !== null && Number.isFinite(unitNum)) {
        const kitRes = await sbRest(
          cfg,
          'GET',
          `book_unit_kits?book_id=eq.${encodeURIComponent(String(bookId))}&unit_number=eq.${unitNum}&select=page_start,page_end,unit_title&limit=1`
        );
        const kitRow = kitRes.ok && Array.isArray(kitRes.data) ? kitRes.data[0] : null;
        if (kitRow && Number(kitRow.page_start) >= 1 && Number(kitRow.page_end) >= Number(kitRow.page_start)) {
          unitKitPageStart = Number(kitRow.page_start);
          unitKitPageEnd = Number(kitRow.page_end);
        }
      }

      if ((isPagesScope && (pStart !== null || pEnd !== null)) || (unitKitPageStart !== null && unitKitPageEnd !== null)) {
        const filters = [`book_id=eq.${encodeURIComponent(String(bookId))}`];
        const lo =
          unitKitPageStart !== null && unitKitPageEnd !== null
            ? Math.min(unitKitPageStart, unitKitPageEnd)
            : pStart ?? 1;
        const hi =
          unitKitPageStart !== null && unitKitPageEnd !== null
            ? Math.max(unitKitPageStart, unitKitPageEnd)
            : pEnd ?? lo + 10;
        filters.push(`page_number=gte.${lo}`);
        filters.push(`page_number=lte.${hi}`);
        const pRes = await sbRest(
          cfg,
          'GET',
          `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content&order=page_number.asc&limit=30`
        );
        if (pRes.ok && Array.isArray(pRes.data) && pRes.data.length > 0) {
          candidateChunks = pRes.data;
        }
      }

      if (candidateChunks.length === 0) {
        const qVecs = await callNvidiaEmbeddings([searchQuery], 'query');
        if (qVecs && qVecs[0]) {
          const rpcRes = await sbRest(cfg, 'POST', 'rpc/match_library_chunks', {
            p_query_embedding: `[${qVecs[0].join(',')}]`,
            p_teacher_id: teacherId,
            p_book_id: String(bookId),
            p_unit_number: unitNum,
            p_match_count: 12,
          });
          if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
            const rawMatches = rpcRes.data;
            const pageFiltered =
              unitKitPageStart !== null && unitKitPageEnd !== null
                ? rawMatches.filter(
                    (c: any) =>
                      Number(c.page_number) >= unitKitPageStart! &&
                      Number(c.page_number) <= unitKitPageEnd!
                  )
                : rawMatches;
            candidateChunks = pageFiltered.length > 0 ? pageFiltered : rawMatches;
          }
        }
        if (candidateChunks.length === 0) {
          const filters = [`book_id=eq.${encodeURIComponent(String(bookId))}`];
          if (unitNum !== null && Number.isFinite(unitNum)) {
            filters.push(`unit_number=eq.${unitNum}`);
          }
          const cRes = await sbRest(
            cfg,
            'GET',
            `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content&order=page_number.asc&limit=30`
          );
          if (cRes.ok && Array.isArray(cRes.data)) {
            candidateChunks = cRes.data;
          }
        }
      }

      // On-demand automatic book indexing when a book has 0 chunks in library_chunks
      if (candidateChunks.length === 0 && bookRow?.file_path) {
        try {
          let fileBuf: Buffer | null = null;
          const filePath = String(bookRow.file_path);
          if (isR2Configured()) {
            const r2Obj = await getObjectBufferFromR2(filePath);
            if (r2Obj?.buffer?.length) fileBuf = r2Obj.buffer;
          }
          if (!fileBuf) {
            const pathCheck = validateStoragePath(filePath);
            if (pathCheck.valid) {
              const encObj = pathCheck.objectPath.split('/').map(encodeURIComponent).join('/');
              const dl = await fetch(
                `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(pathCheck.bucket)}/${encObj}`,
                {
                  headers: { Authorization: `Bearer ${cfg.serviceKey}`, apikey: cfg.serviceKey },
                  signal: AbortSignal.timeout(15000),
                }
              );
              if (dl.ok) fileBuf = Buffer.from(await dl.arrayBuffer());
            }
          }
          if (fileBuf && fileBuf.length > 0) {
            const ext = path.extname(filePath).toLowerCase();
            const mime = ext === '.pdf' ? 'application/pdf' : ext === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain';
            const parsedText =
              (await callNvidiaParseDocument({ buffer: fileBuf, mimeType: mime, fileName: path.basename(filePath) })) ||
              extractTextFromBuffer(fileBuf, path.basename(filePath), mime);
            if (parsedText && parsedText.length > 30) {
              const { chunks } = detectUnitsAndChunkText(parsedText, resolvedBookTitle || 'Darslik', Number(bookRow.total_units) || 12);
              const indexedRows = chunks.slice(0, 120).map((c) => ({
                id: crypto.randomUUID(),
                book_id: String(bookId),
                teacher_id: teacherId,
                group_id: String(bookRow.group_id || groupId || ''),
                unit_number: c.unitNumber || 1,
                page_number: c.pageApprox || 1,
                content: c.contentText,
                metadata: { unitLabel: c.unitLabel, chunkIndex: c.chunkIndex, keywords: c.keywords },
              }));
              for (let i = 0; i < indexedRows.length; i += 25) {
                await sbRest(cfg, 'POST', 'library_chunks', indexedRows.slice(i, i + 25), 'return=minimal');
              }
              const scoped = isPagesScope
                ? filterChunksByPageRange(indexedRows, pStart, pEnd)
                : unitNum !== null
                ? indexedRows.filter((r) => r.unit_number === unitNum)
                : indexedRows;
              candidateChunks = (scoped.length > 0 ? scoped : indexedRows).slice(0, 20).map((r) => ({
                book_id: String(bookId),
                unit_number: r.unit_number,
                page_number: r.page_number,
                content: r.content,
              }));
            }
          }
        } catch (idxErr: any) {
          console.warn('[ragRoutes] On-demand indexing warning:', idxErr?.message || idxErr);
        }
      }
    }

    // Local store fallback (with corrected argument order!)
    if (candidateChunks.length === 0 && bookId) {
      const store = readLocalStore();
      if (!resolvedBookTitle) {
        const localBook = store.books.find((b) => b.id === String(bookId));
        if (localBook?.title) resolvedBookTitle = String(localBook.title);
      }
      let localChunks = store.chunks.filter(
        (c) => c.book_id === String(bookId) && (c.teacher_id === teacherId || c.is_center_book === true)
      );
      if (isPagesScope) {
        const ranged = filterChunksByPageRange(localChunks, pStart, pEnd);
        if (ranged.length > 0) localChunks = ranged;
      } else if (unitNum !== null) {
        const byUnit = localChunks.filter((c) => c.unit_number === unitNum);
        if (byUnit.length > 0) localChunks = byUnit;
      }
      if (localChunks.length > 0) {
        const mappedForRag = localChunks.map((c, idx) => ({
          chunkIndex: idx,
          unitNumber: c.unit_number || 1,
          unitLabel: `Unit ${c.unit_number || 1}`,
          pageApprox: c.page_number || 1,
          contentText: c.content || '',
          keywords: c.metadata?.keywords || [],
        }));
        const retrieved = retrieveTopRagChunks(mappedForRag, searchQuery, 8, unitNum ?? undefined);
        candidateChunks = retrieved.map((r) => ({
          book_id: String(bookId),
          unit_number: r.unitNumber,
          page_number: r.pageApprox,
          content: r.contentText,
        }));
      }
    }

    // Optional fallback text supplied by UI for built-in sample books
    if (candidateChunks.length === 0 && String(fallbackText || '').trim().length > 30) {
      const { chunks } = detectUnitsAndChunkText(String(fallbackText), resolvedBookTitle || 'Darslik');
      const scoped = isPagesScope
        ? filterChunksByPageRange(chunks, pStart, pEnd)
        : unitNum !== null
        ? chunks.filter((c) => c.unitNumber === unitNum)
        : chunks;
      candidateChunks = (scoped.length > 0 ? scoped : chunks).slice(0, 8).map((c) => ({
        book_id: String(bookId || 'sample'),
        unit_number: c.unitNumber,
        page_number: c.pageApprox,
        content: c.contentText,
      }));
    }

    // Step 2: Rerank passages via NVIDIA Rerank
    const topChunks = await callNvidiaRerank(searchQuery, candidateChunks, 8);
    const contextPassages = topChunks
      .map(
        (c, i) =>
          `[Manba ${i + 1} | Unit ${c.unit_number}, ${c.page_number}-bet]\n${String(c.content || '').slice(0, 950)}`
      )
      .join('\n\n');

    const scopeLabel = isPagesScope
      ? `${pStart ?? 1}–${pEnd ?? pStart ?? 5}-betlar`
      : `Unit ${unitNum ?? 1}`;
    const displayBook = resolvedBookTitle || 'Tanlangan darslik';

    const difficultySpec: Record<'standard' | 'intermediate' | 'ielts_hard', string> = {
      standard:
        'TIER 1 — STANDART (A2-B1): Clear direct comprehension, foundational grammar & vocabulary exercises directly matching the unit.',
      intermediate:
        "TIER 2 — O'RTACHA (B1+-B2): Applied grammar transformation, contextual collocations, error correction, and moderate distractors.",
      ielts_hard:
        'TIER 3 — CHUQURLASHTIRILGAN / IELTS QIYIN (B2+-C1 / Band 7.5-8.5): Authentic IELTS True/False/Not Given, Matching Headings, Word-limit Gap-Fill (NO MORE THAN TWO WORDS), subtle academic paraphrasing and tricky distractors.',
    };

    const modeContract: Record<typeof genType, string> = {
      lesson_plan: [
        'MODE: SINF DARS REJASI (90-minute in-class teacher lesson plan).',
        'Include interactive classroom warm-up, whiteboard examples, controlled practice, communicative pair/team activity, and wrap-up.',
        'Populate "lesson_sections" with 5 timed stages AND populate "questions" with 5 quick in-class check questions.',
      ].join(' '),
      homework: [
        'MODE: INDIVIDUAL UYGA VAZIFA / TEST (strictly solo self-study assignment for each student).',
        'CRITICAL PEDAGOGY RULE: ZERO classroom pair work, ZERO team games, ZERO group discussions! Every single item must be solvable individually at home.',
        `Generate exactly ${safeCount} varied, authentic questions (multiple_choice, gap_fill, error_correction, sentence_transformation) with options (where applicable), exact correct_answer, concise literary Uzbek explanation_uz, and source_page.`,
      ].join(' '),
      ielts_test: [
        'MODE: CHUQURLASHTIRILGAN / IELTS TEST (authentic exam simulator).',
        `Generate exactly ${safeCount} authentic IELTS-style items mixing "tfng" (True / False / Not Given), "matching_headings", "gap_fill" (NO MORE THAN TWO WORDS), and "multiple_choice" grounded in the passages.`,
        'Every question MUST have exact correct_answer, Uzbek explanation_uz explaining why distractors fail, and source_page.',
      ].join(' '),
      voice_dictation: [
        'MODE: SPEAKING & DICTATION STUDIO.',
        'Extract 10 high-value English vocabulary words directly from the passages into "vocab_items" (word, phonetic IPA, definition_uz, example sentence, source_page).',
        'Generate 3 authentic IELTS Speaking parts (Part 1, Part 2 Cue Card, Part 3 Discussion) in "speaking_parts" AND 6 dictation/pronunciation check items in "questions".',
        'Include a clean 3-4 sentence natural English "audio_script" using the target words for TTS playback.',
      ].join(' '),
    };

    const allowedTypesForPrompt =
      Array.isArray(exerciseTypes) && exerciseTypes.length > 0
        ? requestedExerciseTypes
        : ALL_CLASSROOM_EXERCISE_TYPES;

    const exerciseTypeSchemaDoc = [
      'ALLOWED EXERCISE TYPES (use ONLY types from: ' + allowedTypesForPrompt.join(', ') + '):',
      '- "mcq": {"id":"q1","type":"mcq","prompt":"English stem","options":["Choice 1","Choice 2","Choice 3","Choice 4"],"correct_answer":"exact text of correct option","explanation_uz":"Uzbek explanation","source_page":1} (NEVER add A)/B) prefixes inside options)',
      '- "fill_blank": {"id":"q2","type":"fill_blank","prompt":"English sentence with ___ blank","correct_answer":"exact word","explanation_uz":"Uzbek explanation","source_page":1}',
      '- "word_bank": {"id":"q3","type":"word_bank","prompt":"English sentence with ___","word_bank":["word1","word2","word3","word4"],"correct_answer":"word1","explanation_uz":"Uzbek explanation","source_page":1}',
      '- "matching": {"id":"q4","type":"matching","prompt":"Match each term to its meaning","pairs":[{"left":"Term 1","right":"Meaning 1"},{"left":"Term 2","right":"Meaning 2"},{"left":"Term 3","right":"Meaning 3"}],"correct_answer":"1->Meaning 1; 2->Meaning 2; 3->Meaning 3","explanation_uz":"Uzbek explanation","source_page":1}',
      '- "sentence_reorder": {"id":"q5","type":"sentence_reorder","prompt":"Reorder the words into a correct sentence","tokens":["word1","word2","word3","word4","word5"],"correct_answer":"Full correct sentence.","explanation_uz":"Uzbek explanation","source_page":1}',
      '- "error_correction": {"id":"q6","type":"error_correction","prompt":"Find and correct the grammatical/lexical error","erroneous_sentence":"Sentence with one clear mistake.","error_segment":"wrong part","correct_answer":"Corrected sentence.","explanation_uz":"Uzbek explanation","source_page":1}',
      '- "vocab_audio": {"id":"q7","type":"vocab_audio","prompt":"Listen and spell the target word/phrase","target_word":"word","phonetic":"/wɜːd/","audio_text":"Natural context sentence.","correct_answer":"word","explanation_uz":"Uzbek explanation","source_page":1}',
    ].join('\n');

    const systemPrompt = [
      'You are an expert IELTS & English methodologist inside BIS English School.',
      'Return ONLY valid JSON matching the exact schema below. No markdown fences, no commentary outside JSON.',
      'All teacher notes, titles, and explanations MUST be in clean, polished literary Uzbek (Latin script). Keep English test stems, options, and vocabulary in natural academic English.',
      'STRICT ZERO-STUB POLICY: NEVER output generic placeholders such as "Contextually accurate form", "Incorrect tense form", "Unrelated lexical choice", "Incomplete phrase", "Option A", "[object Object]", or duplicate "A) A)" prefixes. Every question must test genuine English grounded in the provided passages.',
      'ZERO emojis. ZERO AI model names. ZERO database terms. Cite exact source_page integers from the provided passages.',
      difficultySpec[genDiff],
      modeContract[genType],
      exerciseTypeSchemaDoc,
    ].join('\n');

    const combinedExcerpts = [
      contextPassages,
      String(pageContextText || '').trim()
        ? `[Ochiq bet matni | ${pStart ?? 1}-bet]\n${String(pageContextText).trim().slice(0, 1800)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const userPrompt = [
      `Kitob: ${displayBook}`,
      `Guruh: ${groupName || groupId || 'Tanlangan guruh'}`,
      `Qamrov: ${scopeLabel}`,
      `Tanlangan mashq turlari: ${allowedTypesForPrompt.join(', ')}`,
      `Savollar soni: ${safeCount}`,
      topic ? `Qo'shimcha mavzu/talab: ${String(topic).trim()}` : '',
      '',
      'REQUIRED JSON SCHEMA:',
      '{',
      '  "title": "Uzbek title of the generated material",',
      '  "summary_uz": "2-sentence literary Uzbek overview for the teacher",',
      '  "lesson_sections": [{"stage": "Warm-up", "duration_min": 10, "activity_uz": "concrete teacher steps", "board_examples": ["example 1"], "source_page": 1}],',
      '  "questions": [ /* array of valid items strictly following ALLOWED EXERCISE TYPES above */ ],',
      '  "vocab_items": [{"word": "english word", "phonetic": "/.../", "definition_uz": "o\'zbekcha ma\'nosi", "example": "English context sentence", "source_page": 1}],',
      '  "speaking_parts": [{"part": "Part 1", "prompt": "English speaking prompt", "target_vocab": ["word1", "word2"], "follow_ups": ["question 1"]}],',
      '  "audio_script": "short English dictation/listening script if voice_dictation else empty string"',
      '}',
      '',
      'TEXTBOOK EXCERPTS:',
      combinedExcerpts ||
        `Kitob matni hali to'liq indekslanmagan. ${displayBook} (${scopeLabel}) mavzusiga mos haqiqiy, aniq ingliz tili mashqlarini tuzing.`,
    ]
      .filter(Boolean)
      .join('\n');

    const defaultPage = topChunks[0]?.page_number || pStart || 1;
    const validateOpts = {
      allowedTypes: allowedTypesForPrompt,
      defaultPage,
      pageStart: isPagesScope && pStart != null ? pStart : undefined,
      pageEnd: isPagesScope && pEnd != null ? pEnd : undefined,
    };

    const runValidatedGeneration = async (taskTier: 'reasoning' | 'chat' | 'fast_router', retryHint = '') => {
      const resLlm = await callNvidiaChat({
        task: taskTier,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: retryHint ? `${userPrompt}\n\nRETRY INSTRUCTION: ${retryHint}` : userPrompt,
          },
        ],
        maxTokens: taskTier === 'reasoning' ? 3000 : 2400,
        temperature: 0.25,
      });
      const text = String(resLlm?.text || '').trim();
      const parsed = text ? parseJsonSafely(text) : null;
      const validQs = sanitizeAndValidateQuestions(parsed?.questions, validateOpts);
      return { resLlm, text, parsed, validQs };
    };

    let attempt = await runValidatedGeneration('reasoning');
    if (attempt.validQs.length < Math.min(3, safeCount)) {
      const retryAttempt = await runValidatedGeneration(
        'chat',
        `Previous output had insufficient valid questions. Return strictly valid JSON with at least ${Math.min(6, safeCount)} real English questions using types: ${allowedTypesForPrompt.join(', ')}. No placeholders.`
      );
      if (retryAttempt.validQs.length > attempt.validQs.length || !attempt.parsed) {
        attempt = retryAttempt;
      }
    }
    if (attempt.validQs.length === 0) {
      const fastAttempt = await runValidatedGeneration(
        'fast_router',
        `Return ONLY valid JSON with real English questions from ${displayBook} (${scopeLabel}).`
      );
      if (fastAttempt.validQs.length > 0 || !attempt.parsed) {
        attempt = fastAttempt;
      }
    }

    const llmRes = attempt.resLlm;
    const parsedJson = attempt.parsed || {};
    let normalizedQuestions = attempt.validQs;

    // If all upstream LLMs were unavailable, derive genuine text-grounded exercises from real book excerpts
    // (NEVER synthetic "Contextually accurate form" stubs!)
    if (normalizedQuestions.length === 0 && (topChunks.length > 0 || String(pageContextText || '').trim().length > 40)) {
      const sourceChunksForFallback =
        topChunks.length > 0
          ? topChunks
          : [{ content: String(pageContextText), page_number: defaultPage }];
      normalizedQuestions = buildGroundedExercisesFromPassages({
        chunks: sourceChunksForFallback,
        bookTitle: displayBook,
        allowedTypes: allowedTypesForPrompt,
        count: Math.min(safeCount, 8),
        pageStart: isPagesScope && pStart != null ? pStart : undefined,
        pageEnd: isPagesScope && pEnd != null ? pEnd : undefined,
      });
    }

    const extractedVocabFallback =
      genType === 'voice_dictation' && (!Array.isArray(parsedJson?.vocab_items) || parsedJson.vocab_items.length === 0)
        ? extractKeyVocabularyFromChunks(topChunks, 8).map((v) => ({
            word: v.word,
            phonetic: '',
            definition_uz: "Darslik matnidagi tayanch so'z",
            example: `Use "${v.word}" in a complete sentence.`,
            source_page: v.source_page,
          }))
        : [];

    const normalizedVocab = Array.isArray(parsedJson?.vocab_items) && parsedJson.vocab_items.length > 0
      ? parsedJson.vocab_items
          .map((v: any) => ({
            word: String(v?.word || '').trim(),
            phonetic: String(v?.phonetic || '').trim(),
            definition_uz: sanitizeUzbekAiReply(v?.definition_uz || ''),
            example: sanitizeUzbekAiReply(v?.example || ''),
            source_page: Number(v?.source_page) || defaultPage,
          }))
          .filter((v: any) => v.word.length >= 2)
      : extractedVocabFallback;

    const normalizedSections = Array.isArray(parsedJson?.lesson_sections)
      ? parsedJson.lesson_sections
          .map((s: any) => ({
            stage: sanitizeUzbekAiReply(s?.stage || 'Bosqich'),
            duration_min: Math.max(5, Math.min(45, Number(s?.duration_min) || 15)),
            activity_uz: sanitizeUzbekAiReply(s?.activity_uz || s?.activity || ''),
            board_examples: Array.isArray(s?.board_examples)
              ? s.board_examples.map((e: any) => sanitizeUzbekAiReply(e)).filter(Boolean)
              : [],
            source_page: Number(s?.source_page) || defaultPage,
          }))
          .filter((s: any) => s.activity_uz.length > 3)
      : [];

    const normalizedSpeaking = Array.isArray(parsedJson?.speaking_parts)
      ? parsedJson.speaking_parts
          .map((sp: any) => ({
            part: sanitizeUzbekAiReply(sp?.part || 'Part 1'),
            prompt: sanitizeUzbekAiReply(sp?.prompt || ''),
            target_vocab: Array.isArray(sp?.target_vocab) ? sp.target_vocab.map(String) : [],
            follow_ups: Array.isArray(sp?.follow_ups) ? sp.follow_ups.map((f: any) => sanitizeUzbekAiReply(f)) : [],
          }))
          .filter((sp: any) => sp.prompt.length > 3)
      : [];

    const titleOut = sanitizeUzbekAiReply(
      parsedJson?.title || `${displayBook} — ${scopeLabel}`
    );
    const summaryOut = sanitizeUzbekAiReply(parsedJson?.summary_uz || '');
    const audioScript = sanitizeUzbekAiReply(parsedJson?.audio_script || '');

    // Render crisp Markdown summary alongside structured JSON for backwards-compatible viewers
    const mdLines: string[] = [`# ${titleOut}`];
    if (summaryOut) mdLines.push('', summaryOut);
    if (normalizedSections.length > 0) {
      mdLines.push('', '## Dars bosqichlari');
      normalizedSections.forEach((sec: any, idx: number) => {
        mdLines.push(`${idx + 1}. **${sec.stage}** (${sec.duration_min} daq) [${sec.source_page}-bet]: ${sec.activity_uz}`);
      });
    }
    if (normalizedVocab.length > 0) {
      mdLines.push('', "## Tayanch lug'at (Dictation & Speaking)");
      normalizedVocab.forEach((v: any, idx: number) => {
        mdLines.push(`${idx + 1}. **${v.word}** ${v.phonetic} — ${v.definition_uz} [${v.source_page}-bet]`);
      });
    }
    if (normalizedQuestions.length > 0) {
      mdLines.push('', '## Savollar');
      normalizedQuestions.forEach((q: any, idx: number) => {
        mdLines.push(`${idx + 1}. ${q.prompt} [${q.source_page}-bet]`);
        if (q.options.length > 0) {
          mdLines.push(`   ${q.options.join(' | ')}`);
        }
      });
    }
    if (normalizedSpeaking.length > 0) {
      mdLines.push('', '## Speaking topshiriqlari');
      normalizedSpeaking.forEach((sp: any) => {
        mdLines.push(`- **${sp.part}:** ${sp.prompt}`);
      });
    }
    const generatedContent =
      parsedJson && (normalizedQuestions.length > 0 || normalizedSections.length > 0 || normalizedVocab.length > 0)
        ? mdLines.join('\n')
        : sanitizeUzbekAiReply(llmRes?.text || '');

    // Optional Magpie TTS audio clip for voice_dictation
    let audioAttachment: { storage_path?: string; signedUrl?: string; audioDataUrl?: string; script?: string } | undefined;
    if (genType === 'voice_dictation') {
      const ttsText =
        audioScript ||
        normalizedVocab.map((v: any) => v.word).join('. ') ||
        generatedContent.slice(0, 400);
      if (ttsText) {
        const ttsAudio = await callNvidiaTts(ttsText);
        if (ttsAudio) {
          const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
          const uploadedAudio = await uploadMediaR2First(
            deps,
            'library-books',
            ownerFolder,
            `tts-${bookId || 'studio'}.mp3`,
            ttsAudio.buffer,
            ttsAudio.mimeType,
            3600
          );
          audioAttachment = uploadedAudio
            ? {
                storage_path: uploadedAudio.storagePath,
                signedUrl: uploadedAudio.signedUrl,
                script: ttsText,
              }
            : {
                audioDataUrl: `data:${ttsAudio.mimeType};base64,${ttsAudio.buffer.toString('base64')}`,
                script: ttsText,
              };
        } else {
          audioAttachment = { script: ttsText };
        }
      }
    }

    res.json({
      ok: true,
      bookId: String(bookId || ''),
      groupId: String(groupId || ''),
      source_book: displayBook,
      unit_or_pages: scopeLabel,
      scopeMode: isPagesScope ? 'pages' : 'unit',
      unitNumber: unitNum,
      pageStart: pStart,
      pageEnd: pEnd,
      type: genType,
      mode: genType,
      difficulty: genDiff,
      shuffle_per_student: genType === 'homework' || genType === 'ielts_test',
      title: titleOut,
      summary_uz: summaryOut,
      lesson_sections: normalizedSections,
      questions: normalizedQuestions,
      vocab_items: normalizedVocab,
      speaking_parts: normalizedSpeaking,
      answer_key: normalizedQuestions.map((q: any, idx: number) => ({
        index: idx + 1,
        id: q.id,
        correct_answer: q.correct_answer,
        explanation_uz: q.explanation_uz,
        source_page: q.source_page,
      })),
      content: generatedContent,
      audio: audioAttachment,
      citations: topChunks.map((c) => ({
        bookId: c.book_id,
        unitNumber: c.unit_number,
        pageNumber: c.page_number,
        excerpt: String(c.content || '').slice(0, 220),
      })),
    });
  });

  // ==========================================================================
  // 4B. CLASSROOM VISUAL & EDUCATIONAL DIAGRAM GENERATOR
  //     POST /api/library/generate-visual
  // ==========================================================================
  app.post('/api/library/generate-visual', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const {
      prompt = '',
      topic = '',
      bookId = '',
      bookTitle = '',
      page = 1,
      pageText = '',
      style = 'illustration',
    } = req.body || {};

    const cleanPrompt = String(prompt || topic || '').trim();
    if (cleanPrompt.length < 2) {
      res.status(400).json({ ok: false, error: 'Rasm yoki diagramma mavzusini kiriting' });
      return;
    }

    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    let enrichedPageText = String(pageText || '').trim().slice(0, 2400);

    // Enrich with RAG chunks around [safePage - 1 .. safePage + 1] if bookId is provided
    if (bookId && enrichedPageText.length < 200) {
      const cfg = deps.resolveSupabaseConfig();
      const teacherId = resolveTeacherUuid(user);
      if ((__bisHasDb() || (cfg.url && cfg.serviceKey))) {
        const qChunks = await sbRest(
          cfg,
          'GET',
          `library_chunks?book_id=eq.${encodeURIComponent(String(bookId))}&page_number=gte.${Math.max(1, safePage - 1)}&page_number=lte.${safePage + 1}&select=content,page_number&limit=6`
        );
        if (qChunks.ok && Array.isArray(qChunks.data) && qChunks.data.length > 0) {
          enrichedPageText = [
            enrichedPageText,
            ...qChunks.data.map((c: any) => String(c.content || '').slice(0, 600)),
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 2400);
        }
      }
      if (enrichedPageText.length < 120) {
        const store = readLocalStore();
        const localPageChunks = store.chunks.filter(
          (c) =>
            String(c.book_id) === String(bookId) &&
            (c.teacher_id === teacherId || c.is_center_book === true) &&
            Math.abs((Number(c.page_number) || 1) - safePage) <= 1
        );
        if (localPageChunks.length > 0) {
          enrichedPageText = localPageChunks
            .map((c) => String(c.content || '').slice(0, 600))
            .join('\n')
            .slice(0, 2400);
        }
      }
    }

    const teacherId = resolveTeacherUuid(user);
    const visual = await generateClassroomVisual({
      prompt: cleanPrompt.slice(0, 400),
      topic: String(topic || cleanPrompt).slice(0, 120),
      bookId: String(bookId || ''),
      bookTitle: String(bookTitle || 'BIS Kutubxona').slice(0, 120),
      page: safePage,
      pageText: enrichedPageText,
      style: style === 'diagram' || style === 'flashcard' ? style : 'illustration',
      ownerFolder: teacherId || 'classroom',
    });

    res.json({ ok: true, visual });
  });

  // ==========================================================================
  // 5. HOMEWORK ASSIGNMENTS, SUBMISSIONS & HALLUCINATION-FREE AI REVIEW
  //    POST /api/homework/assignments
  //    GET  /api/homework/assignments?groupId=...
  //    POST /api/homework/submissions
  //    POST /api/homework/submissions/:id/ai-review
  // ==========================================================================
  app.post('/api/homework/assignments', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!canWriteCurriculum(user)) {
      res.status(403).json({ ok: false, error: "Vazifa yaratish faqat ustoz va ma'muriyat uchun." });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const {
      groupId,
      bookId = null,
      sourceBookId = null,
      source_book_id = null,
      sourceBookTitle = '',
      unitNumber = null,
      pageStart = null,
      page_start = null,
      pageEnd = null,
      page_end = null,
      category = 'course_lesson',
      title,
      type = 'exercise',
      contentJson = {},
      content_json,
      questionsJson = null,
      questions_json = null,
      dueAt = null,
      due_at,
    } = req.body || {};

    if (!title || !groupId) {
      res.status(400).json({ ok: false, error: 'Vazifa nomi va guruh kiritilishi shart' });
      return;
    }

    const validTypes = new Set(['exercise', 'ielts_test', 'voice_test', 'vocab']);
    const hwType = validTypes.has(String(type)) ? String(type) : 'exercise';
    const hwCategory: 'course_lesson' | 'extra_library' =
      String(category || '').trim().toLowerCase() === 'extra_library' ? 'extra_library' : 'course_lesson';

    const resolvedSourceBookId = String(source_book_id || sourceBookId || bookId || '').trim() || null;
    const resolvedPageStart =
      page_start != null && Number.isFinite(Number(page_start)) && Number(page_start) > 0
        ? Math.floor(Number(page_start))
        : pageStart != null && Number.isFinite(Number(pageStart)) && Number(pageStart) > 0
          ? Math.floor(Number(pageStart))
          : null;
    const resolvedPageEnd =
      page_end != null && Number.isFinite(Number(page_end)) && Number(page_end) > 0
        ? Math.floor(Number(page_end))
        : pageEnd != null && Number.isFinite(Number(pageEnd)) && Number(pageEnd) > 0
          ? Math.floor(Number(pageEnd))
          : resolvedPageStart;

    const baseContent =
      (content_json && typeof content_json === 'object' ? content_json : null) ||
      (contentJson && typeof contentJson === 'object' ? contentJson : {});

    const rawQuestionsList = Array.isArray(questions_json)
      ? questions_json
      : Array.isArray(questionsJson)
        ? questionsJson
        : Array.isArray((baseContent as any)?.questions)
          ? (baseContent as any).questions
          : [];

    const enrichedContent = {
      ...baseContent,
      category: hwCategory,
      ...(resolvedSourceBookId ? { source_book_id: resolvedSourceBookId } : {}),
      ...(sourceBookTitle ? { source_book: String(sourceBookTitle).trim() } : {}),
      ...(resolvedPageStart ? { page_start: resolvedPageStart } : {}),
      ...(resolvedPageEnd ? { page_end: resolvedPageEnd } : {}),
      ...(rawQuestionsList.length > 0 ? { questions: rawQuestionsList } : {}),
    };

    const fullRecord: Record<string, any> = {
      id: crypto.randomUUID(),
      teacher_id: teacherId,
      group_id: String(groupId),
      book_id: isUuid(String(bookId || '')) ? String(bookId) : null,
      unit_number: unitNumber != null ? Number(unitNumber) : null,
      title: String(title).trim().slice(0, 200),
      type: hwType,
      category: hwCategory,
      source_book_id: resolvedSourceBookId,
      page_start: resolvedPageStart,
      page_end: resolvedPageEnd,
      questions_json: rawQuestionsList,
      content_json: enrichedContent,
      due_at: due_at || dueAt || null,
      created_at: getTashkentNow().iso,
    };

    const cfg = deps.resolveSupabaseConfig();
    let saved = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      let ins = await sbRest(cfg, 'POST', 'homework_assignments', fullRecord, 'return=representation');
      // Adaptive column strip if migration 015 hasn't been applied to the remote DB yet
      if (!ins.ok && (ins.status === 400 || String(ins.errText || '').includes('column'))) {
        const legacyRecord = {
          id: fullRecord.id,
          teacher_id: fullRecord.teacher_id,
          group_id: fullRecord.group_id,
          book_id: fullRecord.book_id,
          unit_number: fullRecord.unit_number,
          title: fullRecord.title,
          type: fullRecord.type,
          content_json: fullRecord.content_json,
          due_at: fullRecord.due_at,
          created_at: fullRecord.created_at,
        };
        ins = await sbRest(cfg, 'POST', 'homework_assignments', legacyRecord, 'return=representation');
      }
      if (ins.ok) {
        saved = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_assignments insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Uyga vazifa bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
    }

    if (!saved) {
      const store = readLocalStore();
      store.assignments.unshift(fullRecord);
      writeLocalStore(store);
    }

    res.status(201).json({ ok: true, assignment: { ...fullRecord, submissions: [] } });
  });

  app.get('/api/homework/assignments', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.query.groupId || '').trim();
    const categoryFilter = String(req.query.category || '').trim().toLowerCase();
    const cfg = deps.resolveSupabaseConfig();

    const byId = new Map<string, any>();
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(teacherId)) {
      const filters = [`teacher_id=eq.${encodeURIComponent(teacherId)}`, 'order=created_at.desc', 'limit=100'];
      if (groupId) filters.push(`group_id=eq.${encodeURIComponent(groupId)}`);
      const qRes = await sbRest(cfg, 'GET', `homework_assignments?${filters.join('&')}`);
      if (qRes.ok && Array.isArray(qRes.data)) {
        for (const row of qRes.data) {
          byId.set(String(row.id), row);
        }
      }
    }

    const store = readLocalStore();
    for (const a of store.assignments) {
      if (a.teacher_id === teacherId && (!groupId || a.group_id === groupId)) {
        if (!byId.has(String(a.id))) byId.set(String(a.id), a);
      }
    }

    let items = Array.from(byId.values()).map((row: any) => {
      const cj = row.content_json && typeof row.content_json === 'object' ? row.content_json : {};
      const resolvedCategory =
        String(row.category || cj.category || '').toLowerCase() === 'extra_library'
          ? 'extra_library'
          : 'course_lesson';
      const resolvedQuestions =
        Array.isArray(row.questions_json) && row.questions_json.length > 0
          ? row.questions_json
          : Array.isArray(cj.questions)
            ? cj.questions
            : [];
      return {
        ...row,
        category: resolvedCategory,
        source_book_id: row.source_book_id || cj.source_book_id || row.book_id || null,
        page_start: row.page_start ?? cj.page_start ?? null,
        page_end: row.page_end ?? cj.page_end ?? null,
        questions_json: resolvedQuestions,
        submissions: Array.isArray(row.submissions) ? row.submissions : [],
      };
    });

    if (categoryFilter === 'course_lesson' || categoryFilter === 'extra_library') {
      items = items.filter((a) => a.category === categoryFilter);
    }

    // Attach student submissions for Teacher Inspection Drawer
    const assignmentIds = items.map((a) => String(a.id)).filter(Boolean);
    if (assignmentIds.length > 0) {
      const subsByAssignment = new Map<string, any[]>();
      const pushSub = (sub: any) => {
        const aid = String(sub?.assignment_id || sub?.assignmentId || '');
        if (!aid) return;
        const list = subsByAssignment.get(aid) || [];
        if (!list.some((s) => String(s.id) === String(sub.id))) {
          list.push(sub);
          subsByAssignment.set(aid, list);
        }
      };

      if ((__bisHasDb() || (cfg.url && cfg.serviceKey))) {
        const inExpr = assignmentIds.slice(0, 60).map((id) => encodeURIComponent(id)).join(',');
        const qSubs = await sbRest(
          cfg,
          'GET',
          `homework_submissions?assignment_id=in.(${inExpr})&order=submitted_at.desc&limit=300`
        );
        if (qSubs.ok && Array.isArray(qSubs.data)) {
          qSubs.data.forEach(pushSub);
        }
      }
      for (const ls of store.submissions) {
        if (assignmentIds.includes(String(ls?.assignment_id || ''))) {
          pushSub(ls);
        }
      }
      items = items.map((a) => ({
        ...a,
        submissions: subsByAssignment.get(String(a.id)) || a.submissions || [],
      }));
    }

    items.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    res.json({ ok: true, assignments: items });
  });

  app.post('/api/homework/submissions', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const {
      assignmentId,
      assignment_id,
      studentId,
      student_id,
      answerJson,
      answer_json,
      audioPath,
      audio_path,
      audioDataUrl,
      filePath,
      file_path,
      fileDataUrl,
      fileName,
    } = req.body || {};
    const targetAssignmentId = String(assignmentId || assignment_id || '').trim();
    if (!targetAssignmentId) {
      res.status(400).json({ ok: false, error: 'Vazifa identifikatori talab qilinadi' });
      return;
    }

    const ownerFolder = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '') || 'homework';
    let resolvedAudioPath = String(audio_path || audioPath || '').trim();
    let resolvedFilePath = String(file_path || filePath || '').trim();

    if (!resolvedAudioPath && typeof audioDataUrl === 'string' && audioDataUrl.startsWith('data:')) {
      const comma = audioDataUrl.indexOf(',');
      if (comma > 0) {
        const mime = audioDataUrl.slice(5, comma).split(';')[0] || 'audio/webm';
        const buf = Buffer.from(audioDataUrl.slice(comma + 1), 'base64');
        const validatedAudio = validateUploadedBuffer({
          buffer: buf,
          fileName: 'voice.webm',
          mimeType: mime,
          maxBytes: 25 * 1024 * 1024,
          allowedCategories: ['audio', 'video'],
        });
        if (!validatedAudio.ok) {
          res.status(validatedAudio.httpStatus).json({ ok: false, error: validatedAudio.error });
          return;
        }
        const up = await uploadMediaR2First(
          deps,
          'homework-files',
          ownerFolder,
          `hw-audio${validatedAudio.ext}`,
          buf,
          validatedAudio.mimeType,
          3600
        );
        if (up) resolvedAudioPath = up.storagePath;
      }
    }

    if (!resolvedFilePath && typeof fileDataUrl === 'string' && fileDataUrl.startsWith('data:')) {
      const comma = fileDataUrl.indexOf(',');
      if (comma > 0) {
        const mime = fileDataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
        const buf = Buffer.from(fileDataUrl.slice(comma + 1), 'base64');
        const validatedFile = validateUploadedBuffer({
          buffer: buf,
          fileName: String(fileName || ''),
          mimeType: mime,
          maxBytes: 25 * 1024 * 1024,
        });
        if (!validatedFile.ok) {
          res.status(validatedFile.httpStatus).json({ ok: false, error: validatedFile.error });
          return;
        }
        const up = await uploadMediaR2First(
          deps,
          'homework-files',
          ownerFolder,
          sanitizeFileName(String(fileName || `hw-file${validatedFile.ext}`)),
          buf,
          validatedFile.mimeType,
          3600
        );
        if (up) resolvedFilePath = up.storagePath;
      }
    }

    const record = {
      id: crypto.randomUUID(),
      assignment_id: targetAssignmentId,
      student_id: String(studentId || student_id || resolveTeacherUuid(user)),
      submitted_at: getTashkentNow().iso,
      answer_json: answer_json || answerJson || {},
      audio_path: resolvedAudioPath,
      file_path: resolvedFilePath,
      status: 'submitted',
    };

    const cfg = deps.resolveSupabaseConfig();
    let saved = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(targetAssignmentId)) {
      const ins = await sbRest(cfg, 'POST', 'homework_submissions', record, 'return=representation');
      if (ins.ok) {
        saved = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_submissions insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Topshiriq bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
    }
    if (!saved) {
      const store = readLocalStore();
      store.submissions.unshift(record);
      writeLocalStore(store);
    }

    // Notify assignment owner teacher that a student submitted homework
    void (async () => {
      try {
        let targetTeacherId = '';
        let assignTitle = 'Uyga vazifa';
        let assignGroupId = '';
        if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(targetAssignmentId)) {
          const aRes = await sbRest(
            cfg,
            'GET',
            `homework_assignments?id=eq.${encodeURIComponent(targetAssignmentId)}&select=teacher_id,title,group_id&limit=1`
          );
          if (aRes.ok && Array.isArray(aRes.data) && aRes.data[0]) {
            targetTeacherId = String(aRes.data[0].teacher_id || '');
            assignTitle = String(aRes.data[0].title || assignTitle);
            assignGroupId = String(aRes.data[0].group_id || '');
          }
        }
        if (targetTeacherId) {
          const submitterName = String(user.name || user.fullName || "O'quvchi");
          await emitTeacherNotification({
            teacherId: targetTeacherId,
            groupId: assignGroupId || undefined,
            type: 'homework_submitted',
            categoryTag: 'Uyga vazifa',
            title: `${submitterName} uyga vazifani topshirdi`,
            body: `"${assignTitle}" topshirig‘i bo‘yicha yangi javob kelib tushdi. AI tekshiruvga yuborishingiz mumkin.`,
            actionUrl: '/app/homework',
          });
        }
      } catch {
        // non-fatal notification
      }
    })();

    res.status(201).json({ ok: true, submission: record });
  });

  app.post('/api/homework/submissions/:id/ai-review', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const submissionId = String(req.params.id || '').trim();
    if (!submissionId) {
      res.status(400).json({ ok: false, error: 'Topshiriq identifikatori kerak' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let submission: any = null;
    let assignment: any = null;

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(submissionId)) {
      const subRes = await sbRest(
        cfg,
        'GET',
        `homework_submissions?id=eq.${encodeURIComponent(submissionId)}&limit=1`
      );
      if (subRes.ok && Array.isArray(subRes.data) && subRes.data[0]) {
        submission = subRes.data[0];
        const aRes = await sbRest(
          cfg,
          'GET',
          `homework_assignments?id=eq.${encodeURIComponent(submission.assignment_id)}&teacher_id=eq.${encodeURIComponent(teacherId)}&limit=1`
        );
        if (aRes.ok && Array.isArray(aRes.data) && aRes.data[0]) {
          assignment = aRes.data[0];
        } else {
          res.status(403).json({ ok: false, error: "Ushbu uyga vazifani tekshirish huquqi yo'q" });
          return;
        }
      }
    }

    if (!submission) {
      const store = readLocalStore();
      submission = store.submissions.find((s) => s.id === submissionId) || null;
      if (submission) {
        assignment = store.assignments.find(
          (a) => a.id === submission.assignment_id && a.teacher_id === teacherId
        ) || null;
        if (!assignment) {
          res.status(403).json({ ok: false, error: "Ushbu uyga vazifani tekshirish huquqi yo'q" });
          return;
        }
      }
    }

    // Allow inline review payload for direct grading if submission is passed in body while keeping ownership strict
    if (!submission && req.body?.answer_json) {
      submission = {
        id: submissionId,
        assignment_id: String(req.body.assignmentId || ''),
        answer_json: req.body.answer_json,
        audio_path: String(req.body.audio_path || ''),
      };
      assignment = {
        title: String(req.body.title || 'Uyga vazifa'),
        type: String(req.body.type || 'exercise'),
        content_json: req.body.content_json || {},
      };
    }

    if (!submission) {
      res.status(404).json({ ok: false, error: 'Topshiriq topilmadi' });
      return;
    }

    const answerObj = submission.answer_json || {};
    const studentText =
      typeof answerObj === 'string'
        ? answerObj
        : String(answerObj.text || answerObj.essay || answerObj.transcript || JSON.stringify(answerObj));
    const vocabAnswersText = String(answerObj.vocab_answers || answerObj.vocab || '');
    const targetVocab: string[] = Array.isArray(assignment?.content_json?.target_vocab)
      ? assignment.content_json.target_vocab
      : Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab
      : [];

    // 1) Deterministic, zero-hallucination evidence metrics
    const evidence = computeHomeworkEvidenceMetrics({
      targetVocab,
      submissionText: studentText,
      vocabAnswers: vocabAnswersText,
    });

    const hasAudio = Boolean(submission.audio_path || req.body?.audioDataUrl);
    const taskSlot = hasAudio ? 'omni_audio' : 'reasoning';

    const reviewPrompt = [
      `Vazifa: ${assignment?.title || 'Uyga vazifa'} (${assignment?.type || 'exercise'})`,
      `Talaba javobi:\n${studentText.slice(0, 3000)}`,
      targetVocab.length > 0
        ? `Maqsadli lug'at (${targetVocab.length} ta): ${targetVocab.join(', ')}\nTopilgan so'zlar (${evidence.matchedWords.length}): ${evidence.matchedWords.join(', ')}\nQolib ketgan so'zlar: ${evidence.missedWords.join(', ')}`
        : "Maqsadli lug'at ro'yxati belgilanmagan.",
      `So'zlar soni: ${evidence.wordCount}, gaplar soni: ${evidence.sentenceCount}`,
      '',
      'Return ONLY valid JSON with these exact keys (all text in literary Uzbek, zero emojis, zero hallucinated numbers):',
      '{',
      '  "score_pct": <integer 0-100 strictly grounded in actual errors/completeness>,',
      '  "weak_points": ["string"],',
      '  "mistakes_detail": [{"quote": "exact quote from student answer", "correction": "correct form", "explanation_uz": "short Uzbek explanation"}],',
      '  "teacher_recommendations": ["practical recommendation in Uzbek for next lesson"],',
      '  "evidence_summary": "concise factual Uzbek summary referencing exact quotes and counts"',
      '}',
    ].join('\n');

    const llmRes = await callNvidiaChat({
      task: taskSlot,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict, evidence-based IELTS & English grading assistant for BIS English School. Never invent mistakes that are not in the student submission. Reply strictly with valid JSON.',
        },
        { role: 'user', content: reviewPrompt },
      ],
      maxTokens: 1400,
      temperature: 0.1,
    });

    const parsedAi = llmRes?.text ? parseJsonSafely(llmRes.text) : null;

    // Grounded fallback calculation if LLM returns non-JSON or is offline
    const computedScore =
      parsedAi && Number.isFinite(Number(parsedAi.score_pct))
        ? Math.max(0, Math.min(100, Math.round(Number(parsedAi.score_pct))))
        : targetVocab.length > 0
        ? evidence.vocabMasteryPct
        : evidence.wordCount > 0
        ? Math.min(90, Math.max(40, Math.round(50 + Math.min(40, evidence.wordCount / 2))))
        : 0;

    const reviewRecord = {
      id: crypto.randomUUID(),
      submission_id: submission.id,
      vocab_mastery_pct: evidence.vocabMasteryPct,
      score_pct: computedScore,
      weak_points: Array.isArray(parsedAi?.weak_points)
        ? parsedAi.weak_points.slice(0, 8).map((s: any) => sanitizeUzbekAiReply(s))
        : evidence.missedWords.length > 0
        ? [`Lug'atdan qolib ketgan so'zlar: ${evidence.missedWords.slice(0, 6).join(', ')}`]
        : evidence.grammarSignals,
      mistakes_detail: Array.isArray(parsedAi?.mistakes_detail)
        ? parsedAi.mistakes_detail.slice(0, 10)
        : [],
      teacher_recommendations: Array.isArray(parsedAi?.teacher_recommendations)
        ? parsedAi.teacher_recommendations.slice(0, 6).map((s: any) => sanitizeUzbekAiReply(s))
        : [
            evidence.missedWords.length > 0
              ? `Keyingi darsda ${evidence.missedWords.slice(0, 4).join(', ')} so'zlarini kontekstda mashq qildiring.`
              : "Talabaning yozma javobidagi jumla tuzilishini keyingi darsda og'zaki mustahkamlang.",
          ],
      evidence_summary: sanitizeUzbekAiReply(
        parsedAi?.evidence_summary ||
          `Talaba ${evidence.wordCount} ta so'zdan iborat javob yozdi. Lug'at o'zlashtirish ko'rsatkichi: ${evidence.vocabMasteryPct}%.`
      ),
      created_at: getTashkentNow().iso,
    };

    let persisted = false;
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(submission.id)) {
      const ins = await sbRest(cfg, 'POST', 'homework_ai_reviews', reviewRecord, 'return=representation');
      if (ins.ok) {
        persisted = true;
        const patchRes = await sbRest(
          cfg,
          'PATCH',
          `homework_submissions?id=eq.${encodeURIComponent(submission.id)}`,
          { status: 'reviewed' },
          'return=minimal'
        );
        if (!patchRes.ok && !isMissingTableError(patchRes)) {
          console.error('[ragRoutes] homework_submissions status patch failed:', patchRes.status, patchRes.errText);
        }
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_ai_reviews insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Tekshiruv natijasi bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
    }

    if (!persisted) {
      const store = readLocalStore();
      store.reviews.unshift(reviewRecord);
      const subIdx = store.submissions.findIndex((s) => s.id === submission.id);
      if (subIdx >= 0) store.submissions[subIdx].status = 'reviewed';
      writeLocalStore(store);
    }

    res.json({
      ok: true,
      aiOffline: !parsedAi,
      matched_words: evidence.matchedWords,
      missed_words: evidence.missedWords,
      review: {
        ...reviewRecord,
        matched_words: evidence.matchedWords,
        missed_words: evidence.missedWords,
      },
    });
  });
}
