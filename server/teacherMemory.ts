/**
 * BIS English School — Mem0-Pattern Teacher Long-Term Memory,
 * Persistent Chat History & Group Unit Progress Store.
 *
 * Strictly scoped by teacher_id (zero cross-teacher leakage).
 * Uses Supabase REST as primary persistence with seamless local JSON fallback
 * if migration 011 tables are not yet applied in the connected project.
 */

import { hasServerDatabaseWriteAccess as __bisHasDb } from './supabaseFallbackHelpers.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callNvidiaChat, getTashkentNow } from './nvidiaClient.ts';
import { sbRest as sbUnifiedRest } from './supabaseFallbackHelpers.ts';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';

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
  merged_units?: number[];
  total_units: number;
  completed_units: number[];
  extra_units: GroupExtraUnit[];
  updated_at: string;
}

export interface ThinkingStepItem {
  label: string;
  detail?: string;
  kind?: 'context' | 'book' | 'memory' | 'tool' | 'result';
  status?: 'done' | 'error';
}

export interface AiFeedbackLesson {
  id: string;
  teacher_id: string;
  message_id?: string | null;
  rating: 'up' | 'down' | 'helpful' | 'needs_improvement';
  comment: string;
  learned_rule: string;
  created_at: string;
}

export interface TeacherChatSessionDTO {
  id: string;
  title: string;
  groupId?: string;
  bookId?: string;
  createdAt: string;
  updatedAt: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    text: string;
    content: string;
    thinkingSteps?: ThinkingStepItem[];
    durationSec?: number;
    actionsExecuted?: any[];
    sources?: any[];
    createdAt: string;
  }>;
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
    thinking_steps?: ThinkingStepItem[];
    duration_sec?: number;
    actions_executed?: any[];
    sources?: any[];
    created_at: string;
  }>;
  facts: TeacherMemoryFact[];
  progress: GroupUnitProgress[];
  feedbackLessons: AiFeedbackLesson[];
}

const LOCAL_MEMORY_FILE = path.resolve(process.cwd(), '.bis-teacher-memory-store.json');

function readLocalMemoryStore(): LocalMemoryStore {
  const empty: LocalMemoryStore = { sessions: [], messages: [], facts: [], progress: [], feedbackLessons: [] };
  const parsed = readLocalJsonStore<Partial<LocalMemoryStore> | null>(LOCAL_MEMORY_FILE, null);
  if (!parsed || typeof parsed !== 'object') return empty;
  return {
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    facts: Array.isArray(parsed.facts) ? parsed.facts : [],
    progress: Array.isArray(parsed.progress) ? parsed.progress : [],
    feedbackLessons: Array.isArray(parsed.feedbackLessons) ? parsed.feedbackLessons : [],
  };
}

function writeLocalMemoryStore(store: LocalMemoryStore): void {
  writeLocalJsonStoreAtomic(LOCAL_MEMORY_FILE, store);
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(val || '').trim()
  );
}

