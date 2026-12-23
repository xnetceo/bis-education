/**
 * BIS Education — Global Chat AI Action Tools
 * 1) search_all_books_rag(query, bookTitle?, pageRange?):
 *    Searches across ALL of the authenticated teacher's group textbooks AND ALL Library books,
 *    returning ranked excerpts with exact `[Kitob nomi, X-bet]` citations.
 * 2) mark_students_attendance({ group_query, date?, records }):
 *    Fuzzy-matches the teacher's real group & enrolled students, marks multiple students at once,
 *    and automatically creates `reception_alerts` + Reception `notifications` whenever any student
 *    is marked `excused` (sababli) or `absent` (kelmadi).
 * 3) Unified dispatcher `executeGlobalChatTool` supporting both legacy and new tools with
 *    strict teacher isolation and clean Uzbek confirmation summaries.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  callNvidiaEmbeddings,
  callNvidiaRerank,
  getTashkentNow,
  type ParsedToolCall,
} from './nvidiaClient.ts';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import {
  firstNonEmpty,
  isUUID,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';
import type { ThinkingStepItem } from './teacherMemory.ts';
import {
  CATALOG_BOOKS,
  computePdfPage,
  getPairedCatalogBook,
  resolveUnitContextForPrintedPage,
  type CatalogBookDefinition,
} from '../shared/catalogBooksData.ts';
import {
  resolveWorkspaceRouteTarget,
  shouldGateToolForApproval,
} from '../src/features/ai/aiAgentUtils.ts';

export interface BookRagCitation {
  bookId: string;
  bookTitle: string;
  scope: 'group_book' | 'library';
  unitNumber?: number;
  page?: number;
  pageRange?: string;
  citationLabel: string;
  excerpt: string;
  score: number;
}

export interface SearchAllBooksResult {
  ok: boolean;
  query: string;
  totalBooksScanned: number;
  citations: BookRagCitation[];
  promptContext: string;
  actionSummary: {
    tool: 'search_all_books_rag';
    ok: boolean;
    title: string;
    detail: string;
    query: string;
    hitsCount: number;
  };
  thinkingStep: ThinkingStepItem;
}

export interface AttendanceRecordInput {
  student_name: string;
  status: 'present' | 'absent' | 'excused';
  reason?: string;
}

export interface ReceptionAlertRecord {
  id: string;
  teacher_id: string;
  group_id: string;
  group_name: string;
  student_id: string | null;
  student_name: string;
  attendance_status: 'absent' | 'excused';
  reason: string;
  lesson_date: string;
  is_resolved: boolean;
  created_at: string;
}

export interface MatchedAttendanceOutcome {
  studentId: string;
  studentName: string;
  groupId: string;
  groupName: string;
  status: 'present' | 'absent' | 'excused';
  reason: string;
  persistedAttendance: boolean;
  receptionNotified: boolean;
  receptionAlertId?: string;
}

export interface MarkStudentsAttendanceResult {
  ok: boolean;
  groupId: string;
  groupName: string;
  lessonDate: string;
  marked: MatchedAttendanceOutcome[];
  unmatchedNames: string[];
  receptionAlertsCreated: ReceptionAlertRecord[];
  summaryText: string;
  actionCard: {
    tool: 'mark_students_attendance';
    ok: boolean;
    title: string;
    detail: string;
    groupName: string;
    presentCount: number;
    absentCount: number;
    excusedCount: number;
    receptionNotifiedCount: number;
  };
  thinkingStep: ThinkingStepItem;
}

export interface ChatToolGroupRow {
  group_id: string;
  group_code: string;
  level?: string;
  schedule_type?: string;
  lesson_start_time?: string;
  room_number?: string;
}

export interface ChatToolStudentRow {
  student_id: string;
  full_name: string;
  group_id: string;
  group_code: string;
}

export interface AttendanceToolDeps {
  loadTeacherGroups: (teacherId: string) => Promise<ChatToolGroupRow[]>;
  loadGroupStudents: (groupIds: string[]) => Promise<ChatToolStudentRow[]>;
  upsertAttendanceRow: (params: {
    teacherId: string;
    groupId: string;
    studentId: string;
    lessonDate: string;
    status: 'present' | 'absent' | 'excused';
    reason: string;
  }) => Promise<boolean>;
  persistReceptionAlert: (alert: ReceptionAlertRecord, teacherName: string) => Promise<boolean>;
}

const LOCAL_RECEPTION_ALERTS_FILE = path.resolve(process.cwd(), '.bis-reception-alerts-store.json');

function appendLocalReceptionAlert(alert: ReceptionAlertRecord): void {
  const existing = readLocalJsonStore<ReceptionAlertRecord[]>(LOCAL_RECEPTION_ALERTS_FILE, []);
  const list = Array.isArray(existing) ? [...existing] : [];
  list.unshift(alert);
  writeLocalJsonStoreAtomic(LOCAL_RECEPTION_ALERTS_FILE, list.slice(0, 300));
}

// ============================================================================
// Pure Testable Helpers (Fuzzy Matching, Page Range, Citations, Payloads)
// ============================================================================

export function normalizeUzText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[‘’`´ʻʼ']/g, "'")
    .replace(/o'/g, 'o')
    .replace(/g'/g, 'g')
    .replace(/[^a-z0-9\u0400-\u04ff:.\-\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(input: string): string[] {
  return normalizeUzText(input)
    .split(/[\s,;:()\-_/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function diceSimilarity(a: string, b: string): number {
  const s1 = normalizeUzText(a).replace(/\s+/g, '');
  const s2 = normalizeUzText(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.includes(s2) || s2.includes(s1)) {
    return 0.86 + (0.12 * Math.min(s1.length, s2.length)) / Math.max(s1.length, s2.length);
  }
  if (s1.length < 2 || s2.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      overlap++;
      bigrams.set(bg, cnt - 1);
    }
  }
  return (2 * overlap) / (s1.length + s2.length - 2);
}

export function fuzzyMatchGroup(
  query: string,
  groups: ChatToolGroupRow[]
): ChatToolGroupRow | null {
  if (!Array.isArray(groups) || groups.length === 0) return null;
  const clean = normalizeUzText(query);
  if (!clean) return groups.length === 1 ? groups[0] : null;

  // 1) Exact group_id or group_code match
  for (const g of groups) {
    if (
      normalizeUzText(g.group_id) === clean ||
      normalizeUzText(g.group_code) === clean
    ) {
      return g;
    }
  }

  // 2) Scored fuzzy match against code, start time, level
  const qTokens = tokenize(clean);
  let best: { group: ChatToolGroupRow; score: number } | null = null;

  for (const g of groups) {
    const haystack = normalizeUzText(
      [g.group_code, g.lesson_start_time, g.level, g.room_number].filter(Boolean).join(' ')
    );
    let score = diceSimilarity(clean, g.group_code);
    if (haystack.includes(clean)) score = Math.max(score, 0.94);

    if (qTokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of qTokens) {
        if (haystack.includes(tok)) matchedTokens++;
        else if (/^\d{1,2}:\d{2}$/.test(tok)) {
          // Allow "3:30" to match "15:30" and "5:00" to match "17:00"
          const [hStr, mStr] = tok.split(':');
          const h = Number(hStr);
          const pmVariant = h >= 1 && h <= 11 ? `${h + 12}:${mStr}` : tok;
          if (haystack.includes(pmVariant)) matchedTokens++;
        }
      }
      const tokenRatio = matchedTokens / qTokens.length;
      score = Math.max(score, tokenRatio * 0.95);
    }

    if (!best || score > best.score) {
      best = { group: g, score };
    }
  }

  return best && best.score >= 0.42 ? best.group : null;
}

export function fuzzyMatchStudent(
  studentNameQuery: string,
  students: ChatToolStudentRow[],
  preferredGroupId?: string
): ChatToolStudentRow | null {
  if (!Array.isArray(students) || students.length === 0) return null;
  const clean = normalizeUzText(studentNameQuery);
  if (!clean) return null;

  const qTokens = tokenize(clean);
  let best: { student: ChatToolStudentRow; score: number } | null = null;

  for (const st of students) {
    const normFull = normalizeUzText(st.full_name);
    const nameParts = normFull.split(' ').filter(Boolean);
    let score = diceSimilarity(clean, normFull);

    if (normFull === clean) {
      score = 1.0;
    } else if (nameParts.some((p) => p === clean)) {
      score = Math.max(score, 0.95);
    } else if (nameParts.some((p) => p.startsWith(clean) && clean.length >= 3)) {
      score = Math.max(score, 0.91);
    } else if (qTokens.length > 0) {
      let tokenScoreSum = 0;
      for (const qt of qTokens) {
        let bestPart = 0;
        for (const np of nameParts) {
          if (np === qt) bestPart = 1;
          else if (np.startsWith(qt) && qt.length >= 3) bestPart = Math.max(bestPart, 0.9);
          else bestPart = Math.max(bestPart, diceSimilarity(qt, np));
        }
        tokenScoreSum += bestPart;
      }
      score = Math.max(score, tokenScoreSum / qTokens.length);
    }

    // Small preference boost when student is in the targeted group
    if (preferredGroupId && st.group_id === preferredGroupId && score >= 0.55) {
      score += 0.08;
    }

    if (!best || score > best.score) {
      best = { student: st, score };
    }
  }

  return best && best.score >= 0.62 ? best.student : null;
}

export function normalizeAttendanceStatus(raw: string): 'present' | 'absent' | 'excused' {
  const s = normalizeUzText(raw);
  if (
    s === 'present' ||
    s === 'keldi' ||
    s === 'bor' ||
    s === 'qatnashdi' ||
    s === 'here' ||
    s === 'came'
  ) {
    return 'present';
  }
  if (
    s === 'excused' ||
    s === 'sababli' ||
    s === 'kasal' ||
    s === 'ruxsatli' ||
    s === 'uzrli' ||
    s === 'sick'
  ) {
    return 'excused';
  }
  return 'absent';
}

export function parsePageRangeFilter(
  pageRange?: string | null,
  pageStart?: number | null,
  pageEnd?: number | null
): { start: number | null; end: number | null } {
  const sNum = Number(pageStart);
  const eNum = Number(pageEnd);
  if (Number.isFinite(sNum) && sNum >= 1) {
    const endResolved = Number.isFinite(eNum) && eNum >= sNum ? Math.floor(eNum) : Math.floor(sNum);
    return { start: Math.floor(sNum), end: endResolved };
  }
  const raw = String(pageRange || '').trim();
  if (!raw) return { start: null, end: null };
  const rangeMatch = raw.match(/(\d{1,4})\s*[-–—..]+\s*(\d{1,4})/);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (a >= 1 && b >= a) return { start: a, end: b };
  }
  const singleMatch = raw.match(/(\d{1,4})/);
  if (singleMatch) {
    const p = Number(singleMatch[1]);
    if (p >= 1) return { start: p, end: p };
  }
  return { start: null, end: null };
}

export function formatBookCitation(bookTitle: string, page?: number | null, unitNumber?: number | null): string {
  const cleanTitle = String(bookTitle || 'Darslik').trim();
  if (Number.isFinite(Number(page)) && Number(page) >= 1) {
    return `[${cleanTitle}, ${Math.floor(Number(page))}-bet]`;
  }
  if (Number.isFinite(Number(unitNumber)) && Number(unitNumber) >= 1) {
    return `[${cleanTitle}, Unit ${Math.floor(Number(unitNumber))}]`;
  }
  return `[${cleanTitle}]`;
}

export function buildReceptionAlertCopy(params: {
  studentName: string;
  groupName: string;
  status: 'absent' | 'excused';
  reason?: string;
  teacherName?: string;
  lessonDate: string;
}): { title: string; body: string } {
  const cleanStudent = String(params.studentName || "O'quvchi").trim();
  const cleanGroup = String(params.groupName || 'Guruh').trim();
  const cleanReason = String(params.reason || '').trim();
  const cleanTeacher = String(params.teacherName || "O'qituvchi").trim();

  if (params.status === 'excused') {
    const title = `Sababli kelmadi: ${cleanStudent} (${cleanGroup})`;
    const reasonPart = cleanReason ? `Sabab: ${cleanReason}.` : 'Sabab: Uzrli sabab bildirildi.';
    const body = `${cleanStudent} (${cleanGroup}, ${params.lessonDate}) bugungi darsga sababli kela olmadi. ${reasonPart} Ustoz: ${cleanTeacher}.`;
    return { title, body };
  }

  const title = `Kelmagan o‘quvchi: ${cleanStudent} (${cleanGroup})`;
  const reasonPart = cleanReason ? `Izoh: ${cleanReason}.` : "O'quvchi yoki ota-ona bilan bog'lanish tavsiya etiladi.";
  const body = `${cleanStudent} (${cleanGroup}, ${params.lessonDate}) bugungi darsda qatnashmadi. ${reasonPart} Ustoz: ${cleanTeacher}.`;
  return { title, body };
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function scoreLexicalMatch(query: string, text: string, title = ''): number {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0.1;
  const normText = normalizeUzText(text);
  const normTitle = normalizeUzText(title);
  let hits = 0;
  let weighted = 0;
  for (const tok of qTokens) {
    if (normText.includes(tok)) {
      hits++;
      weighted += 1.0;
    }
    if (normTitle.includes(tok)) {
      weighted += 0.5;
    }
  }
  const exactPhraseBoost = normText.includes(normalizeUzText(query)) ? 0.45 : 0;
  return hits / qTokens.length + weighted * 0.12 + exactPhraseBoost;
}

// ============================================================================
// 1. Multi-Book & Library RAG Search (`search_all_books_rag`)
// ============================================================================

export async function searchAllBooksRag(params: {
  teacherId: string;
  query: string;
  bookTitle?: string;
  bookId?: string;
  pageRange?: string;
  pageStart?: number;
  pageEnd?: number;
  unitNumber?: number;
  limit?: number;
}): Promise<SearchAllBooksResult> {
  const teacherId = strVal(params.teacherId);
  const query = strVal(params.query);
  const bookTitleFilter = normalizeUzText(params.bookTitle || '');
  const bookIdFilter = strVal(params.bookId);
  const { start: pStart, end: pEnd } = parsePageRangeFilter(
    params.pageRange,
    params.pageStart,
    params.pageEnd
  );
  const unitFilter =
    params.unitNumber != null && Number.isFinite(Number(params.unitNumber)) && Number(params.unitNumber) >= 1
      ? Math.floor(Number(params.unitNumber))
      : null;
  const maxResults = Math.max(1, Math.min(8, Number(params.limit) || 6));

  // Fetch teacher's groups to identify group textbooks, plus ALL accessible library_books & library_materials
  const [teacherGroups, allBooks, allMaterials] = await Promise.all([
    teacherId && isUUID(teacherId)
      ? sbOptionalGet(
          `groups?or=(main_teacher_id.eq.${encodeURIComponent(teacherId)},support_teacher_id.eq.${encodeURIComponent(teacherId)},third_teacher_id.eq.${encodeURIComponent(teacherId)})&select=group_id,group_code&limit=40`
        )
      : Promise.resolve([]),
    sbOptionalGet(
      'library_books?select=id,title,teacher_id,group_id,total_pages,analysis_json&order=created_at.desc&limit=120'
    ),
    sbOptionalGet(
      'library_materials?select=material_id,title,description_text,level_label,kind,source_type,author_user_id,file_url&order=created_at.desc&limit=80'
    ),
  ]);

  const myGroupKeys = new Set<string>();
  for (const g of teacherGroups) {
    if (g.group_id) myGroupKeys.add(strVal(g.group_id));
    if (g.group_code) myGroupKeys.add(strVal(g.group_code));
  }

  // Accessible books = ALL teacher's own group books + ALL shared Library books (group_id null/empty or scope library)
  interface IndexedBookMeta {
    id: string;
    title: string;
    scope: 'group_book' | 'library';
    summary: string;
  }

  const accessibleBooks = new Map<string, IndexedBookMeta>();
  for (const b of allBooks) {
    const bid = strVal(b.id);
    const title = firstNonEmpty(b.title, 'Darslik');
    const bTeacherId = strVal(b.teacher_id);
    const bGroupId = strVal(b.group_id);

    const isOwnBook =
      (teacherId && bTeacherId === teacherId) || (bGroupId && myGroupKeys.has(bGroupId));
    const isLibraryBook = !bGroupId || bGroupId === 'library' || bGroupId === 'public';

    if (!isOwnBook && !isLibraryBook) continue;
    if (bookIdFilter && bid !== bookIdFilter) continue;
    if (
      bookTitleFilter &&
      !normalizeUzText(title).includes(bookTitleFilter) &&
      diceSimilarity(bookTitleFilter, title) < 0.45
    ) {
      continue;
    }

    const analysisUnits = Array.isArray(b.analysis_json?.units)
      ? b.analysis_json.units
          .slice(0, 16)
          .map((u: any) => `Unit ${u.unitNumber || u.unit_number || ''}: ${u.title || ''}`)
          .join('; ')
      : '';

    accessibleBooks.set(bid, {
      id: bid,
      title,
      scope: isOwnBook && bGroupId && bGroupId !== 'library' ? 'group_book' : 'library',
      summary: [strVal(b.summary), analysisUnits].filter(Boolean).join(' | '),
    });
  }

  const targetBookIds = Array.from(accessibleBooks.keys()).slice(0, 40);

  // Query library_chunks across all accessible books (applying page/unit filters when specified)
  const chunkCandidates: Array<{
    bookId: string;
    bookTitle: string;
    scope: 'group_book' | 'library';
    unitNumber?: number;
    page?: number;
    content: string;
    embedding?: number[];
    lexicalScore: number;
  }> = [];

  if (targetBookIds.length > 0) {
    const idList = targetBookIds.filter((id) => isUUID(id)).slice(0, 25);
    if (idList.length > 0) {
      const filters = [`book_id=in.(${idList.join(',')})`];
      if (pStart !== null) filters.push(`page_number=gte.${pStart}`);
      if (pEnd !== null) filters.push(`page_number=lte.${pEnd}`);
      if (unitFilter !== null) filters.push(`unit_number=eq.${unitFilter}`);

      const chunkRows = await sbOptionalGet(
        `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content,embedding&limit=180`
      );

      for (const ch of chunkRows) {
        const bid = strVal(ch.book_id);
        const meta = accessibleBooks.get(bid);
        if (!meta) continue;
        const text = strVal(ch.content);
        if (!text) continue;
        const lex = scoreLexicalMatch(query, text, meta.title);
        let parsedEmb: number[] | undefined;
        if (Array.isArray(ch.embedding)) {
          parsedEmb = ch.embedding;
        } else if (typeof ch.embedding === 'string' && ch.embedding.startsWith('[')) {
          try {
            const arr = JSON.parse(ch.embedding);
            if (Array.isArray(arr)) parsedEmb = arr;
          } catch {
            // ignore non-JSON vector string
          }
        }
        chunkCandidates.push({
          bookId: bid,
          bookTitle: meta.title,
          scope: meta.scope,
          unitNumber: Number(ch.unit_number) >= 1 ? Number(ch.unit_number) : undefined,
          page: Number(ch.page_number) >= 1 ? Number(ch.page_number) : undefined,
          content: text.slice(0, 900),
          embedding: parsedEmb,
          lexicalScore: lex,
        });
      }
    }
  }

  // Also include library_materials metadata/descriptions so Library items without chunks are still discoverable
  for (const m of allMaterials) {
    const title = firstNonEmpty(m.title, 'Kutubxona materiali');
    if (
      bookTitleFilter &&
      !normalizeUzText(title).includes(bookTitleFilter) &&
      diceSimilarity(bookTitleFilter, title) < 0.45
    ) {
      continue;
    }
    const desc = [strVal(m.description), strVal(m.subject), strVal(m.level), strVal(m.category)]
      .filter(Boolean)
      .join(' · ');
    if (!desc) continue;
    const lex = scoreLexicalMatch(query, `${title} ${desc}`, title);
    if (lex >= 0.45) {
      chunkCandidates.push({
        bookId: strVal(m.material_id) || title,
        bookTitle: title,
        scope: 'library',
        content: `${title}: ${desc}`,
        lexicalScore: lex * 0.75,
      });
    }
  }

  // Include book summaries if no chunks matched yet
  if (chunkCandidates.length === 0) {
    for (const meta of accessibleBooks.values()) {
      if (!meta.summary) continue;
      const lex = scoreLexicalMatch(query, meta.summary, meta.title);
      if (lex > 0.1 || bookTitleFilter) {
        chunkCandidates.push({
          bookId: meta.id,
          bookTitle: meta.title,
          scope: meta.scope,
          content: meta.summary.slice(0, 700),
          lexicalScore: lex,
        });
      }
    }
  }

  // Vector similarity boost if embeddings exist on chunks
  const hasEmbeddings = chunkCandidates.some((c) => Array.isArray(c.embedding) && c.embedding.length > 0);
  let queryVec: number[] | null = null;
  if (hasEmbeddings && query) {
    const embs = await callNvidiaEmbeddings([query], 'query').catch(() => null);
    if (embs && embs[0]) queryVec = embs[0];
  }

  const scored = chunkCandidates
    .map((c) => {
      const vecScore = queryVec && c.embedding ? Math.max(0, cosineSimilarity(queryVec, c.embedding)) : 0;
      const pageMatchBoost = pStart !== null && c.page !== undefined ? 0.35 : 0;
      return {
        ...c,
        score: c.lexicalScore + vecScore * 1.4 + pageMatchBoost,
      };
    })
    .sort((a, b) => b.score - a.score);

  const preTop = scored.slice(0, 16);
  const reranked =
    preTop.length > 2 && query
      ? await callNvidiaRerank(query, preTop, maxResults).catch(() => preTop.slice(0, maxResults))
      : preTop.slice(0, maxResults);

  const citations: BookRagCitation[] = reranked.slice(0, maxResults).map((item) => ({
    bookId: item.bookId,
    bookTitle: item.bookTitle,
    scope: item.scope,
    unitNumber: item.unitNumber,
    page: item.page,
    pageRange: item.page ? String(item.page) : undefined,
    citationLabel: formatBookCitation(item.bookTitle, item.page, item.unitNumber),
    excerpt: item.content.slice(0, 520),
    score: Number(item.score.toFixed(3)),
  }));

  const uniqueBookTitles = Array.from(new Set(citations.map((c) => c.bookTitle)));
  const totalBooksScanned = accessibleBooks.size + allMaterials.length;

  const promptContext =
    citations.length > 0
      ? citations
          .map((c) => `${c.citationLabel} ${c.excerpt}`)
          .join('\n\n')
      : `Darsliklar va kutubxona (${totalBooksScanned} ta manba) bo‘yicha "${query}" so‘roviga mos aniq matn parchasi topilmadi.`;

  return {
    ok: true,
    query,
    totalBooksScanned,
    citations,
    promptContext,
    actionSummary: {
      tool: 'search_all_books_rag',
      ok: true,
      title:
        citations.length > 0
          ? `${uniqueBookTitles.length} ta kitobdan ${citations.length} ta parcha topildi`
          : 'Kitoblar va kutubxona tekshirildi',
      detail:
        uniqueBookTitles.length > 0
          ? uniqueBookTitles.slice(0, 3).join(' · ')
          : `"${query.slice(0, 48)}" bo‘yicha aniq parcha topilmadi`,
      query,
      hitsCount: citations.length,
    },
    thinkingStep: {
      label:
        citations.length > 0
          ? `Darslik va kutubxonadan ${citations.length} ta manba parchasi o‘qildi`
          : 'Barcha darslik va kutubxona kitoblari qidirildi',
      detail:
        citations.length > 0
          ? citations
              .slice(0, 3)
              .map((c) => c.citationLabel)
              .join(' · ')
          : `${totalBooksScanned} ta manba tekshirildi`,
      kind: 'book',
      status: 'done',
    },
  };
}

// ============================================================================
// 2. Batch Attendance Marking + Automatic Reception Alerts
// ============================================================================

async function defaultLoadTeacherGroups(teacherId: string): Promise<ChatToolGroupRow[]> {
  if (!teacherId || !isUUID(teacherId)) return [];
  const uRows = await sbOptionalGet(
    `users?user_id=eq.${encodeURIComponent(teacherId)}&select=role&limit=1`
  );
  const role = strVal(uRows[0]?.role).toLowerCase();
  const isElevated = ['admin', 'director', 'reception', 'super_admin', 'owner'].includes(role);
  const path = isElevated
    ? `groups?is_active=neq.false&select=group_id,group_code,level,schedule_type,lesson_start_time,room_number&limit=100`
    : `groups?or=(main_teacher_id.eq.${encodeURIComponent(teacherId)},support_teacher_id.eq.${encodeURIComponent(teacherId)},third_teacher_id.eq.${encodeURIComponent(teacherId)})&is_active=neq.false&select=group_id,group_code,level,schedule_type,lesson_start_time,room_number&limit=50`;
  const rows = await sbOptionalGet(path);
  return rows.map((r) => ({
    group_id: strVal(r.group_id),
    group_code: firstNonEmpty(r.group_code, r.group_id),
    level: strVal(r.level),
    schedule_type: strVal(r.schedule_type),
    lesson_start_time: strVal(r.lesson_start_time),
    room_number: strVal(r.room_number),
  }));
}

async function defaultLoadGroupStudents(groupIds: string[]): Promise<ChatToolStudentRow[]> {
  const validIds = groupIds.filter((id) => isUUID(id));
  if (validIds.length === 0) return [];
  const [enrolls, groupRows] = await Promise.all([
    sbOptionalGet(
      `group_enrollments?group_id=in.(${validIds.join(',')})&status_tag=neq.black_list&select=group_id,student_id&limit=300`
    ),
    sbOptionalGet(
      `groups?group_id=in.(${validIds.join(',')})&select=group_id,group_code&limit=50`
    ),
  ]);
  const groupCodeById = new Map<string, string>();
  for (const g of groupRows) {
    groupCodeById.set(strVal(g.group_id), firstNonEmpty(g.group_code, g.group_id));
  }
  const studentIds = Array.from(
    new Set(enrolls.map((e) => strVal(e.student_id)).filter((id) => isUUID(id)))
  );
  if (studentIds.length === 0) return [];

  const users = await sbOptionalGet(
    `users?user_id=in.(${studentIds.slice(0, 200).join(',')})&select=user_id,full_name&limit=200`
  );
  const nameById = new Map<string, string>();
  for (const u of users) {
    nameById.set(strVal(u.user_id), firstNonEmpty(u.full_name, "O'quvchi"));
  }

  return enrolls
    .map((e) => {
      const sid = strVal(e.student_id);
      const gid = strVal(e.group_id);
      return {
        student_id: sid,
        full_name: nameById.get(sid) || '',
        group_id: gid,
        group_code: groupCodeById.get(gid) || gid,
      };
    })
    .filter((s) => s.student_id && s.full_name);
}

async function defaultUpsertAttendanceRow(params: {
  teacherId: string;
  groupId: string;
  studentId: string;
  lessonDate: string;
  status: 'present' | 'absent' | 'excused';
  reason: string;
}): Promise<boolean> {
  if (!isUUID(params.groupId) || !isUUID(params.studentId)) return false;

  // Ensure group_lesson_schedule row exists for (group_id, lesson_date)
  const existingSched = await sbOptionalGet(
    `group_lesson_schedule?group_id=eq.${encodeURIComponent(params.groupId)}&lesson_date=eq.${encodeURIComponent(params.lessonDate)}&select=schedule_id&limit=1`
  );
  let scheduleId = strVal(existingSched[0]?.schedule_id);
  if (!scheduleId) {
    scheduleId = crypto.randomUUID();
    const createSched = await sbRest(
      'POST',
      'group_lesson_schedule',
      {
        schedule_id: scheduleId,
        group_id: params.groupId,
        lesson_date: params.lessonDate,
        lesson_status: 'in_progress',
      },
      'return=minimal'
    );
    if (!createSched.ok) {
      // Retry lookup in case of race
      const retry = await sbOptionalGet(
        `group_lesson_schedule?group_id=eq.${encodeURIComponent(params.groupId)}&lesson_date=eq.${encodeURIComponent(params.lessonDate)}&select=schedule_id&limit=1`
      );
      scheduleId = strVal(retry[0]?.schedule_id);
    }
  }
  if (!scheduleId) return false;

  const existingRec = await sbOptionalGet(
    `lesson_student_records?schedule_id=eq.${encodeURIComponent(scheduleId)}&student_id=eq.${encodeURIComponent(params.studentId)}&select=record_id&limit=1`
  );

  const dbStatus = params.status === 'excused' ? 'excused_support' : params.status;
  if (existingRec[0]?.record_id) {
    const patch = await sbRest(
      'PATCH',
      `lesson_student_records?record_id=eq.${encodeURIComponent(strVal(existingRec[0].record_id))}`,
      {
        attendance: dbStatus,
        attendance_reason: params.reason || null,
        updated_at: new Date().toISOString(),
      },
      'return=minimal'
    );
    return patch.ok;
  }

  const ins = await sbRest(
    'POST',
    'lesson_student_records',
    {
      record_id: crypto.randomUUID(),
      schedule_id: scheduleId,
      group_id: params.groupId,
      student_id: params.studentId,
      attendance: dbStatus,
      attendance_reason: params.reason || null,
    },
    'return=minimal'
  );
  return ins.ok;
}

async function defaultPersistReceptionAlert(
  alert: ReceptionAlertRecord,
  teacherName: string
): Promise<boolean> {
  // Always persist in local mirror so reloads/diagnostics never lose alerts even if migration 016 isn't applied yet
  appendLocalReceptionAlert(alert);

  const copy = buildReceptionAlertCopy({
    studentName: alert.student_name,
    groupName: alert.group_name,
    status: alert.attendance_status,
    reason: alert.reason,
    teacherName,
    lessonDate: alert.lesson_date,
  });

  // 1) Insert into reception_alerts table
  const alertRes = await sbRest(
    'POST',
    'reception_alerts',
    {
      id: alert.id,
      teacher_id: alert.teacher_id,
      group_id: alert.group_id,
      group_name: alert.group_name,
      student_id: alert.student_id,
      student_name: alert.student_name,
      attendance_status: alert.attendance_status,
      reason: alert.reason,
      lesson_date: alert.lesson_date,
      is_resolved: false,
      created_at: alert.created_at,
    },
    'return=minimal'
  ).catch(() => ({ ok: false, status: 500, data: null, errorText: 'failed' }));

  // 2) Send notification to Reception / Admin users inside `notifications`
  const receptionUsers = await sbOptionalGet(
    'users?role=in.(reception,admin,director,super_admin)&select=user_id&limit=20'
  );
  const recipientIds = receptionUsers
    .map((u) => strVal(u.user_id))
    .filter((id) => isUUID(id));

  let notifOk = false;
  if (recipientIds.length > 0) {
    const notifRows = recipientIds.map((uid) => ({
      id: crypto.randomUUID(),
      user_id: uid,
      group_id: alert.group_name || alert.group_id,
      type: 'attendance_alert',
      title: copy.title,
      body: copy.body,
      action_url: '/app/journal',
      is_read: false,
      created_at: alert.created_at,
    }));
    const nRes = await sbRest('POST', 'notifications', notifRows, 'return=minimal').catch(() => ({
      ok: false,
      status: 500,
      data: null,
      errorText: 'failed',
    }));
    notifOk = nRes.ok;

    for (const uid of recipientIds) {
      broadcastWsEvent(
        'reception:alert',
        {
          id: alert.id,
          title: copy.title,
          body: copy.body,
          studentName: alert.student_name,
          groupName: alert.group_name,
          attendanceStatus: alert.attendance_status,
          reason: alert.reason,
          lessonDate: alert.lesson_date,
          createdAt: alert.created_at,
        },
        uid
      );
    }
  }

  return Boolean(alertRes.ok || notifOk);
}

export async function markStudentsAttendance(
  params: {
    teacherId: string;
    teacherName?: string;
    groupQuery?: string;
    date?: string;
    records: AttendanceRecordInput[];
  },
  deps?: Partial<AttendanceToolDeps>
): Promise<MarkStudentsAttendanceResult> {
  const teacherId = strVal(params.teacherId);
  const teacherName = firstNonEmpty(params.teacherName, "O'qituvchi");
  const rawDate = strVal(params.date);
  const lessonDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getTashkentNow().date;

  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const loadGroupStudents = deps?.loadGroupStudents || defaultLoadGroupStudents;
  const upsertAttendanceRow = deps?.upsertAttendanceRow || defaultUpsertAttendanceRow;
  const persistReceptionAlert = deps?.persistReceptionAlert || defaultPersistReceptionAlert;

  const teacherGroups = await loadTeacherGroups(teacherId);
  if (teacherGroups.length === 0) {
    return {
      ok: false,
      groupId: '',
      groupName: '',
      lessonDate,
      marked: [],
      unmatchedNames: (params.records || []).map((r) => strVal(r.student_name)).filter(Boolean),
      receptionAlertsCreated: [],
      summaryText: "Sizga biriktirilgan faol guruh topilmadi.",
      actionCard: {
        tool: 'mark_students_attendance',
        ok: false,
        title: 'Davomat belgilanmadi',
        detail: "Sizga biriktirilgan faol guruh topilmadi",
        groupName: '',
        presentCount: 0,
        absentCount: 0,
        excusedCount: 0,
        receptionNotifiedCount: 0,
      },
      thinkingStep: {
        label: 'Davomat uchun guruh tekshirildi',
        detail: 'Faol guruh topilmadi',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const matchedGroup = fuzzyMatchGroup(params.groupQuery || '', teacherGroups);
  const searchGroupIds = matchedGroup
    ? [matchedGroup.group_id]
    : teacherGroups.map((g) => g.group_id);

  let students = await loadGroupStudents(searchGroupIds);
  // If group was matched but student not found inside it, widen to all teacher's own groups
  if (matchedGroup && teacherGroups.length > 1) {
    const allOwnIds = teacherGroups.map((g) => g.group_id);
    const otherIds = allOwnIds.filter((id) => id !== matchedGroup.group_id);
    if (otherIds.length > 0 && students.length < (params.records || []).length) {
      const more = await loadGroupStudents(otherIds);
      students = [...students, ...more];
    }
  }

  const marked: MatchedAttendanceOutcome[] = [];
  const unmatchedNames: string[] = [];
  const receptionAlertsCreated: ReceptionAlertRecord[] = [];
  const nowIso = new Date().toISOString();

  const normalizedRecords = (Array.isArray(params.records) ? params.records : [])
    .filter((r) => r && strVal(r.student_name))
    .slice(0, 40);

  for (const rec of normalizedRecords) {
    const studentQuery = strVal(rec.student_name);
    const status = normalizeAttendanceStatus(rec.status);
    const reason = strVal(rec.reason).slice(0, 260);
    const matchedStudent = fuzzyMatchStudent(studentQuery, students, matchedGroup?.group_id);

    if (!matchedStudent) {
      unmatchedNames.push(studentQuery);
      continue;
    }

    const persistedAttendance = await upsertAttendanceRow({
      teacherId,
      groupId: matchedStudent.group_id,
      studentId: matchedStudent.student_id,
      lessonDate,
      status,
      reason,
    });

    let receptionNotified = false;
    let receptionAlertId: string | undefined;

    if (status === 'excused' || status === 'absent') {
      const alert: ReceptionAlertRecord = {
        id: crypto.randomUUID(),
        teacher_id: teacherId,
        group_id: matchedStudent.group_id,
        group_name: matchedStudent.group_code,
        student_id: matchedStudent.student_id,
        student_name: matchedStudent.full_name,
        attendance_status: status,
        reason: reason || (status === 'excused' ? 'Sababli kelmadi' : 'Darsga kelmadi'),
        lesson_date: lessonDate,
        is_resolved: false,
        created_at: nowIso,
      };
      receptionNotified = await persistReceptionAlert(alert, teacherName);
      receptionAlertId = alert.id;
      receptionAlertsCreated.push(alert);
    }

    marked.push({
      studentId: matchedStudent.student_id,
      studentName: matchedStudent.full_name,
      groupId: matchedStudent.group_id,
      groupName: matchedStudent.group_code,
      status,
      reason,
      persistedAttendance,
      receptionNotified,
      receptionAlertId,
    });
  }

  const resolvedGroupName =
    matchedGroup?.group_code || marked[0]?.groupName || teacherGroups[0]?.group_code || 'Guruh';
  const resolvedGroupId =
    matchedGroup?.group_id || marked[0]?.groupId || teacherGroups[0]?.group_id || '';

  const presentCount = marked.filter((m) => m.status === 'present').length;
  const absentCount = marked.filter((m) => m.status === 'absent').length;
  const excusedCount = marked.filter((m) => m.status === 'excused').length;
  const receptionNotifiedCount = receptionAlertsCreated.length;

  const statParts: string[] = [];
  if (presentCount > 0) statParts.push(`${presentCount} ta o‘quvchi Keldi`);
  if (excusedCount > 0) statParts.push(`${excusedCount} ta Sababli`);
  if (absentCount > 0) statParts.push(`${absentCount} ta Kelmadi`);

  const detailLine = [
    statParts.join(' · ') || 'Mos o‘quvchi topilmadi',
    receptionNotifiedCount > 0 ? 'Reception xabardor qilindi' : '',
    unmatchedNames.length > 0 ? `Topilmagan: ${unmatchedNames.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' → ');

  const summaryText =
    marked.length > 0
      ? `Davomat (${resolvedGroupName}, ${lessonDate}): ${detailLine}.`
      : `Kiritilgan ismlar (${unmatchedNames.join(', ')}) sizning guruhlaringiz ro‘yxatida topilmadi.`;

  return {
    ok: marked.length > 0,
    groupId: resolvedGroupId,
    groupName: resolvedGroupName,
    lessonDate,
    marked,
    unmatchedNames,
    receptionAlertsCreated,
    summaryText,
    actionCard: {
      tool: 'mark_students_attendance',
      ok: marked.length > 0,
      title:
        marked.length > 0
          ? `Davomat saqlandi · ${resolvedGroupName}`
          : `Davomat: o‘quvchi topilmadi (${resolvedGroupName})`,
      detail: detailLine,
      groupName: resolvedGroupName,
      presentCount,
      absentCount,
      excusedCount,
      receptionNotifiedCount,
    },
    thinkingStep: {
      label:
        marked.length > 0
          ? `${resolvedGroupName} davomati yangilandi`
          : `${resolvedGroupName} o‘quvchilari tekshirildi`,
      detail: detailLine,
      kind: 'tool',
      status: 'done',
    },
  };
}

// ============================================================================
// 3. Super-AI Screen Control, Absence Chat Inspector, Messenger & CEO Escalation
// ============================================================================

export type ClientUiAction =
  | {
      type: 'open_book_reader';
      bookId: string;
      catalogSlug: string;
      bookTitle: string;
      page: number;
      printedPage: number;
      unitNumber: number | null;
      unitTitle: string;
      variant: 'sb' | 'wb';
      pageOffset: number;
      storagePath: string;
      fileUrl: string;
      unitContext: Record<string, any> | null;
    }
  | {
      type: 'navigate_route';
      path: string;
      labelUz: string;
      sectionKey: string;
      groupQuery?: string;
    }
  | {
      type: 'open_chat';
      targetType: 'group' | 'student' | 'staff';
      targetId: string;
      targetLabel: string;
      tab: 'channels' | 'direct' | 'staff' | 'groups' | 'students';
    };

export interface PendingAgentApproval {
  id: string;
  toolName: 'send_message_to_chat' | 'escalate_to_ceo';
  title: string;
  detail: string;
  targetLabel: string;
  previewText: string;
  arguments: Record<string, any>;
}

export interface LibraryBookCandidate {
  id: string;
  title: string;
  catalog_slug?: string;
  r2_key?: string;
  file_url?: string;
  page_offset?: number;
  book_type?: string;
  group_id?: string;
}

export interface OpenBookInReaderDeps {
  loadTeacherBooks?: (teacherId: string) => Promise<LibraryBookCandidate[]>;
  loadCatalogOffsets?: () => Promise<Record<string, number>>;
}

export interface OpenBookInReaderResult {
  ok: boolean;
  clientAction: ClientUiAction | null;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}

export function matchCatalogOrLibraryBook(
  bookQuery: string,
  libraryBooks: LibraryBookCandidate[] = [],
  variant?: 'sb' | 'wb'
): { catalogBook: CatalogBookDefinition | null; libraryBook: LibraryBookCandidate | null } {
  const cleanQuery = normalizeUzText(bookQuery);
  if (!cleanQuery) return { catalogBook: null, libraryBook: null };

  const wantsWb =
    variant === 'wb' || /\b(wb|workbook|ish\s+daftari|mashq\s+daftari)\b/i.test(bookQuery);
  const wantsSb =
    variant === 'sb' || /\b(sb|student['’`]?s?\s*book)\b/i.test(bookQuery);

  const qTokens = cleanQuery.split(/\s+/).filter((t) => t.length >= 1);

  let bestCat: { book: CatalogBookDefinition; score: number } | null = null;
  for (const cb of CATALOG_BOOKS) {
    const haystack = normalizeUzText(`${cb.title} ${cb.shortTitle} ${cb.slug} ${cb.series} ${cb.level}`);
    let score = Math.max(
      diceSimilarity(cleanQuery, cb.title),
      diceSimilarity(cleanQuery, cb.shortTitle),
      diceSimilarity(cleanQuery, cb.slug.replace(/-/g, ' '))
    );
    if (haystack.includes(cleanQuery)) score = Math.max(score, 0.95);
    if (qTokens.length > 0) {
      const matched = qTokens.filter((t) => haystack.includes(t)).length;
      score = Math.max(score, (matched / qTokens.length) * 0.92);
    }
    if (wantsWb && cb.bookRole === 'workbook') score += 0.14;
    if (wantsSb && cb.bookRole !== 'workbook') score += 0.08;
    if (!bestCat || score > bestCat.score) {
      bestCat = { book: cb, score };
    }
  }

  let matchedCatalog = bestCat && bestCat.score >= 0.45 ? bestCat.book : null;
  if (matchedCatalog && wantsWb && matchedCatalog.bookRole !== 'workbook') {
    const paired = getPairedCatalogBook(matchedCatalog.slug);
    if (paired && paired.bookRole === 'workbook') matchedCatalog = paired;
  } else if (matchedCatalog && wantsSb && matchedCatalog.bookRole === 'workbook') {
    const paired = getPairedCatalogBook(matchedCatalog.slug);
    if (paired && paired.bookRole !== 'workbook') matchedCatalog = paired;
  }

  let bestLib: { book: LibraryBookCandidate; score: number } | null = null;
  for (const lb of libraryBooks) {
    const t = normalizeUzText(lb.title || '');
    if (!t) continue;
    let score = diceSimilarity(cleanQuery, t);
    if (t.includes(cleanQuery) || cleanQuery.includes(t)) score = Math.max(score, 0.92);
    if (qTokens.length > 0) {
      const matched = qTokens.filter((tok) => t.includes(tok)).length;
      score = Math.max(score, (matched / qTokens.length) * 0.94);
    }
    if (!bestLib || score > bestLib.score) {
      bestLib = { book: lb, score };
    }
  }

  return {
    catalogBook: matchedCatalog,
    libraryBook: bestLib && bestLib.score >= 0.5 ? bestLib.book : null,
  };
}

export async function openBookInReader(
  params: {
    teacherId: string;
    bookQuery: string;
    page?: number | null;
    unitNumber?: number | null;
    variant?: 'sb' | 'wb';
  },
  deps?: OpenBookInReaderDeps
): Promise<OpenBookInReaderResult> {
  const bookQuery = String(params.bookQuery || '').trim();
  const loadTeacherBooks =
    deps?.loadTeacherBooks ||
    (async (teacherId: string): Promise<LibraryBookCandidate[]> => {
      if (!isUUID(teacherId)) return [];
      const rows = await sbOptionalGet(
        `library_books?teacher_id=eq.${encodeURIComponent(teacherId)}&select=id,title,catalog_slug,file_path,page_offset,book_category,group_id&limit=60`
      );
      return Array.isArray(rows)
        ? rows.map((r: any) => ({ ...r, r2_key: r.r2_key || r.file_path, file_url: r.file_url || r.file_path }))
        : [];
    });

  const loadCatalogOffsets =
    deps?.loadCatalogOffsets ||
    (async (): Promise<Record<string, number>> => {
      const rows = await sbOptionalGet('catalog_books?select=slug,page_offset&limit=30');
      const map: Record<string, number> = {};
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r?.slug) map[String(r.slug)] = Math.trunc(Number(r.page_offset) || 0);
        }
      }
      return map;
    });

  const [teacherBooks, catalogOffsets] = await Promise.all([
    loadTeacherBooks(params.teacherId).catch(() => []),
    loadCatalogOffsets().catch(() => ({} as Record<string, number>)),
  ]);

  const { catalogBook, libraryBook } = matchCatalogOrLibraryBook(
    bookQuery,
    teacherBooks,
    params.variant
  );

  if (!catalogBook && !libraryBook) {
    return {
      ok: false,
      clientAction: null,
      summaryText: `"${bookQuery}" nomli darslik katalog yoki kutubxonada topilmadi.`,
      actionCard: {
        tool: 'open_book_in_reader',
        ok: false,
        title: 'Kitob topilmadi',
        detail: `"${bookQuery}" bo‘yicha mos kitob aniqlanmadi.`,
      },
      thinkingStep: {
        label: 'Darslik qidirildi',
        detail: `"${bookQuery}" topilmadi`,
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const catalogSlug = catalogBook?.slug || strVal(libraryBook?.catalog_slug);
  const bookTitle = catalogBook?.title || strVal(libraryBook?.title) || bookQuery;
  const pageOffset =
    catalogSlug && catalogOffsets[catalogSlug] !== undefined
      ? catalogOffsets[catalogSlug]
      : Number.isFinite(Number(libraryBook?.page_offset))
      ? Math.trunc(Number(libraryBook?.page_offset))
      : catalogBook?.defaultPageOffset ?? 0;

  let resolvedUnitNumber =
    params.unitNumber && Number(params.unitNumber) >= 1 ? Math.floor(Number(params.unitNumber)) : null;
  let resolvedUnitTitle = '';
  let printedPage =
    params.page && Number(params.page) >= 1 ? Math.floor(Number(params.page)) : 0;

  if (catalogBook) {
    if (resolvedUnitNumber && !printedPage) {
      const foundUnit = catalogBook.units.find((u) => u.unitNumber === resolvedUnitNumber);
      if (foundUnit) {
        printedPage = foundUnit.pageStart;
        resolvedUnitTitle = `${foundUnit.code}: ${foundUnit.title}`;
      }
    }
    if (!printedPage) {
      printedPage = catalogBook.units[0]?.pageStart || 1;
    }
    const resolvedCtx = resolveUnitContextForPrintedPage(catalogBook, printedPage, pageOffset);
    if (resolvedCtx) {
      if (!resolvedUnitNumber && resolvedCtx.unitNumber) {
        resolvedUnitNumber = resolvedCtx.unitNumber;
      }
      if (!resolvedUnitTitle && resolvedCtx.unitTitle) {
        resolvedUnitTitle = resolvedCtx.unitTitle;
      }
    }
  } else if (!printedPage) {
    printedPage = 1;
  }

  const pdfPage = computePdfPage(printedPage, pageOffset);
  const storagePath = strVal(libraryBook?.r2_key) || catalogBook?.r2Key || '';
  const fileUrl = strVal(libraryBook?.file_url);
  const bookId = strVal(libraryBook?.id) || (catalogSlug ? `catalog:${catalogSlug}` : 'book');
  const resolvedVariant: 'sb' | 'wb' =
    params.variant || (catalogBook?.bookRole === 'workbook' ? 'wb' : 'sb');
  const unitContext = catalogBook
    ? resolveUnitContextForPrintedPage(catalogBook, printedPage, pageOffset)
    : null;

  const clientAction: ClientUiAction = {
    type: 'open_book_reader',
    bookId,
    catalogSlug,
    bookTitle,
    page: pdfPage,
    printedPage,
    unitNumber: resolvedUnitNumber,
    unitTitle: resolvedUnitTitle,
    variant: resolvedVariant,
    pageOffset,
    storagePath,
    fileUrl,
    unitContext,
  };

  const targetDesc = resolvedUnitNumber
    ? `Unit ${resolvedUnitNumber} (${printedPage}-bet)`
    : `${printedPage}-bet`;

  return {
    ok: true,
    clientAction,
    summaryText: `${bookTitle} — ${targetDesc} ekraningizda ochildi.`,
    actionCard: {
      tool: 'open_book_in_reader',
      ok: true,
      title: `Darslik ochildi · ${bookTitle}`,
      detail: `${targetDesc} HD readerda ochildi`,
      bookId,
      catalogSlug,
      page: pdfPage,
      printedPage,
      unitNumber: resolvedUnitNumber,
    },
    thinkingStep: {
      label: `${bookTitle} ekranda ochildi`,
      detail: targetDesc,
      kind: 'tool',
      status: 'done',
    },
  };
}

// --- Absence chat context classifier & inspector ---

export interface AbsenceReasonMatch {
  hasReason: boolean;
  category: 'illness' | 'late' | 'family' | 'travel' | 'excuse_other' | 'none';
  labelUz: string;
}

const ABSENCE_REASON_RULES: Array<{
  category: AbsenceReasonMatch['category'];
  labelUz: string;
  re: RegExp;
}> = [
  {
    category: 'illness',
    labelUz: 'Sog‘lig‘i (kasallik)',
    re: /(kasal|harorat|isitma|shamolla|shifoxona|shifokor|doktor|dori|boshim\s+og['’`]?ri|tobim\s+yo['’`]?q|mazam\s+yo['’`]?q|sick|fever|hospital|боле|температур)/i,
  },
  {
    category: 'late',
    labelUz: 'Kechikish / yo‘lda',
    re: /(kechik|yo['’`]?ldaman|probka|tirband|ulgurmay|birozdan\s+keyin|late|traffic|опозда)/i,
  },
  {
    category: 'family',
    labelUz: 'Oilaviy sabab / tadbir',
    re: /(to['’`]?y|maraka|oilaviy|uy\s+ishi|mehmon|onam|otam|family|wedding|семейн)/i,
  },
  {
    category: 'travel',
    labelUz: 'Safar / shahar tashqarisida',
    re: /(safar|qishloq|viloyat|ketdik|yo['’`]?lga\s+chiq|travel|trip|уехал)/i,
  },
  {
    category: 'excuse_other',
    labelUz: 'Oldindan ogohlantirgan',
    re: /(kela\s*olmay|kelolmay|bora\s*olmay|qatnasha\s*olmay|uzr\s+ustoz|sababli|javob\s+bersangiz|can['’`]?t\s+come|absent|не\s+смогу\s+прийти)/i,
  },
];

export function classifyAbsenceReason(text: string): AbsenceReasonMatch {
  const clean = String(text || '').trim();
  if (!clean) return { hasReason: false, category: 'none', labelUz: 'Sabab yozilmagan' };
  for (const rule of ABSENCE_REASON_RULES) {
    if (rule.re.test(clean)) {
      return { hasReason: true, category: rule.category, labelUz: rule.labelUz };
    }
  }
  return { hasReason: false, category: 'none', labelUz: 'Sabab yozilmagan' };
}

export interface ChatMessageLite {
  id: string;
  sender_user_id: string;
  sender_name?: string;
  content: string;
  created_at: string;
  channel: 'group' | 'dm';
}

export interface StudentAbsenceInspectionItem {
  studentId: string;
  studentName: string;
  hasPriorReason: boolean;
  reasonCategory: AbsenceReasonMatch['category'];
  reasonLabelUz: string;
  evidenceText: string;
  evidenceTimestamp: string;
  channel: 'group' | 'dm' | 'none';
  shouldMessage: boolean;
}

export interface InspectAbsenceDeps {
  loadTeacherGroups?: (teacherId: string) => Promise<ChatToolGroupRow[]>;
  loadGroupStudents?: (groupIds: string[]) => Promise<ChatToolStudentRow[]>;
  loadRecentGroupMessages?: (groupId: string, sinceIso: string) => Promise<ChatMessageLite[]>;
  loadRecentDirectMessages?: (
    teacherId: string,
    studentIds: string[],
    sinceIso: string
  ) => Promise<ChatMessageLite[]>;
}

export interface InspectAbsenceResult {
  ok: boolean;
  groupId: string;
  groupName: string;
  checkedCount: number;
  studentsWithReason: StudentAbsenceInspectionItem[];
  studentsWithoutReason: StudentAbsenceInspectionItem[];
  items: StudentAbsenceInspectionItem[];
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}

export async function inspectStudentAbsenceContext(
  params: {
    teacherId: string;
    groupQuery: string;
    studentNames?: string[];
    hoursBack?: number;
  },
  deps?: InspectAbsenceDeps
): Promise<InspectAbsenceResult> {
  const hoursBack = Math.max(6, Math.min(168, Number(params.hoursBack) || 48));
  const sinceIso = new Date(Date.now() - hoursBack * 3600 * 1000).toISOString();

  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const loadGroupStudents = deps?.loadGroupStudents || defaultLoadGroupStudents;

  const loadRecentGroupMessages =
    deps?.loadRecentGroupMessages ||
    (async (groupId: string, since: string): Promise<ChatMessageLite[]> => {
      if (!isUUID(groupId)) return [];
      const rows = await sbOptionalGet(
        `group_contextual_messages?group_id=eq.${encodeURIComponent(groupId)}&is_deleted=eq.false&created_at=gte.${encodeURIComponent(since)}&select=message_id,sender_user_id,message_text,created_at&order=created_at.desc&limit=120`
      );
      if (!Array.isArray(rows)) return [];
      return rows.map((r: any) => ({
        id: strVal(r.message_id || r.id),
        sender_user_id: strVal(r.sender_user_id),
        content: strVal(r.message_text || r.content),
        created_at: strVal(r.created_at),
        channel: 'group' as const,
      }));
    });

  const loadRecentDirectMessages =
    deps?.loadRecentDirectMessages ||
    (async (teacherId: string, studentIds: string[], since: string): Promise<ChatMessageLite[]> => {
      if (!isUUID(teacherId) || studentIds.length === 0) return [];
      const validIds = studentIds.filter((id) => isUUID(id));
      if (validIds.length === 0) return [];
      const convRows = await sbOptionalGet(
        `direct_conversations?or=(user_low_id.eq.${encodeURIComponent(teacherId)},user_high_id.eq.${encodeURIComponent(teacherId)})&select=conversation_id,user_low_id,user_high_id&limit=100`
      );
      if (!Array.isArray(convRows) || convRows.length === 0) return [];
      const studentSet = new Set(validIds);
      const relevantConvIds = convRows
        .filter((c: any) => studentSet.has(strVal(c.user_low_id)) || studentSet.has(strVal(c.user_high_id)))
        .map((c: any) => strVal(c.conversation_id || c.id))
        .filter(Boolean);
      if (relevantConvIds.length === 0) return [];
      const dmRows = await sbOptionalGet(
        `direct_messages?conversation_id=in.(${relevantConvIds.map((id) => encodeURIComponent(id)).join(',')})&is_deleted=eq.false&created_at=gte.${encodeURIComponent(since)}&select=message_id,sender_user_id,message_text,created_at&order=created_at.desc&limit=120`
      );
      if (!Array.isArray(dmRows)) return [];
      return dmRows.map((r: any) => ({
        id: strVal(r.message_id || r.id),
        sender_user_id: strVal(r.sender_user_id),
        content: strVal(r.message_text || r.content),
        created_at: strVal(r.created_at),
        channel: 'dm' as const,
      }));
    });

  const groups = await loadTeacherGroups(params.teacherId);
  const matchedGroup = fuzzyMatchGroup(params.groupQuery, groups) || groups[0] || null;
  if (!matchedGroup) {
    return {
      ok: false,
      groupId: '',
      groupName: params.groupQuery || 'Guruh',
      checkedCount: 0,
      studentsWithReason: [],
      studentsWithoutReason: [],
      items: [],
      summaryText: 'Tekshirish uchun mos guruh topilmadi.',
      actionCard: {
        tool: 'inspect_student_absence_context',
        ok: false,
        title: 'Chat tekshiruvi: guruh topilmadi',
        detail: `"${params.groupQuery}" guruhi aniqlanmadi.`,
      },
      thinkingStep: {
        label: 'Guruh chatlari tekshirildi',
        detail: 'Mos guruh topilmadi',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const allStudents = await loadGroupStudents([matchedGroup.group_id]);
  let targetStudents = allStudents;
  const requestedNames = Array.isArray(params.studentNames)
    ? params.studentNames.map((n) => String(n || '').trim()).filter(Boolean)
    : [];

  if (requestedNames.length > 0) {
    const matchedList: ChatToolStudentRow[] = [];
    const seen = new Set<string>();
    for (const qName of requestedNames) {
      const st = fuzzyMatchStudent(qName, allStudents, matchedGroup.group_id);
      if (st && !seen.has(st.student_id)) {
        seen.add(st.student_id);
        matchedList.push(st);
      }
    }
    if (matchedList.length > 0) targetStudents = matchedList;
  }

  const [groupMsgs, dmMsgs] = await Promise.all([
    loadRecentGroupMessages(matchedGroup.group_id, sinceIso).catch(() => []),
    loadRecentDirectMessages(
      params.teacherId,
      targetStudents.map((s) => s.student_id),
      sinceIso
    ).catch(() => []),
  ]);

  const allMsgs = [...dmMsgs, ...groupMsgs].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );

  const items: StudentAbsenceInspectionItem[] = targetStudents.map((student) => {
    const firstToken = normalizeUzText(student.full_name).split(' ')[0] || '';
    const studentMsgs = allMsgs.filter((m) => {
      if (m.sender_user_id === student.student_id) return true;
      if (m.sender_name && normalizeUzText(m.sender_name) === normalizeUzText(student.full_name)) {
        return true;
      }
      if (
        m.channel === 'group' &&
        firstToken.length >= 3 &&
        normalizeUzText(m.content).includes(firstToken)
      ) {
        return true;
      }
      return false;
    });

    let matchedMsg: ChatMessageLite | null = null;
    let matchedReason: AbsenceReasonMatch = {
      hasReason: false,
      category: 'none',
      labelUz: 'Sabab yozilmagan',
    };

    for (const msg of studentMsgs) {
      const cls = classifyAbsenceReason(msg.content);
      if (cls.hasReason) {
        matchedMsg = msg;
        matchedReason = cls;
        break;
      }
    }

    return {
      studentId: student.student_id,
      studentName: student.full_name,
      hasPriorReason: matchedReason.hasReason,
      reasonCategory: matchedReason.category,
      reasonLabelUz: matchedReason.labelUz,
      evidenceText: matchedMsg ? matchedMsg.content.slice(0, 260) : '',
      evidenceTimestamp: matchedMsg ? matchedMsg.created_at : '',
      channel: matchedMsg ? matchedMsg.channel : 'none',
      shouldMessage: !matchedReason.hasReason,
    };
  });

  const studentsWithReason = items.filter((i) => i.hasPriorReason);
  const studentsWithoutReason = items.filter((i) => !i.hasPriorReason);

  const detailParts: string[] = [];
  if (studentsWithReason.length > 0) {
    detailParts.push(
      `Sabab yozgan (${studentsWithReason.length}): ${studentsWithReason
        .map((s) => `${s.studentName} (${s.reasonLabelUz})`)
        .join(', ')}`
    );
  }
  if (studentsWithoutReason.length > 0) {
    detailParts.push(
      `Xabar qoldirmagan (${studentsWithoutReason.length}): ${studentsWithoutReason
        .map((s) => s.studentName)
        .join(', ')}`
    );
  }

  const summaryText =
    detailParts.join(' · ') || `${matchedGroup.group_code} bo‘yicha so‘nggi 48 soatda sababli xabar topilmadi.`;

  return {
    ok: true,
    groupId: matchedGroup.group_id,
    groupName: matchedGroup.group_code,
    checkedCount: items.length,
    studentsWithReason,
    studentsWithoutReason,
    items,
    summaryText,
    actionCard: {
      tool: 'inspect_student_absence_context',
      ok: true,
      title: `Chat tarixi tekshirildi · ${matchedGroup.group_code}`,
      detail: summaryText,
      withReasonCount: studentsWithReason.length,
      withoutReasonCount: studentsWithoutReason.length,
    },
    thinkingStep: {
      label: `${matchedGroup.group_code} so‘nggi 48 soatlik chat tarixi tekshirildi`,
      detail: summaryText,
      kind: 'tool',
      status: 'done',
    },
  };
}

// --- Send Message to Chat (Group / Student DM / Staff DM) ---

export interface ChatRecipientUser {
  id: string;
  full_name: string;
  user_code?: string;
  role?: string;
}

export interface SendMessageToolDeps {
  loadTeacherGroups?: (teacherId: string) => Promise<ChatToolGroupRow[]>;
  loadGroupStudents?: (groupIds: string[]) => Promise<ChatToolStudentRow[]>;
  loadUsers?: (roleFilter?: string[]) => Promise<ChatRecipientUser[]>;
  insertGroupMessage?: (params: {
    groupId: string;
    senderId: string;
    content: string;
  }) => Promise<{ id: string; createdAt: string } | null>;
  insertDirectMessage?: (params: {
    senderId: string;
    recipientId: string;
    content: string;
  }) => Promise<{ id: string; conversationId: string; createdAt: string } | null>;
  broadcast?: (event: string, payload: Record<string, any>) => void;
}

export interface SendMessageToolResult {
  ok: boolean;
  targetType: 'group' | 'student' | 'staff';
  targetLabel: string;
  messageId: string;
  groupId?: string;
  conversationId?: string;
  recipientId?: string;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}

async function ensureAndInsertDirectMessageDefault(params: {
  senderId: string;
  recipientId: string;
  content: string;
}): Promise<{ id: string; conversationId: string; createdAt: string } | null> {
  if (!isUUID(params.senderId) || !isUUID(params.recipientId)) return null;
  const [lowId, highId] =
    params.senderId <= params.recipientId
      ? [params.senderId, params.recipientId]
      : [params.recipientId, params.senderId];
  const nowIso = new Date().toISOString();

  const existing = await sbOptionalGet(
    `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
  );
  let convId = Array.isArray(existing) && existing[0]?.conversation_id ? strVal(existing[0].conversation_id) : '';
  if (!convId) {
    const createdConv = await sbRest(
      'POST',
      'direct_conversations',
      {
        user_low_id: lowId,
        user_high_id: highId,
        last_message_at: nowIso,
      },
      'return=representation'
    );
    const row = Array.isArray(createdConv.data) ? createdConv.data[0] : createdConv.data;
    convId = strVal(row?.conversation_id || row?.id);
  }
  if (!convId) return null;

  const inserted = await sbRest(
    'POST',
    'direct_messages',
    {
      conversation_id: convId,
      sender_user_id: params.senderId,
      recipient_user_id: params.recipientId,
      message_type: 'text',
      message_text: params.content,
    },
    'return=representation'
  );
  const msgRow = Array.isArray(inserted.data) ? inserted.data[0] : inserted.data;
  const msgId = strVal(msgRow?.message_id || msgRow?.id);
  if (!inserted.ok || !msgId) return null;

  await sbRest(
    'PATCH',
    `direct_conversations?conversation_id=eq.${encodeURIComponent(convId)}`,
    { last_message_at: nowIso },
    'return=minimal'
  ).catch(() => {});

  return {
    id: msgId,
    conversationId: convId,
    createdAt: strVal(msgRow?.created_at || msgRow?.sent_at) || nowIso,
  };
}

export async function sendMessageToChat(
  params: {
    teacherId: string;
    teacherName: string;
    teacherCode?: string;
    targetType: 'group' | 'student' | 'staff';
    targetQuery: string;
    messageText: string;
  },
  deps?: SendMessageToolDeps
): Promise<SendMessageToolResult> {
  const cleanText = String(params.messageText || '').trim();
  const targetQuery = String(params.targetQuery || '').trim();
  const targetType = params.targetType || 'student';

  if (!cleanText) {
    return {
      ok: false,
      targetType,
      targetLabel: targetQuery || 'Chat',
      messageId: '',
      summaryText: 'Yuboriladigan xabar matni bo‘sh.',
      actionCard: {
        tool: 'send_message_to_chat',
        ok: false,
        title: 'Xabar yuborilmadi',
        detail: 'Xabar matni ko‘rsatilmagan.',
      },
      thinkingStep: {
        label: 'Xabar yuborish tekshirildi',
        detail: 'Matn bo‘sh',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const loadGroupStudents = deps?.loadGroupStudents || defaultLoadGroupStudents;
  const broadcast = deps?.broadcast || broadcastWsEvent;

  const insertGroupMessage =
    deps?.insertGroupMessage ||
    (async ({ groupId, senderId, content }) => {
      if (!isUUID(groupId) || !isUUID(senderId)) return null;
      const payloads = [
        {
          group_id: groupId,
          sender_user_id: senderId,
          message_type: 'text',
          message_text: content,
        },
        {
          group_id: groupId,
          sender_user_id: senderId,
          message_text: content,
        },
        {
          group_id: groupId,
          sender_id: senderId,
          message_type: 'text',
          content,
        },
      ];
      for (const pl of payloads) {
        const res = await sbRest('POST', 'group_contextual_messages', pl, 'return=representation');
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        const msgId = strVal(row?.message_id || row?.id);
        if (res.ok && msgId) {
          return { id: msgId, createdAt: strVal(row?.created_at) || new Date().toISOString() };
        }
        console.warn('[chatActionTools.insertGroupMessage] attempt failed:', res.status, res.errorText?.slice(0, 140));
      }
      return null;
    });

  const insertDirectMessage = deps?.insertDirectMessage || ensureAndInsertDirectMessageDefault;

  const loadUsers =
    deps?.loadUsers ||
    (async (): Promise<ChatRecipientUser[]> => {
      const rows = await sbOptionalGet('users?select=user_id,full_name,display_code,role&limit=300');
      if (!Array.isArray(rows)) return [];
      return rows.map((u: any) => ({
        id: strVal(u.user_id || u.id),
        full_name: strVal(u.full_name || u.name),
        user_code: strVal(u.display_code || u.user_code),
        role: strVal(u.role).toLowerCase(),
      }));
    });

  if (targetType === 'group') {
    const groups = await loadTeacherGroups(params.teacherId);
    const matchedGroup = fuzzyMatchGroup(targetQuery, groups);
    if (!matchedGroup) {
      return {
        ok: false,
        targetType: 'group',
        targetLabel: targetQuery,
        messageId: '',
        summaryText: `"${targetQuery}" nomli guruh topilmadi.`,
        actionCard: {
          tool: 'send_message_to_chat',
          ok: false,
          title: 'Guruh topilmadi',
          detail: `"${targetQuery}" sizning guruhlaringiz orasida yo‘q.`,
        },
        thinkingStep: {
          label: 'Guruh chatiga yuborish',
          detail: `"${targetQuery}" topilmadi`,
          kind: 'tool',
          status: 'done',
        },
      };
    }

    const inserted = await insertGroupMessage({
      groupId: matchedGroup.group_id,
      senderId: params.teacherId,
      content: cleanText,
    });
    if (!inserted || !inserted.id) {
      return {
        ok: false,
        targetType: 'group',
        targetLabel: matchedGroup.group_code,
        messageId: '',
        groupId: matchedGroup.group_id,
        summaryText: `${matchedGroup.group_code} guruh chatiga xabar bazaga saqlanmadi — iltimos qayta urinib ko'ring.`,
        actionCard: {
          tool: 'send_message_to_chat',
          ok: false,
          title: `Xabar yuborilmadi · ${matchedGroup.group_code}`,
          detail: 'Baza xatosi sababli xabar saqlanmadi.',
          groupId: matchedGroup.group_id,
        },
        thinkingStep: {
          label: `${matchedGroup.group_code} guruhiga yuborish muvaffaqiyatsiz`,
          detail: 'Baza xatosi',
          kind: 'tool',
          status: 'done',
        },
      };
    }
    const msgId = inserted.id;
    const createdAt = inserted.createdAt || new Date().toISOString();
    const nowParts = getTashkentNow();

    broadcast('chat:message', {
      id: msgId,
      groupId: matchedGroup.group_id,
      chatKey: matchedGroup.group_code,
      senderId: params.teacherId,
      senderUuid: params.teacherId,
      senderCode: params.teacherCode || '',
      senderName: params.teacherName,
      text: cleanText,
      content: cleanText,
      type: 'text',
      createdAt,
      message: {
        id: msgId,
        chatId: matchedGroup.group_code,
        sender: params.teacherName,
        senderId: params.teacherId,
        role: 'Ustoz',
        roleCls: 'rt-main',
        mine: false,
        me: false,
        status: 'sent',
        text: cleanText,
        type: 'text',
        date: nowParts.date,
        time: nowParts.time,
        createdAt,
      },
    });

    return {
      ok: true,
      targetType: 'group',
      targetLabel: matchedGroup.group_code,
      messageId: msgId,
      groupId: matchedGroup.group_id,
      summaryText: `${matchedGroup.group_code} guruh chatiga xabar yuborildi.`,
      actionCard: {
        tool: 'send_message_to_chat',
        ok: true,
        title: `Xabar yuborildi · ${matchedGroup.group_code}`,
        detail: cleanText.slice(0, 120),
        groupId: matchedGroup.group_id,
      },
      thinkingStep: {
        label: `${matchedGroup.group_code} guruhiga xabar yuborildi`,
        detail: cleanText.slice(0, 90),
        kind: 'tool',
        status: 'done',
      },
    };
  }

  // Direct message to student or staff
  let recipient: ChatRecipientUser | null = null;
  if (targetType === 'student') {
    const groups = await loadTeacherGroups(params.teacherId);
    const students = await loadGroupStudents(groups.map((g) => g.group_id));
    const matchedStudent = fuzzyMatchStudent(targetQuery, students);
    if (matchedStudent) {
      recipient = {
        id: matchedStudent.student_id,
        full_name: matchedStudent.full_name,
        role: 'student',
      };
    }
  }

  if (!recipient) {
    const allUsers = await loadUsers();
    const cleanQ = normalizeUzText(targetQuery);
    let bestUser: { user: ChatRecipientUser; score: number } | null = null;
    for (const u of allUsers) {
      if (u.id === params.teacherId) continue;
      if (targetType === 'staff' && u.role === 'student') continue;
      const score = Math.max(
        diceSimilarity(cleanQ, u.full_name),
        u.user_code ? diceSimilarity(cleanQ, u.user_code) : 0,
        u.role && cleanQ.includes(u.role) ? 0.85 : 0
      );
      if (!bestUser || score > bestUser.score) {
        bestUser = { user: u, score };
      }
    }
    if (bestUser && bestUser.score >= 0.45) {
      recipient = bestUser.user;
    }
  }

  if (!recipient) {
    return {
      ok: false,
      targetType,
      targetLabel: targetQuery,
      messageId: '',
      summaryText: `"${targetQuery}" qabul qiluvchisi topilmadi.`,
      actionCard: {
        tool: 'send_message_to_chat',
        ok: false,
        title: 'Qabul qiluvchi topilmadi',
        detail: `"${targetQuery}" chat ro‘yxatida topilmadi.`,
      },
      thinkingStep: {
        label: 'Shaxsiy chat qidirildi',
        detail: `"${targetQuery}" topilmadi`,
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const inserted = await insertDirectMessage({
    senderId: params.teacherId,
    recipientId: recipient.id,
    content: cleanText,
  });
  if (!inserted || !inserted.id) {
    return {
      ok: false,
      messageId: '',
      targetType,
      targetLabel: recipient.full_name,
      summaryText: `${recipient.full_name} ga xabar bazaga saqlanmadi — iltimos qaytadan urinib ko'ring.`,
      actionCard: {
        tool: 'send_message_to_chat',
        ok: false,
        title: `Xabar yuborilmadi · ${recipient.full_name}`,
        detail: "Baza bilan bog'lanishda xatolik",
      },
      thinkingStep: {
        label: `${recipient.full_name} ga xabar saqlanmadi`,
        detail: "Baza xatosi",
        kind: 'tool',
        status: 'error',
      },
    };
  }
  const msgId = inserted.id;
  const convId = inserted.conversationId || '';
  const createdAt = inserted.createdAt || new Date().toISOString();
  const nowParts = getTashkentNow();
  const dmChatKey = recipient.user_code || recipient.id;

  broadcast('chat:message', {
    id: msgId,
    conversationId: convId,
    chatKey: dmChatKey,
    senderId: params.teacherId,
    senderUuid: params.teacherId,
    senderCode: params.teacherCode || '',
    senderName: params.teacherName,
    recipientId: recipient.id,
    recipientUuid: recipient.id,
    recipientCode: recipient.user_code || '',
    text: cleanText,
    content: cleanText,
    type: 'text',
    createdAt,
    message: {
      id: msgId,
      chatId: dmChatKey,
      sender: params.teacherName,
      senderId: params.teacherId,
      role: 'Ustoz',
      roleCls: 'rt-main',
      mine: false,
      me: false,
      status: 'sent',
      text: cleanText,
      type: 'text',
      date: nowParts.date,
      time: nowParts.time,
      createdAt,
    },
  });

  return {
    ok: true,
    targetType,
    targetLabel: recipient.full_name,
    messageId: msgId,
    conversationId: convId,
    recipientId: recipient.id,
    summaryText: `${recipient.full_name} bilan shaxsiy chatga xabar yuborildi.`,
    actionCard: {
      tool: 'send_message_to_chat',
      ok: true,
      title: `Shaxsiy xabar yuborildi · ${recipient.full_name}`,
      detail: cleanText.slice(0, 120),
      recipientId: recipient.id,
      conversationId: convId,
    },
    thinkingStep: {
      label: `${recipient.full_name} ga xabar yuborildi`,
      detail: cleanText.slice(0, 90),
      kind: 'tool',
      status: 'done',
    },
  };
}

// --- CEO / Director Escalation ---

export interface CeoEscalationRecord {
  id: string;
  teacher_id: string;
  teacher_name: string;
  group_name: string;
  subject: string;
  message: string;
  priority: 'normal' | 'high' | 'urgent';
  recipient_ids: string[];
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
}

export interface EscalateToCeoDeps {
  loadCeoUsers?: () => Promise<ChatRecipientUser[]>;
  insertDirectMessage?: (params: {
    senderId: string;
    recipientId: string;
    content: string;
  }) => Promise<{ id: string; conversationId: string; createdAt: string } | null>;
  insertNotification?: (params: {
    userId: string;
    title: string;
    body: string;
  }) => Promise<boolean>;
  persistEscalationRow?: (row: CeoEscalationRecord) => Promise<boolean>;
  broadcast?: (event: string, payload: Record<string, any>) => void;
}

export interface EscalateToCeoResult {
  ok: boolean;
  escalationId: string;
  ceoRecipients: Array<{ id: string; name: string; role: string }>;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}

const LOCAL_CEO_ESCALATIONS_FILE = path.resolve(process.cwd(), '.bis-ceo-escalations-store.json');

function appendLocalCeoEscalation(row: CeoEscalationRecord): void {
  const existing = readLocalJsonStore<CeoEscalationRecord[]>(LOCAL_CEO_ESCALATIONS_FILE, []);
  const list = Array.isArray(existing) ? [...existing] : [];
  list.unshift(row);
  writeLocalJsonStoreAtomic(LOCAL_CEO_ESCALATIONS_FILE, list.slice(0, 200));
}

export async function escalateToCeo(
  params: {
    teacherId: string;
    teacherName: string;
    teacherCode?: string;
    subject?: string;
    message: string;
    groupQuery?: string;
    priority?: 'normal' | 'high' | 'urgent';
  },
  deps?: EscalateToCeoDeps
): Promise<EscalateToCeoResult> {
  const cleanMessage = String(params.message || '').trim();
  const cleanSubject = String(params.subject || 'Ustozdan muhim murojaat').trim();
  const priority: 'normal' | 'high' | 'urgent' =
    params.priority === 'urgent' || params.priority === 'high' ? params.priority : 'high';
  const groupName = String(params.groupQuery || '').trim();
  const now = getTashkentNow();
  const escalationId = crypto.randomUUID();

  const loadCeoUsers =
    deps?.loadCeoUsers ||
    (async (): Promise<ChatRecipientUser[]> => {
      const rows = await sbOptionalGet(
        'users?role=in.(director,owner,super_admin,admin)&select=user_id,full_name,display_code,role&limit=10'
      );
      if (!Array.isArray(rows)) return [];
      const rank = (r: string) =>
        r === 'director' || r === 'owner' ? 0 : r === 'super_admin' ? 1 : 2;
      return rows
        .map((u: any) => ({
          id: strVal(u.user_id || u.id),
          full_name: strVal(u.full_name || u.name || 'Rahbar'),
          user_code: strVal(u.display_code || u.user_code),
          role: strVal(u.role).toLowerCase(),
        }))
        .sort((a, b) => rank(a.role || '') - rank(b.role || ''));
    });

  const insertDirectMessage = deps?.insertDirectMessage || ensureAndInsertDirectMessageDefault;
  const broadcast = deps?.broadcast || broadcastWsEvent;

  const insertNotification =
    deps?.insertNotification ||
    (async ({ userId, title, body }) => {
      if (!isUUID(userId)) return false;
      const res = await sbRest(
        'POST',
        'notifications',
        {
          id: crypto.randomUUID(),
          user_id: userId,
          type: 'ceo_escalation',
          title,
          body,
          is_read: false,
          created_at: new Date().toISOString(),
        },
        'return=minimal'
      );
      return Boolean(res.ok);
    });

  const persistEscalationRow =
    deps?.persistEscalationRow ||
    (async (row: CeoEscalationRecord) => {
      const res = await sbRest(
        'POST',
        'ceo_escalations',
        {
          escalation_id: row.id,
          reported_by_user_id: isUUID(row.teacher_id) ? row.teacher_id : null,
          ceo_user_id: row.recipient_ids[0] && isUUID(row.recipient_ids[0]) ? row.recipient_ids[0] : null,
          category: 'teacher_escalation',
          urgency: row.priority === 'urgent' ? 'critical' : row.priority,
          summary: row.subject,
          details: `${row.teacher_name}${row.group_name ? ` (${row.group_name})` : ''}: ${row.message}`,
          status: row.status,
          created_at: row.created_at,
        },
        'return=minimal'
      );
      if (!res.ok) {
        appendLocalCeoEscalation(row);
        return false;
      }
      return true;
    });

  const ceoUsers = await loadCeoUsers();
  const targets = ceoUsers.slice(0, 3);
  const formattedBody = [
    `[CEO murojaat · ${now.date} ${now.time}]`,
    `Ustoz: ${params.teacherName}`,
    groupName ? `Guruh: ${groupName}` : '',
    `Mavzu: ${cleanSubject}`,
    `Xabar: ${cleanMessage}`,
  ]
    .filter(Boolean)
    .join('\n');

  const escalationRow: CeoEscalationRecord = {
    id: escalationId,
    teacher_id: params.teacherId,
    teacher_name: params.teacherName,
    group_name: groupName,
    subject: cleanSubject,
    message: cleanMessage,
    priority,
    recipient_ids: targets.map((t) => t.id),
    status: 'open',
    created_at: new Date().toISOString(),
  };

  await persistEscalationRow(escalationRow).catch(() => {
    appendLocalCeoEscalation(escalationRow);
  });

  for (const ceo of targets) {
    const dmRes = await insertDirectMessage({
      senderId: params.teacherId,
      recipientId: ceo.id,
      content: formattedBody,
    }).catch(() => null);

    await insertNotification({
      userId: ceo.id,
      title: `Rahbarga murojaat: ${cleanSubject}`,
      body: `${params.teacherName}${groupName ? ` (${groupName})` : ''}: ${cleanMessage.slice(0, 220)}`,
    }).catch(() => false);

    const ceoChatKey = ceo.user_code || ceo.id;
    const dmMsgId = dmRes?.id || crypto.randomUUID();
    const dmCreatedAt = dmRes?.createdAt || new Date().toISOString();

    broadcast('chat:message', {
      id: dmMsgId,
      conversationId: dmRes?.conversationId || '',
      chatKey: ceoChatKey,
      senderId: params.teacherId,
      senderUuid: params.teacherId,
      senderCode: params.teacherCode || '',
      senderName: params.teacherName,
      recipientId: ceo.id,
      recipientUuid: ceo.id,
      recipientCode: ceo.user_code || '',
      text: formattedBody,
      content: formattedBody,
      type: 'text',
      createdAt: dmCreatedAt,
      message: {
        id: dmMsgId,
        chatId: ceoChatKey,
        sender: params.teacherName,
        senderId: params.teacherId,
        role: 'Ustoz',
        roleCls: 'rt-main',
        mine: false,
        me: false,
        status: 'sent',
        text: formattedBody,
        type: 'text',
        date: now.date,
        time: now.time,
        createdAt: dmCreatedAt,
      },
    });

    broadcast('notification:new', {
      userId: ceo.id,
      type: 'ceo_escalation',
      title: `Rahbarga murojaat: ${cleanSubject}`,
      body: `${params.teacherName}: ${cleanMessage.slice(0, 180)}`,
      escalationId,
      priority,
      createdAt: escalationRow.created_at,
    });
  }

  broadcast('ceo:escalation', {
    escalationId,
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    groupName,
    subject: cleanSubject,
    message: cleanMessage,
    priority,
    recipientIds: targets.map((t) => t.id),
    createdAt: escalationRow.created_at,
  });

  const recipientNames = targets.map((t) => t.full_name).join(', ') || 'Rahbariyat';
  const summaryText = `Murojaatingiz ${recipientNames} ga shaxsiy chat va tezkor bildirishnoma orqali yetkazildi.`;

  return {
    ok: true,
    escalationId,
    ceoRecipients: targets.map((t) => ({ id: t.id, name: t.full_name, role: t.role || 'director' })),
    summaryText,
    actionCard: {
      tool: 'escalate_to_ceo',
      ok: true,
      title: `CEO / Rahbariyatga yetkazildi`,
      detail: `${recipientNames} · ${cleanSubject}`,
      escalationId,
      priority,
    },
    thinkingStep: {
      label: 'CEO / Rahbariyatga xabar va bildirishnoma yuborildi',
      detail: `${recipientNames} · ${cleanSubject}`,
      kind: 'tool',
      status: 'done',
    },
  };
}

// ============================================================================
// 4. Autonomous Workspace Agent Tools (Navigate, Risk/Debtors, Homework, Open Chat)
// ============================================================================

export function navigateWorkspaceTool(params: {
  destination: string;
  groupQuery?: string;
}): {
  ok: boolean;
  clientAction: ClientUiAction | null;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
} {
  const resolved = resolveWorkspaceRouteTarget(params.destination);
  if (!resolved) {
    return {
      ok: false,
      clientAction: null,
      summaryText: `"${params.destination}" bo'limi topilmadi.`,
      actionCard: {
        tool: 'navigate_workspace',
        ok: false,
        title: "Bo'lim topilmadi",
        detail: `"${params.destination}" sahifasi aniqlanmadi.`,
      },
      thinkingStep: {
        label: "Sahifa manzili qidirildi",
        detail: `"${params.destination}" topilmadi`,
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const groupQuery = String(params.groupQuery || '').trim();
  const clientAction: ClientUiAction = {
    type: 'navigate_route',
    path: resolved.path,
    labelUz: resolved.labelUz,
    sectionKey: resolved.sectionKey,
    ...(groupQuery ? { groupQuery } : {}),
  };

  return {
    ok: true,
    clientAction,
    summaryText: `${resolved.labelUz} sahifasi ochildi${groupQuery ? ` (${groupQuery})` : ''}.`,
    actionCard: {
      tool: 'navigate_workspace',
      ok: true,
      title: `Sahifa ochildi · ${resolved.labelUz}`,
      detail: groupQuery ? `${groupQuery} guruhi bilan ochildi` : `${resolved.labelUz} bo'limiga o'tildi`,
      path: resolved.path,
    },
    thinkingStep: {
      label: `${resolved.labelUz} sahifasiga o'tildi`,
      detail: groupQuery || resolved.path,
      kind: 'tool',
      status: 'done',
    },
  };
}

export interface RiskAndDebtorsDeps {
  loadTeacherGroups?: (teacherId: string) => Promise<ChatToolGroupRow[]>;
  loadEnrollments?: (groupIds: string[]) => Promise<Array<Record<string, any>>>;
  loadUsers?: (userIds: string[]) => Promise<Array<Record<string, any>>>;
  loadPayments?: (studentIds: string[]) => Promise<Array<Record<string, any>>>;
}

export interface RiskAndDebtorsResult {
  ok: boolean;
  totalStudents: number;
  debtors: Array<{ studentId: string; fullName: string; groupCode: string; debtAmount: number }>;
  riskStudents: Array<{ studentId: string; fullName: string; groupCode: string; statusTag: string }>;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}

export async function analyzeGroupRisksAndDebtors(
  params: {
    teacherId: string;
    groupQuery?: string;
    focus?: 'all' | 'debtors' | 'risk' | 'attendance';
  },
  deps?: RiskAndDebtorsDeps
): Promise<RiskAndDebtorsResult> {
  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const loadEnrollments =
    deps?.loadEnrollments ||
    (async (groupIds: string[]) => {
      const validIds = groupIds.filter((id) => isUUID(id));
      if (validIds.length === 0) return [];
      return await sbOptionalGet(
        `group_enrollments?group_id=in.(${validIds.join(',')})&select=group_id,student_id,status_tag,debt_amount_som,payment_status,rolling_rating_pct,is_xavf_flagged,is_nazorat_flagged,is_red_list&limit=350`
      );
    });
  const loadUsers =
    deps?.loadUsers ||
    (async (userIds: string[]) => {
      const validIds = userIds.filter((id) => isUUID(id)).slice(0, 200);
      if (validIds.length === 0) return [];
      return await sbOptionalGet(
        `users?user_id=in.(${validIds.join(',')})&select=user_id,full_name&limit=200`
      );
    });
  const loadPayments =
    deps?.loadPayments ||
    (async (studentIds: string[]) => {
      const validIds = studentIds.filter((id) => isUUID(id)).slice(0, 200);
      if (validIds.length === 0) return [];
      return await sbOptionalGet(
        `student_tuition_payments?student_id=in.(${validIds.join(',')})&payment_status=in.(overdue,unpaid,debt,pending)&select=student_id,group_id,expected_amount_som,paid_amount_som,payment_status&limit=250`
      );
    });

  const groups = await loadTeacherGroups(params.teacherId);
  const matchedGroup = params.groupQuery ? fuzzyMatchGroup(params.groupQuery, groups) : null;
  const targetGroups = matchedGroup ? [matchedGroup] : groups;

  if (targetGroups.length === 0) {
    return {
      ok: false,
      totalStudents: 0,
      debtors: [],
      riskStudents: [],
      summaryText: 'Tekshirish uchun faol guruh topilmadi.',
      actionCard: {
        tool: 'analyze_group_risks_and_debtors',
        ok: false,
        title: 'Guruh tahlili',
        detail: 'Faol guruh topilmadi',
      },
      thinkingStep: {
        label: 'Guruh va qarzdorlar tekshirildi',
        detail: 'Faol guruh topilmadi',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const groupCodeMap = new Map<string, string>();
  for (const g of targetGroups) groupCodeMap.set(g.group_id, g.group_code);

  const enrollments = await loadEnrollments(targetGroups.map((g) => g.group_id));
  const studentIds = Array.from(
    new Set(enrollments.map((e) => strVal(e.student_id)).filter(Boolean))
  );
  const [users, payments] = await Promise.all([
    loadUsers(studentIds),
    loadPayments(studentIds),
  ]);

  const nameMap = new Map<string, string>();
  for (const u of users) nameMap.set(strVal(u.user_id || u.id), firstNonEmpty(u.full_name, "O'quvchi"));

  const paymentDebtByStudent = new Map<string, number>();
  for (const p of payments) {
    const sid = strVal(p.student_id);
    if (!sid) continue;
    const due = Math.max(0, Number(p.expected_amount_som || 0) - Number(p.paid_amount_som || 0));
    paymentDebtByStudent.set(sid, (paymentDebtByStudent.get(sid) || 0) + due);
  }

  const debtors: Array<{ studentId: string; fullName: string; groupCode: string; debtAmount: number }> = [];
  const riskStudents: Array<{ studentId: string; fullName: string; groupCode: string; statusTag: string }> = [];

  for (const e of enrollments) {
    const sid = strVal(e.student_id);
    const gid = strVal(e.group_id);
    const fullName = nameMap.get(sid) || "O'quvchi";
    const groupCode = groupCodeMap.get(gid) || gid;
    const statusTag = strVal(e.status_tag).toLowerCase();
    const payStatus = strVal(e.payment_status).toLowerCase();
    const rawDebt = Math.max(
      Number(e.debt_amount_som || 0),
      paymentDebtByStudent.get(sid) || 0
    );

    if (rawDebt > 0 || statusTag === 'debtor' || payStatus === 'debtor' || payStatus === 'overdue_locked') {
      debtors.push({ studentId: sid, fullName, groupCode, debtAmount: rawDebt });
    }
    if (
      Boolean(e.is_xavf_flagged || e.is_nazorat_flagged || e.is_red_list) ||
      statusTag === 'red_list' ||
      statusTag === 'at_risk' ||
      statusTag === 'warning' ||
      statusTag === 'needs_support'
    ) {
      riskStudents.push({ studentId: sid, fullName, groupCode, statusTag: e.is_red_list ? 'red_list' : (statusTag || 'at_risk') });
    }
  }

  const scopeLabel = matchedGroup ? matchedGroup.group_code : `${targetGroups.length} ta guruh`;
  const detailLine = `${enrollments.length} ta o'quvchi tekshirildi · ${debtors.length} ta qarzdor · ${riskStudents.length} ta xavf ostida`;

  return {
    ok: true,
    totalStudents: enrollments.length,
    debtors: debtors.slice(0, 25),
    riskStudents: riskStudents.slice(0, 25),
    summaryText: `${scopeLabel} tahlili: ${detailLine}.`,
    actionCard: {
      tool: 'analyze_group_risks_and_debtors',
      ok: true,
      title: `Xavf va qarzdorlar tahlili · ${scopeLabel}`,
      detail: detailLine,
      debtorsCount: debtors.length,
      riskCount: riskStudents.length,
    },
    thinkingStep: {
      label: `${scopeLabel} bo'yicha xavf va qarzdorlar tekshirildi`,
      detail: detailLine,
      kind: 'tool',
      status: 'done',
    },
  };
}

export interface CreateHomeworkToolDeps {
  loadTeacherGroups?: (teacherId: string) => Promise<ChatToolGroupRow[]>;
  insertHomeworkRow?: (row: Record<string, any>) => Promise<boolean>;
  broadcast?: (event: string, payload: Record<string, any>) => void;
}

export async function createHomeworkAssignmentTool(
  params: {
    teacherId: string;
    groupQuery?: string;
    title: string;
    description: string;
    unitNumber?: number;
    dueDate?: string;
    tasks?: string[];
  },
  deps?: CreateHomeworkToolDeps
): Promise<{
  ok: boolean;
  assignmentId: string;
  groupName: string;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}> {
  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const broadcast = deps?.broadcast || broadcastWsEvent;
  const insertHomeworkRow =
    deps?.insertHomeworkRow ||
    (async (row: Record<string, any>) => {
      const res = await sbRest('POST', 'homework_assignments', row, 'return=minimal');
      return Boolean(res.ok);
    });

  const groups = await loadTeacherGroups(params.teacherId);
  const matchedGroup = fuzzyMatchGroup(params.groupQuery || '', groups) || groups[0] || null;
  if (!matchedGroup) {
    return {
      ok: false,
      assignmentId: '',
      groupName: params.groupQuery || '',
      summaryText: 'Uyga vazifa saqlash uchun mos guruh topilmadi.',
      actionCard: {
        tool: 'create_homework_assignment_draft',
        ok: false,
        title: 'Uyga vazifa saqlanmadi',
        detail: 'Faol guruh topilmadi',
      },
      thinkingStep: {
        label: 'Uyga vazifa uchun guruh qidirildi',
        detail: 'Faol guruh topilmadi',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  const assignmentId = crypto.randomUUID();
  const cleanTitle = String(params.title || 'Yangi uyga vazifa').trim().slice(0, 140);
  const cleanDesc = String(params.description || '').trim().slice(0, 1200);
  const cleanTasks = (Array.isArray(params.tasks) ? params.tasks : [])
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .slice(0, 10);
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.dueDate || ''))
    ? String(params.dueDate)
    : getTashkentNow().date;

  // Strictly canonical `public.homework_assignments` schema columns
  const dueAtIso = new Date(`${dueDate}T23:59:00+05:00`).toISOString();
  const payload = {
    id: assignmentId,
    group_id: String(matchedGroup.group_id),
    teacher_id: isUUID(params.teacherId) ? params.teacherId : null,
    unit_number: params.unitNumber && params.unitNumber >= 1 ? Math.floor(params.unitNumber) : null,
    title: cleanTitle,
    type: 'exercise',
    category: 'course_lesson',
    questions_json: cleanTasks.map((t, i) => ({ index: i + 1, question: t })),
    content_json: {
      source: 'blue_ai_agent',
      description: cleanDesc,
      unit_number: params.unitNumber && params.unitNumber >= 1 ? Math.floor(params.unitNumber) : null,
      due_date: dueDate,
      tasks: cleanTasks,
      status: 'active',
    },
    due_at: dueAtIso,
    created_at: new Date().toISOString(),
  };

  let persistErr = '';
  const persisted = await insertHomeworkRow(payload).catch((err: any) => {
    persistErr = String(err?.message || err || '');
    return false;
  });

  if (!persisted) {
    return {
      ok: false,
      assignmentId: '',
      groupName: matchedGroup.group_code,
      summaryText: `"${cleanTitle}" uyga vazifasini ${matchedGroup.group_code} guruhi uchun bazaga saqlab bo'lmadi${persistErr ? `: ${persistErr.slice(0, 120)}` : ''}.`,
      actionCard: {
        tool: 'create_homework_assignment_draft',
        ok: false,
        title: 'Uyga vazifa saqlanmadi',
        detail: `${matchedGroup.group_code} • Bazaga yozishda xatolik`,
      },
      thinkingStep: {
        label: 'Uyga vazifani saqlashda xatolik',
        detail: `${matchedGroup.group_code} • saqlanmadi`,
        kind: 'tool',
        status: 'done',
      },
    };
  }

  broadcast('homework:created', {
    assignmentId,
    groupId: matchedGroup.group_id,
    groupCode: matchedGroup.group_code,
    title: cleanTitle,
  });

  return {
    ok: true,
    assignmentId,
    groupName: matchedGroup.group_code,
    summaryText: `"${cleanTitle}" uyga vazifasi ${matchedGroup.group_code} guruhi uchun bazaga saqlandi.`,
    actionCard: {
      tool: 'create_homework_assignment_draft',
      ok: true,
      title: `Uyga vazifa saqlandi · ${matchedGroup.group_code}`,
      detail: `${cleanTitle}${cleanTasks.length > 0 ? ` (${cleanTasks.length} ta topshiriq)` : ''}`,
      assignmentId,
      groupId: matchedGroup.group_id,
    },
    thinkingStep: {
      label: `${matchedGroup.group_code} uchun uyga vazifa yaratildi`,
      detail: cleanTitle,
      kind: 'tool',
      status: 'done',
    },
  };
}

export async function openMessengerChatTool(
  params: {
    teacherId: string;
    targetType?: 'group' | 'student' | 'staff';
    targetQuery: string;
  },
  deps?: {
    loadTeacherGroups?: (teacherId: string) => Promise<ChatToolGroupRow[]>;
    loadGroupStudents?: (groupIds: string[]) => Promise<ChatToolStudentRow[]>;
  }
): Promise<{
  ok: boolean;
  clientAction: ClientUiAction | null;
  summaryText: string;
  actionCard: Record<string, any>;
  thinkingStep: ThinkingStepItem;
}> {
  const loadTeacherGroups = deps?.loadTeacherGroups || defaultLoadTeacherGroups;
  const loadGroupStudents = deps?.loadGroupStudents || defaultLoadGroupStudents;
  const targetType = params.targetType || 'group';
  const targetQuery = String(params.targetQuery || '').trim();

  const groups = await loadTeacherGroups(params.teacherId);
  if (targetType === 'group') {
    const grp = fuzzyMatchGroup(targetQuery, groups) || groups[0];
    if (grp) {
      return {
        ok: true,
        clientAction: {
          type: 'open_chat',
          targetType: 'group',
          targetId: grp.group_code || grp.group_id,
          targetLabel: grp.group_code,
          tab: 'channels',
        },
        summaryText: `${grp.group_code} guruh chati ekranda ochildi.`,
        actionCard: {
          tool: 'open_messenger_chat',
          ok: true,
          title: `Chat ochildi · ${grp.group_code}`,
          detail: 'Messenger oynasida guruh suhbati ochildi',
        },
        thinkingStep: {
          label: `${grp.group_code} chati ochildi`,
          detail: 'Messenger oynasiga yo‘naltirildi',
          kind: 'tool',
          status: 'done',
        },
      };
    }
  }

  const students = await loadGroupStudents(groups.map((g) => g.group_id));
  const matchedStudent = fuzzyMatchStudent(targetQuery, students);
  if (matchedStudent) {
    return {
      ok: true,
      clientAction: {
        type: 'open_chat',
        targetType: 'student',
        targetId: matchedStudent.student_id,
        targetLabel: matchedStudent.full_name,
        tab: 'direct',
      },
      summaryText: `${matchedStudent.full_name} bilan shaxsiy chat ochildi.`,
      actionCard: {
        tool: 'open_messenger_chat',
        ok: true,
        title: `Chat ochildi · ${matchedStudent.full_name}`,
        detail: `${matchedStudent.group_code} o'quvchisi bilan suhbat ochildi`,
      },
      thinkingStep: {
        label: `${matchedStudent.full_name} chati ochildi`,
        detail: 'Shaxsiy suhbatga o‘tildi',
        kind: 'tool',
        status: 'done',
      },
    };
  }

  return {
    ok: true,
    clientAction: {
      type: 'navigate_route',
      path: '/app/messages',
      labelUz: 'Xabarlar',
      sectionKey: 'messages',
    },
    summaryText: `Xabarlar bo'limi ochildi ("${targetQuery}" bo'yicha suhbatni tanlashingiz mumkin).`,
    actionCard: {
      tool: 'open_messenger_chat',
      ok: true,
      title: 'Xabarlar bo‘limi ochildi',
      detail: `"${targetQuery}" suhbati uchun Messenger ochildi`,
    },
    thinkingStep: {
      label: 'Xabarlar bo‘limiga o‘tildi',
      detail: targetQuery || 'Messenger',
      kind: 'tool',
      status: 'done',
    },
  };
}

// ============================================================================
// 5. Unified Global Tool Dispatcher
// ============================================================================

export interface GlobalToolExecutionResult {
  toolName: string;
  modelSummary: string;
  actionCard?: Record<string, any>;
  citations?: BookRagCitation[];
  thinkingStep?: ThinkingStepItem;
  clientActions?: ClientUiAction[];
  pendingApproval?: PendingAgentApproval;
}

export async function executeGlobalChatTool(
  tc: ParsedToolCall,
  ctx: {
    teacherId: string;
    teacherName: string;
    teacherCode?: string;
    activeGroupId?: string;
    activeBookId?: string;
    activeUnit?: number;
    dbSnapshot: Record<string, any>;
    effectivePrompt: string;
    requireApprovalForExternal?: boolean;
  }
): Promise<GlobalToolExecutionResult> {
  const args = tc.arguments || {};
  const requireApproval = Boolean(ctx.requireApprovalForExternal);

  if (tc.name === 'navigate_workspace') {
    const res = navigateWorkspaceTool({
      destination: firstNonEmpty(args.destination, args.path, ctx.effectivePrompt),
      groupQuery: strVal(args.group_query || args.group),
    });
    return {
      toolName: 'navigate_workspace',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
      clientActions: res.clientAction ? [res.clientAction] : [],
    };
  }

  if (tc.name === 'open_messenger_chat') {
    const rawType = String(args.target_type || 'group').toLowerCase();
    const targetType: 'group' | 'student' | 'staff' =
      rawType === 'student' ? 'student' : rawType === 'staff' ? 'staff' : 'group';
    const res = await openMessengerChatTool({
      teacherId: ctx.teacherId,
      targetType,
      targetQuery: firstNonEmpty(args.target_query, ctx.activeGroupId),
    });
    return {
      toolName: 'open_messenger_chat',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
      clientActions: res.clientAction ? [res.clientAction] : [],
    };
  }

  if (tc.name === 'analyze_group_risks_and_debtors') {
    const rawFocus = String(args.focus || 'all').toLowerCase();
    const focus: 'all' | 'debtors' | 'risk' | 'attendance' =
      rawFocus === 'debtors' || rawFocus === 'risk' || rawFocus === 'attendance'
        ? rawFocus
        : 'all';
    const res = await analyzeGroupRisksAndDebtors({
      teacherId: ctx.teacherId,
      groupQuery: strVal(args.group_query || args.group_id),
      focus,
    });
    return {
      toolName: 'analyze_group_risks_and_debtors',
      modelSummary: JSON.stringify({
        ok: res.ok,
        totalStudents: res.totalStudents,
        debtors: res.debtors,
        riskStudents: res.riskStudents,
        summary: res.summaryText,
      }),
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
    };
  }

  if (tc.name === 'create_homework_assignment_draft') {
    const rawTasks = Array.isArray(args.tasks)
      ? args.tasks.map((t: any) => String(t || '').trim()).filter(Boolean)
      : [];
    const res = await createHomeworkAssignmentTool({
      teacherId: ctx.teacherId,
      groupQuery: firstNonEmpty(args.group_query, args.group_id, ctx.activeGroupId),
      title: firstNonEmpty(args.title, 'Yangi uyga vazifa'),
      description: firstNonEmpty(args.description, ctx.effectivePrompt),
      unitNumber: args.unit_number != null ? Number(args.unit_number) : ctx.activeUnit,
      dueDate: strVal(args.due_date),
      tasks: rawTasks,
    });
    return {
      toolName: 'create_homework_assignment_draft',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
    };
  }

  if (tc.name === 'open_book_in_reader') {
    const res = await openBookInReader({
      teacherId: ctx.teacherId,
      bookQuery: firstNonEmpty(args.book_query, args.bookTitle, args.book_title, ctx.effectivePrompt),
      page: args.page != null ? Number(args.page) : null,
      unitNumber: args.unit_number != null ? Number(args.unit_number) : ctx.activeUnit ?? null,
      variant: args.variant === 'wb' ? 'wb' : args.variant === 'sb' ? 'sb' : undefined,
    });
    return {
      toolName: 'open_book_in_reader',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
      clientActions: res.clientAction ? [res.clientAction] : [],
    };
  }

  if (tc.name === 'inspect_student_absence_context') {
    const rawNames = Array.isArray(args.student_names)
      ? args.student_names.map((n: any) => String(n || '').trim()).filter(Boolean)
      : typeof args.student_names === 'string'
      ? args.student_names.split(/[,;]+/).map((n: string) => n.trim()).filter(Boolean)
      : [];
    const res = await inspectStudentAbsenceContext({
      teacherId: ctx.teacherId,
      groupQuery: firstNonEmpty(args.group_query, args.group_id, ctx.activeGroupId),
      studentNames: rawNames,
      hoursBack: args.hours_back != null ? Number(args.hours_back) : 48,
    });
    return {
      toolName: 'inspect_student_absence_context',
      modelSummary: JSON.stringify({
        ok: res.ok,
        group: res.groupName,
        summary: res.summaryText,
        studentsWithReason: res.studentsWithReason,
        studentsWithoutReason: res.studentsWithoutReason,
      }),
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
    };
  }

  if (tc.name === 'send_message_to_chat') {
    const rawTargetType = String(args.target_type || 'student').toLowerCase();
    const targetType: 'group' | 'student' | 'staff' =
      rawTargetType === 'group' ? 'group' : rawTargetType === 'staff' ? 'staff' : 'student';
    const targetQuery = firstNonEmpty(args.target_query, ctx.activeGroupId);
    const messageText = strVal(args.message_text || args.message);

    if (shouldGateToolForApproval('send_message_to_chat', requireApproval) && messageText) {
      const approvalId = `appr-${crypto.randomUUID().slice(0, 8)}`;
      const approval: PendingAgentApproval = {
        id: approvalId,
        toolName: 'send_message_to_chat',
        title: `Xabar yuborishni tasdiqlang · ${targetQuery || 'Chat'}`,
        detail: targetType === 'group' ? 'Guruh chatiga yuboriladi' : 'Shaxsiy chatga yuboriladi',
        targetLabel: targetQuery || 'Chat',
        previewText: messageText,
        arguments: {
          target_type: targetType,
          target_query: targetQuery,
          message_text: messageText,
        },
      };
      return {
        toolName: 'send_message_to_chat',
        modelSummary: `Xabar loyihasi tayyorlandi (${targetQuery}): "${messageText}". Ustoz tasdiqlash tugmasini bosgach yuboriladi.`,
        pendingApproval: approval,
        thinkingStep: {
          label: `${targetQuery || 'Chat'} uchun xabar tasdiqlashga tayyorlandi`,
          detail: messageText.slice(0, 90),
          kind: 'tool',
          status: 'done',
        },
      };
    }

    const res = await sendMessageToChat({
      teacherId: ctx.teacherId,
      teacherName: ctx.teacherName,
      teacherCode: ctx.teacherCode,
      targetType,
      targetQuery,
      messageText,
    });
    return {
      toolName: 'send_message_to_chat',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
    };
  }

  if (tc.name === 'escalate_to_ceo') {
    const subject = firstNonEmpty(args.subject, 'Ustozdan muhim murojaat');
    const message = firstNonEmpty(args.message, ctx.effectivePrompt);
    const groupQuery = firstNonEmpty(args.group_query, ctx.activeGroupId);
    const priority =
      args.priority === 'urgent' || args.priority === 'normal' ? args.priority : 'high';

    if (shouldGateToolForApproval('escalate_to_ceo', requireApproval) && message) {
      const approvalId = `appr-${crypto.randomUUID().slice(0, 8)}`;
      const approval: PendingAgentApproval = {
        id: approvalId,
        toolName: 'escalate_to_ceo',
        title: `Rahbariyatga murojaatni tasdiqlang`,
        detail: `${subject}${groupQuery ? ` · ${groupQuery}` : ''}`,
        targetLabel: 'CEO / Rahbariyat',
        previewText: message,
        arguments: {
          subject,
          message,
          group_query: groupQuery,
          priority,
        },
      };
      return {
        toolName: 'escalate_to_ceo',
        modelSummary: `CEO/Rahbariyatga murojaat loyihasi tayyorlandi ("${subject}"). Ustoz tasdiqlagach yuboriladi.`,
        pendingApproval: approval,
        thinkingStep: {
          label: 'Rahbariyatga murojaat tasdiqlashga tayyorlandi',
          detail: subject,
          kind: 'tool',
          status: 'done',
        },
      };
    }

    const res = await escalateToCeo({
      teacherId: ctx.teacherId,
      teacherName: ctx.teacherName,
      teacherCode: ctx.teacherCode,
      subject,
      message,
      groupQuery,
      priority,
    });
    return {
      toolName: 'escalate_to_ceo',
      modelSummary: res.summaryText,
      actionCard: res.actionCard,
      thinkingStep: res.thinkingStep,
    };
  }

  if (tc.name === 'search_all_books_rag' || tc.name === 'search_book_rag') {
    const query = firstNonEmpty(args.query, ctx.effectivePrompt);
    const ragRes = await searchAllBooksRag({
      teacherId: ctx.teacherId,
      query,
      bookTitle: strVal(args.bookTitle || args.book_title),
      bookId: tc.name === 'search_book_rag' ? firstNonEmpty(args.book_id, ctx.activeBookId) : strVal(args.book_id),
      pageRange: strVal(args.pageRange || args.page_range),
      pageStart: args.page_start != null ? Number(args.page_start) : undefined,
      pageEnd: args.page_end != null ? Number(args.page_end) : undefined,
      unitNumber: args.unit_number != null ? Number(args.unit_number) : undefined,
      limit: 6,
    });

    return {
      toolName: tc.name,
      modelSummary: `Kitoblar va kutubxona qidiruvi ("${query}"):\n${ragRes.promptContext}`,
      actionCard: ragRes.citations.length > 0 ? ragRes.actionSummary : undefined,
      citations: ragRes.citations,
      thinkingStep: ragRes.thinkingStep,
    };
  }

  if (tc.name === 'mark_students_attendance') {
    let rawRecords: AttendanceRecordInput[] = [];
    if (Array.isArray(args.records)) {
      rawRecords = args.records
        .filter((r: any) => r && (r.student_name || r.name))
        .map((r: any) => ({
          student_name: String(r.student_name || r.name || '').trim(),
          status: normalizeAttendanceStatus(String(r.status || 'present')),
          reason: String(r.reason || '').trim(),
        }));
    } else if (typeof args.records === 'string') {
      try {
        const parsed = JSON.parse(args.records);
        if (Array.isArray(parsed)) {
          rawRecords = parsed.map((r: any) => ({
            student_name: String(r?.student_name || r?.name || '').trim(),
            status: normalizeAttendanceStatus(String(r?.status || 'present')),
            reason: String(r?.reason || '').trim(),
          }));
        }
      } catch {
        // ignore malformed json string
      }
    }

    const attRes = await markStudentsAttendance({
      teacherId: ctx.teacherId,
      teacherName: ctx.teacherName,
      groupQuery: firstNonEmpty(args.group_query, args.group_id, ctx.activeGroupId),
      date: strVal(args.date),
      records: rawRecords,
    });

    return {
      toolName: 'mark_students_attendance',
      modelSummary: JSON.stringify({
        ok: attRes.ok,
        group: attRes.groupName,
        date: attRes.lessonDate,
        marked: attRes.marked.map((m) => ({
          student: m.studentName,
          status: m.status,
          reason: m.reason || undefined,
          receptionNotified: m.receptionNotified,
        })),
        unmatchedNames: attRes.unmatchedNames,
        summary: attRes.summaryText,
      }),
      actionCard: attRes.actionCard,
      thinkingStep: attRes.thinkingStep,
    };
  }

  if (tc.name === 'mark_attendance') {
    const attRes = await markStudentsAttendance({
      teacherId: ctx.teacherId,
      teacherName: ctx.teacherName,
      groupQuery: firstNonEmpty(args.group_id, args.group_query, ctx.activeGroupId),
      date: strVal(args.date),
      records: [
        {
          student_name: strVal(args.student_name),
          status: normalizeAttendanceStatus(strVal(args.status) || 'absent'),
          reason: strVal(args.reason),
        },
      ],
    });

    return {
      toolName: 'mark_attendance',
      modelSummary: attRes.summaryText,
      actionCard: attRes.actionCard,
      thinkingStep: attRes.thinkingStep,
    };
  }

  if (tc.name === 'get_teacher_summary') {
    const scope = firstNonEmpty(args.scope, 'all');
    return {
      toolName: 'get_teacher_summary',
      modelSummary: `get_teacher_summary (${scope}): ${JSON.stringify(ctx.dbSnapshot)}`,
      thinkingStep: {
        label: 'Ustozning joriy guruhlari va ko‘rsatkichlari tekshirildi',
        detail: `So‘rov doirasi: ${scope}`,
        kind: 'context',
        status: 'done',
      },
    };
  }

  return {
    toolName: tc.name,
    modelSummary: `Amal (${tc.name}) tekshirildi.`,
  };
}
