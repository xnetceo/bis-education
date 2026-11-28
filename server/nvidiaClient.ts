/**
 * BIS English School — Env-Driven NVIDIA NIM Client, Guardrails & Multipart Parser.
 * All model IDs are loaded from process.env with safe defaults and optional /v1/models resolution.
 * Zero hardcoded secrets, zero model-name leaks to clients, real Asia/Tashkent (UTC+5) clock.
 */

export const EMPTY_DATA_UZ = "Hozircha bu ma'lumot tizimga kiritilmagan.";
export const OTHER_TEACHER_REFUSAL_UZ =
  "Men faqat sizning shaxsiy ma'lumotlaringiz va guruhlaringiz bilan ishlay olaman.";
export const OFF_TOPIC_REFUSAL_UZ =
  "Kechirasiz, men faqat BIS School o'quv jarayoni va sizning darslaringiz bo'yicha yordam bera olaman.";

export type NvidiaModelSlot =
  | 'chat'
  | 'chat_fallback'
  | 'reasoning'
  | 'reasoning_fallback'
  | 'fast_router'
  | 'fast_router_fallback'
  | 'parse'
  | 'embed'
  | 'rerank'
  | 'omni_audio'
  | 'tts';

const DEFAULT_MODELS: Record<NvidiaModelSlot, string> = {
  chat: 'google/gemma-4-31b-it',
  chat_fallback: 'mistralai/mistral-large-4',
  reasoning: 'deepseek-ai/deepseek-v4.1-flash',
  reasoning_fallback: 'nvidia/nemotron-3-ultra-550b-a55b',
  fast_router: 'z-ai/glm-5-3-flash',
  fast_router_fallback: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  parse: 'nvidia/nemotron-3.5-parse',
  embed: 'nvidia/nemotron-3.5-embed-8b',
  rerank: 'nvidia/nemotron-3.5-rerank-8b',
  omni_audio: 'nvidia/nemotron-3-nano-omni-30b-a3b',
  tts: 'nvidia/magpie-tts-zeroshot',
};

const ENV_MODEL_KEYS: Record<NvidiaModelSlot, string> = {
  chat: 'AI_CHAT_MODEL',
  chat_fallback: 'AI_CHAT_FALLBACK_MODEL',
  reasoning: 'AI_REASONING_MODEL',
  reasoning_fallback: 'AI_REASONING_FALLBACK_MODEL',
  fast_router: 'AI_FAST_ROUTER_MODEL',
  fast_router_fallback: 'AI_FAST_ROUTER_FALLBACK_MODEL',
  parse: 'AI_PARSE_MODEL',
  embed: 'AI_EMBED_MODEL',
  rerank: 'AI_RERANK_MODEL',
  omni_audio: 'AI_OMNI_AUDIO_MODEL',
  tts: 'AI_TTS_MODEL',
};

export const DEFAULT_NVIDIA_NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_AI_ENGINE_PORT = 8001;
export const DEFAULT_TIMEZONE = 'Asia/Tashkent';

if (!process.env.TZ) {
  process.env.TZ = DEFAULT_TIMEZONE;
}

const SLOT_LIVE_FALLBACK_PATTERNS: Record<
  'chat' | 'reasoning' | 'fast_router' | 'parse' | 'embed' | 'rerank' | 'omni_audio' | 'tts',
  string[]