async function sbRest(
  _cfg: SupabaseCfg,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathQuery: string,
  payload?: any,
  prefer = ''
): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await sbUnifiedRest(method, pathQuery, payload, prefer);
  return { ok: res.ok, status: res.status, data: res.data };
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

  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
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
        .map((m: any): { role: 'user' | 'assistant'; content: string } => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
        }))
        .filter((m) => m.content.trim().length > 0);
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
    thinkingSteps?: ThinkingStepItem[];
    durationSec?: number;
    actionsExecuted?: any[];
    sources?: any[];
  }
): Promise<string> {
  const tid = String(params.teacherId || '').trim();
  if (!tid) return params.sessionId || '';
  const nowIso = getTashkentNow().iso;
  const assistantIso = new Date(Date.now() + 2).toISOString();
  const sid = params.sessionId && isUuid(params.sessionId) ? params.sessionId : crypto.randomUUID();
  const userMsgId = crypto.randomUUID();
  const assistantMsgId = crypto.randomUUID();
  let persistedDb = false;

  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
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
          updated_at: assistantIso,
        },
        'return=minimal'
      );
      sessionReady = insSess.ok;
    } else {
      await sbRest(
        cfg,
        'PATCH',
        `teacher_chat_sessions?id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}`,
        { updated_at: assistantIso },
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
            id: userMsgId,
            session_id: sid,
            teacher_id: tid,
            role: 'user',
            content: params.userText.slice(0, 4000),
            created_at: nowIso,
          },
          {
            id: assistantMsgId,
            session_id: sid,
            teacher_id: tid,
            role: 'assistant',
            content: params.assistantText.slice(0, 12000),
            metadata_json: {
              thinkingSteps: Array.isArray(params.thinkingSteps) ? params.thinkingSteps : [],
              actionsExecuted: Array.isArray(params.actionsExecuted) ? params.actionsExecuted : [],
              sources: Array.isArray(params.sources) ? params.sources : [],
            },
            created_at: assistantIso,
          },
        ],
        'return=minimal'
      );
      persistedDb = insMsgs.ok;
    }
  }

  // Always cache thinking metadata locally (and full fallback when DB is unavailable)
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
      updated_at: assistantIso,
    });
  } else {
    existing.updated_at = assistantIso;
  }
  store.messages.push(
    {
      id: userMsgId,
      session_id: sid,
      teacher_id: tid,
      role: 'user',
      content: params.userText.slice(0, 4000),
      created_at: nowIso,
    },
    {
      id: assistantMsgId,
      session_id: sid,
      teacher_id: tid,
      role: 'assistant',
      content: params.assistantText.slice(0, 12000),
      thinking_steps: Array.isArray(params.thinkingSteps) ? params.thinkingSteps.slice(0, 8) : undefined,
      duration_sec: typeof params.durationSec === 'number' ? params.durationSec : undefined,
      actions_executed: Array.isArray(params.actionsExecuted) && params.actionsExecuted.length > 0 ? params.actionsExecuted.slice(0, 8) : undefined,
      sources: Array.isArray(params.sources) && params.sources.length > 0 ? params.sources.slice(0, 8) : undefined,
      created_at: assistantIso,
    }
  );
  if (store.sessions.length > 80) {
    store.sessions = store.sessions.slice(0, 80);
  }
  if (store.messages.length > 800) {
    store.messages = store.messages.slice(-800);
  }
  writeLocalMemoryStore(store);

  void persistedDb;
  return sid;
}

