/**
 * Strictly parameterized PostgreSQL fallback adapter for PostgREST-style queries.
 * Activated automatically when SUPABASE_SERVICE_ROLE_KEY is rejected (401 Invalid API key)
 * and DATABASE_URL is configured, preserving full server-side DB access without exposing secrets.
 */
import pg, { Pool } from 'pg';

// Match Supabase PostgREST JSON serialization exactly:
// DATE (1082) -> 'YYYY-MM-DD', TIMESTAMPTZ (1184) -> ISO-8601 string,
// BIGINT/INT8 (20) -> JS number (safe range), NUMERIC (1700) -> JS number.
pg.types.setTypeParser(1082, (val: string) => val);
pg.types.setTypeParser(1114, (val: string) => val);
pg.types.setTypeParser(1184, (val: string) => {
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? val : d.toISOString();
});
pg.types.setTypeParser(20, (val: string) => {
  const n = Number(val);
  return Number.isSafeInteger(n) ? n : val;
});
pg.types.setTypeParser(1700, (val: string) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : val;
});

export interface PgRestResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  errorText: string;
}

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

let sharedPool: Pool | null = null;
let sharedPoolUrl = '';
const columnTypeCache = new Map<string, Map<string, { dataType: string; udtName: string }>>();

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = String(
    env.DATABASE_URL || env.SUPABASE_DB_URL || env.POSTGRES_URL || ''
  )
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/[\r\n]+/g, '')
    .trim();
  if (!raw) return '';
  if (!raw.startsWith('postgres://') && !raw.startsWith('postgresql://')) return '';
  if (/\[[A-Z0-9_-]+\]|your[-_]|placeholder|replace[-_]?me/i.test(raw)) return '';
  return raw;
}

export function isPgFallbackAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(resolveDatabaseUrl(env));
}

export function getPgPool(): Pool | null {
  return getPool();
}

function getPool(): Pool | null {
  const url = resolveDatabaseUrl();
  if (!url) return null;
  if (sharedPool && sharedPoolUrl === url) return sharedPool;

  if (sharedPool) {
    sharedPool.end().catch(() => { });
    sharedPool = null;
    columnTypeCache.clear();
  }

  const isLocal = /@(localhost|127\.0\.0\.1|::1)(:|\/)/i.test(url);
  const envMax = Number(process.env.PG_POOL_MAX || 0);
  const poolMax = Number.isFinite(envMax) && envMax >= 10 && envMax <= 200 ? Math.round(envMax) : 50;
  sharedPool = new Pool({
    connectionString: url,
    max: poolMax,
    min: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ssl: (isLocal || process.env.PGSSLMODE === "disable" || process.env.DATABASE_SSL === "false") ? undefined : { rejectUnauthorized: false },
  });
  sharedPool.on('error', (err) => {
    console.warn('[PG Fallback Pool Warning]:', err?.message || err);
  });
  sharedPoolUrl = url;
  return sharedPool;
}

export function assertSafeIdent(ident: string): string {
  const clean = String(ident || '').trim();
  if (!IDENT_RE.test(clean)) {
    throw new Error(`Invalid SQL identifier: ${clean}`);
  }
  return `"${clean}"`;
}

async function getTableColumnTypes(
  pool: Pool,
  tableName: string
): Promise<Map<string, { dataType: string; udtName: string }>> {
  const cached = columnTypeCache.get(tableName);
  if (cached) return cached;
  const res = await pool.query(
    `SELECT column_name, data_type, udt_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  const map = new Map<string, { dataType: string; udtName: string }>();
  for (const row of res.rows) {
    map.set(String(row.column_name), {
      dataType: String(row.data_type || '').toLowerCase(),
      udtName: String(row.udt_name || '').toLowerCase(),
    });
  }
  if (map.size > 0) {
    columnTypeCache.set(tableName, map);
  }
  return map;
}

function normalizeWriteValue(
  val: unknown,
  colInfo?: { dataType: string; udtName: string }
): unknown {
  if (val === undefined) return null;
  if (val === null) return null;
  const dt = colInfo?.dataType || '';
  const udt = colInfo?.udtName || '';
  if (dt === 'jsonb' || dt === 'json' || udt === 'jsonb' || udt === 'json') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  if (udt.startsWith('_')) {
    return Array.isArray(val) ? val : [val];
  }
  if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
    return JSON.stringify(val);
  }
  return val;
}

function splitTopLevelCommas(raw: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"' && raw[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      cur += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseInList(rawInner: string): string[] {
  const parts = splitTopLevelCommas(rawInner);
  return parts.map((p) => {
    const trimmed = p.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"');
    }
    return trimmed;
  });
}

function coerceScalarParam(rawVal: string): unknown {
  if (rawVal === 'true') return true;
  if (rawVal === 'false') return false;
  return rawVal;
}

export function buildFilterClause(
  colName: string,
  expr: string,
  params: unknown[]
): string {
  const colSql = assertSafeIdent(colName);
  let negated = false;
  let rest = expr;
  if (rest.startsWith('not.')) {
    negated = true;
    rest = rest.slice(4);
  }

  const dotIdx = rest.indexOf('.');
  if (dotIdx === -1) {
    throw new Error(`Invalid PostgREST filter expression for ${colName}`);
  }
  const op = rest.slice(0, dotIdx).toLowerCase();
  const val = rest.slice(dotIdx + 1);

  let clause = '';
  switch (op) {
    case 'eq': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} = $${params.length}`;
      break;
    }
    case 'neq': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} <> $${params.length}`;
      break;
    }
    case 'gt': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} > $${params.length}`;
      break;
    }
    case 'gte': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} >= $${params.length}`;
      break;
    }
    case 'lt': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} < $${params.length}`;
      break;
    }
    case 'lte': {
      params.push(coerceScalarParam(val));
      clause = `${colSql} <= $${params.length}`;
      break;
    }
    case 'ilike': {
      params.push(val.replace(/\*/g, '%'));
      clause = `${colSql}::text ILIKE $${params.length}`;
      break;
    }
    case 'like': {
      params.push(val.replace(/\*/g, '%'));
      clause = `${colSql}::text LIKE $${params.length}`;
      break;
    }
    case 'is': {
      const low = val.toLowerCase();
      if (low === 'null') clause = `${colSql} IS NULL`;
      else if (low === 'true') clause = `${colSql} IS TRUE`;
      else if (low === 'false') clause = `${colSql} IS FALSE`;
      else throw new Error(`Unsupported IS value: ${val}`);
      break;
    }
    case 'in': {
      const inner = val.startsWith('(') && val.endsWith(')') ? val.slice(1, -1) : val;
      const items = parseInList(inner);
      if (items.length === 0) {
        clause = 'FALSE';
      } else {
        const placeholders = items.map((item) => {
          params.push(item);
          return `$${params.length}`;
        });
        clause = `${colSql} IN (${placeholders.join(', ')})`;
      }
      break;
    }
    case 'cs': {
      const inner = val.startsWith('{') && val.endsWith('}') ? val.slice(1, -1) : val;
      const items = inner ? parseInList(inner) : [];
      params.push(items);
      clause = `${colSql} @> $${params.length}`;
      break;
    }
    default:
      throw new Error(`Unsupported PostgREST operator: ${op}`);
  }

  return negated ? `NOT (${clause})` : clause;
}

