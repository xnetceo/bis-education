/**
 * BIS Education — Real Book Structure & Unit TOC Extractor.
 *
 * Extracts the REAL page count and REAL unit list (never hardcoded to 12!):
 * 1) Opens PDF with pdfjs-dist/legacy/build/pdf.mjs to read exact `numPages`.
 * 2) Checks PDF embedded Outline / Bookmarks (`doc.getOutline()`) and resolves exact destination pages.
 * 3) If Outline is missing/sparse, reads pages 1..8 (Contents / Mundarija) via `page.getTextContent()`.
 * 4) If scanned PDF (near-empty text on pages 1..8), invokes `nvidia/nemotron-3.5-parse` OCR / fallback scan.
 * 5) Parses exact Unit numbers, real titles, and exact `page_start`..`page_end` ranges.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { callNvidiaChat, callNvidiaParseDocument } from './nvidiaClient.ts';
import {
  extractTextFromBuffer,
  detectUnitsAndChunkText,
  sanitizeExtractedText,
} from './ragEngine.ts';
import { renderLocalPdfPage } from './pdfRenderService.ts';

export interface ExtractedSubUnit {
  code: string;
  title: string;
  pageStart: number;
  pageEnd: number;
}

export interface ExtractedBookUnit {
  unitNumber: number;
  label: string;
  title: string;
  topicSummary?: string;
  pageStart: number;
  pageEnd: number;
  sampleExcerpt: string;
  subUnits?: ExtractedSubUnit[];
}

export interface ExtractedBookChunk {
  unitNumber: number;
  unitTitle: string;
  pageNumber: number;
  content: string;
}

export interface BookStructureExtractionResult {
  totalPages: number;
  units: ExtractedBookUnit[];
  pageTexts: Map<number, string>;
  chunks: ExtractedBookChunk[];
  fullText: string;
  isScanned: boolean;
  extractionMethod:
    | 'pdf_outline'
    | 'toc_regex'
    | 'ai_toc'
    | 'nemotron_parse'
    | 'heading_scan'
    | 'single_unit';
  extractionSource: string;
}

const SKIP_OUTLINE_RE =
  /^(cover|title\s*page|copyright|contents?|table\s+of\s+contents|preface|introduction|acknowledgements?|index|answer\s+key|irregular\s+verbs|word\s*list|grammar\s+reference|bibliography|appendix|tapescripts?|audio\s+scripts?|tests?\s+key)$/i;

const UNIT_HEADING_LINE_RE =
  /^(?:unit|module|chapter|lesson|section|part|topic)\s+(\d{1,2})\b\s*[:.\-–—]?\s*(.*)$/i;

/**
 * Pure parser: converts PDF outline entries `[{ title, page }]` into exact sequential units
 * with real `pageStart`..`pageEnd` ranges.
 */
