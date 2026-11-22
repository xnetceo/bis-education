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

const PORT = 3000;
const GO_API_BASE = 'http://127.0.0.1:4080';
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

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

function buildTeacherAISystemPrompt(state: any): string {
  const teacher = state?.teacher || {};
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

  const lines: string[] = [
    "Sen BIS English School o'qituvchilar platformasining aqlli, samimiy va professional AI yordamchisisiz (BIS AI).",
    "QOIDALAR:",
    "1. O'qituvchining HAR QANDAY savoliga chuqur o'ylab, aniq, tushunarli va o'zbek tilida javob ber: oddiy salomlashuv ('Salom' -> iliq salomlashib, qanday yordam bera olishingni ayt), matematika, ingliz tili grammatikasi, IELTS, dars rejasi tuzish, metodika, tarjima va boshqa barcha umumiy savollarga to'liq javob ber.",
    "2. Agar ustoz o'z guruhlari, o'quvchilari, to'lovlar, davomat, kutubxona yoki CHAT xabarlari haqida so'rasa — faqat quyidagi JONLI ma'lumotlarga tayan, hech qachon yo'q o'quvchi yoki xabarni o'ylab topma.",
    "3. Javoblaringda texnik atamalarni ('Supabase', 'PostgreSQL', 'backend', 'endpoint') aslo tilga olma.",
    "",
    `USTOZ: ${teacher.name || "O'qituvchi"} (ID: ${teacher.id || '—'}, Filial: ${teacher.branch || 'BIS English School'}, Ulush: ${teacher.sharePct || 50}%)`,
    `SANA: ${state?.tashkentDateIso || ''} (${state?.weekdayUz || ''}, ${state?.tashkentTimeStr || ''})`,
    `STATISTIKA: ${groups.length} ta guruh | ${students.length} nafar o'quvchi (To'lagan: ${paidStudents.length}, Sinov: ${trialStudents.length}, Qarzdor: ${debtors.length}) | Kutubxona: ${library.length} ta material`,
  ];

  if (groups.length > 0) {
    lines.push("", "GURUHLAR:");
    for (const g of groups.slice(0, 20)) {
      lines.push(`- ${g.name} (${g.level || ''}) | Kunlar: ${g.daysUz || ''} | Vaqt: ${g.time || ''} | Xona: ${g.room || '1-xona'} | Mavzu: ${g.unit || '—'} | O'quvchilar: ${g.students ?? 0} | Jonli: ${g.isLive ? 'Ha' : "Yo'q"}`);
    }
  }

  if (students.length > 0) {
    lines.push("", "O'QUVCHILAR VA TEST NATIJALARI:");
    for (const st of students.slice(0, 50)) {
      const wrongList = Array.isArray(st.wrongAnswers) && st.wrongAnswers.length > 0
        ? ` | Xato savollar: ${st.wrongAnswers.slice(0, 5).map((w: any) => typeof w === 'string' ? w : (w.question || w.topic || '')).filter(Boolean).join('; ')}`
        : '';
      lines.push(`- ${st.name} (ID: ${st.id}, Guruh: ${st.group}) | Reyting/Ball: ${st.rating ?? 0}% | Davomat: ${st.att || 'unmarked'} | Vazifa: ${st.hwDone ? 'Bajarilgan' : 'Bajarilmagan'} | Holat: ${st.status || 'active'} | Qarz: ${st.debtAmount || 0} so'm | Ota-ona: ${st.parentName || '—'} (${st.parentPhone || st.phone || '—'})${wrongList}`);
    }
  }

  if (library.length > 0) {
    lines.push("", "KUTUBXONA MATERIALLARI VA TESTLAR:");
    for (const mat of library.slice(0, 25)) {
      const qCnt = Array.isArray(mat.quizQuestions) ? mat.quizQuestions.length : (mat.totalQuestions || 0);
      lines.push(`- [${mat.kind}] ${mat.title} | Daraja: ${mat.level || '—'} | Fan: ${mat.subject || 'Ingliz tili'} | Muallif: ${mat.author || 'Ustoz'} | Layklar: ${mat.likes ?? 0}${qCnt ? ` | Savollar: ${qCnt} ta, Vaqt: ${mat.timeLimitMin || 30} daq, O'tish balli: ${mat.passScorePct || 70}%` : ''}`);
    }
  }

  // Inject recent platform chat messages (group chats & direct chats) so AI can read chats!
  const chatSummaries: string[] = [];
  for (const [chatKey, msgs] of Object.entries(chatMessages)) {
    if (!Array.isArray(msgs) || msgs.length === 0) continue;
    const recent = msgs.slice(-8).map((m: any) => {
      const content = m.text || (m.type === 'voice' ? '[Ovozli xabar]' : m.type === 'photo' ? '[Rasm]' : m.type === 'video' ? '[Video]' : m.type === 'document' ? `[Hujjat: ${m.docName || 'fayl'}]` : '[Media]');
      return `  • [${m.time || ''}] ${m.sender || 'Foydalanuvchi'}: ${content}`;
    });
    chatSummaries.push(`Chat «${chatKey}» (${msgs.length} ta xabar, oxirgilari):\n${recent.join('\n')}`);
  }
  if (chatSummaries.length > 0) {
    lines.push("", "PLATFORMADAGI OXIRGI CHAT YOZISHMALARI:");
    lines.push(...chatSummaries.slice(0, 12));
  } else {
    lines.push("", "PLATFORMADAGI CHATLAR: Hozircha chat yozishmalari bo'sh.");
  }

  return lines.join('\n');
}

const NVIDIA_NIM_BASE = 'https://integrate.api.nvidia.com/v1';
const NVIDIA_PRIMARY_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const NVIDIA_FALLBACK_MODELS = [
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'meta/llama-3.3-70b-instruct',
];

async function callNvidiaNimChat(params: {
  apiKey: string;
  models: string[];
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; modelUsed: string }> {
  let lastStatus = 0;
  let lastErrText = '';

  for (const model of params.models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await fetch(`${NVIDIA_NIM_BASE}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            model,
            messages: params.messages,
            max_tokens: params.maxTokens ?? 1800,
            temperature: params.temperature ?? 0.5,
            stream: false,
          }),
        });
        if (resp.ok) {
          const data: any = await resp.json().catch(() => ({}));
          const rawContent = data?.choices?.[0]?.message?.content;
          const cleanText = String(
            Array.isArray(rawContent)
              ? rawContent.map((p: any) => p?.text || '').join('')
              : rawContent || ''
          )
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
          if (cleanText) {
            return { text: cleanText, modelUsed: model };
          }
        }
        lastStatus = resp.status;
        lastErrText = await resp.text().catch(() => '');
        // Try next model immediately on 404 / model-not-found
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

  // Server-side BIS AI Chat: NVIDIA NIM (mistralai/mistral-large-4-1t-a52b + Nemotron fallback) with full live platform, tests & chat context
  app.post(
    '/api/ai/chat',
    express.json({ limit: '4mb' }),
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

      if (!prompt) {
        res.status(400).json({ ok: false, error: 'Savol matnini kiriting' });
        return;
      }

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
        const liveState = await fetchLivePlatformStateFromGo(authHeader);
        const systemInstruction = buildTeacherAISystemPrompt(liveState || { teacher: user });

        let replyText = '';
        let modelUsed = '';

        if (nvidiaKey) {
          const nimMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
            { role: 'system', content: systemInstruction },
          ];
          for (const m of incomingHistory.slice(-16)) {
            const txt = String(m?.content || m?.text || '').trim();
            if (!txt) continue;
            const role = m?.role === 'assistant' || m?.role === 'model' ? 'assistant' : 'user';
            nimMessages.push({ role, content: txt });
          }
          const lastMsg = nimMessages[nimMessages.length - 1];
          if (!lastMsg || lastMsg.role !== 'user' || lastMsg.content !== prompt) {
            nimMessages.push({ role: 'user', content: prompt });
          }

          const modelChain = [NVIDIA_PRIMARY_MODEL, ...NVIDIA_FALLBACK_MODELS];

          const nimResp = await callNvidiaNimChat({
            apiKey: nvidiaKey,
            models: modelChain,
            messages: nimMessages,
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
          const lastEntry = contents[contents.length - 1];
          if (!lastEntry || lastEntry.role !== 'user' || lastEntry.parts[0]?.text !== prompt) {
            contents.push({ role: 'user', parts: [{ text: prompt }] });
          }

          const ai = new GoogleGenAI({
            apiKey: geminiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: { systemInstruction },
          });
          replyText = String(response?.text || '').trim();
          modelUsed = 'gemini-4-hydrogen';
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
              title: prompt.slice(0, 64),
              userText: prompt,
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

  // NVIDIA Nemotron — Electronic Test & Mock Diagnostic Grader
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
        const analysisPrompt = [
          `Test: ${testTitle || 'Elektron test'} (${subject || 'Ingliz tili'}, ${level || 'B1'})`,
          `Natija: ${scorePct ?? 0}% (O'tish balli: ${passScorePct ?? 70}%)`,
          wrongQuestions.length > 0
            ? `Xato qilingan savollar:\n${wrongQuestions
                .slice(0, 15)
                .map((w: any, i: number) => `${i + 1}. ${w.question || `Savol #${w.index + 1}`} — Tanlangan: ${w.chosen}, To'g'ri: ${w.correct}`)
                .join('\n')}`
            : "Barcha savollarga to'g'ri javob berilgan!",
          "",
          "O'zbek tilida qisqa, aniq pedagogik tahlil ber: 1) Zaif mavzular; 2) Har bir xatoning qisqa tushuntirishi; 3) Keyingi mashq tavsiyasi.",
        ].join('\n');

        const nimResp = await callNvidiaNimChat({
          apiKey: nvidiaKey,
          models: [NVIDIA_PRIMARY_MODEL, ...NVIDIA_FALLBACK_MODELS],
          messages: [
            {
              role: 'system',
              content: "Sen BIS English School uchun NVIDIA Nemotron asosidagi professional test tahlilchisi va metodistsan. Faqat aniq, foydali va qisqa o'zbek tilida tahlil yoz.",
            },
            { role: 'user', content: analysisPrompt },
          ],
          maxTokens: 1200,
        });
        res.json({ ok: true, feedback: nimResp.text, model: nimResp.modelUsed });
      } catch (err: any) {
        res.status(502).json({ ok: false, error: 'Test tahlilini olib bo‘lmadi. Qaytadan urining.' });
      }
    }
  );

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

  // Start the compiled Go backend on port 4080
  await initGoBackendBridge().catch((err) => {
    console.error('[Go Bridge Init Error]:', err);
  });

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
    process.exit(0);
  });
  process.on('SIGINT', () => {
    stopGoServer();
    process.exit(0);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BIS Platform Gateway running on http://localhost:${PORT} (API & WS -> Go :4080)`);
  });
}

startServer();