function buildOrGroupClause(rawOr: string, params: unknown[]): string {
  const inner = rawOr.startsWith('(') && rawOr.endsWith(')') ? rawOr.slice(1, -1) : rawOr;
  const parts = splitTopLevelCommas(inner);
  const subClauses: string[] = [];
  for (const part of parts) {
    if (part.startsWith('and(') && part.endsWith(')')) {
      const andInner = part.slice(4, -1);
      const andParts = splitTopLevelCommas(andInner);
      const andClauses = andParts.map((ap) => {
        const dot = ap.indexOf('.');
        if (dot === -1) throw new Error(`Invalid nested AND filter: ${ap}`);
        return buildFilterClause(ap.slice(0, dot), ap.slice(dot + 1), params);
      });
      if (andClauses.length > 0) subClauses.push(`(${andClauses.join(' AND ')})`);
      continue;
    }
    const dot = part.indexOf('.');
    if (dot === -1) throw new Error(`Invalid OR filter: ${part}`);
    subClauses.push(buildFilterClause(part.slice(0, dot), part.slice(dot + 1), params));
  }
  return subClauses.length > 0 ? `(${subClauses.join(' OR ')})` : 'TRUE';
}

export function buildSelectColumns(selectRaw: string | null): string {
  const clean = String(selectRaw || '*').trim();
  if (!clean || clean === '*') return '*';
  const parts = splitTopLevelCommas(clean);
  const cols: string[] = [];
  for (const part of parts) {
    if (part === '*') return '*';
    // Skip embedded foreign-key subselects gracefully (not used in direct fallback, or fall back to *)
    if (part.includes('(') || part.includes('!')) return '*';
    const aliasIdx = part.indexOf(':');
    if (aliasIdx !== -1) {
      const alias = assertSafeIdent(part.slice(0, aliasIdx));
      const col = assertSafeIdent(part.slice(aliasIdx + 1));
      cols.push(`${col} AS ${alias}`);
    } else {
      cols.push(assertSafeIdent(part));
    }
  }
  return cols.length > 0 ? cols.join(', ') : '*';
}

export function buildOrderClause(orderRaw: string | null): string {
  const clean = String(orderRaw || '').trim();
  if (!clean) return '';
  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  const clauses: string[] = [];
  for (const part of parts) {
    const tokens = part.split('.');
    const col = assertSafeIdent(tokens[0]);
    let dir = 'ASC';
    let nulls = '';
    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i].toLowerCase();
      if (t === 'desc') dir = 'DESC';
      else if (t === 'asc') dir = 'ASC';
      else if (t === 'nullsfirst') nulls = ' NULLS FIRST';
      else if (t === 'nullslast') nulls = ' NULLS LAST';
    }
    clauses.push(`${col} ${dir}${nulls}`);
  }
  return clauses.length > 0 ? ` ORDER BY ${clauses.join(', ')}` : '';
}

function mapPgErrorToHttpStatus(pgCode: string): number {
  switch (pgCode) {
    case '23505':
      return 409;
    case '23503':
    case '23502':
    case '22P02':
    case '23514':
      return 400;
    case '42501':
      return 403;
    case '42P01':
      return 404;
    case '42703':
      return 400;
    default:
      return 500;
  }
}

export async function executePgRest<T = any>(
  method: string,
  relPath: string,
  body?: unknown,
  prefer?: string
): Promise<PgRestResult<T>> {
  const pool = getPool();
  if (!pool) {
    return { ok: false, status: 503, data: null, errorText: 'DATABASE_URL sozlanmagan' };
  }

  const upperMethod = String(method || 'GET').toUpperCase();
  const [rawTarget, rawQuery = ''] = String(relPath || '').split('?');
  const target = rawTarget.replace(/^\/+/, '');
  const searchParams = new URLSearchParams(rawQuery);
  const preferLower = String(prefer || '').toLowerCase();
  const wantsRepresentation = preferLower.includes('return=representation');
  const wantsMergeDuplicates = preferLower.includes('resolution=merge-duplicates');
  const wantsIgnoreDuplicates = preferLower.includes('resolution=ignore-duplicates');

  try {
    // RPC execution: rpc/<function_name>
    if (target.startsWith('rpc/')) {
      const fnName = target.slice(4);
      const safeFn = assertSafeIdent(fnName);
      const argsObj = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
      const entries = Object.entries(argsObj);
      const params: unknown[] = [];
      const argExprs = entries.map(([k, v]) => {
        const safeArg = assertSafeIdent(k);
        params.push(v);
        return `${safeArg} => $${params.length}`;
      });
      const sql = `SELECT * FROM public.${safeFn}(${argExprs.join(', ')})`;
      const result = await pool.query(sql, params);
      return { ok: true, status: 200, data: result.rows as unknown as T, errorText: '' };
    }

    const safeTable = assertSafeIdent(target);
    const params: unknown[] = [];
    const whereClauses: string[] = [];

    for (const [k, v] of searchParams.entries()) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        whereClauses.push(buildOrGroupClause(v, params));
        continue;
      }
      whereClauses.push(buildFilterClause(k, v, params));
    }

    const whereSql = whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';

    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      const colsSql = buildSelectColumns(searchParams.get('select'));
      const orderSql = buildOrderClause(searchParams.get('order'));
      let limitSql = '';
      let offsetSql = '';
      const rawLimit = searchParams.get('limit');
      if (rawLimit !== null && rawLimit !== '') {
        const n = Number.parseInt(rawLimit, 10);
        if (Number.isFinite(n) && n >= 0) {
          params.push(n);
          limitSql = ` LIMIT $${params.length}`;
        }
      }
      const rawOffset = searchParams.get('offset');
      if (rawOffset !== null && rawOffset !== '') {
        const n = Number.parseInt(rawOffset, 10);
        if (Number.isFinite(n) && n >= 0) {
          params.push(n);
          offsetSql = ` OFFSET $${params.length}`;
        }
      }
      const sql = `SELECT ${colsSql} FROM public.${safeTable}${whereSql}${orderSql}${limitSql}${offsetSql}`;
      const result = await pool.query(sql, params);
      return { ok: true, status: 200, data: result.rows as unknown as T, errorText: '' };
    }

    if (upperMethod === 'POST') {
      const rowsInput = Array.isArray(body) ? body : body && typeof body === 'object' ? [body] : [];
      if (rowsInput.length === 0) {
        return { ok: false, status: 400, data: null, errorText: 'Empty insert payload' };
      }
      const colTypes = await getTableColumnTypes(pool, target);
      const colSet = new Set<string>();
      for (const row of rowsInput) {
        if (row && typeof row === 'object') {
          for (const key of Object.keys(row as Record<string, unknown>)) {
            colSet.add(key);
          }
        }
      }
      const cols = Array.from(colSet);
      if (cols.length === 0) {
        return { ok: false, status: 400, data: null, errorText: 'No columns provided for insert' };
      }
      const safeCols = cols.map((c) => assertSafeIdent(c));
      const insertParams: unknown[] = [];
      const valueTuples: string[] = [];

      for (const row of rowsInput) {
        const rec = (row || {}) as Record<string, unknown>;
        const tuplePlaceholders: string[] = [];
        for (const col of cols) {
          const val = normalizeWriteValue(rec[col], colTypes.get(col));
          insertParams.push(val);
          tuplePlaceholders.push(`$${insertParams.length}`);
        }
        valueTuples.push(`(${tuplePlaceholders.join(', ')})`);
      }

      let conflictSql = '';
      const onConflictRaw = searchParams.get('on_conflict');
      if (wantsMergeDuplicates || wantsIgnoreDuplicates) {
        const conflictCols = onConflictRaw
          ? onConflictRaw.split(',').map((c) => assertSafeIdent(c.trim()))
          : [];
        const targetExpr = conflictCols.length > 0 ? `(${conflictCols.join(', ')})` : '';
        if (wantsIgnoreDuplicates) {
          conflictSql = ` ON CONFLICT ${targetExpr} DO NOTHING`;
        } else if (conflictCols.length > 0) {
          const conflictNames = new Set(onConflictRaw!.split(',').map((c) => c.trim()));
          const updatableCols = cols.filter((c) => !conflictNames.has(c));
          if (updatableCols.length > 0) {
            const setPairs = updatableCols.map((c) => {
              const sc = assertSafeIdent(c);
              return `${sc} = EXCLUDED.${sc}`;
            });
            conflictSql = ` ON CONFLICT ${targetExpr} DO UPDATE SET ${setPairs.join(', ')}`;
          } else {
            conflictSql = ` ON CONFLICT ${targetExpr} DO NOTHING`;
          }
        }
      }

      const returningSql = wantsRepresentation ? ' RETURNING *' : '';
      const sql = `INSERT INTO public.${safeTable} (${safeCols.join(', ')}) VALUES ${valueTuples.join(', ')}${conflictSql}${returningSql}`;
      const result = await pool.query(sql, insertParams);
      return {
        ok: true,
        status: 201,
        data: (wantsRepresentation ? result.rows : null) as unknown as T,
        errorText: '',
      };
    }

    if (upperMethod === 'PATCH') {
      if (whereClauses.length === 0) {
        return { ok: false, status: 400, data: null, errorText: 'PATCH requires filter criteria' };
      }
      const rec = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
      const entries = Object.entries(rec).filter(([, v]) => v !== undefined);
      if (entries.length === 0) {
        return { ok: true, status: 204, data: null, errorText: '' };
      }
      const colTypes = await getTableColumnTypes(pool, target);
      const setParams: unknown[] = [];
      const setClauses: string[] = [];
      for (const [k, v] of entries) {
        const sc = assertSafeIdent(k);
        setParams.push(normalizeWriteValue(v, colTypes.get(k)));
        setClauses.push(`${sc} = $${setParams.length}`);
      }
      // Re-index WHERE clauses after SET params
      const finalParams: unknown[] = [...setParams];
      const finalWhereClauses: string[] = [];
      for (const [k, v] of searchParams.entries()) {
        if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
        if (k === 'or') {
          finalWhereClauses.push(buildOrGroupClause(v, finalParams));
          continue;
        }
        finalWhereClauses.push(buildFilterClause(k, v, finalParams));
      }
      const returningSql = wantsRepresentation ? ' RETURNING *' : '';
      const sql = `UPDATE public.${safeTable} SET ${setClauses.join(', ')} WHERE ${finalWhereClauses.join(' AND ')}${returningSql}`;
      const client = await pool.connect();
      let result: any;
      try {
        await client.query('BEGIN');
        await client.query(`SELECT set_config('request.jwt.claim.role', 'service_role', true)`);
        result = await client.query(sql, finalParams);
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }
      return {
        ok: true,
        status: wantsRepresentation ? 200 : 204,
        data: (wantsRepresentation ? result.rows : null) as unknown as T,
        errorText: '',
      };
    }

    if (upperMethod === 'DELETE') {
      if (whereClauses.length === 0) {
        return { ok: false, status: 400, data: null, errorText: 'DELETE requires filter criteria' };
      }
      const returningSql = wantsRepresentation ? ' RETURNING *' : '';
      const sql = `DELETE FROM public.${safeTable}${whereSql}${returningSql}`;
      const result = await pool.query(sql, params);
      return {
        ok: true,
        status: wantsRepresentation ? 200 : 204,
        data: (wantsRepresentation ? result.rows : null) as unknown as T,
        errorText: '',
      };
    }

    return { ok: false, status: 405, data: null, errorText: `Unsupported method: ${upperMethod}` };
  } catch (err: any) {
    const code = String(err?.code || '');
    const message = String(err?.message || err || 'PostgreSQL error');
    const detail = String(err?.detail || '');
    const httpStatus = code ? mapPgErrorToHttpStatus(code) : 503;
    return {
      ok: false,
      status: httpStatus,
      data: null,
      errorText: JSON.stringify({ code, message, details: detail }),
    };
  }
}