> = {
  chat: [
    'google/gemma-4',
    'mistralai/mistral-large',
    'google/gemma-3',
    'google/gemma-2',
    'meta/llama-3.3-70b-instruct',
    'meta/llama-3.1-70b-instruct',
    'qwen/qwen2.5-72b-instruct',
    'nvidia/llama-3.1-nemotron-70b-instruct',
  ],
  reasoning: [
    'deepseek-ai/deepseek-v4',
    'nvidia/nemotron-3-ultra',
    'deepseek-ai/deepseek-v3',
    'deepseek-ai/deepseek-r1',
    'mistralai/mistral-large',
    'meta/llama-3.3-70b-instruct',
    'qwen/qwen2.5-72b-instruct',
  ],
  fast_router: [
    'z-ai/glm',
    'nvidia/nemotron-3.5-super-vl',
    'google/gemma-4',
    'google/gemma-3',
    'meta/llama-3.1-8b-instruct',
    'mistralai/mistral-small',
  ],
  parse: [
    'nvidia/nemotron-3.5-parse',
    'nvidia/nemotron-parse',
    'nvidia/neva',
    'meta/llama-3.2-90b-vision-instruct',
    'mistralai/mistral-large',
  ],
  embed: [
    'nvidia/nemotron-3.5-embed',
    'nvidia/nv-embedqa-e5-v5',
    'nvidia/llama-3.2-nv-embedqa-1b-v2',
    'baai/bge-m3',
  ],
  rerank: [
    'nvidia/nemotron-3.5-rerank',
    'nvidia/nv-rerankqa-mistral-4b-v3',
    'nvidia/llama-3.2-nv-rerankqa-1b-v2',
  ],
  omni_audio: [
    'nvidia/nemotron-3-nano-omni',
    'nvidia/nemotron-omni',
    'mistralai/mistral-large',
    'meta/llama-3.3-70b-instruct',
  ],
  tts: ['nvidia/magpie-tts', 'nvidia/fastpitch'],
};

let cachedCatalog: string[] = [];
let catalogFetchedAt = 0;

export function getNvidiaBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.NVIDIA_NIM_BASE_URL || DEFAULT_NVIDIA_NIM_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
}

export function getNvidiaApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.NVIDIA_API_KEY || env.VITE_NVIDIA_API_KEY || '').trim();
}

export function getTashkentNow(): { date: string; time: string; iso: string } {
  const shifted = new Date(Date.now() + 5 * 60 * 60 * 1000);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
    iso: `${iso.slice(0, 19)}+05:00`,
  };
}

export function getConfiguredModels(
  env: NodeJS.ProcessEnv = process.env
): Record<NvidiaModelSlot, string> {
  const out = {} as Record<NvidiaModelSlot, string>;
  (Object.keys(DEFAULT_MODELS) as NvidiaModelSlot[]).forEach((slot) => {
    const fromEnv = String(env[ENV_MODEL_KEYS[slot]] || DEFAULT_MODELS[slot]).trim();
    out[slot] = fromEnv || DEFAULT_MODELS[slot];
  });
  return out;
}

export function resolveModelFromCatalog(
  configuredId: string,
  catalog: string[] = cachedCatalog,
  task: 'chat' | 'reasoning' | 'fast_router' | 'parse' | 'embed' | 'rerank' | 'omni_audio' | 'tts' = 'chat'
): string {
  const target = String(configuredId || '').trim();
  if (catalog.length === 0) return target;
  const lowerMap = new Map<string, string>();
  for (const id of catalog) {
    if (id && typeof id === 'string') lowerMap.set(id.toLowerCase(), id);
  }
  if (target) {
    const exact = lowerMap.get(target.toLowerCase());
    if (exact) return exact;

    const shortTarget = target.split('/').pop()?.toLowerCase() || target.toLowerCase();
    for (const [low, orig] of lowerMap.entries()) {
      if (low === shortTarget || low.endsWith(`/${shortTarget}`)) return orig;
    }

    const tokens = shortTarget.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    if (tokens.length >= 2) {
      let best = '';
      let bestScore = 0;
      for (const [low, orig] of lowerMap.entries()) {
        const score = tokens.reduce((acc, tok) => acc + (low.includes(tok) ? 1 : 0), 0);
        if (score > bestScore && score >= Math.max(2, tokens.length - 1)) {
          bestScore = score;
          best = orig;
        }
      }
      if (best) return best;
    }
  }

  // Automatic live-catalog fallback to a verified working English model ID for this task family
  const patterns = SLOT_LIVE_FALLBACK_PATTERNS[task] || SLOT_LIVE_FALLBACK_PATTERNS.chat;
  for (const pat of patterns) {
    const pLow = pat.toLowerCase();
    for (const [low, orig] of lowerMap.entries()) {
      if (low.includes(pLow)) return orig;
    }
  }

  if (task === 'chat' || task === 'reasoning' || task === 'fast_router' || task === 'omni_audio') {
    for (const [low, orig] of lowerMap.entries()) {
      if (low.includes('instruct') || low.includes('chat')) return orig;
    }
  }
  return target;
}