export async function listTeacherChatSessions(
  cfg: SupabaseCfg,
  teacherId: string,
  limit = 40
): Promise<TeacherChatSessionDTO[]> {
  const tid = String(teacherId || '').trim();
  if (!tid) return [];

  const localStore = readLocalMemoryStore();
  // Map of local thinking metadata by session + content prefix so Supabase rows enrich seamlessly
  const localMetaBySessionAndText = new Map<
    string,
    { thinkingSteps?: ThinkingStepItem[]; durationSec?: number; actionsExecuted?: any[]; sources?: any[] }
  >();
  for (const lm of localStore.messages) {
    if (lm.teacher_id !== tid || lm.role !== 'assistant') continue;
    if (lm.thinking_steps || typeof lm.duration_sec === 'number' || lm.actions_executed || lm.sources) {
      const key = `${lm.session_id}::${lm.content.slice(0, 120)}`;
      localMetaBySessionAndText.set(key, {
        thinkingSteps: lm.thinking_steps,
        durationSec: lm.duration_sec,
        actionsExecuted: lm.actions_executed,
        sources: lm.sources,
      });
    }
  }

  const sessionsMap = new Map<string, TeacherChatSessionDTO>();

  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
    const encTid = encodeURIComponent(tid);
    const [sessRes, msgRes] = await Promise.all([
      sbRest(
        cfg,
        'GET',
        `teacher_chat_sessions?teacher_id=eq.${encTid}&order=updated_at.desc&limit=${Math.min(60, Math.max(5, limit))}`
      ),
      sbRest(
        cfg,
        'GET',
        `teacher_chat_messages?teacher_id=eq.${encTid}&order=created_at.desc&limit=500`
      ),
    ]);

    if (sessRes.ok && Array.isArray(sessRes.data)) {
      for (const s of sessRes.data) {
        const sid = String(s.id || '');
        if (!sid) continue;
        sessionsMap.set(sid, {
          id: sid,
          title: String(s.title || 'Yangi suhbat'),
          groupId: String(s.group_id || ''),
          bookId: String(s.book_id || ''),
          createdAt: String(s.created_at || ''),
          updatedAt: String(s.updated_at || s.created_at || ''),
          messages: [],
        });
      }
      if (msgRes.ok && Array.isArray(msgRes.data)) {
        const orderedMsgs = [...msgRes.data].reverse();
        for (const m of orderedMsgs) {
          const sid = String(m.session_id || '');
          const bucket = sessionsMap.get(sid);
          if (!bucket) continue;
          const content = String(m.content || '');
          const dbMeta = m.metadata_json && typeof m.metadata_json === 'object' ? m.metadata_json : {};
          const localMeta =
            m.role === 'assistant'
              ? localMetaBySessionAndText.get(`${sid}::${content.slice(0, 120)}`)
              : undefined;
          const thinkingSteps =
            Array.isArray(dbMeta.thinkingSteps) && dbMeta.thinkingSteps.length > 0
              ? dbMeta.thinkingSteps
              : localMeta?.thinkingSteps;
          const actionsExecuted =
            Array.isArray(dbMeta.actionsExecuted) && dbMeta.actionsExecuted.length > 0
              ? dbMeta.actionsExecuted
              : localMeta?.actionsExecuted;
          const sources =
            Array.isArray(dbMeta.sources) && dbMeta.sources.length > 0
              ? dbMeta.sources
              : localMeta?.sources;
          bucket.messages.push({
            id: String(m.id || crypto.randomUUID()),
            role: m.role === 'assistant' ? 'assistant' : 'user',
            text: content,
            content,
            thinkingSteps,
            durationSec: localMeta?.durationSec,
            actionsExecuted,
            sources,
            createdAt: String(m.created_at || ''),
          });
        }
      }
    }
  }

  // Merge any local fallback sessions not yet present in Supabase
  for (const s of localStore.sessions) {
    if (s.teacher_id !== tid) continue;
    if (!sessionsMap.has(s.id)) {
      const msgs = localStore.messages
        .filter((m) => m.session_id === s.id && m.teacher_id === tid)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((m) => ({
          id: m.id,
          role: m.role,
          text: m.content,
          content: m.content,
          thinkingSteps: m.thinking_steps,
          durationSec: m.duration_sec,
          actionsExecuted: m.actions_executed,
          sources: m.sources,
          createdAt: m.created_at,
        }));
      if (msgs.length > 0) {
        sessionsMap.set(s.id, {
          id: s.id,
          title: s.title || 'Yangi suhbat',
          groupId: s.group_id || '',
          bookId: s.book_id || '',
          createdAt: s.created_at,
          updatedAt: s.updated_at || s.created_at,
          messages: msgs,
        });
      }
    }
  }

  return Array.from(sessionsMap.values())
    .filter((s) => s.messages.length > 0)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, limit);
}

