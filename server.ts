import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type net from 'node:net';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  initGoBackendBridge,
  proxyToGoBackend,
  proxyWebSocketUpgrade,
  stopGoServer,
} from './server/supabaseBridge.ts';
import {
  initAiEngineBridge,
  stopAiEngineServer,
  forwardToAiEngine,
  getAiEngineStatus,
} from './server/aiEngineBridge.ts';
import { registerFastPathRoutes } from './server/fastPathHandlers.ts';

const PORT = 3000;
const GO_API_BASE = 'http://127.0.0.1:4080';
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/epub+zip': '.epub',
  'application/zip': '.zip',
  'text/plain': '.txt',
};

const SAFE_EXTENSIONS = new Set(Object.values(MIME_TO_EXT));

const ALLOWED_STORAGE_BUCKETS = new Set([
  'bis-avatars',
  'bis-chat-media',
  'bis-library',
  'bis-archive',
]);

const ensuredBucketsCache = new Set<string>();

function resolveSupabaseStorageConfig(): { url: string; serviceKey: string } {
  let rawUrl = String(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      ''
  ).trim();
  if (rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    rawUrl = `https://${rawUrl.replace(/^\/+/, '')}`;
  }
  rawUrl = rawUrl.replace(/\/+$/, '');
  const idx = rawUrl.indexOf('.supabase.co');
  if (idx !== -1) {
    rawUrl = rawUrl.slice(0, idx + '.supabase.co'.length);
  }
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_KEY ||
      ''
  ).trim();
  return { url: rawUrl, serviceKey };
}

