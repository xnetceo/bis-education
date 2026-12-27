/**
 * BIS Education — Book Page-Aware AI Side Panel Routes
 *
 * Endpoints:
 *   POST   /api/books/:bookId/page-ai          (live pageStart..pageEnd context + OCR fallback + 4 teacher modes)
 *   GET    /api/books/:bookId/page-ai/history  (per-book per-teacher persisted chat history)
 *   DELETE /api/books/:bookId/page-ai/history  (clear history for current teacher + book)
 *
 * Rules:
 * - STRICTLY NO GEMINI MODELS. Uses DeepInfra -> Groq -> OpenAI -> NVIDIA NIM chain.
 * - Scanned pages (<80 chars extracted text) automatically trigger HD page render + Vision OCR
 *   (nvidia/nemotron-3.5-parse / Vision) and cache the extracted text in DB + local store.
 * - ZERO stubs ("Contextually accurate form" etc.), ZERO <tool_call> leaks, ZERO [object Object].
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express, { type Express, type Request, type Response } from 'express';

const execFileAsync = promisify(execFile);
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import {
  buildGroundedExercisesFromPassages,
  extractKeyVocabularyFromChunks,
  sanitizeAndValidateQuestions,
  type ClassroomExerciseType,
  type ValidatedExerciseQuestion,
} from './ragEngine.ts';
import {
  callNvidiaChat,
  callNvidiaParseDocument,
  getNvidiaApiKey,
  getNvidiaBaseUrl,
  sanitizeUzbekAiReply,
} from './nvidiaClient.ts';
import {
  extractBookPagesText,
  renderBookPageBuffer,
  sanitizeBookIdSegment,
  type PdfRenderRouteDeps,
} from './pdfRenderService.ts';
import { hasServerDatabaseWriteAccess, sbRest } from './supabaseFallbackHelpers.ts';

export type BookPageAiMode = 'explain' | 'quiz' | 'warmup_5min' | 'vocab_list' | 'chat';
export type BookPageAiDifficulty = 'easy' | 'medium' | 'hard';

export interface BookPageAiProviderChoice {
  provider: 'deepinfra' | 'groq' | 'openai' | 'nvidia';
  baseUrl: string;
  apiKey: string;
  models: string[];
}

export interface BookPageContextResult {
  pages: Array<{ page: number; text: string; source: 'db' | 'pdf_text' | 'ocr' | 'client_hint' }>;
  combinedText: string;
  ocrPagesUsed: number[];
}

export interface BookPageChatHistoryItem {
  id: string;
  role: 'user' | 'assistant';
  mode: BookPageAiMode;
  pageStart: number;
  pageEnd: number;
  content: string;
  presentationContent?: string;
  presentationTitle?: string;
  questions?: ValidatedExerciseQuestion[];
  vocabTable?: Array<{ word: string; translationUz: string; example: string; page: number }>;
  difficulty?: BookPageAiDifficulty;
  ocrUsed?: boolean;
  createdAt: string;
}

const LOCAL_OCR_CACHE_FILE = path.resolve(process.cwd(), '.bis-book-page-ocr-cache.json');
const LOCAL_HISTORY_FILE = path.resolve(process.cwd(), '.bis-book-page-chat-history.json');
const LOCAL_RAG_FALLBACK_FILE = path.resolve(process.cwd(), '.bis-rag-fallback-store.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIN_TEXT_LEN_BEFORE_OCR = 80;

// ============================================================================
// Pure Testable Helpers (Non-Gemini Provider Chain + Sanitizer + Mode Logic)
// ============================================================================

export function normalizeBookPageMode(raw: unknown): BookPageAiMode {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'explain' || s === 'tushuntir' || s === 'rule') return 'explain';
  if (s === 'quiz' || s === 'test' || s === 'homework' || s === 'exercises') return 'quiz';
  if (s === 'warmup_5min' || s === 'warmup' || s === '5min' || s === 'sinf_mashqi') return 'warmup_5min';
  if (s === 'vocab_list' || s === 'vocab' || s === 'vocabulary' || s === 'sozlar') return 'vocab_list';
  return 'chat';
}

export function normalizeDifficultyTier(raw: unknown): BookPageAiDifficulty {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'easy' || s === 'oson' || s === 'standard') return 'easy';
  if (s === 'hard' || s === 'qiyin' || s === 'ielts_hard') return 'hard';
  return 'medium';
}

/**
 * Resolves the ordered list of non-Gemini LLM providers available via server env vars.
 * STRICTLY excludes Google Gemini models per architectural contract.
 */