export async function renameTeacherChatSession(
  cfg: SupabaseCfg,
  teacherId: string,
  sessionId: string,
  title: string
): Promise<boolean> {
  const tid = String(teacherId || '').trim();
  const sid = String(sessionId || '').trim();
  const cleanTitle = String(title || '').trim().slice(0, 120);
  if (!tid || !sid || !cleanTitle) return false;

  const nowIso = getTashkentNow().iso;
  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid) && isUuid(sid)) {
    await sbRest(
      cfg,
      'PATCH',
      `teacher_chat_sessions?id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}`,
      { title: cleanTitle, updated_at: nowIso },
      'return=minimal'
    ).catch(() => {});
  }

  const store = readLocalMemoryStore();
  const found = store.sessions.find((s) => s.id === sid && s.teacher_id === tid);
  if (found) {
    found.title = cleanTitle;
    found.updated_at = nowIso;
    writeLocalMemoryStore(store);
  }
  return true;
}

export async function deleteTeacherChatSession(
  cfg: SupabaseCfg,
  teacherId: string,
  sessionId: string
): Promise<boolean> {
  const tid = String(teacherId || '').trim();
  const sid = String(sessionId || '').trim();
  if (!tid || !sid) return false;

  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid) && isUuid(sid)) {
    await sbRest(
      cfg,
      'DELETE',
      `teacher_chat_messages?session_id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}`,
      undefined,
      'return=minimal'
    ).catch(() => {});
    await sbRest(
      cfg,
      'DELETE',
      `teacher_chat_sessions?id=eq.${encodeURIComponent(sid)}&teacher_id=eq.${encodeURIComponent(tid)}`,
      undefined,
      'return=minimal'
    ).catch(() => {});
  }

  const store = readLocalMemoryStore();
  store.sessions = store.sessions.filter((s) => !(s.id === sid && s.teacher_id === tid));
  store.messages = store.messages.filter((m) => !(m.session_id === sid && m.teacher_id === tid));
  writeLocalMemoryStore(store);
  return true;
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
      if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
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
  const store = readLocalMemoryStore();
  const localFound = store.progress.find((p) => p.teacher_id === tid && p.group_id === gid);

  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid) && gid) {
    const res = await sbRest(
      cfg,
      'GET',
      `group_unit_progress?teacher_id=eq.${encodeURIComponent(tid)}&group_id=eq.${encodeURIComponent(gid)}&limit=1`
    );
    if (res.ok && Array.isArray(res.data) && res.data[0]) {
      const row = res.data[0];
      const currentUnit = Math.max(1, Number(row.current_unit) || 1);
      const rawExtras = Array.isArray(row.extra_units) ? row.extra_units : [];
      const metaMerged = rawExtras.find((e: any) => e?.id === '__merged_units__');
      const mergedFromMeta = Array.isArray(metaMerged?.mergedUnits)
        ? metaMerged.mergedUnits.map((n: any) => Number(n)).filter((n: number) => n >= currentUnit)
        : Array.isArray(localFound?.merged_units)
          ? localFound.merged_units
          : [];
      const cleanExtras = rawExtras.filter((e: any) => e?.id !== '__merged_units__');
      return {
        id: row.id,
        teacher_id: tid,
        group_id: gid,
        book_id: String(row.book_id || ''),
        book_title: String(row.book_title || ''),
        current_unit: currentUnit,
        merged_units: mergedFromMeta,
        total_units: Math.max(1, Number(row.total_units) || 12),
        completed_units: Array.isArray(row.completed_units) ? row.completed_units : [],
        extra_units: cleanExtras,
        updated_at: String(row.updated_at || nowIso),
      };
    }
  }

  if (localFound) return localFound;

  return {
    teacher_id: tid,
    group_id: gid,
    book_id: '',
    book_title: '',
    current_unit: 1,
    merged_units: [],
    total_units: 12,
    completed_units: [],
    extra_units: [],
    updated_at: nowIso,
  };
}