async function ensureSupabaseBucket(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  isPublic = true
): Promise<boolean> {
  if (ensuredBucketsCache.has(bucket)) return true;
  try {
    const resp = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: isPublic,
        file_size_limit: bucket === 'bis-library' ? 52428800 : 26214400,
      }),
    });
    if (resp.ok || resp.status === 409) {
      ensuredBucketsCache.add(bucket);
      return true;
    }
    const bodyText = (await resp.text().catch(() => '')).toLowerCase();
    if (bodyText.includes('already exists') || bodyText.includes('duplicate')) {
      ensuredBucketsCache.add(bucket);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function uploadBufferToSupabaseStorage(params: {
  bucket: string;
  objectPath: string;
  contentType: string;
  buffer: Buffer;
}): Promise<{ publicUrl: string; bucket: string; objectPath: string } | null> {
  const { url, serviceKey } = resolveSupabaseStorageConfig();
  if (!url || !serviceKey) return null;

  const isPublic = params.bucket !== 'bis-archive';
  await ensureSupabaseBucket(url, serviceKey, params.bucket, isPublic);

  const uploadEndpoint = `${url}/storage/v1/object/${encodeURIComponent(params.bucket)}/${params.objectPath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

  const resp = await fetch(uploadEndpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': params.contentType || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: new Uint8Array(params.buffer),
  });

  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    console.error(`[Supabase Storage Upload Error] bucket=${params.bucket} status=${resp.status}: ${errTxt.slice(0, 200)}`);
    return null;
  }

  const publicUrl = `${url}/storage/v1/object/public/${params.bucket}/${params.objectPath}`;
  return { publicUrl, bucket: params.bucket, objectPath: params.objectPath };
}

function sanitizeExt(fileName: string, mimeType: string): string {
  const baseMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (MIME_TO_EXT[baseMime]) {
    return MIME_TO_EXT[baseMime];
  }
  const rawExt = path.extname(String(fileName || '')).toLowerCase();
  if (SAFE_EXTENSIONS.has(rawExt)) {
    return rawExt;
  }
  return '';
}

async function verifyBearerWithGo(authHeader: string): Promise<any | null> {
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) return null;
  try {
    const resp = await fetch(`${GO_API_BASE}/api/auth/me`, {
      method: 'GET',
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data?.user || null;
  } catch {
    return null;
  }
}

async function fetchLivePlatformStateFromGo(authHeader: string): Promise<any | null> {
  try {
    const resp = await fetch(`${GO_API_BASE}/api/platform/state`, {
      method: 'GET',
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data?.state || data || null;
  } catch {
    return null;
  }
}

const NVIDIA_NIM_BASE = 'https://integrate.api.nvidia.com/v1';
const MODEL_DEEP_PRO = 'moonshotai/kimi-k3.1-pro';
const MODEL_FAST_LIGHTNING = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DEEP_PRO_FALLBACKS = [
  MODEL_DEEP_PRO,
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'meta/llama-3.3-70b-instruct',
];
const FAST_LIGHTNING_FALLBACKS = [
  MODEL_FAST_LIGHTNING,
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'meta/llama-3.3-70b-instruct',
];

const DEEP_ROUTING_KEYWORDS = [
  'tahlil',
  'yaxshilash',
  'oylik hisoboti',
  'oylik',
  'maosh',
  'hisobot',
  'strategiya',
  'diagnostika',
  'reja tuz',
  'test tahlil',
  'batafsil',
];

const DB_INTENT_KEYWORDS = [
  'guruh',
  'dars jadval',
  'jadval',
  'o\'quvchi',
  'oquvchi',
  'student',
  'to\'lov',
  'tolov',
  'qarz',
  'oylik',
  'maosh',
  'davomat',
  'kutubxona',
  'kitob',
  'video',
  'test',
  'natija',
  'baho',
  'ball',
  'chat',
  'xabar',
  'statistika',
  'bugun',
  'ertaga',
  'xona',
  'hisobot',
];

function shouldUseDeepProModel(prompt: string, mode: string, hasImage: boolean): boolean {
  if (hasImage) return true;
  const lowMode = String(mode || '').toLowerCase();
  if (['analysis', 'improve', 'payout', 'report', 'grade-test', 'deep'].includes(lowMode)) {
    return true;
  }
  const low = String(prompt || '').toLowerCase();
  return DEEP_ROUTING_KEYWORDS.some((kw) => low.includes(kw));
}

function promptNeedsDbContext(prompt: string, mode: string): boolean {
  const lowMode = String(mode || '').toLowerCase();
  if (['analysis', 'improve', 'payout', 'report', 'grade-test'].includes(lowMode)) return true;
  const low = String(prompt || '').toLowerCase();
  return DB_INTENT_KEYWORDS.some((kw) => low.includes(kw));
}

function sanitizeAiReplyText(raw: string): string {
  let text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[„“”«»]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // Strip decorative emojis for clean professional Uzbek prose
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
  return text;
}

function buildTeacherAISystemPrompt(state: any, prompt: string, mode: string): string {
  const teacher = state?.teacher || {};
  const includeDb = promptNeedsDbContext(prompt, mode);

  const lines: string[] = [
    "Siz BIS o'quv markazining rasmiy AI yordamchisisiz.",
    "QAT'IY QOIDALAR:",
    "1. Qisqa va aniq javob bering: Oddiy yoki qisqa savolga 2-4 gapdan oshmaydigan tabiiy, samimiy javob qaytaring. Foydalanuvchi 'batafsil tushuntir' yoki 'ro'yxat tuz' demaguncha uzun ro'yxatlar, jadvallar va ma'ruzalar yozmang.",
    "2. Toza adabiy o'zbek tili: Faqat tabiiy va to'g'ri o'zbek tilida yozing. Rus, turk yoki ingliz so'zlarini so'zma-so'z xato tarjima qilmang (masalan, 'danklilik', 'zharang' kabi g'ayritabiiy so'zlarni umuman ishlatmang). Oddiy to'g'ri qo'shtirnoqlardan (\") foydalaning.",
    "3. Emojilarsiz va ortiqcha chiziqlarsiz yozing: Javoblarda smaylik/emojilarni va ortiqcha '---' ajratuvchi chiziqlarni ishlatmang.",
    "4. Mavzudan chiqmang va bazani o'rinsiz aralashtirmang: Foydalanuvchining bazadagi ma'lumotlarini (darslar, kutubxona fayl nomlari, oyliklar) FAQAT foydalanuvchi shu haqida so'ragandagina ishlating. Oddiy suhbatga fayl nomlari yoki statistikani aslo qo'shmang.",
    "5. Texnik atamalarni ('Supabase', 'PostgreSQL', 'backend', 'endpoint', 'API') aslo tilga olmang.",
    "",
    `FOYDALANUVCHI: ${teacher.name || "O'qituvchi"} (Rol: ${teacher.role || "O'qituvchi"})`,
  ];

  if (!includeDb) {
    return lines.join('\n');
  }

  const groups = Array.isArray(state?.groups) ? state.groups : [];
  const students = Array.isArray(state?.students) ? state.students : [];
  const library = Array.isArray(state?.libraryMaterials)
    ? state.libraryMaterials
    : Array.isArray(state?.library)
    ? state.library
    : [];
  const chatMessages: Record<string, any[]> = state?.chats || state?.chatMessages || {};

  const paidStudents = students.filter((s: any) => s.pay !== 'debt' && s.finance !== 'unpaid' && s.finance !== 'black');
  const debtors = students.filter((s: any) => s.status !== 'new_trial' && (s.pay === 'debt' || s.finance === 'unpaid' || s.finance === 'black' || Number(s.debtAmount || 0) > 0));
  const trialStudents = students.filter((s: any) => s.status === 'new_trial' || s.isNew);

  lines.push(
    `SANA: ${state?.tashkentDateIso || ''} (${state?.weekdayUz || ''}, ${state?.tashkentTimeStr || ''})`,
    `STATISTIKA: ${groups.length} ta guruh | ${students.length} nafar o'quvchi (To'lagan: ${paidStudents.length}, Sinov: ${trialStudents.length}, Qarzdor: ${debtors.length}) | Kutubxona: ${library.length} ta material`
  );

  if (groups.length > 0) {
    lines.push('', 'GURUHLAR:');
    for (const g of groups.slice(0, 15)) {
      lines.push(`- ${g.name} (${g.level || ''}) | Kunlar: ${g.daysUz || ''} | Vaqt: ${g.time || ''} | Xona: ${g.room || '1-xona'} | O'quvchilar: ${g.students ?? 0}`);
    }
  }

  if (students.length > 0) {
    lines.push('', "O'QUVCHILAR:");
    for (const st of students.slice(0, 40)) {
      lines.push(`- ${st.name} (Guruh: ${st.group}) | Ball: ${st.rating ?? 0}% | Davomat: ${st.att || 'unmarked'} | Qarz: ${st.debtAmount || 0} so'm`);
    }
  }

  if (library.length > 0) {
    lines.push('', 'KUTUBXONA:');
    for (const mat of library.slice(0, 15)) {
      lines.push(`- [${mat.kind}] ${mat.title} (${mat.level || ''})`);
    }
  }

  const chatSummaries: string[] = [];
  for (const [chatKey, msgs] of Object.entries(chatMessages)) {
    if (!Array.isArray(msgs) || msgs.length === 0) continue;
    const recent = msgs.slice(-5).map((m: any) => `  - [${m.time || ''}] ${m.sender || 'Foydalanuvchi'}: ${m.text || '[Media]'}`);
    chatSummaries.push(`Chat "${chatKey}":\n${recent.join('\n')}`);
  }
  if (chatSummaries.length > 0) {
    lines.push('', 'OXIRGI CHATLAR:', ...chatSummaries.slice(0, 8));
  }

  return lines.join('\n');
}

