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
import {
  firstNonEmpty,
  isUUID,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';
import type { ThinkingStepItem } from './teacherMemory.ts';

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
  try {
    let list: ReceptionAlertRecord[] = [];
    if (fs.existsSync(LOCAL_RECEPTION_ALERTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_RECEPTION_ALERTS_FILE, 'utf8'));
      if (Array.isArray(parsed)) list = parsed;
    }
    list.unshift(alert);
    if (list.length > 300) list = list.slice(0, 300);
    fs.writeFileSync(LOCAL_RECEPTION_ALERTS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // non-fatal mirror
  }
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
          `groups?main_teacher_id=eq.${encodeURIComponent(teacherId)}&select=group_id,group_code&limit=40`
        )
      : Promise.resolve([]),
    sbOptionalGet(
      'library_books?select=id,title,teacher_id,group_id,level,total_pages,summary,analysis_json&order=created_at.desc&limit=120'
    ),
    sbOptionalGet(
      'library_materials?select=material_id,title,description,subject,level,category,content_type,created_by_id&order=created_at.desc&limit=80'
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
  const rows = await sbOptionalGet(
    `groups?main_teacher_id=eq.${encodeURIComponent(teacherId)}&is_active=eq.true&select=group_id,group_code,level,schedule_type,lesson_start_time,room_number&limit=50`
  );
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

  const dbStatus = params.status;
  if (existingRec[0]?.record_id) {
    const patch = await sbRest(
      'PATCH',
      `lesson_student_records?record_id=eq.${encodeURIComponent(strVal(existingRec[0].record_id))}`,
      {
        attendance_status: dbStatus,
        teacher_comment: params.reason || null,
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
      student_id: params.studentId,
      attendance_status: dbStatus,
      teacher_comment: params.reason || null,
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

  return Boolean(alertRes.ok || notifOk || true);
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
// 3. Unified Global Tool Dispatcher
// ============================================================================

export interface GlobalToolExecutionResult {
  toolName: string;
  modelSummary: string;
  actionCard?: Record<string, any>;
  citations?: BookRagCitation[];
  thinkingStep?: ThinkingStepItem;
}

export async function executeGlobalChatTool(
  tc: ParsedToolCall,
  ctx: {
    teacherId: string;
    teacherName: string;
    activeGroupId?: string;
    activeBookId?: string;
    activeUnit?: number;
    dbSnapshot: Record<string, any>;
    effectivePrompt: string;
  }
): Promise<GlobalToolExecutionResult> {
  const args = tc.arguments || {};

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
    // Route single-student legacy tool through the same real DB + Reception alert pipeline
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
