/**
 * Classroom Visual & Educational Diagram Generation Service.
 *
 * Primary path: NVIDIA FLUX.1-schnell image generation using server-side NVIDIA_API_KEY,
 * uploaded cleanly to Cloudflare R2 (when configured) with presigned URL delivery.
 *
 * Resilient fallback: High-contrast, XML-escaped educational SVG classroom infographic
 * tailored to the requested topic, book title, page number, and excerpt — guaranteeing
 * the classroom board NEVER breaks on quota, timeout, or upstream network limits.
 */

import crypto from 'node:crypto';
import { uploadBufferToR2Detailed, getR2PresignedUrl, isR2Configured } from './r2Storage.ts';

export interface ClassroomVisualRequest {
  prompt: string;
  topic?: string;
  bookId?: string;
  bookTitle?: string;
  page?: number;
  pageText?: string;
  style?: 'illustration' | 'diagram' | 'flashcard';
  ownerFolder?: string;
}

export interface ClassroomVisualResult {
  id: string;
  source: 'flux' | 'svg_infographic';
  title: string;
  caption: string;
  promptUsed: string;
  imageUrl: string;
  storagePath?: string;
  mimeType: string;
  svgMarkup?: string;
  page?: number;
  bookTitle?: string;
  createdAt: string;
  fallbackReason?: string;
}

const NVIDIA_FLUX_URL =
  'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell';