export function resolveNonGeminiProviderChain(
  env: NodeJS.ProcessEnv = process.env
): BookPageAiProviderChoice[] {
  const chain: BookPageAiProviderChoice[] = [];
  const deepinfraKey = String(env.DEEPINFRA_API_KEY || '').trim();
  const groqKey = String(env.GROQ_API_KEY || '').trim();
  const openaiKey = String(env.OPENAI_API_KEY || '').trim();
  const nvidiaKey = String(env.NVIDIA_API_KEY || '').trim() || getNvidiaApiKey();

  if (deepinfraKey) {
    chain.push({
      provider: 'deepinfra',
      baseUrl: 'https://api.deepinfra.com/v1/openai',
      apiKey: deepinfraKey,
      models: ['deepseek-ai/DeepSeek-V4.1-Flash', 'deepseek-ai/DeepSeek-V3'],
    });
  }
  if (groqKey) {
    chain.push({
      provider: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      models: ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    });
  }
  if (openaiKey) {
    chain.push({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: openaiKey,
      models: [String(process.env.OPENAI_MODEL || 'gpt-4o-mini').trim(), 'gpt-4o'],
    });
  }
  if (nvidiaKey) {
    chain.push({
      provider: 'nvidia',
      baseUrl: getNvidiaBaseUrl(),
      apiKey: nvidiaKey,
      models: ['qwen/qwen4-35b-a3b', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'],
    });
  }
  return chain;
}

export function cleanBookAiDisplayText(raw: unknown): string {
  const base = sanitizeUzbekAiReply(String(raw ?? ''));
  return base
    .replace(/\[object\s+Object\]/gi, '')
    .replace(/<\/?tool_call[^>]*>/gi, '')
    .replace(/<function=[^>]+>[\s\S]*?<\/function>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseJsonSafely(raw: string): any {
  const text = String(raw || '').trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

// ============================================================================
// Local Caches (OCR Text + Per-Book Teacher Chat History)
// ============================================================================

function readJsonFile<T>(filePath: string, fallback: T): T {
  return readLocalJsonStore<T>(filePath, fallback);
}

function writeJsonFile(filePath: string, data: unknown): void {
  writeLocalJsonStoreAtomic(filePath, data);
}

function getLocalOcrText(bookId: string, page: number): string {
  const store = readJsonFile<Record<string, string>>(LOCAL_OCR_CACHE_FILE, {});
  return String(store[`${bookId}:${page}`] || '').trim();
}

function saveLocalOcrText(bookId: string, page: number, text: string): void {
  if (!text || text.trim().length < 20) return;
  const store = readJsonFile<Record<string, string>>(LOCAL_OCR_CACHE_FILE, {});
  store[`${bookId}:${page}`] = text.trim().slice(0, 6000);
  // Keep cache bounded to 600 pages
  const keys = Object.keys(store);
  if (keys.length > 600) {
    for (const k of keys.slice(0, keys.length - 600)) {
      delete store[k];
    }
  }
  writeJsonFile(LOCAL_OCR_CACHE_FILE, store);
}

function getHistoryBucketKey(teacherId: string, bookId: string): string {
  return `${String(teacherId || 'teacher').slice(0, 64)}::${sanitizeBookIdSegment(bookId) || 'book'}`;
}

export function loadBookPageChatHistory(teacherId: string, bookId: string): BookPageChatHistoryItem[] {
  const store = readJsonFile<Record<string, BookPageChatHistoryItem[]>>(LOCAL_HISTORY_FILE, {});
  const key = getHistoryBucketKey(teacherId, bookId);
  return Array.isArray(store[key]) ? store[key] : [];
}

export function appendBookPageChatHistory(
  teacherId: string,
  bookId: string,
  items: BookPageChatHistoryItem[]
): BookPageChatHistoryItem[] {
  const store = readJsonFile<Record<string, BookPageChatHistoryItem[]>>(LOCAL_HISTORY_FILE, {});
  const key = getHistoryBucketKey(teacherId, bookId);
  const existing = Array.isArray(store[key]) ? store[key] : [];
  const merged = [...existing, ...items].slice(-40);
  store[key] = merged;
  writeJsonFile(LOCAL_HISTORY_FILE, store);
  return merged;
}

export function clearBookPageChatHistory(teacherId: string, bookId: string): void {
  const store = readJsonFile<Record<string, BookPageChatHistoryItem[]>>(LOCAL_HISTORY_FILE, {});
  const key = getHistoryBucketKey(teacherId, bookId);
  delete store[key];
  writeJsonFile(LOCAL_HISTORY_FILE, store);
}

// ============================================================================
// Vision / OCR Extraction for Scanned Pages (Round-Up, etc.)
// ============================================================================

async function runVisionOcrOnPageBuffer(params: {
  imageBuffer: Buffer;
  mimeType: string;
  bookTitle: string;
  pageNum: number;
}): Promise<string> {
  // 1) Offline fast Tesseract OCR (0 API errors, 0 latency spikes, 0 cost)
  const tmpFile = path.join('/tmp', `bis_page_ocr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.png`);
  try {
    fs.writeFileSync(tmpFile, params.imageBuffer);
    const isRus = /golit|rus|sbornik/i.test(params.bookTitle);
    const { stdout } = await execFileAsync(
      'tesseract',
      [tmpFile, 'stdout', '-l', isRus ? 'eng+rus' : 'eng', '--psm', '6'],
      { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const txt = String(stdout || '').replace(/\r/g, '').trim();
    if (txt.length >= 40) return txt;
  } catch {
    // fallback to Vision LLM below
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  }

  // 2) NVIDIA Vision model (`nvidia/nemotron-3.5-super-vl-120b-a12b` — verified in live catalog)
  if (getNvidiaApiKey()) {
    try {
      const dataUrl = `data:${params.mimeType};base64,${params.imageBuffer.toString('base64')}`;
      const resp = await fetch(`${getNvidiaBaseUrl()}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getNvidiaApiKey()}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model: String(process.env.NVIDIA_VISION_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b').trim(),
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Transcribe ALL visible English text, headings, grammar tables, word examples, and exercises accurately from page ${params.pageNum} of "${params.bookTitle}". Preserve examples verbatim.`,
                },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 2400,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (resp.ok) {
        const json: any = await resp.json().catch(() => ({}));
        const content = json?.choices?.[0]?.message?.content;
        const txt = Array.isArray(content)
          ? content.map((p: any) => p?.text || '').join('\n')
          : String(content || '');
        if (txt.trim().length >= 30) return txt.trim();
      }
    } catch {
      // continue to OpenAI fallback
    }
  }

  // 2) OpenAI Vision fallback (NO Gemini!)
  const openaiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (openaiKey) {
    try {
      const dataUrl = `data:${params.mimeType};base64,${params.imageBuffer.toString('base64')}`;
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: String(process.env.OPENAI_VISION_MODEL || 'gpt-4o-mini').trim(),
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Extract all English text, grammar rules, examples, vocabulary, and exercises verbatim from page ${params.pageNum} of "${params.bookTitle}".`,
                },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 2400,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (resp.ok) {
        const json: any = await resp.json().catch(() => ({}));
        const txt = String(json?.choices?.[0]?.message?.content || '').trim();
        if (txt.length >= 30) return txt;
      }
    } catch {
      // non-fatal
    }
  }

  return '';
}

async function cacheOcrPageInSupabase(params: {
  cfg: { url: string; serviceKey: string };
  bookId: string;
  teacherId: string;
  pageNum: number;
  text: string;
}): Promise<void> {
  const canWriteDb =
    hasServerDatabaseWriteAccess() || Boolean(params.cfg.url && params.cfg.serviceKey);
  if (!canWriteDb || !UUID_RE.test(params.bookId)) return;
  try {
    await sbRest(
      'POST',
      'library_chunks',
      [
        {
          id: crypto.randomUUID(),
          book_id: params.bookId,
          teacher_id: UUID_RE.test(params.teacherId) ? params.teacherId : null,
          unit_number: 1,
          page_number: params.pageNum,
          content: params.text.slice(0, 6000),
          metadata: { source: 'vision_ocr_page_ai', cached_at: new Date().toISOString() },
        },
      ],
      'return=minimal'
    );
  } catch {
    // non-fatal; local OCR cache still persists it
  }
}

/**
 * Loads exact page text for [pageStart..pageEnd]:
 *   1. DB `library_chunks` + local OCR / RAG caches
 *   2. Direct PDF text extraction (`PyMuPDF` / `PDFium` / `gs txtwrite`) + client hint
 *   3. Automatic Vision OCR on rendered HD page image whenever a page has < 80 chars
 */
export async function resolveBookPagesContext(params: {
  bookId: string;
  bookTitle: string;
  teacherId: string;
  pageStart: number;
  pageEnd: number;
  storagePathHint?: string;
  pageTextHint?: string;
  deps: PdfRenderRouteDeps;
}): Promise<BookPageContextResult> {
  const safeStart = Math.max(1, Math.floor(params.pageStart));
  const safeEnd = Math.min(safeStart + 5, Math.max(safeStart, Math.floor(params.pageEnd)));
  const safeBookId = sanitizeBookIdSegment(params.bookId);
  const cfg = params.deps.resolveSupabaseConfig();

  const pageMap = new Map<
    number,
    { text: string; source: 'db' | 'pdf_text' | 'ocr' | 'client_hint' }
  >();

  // 1) Database library_chunks (Supabase REST or direct PostgreSQL) for exact page range
  const canReadDb = hasServerDatabaseWriteAccess() || Boolean(cfg.url && cfg.serviceKey);
  if (canReadDb && safeBookId) {
    try {
      const endpoint = `library_chunks?book_id=eq.${encodeURIComponent(
        safeBookId
      )}&page_number=gte.${safeStart}&page_number=lte.${safeEnd}&select=page_number,content&order=page_number.asc&limit=20`;
      const res = await sbRest<any[]>('GET', endpoint);
      if (res.ok && Array.isArray(res.data)) {
        for (const row of res.data) {
          const p = Math.max(1, Number(row?.page_number) || safeStart);
          const content = String(row?.content || '').trim();
          if (!content) continue;
          const prev = pageMap.get(p);
          pageMap.set(p, {
            text: prev ? `${prev.text}\n${content}` : content,
            source: 'db',
          });
        }
      }
    } catch {
      // non-fatal
    }
  }

  // 2) Local RAG fallback store + local OCR cache
  const localRag = readJsonFile<{ chunks?: any[] }>(LOCAL_RAG_FALLBACK_FILE, {});
  for (const ch of Array.isArray(localRag?.chunks) ? localRag.chunks : []) {
    const p = Math.max(1, Number(ch?.page_number) || 0);
    if (String(ch?.book_id || '') === safeBookId && p >= safeStart && p <= safeEnd) {
      const content = String(ch?.content || '').trim();
      if (content && (pageMap.get(p)?.text.length || 0) < MIN_TEXT_LEN_BEFORE_OCR) {
        pageMap.set(p, { text: content, source: 'db' });
      }
    }
  }

  for (let p = safeStart; p <= safeEnd; p++) {
    if ((pageMap.get(p)?.text.length || 0) < MIN_TEXT_LEN_BEFORE_OCR) {
      const cachedOcr = getLocalOcrText(safeBookId, p);
      if (cachedOcr.length >= MIN_TEXT_LEN_BEFORE_OCR) {
        pageMap.set(p, { text: cachedOcr, source: 'ocr' });
      }
    }
  }

  // 3) Check if any page in range still needs PDF text extraction
  const missingPages: number[] = [];
  for (let p = safeStart; p <= safeEnd; p++) {
    if ((pageMap.get(p)?.text.length || 0) < MIN_TEXT_LEN_BEFORE_OCR) {
      missingPages.push(p);
    }
  }

  if (missingPages.length > 0 && safeBookId) {
    const extracted = await extractBookPagesText({
      bookId: safeBookId,
      pageStart: safeStart,
      pageEnd: safeEnd,
      storagePathHint: params.storagePathHint,
      deps: params.deps,
    });
    if (extracted.ok) {
      for (const item of extracted.pages) {
        if (item.text.length > (pageMap.get(item.page)?.text.length || 0)) {
          pageMap.set(item.page, { text: item.text, source: 'pdf_text' });
        }
      }
    }
  }

  // 4) Incorporate live client PDF.js extracted text hint if provided
  const hint = String(params.pageTextHint || '').trim();
  if (hint.length >= MIN_TEXT_LEN_BEFORE_OCR) {
    const existingStart = pageMap.get(safeStart)?.text || '';
    if (existingStart.length < MIN_TEXT_LEN_BEFORE_OCR) {
      pageMap.set(safeStart, { text: hint.slice(0, 4000), source: 'client_hint' });
    }
  }

  // 5) Automatic Vision OCR for scanned image pages (< 80 chars extracted text)
  const ocrPagesUsed: number[] = [];
  for (let p = safeStart; p <= safeEnd; p++) {
    const curLen = pageMap.get(p)?.text.length || 0;
    if (curLen < MIN_TEXT_LEN_BEFORE_OCR && safeBookId) {
      const rendered = await renderBookPageBuffer({
        bookId: safeBookId,
        pageNum: p,
        dpi: 200,
        enhance: false,
        storagePathHint: params.storagePathHint,
        deps: params.deps,
      });
      if (rendered.ok && rendered.buffer) {
        const ocrText = await runVisionOcrOnPageBuffer({
          imageBuffer: rendered.buffer,
          mimeType: rendered.mimeType || 'image/png',
          bookTitle: params.bookTitle,
          pageNum: p,
        });
        if (ocrText.length >= 30) {
          pageMap.set(p, { text: ocrText, source: 'ocr' });
          ocrPagesUsed.push(p);
          saveLocalOcrText(safeBookId, p, ocrText);
          void cacheOcrPageInSupabase({
            cfg,
            bookId: safeBookId,
            teacherId: params.teacherId,
            pageNum: p,
            text: ocrText,
          });
        }
      }
    }
  }

  const pages: BookPageContextResult['pages'] = [];
  for (let p = safeStart; p <= safeEnd; p++) {
    const entry = pageMap.get(p);
    if (entry && entry.text.trim()) {
      pages.push({ page: p, text: entry.text.trim(), source: entry.source });
    }
  }

  const combinedText = pages
    .map((item) => `[${item.page}-bet]\n${item.text.slice(0, 2600)}`)
    .join('\n\n')
    .slice(0, 9000);

  return { pages, combinedText, ocrPagesUsed };
}

// ============================================================================
// Non-Gemini Multi-Provider LLM Caller (DeepInfra -> Groq -> OpenAI -> NVIDIA)
// ============================================================================

async function callNonGeminiChatCompletion(params: {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
}): Promise<{ text: string; provider: string } | null> {
  // 1) Primary: verified live router (`callNvidiaChat`: Groq qwen3.8-27b + NVIDIA live catalog)
  try {
    const primaryRes = await callNvidiaChat({
      task: params.jsonMode ? 'reasoning' : 'chat',
      messages: params.messages,
      maxTokens: Math.max(800, params.maxTokens ?? 1800),
      temperature: params.temperature ?? 0.25,
    });
    if (primaryRes?.text && primaryRes.text.trim().length > 0) {
      return { text: primaryRes.text.trim(), provider: primaryRes.providerUsed || 'router' };
    }
  } catch {
    // fallback to explicit provider chain below
  }

  // 2) Secondary: explicit live provider chain (no dead/EOL models)
  const providers = resolveNonGeminiProviderChain();

  for (const prov of providers) {
    for (const model of prov.models) {
      try {
        const isReasoning = /gpt-oss|reasoning/i.test(model);
        const payload: Record<string, any> = {
          model,
          messages: params.messages,
          max_tokens: isReasoning ? Math.max(1800, params.maxTokens ?? 1800) : (params.maxTokens ?? 1800),
          temperature: params.temperature ?? 0.25,
          stream: false,
        };
        if (params.jsonMode && prov.provider !== 'nvidia' && !isReasoning) {
          payload.response_format = { type: 'json_object' };
        }

        const resp = await fetch(`${prov.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${prov.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(25_000),
        });

        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) break;
          continue;
        }

        const data: any = await resp.json().catch(() => ({}));
        const rawContent = data?.choices?.[0]?.message?.content;
        const text = Array.isArray(rawContent)
          ? rawContent.map((p: any) => p?.text || '').join('')
          : String(rawContent || '');
        if (text.trim().length > 0) {
          return { text: text.trim(), provider: `${prov.provider}:${model}` };
        }
      } catch {
        // try next model / provider
      }
    }
  }

  return null;
}

// ============================================================================
// Grounded Deterministic Fallback Builders (Zero Stubs!)
// ============================================================================

function buildDeterministicPageFallback(params: {
  mode: BookPageAiMode;
  bookTitle: string;
  pageStart: number;
  pageEnd: number;
  difficulty: BookPageAiDifficulty;
  pageContext: BookPageContextResult;
  prompt: string;
}): {
  reply: string;
  presentationTitle: string;
  presentationContent: string;
  questions: ValidatedExerciseQuestion[];
  vocabTable: Array<{ word: string; translationUz: string; example: string; page: number }>;
} {
  const rangeLabel =
    params.pageStart === params.pageEnd
      ? `${params.pageStart}-bet`
      : `${params.pageStart}–${params.pageEnd}-betlar`;

  const chunks = params.pageContext.pages.map((p) => ({
    content: p.text,
    page_number: p.page,
  }));

  const sentences: Array<{ text: string; page: number }> = [];
  for (const p of params.pageContext.pages) {
    const parts = p.text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 18 && s.length <= 220);
    for (const s of parts) sentences.push({ text: s, page: p.page });
  }

  const vocabItems = extractKeyVocabularyFromChunks(chunks, 12);

  if (params.mode === 'quiz') {
    const allowed: ClassroomExerciseType[] = ['mcq', 'fill_blank', 'word_bank', 'error_correction'];
    const questions =
      chunks.length > 0
        ? buildGroundedExercisesFromPassages({
            chunks,
            bookTitle: params.bookTitle,
            allowedTypes: allowed,
            count: params.difficulty === 'hard' ? 8 : 6,
            pageStart: params.pageStart,
            pageEnd: params.pageEnd,
          })
        : [];

    const reply =
      questions.length > 0
        ? `${params.bookTitle} (${rangeLabel}) matni asosida ${questions.length} ta mashq tayyorlandi. Har bir savolning to‘g‘ri javobi va izohi quyida berilgan.`
        : `${params.bookTitle} (${rangeLabel}) sahifasidan matn ajratilmadi. Skaner sahifa bo‘lsa, AI OCR kaliti ulangandan so‘ng aniq so‘zlar asosida test avtomatik tuziladi.`;

    const presentationContent =
      questions.length > 0
        ? [
            `# ${params.bookTitle} (${rangeLabel}) — Sinf testi`,
            '',
            ...questions.map(
              (q, i) =>
                `### ${i + 1}. ${q.prompt}\n` +
                (q.options?.length ? q.options.map((o, oi) => `- ${String.fromCharCode(65 + oi)}) ${o}`).join('\n') + '\n' : '') +
                (q.word_bank?.length ? `So'z banki: ${q.word_bank.join(' · ')}\n` : '')
            ),
          ].join('\n')
        : reply;

    return {
      reply,
      presentationTitle: `${params.bookTitle} — ${rangeLabel} testi`,
      presentationContent,
      questions,
      vocabTable: [],
    };
  }

  if (params.mode === 'vocab_list') {
    const vocabTable = vocabItems.slice(0, 10).map((v) => {
      const matchSent = sentences.find((s) =>
        s.text.toLowerCase().includes(v.word.toLowerCase())
      );
      return {
        word: v.word,
        translationUz: "Tarjima xizmati band — qayta urinib ko'ring",
        example: matchSent?.text || '',
        page: v.source_page || params.pageStart,
      };
    });

    const mdTable =
      vocabTable.length > 0
        ? [
            `### ${params.bookTitle} (${rangeLabel}) — Asosiy so‘zlar`,
            '',
            '| Inglizcha so‘z | Izoh | Kitobdagi misol | Bet |',
            '| --- | --- | --- | --- |',
            ...vocabTable.map(
              (v) => `| **${v.word}** | ${v.translationUz} | ${v.example.replace(/\|/g, '/')} | ${v.page} |`
            ),
          ].join('\n')
        : `${rangeLabel} sahifasida matnli so‘z qatlami topilmadi.`;

    return {
      reply: mdTable,
      presentationTitle: `${params.bookTitle} — ${rangeLabel} so‘zlar ro‘yxati`,
      presentationContent: mdTable,
      questions: [],
      vocabTable,
    };
  }

  if (params.mode === 'warmup_5min') {
    const items = sentences.slice(0, 5);
    const md =
      items.length > 0
        ? [
            `### 5 daqiqalik sinf mashqi (${params.bookTitle}, ${rangeLabel})`,
            '',
            'Doskada o‘quvchilar bilan navbat bilan og‘zaki bajaring:',
            '',
            ...items.map((s, idx) => `${idx + 1}. "${s.text}" — ushbu gapdagi asosiy qoida va kalit so‘zni ayting (${s.page}-bet).`),
          ].join('\n')
        : `${rangeLabel} sahifasi bo‘yicha 5 daqiqalik og‘zaki mashq uchun avval sahifa matni aniqlanishi kerak.`;

    return {
      reply: md,
      presentationTitle: `5 daqiqalik sinf mashqi — ${rangeLabel}`,
      presentationContent: md,
      questions: [],
      vocabTable: [],
    };
  }

  // explain or chat
  const keyLines = sentences.slice(0, 4);
  const md =
    keyLines.length > 0
      ? [
          `### ${params.bookTitle} — ${rangeLabel} qisqa tahlili`,
          '',
          '| Qism | Sahifadagi asosiy misol | Bet |',
          '| --- | --- | --- |',
          ...keyLines.map((s, idx) => `| ${idx + 1}-misol | ${s.text.replace(/\|/g, '/')} | ${s.page} |`),
          '',
          vocabItems.length > 0
            ? `**Asosiy tayanch so‘zlar:** ${vocabItems
                .slice(0, 8)
                .map((v) => v.word)
                .join(', ')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : `${params.bookTitle} (${rangeLabel}) sahifasi tasvir shaklida ekan. Skaner matnini avtomatik o‘qish uchun AI xizmati kaliti faol bo‘lishi kerak.`;

  return {
    reply: md,
    presentationTitle: `${params.bookTitle} — ${rangeLabel} tushuntirish`,
    presentationContent: md,
    questions: [],
    vocabTable: [],
  };
}

// ============================================================================
// Express Route Registration
// ============================================================================

export function registerBookPageAiRoutes(app: Express, deps: PdfRenderRouteDeps): void {
  const jsonLimit = express.json({ limit: '2mb' });

  // GET /api/books/:bookId/page-ai/history — persisted chat history for current teacher + book
  app.get('/api/books/:bookId/page-ai/history', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = sanitizeBookIdSegment(req.params.bookId);
    const teacherId = String(user.uuid || user.user_id || user.id || 'teacher');
    const history = loadBookPageChatHistory(teacherId, bookId);
    res.json({ ok: true, messages: history });
  });

  // DELETE /api/books/:bookId/page-ai/history
  app.delete('/api/books/:bookId/page-ai/history', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = sanitizeBookIdSegment(req.params.bookId);
    const teacherId = String(user.uuid || user.user_id || user.id || 'teacher');
    clearBookPageChatHistory(teacherId, bookId);
    res.json({ ok: true });
  });

  // POST /api/books/:bookId/page-ai
  app.post('/api/books/:bookId/page-ai', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const bookId = sanitizeBookIdSegment(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob identifikatori noto‘g‘ri' });
      return;
    }

    const teacherId = String(user.uuid || user.user_id || user.id || 'teacher');
    const body = req.body || {};
    const pageStart = Math.max(1, Math.floor(Number(body.pageStart) || 1));
    const pageEnd = Math.min(pageStart + 5, Math.max(pageStart, Math.floor(Number(body.pageEnd) || pageStart)));
    let mode = normalizeBookPageMode(body.mode);
    const difficulty = normalizeDifficultyTier(body.difficulty);
    const bookTitle = String(body.bookTitle || 'Darslik').trim().slice(0, 140) || 'Darslik';
    const groupId = String(body.groupId || '').trim();
    const storagePathHint = String(body.storagePath || '').trim();
    const pageTextHint = String(body.pageTextHint || '').trim();
    const userPrompt = String(body.prompt || '').trim().slice(0, 1200);
    // Auto-route natural Uzbek prompts inside chat mode into exact structured modes
    if (mode === 'chat' && userPrompt) {
      if (/\b(so['’`ʻ]?z\w*|lug['’`ʻ]?at\w*|tarjim\w*|yonma[- ]?yon|en[- ]?uz|uz[- ]?en|vocab\w*)\b/i.test(userPrompt)) {
        mode = 'vocab_list';
      } else if (/\b(test\s*tuz\w*|savol\s*tuz\w*|mashq\s*tuz\w*|quiz|nazorat\s*ish\w*|uyga\s*vazifa\s*tuz\w*)\b/i.test(userPrompt)) {
        mode = 'quiz';
      }
    }
    const questionCount = Math.max(4, Math.min(12, Math.floor(Number(body.questionCount) || 6)));
    const rawUnitCtx = body.unitContext && typeof body.unitContext === 'object' ? body.unitContext : null;
    const unitContextLines: string[] = [];
    if (rawUnitCtx) {
      if (rawUnitCtx.unitTitle) {
        unitContextLines.push(`Ochiq Unit / Bo‘lim: ${String(rawUnitCtx.unitTitle).slice(0, 200)}`);
      }
      if (rawUnitCtx.printedPageStart) {
        const pEnd = rawUnitCtx.printedPageEnd || rawUnitCtx.printedPageStart;
        unitContextLines.push(`Bosma bet oralig‘i: ${rawUnitCtx.printedPageStart}–${pEnd}-betlar`);
      }
      if (rawUnitCtx.wbPageStart) {
        const wbEnd = rawUnitCtx.wbPageEnd || rawUnitCtx.wbPageStart;
        unitContextLines.push(`Bog‘langan Workbook (WB): ${rawUnitCtx.wbPageStart}–${wbEnd}-betlar`);
      }
      if (rawUnitCtx.homeworkText) {
        unitContextLines.push(`Uyga vazifa tavsiyasi: ${String(rawUnitCtx.homeworkText).slice(0, 280)}`);
      }
      if (Array.isArray(rawUnitCtx.subUnits) && rawUnitCtx.subUnits.length > 0) {
        const subStr = rawUnitCtx.subUnits
          .slice(0, 8)
          .map((su: any) => `${su.code || ''}: ${su.title || ''} (${su.pageStart || ''}–${su.pageEnd || ''})`)
          .join(' | ');
        unitContextLines.push(`Kichik bo‘limlar: ${subStr}`);
      }
    }
    const unitContextBlock = unitContextLines.length > 0 ? unitContextLines.join('\n') : '';

    const rangeLabel = pageStart === pageEnd ? `${pageStart}-bet` : `${pageStart}–${pageEnd}-betlar`;

    // 1) Resolve exact page text (DB -> PyMuPDF/PDFium/GS -> Client hint -> Vision OCR)
    const pageContext = await resolveBookPagesContext({
      bookId,
      bookTitle,
      teacherId,
      pageStart,
      pageEnd,
      storagePathHint,
      pageTextHint,
      deps,
    });

    const difficultyUz =
      difficulty === 'easy'
        ? 'Oson (A1–A2 asosiy daraja)'
        : difficulty === 'hard'
          ? 'Qiyin (B2–C1 chuqur tahlil)'
          : "O'rtacha (B1 amaliy daraja)";

    const priorHistory = loadBookPageChatHistory(teacherId, bookId)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 500),
      }));

    let replyText = '';
    let presentationTitle = `${bookTitle} — ${rangeLabel}`;
    let presentationContent = '';
    let validatedQuestions: ValidatedExerciseQuestion[] = [];
    let vocabTable: Array<{ word: string; translationUz: string; example: string; page: number }> = [];

    if (mode === 'quiz') {
      const allowedTypes: ClassroomExerciseType[] = [
        'fill_blank',
        'mcq',
        'word_bank',
        'error_correction',
      ];
      const sysPrompt = [
        'You are a senior English methodologist at BIS English School.',
        'Generate genuine, classroom-ready exercises STRICTLY grounded in the exact words, rules, and examples from the provided textbook page excerpt.',
        'Return ONLY valid JSON with no markdown fences and no extra commentary.',
        'STRICT ZERO-STUB POLICY: NEVER output generic placeholders like "Contextually accurate form", "Incorrect tense form", "Unrelated lexical choice", "Option A", or "[object Object]".',
        'ZERO emojis. ZERO raw <tool_call> tags. Write explanations in natural literary Uzbek (Latin script).',
        'Use a balanced mix of types: "fill_blank", "mcq", "word_bank", "error_correction".',
        'JSON schema:',
        '{',
        '  "title": "Short Uzbek title referencing the exact topic on the page",',
        '  "summary_uz": "1-2 sentence Uzbek overview for the teacher",',
        '  "questions": [',
        '    {"id":"q1","type":"mcq","prompt":"...","options":["...","...","...","..."],"correct_answer":"exact option text","explanation_uz":"...","source_page":6},',
        '    {"id":"q2","type":"fill_blank","prompt":"Sentence with ___","correct_answer":"...","explanation_uz":"...","source_page":6},',
        '    {"id":"q3","type":"word_bank","prompt":"Sentence with ___","word_bank":["w1","w2","w3","w4"],"correct_answer":"w1","explanation_uz":"...","source_page":6},',
        '    {"id":"q4","type":"error_correction","prompt":"Find and correct the mistake","erroneous_sentence":"...","correct_answer":"...","explanation_uz":"...","source_page":6}',
        '  ]',
        '}',
      ].join('\n');

      const usrPrompt = [
        `Kitob: ${bookTitle}`,
        `Ochiq sahifa: ${rangeLabel}`,
        unitContextBlock,
        `Qiyinlik darajasi: ${difficultyUz}`,
        `Savollar soni: ${questionCount}`,
        userPrompt ? `Ustoz qo'shimcha talabi: ${userPrompt}` : '',
        '',
        'SAHIFA MATNI (FAQAT SHU YERDAGI REAL SO‘Z VA QOIDALARDAN FOYDALAN):',
        pageContext.combinedText ||
          `Sahifa matni bo'sh (${bookTitle}, ${rangeLabel}). Mavzu nomiga mos real ingliz tili mashqlarini tuzing.`,
      ]
        .filter(Boolean)
        .join('\n');

      const llmRes = await callNonGeminiChatCompletion({
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: usrPrompt },
        ],
        maxTokens: 2600,
        temperature: 0.2,
        jsonMode: true,
      });

      if (llmRes?.text) {
        const parsed = parseJsonSafely(llmRes.text);
        validatedQuestions = sanitizeAndValidateQuestions(parsed?.questions, {
          allowedTypes,
          defaultPage: pageStart,
          pageStart,
          pageEnd,
        });
        if (parsed?.title) presentationTitle = cleanBookAiDisplayText(parsed.title);
        if (parsed?.summary_uz) replyText = cleanBookAiDisplayText(parsed.summary_uz);
      }

      if (validatedQuestions.length === 0) {
        const fb = buildDeterministicPageFallback({
          mode,
          bookTitle,
          pageStart,
          pageEnd,
          difficulty,
          pageContext,
          prompt: userPrompt,
        });
        validatedQuestions = fb.questions;
        replyText = fb.reply;
        presentationTitle = fb.presentationTitle;
        presentationContent = fb.presentationContent;
      } else {
        replyText =
          replyText ||
          `${bookTitle} (${rangeLabel}) asosida ${validatedQuestions.length} ta mashq tayyorlandi (${difficultyUz}).`;
        presentationContent = [
          `# ${presentationTitle}`,
          '',
          ...validatedQuestions.map(
            (q, i) =>
              `### ${i + 1}. ${q.prompt}\n` +
              (q.options?.length
                ? q.options.map((o, oi) => `- ${String.fromCharCode(65 + oi)}) ${o}`).join('\n') + '\n'
                : '') +
              (q.word_bank?.length ? `**So'z banki:** ${q.word_bank.join(' · ')}\n` : '') +
              (q.erroneous_sentence ? `**Xatoli gap:** ${q.erroneous_sentence}\n` : '')
          ),
        ].join('\n');
      }
    } else if (mode === 'vocab_list') {
      const sysPrompt = [
        'You are a senior English teacher at BIS English School.',
        'Extract the key English vocabulary words/phrases from the provided textbook page excerpt.',
        'Return ONLY valid JSON: {"summary_uz": "...", "items": [{"word":"...","translation_uz":"...","example":"...","page":6}]}.',
        'ZERO emojis, ZERO stubs, natural Uzbek translations.',
      ].join('\n');

      const usrPrompt = [
        `Kitob: ${bookTitle}, Sahifa: ${rangeLabel}`,
        unitContextBlock,
        userPrompt ? `Qo'shimcha talab: ${userPrompt}` : '',
        'SAHIFA MATNI:',
        pageContext.combinedText || `${bookTitle} (${rangeLabel})`,
      ]
        .filter(Boolean)
        .join('\n');

      const llmRes = await callNonGeminiChatCompletion({
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: usrPrompt },
        ],
        maxTokens: 1800,
        temperature: 0.2,
        jsonMode: true,
      });

      const parsed = llmRes?.text ? parseJsonSafely(llmRes.text) : null;
      if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
        vocabTable = parsed.items
          .map((it: any) => ({
            word: cleanBookAiDisplayText(it?.word || ''),
            translationUz: cleanBookAiDisplayText(it?.translation_uz || it?.translationUz || ''),
            example: cleanBookAiDisplayText(it?.example || ''),
            page: Math.max(1, Number(it?.page) || pageStart),
          }))
          .filter((it: any) => it.word.length > 0)
          .slice(0, 16);
      }

      if (vocabTable.length > 0) {
        presentationTitle = `${bookTitle} (${rangeLabel}) — So'zlar ro'yxati`;
        const tableMd = [
          `### ${presentationTitle}`,
          '',
          '| So‘z / Ibora | O‘zbekcha tarjima | Misol gap | Bet |',
          '| --- | --- | --- | --- |',
          ...vocabTable.map(
            (v) =>
              `| **${v.word}** | ${v.translationUz || '—'} | ${v.example.replace(/\|/g, '/')} | ${v.page} |`
          ),
        ].join('\n');
        replyText = cleanBookAiDisplayText(parsed?.summary_uz || '') || tableMd;
        presentationContent = tableMd;
      } else {
        const fb = buildDeterministicPageFallback({
          mode,
          bookTitle,
          pageStart,
          pageEnd,
          difficulty,
          pageContext,
          prompt: userPrompt,
        });
        replyText = fb.reply;
        presentationTitle = fb.presentationTitle;
        presentationContent = fb.presentationContent;
        vocabTable = fb.vocabTable;
      }
    } else {
      const modeInstructions: Record<'explain' | 'warmup_5min' | 'chat', string> = {
        explain:
          'Explain the grammar rule or main concept on this exact page in clear, natural literary Uzbek (Latin script). Include a clean Markdown rule table AND concrete real examples taken directly from the page text, plus 2 quick teacher tips for the board.',
        warmup_5min:
          'Create a crisp 5-minute oral classroom activity for the whiteboard based strictly on this page. Include 5 numbered quick oral prompts with exact expected answers in Uzbek/English.',
        chat:
          'Answer the teacher’s question concisely and practically in natural literary Uzbek, grounded strictly in the provided page excerpt. Cite exact page numbers like [6-bet].',
      };

      const sysPrompt = [
        'You are a sharp, human-like academic colleague inside BIS English School’s Classroom Book Reader.',
        'STRICT RULES:',
        '1. Natural literary Uzbek (Latin script). ZERO emojis. ZERO robotic openers ("Albatta!", "Ajoyib savol!").',
        '2. Ground every rule, word, and example strictly in the provided <OPEN_PAGE_EXCERPT>. Never invent fake content if text is provided.',
        '3. NEVER output <tool_call>, [object Object], model names, or database table names.',
        modeInstructions[mode],
      ].join('\n');

      const usrPrompt = [
        `Kitob: ${bookTitle}`,
        `Ochiq sahifa: ${rangeLabel}`,
        unitContextBlock,
        groupId ? `Guruh ID: ${groupId}` : '',
        '',
        '<OPEN_PAGE_EXCERPT>',
        pageContext.combinedText || "(Sahifadan matn topilmadi — ustozga skaner matni haqida qisqa va halol javob bering.)",
        '</OPEN_PAGE_EXCERPT>',
        '',
        userPrompt ||
          (mode === 'explain'
            ? `${rangeLabel} sahifasidagi asosiy qoida va mavzuni jadval hamda real misollar bilan tushuntirib ber.`
            : mode === 'warmup_5min'
              ? `${rangeLabel} sahifasi asosida doskada og'zaki ishlash uchun 5 daqiqalik tezkor sinf mashqi tuz.`
              : `${rangeLabel} sahifasi bo'yicha yordam ber.`),
      ]
        .filter(Boolean)
        .join('\n');

      const llmRes = await callNonGeminiChatCompletion({
        messages: [
          { role: 'system', content: sysPrompt },
          ...(mode === 'chat' ? priorHistory : []),
          { role: 'user', content: usrPrompt },
        ],
        maxTokens: 1800,
        temperature: 0.25,
      });

      if (llmRes?.text) {
        replyText = cleanBookAiDisplayText(llmRes.text);
        presentationTitle =
          mode === 'explain'
            ? `${bookTitle} (${rangeLabel}) — Qoida va misollar`
            : mode === 'warmup_5min'
              ? `${bookTitle} (${rangeLabel}) — 5 daqiqalik mashq`
              : `${bookTitle} (${rangeLabel})`;
        presentationContent = replyText;
      } else {
        const fb = buildDeterministicPageFallback({
          mode,
          bookTitle,
          pageStart,
          pageEnd,
          difficulty,
          pageContext,
          prompt: userPrompt,
        });
        replyText = fb.reply;
        presentationTitle = fb.presentationTitle;
        presentationContent = fb.presentationContent;
      }
    }

    const nowIso = new Date().toISOString();
    const userDisplayText =
      userPrompt ||
      (mode === 'explain'
        ? `Tushuntirib ber (${rangeLabel})`
        : mode === 'quiz'
          ? `Shu betdan test tuz (${rangeLabel} · ${difficulty === 'easy' ? 'Oson' : difficulty === 'hard' ? 'Qiyin' : "O'rtacha"})`
          : mode === 'warmup_5min'
            ? `5 daqiqalik sinf mashqi (${rangeLabel})`
            : `So'zlar ro'yxati (${rangeLabel})`);

    const userMsg: BookPageChatHistoryItem = {
      id: `u_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      role: 'user',
      mode,
      pageStart,
      pageEnd,
      content: userDisplayText,
      difficulty: mode === 'quiz' ? difficulty : undefined,
      createdAt: nowIso,
    };

    const assistantMsg: BookPageChatHistoryItem = {
      id: `a_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      role: 'assistant',
      mode,
      pageStart,
      pageEnd,
      content: cleanBookAiDisplayText(replyText),
      presentationTitle: cleanBookAiDisplayText(presentationTitle),
      presentationContent: cleanBookAiDisplayText(presentationContent || replyText),
      questions: validatedQuestions.length > 0 ? validatedQuestions : undefined,
      vocabTable: vocabTable.length > 0 ? vocabTable : undefined,
      difficulty: mode === 'quiz' ? difficulty : undefined,
      ocrUsed: pageContext.ocrPagesUsed.length > 0,
      createdAt: new Date().toISOString(),
    };

    appendBookPageChatHistory(teacherId, bookId, [userMsg, assistantMsg]);

    res.json({
      ok: true,
      mode,
      pageStart,
      pageEnd,
      difficulty,
      ocrUsed: pageContext.ocrPagesUsed.length > 0,
      ocrPages: pageContext.ocrPagesUsed,
      reply: assistantMsg.content,
      presentationTitle: assistantMsg.presentationTitle,
      presentationContent: assistantMsg.presentationContent,
      questions: validatedQuestions,
      vocabTable,
      message: assistantMsg,
    });
  });

  // POST /api/books/:bookId/units/:unitNumber/vocab/generate
  // Extracts REAL EN-UZ vocabulary from the unit's actual textbook pages (pdftotext + offline tesseract OCR)
  // and saves it permanently into `book_unit_kits.frozen_vocab_json` so both Teacher and Student use it!
  app.post('/api/books/:bookId/units/:unitNumber/vocab/generate', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const bookId = sanitizeBookIdSegment(req.params.bookId);
    const unitNumber = Math.max(1, Math.floor(Number(req.params.unitNumber) || 1));
    const body = req.body || {};
    const teacherId = String(user.uuid || user.user_id || user.id || 'teacher');

    try {
      let bookTitle = String(body.bookTitle || '').trim();
      let storagePathHint = String(body.storagePath || '').trim();
      let pageOffset = Number(body.pageOffset || 0) || 0;
      let pageStart = Math.max(1, Math.floor(Number(body.pageStart) || 0));
      let pageEnd = Math.max(pageStart, Math.floor(Number(body.pageEnd) || 0));
      let kitId = '';
      let dbBookUuid = UUID_RE.test(bookId) ? bookId : '';

      if (UUID_RE.test(bookId)) {
        const bRes = await sbRest<any[]>('GET', `library_books?id=eq.${encodeURIComponent(bookId)}&select=id,title,file_path,catalog_slug,page_offset&limit=1`);
        const bk = bRes.ok && Array.isArray(bRes.data) ? bRes.data[0] : null;
        if (bk) {
          bookTitle = bookTitle || String(bk.title || 'Darslik');
          storagePathHint = storagePathHint || String(bk.file_path || '');
          pageOffset = pageOffset || Number(bk.page_offset || 0);
        }
        const kRes = await sbRest<any[]>('GET', `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=id,page_start,page_end,unit_title&limit=1`);
        const kit = kRes.ok && Array.isArray(kRes.data) ? kRes.data[0] : null;
        if (kit) {
          kitId = String(kit.id || '');
          if (!pageStart) pageStart = Math.max(1, Number(kit.page_start || 1) + pageOffset);
          if (!pageEnd) pageEnd = Math.max(pageStart, Number(kit.page_end || pageStart) + pageOffset);
        }
      }

      if (!pageStart) pageStart = Math.max(1, unitNumber * 6 - 3);
      if (!pageEnd) pageEnd = Math.min(pageStart + 3, pageStart + 3);
      pageEnd = Math.min(pageStart + 4, Math.max(pageStart, pageEnd));

      const pageContext = await resolveBookPagesContext({
        bookId,
        bookTitle: bookTitle || 'Darslik',
        teacherId,
        pageStart,
        pageEnd,
        storagePathHint,
        deps,
      });

      if (!pageContext.combinedText || pageContext.combinedText.trim().length < 30) {
        res.status(422).json({
          ok: false,
          error: `Unit ${unitNumber} (${pageStart}–${pageEnd}-bet) sahifasidan matn ajratilmadi.`,
        });
        return;
      }

      const llmRes = await callNonGeminiChatCompletion({
        messages: [
          {
            role: 'system',
            content:
              'You are an expert English-Uzbek textbook lexicographer. Extract 10 to 14 key English words or short phrases STRICTLY from the provided textbook pages. Return ONLY valid JSON: {"items":[{"word":"...","phonetic":"/.../","translationUz":"...","example":"...","dictationSentence":"..."}]}. Use natural Uzbek (Latin script). ZERO generic filler words not on the page.',
          },
          {
            role: 'user',
            content: `Kitob: ${bookTitle || bookId}, Unit ${unitNumber} (${pageStart}–${pageEnd}-betlar)\n\n${pageContext.combinedText.slice(0, 6500)}`,
          },
        ],
        maxTokens: 1600,
        temperature: 0.15,
        jsonMode: true,
      });

      const parsed = llmRes?.text ? parseJsonSafely(llmRes.text) : null;
      const items = (Array.isArray(parsed?.items) ? parsed.items : [])
        .map((it: any) => {
          const word = cleanBookAiDisplayText(it?.word || '');
          const translationUz = cleanBookAiDisplayText(it?.translationUz || it?.translation_uz || '');
          const example = cleanBookAiDisplayText(it?.example || '');
          return {
            word,
            phonetic: cleanBookAiDisplayText(it?.phonetic || ''),
            translationUz,
            example,
            dictationSentence: cleanBookAiDisplayText(it?.dictationSentence || example),
            unitNumber,
            sourcePageStart: pageStart,
            sourcePageEnd: pageEnd,
          };
        })
        .filter((it: any) => it.word.length > 0 && it.translationUz.length > 0)
        .slice(0, 15);

      if (items.length === 0) {
        res.status(502).json({
          ok: false,
          error: "AI lug'at jadvalini qaytara olmadi. Birozdan so'ng qayta urinib ko'ring.",
        });
        return;
      }

      if (dbBookUuid && kitId) {
        await sbRest(
          'PATCH',
          `book_unit_kits?id=eq.${encodeURIComponent(kitId)}`,
          { frozen_vocab_json: items },
          'return=minimal'
        );
      } else if (dbBookUuid) {
        await sbRest(
          'POST',
          'book_unit_kits',
          {
            id: crypto.randomUUID(),
            book_id: dbBookUuid,
            unit_number: unitNumber,
            unit_title: `Unit ${unitNumber}`,
            page_start: Math.max(1, pageStart - pageOffset),
            page_end: Math.max(1, pageEnd - pageOffset),
            frozen_vocab_json: items,
          },
          'return=minimal'
        );
      }

      res.json({
        ok: true,
        bookId,
        unitNumber,
        pageStart,
        pageEnd,
        ocrUsed: pageContext.ocrPagesUsed.length > 0,
        savedToDb: Boolean(dbBookUuid),
        items,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Lug'at tuzishda xatolik." });
    }
  });
}
