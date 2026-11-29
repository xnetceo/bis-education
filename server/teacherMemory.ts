/**
 * BIS English School — Mem0-Pattern Teacher Long-Term Memory,
 * Persistent Chat History & Group Unit Progress Store.
 *
 * Strictly scoped by teacher_id (zero cross-teacher leakage).
 * Uses Supabase REST as primary persistence with seamless local JSON fallback
 * if migration 011 tables are not yet applied in the connected project.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callNvidiaChat, getTashkentNow } from './nvidiaClient.ts';
import { buildSupabaseAuthHeaders } from './supabaseFallbackHelpers.ts';

export interface SupabaseCfg {
  url: string;
  serviceKey: string;
}

export type TeacherMemoryCategory =
  | 'style'
  | 'pacing'
  | 'methodology'
  | 'preference'
  | 'group_note';

export interface TeacherMemoryFact {
  id: string;
  teacher_id: string;
  category: TeacherMemoryCategory;
  fact_text: string;
  confidence: number;
  updated_at: string;
}

export interface GroupExtraUnit {
  id: string;
  unitNumber: number;
  title: string;
  note?: string;
  bookId?: string;
  pageStart?: number;
  pageEnd?: number;
  addedAt: string;
}

export interface GroupUnitProgress {
  id?: string;
  teacher_id: string;
  group_id: string;
  book_id: string;
  book_title: string;
  current_unit: number;
  total_units: number;
  completed_units: number[];
  extra_units: GroupExtraUnit[];
  updated_at: string;
}

interface LocalMemoryStore {
  sessions: Array<{
    id: string;
    teacher_id: string;
    title: string;
    group_id: string;
    book_id: string;
    created_at: string;
    updated_at: string;
  }>;
  messages: Array<{
    id: string;
    session_id: string;
    teacher_id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: string;
  }>;
  facts: TeacherMemoryFact[];
  progress: GroupUnitProgress[];
}

const LOCAL_MEMORY_FILE = path.resolve(process.cwd(), '.bis-teacher-memory-store.json');

function readLocalMemoryStore(): LocalMemoryStore {
  try {
    if (fs.existsSync(LOCAL_MEMORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_MEMORY_FILE, 'utf8'));
      return {
        sessions: Array.isArray(parsed?.sessions) ? parsed.sessions : [],
        messages: Array.isArray(parsed?.messages) ? parsed.messages : [],
        facts: Array.isArray(parsed?.facts) ? parsed.facts : [],
        progress: Array.isArray(parsed?.progress) ? parsed.progress : [],
      };
    }
  } catch {
    // ignore corrupt local fallback
  }
  return { sessions: [], messages: [], facts: [], progress: [] };
}

function writeLocalMemoryStore(store: LocalMemoryStore): void {
  try {
    fs.writeFileSync(LOCAL_MEMORY_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(val || '').trim()
  );
}

async function sbRest(
  cfg: SupabaseCfg,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathQuery: string,
  payload?: any,
  prefer = ''
): Promise<{ ok: boolean; status: number; data: any }> {
  if (!cfg.url || !cfg.serviceKey) {
    return { ok: false, status: 0, data: null };
  }
  const headers: Record<string, string> = buildSupabaseAuthHeaders(cfg.serviceKey);
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers['Prefer'] = prefer;
  try {
    const resp = await fetch(`${cfg.url}/rest/v1/${pathQuery}`, {
      method,
      headers,
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const text = await resp.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: resp.ok, status: resp.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export async function loadTeacherMemoryContext(
  cfg: SupabaseCfg,
  teacherId: string,
  sessionId?: string
): Promise<{
  facts: TeacherMemoryFact[];
  recentMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
}> {
  const tid = String(teacherId || '').trim();
  if (!tid) return { facts: [], recentMessages: [] };

  let facts: TeacherMemoryFact[] = [];
  let recentMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  if (cfg.url && cfg.serviceKey && isUuid(tid)) {
    const encTid = encodeURIComponent(tid);
    const [factsRes, msgsRes] = await Promise.all([
      sbRest(
        cfg,
        'GET',
        `teacher_memory_facts?teacher_id=eq.${encTid}&order=confidence.desc,updated_at.desc&limit=6`
      ),
      sessionId && isUuid(sessionId)
        ? sbRest(
            cfg,
            'GET',
            `teacher_chat_messages?session_id=eq.${encodeURIComponent(sessionId)}&teacher_id=eq.${encTid}&order=created_at.desc&limit=8`
          )
        : sbRest(
            cfg,
            'GET',
            `teacher_chat_messages?teacher_id=eq.${encTid}&order=created_at.desc&limit=8`
          ),
    ]);

    if (factsRes.ok && Array.isArray(factsRes.data)) {
      facts = factsRes.data;
    }
    if (msgsRes.ok && Array.isArray(msgsRes.data)) {
      recentMessages = msgsRes.data
        .slice()
        .reverse()
        .map((m: any) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
        }))
        .filter((m: any) => m.content.trim().length > 0);
    }
  }

  if (facts.length === 0 || recentMessages.length === 0) {
    const store = readLocalMemoryStore();
    if (facts.length === 0) {
      facts = store.facts
        .filter((f) => f.teacher_id === tid)
        .sort((a, b) => b.confidence - a.confidence || b.updated_at.localeCompare(a.updated_at))
        .slice(0, 6);
    }
    if (recentMessages.length === 0) {
      const localMsgs = store.messages
        .filter((m) => m.teacher_id === tid && (!sessionId || m.session_id === sessionId))
        .slice(-8);
      recentMessages = localMsgs.map((m) => ({ role: m.role, content: m.content }));
    }
  }

  return { facts, recentMessages };
}

export async function persistTeacherChatTurn(
  cfg: SupabaseCfg,
  params: {
    teacherId: string;
    sessionId?: string;
    title?: string;
    groupId?: string;
    bookId?: string;
    userText: string;
    assistantText: string;
  }
): Promise<string> {
  const tid = String(params.teacherId || '').trim();
  if (!tid) return params.sessionId || '';
  const nowIso = getTashkentNow().iso;
  let sid = params.sessionId && isUuid(params.sessionId) ? params.sessionId : crypto.randomUUID();
  let persistedDb = false;

  if (cfg.url && cfg.serviceKey && isUuid(tid)) {
    const sessCheck = await sbRest(
      cfg,
      'GET',
      `teacher_chat_sessions?id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}&select=id&limit=1`
    );
    const hasSession = sessCheck.ok && Array.isArray(sessCheck.data) && sessCheck.data.length > 0;
    let sessionReady = hasSession;
    if (!hasSession) {
      const insSess = await sbRest(
        cfg,
        'POST',
        'teacher_chat_sessions',
        {
          id: sid,
          teacher_id: tid,
          title: String(params.title || params.userText || 'Yangi suhbat').slice(0, 80),
          group_id: String(params.groupId || ''),
          book_id: String(params.bookId || ''),
          created_at: nowIso,
          updated_at: nowIso,
        },
        'return=minimal'
      );
      sessionReady = insSess.ok;
    } else {
      await sbRest(
        cfg,
        'PATCH',
        `teacher_chat_sessions?id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}`,
        { updated_at: nowIso },
        'return=minimal'
      );
    }

    if (sessionReady) {
      const insMsgs = await sbRest(
        cfg,
        'POST',
        'teacher_chat_messages',
        [
          {
            id: crypto.randomUUID(),
            session_id: sid,
            teacher_id: tid,
            role: 'user',
            content: params.userText.slice(0, 4000),
            created_at: nowIso,
          },
          {
            id: crypto.randomUUID(),
            session_id: sid,
            teacher_id: tid,
            role: 'assistant',
            content: params.assistantText.slice(0, 8000),
            created_at: nowIso,
          },
        ],
        'return=minimal'
      );
      persistedDb = insMsgs.ok;
    }
  }

  if (!persistedDb) {
    const store = readLocalMemoryStore();
    const existing = store.sessions.find((s) => s.id === sid && s.teacher_id === tid);
    if (!existing) {
      store.sessions.unshift({
        id: sid,
        teacher_id: tid,
        title: String(params.title || params.userText || 'Yangi suhbat').slice(0, 80),
        group_id: String(params.groupId || ''),
        book_id: String(params.bookId || ''),
        created_at: nowIso,
        updated_at: nowIso,
      });
    } else {
      existing.updated_at = nowIso;
    }
    store.messages.push(
      {
        id: crypto.randomUUID(),
        session_id: sid,
        teacher_id: tid,
        role: 'user',
        content: params.userText.slice(0, 4000),
        created_at: nowIso,
      },
      {
        id: crypto.randomUUID(),
        session_id: sid,
        teacher_id: tid,
        role: 'assistant',
        content: params.assistantText.slice(0, 8000),
        created_at: nowIso,
      }
    );
    if (store.messages.length > 500) {
      store.messages = store.messages.slice(-500);
    }
    writeLocalMemoryStore(store);
  }

  return sid;
}

const VALID_CATEGORIES = new Set<TeacherMemoryCategory>([
  'style',
  'pacing',
  'methodology',
  'preference',
  'group_note',
]);

/**
 * Pure heuristic pre-filter so we only invoke the LLM memory extractor when the message
 * plausibly carries a durable teaching preference, pacing style, or methodology habit.
 */