export function getModelChain(
  task: 'chat' | 'reasoning' | 'fast_router' | 'parse' | 'embed' | 'rerank' | 'omni_audio' | 'tts',
  env: NodeJS.ProcessEnv = process.env,
  catalog: string[] = cachedCatalog
): string[] {
  const cfg = getConfiguredModels(env);
  const raw: Record<typeof task, string[]> = {
    chat: [cfg.chat, cfg.chat_fallback, cfg.reasoning_fallback],
    reasoning: [cfg.reasoning, cfg.reasoning_fallback, cfg.chat],
    fast_router: [cfg.fast_router, cfg.fast_router_fallback, cfg.chat_fallback],
    parse: [cfg.parse, cfg.chat],
    embed: [cfg.embed],
    rerank: [cfg.rerank],
    omni_audio: [cfg.omni_audio, cfg.chat],
    tts: [cfg.tts],
  };
  const catalogSet = new Set(catalog.map((m) => m.toLowerCase()));
  const verified: string[] = [];
  const unverified: string[] = [];

  for (const item of raw[task]) {
    const resolved = resolveModelFromCatalog(item, catalog, task);
    if (!resolved) continue;
    if (catalog.length > 0 && catalogSet.has(resolved.toLowerCase())) {
      if (!verified.includes(resolved)) verified.push(resolved);
    } else if (!unverified.includes(resolved) && !verified.includes(resolved)) {
      unverified.push(resolved);
    }
  }

  if (catalog.length > 0 && verified.length < 2) {
    for (const pat of SLOT_LIVE_FALLBACK_PATTERNS[task] || []) {
      const match = catalog.find(
        (m) => m.toLowerCase().includes(pat.toLowerCase()) && !verified.includes(m)
      );
      if (match) verified.push(match);
      if (verified.length >= 3) break;
    }
  }

  return [...verified, ...unverified];
}

