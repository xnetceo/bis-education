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
    lines.push("", "O'QUVCHILAR:");
    for (const st of students.slice(0, 40)) {
      lines.push(`- ${st.name} (ID: ${st.id}, Guruh: ${st.group}) | Reyting: ${st.rating ?? 0}% | Davomat: ${st.att || 'unmarked'} | Vazifa: ${st.hwDone ? 'Bajarilgan' : 'Bajarilmagan'} | Holat: ${st.status || 'active'} | Qarz: ${st.debtAmount || 0} so'm | Ota-ona: ${st.parentName || '—'} (${st.parentPhone || st.phone || '—'})`);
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

  // Authenticated Media & File Upload endpoint (Images, Videos, Audio/Voice, PDF/Docs)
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
        const { dataUrl, fileName, mimeType } = req.body || {};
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

        const storedName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
        const destPath = path.join(UPLOADS_DIR, storedName);
        await fs.promises.writeFile(destPath, buf);

        const sizeLabel =
          buf.length >= 1024 * 1024
            ? `${(buf.length / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(buf.length / 1024))} KB`;

        res.json({
          ok: true,
          url: `/uploads/${storedName}`,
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

  // Server-side Real Thinking Gemini AI Chat (gemini-4-hydrogen) with full platform + chat context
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

      if (!prompt) {
        res.status(400).json({ ok: false, error: 'Savol matnini kiriting' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY || '';
      if (!apiKey) {
        res.status(503).json({ ok: false, error: 'AI xizmati sozlanmagan' });
        return;
      }

      try {
        const liveState = await fetchLivePlatformStateFromGo(authHeader);
        const systemInstruction = buildTeacherAISystemPrompt(liveState || { teacher: user });

        // Build clean multi-turn contents array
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
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
          },
        });

        const replyText = String(response.text || '').trim();
        if (!replyText) {
          res.status(502).json({ ok: false, error: 'AI javob qaytarmadi, qayta urinib ko‘ring' });
          return;
        }

        // Persist conversation & messages to Go/Supabase ai_conversations + ai_messages
        let savedConvId = conversationId;
        try {
          const persistResp = await fetch(`${GO_API_BASE}/api/ai/conversations/persist`, {
            method: 'POST',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              conversationId,
              title: prompt.slice(0, 64),
              userText: prompt,
              assistantText: replyText,
            }),
          });
          if (persistResp.ok) {
            const pData = await persistResp.json().catch(() => ({}));
            if (pData?.conversationId) {
              savedConvId = pData.conversationId;
            }
          }
        } catch {
          // Non-blocking persistence error
        }

        res.json({
          ok: true,
          reply: replyText,
          conversationId: savedConvId || undefined,
        });
      } catch (err: any) {
        const errInfo = `${err?.status || ''} ${String(err?.message || err || '').slice(0, 400)}`;
        console.error('[Gemini AI Error]:', errInfo);
        try {
          fs.writeFileSync('/tmp/bis-ai-diag.log', `${new Date().toISOString()} ${errInfo}\n`);
        } catch {}
        res.status(502).json({
          ok: false,
          error: 'AI javob berishda vaqtincha xatolik yuz berdi. Qayta urinib ko‘ring.',
        });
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