export async function listAllGroupUnitProgress(
  cfg: SupabaseCfg,
  teacherId: string
): Promise<GroupUnitProgress[]> {
  const tid = String(teacherId || '').trim();
  if (!tid) return [];
  const store = readLocalMemoryStore();
  const byGroup = new Map<string, GroupUnitProgress>();
  for (const lp of store.progress.filter((p) => p.teacher_id === tid)) {
    if (lp.group_id) byGroup.set(lp.group_id, lp);
  }
  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
    const res = await sbRest(
      cfg,
      'GET',
      `group_unit_progress?teacher_id=eq.${encodeURIComponent(tid)}&order=updated_at.desc&limit=50`
    );
    if (res.ok && Array.isArray(res.data)) {
      for (const row of res.data) {
        const gid = String(row.group_id || '').trim();
        if (!gid) continue;
        const currentUnit = Math.max(1, Number(row.current_unit) || 1);
        const rawExtras = Array.isArray(row.extra_units) ? row.extra_units : [];
        const metaMerged = rawExtras.find((e: any) => e?.id === '__merged_units__');
        const localMatch = byGroup.get(gid);
        const mergedUnits = Array.isArray(metaMerged?.mergedUnits)
          ? metaMerged.mergedUnits.map((n: any) => Number(n)).filter((n: number) => n >= currentUnit)
          : Array.isArray(localMatch?.merged_units)
            ? localMatch!.merged_units
            : [];
        byGroup.set(gid, {
          id: row.id,
          teacher_id: tid,
          group_id: gid,
          book_id: String(row.book_id || ''),
          book_title: String(row.book_title || ''),
          current_unit: currentUnit,
          merged_units: mergedUnits,
          total_units: Math.max(1, Number(row.total_units) || 12),
          completed_units: Array.isArray(row.completed_units) ? row.completed_units : [],
          extra_units: rawExtras.filter((e: any) => e?.id !== '__merged_units__'),
          updated_at: String(row.updated_at || ''),
        });
      }
    }
  }
  return Array.from(byGroup.values());
}