export function shouldExtractMemoryFromTurn(userText: string): boolean {
  const text = String(userText || '').trim();
  if (text.length < 18) return false;
  return /\b(men|mening|odatda|doim|yaxshi\s+ko['’`]?raman|qisqa|batafsil|qattiqqo['’`]?l|o['’`]?yin|speaking|writing|ielts|guruhim|temp|sekin|tez|avval|har\s+darsda|uyga\s+vazifa|dictation|diktant|afzal|yoqtiraman|uslub)\b/i.test(
    text
  );
}

export function extractAndSaveTeacherMemoryAsync(
  cfg: SupabaseCfg,
  params: { teacherId: string; userText: string; assistantText: string }
): void {
  const tid = String(params.teacherId || '').trim();
  if (!tid || !shouldExtractMemoryFromTurn(params.userText)) return;

  void (async () => {
    try {
      const llmRes = await callNvidiaChat({
        task: 'fast_router',
        messages: [
          {
            role: 'system',
            content:
              'You extract ONLY durable, long-term teacher preferences, communication style, pacing habits, or methodology preferences from a teacher message. Ignore one-off questions or attendance commands. Return ONLY valid JSON: {"facts":[{"category":"style|pacing|methodology|preference|group_note","fact_text":"concise Uzbek fact under 140 chars","confidence":0.85}]}. If nothing durable, return {"facts":[]}.',
          },
          {
            role: 'user',
            content: `Ustoz xabari: ${params.userText.slice(0, 600)}`,
          },
        ],
        maxTokens: 280,
        temperature: 0.1,
      });

      if (!llmRes?.text) return;
      const cleaned = llmRes.text
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const first = cleaned.indexOf('{');
      const last = cleaned.lastIndexOf('}');
      if (first === -1 || last <= first) return;
      const parsed = JSON.parse(cleaned.slice(first, last + 1));
      const rawFacts = Array.isArray(parsed?.facts) ? parsed.facts : [];
      if (rawFacts.length === 0) return;

      const existingCtx = await loadTeacherMemoryContext(cfg, tid);
      const existingLower = new Set(
        existingCtx.facts.map((f) => f.fact_text.toLowerCase().trim())
      );

      const nowIso = getTashkentNow().iso;
      const toInsert: TeacherMemoryFact[] = [];
      for (const item of rawFacts.slice(0, 3)) {
        const factText = String(item?.fact_text || '').trim().slice(0, 160);
        const catRaw = String(item?.category || 'preference').trim().toLowerCase() as TeacherMemoryCategory;
        const category: TeacherMemoryCategory = VALID_CATEGORIES.has(catRaw) ? catRaw : 'preference';
        const confidence = Math.max(0.5, Math.min(1, Number(item?.confidence) || 0.8));
        if (factText.length < 10 || existingLower.has(factText.toLowerCase())) continue;
        existingLower.add(factText.toLowerCase());
        toInsert.push({
          id: crypto.randomUUID(),
          teacher_id: tid,
          category,
          fact_text: factText,
          confidence,
          updated_at: nowIso,
        });
      }

      if (toInsert.length === 0) return;

      let persisted = false;
      if (cfg.url && cfg.serviceKey && isUuid(tid)) {
        const ins = await sbRest(cfg, 'POST', 'teacher_memory_facts', toInsert, 'return=minimal');
        persisted = ins.ok;
      }
      if (!persisted) {
        const store = readLocalMemoryStore();
        store.facts.unshift(...toInsert);
        if (store.facts.length > 200) store.facts = store.facts.slice(0, 200);
        writeLocalMemoryStore(store);
      }
    } catch {
      // Never block user chat on background memory extraction
    }
  })();
}

