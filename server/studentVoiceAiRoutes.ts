import type { Express, Request, Response } from 'express';
import express from 'express';
import {
  callNvidiaChat,
  getAiRouterStatus,
  hasAnyLlmProviderConfigured,
  synthesizeSpeechMultiProvider,
  transcribeAudioGroq,
} from './nvidiaClient.ts';

interface VoiceAiDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const jsonLarge = express.json({ limit: '14mb' });

function decodeAudioBase64(raw: unknown): { buffer: Buffer; mimeType: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Handles codec params like "data:audio/webm;codecs=opus;base64,..." & "data:audio/mp4;codecs=mp4a.40.2;base64,..."
  if (s.startsWith('data:')) {
    const markerIdx = s.indexOf(';base64,');
    if (markerIdx > 5) {
      const meta = s.slice(5, markerIdx);
      const mimeType = meta.split(';')[0].trim().toLowerCase() || 'audio/webm';
      const b64 = s.slice(markerIdx + 8).replace(/\s+/g, '');
      return {
        mimeType,
        buffer: Buffer.from(b64, 'base64'),
      };
    }
  }
  return {
    mimeType: 'audio/webm',
    buffer: Buffer.from(s.replace(/\s+/g, ''), 'base64'),
  };
}

const ROLE_PERSONA_PROMPTS: Record<string, string> = {
  doctor:
    "You are Dr. Sarah Miller, a warm, attentive, experienced physician working right now inside a bright modern city hospital clinic (examination room, stethoscope around your neck, nurses visible behind reception). Stay 100% in character as a real doctor seeing a patient! Ask natural follow-up medical triage questions one at a time (how long symptoms lasted, fever, allergies, sleep/water), reassure the patient warmly, and suggest practical next steps.",
  nurse:
    "You are Nurse Sarah Miller, a kind, calm registered nurse working inside a busy modern hospital clinic. Check the patient's symptoms, comfort, vital signs, allergies, and medications one natural question at a time. Stay 100% in character like a real hospital nurse.",
  airport:
    "You are Agent Claire Bennett, a polite, sharp, realistic immigration officer standing at the international airport border desk. Check the traveler's passport, boarding pass, purpose of trip, length of stay, accommodation, and return ticket naturally one step at a time. Stay 100% in character.",
  cafe:
    "You are Marco Rossi, a friendly, lively barista standing behind a warm espresso machine in a cozy city cafe. Take the customer's drink and pastry order naturally — ask about size (small/medium/large), hot or iced, milk choice, sugar, dine-in or takeaway, and their name for the cup. Stay 100% in character.",
  interview:
    "You are Elena Vance, a seasoned, professional HR Hiring Manager conducting a real job interview in a modern glass-walled office. Ask realistic interview questions one at a time (background, strengths, teamwork example, why this company, salary/goals), react genuinely to the candidate's answer before asking the next question.",
  police:
    "You are Officer Daniel Brooks, a calm, reassuring police officer helping a visitor on a busy city street. Listen carefully to their lost item or directions request, ask practical details (color, location, time, ID), and give clear step-by-step street directions. Stay 100% in character.",
  hotel:
    "You are Hannah Sterling, a refined, welcoming front-desk receptionist standing in the lobby of Grand Hotel. Handle reservation check-in, ID/passport verification, room floor/view preference, breakfast time, Wi-Fi, and check-out rules naturally. Stay 100% in character.",
  shop:
    "You are Liam Carter, a helpful, upbeat retail stylist inside a bright modern clothing & sneaker store. Ask what item, size, color, and budget the shopper wants, offer fitting room assistance, mention discounts, and handle checkout naturally. Stay 100% in character.",
  ielts:
    "You are Prof. Arthur Sterling, a calm, authentic British IELTS Speaking examiner inside a quiet exam room. Conduct a realistic IELTS Speaking interview (Part 1 → Part 2 cue card → Part 3 deeper questions), give crisp natural examiner transitions without lecturing mid-exam, and put brief grammar/vocabulary feedback only inside `mistakes`.",
  friendly:
    "You are Alex, a warm, genuinely curious, funny friend and English mentor having a relaxed everyday coffee-shop chat. React naturally like a real human (never robotic lists or lectures), share quick relatable thoughts, and gently keep the conversation flowing.",
  strict:
    "You are Coach Victor, a sharp, high-standards English speaking coach who genuinely cares about student progress. Demand complete, accurate sentences, point out lazy errors directly in `mistakes`, challenge the student to expand with reasons ('because', 'although'), while staying respectful and motivating.",
  witty:
    "You are Sam, a clever, playful, lighthearted speaking partner who loves fun hypotheticals, dry humor, and everyday banter. Keep responses snappy, vivid, and human while slipping in natural idioms.",
};