export async function upsertGroupUnitProgress(
  cfg: SupabaseCfg,
  teacherId: string,
  payload: {
    groupId: string;
    bookId?: string;
    bookTitle?: string;
    currentUnit?: number;
    mergedUnits?: number[];
    totalUnits?: number;
    completedUnits?: number[];
    extraUnits?: GroupExtraUnit[];
  }
): Promise<GroupUnitProgress> {
  const tid = String(teacherId || '').trim();
  const gid = String(payload.groupId || '').trim();
  const prev = await getGroupUnitProgress(cfg, tid, gid);
  const nowIso = getTashkentNow().iso;

  const nextCurrentUnit = Math.max(
    1,
    Math.min(60, Number(payload.currentUnit ?? prev.current_unit) || 1)
  );
  const nextTotalUnits = Math.max(
    1,
    Math.min(60, Number(payload.totalUnits ?? prev.total_units) || 12)
  );

  // Enforce sequential rule: mergedUnits can only be sequential starting at nextCurrentUnit (e.g. [1, 2])
  let nextMergedUnits: number[] = Array.isArray(prev.merged_units) ? prev.merged_units : [];
  if (payload.mergedUnits !== undefined) {
    const rawMerged = Array.isArray(payload.mergedUnits)
      ? Array.from(new Set(payload.mergedUnits.map((n) => Number(n)).filter((n) => n >= 1 && n <= nextTotalUnits))).sort(
          (a, b) => a - b
        )
      : [];
    // Keep only contiguous sequential numbers starting from nextCurrentUnit
    const validSeq: number[] = [];
    for (const num of rawMerged) {
      if (validSeq.length === 0) {
        if (num === nextCurrentUnit) validSeq.push(num);
        else if (num === nextCurrentUnit + 1) validSeq.push(nextCurrentUnit, num);
      } else if (num === validSeq[validSeq.length - 1] + 1) {
        validSeq.push(num);
      }
    }
    nextMergedUnits = validSeq.length > 1 ? validSeq : [];
  } else if (payload.currentUnit !== undefined && payload.currentUnit !== prev.current_unit) {
    // When advancing current_unit, reset merged span unless explicitly provided
    nextMergedUnits = [];
  }

  // Completed units are strictly sequential (< nextCurrentUnit)
  const autoCompleted = Array.from({ length: Math.max(0, nextCurrentUnit - 1) }, (_, idx) => idx + 1);
  const cleanExtraUnits = (Array.isArray(payload.extraUnits) ? payload.extraUnits.slice(0, 30) : prev.extra_units).filter(
    (e: any) => e?.id !== '__merged_units__'
  );

  const next: GroupUnitProgress = {
    id: prev.id || crypto.randomUUID(),
    teacher_id: tid,
    group_id: gid,
    book_id: payload.bookId !== undefined ? String(payload.bookId || '') : prev.book_id,
    book_title: payload.bookTitle !== undefined ? String(payload.bookTitle || '') : prev.book_title,
    current_unit: nextCurrentUnit,
    merged_units: nextMergedUnits,
    total_units: nextTotalUnits,
    completed_units: autoCompleted,
    extra_units: cleanExtraUnits,
    updated_at: nowIso,
  };

  // Encode merged_units inside extra_units for Supabase JSONB column compatibility
  const dbExtraUnits =
    nextMergedUnits.length > 1
      ? [
          ...cleanExtraUnits,
          {
            id: '__merged_units__',
            unitNumber: nextCurrentUnit,
            title: `Unit ${nextMergedUnits[0]}–${nextMergedUnits[nextMergedUnits.length - 1]}`,
            mergedUnits: nextMergedUnits,
            addedAt: nowIso,
          },
        ]
      : cleanExtraUnits;

  let savedDb = false;
  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid) && gid) {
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
          extra_units: dbExtraUnits,
          updated_at: nowIso,
        },
        'return=minimal'
      );
      savedDb = upd.ok;
    } else {
      const ins = await sbRest(
        cfg,
        'POST',
        'group_unit_progress',
        {
          id: next.id,
          teacher_id: next.teacher_id,
          group_id: next.group_id,
          book_id: next.book_id,
          book_title: next.book_title,
          current_unit: next.current_unit,
          total_units: next.total_units,
          completed_units: next.completed_units,
          extra_units: dbExtraUnits,
          updated_at: nowIso,
        },
        'return=minimal'
      );
      savedDb = ins.ok;
    }
  }

  // Always update local mirror so reloads and tests are instant
  const store = readLocalMemoryStore();
  const idx = store.progress.findIndex((p) => p.teacher_id === tid && p.group_id === gid);
  if (idx >= 0) {
    store.progress[idx] = next;
  } else {
    store.progress.unshift(next);
  }
  writeLocalMemoryStore(store);

  void savedDb;
  return next;
}

/**
 * Pure helper: derives a concise Uzbek behavioral learning rule from teacher feedback
 * so the AI adapts future responses for this teacher and never repeats past mistakes.
 */