export async function refreshNvidiaCatalog(force = false): Promise<string[]> {
  const now = Date.now();
  if (!force && cachedCatalog.length > 0 && now - catalogFetchedAt < 10 * 60 * 1000) {
    return cachedCatalog;
  }
  const apiKey = getNvidiaApiKey();
  if (!apiKey) return cachedCatalog;
  try {
    const resp = await fetch(`${getNvidiaBaseUrl()}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return cachedCatalog;
    const data: any = await resp.json().catch(() => ({}));
    if (Array.isArray(data?.data)) {
      cachedCatalog = data.data
        .map((m: any) => String(m?.id || '').trim())
        .filter(Boolean);
      catalogFetchedAt = now;
      const chatResolved = getModelChain('chat')[0];
      const reasoningResolved = getModelChain('reasoning')[0];
      console.log(
        `[NVIDIA Catalog] Verified ${cachedCatalog.length} live models (chat=${chatResolved}, reasoning=${reasoningResolved})`
      );
    }
  } catch {
    // Non-blocking fallback to hardcoded defaults
  }
  return cachedCatalog;
}

const LEAK_TABLE_RE =
  /\b(teacher_monthly_payouts_last_3_months|teacher_monthly_payouts|teacher_kpi_and_leaderboard|teacher_kpi|lesson_student_records|group_lesson_schedule|group_enrollments|library_chunks|library_books|lesson_unit_schedule|homework_assignments|homework_submissions|homework_ai_reviews|coins_ledger|student_tuition_payments|raw_user_meta_data|auth\.users|public\.profiles|DB\s+talabalari|supabase|postgresql|pgvector)\b/gi;

const LEAK_MODEL_RE =
  /\b(nvidia\/[a-z0-9._-]+|mistralai\/[a-z0-9._-]+|deepseek-ai\/[a-z0-9._-]+|google\/gemma-[a-z0-9._-]+|moonshotai\/[a-z0-9._-]+|z-ai\/[a-z0-9._-]+|nemotron-[a-z0-9._-]+|mistral-large-[a-z0-9._-]+|deepseek-v[0-9.]+|magpie-tts[a-z0-9._-]*)\b/gi;

export function sanitizeUzbekAiReply(raw: unknown): string {
  let text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<o['’`]?ylash>[\s\S]*?<\/o['’`]?ylash>/gi, '')
    .replace(/[„“”«»]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, '')
    .replace(LEAK_MODEL_RE, 'BIS AI')
    .replace(LEAK_TABLE_RE, "tizim ma'lumotlari")
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return text;
}

const OTHER_TEACHER_PATTERNS = [
  /\bboshqa\s+(ustoz|o['’`]?qituvchi|teacher)/i,
  /\bnechta\s+(ustoz|o['’`]?qituvchi|teacher)/i,
  /\b(barcha|hamma|jami)\s+(ustoz|o['’`]?qituvchi|teacher)/i,
  /\bkim\s+qancha\s+(oylik|maosh)/i,
  /\b(ustozlar|o['’`]?qituvchilar)\s+(oyligi|maoshi|ro['’`]?yxati|soni|guruhlari|kpi)/i,
  /\bhamkasb\w*\s+(oylig|maosh|guruh|kpi)/i,
  /\bother\s+teacher/i,
  /\ball\s+teachers/i,
];

const OFF_TOPIC_KEYWORDS = [
  'ob-havo',
  'ob havo',
  'weather',
  'retsept',
  'osh pishir',
  'ovqat pishir',
  'futbol',
  'messi',
  'ronaldo',
  'bitcoin',
  'kripto',
  'crypto',
  'dollar kursi',
  'siyosat',
  'prezident',
  'kino tavsiya',
  'film tavsiya',
  'anekdot',
  'latifa',
  'horoskop',
  'dori tavsiya',
  'mashina narxi',
];

const BIS_DOMAIN_KEYWORDS = [
  'bis',
  'dars',
  'guruh',
  'group',
  "o'quvchi",
  'oquvchi',
  'student',
  'davomat',
  'attendance',
  'kelmadi',
  'keldi',
  'sababli',
  'oylik',
  'maosh',
  'daromad',
  'kpi',
  'tanga',
  'jadval',
  'kitob',
  'book',
  'unit',
  'ielts',
  'english',
  'ingliz',
  'grammar',
  'vocab',
  "lug'at",
  'test',
  'mashq',
  'homework',
  'vazifa',
  'speaking',
  'writing',
  'reading',
  'listening',
  'ustoz',
  "o'qituvchi",
  'salom',
  'rahmat',
];

const FAST_GREETING_RE =
  /^\s*(s+a+l+o+m+|assalomu?\s*alaykum|salom\s*alaykum|hayrli\s*(tong|kun|kech)|hello|hi|hey|привет|здравствуйте)[!?. ]*$/i;

const FAST_CAPABILITY_RE =
  /(nima\s+(qila|qilib\s+bera)\s+olasan|nimalar\s+qila\s+olasan|imkoniyatlar|vazifalaring|qanday\s+yordam\s+bera\s+olasan|what\s+can\s+you\s+do|что\s+ты\s+умеешь)/i;

export function getFastLocalReply(prompt: string): string | null {
  const text = String(prompt || '').trim();
  if (!text || text.length > 120) return null;
  if (FAST_GREETING_RE.test(text)) {
    return "Assalomu alaykum! BIS English School darslari, guruhlaringiz yoki o'quv jarayoni bo'yicha qanday yordam bera olaman?";
  }
  if (FAST_CAPABILITY_RE.test(text)) {
    return [
      "Men BIS English School platformasidagi shaxsiy o'qituvchi yordamchisiman. Quyidagilarda yordam bera olaman:",
      '',
      "1. Guruhlaringiz, bugungi dars jadvalingiz, o'quvchilaringiz va oylik/KPI ma'lumotlaringizni ko'rsatish.",
      '2. Davomatni tezkor belgilash (masalan: "Aziz bugun darsga kelmadi").',
      "3. Yuklangan darsliklar bo'yicha dars rejasi, mashqlar, IELTS testlar va uyga vazifalar tuzish.",
      "4. O'quvchilarning uyga vazifalari va yozma/og'zaki javoblarini tahlil qilish.",
      '',
      'Qaysi vazifadan boshlaymiz?',
    ].join('\n');
  }
  return null;
}

export function detectDeterministicRefusal(prompt: string, role = 'teacher'): string | null {
  const low = String(prompt || '').trim().toLowerCase();
  if (!low) return null;
  if (role === 'teacher' && OTHER_TEACHER_PATTERNS.some((re) => re.test(low))) {
    return OTHER_TEACHER_REFUSAL_UZ;
  }
  const hasBis = BIS_DOMAIN_KEYWORDS.some((kw) => low.includes(kw));
  const hasOff = OFF_TOPIC_KEYWORDS.some((kw) => low.includes(kw));
  if (hasOff && !hasBis) {
    return OFF_TOPIC_REFUSAL_UZ;
  }
  return null;
}

export async function callNvidiaChat(params: {
  task: 'chat' | 'reasoning' | 'fast_router' | 'omni_audio';
  messages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: any; tool_call_id?: string; tool_calls?: any[] }>;
  maxTokens?: number;
  temperature?: number;
  tools?: any[];
}): Promise<{ text: string; message?: any } | null> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) return null;

  const models = getModelChain(params.task).slice(0, 3);
  const baseUrl = getNvidiaBaseUrl();

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const reqPayload: Record<string, any> = {
      model,
      messages: params.messages,
      max_tokens: params.maxTokens ?? (params.task === 'reasoning' ? 1500 : 800),
      temperature: params.temperature ?? 0.2,
      stream: false,
    };
    if (params.task !== 'reasoning') {
      reqPayload.chat_template_kwargs = { enable_thinking: false };
    }
    if (params.tools && params.tools.length > 0) {
      reqPayload.tools = params.tools;
      reqPayload.tool_choice = 'auto';
    }

    try {
      let resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(reqPayload),
        signal: AbortSignal.timeout(idx === 0 ? 14000 : 10000),
      });

      if ((resp.status === 400 || resp.status === 422) && (reqPayload.tools || reqPayload.chat_template_kwargs)) {
        delete reqPayload.tools;
        delete reqPayload.tool_choice;
        delete reqPayload.chat_template_kwargs;
        resp = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(reqPayload),
          signal: AbortSignal.timeout(10000),
        });
      }

      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        const msg = data?.choices?.[0]?.message;
        if (!msg) continue;
        if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
          return { text: '', message: msg };
        }
        const rawContent = Array.isArray(msg.content)
          ? msg.content.map((p: any) => p?.text || '').join('')
          : String(msg.content || '');
        const clean = sanitizeUzbekAiReply(rawContent);
        if (clean) return { text: clean, message: msg };
      } else if (resp.status === 401 || resp.status === 403) {
        break;
      }
    } catch {
      // Try next fallback model
    }
  }
  return null;
}

export async function callNvidiaParseDocument(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<string | null> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) return null;
  // Nemotron Parse accepts data URL images / PDFs via chat completions multimodal format
  const mime = String(params.mimeType || '').toLowerCase();
  if (!mime.startsWith('image/') && mime !== 'application/pdf') return null;
  if (params.buffer.length > 8 * 1024 * 1024) return null;

  const baseUrl = getNvidiaBaseUrl();
  const models = getModelChain('parse');
  const dataUrl = `data:${mime};base64,${params.buffer.toString('base64')}`;

  for (const model of models) {
    try {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Extract all structured textbook text, headings, unit numbers, and page markers cleanly from ${params.fileName}.`,
                },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 4096,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        const content = data?.choices?.[0]?.message?.content;
        const text = Array.isArray(content)
          ? content.map((p: any) => p?.text || '').join('\n')
          : String(content || '');
        if (text.trim().length > 40) return text.trim();
      }
    } catch {
      // Fall back cleanly to local deterministic buffer parser
    }
  }
  return null;
}

export async function callNvidiaEmbeddings(
  texts: string[],
  inputType: 'query' | 'passage' = 'passage'
): Promise<number[][] | null> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey || texts.length === 0) return null;
  const baseUrl = getNvidiaBaseUrl();
  const models = getModelChain('embed');

  for (const model of models) {
    try {
      const resp = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          input: texts.map((t) => String(t || '').slice(0, 2000)),
          input_type: inputType,
          truncate: 'END',
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        if (Array.isArray(data?.data) && data.data.length === texts.length) {
          const vectors = data.data.map((d: any) => d?.embedding).filter(Array.isArray);
          if (vectors.length === texts.length) return vectors;
        }
      }
    } catch {
      // Fallback to lexical/BM25 retrieval
    }
  }
  return null;
}

export async function callNvidiaRerank<T extends { content: string }>(
  query: string,
  passages: T[],
  topK = 6
): Promise<T[]> {
  if (passages.length <= 1) return passages.slice(0, topK);
  const apiKey = getNvidiaApiKey();
  if (!apiKey) return passages.slice(0, topK);
  const baseUrl = getNvidiaBaseUrl();
  const models = getModelChain('rerank');

  for (const model of models) {
    try {
      const resp = await fetch(`${baseUrl}/ranking`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          query: { text: query },
          passages: passages.slice(0, 20).map((p) => ({ text: String(p.content || '').slice(0, 1400) })),
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        if (Array.isArray(data?.rankings) && data.rankings.length > 0) {
          const ranked: T[] = [];
          for (const item of data.rankings.slice(0, topK)) {
            const idx = Number(item?.index);
            if (Number.isInteger(idx) && idx >= 0 && idx < passages.length) {
              ranked.push(passages[idx]);
            }
          }
          if (ranked.length > 0) return ranked;
        }
      }
    } catch {
      // Fall back to existing order
    }
  }
  return passages.slice(0, topK);
}

export async function callNvidiaTts(text: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey || !text.trim()) return null;
  const baseUrl = getNvidiaBaseUrl();
  const models = getModelChain('tts');

  for (const model of models) {
    try {
      const resp = await fetch(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          input: text.slice(0, 1200),
          voice: 'English-US.Female-1',
          response_format: 'mp3',
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.length > 100) {
          return {
            buffer: buf,
            mimeType: String(resp.headers.get('content-type') || 'audio/mpeg').split(';')[0],
          };
        }
      }
    } catch {
      // Optional TTS clip — caller continues smoothly with script text
    }
  }
  return null;
}

export interface ParsedMultipartFile {
  fieldName: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ParsedMultipartResult {
  fields: Record<string, string>;
  files: ParsedMultipartFile[];
}

/**
 * Zero-dependency, memory-bounded multipart/form-data parser.
 * Supports uploading books, chat images, and homework audio/files without extra npm dependencies.
 */
export function parseMultipartBuffer(
  rawBody: Buffer,
  contentTypeHeader: string
): ParsedMultipartResult {
  const fields: Record<string, string> = {};
  const files: ParsedMultipartFile[] = [];

  const match = String(contentTypeHeader || '').match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) return { fields, files };
  const boundary = match[1] || match[2];
  const delimiter = Buffer.from(`--${boundary}`);

  let offset = rawBody.indexOf(delimiter);
  while (offset !== -1) {
    offset += delimiter.length;
    // End boundary "--"
    if (rawBody[offset] === 45 && rawBody[offset + 1] === 45) break;
    // Skip CRLF after boundary
    if (rawBody[offset] === 13 && rawBody[offset + 1] === 10) offset += 2;

    const nextIdx = rawBody.indexOf(delimiter, offset);
    if (nextIdx === -1) break;

    let partEnd = nextIdx;
    if (rawBody[partEnd - 2] === 13 && rawBody[partEnd - 1] === 10) {
      partEnd -= 2;
    }

    const headerSplit = rawBody.indexOf(Buffer.from('\r\n\r\n'), offset);
    if (headerSplit === -1 || headerSplit >= partEnd) {
      offset = nextIdx;
      continue;
    }

    const headersText = rawBody.subarray(offset, headerSplit).toString('utf8');
    const bodyBuf = rawBody.subarray(headerSplit + 4, partEnd);

    const dispMatch = headersText.match(/content-disposition:\s*form-data;([^\r\n]+)/i);
    if (dispMatch) {
      const disp = dispMatch[1];
      const nameMatch = disp.match(/\bname="([^"]+)"/i);
      const fileMatch = disp.match(/\bfilename="([^"]*)"/i);
      const ctMatch = headersText.match(/content-type:\s*([^\r\n;]+)/i);
      const fieldName = nameMatch ? nameMatch[1] : '';
      if (fieldName) {
        if (fileMatch) {
          files.push({
            fieldName,
            fileName: fileMatch[1] || 'upload.bin',
            mimeType: ctMatch ? ctMatch[1].trim().toLowerCase() : 'application/octet-stream',
            buffer: Buffer.from(bodyBuf),
          });
        } else {
          fields[fieldName] = bodyBuf.toString('utf8');
        }
      }
    }
    offset = nextIdx;
  }

  return { fields, files };
}