async function callNvidiaNimChat(params: {
  apiKey: string;
  models: string[];
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: any }>;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; modelUsed: string }> {
  let lastStatus = 0;
  let lastErrText = '';

  for (const model of params.models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const preferNoThink = model.toLowerCase().includes('nemotron') && (params.maxTokens ?? 1200) <= 1000;
        const reqPayload: Record<string, any> = {
          model,
          messages: params.messages,
          max_tokens: preferNoThink ? (params.maxTokens ?? 900) : Math.max(params.maxTokens ?? 1200, 2048),
          temperature: params.temperature ?? 0.35,
          stream: false,
        };
        if (preferNoThink) {
          reqPayload.chat_template_kwargs = { enable_thinking: false };
        }
        const resp = await fetch(`${NVIDIA_NIM_BASE}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(reqPayload),
        });
        if (resp.ok) {
          const data: any = await resp.json().catch(() => ({}));
          const rawContent = data?.choices?.[0]?.message?.content;
          const cleanText = sanitizeAiReplyText(
            rawContent == null
              ? ''
              : Array.isArray(rawContent)
              ? rawContent.map((p: any) => p?.text || '').join('')
              : String(rawContent)
          );
          if (cleanText) {
            return { text: cleanText, modelUsed: model };
          }
          // Model returned empty content (e.g. exhausted thinking tokens); move to next model
          break;
        }
        lastStatus = resp.status;
        lastErrText = await resp.text().catch(() => '');
        if (resp.status === 404 || resp.status === 400) break;
        if (attempt === 0 && (resp.status === 429 || resp.status >= 500)) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        break;
      } catch (e: any) {
        lastErrText = String(e?.message || e);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
      }
    }
    if (lastStatus === 401 || lastStatus === 403) break;
  }

  const err: any = new Error(lastErrText || 'NVIDIA NIM javob bermadi');
  err.status = lastStatus || 502;
  throw err;
}

async function startServer() {
  const app = express();

  // Serve uploaded chat/library media safely with proper Range support for audio/video
  app.get('/uploads/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName || safeName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      res.status(400).json({ ok: false, error: 'Noto‘g‘ri fayl nomi' });
      return;
    }
    const fullPath = path.join(UPLOADS_DIR, safeName);
    if (!fullPath.startsWith(UPLOADS_DIR) || !fs.existsSync(fullPath)) {
      res.status(404).json({ ok: false, error: 'Fayl topilmadi' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(fullPath);
  });

  // Ensure BIS Storage Buckets in Supabase on startup (non-blocking)
  const storageCfg = resolveSupabaseStorageConfig();
  if (storageCfg.url && storageCfg.serviceKey) {
    Promise.all([
      ensureSupabaseBucket(storageCfg.url, storageCfg.serviceKey, 'bis-avatars', true),
      ensureSupabaseBucket(storageCfg.url, storageCfg.serviceKey, 'bis-chat-media', true),
      ensureSupabaseBucket(storageCfg.url, storageCfg.serviceKey, 'bis-library', true),
      ensureSupabaseBucket(storageCfg.url, storageCfg.serviceKey, 'bis-archive', false),
    ]).catch(() => {});
  }

  // Authenticated Storage Buckets status endpoint (never exposes secrets)
  app.get('/api/storage/buckets', async (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const cfg = resolveSupabaseStorageConfig();
    if (!cfg.url || !cfg.serviceKey) {
      res.json({ ok: true, provider: 'local', buckets: [] });
      return;
    }
    try {
      const r = await fetch(`${cfg.url}/storage/v1/bucket`, {
        headers: { Authorization: `Bearer ${cfg.serviceKey}`, apikey: cfg.serviceKey },
      });
      const list = await r.json().catch(() => []);
      const safeBuckets = Array.isArray(list)
        ? list.map((b: any) => ({
            id: b.id,
            name: b.name,
            public: Boolean(b.public),
            fileSizeLimit: b.file_size_limit ?? null,
          }))
        : [];
      res.json({ ok: true, provider: 'supabase_storage', buckets: safeBuckets });
    } catch {
      res.status(502).json({ ok: false, error: 'Storage holatini tekshirib bo‘lmadi' });
    }
  });

  // Authenticated Media & File Upload endpoint -> Supabase Storage Buckets (with safe local fallback)
  app.post(
    '/api/uploads',
    express.json({ limit: '35mb' }),
    async (req, res) => {
      const authHeader = String(req.headers.authorization || '');
      const user = await verifyBearerWithGo(authHeader);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
        return;
      }

      try {
        const { dataUrl, fileName, mimeType, bucket: requestedBucket } = req.body || {};
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
          res.status(400).json({ ok: false, error: 'Fayl ma’lumoti noto‘g‘ri' });
          return;
        }
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx < 0) {
          res.status(400).json({ ok: false, error: 'Fayl formati buzilgan' });
          return;
        }
        const headerPart = dataUrl.slice(5, commaIdx); // e.g. image/png;base64
        const detectedMime = String(mimeType || headerPart.split(';')[0] || '').trim().toLowerCase();
        const ext = sanitizeExt(String(fileName || ''), detectedMime);
        if (!ext) {
          res.status(400).json({ ok: false, error: 'Bu turdagi faylni yuklab bo‘lmaydi' });
          return;
        }

        const base64Data = dataUrl.slice(commaIdx + 1);
        const buf = Buffer.from(base64Data, 'base64');
        if (buf.length === 0) {
          res.status(400).json({ ok: false, error: 'Bo‘sh fayl yuklanmaydi' });
          return;
        }
        if (buf.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({ ok: false, error: 'Fayl hajmi 25 MB dan oshmasligi kerak' });
          return;
        }

        const targetBucket = ALLOWED_STORAGE_BUCKETS.has(String(requestedBucket || '').trim())
          ? String(requestedBucket).trim()
          : 'bis-chat-media';
        const ownerFolder = String(user.id || user.uuid || 'shared').replace(/[^a-zA-Z0-9_-]/g, '');
        const storedName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
        const objectPath = `${ownerFolder}/${storedName}`;

        const sizeLabel =
          buf.length >= 1024 * 1024
            ? `${(buf.length / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(buf.length / 1024))} KB`;

        // Primary: Upload to Supabase Storage Bucket
        const supaUploaded = await uploadBufferToSupabaseStorage({
          bucket: targetBucket,
          objectPath,
          contentType: detectedMime || 'application/octet-stream',
          buffer: buf,
        });

        if (supaUploaded?.publicUrl) {
          res.json({
            ok: true,
            url: supaUploaded.publicUrl,
            storage: 'supabase',
            bucket: supaUploaded.bucket,
            objectPath: supaUploaded.objectPath,
            fileName: String(fileName || storedName),
            mimeType: detectedMime,
            sizeBytes: buf.length,
            sizeLabel,
          });
          return;
        }

        // Fallback: Local uploads directory when Supabase Storage is unavailable
        const destPath = path.join(UPLOADS_DIR, storedName);
        await fs.promises.writeFile(destPath, buf);

        res.json({
          ok: true,
          url: `/uploads/${storedName}`,
          storage: 'local',
          fileName: String(fileName || storedName),
          mimeType: detectedMime,
          sizeBytes: buf.length,
          sizeLabel,
        });
      } catch (err: any) {
        console.error('[Upload Error]:', err);
        res.status(500).json({ ok: false, error: 'Faylni saqlab bo‘lmadi, qayta urinib ko‘ring' });
      }
    }
  );

  // Ultra-fast Direct Binary Upload (eliminates Base64 +33% payload bloat)
  app.post(
    '/api/uploads/binary',
    express.raw({ type: '*/*', limit: '50mb' }),
    async (req, res) => {
      const authHeader = String(req.headers.authorization || '');
      const user = await verifyBearerWithGo(authHeader);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
        return;
      }

      try {
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        if (!buf || buf.length === 0) {
          res.status(400).json({ ok: false, error: 'Bo‘sh fayl yuklanmaydi' });
          return;
        }
        if (buf.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({ ok: false, error: 'Fayl hajmi 50 MB dan oshmasligi kerak' });
          return;
        }

        const rawNameHeader = String(req.headers['x-file-name'] || req.query.fileName || 'file');
        let decodedName = rawNameHeader;
        try {
          decodedName = decodeURIComponent(rawNameHeader);
        } catch {
          decodedName = rawNameHeader;
        }
        const detectedMime = String(
          req.headers['x-file-mime'] || req.headers['content-type'] || ''
        )
          .split(';')[0]
          .trim()
          .toLowerCase();
        const ext = sanitizeExt(decodedName, detectedMime);
        if (!ext) {
          res.status(400).json({ ok: false, error: 'Bu turdagi faylni yuklab bo‘lmaydi' });
          return;
        }

        const requestedBucket = String(req.headers['x-storage-bucket'] || req.query.bucket || '').trim();
        const targetBucket = ALLOWED_STORAGE_BUCKETS.has(requestedBucket)
          ? requestedBucket
          : 'bis-chat-media';
        const ownerFolder = String(user.id || user.uuid || 'shared').replace(/[^a-zA-Z0-9_-]/g, '');
        const storedName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
        const objectPath = `${ownerFolder}/${storedName}`;

        const sizeLabel =
          buf.length >= 1024 * 1024
            ? `${(buf.length / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(buf.length / 1024))} KB`;

        const supaUploaded = await uploadBufferToSupabaseStorage({
          bucket: targetBucket,
          objectPath,
          contentType: detectedMime || 'application/octet-stream',
          buffer: buf,
        });

        if (supaUploaded?.publicUrl) {
          res.json({
            ok: true,
            url: supaUploaded.publicUrl,
            storage: 'supabase',
            bucket: supaUploaded.bucket,
            objectPath: supaUploaded.objectPath,
            fileName: decodedName || storedName,
            mimeType: detectedMime,
            sizeBytes: buf.length,
            sizeLabel,
          });
          return;
        }

        const destPath = path.join(UPLOADS_DIR, storedName);
        await fs.promises.writeFile(destPath, buf);

        res.json({
          ok: true,
          url: `/uploads/${storedName}`,
          storage: 'local',
          fileName: decodedName || storedName,
          mimeType: detectedMime,
          sizeBytes: buf.length,
          sizeLabel,
        });
      } catch (err: any) {
        console.error('[Binary Upload Error]:', err);
        res.status(500).json({ ok: false, error: 'Faylni saqlab bo‘lmadi, qayta urinib ko‘ring' });
      }
    }
  );

  // Authenticated AI Engine Status (never leaks secrets)
  app.get('/api/ai/engine-status', async (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    res.json({
      ok: true,
      ...getAiEngineStatus(),
      models: {
        deepPro: MODEL_DEEP_PRO,
        fastLightning: MODEL_FAST_LIGHTNING,
      },
    });
  });

  // Server-side Smart AI Router: Python/Rust sidecar (:4090) -> Node Smart Router fallback
  app.post(
    '/api/ai/chat',
    express.json({ limit: '10mb' }),
    async (req, res) => {
      const authHeader = String(req.headers.authorization || '');
      const user = await verifyBearerWithGo(authHeader);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
        return;
      }

      const body = req.body || {};
      const prompt = String(body.prompt || body.message || '').trim();
      const conversationId = String(body.conversationId || '').trim();
      const incomingHistory = Array.isArray(body.messages) ? body.messages : [];
      const mode = String(body.mode || 'chat').trim();
      const imageDataUrl = String(body.imageDataUrl || '').trim();

      if (!prompt && !imageDataUrl) {
        res.status(400).json({ ok: false, error: 'Savol matnini kiriting' });
        return;
      }

      const effectivePrompt = prompt || "Ushbu rasmni ko'rib chiqib qisqa izoh bering.";
      const nvidiaKey = String(process.env.NVIDIA_API_KEY || process.env.VITE_NVIDIA_API_KEY || '').trim();
      const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();

      if (!nvidiaKey && !geminiKey) {
        res.status(503).json({
          ok: false,
          error: 'AI kaliti ulanmagan. Iltimos, Settings > Secrets bo‘limiga NVIDIA_API_KEY ni kiriting.',
        });
        return;
      }

      try {
        const needsDb = promptNeedsDbContext(effectivePrompt, mode);
        const liveState = needsDb ? await fetchLivePlatformStateFromGo(authHeader) : null;

        let replyText = '';
        let modelUsed = '';
        let routedModel = shouldUseDeepProModel(effectivePrompt, mode, Boolean(imageDataUrl))
          ? MODEL_DEEP_PRO
          : MODEL_FAST_LIGHTNING;
        let routeTier = routedModel === MODEL_DEEP_PRO ? 'deep_pro' : 'fast_lightning';
        let engineUsed = 'node-fallback';

        // 1) Primary: Python / Rust Smart AI Router microservice on 127.0.0.1:4090
        if (nvidiaKey) {
          const sidecarRes = await forwardToAiEngine('/v1/ai/chat', {
            prompt: effectivePrompt,
            mode,
            imageDataUrl,
            messages: incomingHistory.slice(-16),
            user: {
              id: user.id,
              uuid: user.uuid || user.user_id || '',
              name: user.name || "O'qituvchi",
              role: user.dbRole || user.role || 'teacher',
              branch: user.branch || '',
            },
            platformState: liveState || { teacher: user },
            includeDbContext: needsDb,
          });

          if (sidecarRes && sidecarRes.status >= 200 && sidecarRes.status < 300 && sidecarRes.data?.reply) {
            replyText = sanitizeAiReplyText(sidecarRes.data.reply);
            modelUsed = String(sidecarRes.data.model || sidecarRes.data.routedModel || routedModel);
            routedModel = String(sidecarRes.data.routedModel || routedModel);
            routeTier = String(sidecarRes.data.routeTier || routeTier);
            engineUsed = String(sidecarRes.data.engine || getAiEngineStatus().engine || 'python-ai-router');
          }
        }

        // 2) Resilient In-Process Fallback (same strict Uzbek prompt + Kimi/Nemotron router)
        if (!replyText) {
          const systemInstruction = buildTeacherAISystemPrompt(
            liveState || { teacher: user },
            effectivePrompt,
            mode
          );
          if (nvidiaKey) {
            const nimMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: any }> = [
              { role: 'system', content: systemInstruction },
            ];
            for (const m of incomingHistory.slice(-16)) {
              const txt = String(m?.content || m?.text || '').trim();
              if (!txt) continue;
              const role = m?.role === 'assistant' || m?.role === 'model' ? 'assistant' : 'user';
              nimMessages.push({ role, content: txt });
            }
            const userPayload = imageDataUrl
              ? [
                  { type: 'text', text: effectivePrompt },
                  { type: 'image_url', image_url: { url: imageDataUrl } },
                ]
              : effectivePrompt;
            const lastMsg = nimMessages[nimMessages.length - 1];
            if (!lastMsg || lastMsg.role !== 'user' || lastMsg.content !== effectivePrompt || imageDataUrl) {
              nimMessages.push({ role: 'user', content: userPayload });
            }

            const modelChain =
              routeTier === 'deep_pro' ? DEEP_PRO_FALLBACKS : FAST_LIGHTNING_FALLBACKS;
            const nimResp = await callNvidiaNimChat({
              apiKey: nvidiaKey,
              models: modelChain,
              messages: nimMessages,
              maxTokens: routeTier === 'deep_pro' ? 1400 : 700,
            });
            replyText = nimResp.text;
            modelUsed = nimResp.modelUsed;
          } else if (geminiKey) {
            const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
            for (const m of incomingHistory.slice(-16)) {
              const txt = String(m?.content || m?.text || '').trim();
              if (!txt) continue;
              const role = m?.role === 'assistant' || m?.role === 'model' ? 'model' : 'user';
              contents.push({ role, parts: [{ text: txt }] });
            }
            contents.push({ role: 'user', parts: [{ text: effectivePrompt }] });

            const ai = new GoogleGenAI({
              apiKey: geminiKey,
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            });
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents,
              config: { systemInstruction },
            });
            replyText = sanitizeAiReplyText(String(response?.text || ''));
            modelUsed = 'gemini-4-hydrogen';
          }
        }

        if (!replyText) {
          res.status(502).json({ ok: false, error: 'AI javob qaytarmadi, qayta urinib ko‘ring' });
          return;
        }

        let savedConvId = conversationId;
        try {
          const persistResp = await fetch(`${GO_API_BASE}/api/ai/conversations/persist`, {
            method: 'POST',
            headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              conversationId,
              title: effectivePrompt.slice(0, 64),
              userText: effectivePrompt,
              assistantText: replyText,
            }),
          });
          if (persistResp.ok) {
            const pData = await persistResp.json().catch(() => ({}));
            if (pData?.conversationId) savedConvId = pData.conversationId;
          }
        } catch {
          // Non-blocking persistence
        }

        res.json({
          ok: true,
          reply: replyText,
          model: modelUsed,
          routedModel,
          routeTier,
          engine: engineUsed,
          conversationId: savedConvId || undefined,
        });
      } catch (err: any) {
        const status = Number(err?.status || 0);
        const rawMsg = String(err?.message || err || '');
        console.error('[BIS AI Error]:', status, rawMsg.slice(0, 300));
        if (status === 401 || status === 403) {
          res.status(status).json({
            ok: false,
            error: 'AI kaliti faol emas. Settings > Secrets bo‘limida NVIDIA_API_KEY ni tekshiring.',
          });
          return;
        }
        if (status === 429) {
          res.status(429).json({
            ok: false,
            error: 'AI so‘rovlar limiti vaqtincha tugadi. Birozdan so‘ng qayta urinib ko‘ring.',
          });
          return;
        }
        res.status(502).json({
          ok: false,
          error: 'AI javob berishda xatolik yuz berdi. Qaytadan urining.',
        });
      }
    }
  );

  // Electronic Test & Mock Diagnostic Grader -> Smart AI Router (Deep Pro)
  app.post(
    '/api/ai/grade-test',
    express.json({ limit: '4mb' }),
    async (req, res) => {
      const authHeader = String(req.headers.authorization || '');
      const user = await verifyBearerWithGo(authHeader);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
        return;
      }
      const { testTitle, subject, level, scorePct, passScorePct, wrongQuestions = [] } = req.body || {};
      const nvidiaKey = String(process.env.NVIDIA_API_KEY || process.env.VITE_NVIDIA_API_KEY || '').trim();
      if (!nvidiaKey) {
        res.status(503).json({
          ok: false,
          error: 'Test tahlili uchun Settings > Secrets bo‘limiga NVIDIA_API_KEY kiriting.',
        });
        return;
      }
      try {
        const sidecarRes = await forwardToAiEngine('/v1/ai/grade-test', {
          testTitle,
          subject,
          level,
          scorePct,
          passScorePct,
          wrongQuestions,
          user: { uuid: user.uuid || '', role: user.dbRole || user.role || 'teacher' },
        });
        if (sidecarRes && sidecarRes.status >= 200 && sidecarRes.status < 300 && sidecarRes.data?.feedback) {
          res.json({
            ok: true,
            feedback: sanitizeAiReplyText(sidecarRes.data.feedback),
            model: sidecarRes.data.model || MODEL_DEEP_PRO,
            engine: sidecarRes.data.engine || 'python-ai-router',
          });
          return;
        }

        const analysisPrompt = [
          `Test: ${testTitle || 'Elektron test'} (${subject || 'Ingliz tili'}, ${level || 'B1'})`,
          `Natija: ${scorePct ?? 0}% (O'tish balli: ${passScorePct ?? 70}%)`,
          wrongQuestions.length > 0
            ? `Xato qilingan savollar:\n${wrongQuestions
                .slice(0, 15)
                .map((w: any, i: number) => `${i + 1}. ${w.question || `Savol #${w.index + 1}`} — Tanlangan: ${w.chosen}, To'g'ri: ${w.correct}`)
                .join('\n')}`
            : "Barcha savollarga to'g'ri javob berilgan.",
          '',
          "Toza adabiy o'zbek tilida, emojilarsiz, qisqa va aniq pedagogik tahlil bering: 1) Zaif mavzular; 2) Xatolar sababi; 3) Keyingi mashq tavsiyasi.",
        ].join('\n');

        const nimResp = await callNvidiaNimChat({
          apiKey: nvidiaKey,
          models: DEEP_PRO_FALLBACKS,
          messages: [
            {
              role: 'system',
              content: "Siz BIS o'quv markazining metodist AI yordamchisisiz. Faqat toza adabiy o'zbek tilida, emojilarsiz, qisqa va foydali test tahlili yozing.",
            },
            { role: 'user', content: analysisPrompt },
          ],
          maxTokens: 1000,
        });
        res.json({ ok: true, feedback: nimResp.text, model: nimResp.modelUsed, engine: 'node-fallback' });
      } catch {
        res.status(502).json({ ok: false, error: 'Test tahlilini olib bo‘lmadi. Qaytadan urining.' });
      }
    }
  );

  // Register ultra-fast Supabase REST hot-path handlers BEFORE Go proxy
  registerFastPathRoutes(app, {
    resolveSupabaseConfig: resolveSupabaseStorageConfig,
    verifyBearerWithGo,
  });

  // Preserve raw body for transparent proxying (JSON, multipart, etc.) to Go backend
  app.use(
    '/api',
    express.raw({ type: '*/*', limit: '25mb' }),
    (req, _res, next) => {
      if (Buffer.isBuffer(req.body)) {
        (req as any).rawBody = req.body;
      }
      next();
    },
    proxyToGoBackend
  );

  // Start the compiled Go backend on port 4080 and Python/Rust AI Router on port 4090
  await Promise.all([
    initGoBackendBridge().catch((err) => {
      console.error('[Go Bridge Init Error]:', err);
    }),
    initAiEngineBridge().catch((err) => {
      console.error('[AI Engine Init Error]:', err);
    }),
  ]);

  // Frontend serving (Vite dev middleware in dev, dist/ static bundle in prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Forward /api/ws WebSocket connections directly to Go WebSocket Hub (port 4080)
  server.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/api/ws')) {
      proxyWebSocketUpgrade(req, socket as net.Socket, head);
    }
  });

  process.on('SIGTERM', () => {
    stopGoServer();
    stopAiEngineServer();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    stopGoServer();
    stopAiEngineServer();
    process.exit(0);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BIS Platform Gateway running on http://localhost:${PORT} (API & WS -> Go :4080, AI -> :4090)`);
  });
}

startServer();