export async function getGroupUnitProgress(
  cfg: SupabaseCfg,
  teacherId: string,
  groupId: string
): Promise<GroupUnitProgress> {
  const tid = String(teacherId || '').trim();
  const gid = String(groupId || '').trim();
  const nowIso = getTashkentNow().iso;

  if (cfg.url && cfg.serviceKey && isUuid(tid) && gid) {
    const res = await sbRest(
      cfg,
      'GET',
      `group_unit_progress?teacher_id=eq.${encodeURIComponent(tid)}&group_id=eq.${encodeURIComponent(gid)}&limit=1`
    );
    if (res.ok && Array.isArray(res.data) && res.data[0]) {
      const row = res.data[0];
      return {
        id: row.id,
        teacher_id: tid,
        group_id: gid,
        book_id: String(row.book_id || ''),
        book_title: String(row.book_title || ''),
        current_unit: Math.max(1, Number(row.current_unit) || 1),
        total_units: Math.max(1, Number(row.total_units) || 12),
        completed_units: Array.isArray(row.completed_units) ? row.completed_units : [],
        extra_units: Array.isArray(row.extra_units) ? row.extra_units : [],
        updated_at: String(row.updated_at || nowIso),
      };
    }
  }

  const store = readLocalMemoryStore();
  const found = store.progress.find((p) => p.teacher_id === tid && p.group_id === gid);
  if (found) return found;

  return {
    teacher_id: tid,
    group_id: gid,
    book_id: '',
    book_title: '',
    current_unit: 1,
    total_units: 12,
    completed_units: [],
    extra_units: [],
    updated_at: nowIso,
  };
}