export function buildUnitsFromOutlineEntries(
  entries: Array<{ title: string; page: number }>,
  totalPages: number
): ExtractedBookUnit[] {
  const safeTotal = Math.max(1, Number(totalPages) || 1);
  const filtered = entries
    .map((e) => ({
      title: String(e.title || '')
        .replace(/\s+/g, ' ')
        .trim(),
      page: Math.max(1, Math.min(safeTotal, Math.floor(Number(e.page) || 1))),
    }))
    .filter((e) => e.title.length >= 2 && !SKIP_OUTLINE_RE.test(e.title));

  if (filtered.length === 0) return [];

  // Prefer entries that explicitly look like Unit/Module/Chapter/Lesson or numbered sections ("1 Present Simple")
  const explicitUnits = filtered.filter(
    (e) =>
      UNIT_HEADING_LINE_RE.test(e.title) ||
      /^\d{1,2}\s+[A-Za-z]/.test(e.title)
  );

  const chosen = explicitUnits.length >= 2 ? explicitUnits : filtered.length >= 2 && filtered.length <= 40 ? filtered : [];
  if (chosen.length < 2) return [];

  // Deduplicate by page/title and sort by page ascending
  const seen = new Set<string>();
  const sorted = [...chosen]
    .sort((a, b) => a.page - b.page)
    .filter((e) => {
      const key = `${e.page}:${e.title.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 45);

  return sorted.map((entry, idx) => {
    const next = sorted[idx + 1];
    const pageStart = entry.page;
    const pageEnd = next ? Math.max(pageStart, next.page - 1) : safeTotal;
    const unitMatch = entry.title.match(UNIT_HEADING_LINE_RE);
    const numPrefixMatch = entry.title.match(/^(\d{1,2})\s*[.\-–—:]?\s+(.+)$/);
    const unitNumber = idx + 1;
    const cleanTopic = unitMatch
      ? String(unitMatch[2] || '').trim()
      : numPrefixMatch
        ? String(numPrefixMatch[2] || '').trim()
        : entry.title;
    const title = cleanTopic ? `Unit ${unitNumber}: ${cleanTopic}` : `Unit ${unitNumber}`;
    return {
      unitNumber,
      label: `Unit ${unitNumber}`,
      title: title.slice(0, 180),
      pageStart,
      pageEnd,
      sampleExcerpt: '',
    };
  });
}

/**
 * Pure parser: extracts Table of Contents lines from pages 1–8 text
 * Supports formats like:
 *   "Unit 1 Present Simple .................... 4"
 *   "1  Present Continuous / Present Simple  6"
 *   "Lesson 3: Past Simple  24"
 *   "Module 2 - Daily Routines  18"
 */
export function parseTocTextToUnits(
  tocText: string,
  totalPages: number
): ExtractedBookUnit[] {
  const safeTotal = Math.max(1, Number(totalPages) || 1);
  const lines = String(tocText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4 && l.length <= 180);

  const candidates: Array<{ unitNumber: number; title: string; pageStart: number }> = [];
  const seenNum = new Set<number>();

  for (const line of lines) {
    // Pattern A: "Unit 1 Present Simple .... 4" or "Lesson 2: Daily Life 12"
    let m = line.match(
      /^(?:unit|module|chapter|lesson|topic)\s+(\d{1,2})\b\s*[:.\-–—]?\s*(.*?)\s*(?:\.{2,}|\s+)\s*(\d{1,3})$/i
    );
    if (m) {
      const uNum = Number(m[1]);
      const topic = String(m[2] || '').replace(/\.+$/, '').trim();
      const pageNum = Number(m[3]);
      if (
        uNum >= 1 &&
        uNum <= 45 &&
        pageNum >= 1 &&
        pageNum <= safeTotal &&
        !seenNum.has(uNum)
      ) {
        seenNum.add(uNum);
        candidates.push({
          unitNumber: uNum,
          title: topic ? `Unit ${uNum}: ${topic}` : `Unit ${uNum}`,
          pageStart: pageNum,
        });
      }
      continue;
    }

    // Pattern B: "1 Present Simple .... 6" (numbered TOC row common in Grammarway / Round-Up / Murphy)
    m = line.match(/^(\d{1,2})\s+([A-Za-z][A-Za-z0-9\s,'’\-/&()?:]{2,90}?)\s*(?:\.{2,}|\s+)\s*(\d{1,3})$/);
    if (m) {
      const uNum = Number(m[1]);
      const topic = String(m[2] || '').replace(/\.+$/, '').trim();
      const pageNum = Number(m[3]);
      if (
        uNum >= 1 &&
        uNum <= 45 &&
        pageNum >= 1 &&
        pageNum <= safeTotal &&
        !SKIP_OUTLINE_RE.test(topic) &&
        !seenNum.has(uNum)
      ) {
        seenNum.add(uNum);
        candidates.push({
          unitNumber: uNum,
          title: `Unit ${uNum}: ${topic}`,
          pageStart: pageNum,
        });
      }
    }
  }

  if (candidates.length < 2) return [];

  // Sort by unitNumber ascending and verify page numbers are mostly non-decreasing
  candidates.sort((a, b) => a.unitNumber - b.unitNumber);
  const monotonic: typeof candidates = [];
  for (const item of candidates) {
    if (monotonic.length === 0 || item.pageStart >= monotonic[monotonic.length - 1].pageStart) {
      monotonic.push(item);
    }
  }
  if (monotonic.length < 2) return [];

  return monotonic.map((entry, idx) => {
    const next = monotonic[idx + 1];
    const pageStart = entry.pageStart;
    const pageEnd = next ? Math.max(pageStart, next.pageStart - 1) : safeTotal;
    return {
      unitNumber: idx + 1,
      label: `Unit ${idx + 1}`,
      title: entry.title.slice(0, 180),
      pageStart,
      pageEnd,
      sampleExcerpt: '',
    };
  });
}

/**
 * Pure parser: detects sub-units inside a unit (e.g. "5.1 Past Simple: basic irregular verbs",
 * "5.2 Past Simple: regular verbs", "Grammar 1 / Grammar 2", "Part A / Part B")
 * or intelligently splits dense multi-page units (>= 4 pages) into balanced 2-part lessons
 * (e.g. 5.1 & 5.2) when no explicit sub-headings are present.
 */
export function buildSubUnitsForUnit(params: {
  unitNumber: number;
  unitTitle: string;
  pageStart: number;
  pageEnd: number;
  pageTexts?: Map<number, string>;
}): ExtractedSubUnit[] {
  const uNum = Math.max(1, Math.floor(Number(params.unitNumber) || 1));
  const pStart = Math.max(1, Math.floor(Number(params.pageStart) || 1));
  const pEnd = Math.max(pStart, Math.floor(Number(params.pageEnd) || pStart));
  const span = pEnd - pStart + 1;

  // 1) Try to detect explicit sub-unit headings (e.g., "5.1 ...", "5A ...", "Grammar 1", "Grammar 2")
  const explicit: Array<{ code: string; title: string; page: number }> = [];
  const seenCodes = new Set<string>();
  if (params.pageTexts && params.pageTexts.size > 0) {
    const subCodeRe = new RegExp(`^(${uNum}\\.[1-9]|[1-9]\\.[1-9]|${uNum}[A-D])\\b[:.\\-–—\\s]+(.{3,90})$`, 'i');
    for (let p = pStart; p <= pEnd; p += 1) {
      const txt = sanitizeExtractedText(params.pageTexts.get(p) || '');
      if (!txt) continue;
      for (const rawLine of txt.split('\n').slice(0, 14)) {
        const line = rawLine.trim();
        const m = line.match(subCodeRe);
        if (m) {
          const rawCode = String(m[1]).toUpperCase();
          const normalizedCode = rawCode.includes('.')
            ? rawCode
            : `${uNum}.${rawCode.replace(/^\d+/, '').charCodeAt(0) - 64}`;
          if (!seenCodes.has(normalizedCode)) {
            seenCodes.add(normalizedCode);
            explicit.push({
              code: normalizedCode,
              title: String(m[2] || '').replace(/\s+/g, ' ').trim().slice(0, 110),
              page: p,
            });
          }
        }
      }
    }
  }

  if (explicit.length >= 2) {
    explicit.sort((a, b) => a.page - b.page);
    return explicit.slice(0, 4).map((item, idx) => {
      const next = explicit[idx + 1];
      const subStart = item.page;
      const subEnd = next ? Math.max(subStart, next.page - 1) : pEnd;
      return {
        code: item.code,
        title: item.title,
        pageStart: subStart,
        pageEnd: subEnd,
      };
    });
  }

  // 2) Smart pedagogical split: if a unit spans >= 4 pages (like 4-8 page textbook units),
  //    split into two balanced sub-units (e.g. 5.1 & 5.2) so teachers can teach part-by-part or merge.
  if (span >= 4) {
    const mid = pStart + Math.floor(span / 2) - 1;
    const cleanBase = String(params.unitTitle || `Unit ${uNum}`)
      .replace(/^unit\s*\d+\s*[:—–-]?\s*/i, '')
      .trim();
    const labelBase = cleanBase || `Unit ${uNum}`;
    return [
      {
        code: `${uNum}.1`,
        title: `${labelBase} (1-qism)`,
        pageStart: pStart,
        pageEnd: Math.max(pStart, mid),
      },
      {
        code: `${uNum}.2`,
        title: `${labelBase} (2-qism)`,
        pageStart: Math.min(pEnd, Math.max(pStart, mid) + 1),
        pageEnd: pEnd,
      },
    ];
  }

  return [
    {
      code: `${uNum}.1`,
      title: String(params.unitTitle || `Unit ${uNum}`)
        .replace(/^unit\s*\d+\s*[:—–-]?\s*/i, '')
        .trim() || `Unit ${uNum}`,
      pageStart: pStart,
      pageEnd: pEnd,
    },
  ];
}

async function resolveOutlinePageNumber(doc: any, dest: any): Promise<number | null> {
  try {
    let resolved = dest;
    if (typeof dest === 'string') {
      resolved = await doc.getDestination(dest);
    }
    if (Array.isArray(resolved) && resolved[0]) {
      const pageIdx = await doc.getPageIndex(resolved[0]);
      if (Number.isFinite(pageIdx) && pageIdx >= 0) {
        return pageIdx + 1;
      }
    }
  } catch {
    // ignore invalid bookmark destination
  }
  return null;
}

async function flattenOutlineItems(
  doc: any,
  items: any[],
  out: Array<{ title: string; page: number }> = [],
  depth = 0
): Promise<Array<{ title: string; page: number }>> {
  if (!Array.isArray(items) || depth > 2) return out;
  for (const item of items) {
    if (!item) continue;
    const title = String(item.title || '').trim();
    if (title && item.dest) {
      const page = await resolveOutlinePageNumber(doc, item.dest);
      if (page && page >= 1) {
        out.push({ title, page });
      }
    }
    if (Array.isArray(item.items) && item.items.length > 0 && out.length < 60) {
      await flattenOutlineItems(doc, item.items, out, depth + 1);
    }
  }
  return out;
}

async function extractUnitsWithAiFromToc(params: {
  bookTitle: string;
  tocText: string;
  totalPages: number;
}): Promise<ExtractedBookUnit[]> {
  const snippet = String(params.tocText || '').trim().slice(0, 9000);
  if (snippet.length < 40) return [];

  const systemPrompt = [
    'You extract the exact Table of Contents (Units / Lessons / Chapters) from an English textbook.',
    'Return ONLY valid JSON: {"units":[{"unit_number":1,"title":"Present Simple","page_start":4,"page_end":9}]}',
    'NEVER invent 12 fake units. Extract ONLY the real units present in the provided Contents text (whether 6, 8, 14, 20, or 30).',
    'Each page_start and page_end must be an integer between 1 and total_pages.',
  ].join('\n');

  const userPrompt = [
    `Book Title: ${params.bookTitle}`,
    `Total PDF Pages: ${params.totalPages}`,
    '',
    'CONTENTS / FIRST PAGES TEXT:',
    snippet,
  ].join('\n');

  try {
    const res = await callNvidiaChat({
      task: 'chat',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      maxTokens: 1800,
      temperature: 0.05,
    });
    const raw = String(res?.text || '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!raw) return [];
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    const parsed = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw);
    const list = Array.isArray(parsed?.units) ? parsed.units : [];
    if (list.length < 2) return [];

    const safeTotal = Math.max(1, params.totalPages);
    const cleaned = list
      .map((u: any, idx: number) => {
        const unitNumber = idx + 1;
        const rawTitle = String(u?.title || u?.unit_title || '').trim();
        const pageStart = Math.max(1, Math.min(safeTotal, Math.floor(Number(u?.page_start) || 1)));
        const pageEndRaw = Math.floor(Number(u?.page_end) || 0);
        return {
          unitNumber,
          label: `Unit ${unitNumber}`,
          title: rawTitle
            ? /^unit\s+\d+/i.test(rawTitle)
              ? rawTitle
              : `Unit ${unitNumber}: ${rawTitle}`
            : `Unit ${unitNumber}`,
          pageStart,
          pageEnd: pageEndRaw >= pageStart ? Math.min(safeTotal, pageEndRaw) : pageStart,
          sampleExcerpt: '',
        };
      })
      .slice(0, 45);

    // Fill missing pageEnd from next unit's pageStart - 1
    for (let i = 0; i < cleaned.length; i += 1) {
      if (cleaned[i].pageEnd <= cleaned[i].pageStart) {
        const next = cleaned[i + 1];
        cleaned[i].pageEnd = next ? Math.max(cleaned[i].pageStart, next.pageStart - 1) : safeTotal;
      }
    }
    return cleaned;
  } catch {
    return [];
  }
}

/**
 * Main entry point: extracts exact page count, per-page text, and REAL unit boundaries
 * from any PDF/DOCX/TXT book buffer. Never forces a fake 12-unit template.
 */
export async function extractBookStructureAndPages(
  buffer: Buffer,
  opts: {
    bookTitle: string;
    fileName?: string;
    mimeType?: string;
    useAiToc?: boolean;
  }
): Promise<BookStructureExtractionResult> {
  const lowName = String(opts.fileName || '').toLowerCase();
  const lowMime = String(opts.mimeType || '').toLowerCase();
  const isPdf = lowName.endsWith('.pdf') || lowMime.includes('pdf');

  const pageTexts = new Map<number, string>();
  let totalPages = 1;
  let units: ExtractedBookUnit[] = [];
  let extractionMethod: BookStructureExtractionResult['extractionMethod'] = 'single_unit';
  let isScanned = false;

  if (isPdf && buffer.length > 0) {
    let doc: any = null;
    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
        isEvalSupported: false,
        disableFontFace: true,
        verbosity: 0,
      });
      doc = await loadingTask.promise;
      totalPages = Math.max(1, Number(doc.numPages) || 1);

      // 1) Try PDF embedded Outline / Bookmarks FIRST (fastest & exact page numbers)
      try {
        const outline = await doc.getOutline();
        if (Array.isArray(outline) && outline.length > 0) {
          const flat = await flattenOutlineItems(doc, outline);
          const outlineUnits = buildUnitsFromOutlineEntries(flat, totalPages);
          if (outlineUnits.length >= 2) {
            units = outlineUnits;
            extractionMethod = 'pdf_outline';
          }
        }
      } catch {
        // continue to page text extraction
      }

      // 2) Extract real per-page text (first 8 pages + up to 220 pages for full RAG indexing)
      const maxPagesToRead = Math.min(totalPages, 220);
      let first8Chars = 0;
      for (let p = 1; p <= maxPagesToRead; p += 1) {
        try {
          const page = await doc.getPage(p);
          const content = await page.getTextContent();
          // Reconstruct lines by Y coordinate deltas so TOC rows stay on single lines!
          const lines: string[] = [];
          let currentLine = '';
          let lastY: number | null = null;
          for (const item of content.items as any[]) {
            const str = String(item?.str || '');
            if (!str) continue;
            const y = Array.isArray(item?.transform) ? Math.round(Number(item.transform[5]) || 0) : null;
            if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
              if (currentLine.trim()) lines.push(currentLine.trim());
              currentLine = str;
            } else {
              currentLine += (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
            }
            if (y !== null) lastY = y;
          }
          if (currentLine.trim()) lines.push(currentLine.trim());
          const pageStr = lines.join('\n').trim();
          if (pageStr) {
            pageTexts.set(p, pageStr);
            if (p <= 8) first8Chars += pageStr.length;
          }
        } catch {
          // skip unreadable page
        }
      }

      isScanned = first8Chars < 120 && pageTexts.size < Math.max(2, Math.floor(Math.min(totalPages, 12) * 0.25));

      // 3) If outline didn't yield units, parse TOC from pages 1–8 text
      const tocPagesText = Array.from({ length: Math.min(8, totalPages) }, (_, i) => {
        const t = pageTexts.get(i + 1) || '';
        return t ? `--- PAGE ${i + 1} ---\n${t}` : '';
      })
        .filter(Boolean)
        .join('\n\n');

      if (units.length < 2 && tocPagesText.length >= 40) {
        const tocUnits = parseTocTextToUnits(tocPagesText, totalPages);
        if (tocUnits.length >= 2) {
          units = tocUnits;
          extractionMethod = 'toc_regex';
        }
      }

      // 4) If deterministic TOC regex didn't find >= 2 units, ask NVIDIA AI over pages 1–8
      if (units.length < 2 && opts.useAiToc !== false && tocPagesText.length >= 40) {
        const aiUnits = await extractUnitsWithAiFromToc({
          bookTitle: opts.bookTitle,
          tocText: tocPagesText,
          totalPages,
        });
        if (aiUnits.length >= 2) {
          units = aiUnits;
          extractionMethod = 'ai_toc';
        }
      }

      // 5) Scanned PDF fallback: render lightweight TOC pages (2..6) via Ghostscript at 140 DPI PNG
      //    so even large 13–50 MB scanned PDFs (like Laser A1+ WB) can be OCR'd cleanly via Nemotron Parse!
      if (units.length < 2 && isScanned && opts.useAiToc !== false) {
        let tmpPdfPath = '';
        try {
          let ocrCombined = '';
          const tocCandidatePages = [2, 3, 4, 5, 1].filter((p) => p >= 1 && p <= totalPages);

          if (buffer.length > 0) {
            tmpPdfPath = path.resolve(
              os.tmpdir(),
              `bis_toc_scan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.pdf`
            );
            fs.writeFileSync(tmpPdfPath, buffer);
            const ocrParts: string[] = [];
            for (const pNum of tocCandidatePages.slice(0, 4)) {
              const rendered = await renderLocalPdfPage({
                pdfFilePath: tmpPdfPath,
                pageNum: pNum,
                dpi: 140,
                enhance: true,
                preferredFormat: 'png',
              });
              if (rendered.ok && rendered.buffer && rendered.buffer.length > 256) {
                const pageOcrRaw = await callNvidiaParseDocument({
                  fileName: `toc_page_${pNum}.png`,
                  mimeType: rendered.mimeType || 'image/png',
                  buffer: rendered.buffer,
                }).catch(() => null);
                const pageOcr = sanitizeExtractedText(pageOcrRaw || '');
                if (pageOcr.length >= 25) {
                  ocrParts.push(`--- PAGE ${pNum} ---\n${pageOcr}`);
                  pageTexts.set(pNum, pageOcr);
                }
              }
            }
            ocrCombined = ocrParts.join('\n\n');
          }

          if (!ocrCombined && buffer.length <= 8 * 1024 * 1024) {
            const directOcr = await callNvidiaParseDocument({
              fileName: opts.fileName || `${opts.bookTitle}.pdf`,
              mimeType: 'application/pdf',
              buffer,
            }).catch(() => null);
            ocrCombined = sanitizeExtractedText(directOcr || '');
          }

          if (ocrCombined.length >= 30) {
            const regexUnits = parseTocTextToUnits(ocrCombined, totalPages);
            const ocrUnits =
              regexUnits.length >= 2
                ? regexUnits
                : await extractUnitsWithAiFromToc({
                    bookTitle: opts.bookTitle,
                    tocText: ocrCombined,
                    totalPages,
                  });
            if (ocrUnits.length >= 2) {
              units = ocrUnits;
              extractionMethod = 'nemotron_parse';
            }
          }
        } catch {
          // continue safely
        } finally {
          if (tmpPdfPath && fs.existsSync(tmpPdfPath)) {
            try {
              fs.unlinkSync(tmpPdfPath);
            } catch {
              // ignore
            }
          }
        }
      }

      // 6) Scan actual body pages for "Unit N" / "Chapter N" headings if TOC failed
      if (units.length < 2 && pageTexts.size > 0) {
        const headingMatches: Array<{ unitNumber: number; title: string; pageStart: number }> = [];
        const seenNums = new Set<number>();
        for (const [pNum, text] of pageTexts.entries()) {
          if (pNum <= 3 && totalPages > 12) continue; // skip front cover/TOC pages
          const topLines = text.split('\n').slice(0, 6);
          for (const line of topLines) {
            const m = line.trim().match(UNIT_HEADING_LINE_RE);
            if (m) {
              const uNum = Number(m[1]);
              const topic = String(m[2] || '').trim();
              if (uNum >= 1 && uNum <= 45 && !seenNums.has(uNum)) {
                seenNums.add(uNum);
                headingMatches.push({
                  unitNumber: uNum,
                  title: topic ? `Unit ${uNum}: ${topic}` : `Unit ${uNum}`,
                  pageStart: pNum,
                });
              }
            }
          }
        }
        if (headingMatches.length >= 2) {
          headingMatches.sort((a, b) => a.pageStart - b.pageStart);
          units = headingMatches.map((h, idx) => ({
            unitNumber: idx + 1,
            label: `Unit ${idx + 1}`,
            title: h.title.slice(0, 180),
            pageStart: h.pageStart,
            pageEnd: headingMatches[idx + 1]
              ? Math.max(h.pageStart, headingMatches[idx + 1].pageStart - 1)
              : totalPages,
            sampleExcerpt: (pageTexts.get(h.pageStart) || '').slice(0, 260),
          }));
          extractionMethod = 'heading_scan';
        }
      }
    } catch {
      // Fall back to pure-Node buffer extractor below
    } finally {
      try {
        await doc?.destroy?.();
      } catch {
        // ignore
      }
    }
  }

  // Non-PDF (DOCX/TXT/EPUB) or fallback text extraction (strictly scrubbed against binary PDF garbage)
  const rawFallbackText =
    pageTexts.size > 0
      ? Array.from(pageTexts.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([p, t]) => `[Page ${p}]\n${sanitizeExtractedText(t)}`)
          .filter((s) => s.length > 10)
          .join('\n\n')
      : isScanned
        ? ''
        : extractTextFromBuffer(buffer, opts.fileName || '', opts.mimeType || '');
  const fullText = sanitizeExtractedText(rawFallbackText);

  if (units.length === 0 && fullText.length > 0) {
    const legacyParsed = detectUnitsAndChunkText(fullText, opts.bookTitle || 'Darslik', 0);
    const legacyUnits = Array.isArray(legacyParsed?.units) ? legacyParsed.units : [];
    if (legacyUnits.length >= 2) {
      units = legacyUnits.map((u: any, idx: number) => ({
        unitNumber: idx + 1,
        label: `Unit ${idx + 1}`,
        title: u.title || `Unit ${idx + 1}`,
        pageStart: Math.max(1, Math.min(totalPages, u.pageStart || 1)),
        pageEnd: Math.max(1, Math.min(totalPages, u.pageEnd || totalPages)),
        sampleExcerpt: sanitizeExtractedText(u.sampleExcerpt || ''),
      }));
      extractionMethod = 'heading_scan';
    }
  }

  // Honest minimal fallback when a document truly has no detectable unit headings (e.g. single handout or unreadable scan):
  // NEVER invent a fake 12-unit list! Return 1 single real unit spanning 1..totalPages so teacher can edit or read immediately.
  if (units.length === 0) {
    units = [
      {
        unitNumber: 1,
        label: 'Unit 1',
        title: `${opts.bookTitle} (1–${totalPages}-bet)`,
        pageStart: 1,
        pageEnd: totalPages,
        sampleExcerpt: sanitizeExtractedText(pageTexts.get(1) || fullText).slice(0, 260),
      },
    ];
    extractionMethod = 'single_unit';
  }

  // Attach clean sample excerpts AND structured sub-units (5.1, 5.2...) to every unit
  for (const u of units) {
    const rawEx = u.sampleExcerpt || pageTexts.get(u.pageStart) || pageTexts.get(u.pageStart + 1) || '';
    u.sampleExcerpt = sanitizeExtractedText(rawEx).replace(/\s+/g, ' ').trim().slice(0, 260);
    if (!Array.isArray(u.subUnits) || u.subUnits.length === 0) {
      u.subUnits = buildSubUnitsForUnit({
        unitNumber: u.unitNumber,
        unitTitle: u.title,
        pageStart: u.pageStart,
        pageEnd: u.pageEnd,
        pageTexts,
      });
    }
  }

  // Build unit-mapped page chunks for RAG & unit exercise bank generation
  const chunks: ExtractedBookChunk[] = [];
  if (pageTexts.size > 0) {
    for (const [pNum, pText] of Array.from(pageTexts.entries()).sort((a, b) => a[0] - b[0])) {
      const cleaned = pText.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;
      const ownerUnit =
        units.find((u) => pNum >= u.pageStart && pNum <= u.pageEnd) ||
        units[units.length - 1] ||
        units[0];
      chunks.push({
        unitNumber: ownerUnit?.unitNumber || 1,
        unitTitle: ownerUnit?.title || 'Unit 1',
        pageNumber: pNum,
        content: cleaned.slice(0, 2400),
      });
    }
  } else if (fullText.trim()) {
    chunks.push({
      unitNumber: units[0]?.unitNumber || 1,
      unitTitle: units[0]?.title || 'Unit 1',
      pageNumber: 1,
      content: fullText.replace(/\s+/g, ' ').trim().slice(0, 2400),
    });
  }

  return {
    totalPages,
    units,
    pageTexts,
    chunks,
    fullText,
    isScanned,
    extractionMethod,
    extractionSource: extractionMethod,
  };
}