export function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function wrapTextLines(input: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = String(input || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.length > maxCharsPerLine ? `${w.slice(0, maxCharsPerLine - 1)}…` : w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function extractVisualCardsFromContext(
  topic: string,
  pageText: string
): Array<{ label: string; title: string; body: string; accent: string }> {
  const cleanPageText = String(pageText || '').replace(/\s+/g, ' ').trim();
  const sentences = cleanPageText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24 && s.length <= 200);

  const uniqueTerms = Array.from(
    new Set(
      (cleanPageText.match(/\b[A-Za-z][A-Za-z'-]{4,18}\b/g) || []).filter(
        (w) =>
          !/^(there|their|about|which|would|could|should|these|those|other|where|while|after|before|between|through|under)$/i.test(
            w
          )
      )
    )
  ).slice(0, 6);

  const conceptBody =
    sentences[0] ||
    `${topic} mavzusining asosiy mazmuni va sinf taxtasi uchun tayanch tushuncha.`;
  const exampleBody =
    sentences[1] ||
    (uniqueTerms.length > 0
      ? `Kalit atamalar: ${uniqueTerms.slice(0, 4).join(' · ')}`
      : `Mavzu bo'yicha real hayotiy kontekst va og'zaki amaliyot namunasi.`);
  const practiceBody =
    sentences[2] ||
    "O'quvchilar bilan 2 daqiqalik savol-javob va misol tuzish mashqi orqali mustahkamlang.";

  return [
    {
      label: '01 · ASOSIY G‘OYA',
      title: 'Tushuncha mohiyati',
      body: conceptBody,
      accent: '#38BDF8',
    },
    {
      label: '02 · KONTEKST VA ATAMALAR',
      title: uniqueTerms.length > 0 ? uniqueTerms.slice(0, 3).join(' · ') : 'Misollar taxtasi',
      body: exampleBody,
      accent: '#34D399',
    },
    {
      label: '03 · SINF AMALIYOTI',
      title: 'Mustahkamlash qadami',
      body: practiceBody,
      accent: '#F59E0B',
    },
  ];
}

/**
 * Generates a deterministic, high-contrast 1200x720 educational classroom SVG diagram.
 * Strictly XML-escapes all dynamic strings and contains zero scripts or external references.
 */
export function buildEducationalSvgVisual(params: {
  topic: string;
  bookTitle?: string;
  page?: number;
  pageText?: string;
  caption?: string;
}): { svgMarkup: string; dataUrl: string; title: string; caption: string } {
  const safeTopic = String(params.topic || "Dars mavzusi").trim().slice(0, 96) || "Dars mavzusi";
  const safeBook = String(params.bookTitle || 'BIS Kutubxona').trim().slice(0, 64);
  const pageBadge =
    params.page && Number(params.page) > 0 ? `${Math.floor(Number(params.page))}-bet` : 'Sinf taxtasi';
  const cards = extractVisualCardsFromContext(safeTopic, params.pageText || '');
  const titleLines = wrapTextLines(safeTopic, 38, 2);

  const cardBlocks = cards
    .map((card, idx) => {
      const x = 64 + idx * 368;
      const y = 310;
      const w = 336;
      const h = 328;
      const titleSvgLines = wrapTextLines(card.title, 26, 2);
      const bodySvgLines = wrapTextLines(card.body, 32, 6);

      const titleTspans = titleSvgLines
        .map(
          (line, i) =>
            `<tspan x="${x + 28}" dy="${i === 0 ? 0 : 28}">${escapeXml(line)}</tspan>`
        )
        .join('');
      const bodyTspans = bodySvgLines
        .map(
          (line, i) =>
            `<tspan x="${x + 28}" dy="${i === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`
        )
        .join('');

      const connectorX = x + w / 2;
      return `
        <path d="M 600 248 L 600 278 L ${connectorX} 278 L ${connectorX} ${y}" fill="none" stroke="${card.accent}" stroke-opacity="0.45" stroke-width="2" />
        <circle cx="${connectorX}" cy="${y}" r="5" fill="${card.accent}" />
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20" fill="#111827" stroke="#1F2937" stroke-width="1.5" />
        <rect x="${x + 28}" y="${y + 26}" width="44" height="4" rx="2" fill="${card.accent}" />
        <text x="${x + 28}" y="${y + 58}" fill="${card.accent}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" font-weight="700" letter-spacing="1.2">${escapeXml(card.label)}</text>
        <text x="${x + 28}" y="${y + 92}" fill="#F8FAFC" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="21" font-weight="700">${titleTspans}</text>
        <text x="${x + 28}" y="${y + 158}" fill="#CBD5E1" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="16" font-weight="400">${bodyTspans}</text>
      `;
    })
    .join('\n');

  const headerTitleTspans = titleLines
    .map(
      (line, i) =>
        `<tspan x="600" dy="${i === 0 ? 0 : 44}">${escapeXml(line)}</tspan>`
    )
    .join('');

  const svgMarkup = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720" width="1200" height="720" role="img" aria-label="Classroom visual diagram">',
    '  <defs>',
    '    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">',
    '      <stop offset="0%" stop-color="#0B1120" />',
    '      <stop offset="100%" stop-color="#0F172A" />',
    '    </linearGradient>',
    '    <linearGradient id="heroGrad" x1="0" y1="0" x2="1" y2="0">',
    '      <stop offset="0%" stop-color="#1E293B" />',
    '      <stop offset="100%" stop-color="#172554" />',
    '    </linearGradient>',
    '  </defs>',
    '  <rect width="1200" height="720" fill="url(#bgGrad)" />',
    '  <g opacity="0.16" stroke="#334155" stroke-width="1">',
    '    <line x1="0" y1="90" x2="1200" y2="90" />',
    '    <line x1="0" y1="676" x2="1200" y2="676" />',
    '  </g>',
    '  <text x="64" y="54" fill="#94A3B8" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="15" font-weight="600">',
    `    ${escapeXml(safeBook)}  ·  ${escapeXml(pageBadge)}`,
    '  </text>',
    '  <text x="1136" y="54" text-anchor="end" fill="#38BDF8" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" letter-spacing="1">',
    '    SINF VIZUAL SXEMASI',
    '  </text>',
    '  <rect x="190" y="116" width="820" height="132" rx="24" fill="url(#heroGrad)" stroke="#334155" stroke-width="1.5" />',
    '  <text x="600" y="176" text-anchor="middle" fill="#F8FAFC" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="34" font-weight="800">',
    `    ${headerTitleTspans}`,
    '  </text>',
    cardBlocks,
    '  <text x="64" y="704" fill="#64748B" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="13">',
    '    BIS Education · Interaktiv dars taxtasi diagrammasi',
    '  </text>',
    '</svg>',
  ].join('\n');

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  const caption =
    params.caption ||
    `${safeTopic} — ${safeBook} (${pageBadge}) asosida tuzilgan sinf vizual sxemasi.`;

  return {
    svgMarkup,
    dataUrl,
    title: safeTopic,
    caption,
  };
}

function buildFluxPrompt(req: ClassroomVisualRequest): string {
  const core = String(req.prompt || req.topic || 'English vocabulary visual').trim().slice(0, 320);
  const stylePreset =
    req.style === 'diagram'
      ? 'clean modern minimalist educational infographic illustration, isometric vector aesthetic, crisp shapes, clear visual storytelling, bright classroom-friendly lighting, no garbled text'
      : req.style === 'flashcard'
        ? 'clean editorial textbook flashcard illustration, single clear focal subject, soft natural studio lighting, warm minimalist background, no text overlays'
        : 'high-craft modern educational classroom illustration, clear visual scene depicting the concept vividly for English learners, crisp composition, balanced lighting, no garbled text or watermarks';

  return `${core}. Style: ${stylePreset}.`;
}

export async function generateClassroomVisual(
  req: ClassroomVisualRequest
): Promise<ClassroomVisualResult> {
  const id = `vis_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const topicTitle = String(req.topic || req.prompt || 'Sinf vizual tasviri').trim().slice(0, 96);
  const fluxPrompt = buildFluxPrompt(req);
  const apiKey = String(process.env.NVIDIA_API_KEY || '').trim();
  const createdAt = new Date().toISOString();

  if (apiKey) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 24000);
    try {
      const response = await fetch(NVIDIA_FLUX_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          prompt: fluxPrompt,
          width: 1024,
          height: 768,
          seed: 0,
          steps: 4,
        }),
        signal: controller.signal,
      });

      if (response.ok) {
        const data: any = await response.json().catch(() => null);
        const b64 =
          data?.artifacts?.[0]?.base64 ||
          data?.image ||
          data?.data?.[0]?.b64_json ||
          '';

        if (typeof b64 === 'string' && b64.length > 100) {
          const cleanB64 = b64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
          const imgBuffer = Buffer.from(cleanB64, 'base64');
          const isPng = imgBuffer.length > 4 && imgBuffer[0] === 0x89 && imgBuffer[1] === 0x50;
          const mimeType = isPng ? 'image/png' : 'image/jpeg';
          const ext = isPng ? 'png' : 'jpg';

          let imageUrl = `data:${mimeType};base64,${cleanB64}`;
          let storagePath: string | undefined;

          if (isR2Configured()) {
            try {
              const folder = String(req.ownerFolder || 'classroom').replace(/[^a-zA-Z0-9_-]/g, '');
              const uploadRes = await uploadBufferToR2Detailed({
                prefix: 'library-books',
                ownerFolder: `visuals-${folder}`,
                fileName: `${id}.${ext}`,
                buffer: imgBuffer,
                contentType: mimeType,
              });
              if (uploadRes.ok && uploadRes.storagePath) {
                storagePath = uploadRes.storagePath;
                const signed = await getR2PresignedUrl(uploadRes.storagePath, 3600);
                if (signed) imageUrl = signed;
              }
            } catch {
              // Keep data URL fallback if R2 upload fails
            }
          }

          return {
            id,
            source: 'flux',
            title: topicTitle,
            caption: `${topicTitle}${req.page ? ` (${req.page}-bet)` : ''} — sinf uchun yaratilgan vizual tasvir.`,
            promptUsed: fluxPrompt,
            imageUrl,
            storagePath,
            mimeType,
            page: req.page,
            bookTitle: req.bookTitle,
            createdAt,
          };
        }
      }
    } catch {
      // Automatically fall through to crisp educational SVG infographic
    } finally {
      clearTimeout(timeout);
    }
  }

  // Zero-crash guaranteed educational SVG diagram fallback
  const svgVisual = buildEducationalSvgVisual({
    topic: topicTitle,
    bookTitle: req.bookTitle,
    page: req.page,
    pageText: req.pageText,
  });

  return {
    id,
    source: 'svg_infographic',
    title: svgVisual.title,
    caption: svgVisual.caption,
    promptUsed: fluxPrompt,
    imageUrl: svgVisual.dataUrl,
    mimeType: 'image/svg+xml',
    svgMarkup: svgVisual.svgMarkup,
    page: req.page,
    bookTitle: req.bookTitle,
    createdAt,
    fallbackReason: apiKey ? 'flux_unavailable_svg_used' : 'svg_classroom_diagram',
  };
}