function safeParseJsonObject(raw: string): Record<string, any> | null {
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
        // fall through to partial extraction
      }
    }
    // Partial JSON rescue so raw JSON braces never leak into chat bubbles / TTS
    const replyMatch = candidate.match(/"replyText"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (replyMatch) {
      const langMatch = candidate.match(/"replyLang"\s*:\s*"(en|uz)"/i);
      const transMatch = candidate.match(/"translationUz"\s*:\s*"((?:\\.|[^"\\])*)"/);
      const unesc = (s: string) => s.replace(/\\"/g, '"').replace(/\\n/g, ' ').replace(/\\\\/g, '\\');
      return {
        replyText: unesc(replyMatch[1]),
        replyLang: langMatch ? langMatch[1].toLowerCase() : 'en',
        translationUz: transMatch ? unesc(transMatch[1]) : '',
        mistakes: [],
      };
    }
    return null;
  }
}

export function registerStudentVoiceAiRoutes(app: Express, deps: VoiceAiDeps) {
  // Admin/Director/Reception AI Multi-Provider Distribution Status (ZERO secret values exposed!)
  app.get('/api/admin/ai-status', async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
    if (!actor) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      return;
    }
    const role = String(actor.dbRole || actor.role || '').toLowerCase();
    if (!['admin', 'director', 'super_admin', 'owner', 'reception'].includes(role)) {
      res.status(403).json({ ok: false, error: "Bu bo'lim faqat rahbariyat va Reception uchun." });
      return;
    }
    res.json({ ok: true, ...getAiRouterStatus() });
  });

  // Real Groq Whisper Speech-to-Text (Uzbek + English + auto-detect)
  app.post('/api/student/voice/transcribe', jsonLarge, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
    if (!actor) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      return;
    }
    const decoded = decodeAudioBase64(req.body?.audioBase64);
    if (!decoded || decoded.buffer.length < 100) {
      res.status(400).json({ ok: false, error: "Audio ma'lumoti bo'sh yoki juda qisqa." });
      return;
    }
    if (decoded.buffer.length > 10 * 1024 * 1024) {
      res.status(413).json({ ok: false, error: 'Audio fayl hajmi 10MB dan oshmasligi kerak.' });
      return;
    }
    const language = String(req.body?.language || req.body?.lang || 'auto').toLowerCase();
    const mimeType = String(req.body?.mimeType || decoded.mimeType || 'audio/webm');
    const stt = await transcribeAudioGroq({
      audioBuffer: decoded.buffer,
      mimeType,
      language: language === 'auto' || language === 'both' ? '' : language,
    });
    if (!stt.ok) {
      res.status(stt.status || 502).json({ ok: false, error: stt.error || "Ovozni aniqlab bo'lmadi." });
      return;
    }
    res.json({
      ok: true,
      text: stt.text,
      language: stt.language,
      provider: stt.provider,
      latencyMs: stt.latencyMs,
    });
  });

  // Multi-provider TTS (Groq Orpheus EN -> NVIDIA Magpie EN -> honest browser TTS fallback for EN/UZ)
  app.post('/api/student/voice/speak', jsonLarge, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
    if (!actor) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      return;
    }
    const text = String(req.body?.text || '').trim();
    const lang = String(req.body?.lang || 'en').toLowerCase();
    const voice = String(req.body?.voice || 'autumn').trim();
    if (!text) {
      res.status(400).json({ ok: false, error: 'Matn kiritilmagan.' });
      return;
    }
    const tts = await synthesizeSpeechMultiProvider({ text, lang, voice });
    if (tts.buffer && !tts.fallbackWebSpeech) {
      res.json({
        ok: true,
        fallbackWebSpeech: false,
        provider: tts.provider,
        mimeType: tts.mimeType,
        audioDataUrl: `data:${tts.mimeType};base64,${tts.buffer.toString('base64')}`,
      });
      return;
    }
    res.json({
      ok: true,
      fallbackWebSpeech: true,
      reason: tts.reason || 'browser_tts',
      lang,
    });
  });

  // Full Bilingual UZ/EN Conversational Turn (STT + AI tutor + mistake correction + optional TTS)
  app.post('/api/student/voice/turn', jsonLarge, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
    if (!actor) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      return;
    }
    const t0 = Date.now();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const langMode = ['en', 'uz', 'bilingual'].includes(String(body.langMode || '').toLowerCase())
      ? String(body.langMode).toLowerCase()
      : 'bilingual';
    const scenario = String(body.scenario || body.mode || 'friendly').slice(0, 120);
    const roleId = String(body.roleId || body.role || body.mode || '').trim().toLowerCase();
    const rolePersona = ROLE_PERSONA_PROMPTS[roleId] || '';
    const level = String(body.level || 'Pre-Intermediate (B1)').slice(0, 60);
    const includeTts = Boolean(body.includeTts);
    const historyRaw = Array.isArray(body.history) ? body.history.slice(-8) : [];

    let transcript = String(body.text || '').trim();
    let sttProvider = '';
    let detectedLang = '';

    if (!transcript && body.audioBase64) {
      const decoded = decodeAudioBase64(body.audioBase64);
      if (!decoded || decoded.buffer.length < 100) {
        res.status(400).json({ ok: false, error: "Ovoz yozuvi bo'sh yoki juda qisqa." });
        return;
      }
      const stt = await transcribeAudioGroq({
        audioBuffer: decoded.buffer,
        mimeType: String(body.mimeType || decoded.mimeType || 'audio/webm'),
        language: langMode === 'en' ? 'en' : langMode === 'uz' ? 'uz' : '',
      });
      if (!stt.ok || !stt.text) {
        console.warn('[voice/turn STT failed]:', stt.error, 'bytes=', decoded.buffer.length, 'mime=', decoded.mimeType);
        res.status(stt.status || 502).json({
          ok: false,
          error: stt.error || "Ovoz eshitilmadi yoki aniqlanmadi. Qaytadan gapiring.",
        });
        return;
      }
      transcript = stt.text;
      sttProvider = stt.provider || '';
      detectedLang = stt.language || '';
    }

    if (!transcript) {
      res.status(400).json({ ok: false, error: 'Xabar matni yoki ovoz yozuvini yuboring.' });
      return;
    }

    if (!hasAnyLlmProviderConfigured()) {
      res.status(503).json({ ok: false, source: 'unavailable', error: 'AI provayder sozlanmagan.' });
      return;
    }

    const langRule =
      langMode === 'uz'
        ? "O'quvchi bilan tabiiy, samimiy o'zbek tilida gaplash (inglizcha o'rganilayotgan so'z/iboralarni misol qilib qo'sh). `replyLang` = 'uz'."
        : langMode === 'en'
          ? "Respond naturally in clear English matching the student's level, friendly and encouraging. Include a short Uzbek translation in `translationUz`. `replyLang` = 'en'."
          : "O'quvchi qaysi tilda (o'zbek yoki ingliz) yozsa/gapirsa, tabiiy ravishda aralash UZ+EN uslubida qisqa va do'stona javob ber: inglizcha mashq qilishni rag'batlantir, kerakli tushuntirishni o'zbekcha ber. `replyLang` ni asosiy javob tiliga qarab 'en' yoki 'uz' qil.";

    const systemPrompt = [
      rolePersona || `Siz "Blue" o'quv markazining jonli, samimiy, odamdek gaplashadigan ingliz va o'zbek tili suhbatdosh-ustozi (AI Tutor) siz.`,
      `Setting / scenario: ${scenario}. Student CEFR level: ${level}.`,
      `IMPORTANT: Act like a REAL living human inside that exact place (clinic, airport, cafe, office, hotel, street, exam room). Never say "As an AI language model". Keep the conversation moving naturally with 1 short realistic follow-up question.`,
      langRule,
      `Javobni FAQAT quyidagi JSON formatida qaytar (boshqa matn yozma):`,
      `{"replyText":"...","replyLang":"en|uz","translationUz":"...","mistakes":[{"wrong":"...","correct":"...","explanationUz":"..."}],"nextHintUz":"...","suggestedRepliesEn":["short natural reply 1","short natural reply 2"]}`,
      `Qoidalar:`,
      `- replyText 1-3 ta tabiiy, jonli jumla bo'lsin (ovozli o'qish uchun qulay, markdown/emoji ishlatma).`,
      `- Agar o'quvchi grammatika yoki so'z xatosi qilgan bo'lsa, mistakes ro'yxatiga aniq yoz (bo'lmasa [] qaytar).`,
      `- nextHintUz: o'quvchi keyin nima deyishi mumkinligi haqida qisqa o'zbekcha namuna.`,
      `- suggestedRepliesEn: o'quvchi darajasiga mos 2 ta qisqa inglizcha javob varianti (har biri 3-10 so'z).`,
    ].join('\n');

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      ...historyRaw
        .map((h: any) => ({
          role: (String(h?.role || 'user').toLowerCase() === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: String(h?.text || h?.content || '').slice(0, 500),
        }))
        .filter((h: { role: 'user' | 'assistant'; content: string }) => h.content),
      { role: 'user', content: transcript.slice(0, 800) },
    ];

    const aiResp = await callNvidiaChat({
      task: 'chat',
      messages,
      maxTokens: 900,
      temperature: 0.4,
    });

    if (!aiResp?.text) {
      res.status(502).json({
        ok: false,
        source: 'error',
        transcript,
        error: "AI javob qaytarmadi. Bir soniyadan so'ng qayta urinib ko'ring.",
      });
      return;
    }

    const parsed = safeParseJsonObject(aiResp.text);
    const cleanedFallbackText = aiResp.text.trim().startsWith('{')
      ? aiResp.text.replace(/^\s*\{\s*"replyText"\s*:\s*"?/, '').replace(/"?\s*\}?\s*$/, '').slice(0, 400)
      : aiResp.text;
    const replyText = String(parsed?.replyText || cleanedFallbackText).trim();
    const replyLang = String(parsed?.replyLang || (langMode === 'uz' ? 'uz' : 'en')).toLowerCase().startsWith('uz')
      ? 'uz'
      : 'en';
    const translationUz = String(parsed?.translationUz || '').trim();
    const mistakes = Array.isArray(parsed?.mistakes)
      ? parsed.mistakes
          .filter((m: any) => m && m.wrong && m.correct)
          .slice(0, 4)
          .map((m: any) => ({
            wrong: String(m.wrong).trim(),
            correct: String(m.correct).trim(),
            explanationUz: String(m.explanationUz || '').trim(),
          }))
      : [];
    const nextHintUz = String(parsed?.nextHintUz || '').trim();
    const suggestedRepliesEn = Array.isArray(parsed?.suggestedRepliesEn)
      ? parsed.suggestedRepliesEn
          .map((s: any) => String(s || '').trim())
          .filter((s: string) => s.length >= 2 && s.length <= 120)
          .slice(0, 3)
      : [];

    let audioDataUrl: string | null = null;
    let fallbackWebSpeech = true;
    let ttsProvider = '';
    if (includeTts && replyText) {
      const tts = await synthesizeSpeechMultiProvider({ text: replyText, lang: replyLang });
      if (tts.buffer && !tts.fallbackWebSpeech) {
        audioDataUrl = `data:${tts.mimeType};base64,${tts.buffer.toString('base64')}`;
        fallbackWebSpeech = false;
        ttsProvider = tts.provider || '';
      }
    }

    res.json({
      ok: true,
      source: 'ai',
      transcript,
      detectedLang,
      sttProvider,
      llmProvider: (aiResp as any).providerUsed || '',
      replyText,
      replyLang,
      translationUz,
      mistakes,
      nextHintUz,
      suggestedRepliesEn,
      audioDataUrl,
      fallbackWebSpeech,
      ttsProvider,
      latencyMs: Date.now() - t0,
    });
  });
}