export async function upsertGroupUnitProgress(
  cfg: SupabaseCfg,
  teacherId: string,
  payload: {
    groupId: string;
    bookId?: string;
    bookTitle?: string;
    currentUnit?: number;
    totalUnits?: number;
    completedUnits?: number[];
    extraUnits?: GroupExtraUnit[];
  }
): Promise<GroupUnitProgress> {
  const tid = String(teacherId || '').trim();
  const gid = String(payload.groupId || '').trim();
  const prev = await getGroupUnitProgress(cfg, tid, gid);
  const nowIso = getTashkentNow().iso;

  const next: GroupUnitProgress = {
    id: prev.id || crypto.randomUUID(),
    teacher_id: tid,
    group_id: gid,
    book_id: payload.bookId !== undefined ? String(payload.bookId || '') : prev.book_id,
    book_title: payload.bookTitle !== undefined ? String(payload.bookTitle || '') : prev.book_title,
    current_unit: Math.max(
      1,
      Math.min(60, Number(payload.currentUnit ?? prev.current_unit) || 1)
    ),
    total_units: Math.max(
      1,
      Math.min(60, Number(payload.totalUnits ?? prev.total_units) || 12)
    ),
    completed_units: Array.isArray(payload.completedUnits)
      ? Array.from(new Set(payload.completedUnits.map((n) => Number(n)).filter((n) => n >= 1))).sort((a, b) => a - b)
      : prev.completed_units,
    extra_units: Array.isArray(payload.extraUnits) ? payload.extraUnits.slice(0, 30) : prev.extra_units,
    updated_at: nowIso,
  };

  let savedDb = false;
  if (cfg.url && cfg.serviceKey && isUuid(tid) && gid) {
    const existing = await sbRest(
      cfg,
      'GET',
      `group_unit_progress?teacher_id=eq.${encodeURIComponent(tid)}&group_id=eq.${encodeURIComponent(gid)}&select=id&limit=1`
    );
    if (existing.ok && Array.isArray(existing.data) && existing.data[0]?.id) {
      const upd = await sbRest(
        cfg,
        'PATCH',
        `group_unit_progress?id=eq.${encodeURIComponent(existing.data[0].id)}&teacher_id=eq.${encodeURIComponent(tid)}`,
        {
          book_id: next.book_id,
          book_title: next.book_title,
          current_unit: next.current_unit,
          total_units: next.total_units,
          completed_units: next.completed_units,
          extra_units: next.extra_units,
          updated_at: nowIso,
        },
        'return=minimal'
      );
      savedDb = upd.ok;
    } else {
      const ins = await sbRest(cfg, 'POST', 'group_unit_progress', next, 'return=minimal');
      savedDb = ins.ok;
    }
  }

  if (!savedDb) {
    const store = readLocalMemoryStore();
    const idx = store.progress.findIndex((p) => p.teacher_id === tid && p.group_id === gid);
    if (idx >= 0) {
      store.progress[idx] = next;
    } else {
      store.progress.unshift(next);
    }
    writeLocalMemoryStore(store);
  }

  return next;
}