export function buildLearnedRuleFromFeedback(params: {
  rating: string;
  comment?: string | null;
  issueCategory?: string | null;
  userPrompt?: string | null;
}): { normalizedRating: 'up' | 'down' | 'helpful' | 'needs_improvement'; learnedRule: string } {
  const raw = String(params.rating || '').trim().toLowerCase();
  const normalizedRating: 'up' | 'down' | 'helpful' | 'needs_improvement' =
    raw === 'like' || raw === 'up'
      ? 'up'
      : raw === 'helpful'
        ? 'helpful'
        : raw === 'report' || raw === 'needs_improvement'
          ? 'needs_improvement'
          : 'down';

  const cleanComment = String(params.comment || '').replace(/\s+/g, ' ').trim().slice(0, 260);
  const cleanCat = String(params.issueCategory || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const promptHint = String(params.userPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 90);

  if (normalizedRating === 'up' || normalizedRating === 'helpful') {
    if (cleanComment) {
      return {
        normalizedRating,
        learnedRule: `Ustozga ma'qul kelgan uslub: ${cleanComment}`.slice(0, 300),
      };
    }
    if (promptHint) {
      return {
        normalizedRating,
        learnedRule: `"${promptHint}" kabi so'rovlardagi aniq va amaliy javob uslubini saqlab qol.`.slice(0, 300),
      };
    }
    return {
      normalizedRating,
      learnedRule: "Qisqa, aniq va darsda darhol qo'llash mumkin bo'lgan javob uslubini saqlab qol.",
    };
  }

  const parts: string[] = [];
  if (cleanCat) parts.push(`[${cleanCat}]`);
  if (cleanComment) parts.push(cleanComment);
  else if (promptHint) parts.push(`"${promptHint}" bo'yicha javobni aniqroq va kontekstga mos yoz`);
  else parts.push("Avvalgi javobdagi noaniqlikni takrorlama, aniq va foydali javob ber");

  return {
    normalizedRating,
    learnedRule: `Tuzatish (qayta takrorlama): ${parts.join(' — ')}`.slice(0, 300),
  };
}

export async function saveAiFeedbackLesson(
  cfg: SupabaseCfg,
  params: {
    teacherId: string;
    messageId?: string | null;
    rating: string;
    comment?: string | null;
    issueCategory?: string | null;
    userPrompt?: string | null;
  }
): Promise<AiFeedbackLesson> {
  const tid = String(params.teacherId || '').trim();
  const nowIso = getTashkentNow().iso;
  const { normalizedRating, learnedRule } = buildLearnedRuleFromFeedback(params);

  const row: AiFeedbackLesson = {
    id: crypto.randomUUID(),
    teacher_id: tid,
    message_id: params.messageId && isUuid(params.messageId) ? params.messageId : null,
    rating: normalizedRating,
    comment: String(params.comment || '').trim().slice(0, 500),
    learned_rule: learnedRule,
    created_at: nowIso,
  };

  let savedDb = false;
  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
    const ins = await sbRest(
      cfg,
      'POST',
      'ai_feedback_lessons',
      {
        id: row.id,
        teacher_id: row.teacher_id,
        message_id: row.message_id,
        rating: row.rating,
        comment: row.comment,
        learned_rule: row.learned_rule,
        created_at: row.created_at,
      },
      'return=minimal'
    );
    savedDb = ins.ok;
  }

  // Keep in local mirror too so reloads/fallback always see the learned rule immediately
  const store = readLocalMemoryStore();
  store.feedbackLessons.unshift(row);
  if (store.feedbackLessons.length > 120) {
    store.feedbackLessons = store.feedbackLessons.slice(0, 120);
  }
  writeLocalMemoryStore(store);

  void savedDb;
  return row;
}

export async function loadAiFeedbackLessons(
  cfg: SupabaseCfg,
  teacherId: string,
  limit = 8
): Promise<AiFeedbackLesson[]> {
  const tid = String(teacherId || '').trim();
  if (!tid) return [];

  let rows: AiFeedbackLesson[] = [];
  if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUuid(tid)) {
    const res = await sbRest(
      cfg,
      'GET',
      `ai_feedback_lessons?teacher_id=eq.${encodeURIComponent(tid)}&order=created_at.desc&limit=${Math.min(20, Math.max(1, limit))}`
    );
    if (res.ok && Array.isArray(res.data)) {
      rows = res.data.map((r: any) => ({
        id: String(r.id || ''),
        teacher_id: tid,
        message_id: r.message_id ? String(r.message_id) : null,
        rating: r.rating || 'down',
        comment: String(r.comment || ''),
        learned_rule: String(r.learned_rule || ''),
        created_at: String(r.created_at || ''),
      }));
    }
  }

  if (rows.length === 0) {
    const store = readLocalMemoryStore();
    rows = store.feedbackLessons
      .filter((l) => l.teacher_id === tid)
      .slice(0, limit);
  }

  return rows;
}