let auxTablesEnsuredPromise: Promise<boolean> | null = null;

/**
 * Idempotently ensures BIS auxiliary tables exist in PostgreSQL when direct PG mode is available.
 * Safe to call on startup — never drops or alters existing columns destructively.
 */
export function ensureAuxiliaryTablesOnce(): Promise<boolean> {
  if (auxTablesEnsuredPromise) return auxTablesEnsuredPromise;
  auxTablesEnsuredPromise = (async () => {
    const pool = getPool();
    if (!pool) return false;
    const statements = [
      `CREATE TABLE IF NOT EXISTS public.ai_conversations (
        conversation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        title VARCHAR(160) NOT NULL DEFAULT 'Yangi suhbat',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.ai_messages (
        message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL REFERENCES public.ai_conversations(conversation_id) ON DELETE CASCADE,
        role VARCHAR(32) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.teacher_chat_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        title VARCHAR(160) NOT NULL DEFAULT 'Yangi suhbat',
        group_id VARCHAR(120) NOT NULL DEFAULT '',
        book_id VARCHAR(120) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.teacher_chat_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id UUID NOT NULL,
        teacher_id UUID NOT NULL,
        role VARCHAR(32) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.teacher_memory_facts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        category VARCHAR(48) NOT NULL DEFAULT 'preference',
        fact_text TEXT NOT NULL,
        confidence NUMERIC(4,2) NOT NULL DEFAULT 0.85,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.group_unit_progress (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        group_id VARCHAR(120) NOT NULL,
        book_id VARCHAR(120) NOT NULL DEFAULT '',
        book_title VARCHAR(240) NOT NULL DEFAULT '',
        current_unit INT NOT NULL DEFAULT 1,
        total_units INT NOT NULL DEFAULT 12,
        completed_units JSONB NOT NULL DEFAULT '[]'::jsonb,
        extra_units JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.ai_message_feedback (
        feedback_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        user_role VARCHAR(64) NOT NULL DEFAULT 'teacher',
        model_used VARCHAR(160) NOT NULL DEFAULT 'bis-ai',
        user_prompt TEXT NOT NULL DEFAULT '',
        ai_response TEXT NOT NULL DEFAULT '',
        rating VARCHAR(32) NOT NULL,
        issue_category VARCHAR(120),
        comment TEXT,
        message_key VARCHAR(160),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.library_books (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        group_id VARCHAR(120) NOT NULL DEFAULT '',
        is_center_book BOOLEAN NOT NULL DEFAULT FALSE,
        title VARCHAR(240) NOT NULL,
        file_path TEXT NOT NULL DEFAULT '',
        total_units INT NOT NULL DEFAULT 12,
        total_lessons INT NOT NULL DEFAULT 12,
        status VARCHAR(32) NOT NULL DEFAULT 'ready',
        analysis_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.library_books ADD COLUMN IF NOT EXISTS analysis_json JSONB`,
      `ALTER TABLE public.library_books ADD COLUMN IF NOT EXISTS catalog_slug TEXT`,
      `ALTER TABLE public.library_books ADD COLUMN IF NOT EXISTS page_offset INT NOT NULL DEFAULT 0`,
      `CREATE TABLE IF NOT EXISTS public.catalog_books (
        slug TEXT PRIMARY KEY,
        order_index INT NOT NULL DEFAULT 1,
        title VARCHAR(240) NOT NULL,
        short_title VARCHAR(120) NOT NULL DEFAULT '',
        series VARCHAR(80) NOT NULL DEFAULT '',
        level VARCHAR(80) NOT NULL DEFAULT '',
        category VARCHAR(40) NOT NULL DEFAULT 'grammar',
        book_role VARCHAR(40) NOT NULL DEFAULT 'student_book',
        r2_key TEXT NOT NULL UNIQUE,
        paired_slug TEXT,
        paired_r2_key TEXT,
        page_offset INT NOT NULL DEFAULT 0,
        cover_accent VARCHAR(24) NOT NULL DEFAULT '#4F46E5',
        description_uz TEXT NOT NULL DEFAULT '',
        total_printed_pages INT NOT NULL DEFAULT 100,
        total_units INT NOT NULL DEFAULT 1,
        revisions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.catalog_book_units (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_slug TEXT NOT NULL REFERENCES public.catalog_books(slug) ON DELETE CASCADE,
        unit_number INT NOT NULL,
        code VARCHAR(40) NOT NULL DEFAULT '',
        title VARCHAR(240) NOT NULL,
        page_start INT NOT NULL DEFAULT 1,
        page_end INT NOT NULL DEFAULT 1,
        sb_page_start INT,
        sb_page_end INT,
        wb_page_start INT,
        wb_page_end INT,
        homework_text TEXT NOT NULL DEFAULT '',
        sub_units_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (book_slug, unit_number)
      )`,
      `CREATE TABLE IF NOT EXISTS public.library_chunks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL,
        teacher_id UUID NOT NULL,
        group_id VARCHAR(120) NOT NULL DEFAULT '',
        unit_number INT NOT NULL DEFAULT 1,
        page_number INT NOT NULL DEFAULT 1,
        content TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.lesson_unit_schedule (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL,
        group_id VARCHAR(120) NOT NULL DEFAULT '',
        teacher_id UUID NOT NULL,
        lesson_index INT NOT NULL DEFAULT 1,
        lesson_date VARCHAR(32) NOT NULL DEFAULT '',
        unit_title VARCHAR(240) NOT NULL DEFAULT '',
        page_range VARCHAR(64) NOT NULL DEFAULT '',
        status VARCHAR(32) NOT NULL DEFAULT 'planned',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.library_material_comments (
        comment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        material_id VARCHAR(120) NOT NULL,
        author_id UUID NOT NULL,
        author_name VARCHAR(160) NOT NULL DEFAULT 'Ustoz',
        author_role VARCHAR(64) NOT NULL DEFAULT 'O''qituvchi',
        body_text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        group_id VARCHAR(120),
        type VARCHAR(64) NOT NULL DEFAULT 'general',
        title VARCHAR(240) NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        action_url VARCHAR(320) NOT NULL DEFAULT '',
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        scheduled_for TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.book_unit_kits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL,
        unit_number INT NOT NULL,
        unit_title VARCHAR(240) NOT NULL DEFAULT '',
        page_start INT NOT NULL DEFAULT 1,
        page_end INT NOT NULL DEFAULT 1,
        summary_uz TEXT NOT NULL DEFAULT '',
        recommended_test_types JSONB NOT NULL DEFAULT '[]'::jsonb,
        frozen_homework_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        frozen_vocab_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (book_id, unit_number)
      )`,
      `CREATE TABLE IF NOT EXISTS public.ai_feedback_lessons (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        message_id VARCHAR(160) NOT NULL DEFAULT '',
        rating VARCHAR(24) NOT NULL DEFAULT 'up',
        comment TEXT NOT NULL DEFAULT '',
        learned_rule TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.live_lesson_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        group_id TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT '',
        schedule_type TEXT NOT NULL DEFAULT '3_days_weekly',
        duration_minutes INT NOT NULL DEFAULT 90,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 minutes'),
        ended_at TIMESTAMPTZ,
        status TEXT NOT NULL DEFAULT 'live',
        end_notified BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.homework_assignments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        group_id TEXT NOT NULL,
        book_id UUID,
        unit_number INT,
        title TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'exercise',
        category TEXT NOT NULL DEFAULT 'course_lesson',
        source_book_id TEXT,
        page_start INT,
        page_end INT,
        questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        due_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.book_units (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL,
        unit_number INT NOT NULL,
        unit_label TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        page_start INT NOT NULL DEFAULT 1,
        page_end INT NOT NULL DEFAULT 1,
        topic_summary TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (book_id, unit_number)
      )`,
      `CREATE TABLE IF NOT EXISTS public.reception_alerts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        group_id TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT '',
        student_id TEXT,
        student_name TEXT NOT NULL DEFAULT '',
        attendance_status TEXT NOT NULL DEFAULT 'absent',
        reason TEXT NOT NULL DEFAULT '',
        lesson_date DATE NOT NULL DEFAULT CURRENT_DATE,
        is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.library_book_comments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id TEXT NOT NULL,
        teacher_id UUID NOT NULL,
        author_name TEXT NOT NULL DEFAULT 'Ustoz',
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.parent_call_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL,
        group_id UUID,
        alert_id UUID,
        called_by UUID,
        parent_name TEXT DEFAULT '',
        parent_phone TEXT DEFAULT '',
        outcome VARCHAR(32) NOT NULL DEFAULT 'resolved',
        note TEXT DEFAULT '',
        lesson_date DATE NOT NULL DEFAULT CURRENT_DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.student_group_transfers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL,
        from_group_id UUID,
        to_group_id UUID,
        transferred_by UUID,
        reason TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.sms_delivery_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        recipient_user_id UUID,
        phone TEXT NOT NULL,
        sms_type VARCHAR(40) NOT NULL DEFAULT 'credentials',
        message_preview TEXT NOT NULL DEFAULT '',
        provider VARCHAR(32) NOT NULL DEFAULT 'traccar',
        status VARCHAR(32) NOT NULL DEFAULT 'queued',
        provider_response TEXT DEFAULT '',
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.support_slots (
        slot_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        support_teacher_id UUID,
        support_teacher_name VARCHAR(160) NOT NULL DEFAULT 'Support ustoz',
        slot_date DATE NOT NULL DEFAULT CURRENT_DATE,
        slot_time VARCHAR(20) NOT NULL DEFAULT '15:00',
        room_number VARCHAR(60) NOT NULL DEFAULT 'Support xona',
        student_id UUID,
        group_id UUID,
        weak_topic TEXT DEFAULT '',
        status VARCHAR(30) NOT NULL DEFAULT 'available',
        main_teacher_id UUID,
        booked_by_user_id UUID,
        outcome_notes TEXT DEFAULT '',
        mastery_after_pct INT,
        completed_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.support_slots
        ADD COLUMN IF NOT EXISTS main_teacher_id UUID,
        ADD COLUMN IF NOT EXISTS booked_by_user_id UUID,
        ADD COLUMN IF NOT EXISTS outcome_notes TEXT DEFAULT '',
        ADD COLUMN IF NOT EXISTS mastery_after_pct INT,
        ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
      `CREATE TABLE IF NOT EXISTS public.trial_lessons (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_name TEXT NOT NULL,
        student_phone TEXT DEFAULT '',
        parent_name TEXT DEFAULT '',
        parent_phone TEXT DEFAULT '',
        student_user_id UUID,
        teacher_id UUID,
        group_id UUID,
        trial_date DATE NOT NULL DEFAULT CURRENT_DATE,
        trial_time VARCHAR(20) NOT NULL DEFAULT '14:00',
        attended_trial BOOLEAN DEFAULT NULL,
        test_score INT,
        assessed_level VARCHAR(60) DEFAULT '',
        teacher_feedback TEXT DEFAULT '',
        attended_next_lesson BOOLEAN DEFAULT NULL,
        contacted BOOLEAN NOT NULL DEFAULT FALSE,
        contacted_at TIMESTAMPTZ,
        contact_note TEXT DEFAULT '',
        status VARCHAR(32) NOT NULL DEFAULT 'scheduled',
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS student_description TEXT DEFAULT '',
        ADD COLUMN IF NOT EXISTS base_salary_share_pct INT DEFAULT 50,
        ADD COLUMN IF NOT EXISTS payout_card_number VARCHAR(64) DEFAULT ''`,
      `ALTER TABLE public.group_enrollments
        ADD COLUMN IF NOT EXISTS enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS is_red_list BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS red_list_reason TEXT DEFAULT '',
        ADD COLUMN IF NOT EXISTS student_note TEXT DEFAULT ''`,
      `ALTER TABLE public.groups
        ADD COLUMN IF NOT EXISTS max_students INT NOT NULL DEFAULT 15`,
      `ALTER TABLE public.library_books
        ADD COLUMN IF NOT EXISTS book_category VARCHAR(32) NOT NULL DEFAULT 'coursebook'`,
      `CREATE TABLE IF NOT EXISTS public.center_coin_budgets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        budget_month VARCHAR(7) NOT NULL UNIQUE,
        total_coins INT NOT NULL DEFAULT 1000,
        updated_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.teacher_coin_allocations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        budget_month VARCHAR(7) NOT NULL,
        teacher_id UUID NOT NULL,
        allocated_coins INT NOT NULL DEFAULT 0,
        is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(budget_month, teacher_id)
      )`,
      `CREATE TABLE IF NOT EXISTS public.student_coin_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL,
        teacher_id UUID,
        group_id UUID,
        budget_month VARCHAR(7) NOT NULL,
        delta_coins INT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.teacher_payout_transfers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id UUID NOT NULL,
        billing_month VARCHAR(7) NOT NULL,
        amount_uzs BIGINT NOT NULL,
        payout_card_number VARCHAR(64) NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        paid_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.groups
        ADD COLUMN IF NOT EXISTS max_capacity INT DEFAULT 14`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS branch_name TEXT NOT NULL DEFAULT 'Asosiy filial'`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS total_crystals INT NOT NULL DEFAULT 0`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS total_stars INT NOT NULL DEFAULT 0`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS referral_code VARCHAR(32)`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS streak_days INT NOT NULL DEFAULT 0`,
      `CREATE TABLE IF NOT EXISTS public.lead_channels (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
        channel_type VARCHAR(32) NOT NULL,
        display_name TEXT NOT NULL DEFAULT '',
        external_page_id TEXT DEFAULT '',
        access_token TEXT DEFAULT '',
        chat_id TEXT NOT NULL DEFAULT '',
        webhook_verify_token TEXT NOT NULL DEFAULT '',
        meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        webhook_key TEXT NOT NULL UNIQUE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_event_at TIMESTAMPTZ,
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.lead_channels
        ADD COLUMN IF NOT EXISTS chat_id TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS webhook_verify_token TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS meta_json JSONB NOT NULL DEFAULT '{}'::jsonb`,
      `CREATE TABLE IF NOT EXISTS public.leads (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
        channel_id UUID,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        phone_normalized TEXT NOT NULL DEFAULT '',
        username TEXT DEFAULT '',
        external_user_id TEXT DEFAULT '',
        external_lead_id TEXT DEFAULT '',
        source VARCHAR(32) NOT NULL DEFAULT 'phone',
        channel_type VARCHAR(32) NOT NULL DEFAULT '',
        source_detail TEXT DEFAULT '',
        interested_course TEXT DEFAULT '',
        preferred_time TEXT DEFAULT '',
        stage VARCHAR(32) NOT NULL DEFAULT 'new',
        assigned_to UUID,
        trial_lesson_id UUID,
        converted_student_id UUID,
        last_answer TEXT DEFAULT '',
        last_outcome VARCHAR(32) DEFAULT '',
        next_call_at TIMESTAMPTZ,
        call_count INT NOT NULL DEFAULT 0,
        first_called_at TIMESTAMPTZ,
        last_called_at TIMESTAMPTZ,
        referral_code VARCHAR(32) NOT NULL DEFAULT '',
        referrer_student_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.leads
        ADD COLUMN IF NOT EXISTS channel_type VARCHAR(32) NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS referral_code VARCHAR(32) NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS referrer_student_id UUID`,
      `CREATE TABLE IF NOT EXISTS public.channel_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        channel_id UUID REFERENCES public.lead_channels(id) ON DELETE SET NULL,
        lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
        platform VARCHAR(32) NOT NULL DEFAULT 'instagram_dm',
        external_thread_id TEXT NOT NULL DEFAULT '',
        external_message_id TEXT NOT NULL DEFAULT '',
        sender_id TEXT NOT NULL DEFAULT '',
        sender_username TEXT NOT NULL DEFAULT '',
        sender_name TEXT NOT NULL DEFAULT '',
        direction VARCHAR(16) NOT NULL CHECK (direction IN ('inbound', 'outbound')),
        message_text TEXT NOT NULL DEFAULT '',
        media_url TEXT NOT NULL DEFAULT '',
        delivery_status VARCHAR(24) NOT NULL DEFAULT 'received',
        raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_channel_messages_thread
        ON public.channel_messages (platform, external_thread_id, created_at ASC)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_messages_ext_msg
        ON public.channel_messages (platform, external_message_id) WHERE external_message_id <> ''`,
      `ALTER TABLE public.teacher_chat_messages
        ADD COLUMN IF NOT EXISTS metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb`,
      `ALTER TABLE public.student_parent_contacts
        ADD COLUMN IF NOT EXISTS extra_phones JSONB NOT NULL DEFAULT '[]'::jsonb`,
      `ALTER TABLE public.groups
        ADD COLUMN IF NOT EXISTS third_teacher_id UUID`,
      `CREATE TABLE IF NOT EXISTS public.center_payment_settings (
        id VARCHAR(40) PRIMARY KEY DEFAULT 'default',
        branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
        card_number TEXT NOT NULL DEFAULT '',
        card_holder TEXT NOT NULL DEFAULT '',
        bank_name TEXT NOT NULL DEFAULT '',
        instructions_uz TEXT NOT NULL DEFAULT 'To''lovni amalga oshirgach, chek suratini shu botga yuboring.',
        monthly_due_day INT NOT NULL DEFAULT 5,
        updated_by UUID,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `INSERT INTO public.center_payment_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS public.payment_receipt_submissions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
        teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        parent_telegram_chat_id TEXT NOT NULL DEFAULT '',
        parent_name TEXT NOT NULL DEFAULT '',
        parent_phone TEXT NOT NULL DEFAULT '',
        amount_uzs BIGINT NOT NULL DEFAULT 0,
        billing_month VARCHAR(7) NOT NULL DEFAULT '',
        months_covered INT NOT NULL DEFAULT 1,
        is_prepayment BOOLEAN NOT NULL DEFAULT FALSE,
        receipt_url TEXT NOT NULL DEFAULT '',
        receipt_storage_path TEXT NOT NULL DEFAULT '',
        telegram_file_id TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        reviewed_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        review_note TEXT NOT NULL DEFAULT '',
        linked_payment_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_payment_receipts_status ON public.payment_receipt_submissions (status, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS public.telegram_bot_sessions (
        chat_id TEXT PRIMARY KEY,
        channel_id UUID REFERENCES public.lead_channels(id) ON DELETE SET NULL,
        linked_phone TEXT NOT NULL DEFAULT '',
        parent_name TEXT NOT NULL DEFAULT '',
        linked_student_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        active_student_id UUID,
        active_teacher_id UUID,
        state VARCHAR(64) NOT NULL DEFAULT 'idle',
        state_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.parent_change_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
        parent_telegram_chat_id TEXT NOT NULL DEFAULT '',
        parent_name TEXT NOT NULL DEFAULT '',
        parent_phone TEXT NOT NULL DEFAULT '',
        request_type VARCHAR(32) NOT NULL DEFAULT 'schedule_change',
        message_text TEXT NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'rejected')),
        handled_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        reply_text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.parent_telegram_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        chat_id TEXT NOT NULL,
        student_id UUID,
        group_id UUID,
        channel_id UUID,
        branch_name TEXT DEFAULT '',
        parent_name TEXT DEFAULT '',
        parent_phone TEXT DEFAULT '',
        direction VARCHAR(16) NOT NULL DEFAULT 'inbound',
        message_type VARCHAR(32) NOT NULL DEFAULT 'general',
        message_text TEXT NOT NULL,
        telegram_message_id TEXT DEFAULT '',
        sent_by_user_id UUID,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_parent_tg_msg_chat ON public.parent_telegram_messages (chat_id, created_at DESC)`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lead_code VARCHAR(32)`,
      `ALTER TABLE public.trial_lessons ADD COLUMN IF NOT EXISTS absence_reason TEXT DEFAULT ''`,
      `ALTER TABLE public.trial_lessons ADD COLUMN IF NOT EXISTS next_decision VARCHAR(32) DEFAULT ''`,
      `ALTER TABLE public.trial_lessons ADD COLUMN IF NOT EXISTS next_trial_date DATE`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS approval_status VARCHAR(32) NOT NULL DEFAULT 'active'`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS requested_by_teacher_id UUID`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS approved_by_user_id UUID`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS launched_at TIMESTAMPTZ`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT ''`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS proposal_note TEXT DEFAULT ''`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS min_students_to_launch INTEGER NOT NULL DEFAULT 4`,
      `CREATE INDEX IF NOT EXISTS idx_groups_approval_status ON public.groups (approval_status)`,
      `CREATE TABLE IF NOT EXISTS public.user_online_status (
        user_id UUID PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
        is_online BOOLEAN NOT NULL DEFAULT FALSE,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.lead_call_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
        actor_user_id UUID,
        actor_name TEXT DEFAULT '',
        entry_type VARCHAR(24) NOT NULL DEFAULT 'call',
        outcome VARCHAR(32) DEFAULT '',
        answer_text TEXT NOT NULL DEFAULT '',
        next_call_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.user_activity_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        user_name TEXT NOT NULL DEFAULT '',
        connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        disconnected_at TIMESTAMPTZ,
        duration_seconds INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_user_activity_sessions_user_conn
        ON public.user_activity_sessions (user_id, connected_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_user_activity_sessions_open
        ON public.user_activity_sessions (user_id) WHERE disconnected_at IS NULL`,
      `ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'parent'`,
      `CREATE TABLE IF NOT EXISTS public.parent_student_links (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        parent_user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        student_user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        relationship VARCHAR(32) NOT NULL DEFAULT 'parent',
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (parent_user_id, student_user_id)
      )`,
      `CREATE TABLE IF NOT EXISTS public.parent_notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
        notif_type VARCHAR(32) NOT NULL DEFAULT 'attendance',
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        teacher_note TEXT NOT NULL DEFAULT '',
        meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.cashboxes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL UNIQUE,
        branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
        cashbox_type VARCHAR(24) NOT NULL DEFAULT 'cash',
        opening_balance_som BIGINT NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.expense_categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL UNIQUE,
        is_marketing BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.expenses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        category_id UUID REFERENCES public.expense_categories(id) ON DELETE SET NULL,
        category_name TEXT NOT NULL,
        cashbox_id UUID REFERENCES public.cashboxes(id) ON DELETE SET NULL,
        branch_name TEXT NOT NULL DEFAULT '',
        marketing_source VARCHAR(32) NOT NULL DEFAULT '',
        amount_som BIGINT NOT NULL CHECK (amount_som > 0),
        expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
        note TEXT NOT NULL DEFAULT '',
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
        cancel_reason TEXT NOT NULL DEFAULT '',
        cancelled_at TIMESTAMPTZ,
        cancelled_by UUID,
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.staff_kpi_settings (
        id VARCHAR(32) PRIMARY KEY DEFAULT 'default',
        lead_kpi_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00,
        payment_kpi_pct NUMERIC(5,2) NOT NULL DEFAULT 1.00,
        payment_kpi_cutoff_day INT NOT NULL DEFAULT 7,
        work_hours_start VARCHAR(5) NOT NULL DEFAULT '08:30',
        work_hours_end VARCHAR(5) NOT NULL DEFAULT '21:00',
        lead_sla_minutes INT NOT NULL DEFAULT 15,
        updated_by UUID,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.staff_payroll_profiles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        full_name TEXT NOT NULL,
        position_title TEXT NOT NULL DEFAULT 'Administrator',
        branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
        fixed_salary_som BIGINT NOT NULL DEFAULT 0,
        effective_from_month VARCHAR(7) NOT NULL DEFAULT TO_CHAR(NOW(), 'YYYY-MM'),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.staff_payroll_adjustments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        staff_profile_id UUID NOT NULL REFERENCES public.staff_payroll_profiles(id) ON DELETE CASCADE,
        billing_month VARCHAR(7) NOT NULL,
        adj_type VARCHAR(16) NOT NULL CHECK (adj_type IN ('bonus', 'fine')),
        amount_som BIGINT NOT NULL CHECK (amount_som > 0),
        reason TEXT NOT NULL,
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.staff_payroll_payouts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        staff_profile_id UUID NOT NULL REFERENCES public.staff_payroll_profiles(id) ON DELETE CASCADE,
        cashbox_id UUID REFERENCES public.cashboxes(id) ON DELETE SET NULL,
        billing_month VARCHAR(7) NOT NULL,
        amount_som BIGINT NOT NULL CHECK (amount_som > 0),
        payment_method VARCHAR(24) NOT NULL DEFAULT 'cash',
        payout_date DATE NOT NULL DEFAULT CURRENT_DATE,
        note TEXT NOT NULL DEFAULT '',
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
        cancel_reason TEXT NOT NULL DEFAULT '',
        cancelled_at TIMESTAMPTZ,
        cancelled_by UUID,
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.student_refunds (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
        cashbox_id UUID REFERENCES public.cashboxes(id) ON DELETE SET NULL,
        attended_lessons INT NOT NULL DEFAULT 0,
        total_lessons INT NOT NULL DEFAULT 12,
        paid_amount_som BIGINT NOT NULL DEFAULT 0,
        refund_amount_som BIGINT NOT NULL CHECK (refund_amount_som >= 0),
        reason TEXT NOT NULL,
        refund_date DATE NOT NULL DEFAULT CURRENT_DATE,
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.lead_tags (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL UNIQUE,
        color VARCHAR(16) NOT NULL DEFAULT '#2563EB',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.telephony_config (
        id VARCHAR(32) PRIMARY KEY DEFAULT 'default',
        provider VARCHAR(32) NOT NULL DEFAULT 'custom',
        api_url TEXT NOT NULL DEFAULT '',
        api_key TEXT NOT NULL DEFAULT '',
        webhook_secret TEXT NOT NULL DEFAULT '',
        caller_id TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.leads
        ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS sla_due_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS first_response_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS utm_source TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS utm_campaign TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS created_by_user_id UUID`,
      `ALTER TABLE public.lead_call_logs
        ADD COLUMN IF NOT EXISTS recording_url TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS duration_sec INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS call_direction VARCHAR(16) NOT NULL DEFAULT 'outbound',
        ADD COLUMN IF NOT EXISTS telephony_call_id TEXT NOT NULL DEFAULT ''`,
      `CREATE TABLE IF NOT EXISTS public.homework_submissions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        assignment_id UUID NOT NULL REFERENCES public.homework_assignments(id) ON DELETE CASCADE,
        student_id TEXT NOT NULL,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        answer_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        audio_path TEXT NOT NULL DEFAULT '',
        file_path TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'grading', 'reviewed', 'returned'))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_homework_submissions_assignment_id
        ON public.homework_submissions (assignment_id, submitted_at DESC)`,
      `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS telegram_linked_at TIMESTAMPTZ`,
      `CREATE TABLE IF NOT EXISTS public.centers (
        center_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_code VARCHAR(12) NOT NULL UNIQUE,
        name TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        is_public BOOLEAN NOT NULL DEFAULT TRUE,
        billing_plan_code VARCHAR(32) NOT NULL DEFAULT 'free_core',
        payment_methods_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        free_tier_limits_json JSONB NOT NULL DEFAULT '{"ai_turns_daily":10,"mock_tests_monthly":3}'::jsonb,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS membership_locked_by_center BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL`,
      `ALTER TABLE public.leads
        ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS placement_score_pct NUMERIC(5,2),
        ADD COLUMN IF NOT EXISTS placement_passed BOOLEAN`,
      `ALTER TABLE public.centers ADD COLUMN IF NOT EXISTS use_platform_catalog BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE public.library_books ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL`,
      `ALTER TABLE public.library_materials ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL`,
      `ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS is_verified_student BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS verified_badge_reason TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ`,
      `CREATE TABLE IF NOT EXISTS public.student_badge_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id UUID REFERENCES public.centers(center_id) ON DELETE SET NULL,
        student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
        requested_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        requested_by_name VARCHAR(160) NOT NULL DEFAULT '',
        reason_uz TEXT NOT NULL,
        attendance_pct NUMERIC(5,2),
        avg_score_pct NUMERIC(5,2),
        debt_som BIGINT NOT NULL DEFAULT 0,
        marked_lessons INTEGER NOT NULL DEFAULT 0,
        meets_criteria BOOLEAN NOT NULL DEFAULT FALSE,
        status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','revoked')),
        reviewed_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        reviewed_by_name VARCHAR(160) NOT NULL DEFAULT '',
        review_note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ
      )`,
      `CREATE TABLE IF NOT EXISTS public.placement_tests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id UUID NOT NULL REFERENCES public.centers(center_id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        level_target VARCHAR(64) NOT NULL DEFAULT 'Elementary',
        description TEXT NOT NULL DEFAULT '',
        passing_score_pct INT NOT NULL DEFAULT 60,
        questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_by UUID,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.placement_test_attempts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        test_id UUID NOT NULL REFERENCES public.placement_tests(id) ON DELETE CASCADE,
        center_id UUID NOT NULL REFERENCES public.centers(center_id) ON DELETE CASCADE,
        user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        candidate_name TEXT NOT NULL DEFAULT '',
        candidate_phone TEXT NOT NULL DEFAULT '',
        score_pct INT NOT NULL DEFAULT 0,
        correct_count INT NOT NULL DEFAULT 0,
        total_questions INT NOT NULL DEFAULT 0,
        passed BOOLEAN NOT NULL DEFAULT FALSE,
        lead_id UUID,
        answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS app_platform VARCHAR(32) NOT NULL DEFAULT ''`,
      `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS app_installed_at TIMESTAMPTZ`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lost_reason TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lost_note TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS trial_at TIMESTAMPTZ`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS trial_reminder_sent_at TIMESTAMPTZ`,
      `CREATE INDEX IF NOT EXISTS idx_leads_lost_reason ON public.leads (branch_name, stage, lost_reason) WHERE lost_reason <> ''`,
      `CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        user_name TEXT NOT NULL DEFAULT '',
        user_role VARCHAR(32) NOT NULL DEFAULT 'unknown',
        provider VARCHAR(32) NOT NULL DEFAULT 'unknown',
        model VARCHAR(140) NOT NULL DEFAULT 'unknown',
        task VARCHAR(40) NOT NULL DEFAULT 'chat',
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        is_estimated BOOLEAN NOT NULL DEFAULT FALSE,
        audio_seconds NUMERIC(8,2) NOT NULL DEFAULT 0,
        chars_count INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        is_error BOOLEAN NOT NULL DEFAULT FALSE,
        status_code INTEGER NOT NULL DEFAULT 200,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created ON public.ai_usage_logs (created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created ON public.ai_usage_logs (user_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_model_created ON public.ai_usage_logs (provider, model, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS public.ai_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        global_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        disabled_message TEXT NOT NULL DEFAULT 'AI tizimi administrator tomonidan vaqtincha to''xtatilgan.',
        usd_to_uzs_rate NUMERIC(12,2) NOT NULL DEFAULT 12800,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by UUID
      )`,
      `INSERT INTO public.ai_settings (id, global_enabled, usd_to_uzs_rate) VALUES (1, TRUE, 12800) ON CONFLICT (id) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS public.ai_limits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        scope_type VARCHAR(16) NOT NULL CHECK (scope_type IN ('role', 'user')),
        scope_key VARCHAR(64) NOT NULL,
        daily_token_limit INTEGER NOT NULL DEFAULT 0,
        monthly_token_limit INTEGER NOT NULL DEFAULT 0,
        daily_voice_turns_limit INTEGER NOT NULL DEFAULT 0,
        monthly_voice_turns_limit INTEGER NOT NULL DEFAULT 0,
        daily_requests_limit INTEGER NOT NULL DEFAULT 0,
        is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
        block_reason TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by UUID,
        UNIQUE (scope_type, scope_key)
      )`,
      `INSERT INTO public.ai_limits (scope_type, scope_key, daily_token_limit, monthly_token_limit, daily_voice_turns_limit, monthly_voice_turns_limit, daily_requests_limit)
       VALUES
         ('role', 'student', 60000, 1000000, 30, 500, 120),
         ('role', 'main_teacher', 200000, 4000000, 60, 1000, 400),
         ('role', 'support_teacher', 150000, 3000000, 60, 1000, 300),
         ('role', 'reception', 200000, 4000000, 40, 800, 400),
         ('role', 'director', 0, 0, 0, 0, 0)
       ON CONFLICT (scope_type, scope_key) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS public.ai_provider_keys (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider VARCHAR(32) NOT NULL,
        label VARCHAR(100) NOT NULL DEFAULT '',
        api_key_enc TEXT NOT NULL,
        api_key_hint VARCHAR(32) NOT NULL DEFAULT '',
        base_url TEXT NOT NULL DEFAULT '',
        default_model VARCHAR(140) NOT NULL DEFAULT '',
        priority INTEGER NOT NULL DEFAULT 10,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_test_ok BOOLEAN,
        last_test_at TIMESTAMPTZ,
        last_test_error TEXT NOT NULL DEFAULT '',
        created_by UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.platform_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        center_name TEXT NOT NULL DEFAULT 'Blue Education',
        support_phone TEXT NOT NULL DEFAULT '',
        telegram_bot_url TEXT NOT NULL DEFAULT '',
        instagram_url TEXT NOT NULL DEFAULT '',
        working_hours TEXT NOT NULL DEFAULT '08:00 – 20:00',
        default_monthly_price BIGINT NOT NULL DEFAULT 550000,
        default_min_students INTEGER NOT NULL DEFAULT 4,
        maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
        announcement_banner TEXT NOT NULL DEFAULT '',
        app_android_apk_url TEXT NOT NULL DEFAULT '',
        app_windows_exe_url TEXT NOT NULL DEFAULT '',
        app_macos_dmg_url TEXT NOT NULL DEFAULT '',
        app_ios_url TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by UUID
      )`,
      `INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
      // Phase 3: Isolated workspaces, O'RQ-547 deletion, freeze/tanaffus, month-locks & discount limits
      `ALTER TYPE public.student_group_status ADD VALUE IF NOT EXISTS 'frozen'`,
      `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
      `DO $$
      DECLARE v_len INT;
      BEGIN
        SELECT character_maximum_length INTO v_len FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'phone';
        IF v_len IS NOT NULL AND v_len < 64 THEN
          DROP VIEW IF EXISTS public.v_attendance_archive_history;
          DROP VIEW IF EXISTS public.v_payments_archive_history;
          ALTER TABLE public.users ALTER COLUMN phone TYPE VARCHAR(64);
          CREATE VIEW public.v_attendance_archive_history AS
            SELECT r.record_id, s.lesson_date, g.group_code, u.user_id AS student_id,
              u.full_name AS student_name, u.phone AS student_phone, (r.attendance)::text AS attendance_status,
              r.late_minutes, r.attendance_reason, r.check_in_at, r.check_out_at, r.activity_grade_1_5, r.marked_at
            FROM lesson_student_records r JOIN users u ON u.user_id = r.student_id
              LEFT JOIN groups g ON g.group_id = r.group_id LEFT JOIN group_lesson_schedule s ON s.schedule_id = r.schedule_id;
          CREATE VIEW public.v_payments_archive_history AS
            SELECT p.payment_id, p.receipt_no, p.billing_month, g.group_code, u.user_id AS student_id,
              u.full_name AS student_name, u.phone AS student_phone, p.expected_amount_som, p.discount_pct,
              p.paid_amount_som, p.payment_method, p.payment_status, p.receipt_note, p.paid_at
            FROM student_tuition_payments p JOIN users u ON u.user_id = p.student_id
              LEFT JOIN groups g ON g.group_id = p.group_id;
        END IF;
      END $$`,
      `ALTER TABLE public.centers ADD COLUMN IF NOT EXISTS invite_code TEXT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_centers_invite_code ON public.centers (invite_code) WHERE invite_code IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS public.student_center_memberships (
        membership_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
        center_id UUID NOT NULL REFERENCES public.centers(center_id) ON DELETE CASCADE,
        status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'suspended')),
        joined_via_code TEXT,
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (student_id, center_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_scm_student ON public.student_center_memberships (student_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_scm_center ON public.student_center_memberships (center_id, status)`,
      `CREATE TABLE IF NOT EXISTS public.security_audit_logs (
        audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        actor_ip TEXT,
        app_mode VARCHAR(30),
        action_type VARCHAR(80) NOT NULL,
        entity_type VARCHAR(60),
        entity_id TEXT,
        summary_text TEXT,
        payload_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_security_audit_created_at ON public.security_audit_logs (created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
        request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        user_role VARCHAR(32) NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled')),
        auth_method VARCHAR(32) NOT NULL DEFAULT 'password',
        sessions_revoked_count INTEGER NOT NULL DEFAULT 0,
        scrubbed_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )`,
      `CREATE INDEX IF NOT EXISTS idx_adr_user_id ON public.account_deletion_requests (user_id, requested_at DESC)`,
      `ALTER TABLE public.group_enrollments ADD COLUMN IF NOT EXISTS paused_from DATE`,
      `ALTER TABLE public.group_enrollments ADD COLUMN IF NOT EXISTS paused_until DATE`,
      `ALTER TABLE public.group_enrollments ADD COLUMN IF NOT EXISTS pause_reason TEXT`,
      `CREATE TABLE IF NOT EXISTS public.accounting_month_locks (
        billing_month TEXT PRIMARY KEY CHECK (billing_month ~ '^\\d{4}-\\d{2}$'),
        is_locked BOOLEAN NOT NULL DEFAULT FALSE,
        locked_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        locked_reason TEXT NOT NULL DEFAULT '',
        locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS public.role_discount_limits (
        role TEXT PRIMARY KEY,
        max_discount_pct NUMERIC(5,2) NOT NULL CHECK (max_discount_pct >= 0 AND max_discount_pct <= 100),
        updated_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `INSERT INTO public.role_discount_limits (role, max_discount_pct) VALUES ('reception', 10), ('director', 50), ('admin', 100), ('super_admin', 100), ('owner', 100) ON CONFLICT (role) DO NOTHING`,
      // Phase 5: Adaptive placement, holidays, makeup tokens, substitutions, feedback, offline attendance sync
      `CREATE TABLE IF NOT EXISTS public.placement_audio_reviews (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_or_lead_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        center_id UUID,
        target_level VARCHAR(60) NOT NULL DEFAULT 'A1_beginner',
        preferred_group_id UUID,
        skill_breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        composite_score_pct NUMERIC(5,2),
        audio_url TEXT NOT NULL DEFAULT '',
        status VARCHAR(32) NOT NULL DEFAULT 'pending',
        decided_level VARCHAR(60),
        decided_by_user_id UUID,
        decided_at TIMESTAMPTZ,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_par_status_created ON public.placement_audio_reviews (status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_par_center_status ON public.placement_audio_reviews (center_id, status)`,
      `CREATE TABLE IF NOT EXISTS public.placement_waitlist (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_or_lead_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        center_id UUID,
        target_level VARCHAR(60) NOT NULL DEFAULT 'A1_beginner',
        preferred_group_id UUID,
        entry_type VARCHAR(32) NOT NULL DEFAULT 'waitlist',
        status VARCHAR(32) NOT NULL DEFAULT 'waiting',
        hold_expires_at TIMESTAMPTZ,
        notes TEXT NOT NULL DEFAULT '',
        updated_by_user_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_pwl_status_created ON public.placement_waitlist (status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_pwl_center_level_status ON public.placement_waitlist (center_id, target_level, status)`,
      `CREATE TABLE IF NOT EXISTS public.center_holidays (
        holiday_date DATE PRIMARY KEY,
        holiday_title VARCHAR(120) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE public.center_holidays ADD COLUMN IF NOT EXISTS center_id UUID`,
      `ALTER TABLE public.center_holidays ADD COLUMN IF NOT EXISTS holiday_type VARCHAR(40) NOT NULL DEFAULT 'public'`,
      `ALTER TABLE public.center_holidays ADD COLUMN IF NOT EXISTS is_recurring_yearly BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE public.center_holidays ADD COLUMN IF NOT EXISTS created_by_user_id UUID`,
      `ALTER TABLE public.center_holidays ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT ''`,
      `CREATE TABLE IF NOT EXISTS public.makeup_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id UUID,
        student_id UUID NOT NULL,
        origin_group_id UUID,
        origin_lesson_date DATE,
        reason TEXT NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'available',
        expires_at DATE,
        redeemed_group_id UUID,
        redeemed_lesson_date DATE,
        redeemed_at TIMESTAMPTZ,
        redeemed_by_user_id UUID,
        issued_by_user_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_makeup_student_status ON public.makeup_tokens (student_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_makeup_status_expires ON public.makeup_tokens (status, expires_at)`,
      `CREATE TABLE IF NOT EXISTS public.teacher_substitutions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id UUID,
        group_id UUID NOT NULL,
        original_teacher_id UUID NOT NULL,
        substitute_teacher_id UUID NOT NULL,
        lesson_date DATE NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'scheduled',
        created_by_user_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_tsub_group_date ON public.teacher_substitutions (group_id, lesson_date DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_tsub_sub_teacher_date ON public.teacher_substitutions (substitute_teacher_id, lesson_date)`,
      `CREATE TABLE IF NOT EXISTS public.anonymous_feedback (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id UUID,
        is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
        user_id UUID,
        author_role VARCHAR(40),
        category VARCHAR(48) NOT NULL DEFAULT 'general',
        rating SMALLINT CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
        message TEXT NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'new',
        director_note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_anon_fb_status_created ON public.anonymous_feedback (status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_anon_fb_category_created ON public.anonymous_feedback (category, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS public.attendance_sync_ops (
        client_op_id VARCHAR(128) PRIMARY KEY,
        group_id UUID NOT NULL,
        student_id UUID NOT NULL,
        lesson_date DATE NOT NULL,
        attendance VARCHAR(32) NOT NULL,
        schedule_id UUID,
        record_id UUID,
        synced_by_user_id UUID,
        synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_att_sync_group_date ON public.attendance_sync_ops (group_id, lesson_date DESC)`,
    ];
    for (const stmt of statements) {
      try {
        await pool.query(stmt);
      } catch (err: any) {
        // Non-fatal: e.g. extension or privilege constraint on a single table
        console.warn('[PG Ensure Table Warning]:', String(err?.message || err).slice(0, 140));
      }
    }
    columnTypeCache.clear();
    return true;
  })();
  return auxTablesEnsuredPromise;
}

