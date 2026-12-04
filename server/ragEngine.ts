import zlib from 'node:zlib';

export interface RagUnitMeta {
  unitNumber: number;
  label: string;
  title: string;
  startChunkIndex: number;
  endChunkIndex: number;
  pageStart: number;
  pageEnd: number;
  sampleExcerpt: string;
}

export interface RagChunk {
  chunkIndex: number;
  unitNumber: number;
  unitLabel: string;
  pageApprox: number;
  contentText: string;
  keywords: string[];
}

export interface RagRetrievedChunk extends RagChunk {
  score: number;
  citation: string;
}

export interface PacingLessonItem {
  lessonNumber: number;
  dateIso: string;
  weekdayUz: string;
  unitRange: string;
  topicTitle: string;
  lessonFocus: string;
  engagingActivity: string;
  homeworkTask: string;
  completed: boolean;
}

export interface HomeworkEvidenceMetrics {
  vocabMasteryPct: number;
  totalTargetWords: number;
  matchedWords: string[];
  missedWords: string[];
  wordCount: number;
  sentenceCount: number;
  evidenceQuotes: string[];
  grammarSignals: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'were', 'been',
  'will', 'would', 'could', 'should', 'into', 'about', 'there', 'their', 'which',
  'your', 'they', 'them', 'then', 'than', 'what', 'when', 'where', 'also',
  'bilan', 'uchun', 'hamda', 'lekin', 'ammo', 'chunki', 'qaysi', 'nima', 'qanday',
  'kerak', 'boladi', 'bo\'ladi', 'bo\'lgan', 'ekan', 'haqida', 'orqali', 'bu', 'va',
]);

export function tokenizeForSearch(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04ff'’-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['’-]+|['’-]+$/g, ''))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16) || 32));
}

/**
 * Pure-Node DOCX extractor (parses ZIP local/central directory and inflates word/document.xml).
 */
export function extractTextFromDocxBuffer(buffer: Buffer): string {
  try {
    // Search End of Central Directory (PK\x05\x06)
    let eocdOffset = -1;
    const minSearch = Math.max(0, buffer.length - 65557);
    for (let i = buffer.length - 22; i >= minSearch; i--) {
      if (buffer.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return '';

    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    const xmlParts: string[] = [];

    let pos = cdOffset;
    const end = Math.min(buffer.length, cdOffset + cdSize);
    while (pos + 46 <= end) {
      if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
      const compression = buffer.readUInt16LE(pos + 10);
      const compSize = buffer.readUInt32LE(pos + 20);
      const nameLen = buffer.readUInt16LE(pos + 28);
      const extraLen = buffer.readUInt16LE(pos + 30);
      const commentLen = buffer.readUInt16LE(pos + 32);
      const localHeaderOffset = buffer.readUInt32LE(pos + 42);
      const fileName = buffer.toString('utf8', pos + 46, pos + 46 + nameLen);

      if (fileName === 'word/document.xml' || /^word\/header\d*\.xml$/.test(fileName)) {
        if (localHeaderOffset + 30 <= buffer.length && buffer.readUInt32LE(localHeaderOffset) === 0x04034b50) {
          const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
          const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
          const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
          const compressedSlice = buffer.subarray(dataStart, dataStart + compSize);
          let xmlStr = '';
          if (compression === 0) {
            xmlStr = compressedSlice.toString('utf8');
          } else if (compression === 8) {
            xmlStr = zlib.inflateRawSync(compressedSlice).toString('utf8');
          }
          if (xmlStr) {
            const plain = decodeXmlEntities(
              xmlStr
                .replace(/<\/w:p>/g, '\n')
                .replace(/<w:br\s*\/?>/g, '\n')
                .replace(/<w:tab\s*\/?>/g, ' ')
                .replace(/<[^>]+>/g, '')
            );
            xmlParts.push(plain);
          }
        }
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return xmlParts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  } catch {
    return '';
  }
}

function unescapePdfLiteral(str: string): string {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractPdfOperatorsFromText(streamText: string): string[] {
  const out: string[] = [];
  // Extract TJ arrays: [(Hello) -20 (World)] TJ
  const tjArrayRegex = /\[([\s\S]*?)\]\s*TJ/g;
  let m: RegExpExecArray | null;
  while ((m = tjArrayRegex.exec(streamText)) !== null) {
    const inner = m[1];
    const parts: string[] = [];
    const litRegex = /\(((?:\\.|[^\\)])*)\)/g;
    let lm: RegExpExecArray | null;
    while ((lm = litRegex.exec(inner)) !== null) {
      parts.push(unescapePdfLiteral(lm[1]));
    }
    const joined = parts.join('');
    if (joined.trim()) out.push(joined);
  }

  // Extract single Tj / ' / " literal strings: (Hello world) Tj
  const singleRegex = /\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/g;
  while ((m = singleRegex.exec(streamText)) !== null) {
    const val = unescapePdfLiteral(m[1]);
    if (val.trim()) out.push(val);
  }

  // Extract UTF-16BE / ASCII hex strings: <00480065006C006C006F> Tj
  const hexRegex = /<([0-9A-Fa-f]{4,})>\s*Tj/g;
  while ((m = hexRegex.exec(streamText)) !== null) {
    const hex = m[1];
    if (hex.length % 4 === 0 && hex.startsWith('00')) {
      let decoded = '';
      for (let i = 0; i < hex.length; i += 4) {
        const code = parseInt(hex.slice(i, i + 4), 16);
        if (code >= 32 && code <= 0xffff) decoded += String.fromCharCode(code);
      }
      if (decoded.trim()) out.push(decoded);
    }
  }
  return out;
}

/**
 * Pure-Node PDF text stream extractor (decompresses FlateDecode streams via zlib & extracts Tj/TJ text).
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  try {
    const rawLatin = buffer.toString('latin1');
    const extractedSegments: string[] = [];

    // 1. Scan all stream ... endstream blocks
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match: RegExpExecArray | null;
    let streamCount = 0;
    while ((match = streamRegex.exec(rawLatin)) !== null && streamCount < 500) {
      streamCount++;
      const streamBody = match[1];
      if (!streamBody || streamBody.length < 4) continue;

      const streamBuf = Buffer.from(streamBody, 'latin1');
      let decodedStream = '';
      try {
        decodedStream = zlib.inflateSync(streamBuf).toString('latin1');
      } catch {
        try {
          decodedStream = zlib.inflateRawSync(streamBuf).toString('latin1');
        } catch {
          decodedStream = streamBody;
        }
      }

      if (decodedStream.includes('Tj') || decodedStream.includes('TJ')) {
        const ops = extractPdfOperatorsFromText(decodedStream);
        if (ops.length > 0) {
          extractedSegments.push(ops.join(' '));
        }
      }
    }

    // 2. Also check direct uncompressed text operators outside streams
    if (extractedSegments.length === 0) {
      const directOps = extractPdfOperatorsFromText(rawLatin);
      if (directOps.length > 0) {
        extractedSegments.push(directOps.join(' '));
      }
    }

    const combined = extractedSegments
      .join('\n')
      .replace(/[^\x20-\x7E\n\r\t\u00C0-\u024F\u0400-\u04FF]/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return sanitizeExtractedText(combined);
  } catch {
    return '';
  }
}

/**
 * Detects garbled binary / Latin-1 compressed PDF stream garbage such as
 * "B Qèp Ny5b(È Iüéö6 ]Î Ä Ø..." so it NEVER leaks into book unit summaries or RAG chunks.
 */
export function isGarbledBinaryText(rawText: string): boolean {
  const text = String(rawText || '').trim();
  if (!text) return false;
  if (text.length < 12) return false;

  // High density of Latin-1 supplement characters (0xC0-0xFF) mixed with ASCII symbols
  // is the signature of FlateDecode/JBIG2/DCT binary bytes decoded as Latin-1.
  const latin1Extended = (text.match(/[\u00C0-\u00FF]/g) || []).length;
  const controlOrReplacement = (text.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g) || []).length;
  const weirdPunct = (text.match(/[\[\]{}\\^~`<>|@#$%*_=+]/g) || []).length;

  const nonWs = text.replace(/\s+/g, '');
  if (nonWs.length === 0) return false;

  if (controlOrReplacement / nonWs.length > 0.02) return true;
  if (latin1Extended >= 4 && latin1Extended / nonWs.length > 0.08) return true;
  if (weirdPunct >= 6 && weirdPunct / nonWs.length > 0.14) return true;

  // Check real readable word ratio: normal English/Uzbek/Russian text has real alphabetic words (>= 3 letters)
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length >= 6) {
    const cleanWords = tokens.filter((t) => {
      const stripped = t.replace(/^[("'«„\-–—]+|[.,!?;:)"'»“\-–—]+$/g, '');
      return /^[A-Za-z\u0400-\u04FF'‘’`-]{2,}$/.test(stripped);
    }).length;
    if (cleanWords / tokens.length < 0.35) return true;

    // Many single/double-character gibberish tokens like "B Qèp ]Î Ä Ø"
    const shortNoiseTokens = tokens.filter(
      (t) => t.length <= 2 && /[^A-Za-z0-9.,!?:;\-–—()]/.test(t)
    ).length;
    if (shortNoiseTokens >= 3 && shortNoiseTokens / tokens.length > 0.15) return true;
  }

  return false;
}

export function sanitizeExtractedText(rawText: string): string {
  const text = String(rawText || '')
    .replace(/\u0000/g, ' ')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '';
  if (isGarbledBinaryText(text)) return '';

  // Line-level scrubbing: drop individual garbled binary lines while keeping real text lines
  const lines = text.split('\n').filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return true;
    return !isGarbledBinaryText(trimmed);
  });
  const cleaned = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return isGarbledBinaryText(cleaned) ? '' : cleaned;
}

export function extractTextFromBuffer(
  buffer: Buffer,
  fileName = '',
  mimeType = ''
): string {
  const lowName = String(fileName || '').toLowerCase();
  const lowMime = String(mimeType || '').toLowerCase();

  if (
    lowName.endsWith('.txt') ||
    lowName.endsWith('.md') ||
    lowName.endsWith('.csv') ||
    lowMime.startsWith('text/')
  ) {
    return sanitizeExtractedText(buffer.toString('utf8').replace(/\r\n/g, '\n').trim());
  }

  if (
    lowName.endsWith('.docx') ||
    lowMime.includes('wordprocessingml.document')
  ) {
    return sanitizeExtractedText(extractTextFromDocxBuffer(buffer));
  }

  if (lowName.endsWith('.pdf') || lowMime.includes('pdf')) {
    return sanitizeExtractedText(extractTextFromPdfBuffer(buffer));
  }

  // Generic UTF-8 printable text fallback
  const utf8 = buffer.toString('utf8');
  const printableRatio =
    utf8.length > 0
      ? utf8.replace(/[^\x20-\x7E\n\r\t\u0400-\u04FF]/g, '').length / utf8.length
      : 0;
  return printableRatio > 0.72 ? sanitizeExtractedText(utf8.trim()) : '';
}

const UNIT_HEADING_REGEX =
  /^(?:unit|chapter|module|lesson|section|part|bo['’`]?lim|dars)\s*(\d{1,2})\b[:.\-\s]*(.*)$/i;

export function detectUnitsAndChunkText(
  rawText: string,
  bookTitle = "O'quv kitobi",
  fallbackUnitCount = 0
): { units: RagUnitMeta[]; chunks: RagChunk[] } {
  const normalized = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) {
    const targetUnits = Math.max(1, Math.min(24, Number(fallbackUnitCount) || 1));
    const emptyUnits: RagUnitMeta[] = [];
    const emptyChunks: RagChunk[] = [];
    for (let u = 1; u <= targetUnits; u++) {
      emptyUnits.push({
        unitNumber: u,
        label: `Unit ${u}`,
        title: `${bookTitle} — Unit ${u}`,
        startChunkIndex: u - 1,
        endChunkIndex: u - 1,
        pageStart: u,
        pageEnd: u,
        sampleExcerpt: `${bookTitle} kitobining ${u}-bo'limi.`,
      });
      emptyChunks.push({
        chunkIndex: u - 1,
        unitNumber: u,
        unitLabel: `Unit ${u}`,
        pageApprox: u,
        contentText: `${bookTitle} — Unit ${u}.`,
        keywords: tokenizeForSearch(`${bookTitle} unit ${u}`),
      });
    }
    return { units: emptyUnits, chunks: emptyChunks };
  }

  const lines = normalized.split('\n');
  const sections: Array<{ unitNumber: number; label: string; title: string; body: string }> = [];
  let currentUnitNumber = 1;
  let currentLabel = 'Unit 1';
  let currentTitle = bookTitle;
  let bufferLines: string[] = [];
  let detectedHeadingCount = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headingMatch = line.length <= 120 ? UNIT_HEADING_REGEX.exec(line) : null;
    if (headingMatch) {
      if (bufferLines.join('\n').trim().length > 20) {
        sections.push({
          unitNumber: currentUnitNumber,
          label: currentLabel,
          title: currentTitle,
          body: bufferLines.join('\n').trim(),
        });
      }
      detectedHeadingCount++;
      currentUnitNumber = Number(headingMatch[1]) || detectedHeadingCount;
      const suffix = String(headingMatch[2] || '').trim();
      currentLabel = `Unit ${currentUnitNumber}`;
      currentTitle = suffix ? `Unit ${currentUnitNumber}: ${suffix}` : `Unit ${currentUnitNumber}`;
      bufferLines = [line];
    } else {
      bufferLines.push(rawLine);
    }
  }

  if (bufferLines.join('\n').trim().length > 0) {
    sections.push({
      unitNumber: currentUnitNumber,
      label: currentLabel,
      title: currentTitle,
      body: bufferLines.join('\n').trim(),
    });
  }

  // If no explicit Unit/Chapter headings found and fallbackUnitCount > 1, evenly partition text
  const finalSections =
    detectedHeadingCount === 0 && sections.length === 1 && fallbackUnitCount > 1
      ? (() => {
          const full = sections[0].body;
          const parts = Math.max(1, Math.min(24, fallbackUnitCount));
          const sliceSize = Math.max(120, Math.ceil(full.length / parts));
          const partitioned: typeof sections = [];
          for (let i = 0; i < parts; i++) {
            const slice = full.slice(i * sliceSize, (i + 1) * sliceSize).trim();
            if (!slice) continue;
            partitioned.push({
              unitNumber: i + 1,
              label: `Unit ${i + 1}`,
              title: `${bookTitle} — Unit ${i + 1}`,
              body: slice,
            });
          }
          return partitioned.length > 0 ? partitioned : sections;
        })()
      : sections;

  const chunks: RagChunk[] = [];
  const units: RagUnitMeta[] = [];
  const CHUNK_SIZE = 900;
  const CHUNK_OVERLAP = 140;
  let runningChars = 0;

  for (const sec of finalSections) {
    const startChunkIndex = chunks.length;
    const pageStart = Math.max(1, Math.floor(runningChars / 1800) + 1);
    const body = sec.body;

    if (body.length <= CHUNK_SIZE) {
      chunks.push({
        chunkIndex: chunks.length,
        unitNumber: sec.unitNumber,
        unitLabel: sec.label,
        pageApprox: pageStart,
        contentText: body,
        keywords: Array.from(new Set(tokenizeForSearch(`${sec.title} ${body}`))).slice(0, 35),
      });
      runningChars += body.length;
    } else {
      let cursor = 0;
      while (cursor < body.length) {
        const end = Math.min(body.length, cursor + CHUNK_SIZE);
        let cut = end;
        if (end < body.length) {
          const lastBreak = Math.max(body.lastIndexOf('\n', end), body.lastIndexOf('. ', end));
          if (lastBreak > cursor + CHUNK_SIZE * 0.55) {
            cut = lastBreak + 1;
          }
        }
        const slice = body.slice(cursor, cut).trim();
        if (slice) {
          const approxPage = Math.max(1, Math.floor((runningChars + cursor) / 1800) + 1);
          chunks.push({
            chunkIndex: chunks.length,
            unitNumber: sec.unitNumber,
            unitLabel: sec.label,
            pageApprox: approxPage,
            contentText: slice,
            keywords: Array.from(new Set(tokenizeForSearch(`${sec.title} ${slice}`))).slice(0, 35),
          });
        }
        if (cut >= body.length) break;
        cursor = Math.max(cut - CHUNK_OVERLAP, cursor + 200);
      }
      runningChars += body.length;
    }

    const endChunkIndex = Math.max(startChunkIndex, chunks.length - 1);
    const pageEnd = Math.max(pageStart, Math.floor(runningChars / 1800) + 1);
    units.push({
      unitNumber: sec.unitNumber,
      label: sec.label,
      title: sec.title,
      startChunkIndex,
      endChunkIndex,
      pageStart,
      pageEnd,
      sampleExcerpt: body.slice(0, 180).replace(/\s+/g, ' ').trim(),
    });
  }

  return { units, chunks };
}

/**
 * BM25-style lexical RAG retriever with explicit unit-number & keyword boosting.
 */
export function retrieveTopRagChunks(
  chunks: RagChunk[],
  query: string,
  topK = 5,
  targetUnitNumber?: number
): RagRetrievedChunk[] {
  if (!Array.isArray(chunks) || chunks.length === 0) return [];

  const qTokens = tokenizeForSearch(query);
  const explicitUnitMatch = /\b(?:unit|chapter|module|lesson|bo['’`]?lim|dars)\s*(\d{1,2})\b/i.exec(
    String(query || '')
  );
  const requestedUnit = targetUnitNumber || (explicitUnitMatch ? Number(explicitUnitMatch[1]) : 0);

  // Document frequencies for IDF weighting
  const df = new Map<string, number>();
  const chunkTokensList = chunks.map((ch) => {
    const toks = tokenizeForSearch(`${ch.unitLabel} ${ch.contentText}`);
    const unique = new Set(toks);
    unique.forEach((t) => df.set(t, (df.get(t) || 0) + 1));
    return toks;
  });

  const N = chunks.length;
  const avgLen =
    chunkTokensList.reduce((acc, arr) => acc + arr.length, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  const scored: RagRetrievedChunk[] = chunks.map((ch, idx) => {
    const docTokens = chunkTokensList[idx];
    const docLen = Math.max(1, docTokens.length);
    const tf = new Map<string, number>();
    docTokens.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));

    let score = 0;
    for (const qt of qTokens) {
      const freq = tf.get(qt) || 0;
      if (freq > 0) {
        const docFreq = df.get(qt) || 1;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (docLen / avgLen))));
      } else {
        // Soft prefix match for Uzbek suffixes (e.g. "grammatikasi" matching "grammatika")
        for (const [dt, dfreq] of tf.entries()) {
          if (qt.length >= 4 && dt.length >= 4 && (dt.startsWith(qt.slice(0, 5)) || qt.startsWith(dt.slice(0, 5)))) {
            score += 0.35 * Math.min(2, dfreq);
            break;
          }
        }
      }
    }

    if (requestedUnit > 0 && ch.unitNumber === requestedUnit) {
      score += 6.5;
    }

    return {
      ...ch,
      score: Number(score.toFixed(4)),
      citation: `${ch.unitLabel} · ${ch.pageApprox}-sahifa`,
    };
  });

  scored.sort((a, bItem) => bItem.score - a.score || a.chunkIndex - bItem.chunkIndex);

  const positive = scored.filter((s) => s.score > 0);
  if (positive.length > 0) {
    return positive.slice(0, topK);
  }
  // If query is broad (e.g. "umumiy test tuz"), spread across units evenly
  const step = Math.max(1, Math.floor(chunks.length / Math.max(1, topK)));
  const spread: RagRetrievedChunk[] = [];
  for (let i = 0; i < chunks.length && spread.length < topK; i += step) {
    const ch = chunks[i];
    spread.push({
      ...ch,
      score: 0.1,
      citation: `${ch.unitLabel} · ${ch.pageApprox}-sahifa`,
    });
  }
  return spread;
}

/**
 * Strictly filter textbook chunks by exact page range (e.g., 14-18 bet) with safe bounds normalization.
 */
export function filterChunksByPageRange<T extends { page_number?: number; pageApprox?: number }>(
  chunks: T[],
  pageStart?: number | null,
  pageEnd?: number | null
): T[] {
  if (!Array.isArray(chunks) || chunks.length === 0) return [];
  const start = pageStart != null && Number.isFinite(Number(pageStart)) ? Math.max(1, Math.floor(Number(pageStart))) : null;
  const end = pageEnd != null && Number.isFinite(Number(pageEnd)) ? Math.max(1, Math.floor(Number(pageEnd))) : null;
  if (start === null && end === null) return chunks;
  const lo = start !== null && end !== null ? Math.min(start, end) : start ?? 1;
  const hi = start !== null && end !== null ? Math.max(start, end) : end ?? Number.MAX_SAFE_INTEGER;
  return chunks.filter((c) => {
    const p = Number(c.page_number ?? c.pageApprox ?? 1);
    return p >= lo && p <= hi;
  });
}

/**
 * Extract meaningful English vocabulary words from textbook chunks for Dictation / Speaking studios.
 */
export function extractKeyVocabularyFromChunks(
  chunks: Array<{ content?: string; contentText?: string; page_number?: number; pageApprox?: number }>,
  limit = 10
): Array<{ word: string; source_page: number }> {
  const counts = new Map<string, { count: number; page: number }>();
  for (const ch of chunks) {
    const text = String(ch.content ?? ch.contentText ?? '');
    const page = Number(ch.page_number ?? ch.pageApprox ?? 1);
    const matches = text.match(/\b[A-Za-z]{5,18}\b/g) || [];
    for (const raw of matches) {
      const low = raw.toLowerCase();
      if (STOP_WORDS.has(low) || /^(unit|page|exercise|lesson|answer|example|grammar|vocabulary)$/.test(low)) {
        continue;
      }
      const prev = counts.get(low);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(low, { count: 1, page });
      }
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1].count - a[1].count || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word, meta]) => ({ word, source_page: meta.page }));
}

const UZ_WEEKDAY_NAMES = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

function getScheduleWeekdaySet(scheduleDays: string): number[] {
  const low = String(scheduleDays || '').toLowerCase();
  if (low.includes('se') || low.includes('pay') || low.includes('shan') || low.includes('juft') || low.includes('tue')) {
    return [2, 4, 6]; // Tue, Thu, Sat
  }
  if (low.includes('har kun') || low.includes('daily')) {
    return [1, 2, 3, 4, 5, 6];
  }
  return [1, 3, 5]; // Mon, Wed, Fri (Du-Cho-Ju)
}

/**
 * Deterministic unit-to-lesson pacing engine: splits any book's units across N lessons (e.g. 12 lessons/month or 3/week).
 */
export function buildBookPacingSchedule(params: {
  bookTitle: string;
  units: RagUnitMeta[];
  unitsCountOverride?: number;
  totalLessons: number;
  scheduleDays?: string;
  startDateIso?: string;
}): PacingLessonItem[] {
  const totalLessons = Math.max(1, Math.min(48, Math.round(Number(params.totalLessons) || 12)));
  const detectedUnits = Array.isArray(params.units) ? params.units : [];
  const totalUnits = Math.max(
    1,
    Math.min(48, Number(params.unitsCountOverride) || detectedUnits.length || totalLessons)
  );

  const unitList: Array<{ unitNumber: number; title: string; sample: string }> = [];
  for (let u = 1; u <= totalUnits; u++) {
    const found = detectedUnits.find((item) => item.unitNumber === u) || detectedUnits[u - 1];
    unitList.push({
      unitNumber: u,
      title: found?.title || `Unit ${u}`,
      sample: found?.sampleExcerpt || '',
    });
  }

  const allowedWeekdays = getScheduleWeekdaySet(params.scheduleDays || 'Du-Cho-Ju');
  const startBase = params.startDateIso ? new Date(`${params.startDateIso}T09:00:00Z`) : new Date();
  const cursorDate = Number.isNaN(startBase.getTime()) ? new Date() : startBase;

  const lessonDates: Array<{ dateIso: string; weekdayUz: string }> = [];
  for (let safety = 0; safety < 240 && lessonDates.length < totalLessons; safety++) {
    const d = new Date(cursorDate.getTime() + safety * 86400000);
    const wd = d.getUTCDay();
    if (allowedWeekdays.includes(wd)) {
      lessonDates.push({
        dateIso: d.toISOString().slice(0, 10),
        weekdayUz: UZ_WEEKDAY_NAMES[wd],
      });
    }
  }

  const lessons: PacingLessonItem[] = [];
  for (let i = 0; i < totalLessons; i++) {
    const startUnitIdx = Math.floor((i * totalUnits) / totalLessons);
    const endUnitIdx = Math.max(
      startUnitIdx,
      Math.min(totalUnits - 1, Math.floor(((i + 1) * totalUnits) / totalLessons) - 1)
    );
    const uStart = unitList[startUnitIdx];
    const uEnd = unitList[endUnitIdx];

    const isSameUnit = uStart.unitNumber === uEnd.unitNumber;
    const subPartNumber =
      totalLessons > totalUnits
        ? i - Math.floor(((uStart.unitNumber - 1) * totalLessons) / totalUnits) + 1
        : 0;
    const unitRange = isSameUnit
      ? subPartNumber > 0
        ? `Unit ${uStart.unitNumber} (${subPartNumber}-qism)`
        : `Unit ${uStart.unitNumber}`
      : `Unit ${uStart.unitNumber} – Unit ${uEnd.unitNumber}`;

    const topicTitle = isSameUnit
      ? uStart.title
      : `${uStart.title} va ${uEnd.title}`;

    const dt = lessonDates[i] || { dateIso: new Date().toISOString().slice(0, 10), weekdayUz: 'Dushanba' };
    lessons.push({
      lessonNumber: i + 1,
      dateIso: dt.dateIso,
      weekdayUz: dt.weekdayUz,
      unitRange,
      topicTitle,
      lessonFocus: uStart.sample
        ? `Asosiy tushuncha va matn tahlili: ${uStart.sample.slice(0, 110)}`
        : `${params.bookTitle} (${unitRange}) bo'yicha grammatika, lug'at va amaliy nutq.`,
      engagingActivity:
        i % 3 === 0
          ? 'Juftlikda dialog va rolli o‘yin (Speaking Pair-Work)'
          : i % 3 === 1
          ? 'Vaqtga qarshi lug‘at va IELTS Reading mini-challenge'
          : 'Guruhlararo debat va xatolarni birga tuzatish (Peer Review)',
      homeworkTask: `${unitRange} bo'yicha 10 ta asosiy so'zni kontekstda gap tuzib yozish va mashqlarni darsdan oldin topshirish.`,
      completed: false,
    });
  }

  return lessons;
}

/**
 * Deterministic evidence-based homework analyzer so vocabulary mastery % and missed words
 * are ALWAYS mathematically grounded in the student's actual submitted work (never guessed).
 */
export function computeHomeworkEvidenceMetrics(params: {
  submissionText: string;
  vocabAnswers?: string;
  targetVocab: string[];
}): HomeworkEvidenceMetrics {
  const combinedRaw = `${params.submissionText || ''}\n${params.vocabAnswers || ''}`.trim();
  const normalizedLow = combinedRaw.toLowerCase();
  const words = combinedRaw
    .replace(/[^a-zA-Z0-9\u0400-\u04FF'’-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const sentences = combinedRaw
    .split(/[.!?;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const cleanTargets = Array.from(
    new Set(
      (Array.isArray(params.targetVocab) ? params.targetVocab : [])
        .map((w) => String(w || '').trim())
        .filter((w) => w.length >= 2)
    )
  );

  const matchedWords: string[] = [];
  const missedWords: string[] = [];
  const evidenceQuotes: string[] = [];

  for (const target of cleanTargets) {
    const lowTarget = target.toLowerCase();
    const stem = lowTarget.length >= 5 ? lowTarget.slice(0, lowTarget.length - 1) : lowTarget;
    const escaped = lowTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactHit = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\b`, 'i').test(normalizedLow);
    const stemHit =
      stem.length >= 5 && new RegExp(`\\b${escapedStem}[a-z]{0,4}\\b`, 'i').test(normalizedLow);

    if (exactHit || stemHit) {
      matchedWords.push(target);
      const quote = sentences.find((s) => s.toLowerCase().includes(lowTarget) || s.toLowerCase().includes(stem));
      if (quote && evidenceQuotes.length < 4) {
        evidenceQuotes.push(quote.slice(0, 140));
      }
    } else {
      missedWords.push(target);
    }
  }

  const totalTargetWords = cleanTargets.length;
  const vocabMasteryPct =
    totalTargetWords > 0
      ? Math.round((matchedWords.length / totalTargetWords) * 100)
      : words.length >= 25
      ? 75
      : words.length >= 10
      ? 50
      : words.length > 0
      ? 25
      : 0;

  // Detect real English learner grammar signals in submitted text
  const grammarSignals: string[] = [];
  if (/\b(?:he|she|it)\s+(?:have|don't|go|do|make|take)\b/i.test(combinedRaw)) {
    grammarSignals.push("3-shaxs birlikda fe'l moslashuvi (he/she/it + does/has/-s)");
  }
  if (/\b(?:i|we|they|you)\s+(?:is|was|has)\b/i.test(combinedRaw)) {
    grammarSignals.push("Ega va 'to be / have' fe'li moslashuvi");
  }
  if (/\b(?:a)\s+[aeiou][a-z]{2,}\b/i.test(combinedRaw)) {
    grammarSignals.push("Noaniq artikl (a / an) ishlatishda xatolik");
  }
  if (/\b(?:more\s+[a-z]+er|most\s+[a-z]+est)\b/i.test(combinedRaw)) {
    grammarSignals.push("Sifat darajalarida ikkilangan qiyosiy shakl (more + -er)");
  }
  if (words.length < 15) {
    grammarSignals.push("Yozma javob hajmi juda qisqa, to'liq gaplar yetarli emas");
  }

  return {
    vocabMasteryPct,
    totalTargetWords,
    matchedWords,
    missedWords,
    wordCount: words.length,
    sentenceCount: sentences.length,
    evidenceQuotes,
    grammarSignals,
  };
}

// ============================================================================
// 8. 7-TYPE CLASSROOM EXERCISE VALIDATOR, STUB BLOCKER & GROUNDED FALLBACK
// ============================================================================

export type ClassroomExerciseType =
  | 'mcq'
  | 'fill_blank'
  | 'word_bank'
  | 'matching'
  | 'sentence_reorder'
  | 'error_correction'
  | 'vocab_audio';

export const ALL_CLASSROOM_EXERCISE_TYPES: ClassroomExerciseType[] = [
  'mcq',
  'fill_blank',
  'word_bank',
  'matching',
  'sentence_reorder',
  'error_correction',
  'vocab_audio',
];

export interface MatchingPair {
  left: string;
  right: string;
}

export interface ValidatedExerciseQuestion {
  id: string;
  type: ClassroomExerciseType;
  prompt: string;
  options: string[];
  word_bank?: string[];
  pairs?: MatchingPair[];
  tokens?: string[];
  erroneous_sentence?: string;
  error_segment?: string;
  target_word?: string;
  phonetic?: string;
  audio_text?: string;
  correct_answer: string;
  explanation_uz: string;
  source_page: number;
}

export const BANNED_STUB_PATTERNS: RegExp[] = [
  /contextually accurate form/i,
  /incorrect tense form/i,
  /unrelated lexical choice/i,
  /incomplete phrase/i,
  /\[object\s+object\]/i,
  /lorem ipsum/i,
  /\bsample question\b/i,
  /\bplaceholder\b/i,
  /choose the option that best fits the context of/i,
  /evaluate whether the main concept in/i,
  /^\s*option\s+[a-d]\s*$/i,
  /^\s*answer\s+[a-d]\s*$/i,
];

export function stripLeadingChoicePrefix(text: unknown): string {
  let clean = String(text ?? '').trim();
  // Strip repeated A) A) / B. / 1) prefixes cleanly
  for (let i = 0; i < 3; i++) {
    const next = clean.replace(/^(?:[A-Da-d]|[1-9])[\)\.\:]\s+/, '').trim();
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

export function normalizeExerciseType(raw: unknown): ClassroomExerciseType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'mcq' || s === 'multiple_choice' || s === 'abcd' || s === 'tfng') return 'mcq';
  if (s === 'fill_blank' || s === 'gap_fill' || s === 'cloze' || s === 'fill_in_blank') return 'fill_blank';
  if (s === 'word_bank' || s === 'wordbank' || s === 'bank') return 'word_bank';
  if (s === 'matching' || s === 'matching_headings' || s === 'match') return 'matching';
  if (s === 'sentence_reorder' || s === 'reorder' || s === 'word_order' || s === 'sentence_transformation') {
    return 'sentence_reorder';
  }
  if (s === 'error_correction' || s === 'fix_error' || s === 'grammar_fix') return 'error_correction';
  if (s === 'vocab_audio' || s === 'dictation' || s === 'vocab' || s === 'audio') return 'vocab_audio';
  return 'mcq';
}

export function normalizeAllowedExerciseTypes(raw: unknown): ClassroomExerciseType[] {
  if (!Array.isArray(raw) || raw.length === 0) return ALL_CLASSROOM_EXERCISE_TYPES;
  const set = new Set<ClassroomExerciseType>();
  for (const item of raw) {
    set.add(normalizeExerciseType(item));
  }
  return set.size > 0 ? Array.from(set) : ALL_CLASSROOM_EXERCISE_TYPES;
}

export function containsBannedStubText(value: unknown): boolean {
  const str = String(value ?? '').trim();
  if (!str) return false;
  return BANNED_STUB_PATTERNS.some((re) => re.test(str));
}

export function isStubOrCorruptQuestion(q: Partial<ValidatedExerciseQuestion> | null | undefined): boolean {
  if (!q || typeof q !== 'object') return true;
  const prompt = String(q.prompt || '').trim();
  const answer = String(q.correct_answer || '').trim();
  const explanation = String(q.explanation_uz || '').trim();

  if (prompt.length < 10 || answer.length < 1) return true;
  if (containsBannedStubText(prompt) || containsBannedStubText(answer) || containsBannedStubText(explanation)) {
    return true;
  }

  const options = Array.isArray(q.options) ? q.options : [];
  if (options.some((o) => containsBannedStubText(o) || /\b[A-D]\)\s*[A-D]\)/i.test(String(o)))) {
    return true;
  }

  const type = normalizeExerciseType(q.type);
  if (type === 'mcq') {
    const uniqueOpts = new Set(options.map((o) => stripLeadingChoicePrefix(o).toLowerCase()).filter(Boolean));
    if (uniqueOpts.size < 3) return true;
  } else if (type === 'matching') {
    const validPairs = (q.pairs || []).filter(
      (p) =>
        p &&
        String(p.left || '').trim().length >= 2 &&
        String(p.right || '').trim().length >= 2 &&
        !containsBannedStubText(p.left) &&
        !containsBannedStubText(p.right)
    );
    if (validPairs.length < 3) return true;
  } else if (type === 'word_bank') {
    const bank = (q.word_bank || []).map((w) => String(w || '').trim()).filter(Boolean);
    if (bank.length < 3) return true;
  } else if (type === 'sentence_reorder') {
    const tokens = (q.tokens || []).map((t) => String(t || '').trim()).filter(Boolean);
    if (tokens.length < 4) return true;
  } else if (type === 'error_correction') {
    const errSent = String(q.erroneous_sentence || '').trim();
    if (errSent && errSent.toLowerCase() === answer.toLowerCase()) return true;
  }

  return false;
}

export function sanitizeAndValidateQuestions(
  rawQuestions: unknown,
  opts?: {
    allowedTypes?: ClassroomExerciseType[];
    defaultPage?: number;
    pageStart?: number;
    pageEnd?: number;
  }
): ValidatedExerciseQuestion[] {
  if (!Array.isArray(rawQuestions)) return [];
  const allowedSet = new Set(
    opts?.allowedTypes && opts.allowedTypes.length > 0 ? opts.allowedTypes : ALL_CLASSROOM_EXERCISE_TYPES
  );
  const fallbackPage = Math.max(1, Number(opts?.defaultPage) || Number(opts?.pageStart) || 1);
  const minPage = opts?.pageStart && opts.pageStart > 0 ? opts.pageStart : 1;
  const maxPage = opts?.pageEnd && opts.pageEnd >= minPage ? opts.pageEnd : 99999;

  const out: ValidatedExerciseQuestion[] = [];
  const seenPrompts = new Set<string>();

  for (let i = 0; i < rawQuestions.length; i++) {
    const raw = rawQuestions[i] as any;
    if (!raw || typeof raw !== 'object') continue;

    const type = normalizeExerciseType(raw.type);
    if (!allowedSet.has(type)) continue;

    const prompt = String(raw.prompt ?? raw.question ?? '').trim();
    let correctAnswer = stripLeadingChoicePrefix(raw.correct_answer ?? raw.answer ?? '');
    const explanationUz =
      String(raw.explanation_uz ?? raw.explanation ?? '').trim() ||
      "Tanlangan betdagi qoida va matn mazmuniga asoslangan to'g'ri javob.";

    let sourcePage = Number(raw.source_page ?? raw.page ?? fallbackPage);
    if (!Number.isFinite(sourcePage) || sourcePage < 1) sourcePage = fallbackPage;
    if (sourcePage < minPage || sourcePage > maxPage) sourcePage = fallbackPage;

    // Clean options without duplicate A) A) prefixes and without [object Object]
    const rawOptions: string[] = Array.isArray(raw.options)
      ? raw.options
          .map((item: any) => {
            if (typeof item === 'string') return stripLeadingChoicePrefix(item);
            if (item && typeof item === 'object') {
              return stripLeadingChoicePrefix(item.text ?? item.label ?? item.value ?? '');
            }
            return '';
          })
          .filter((s: string) => s.length > 0 && !containsBannedStubText(s))
      : [];

    const dedupOptions: string[] = [];
    const optSeen = new Set<string>();
    for (const o of rawOptions) {
      const k = o.toLowerCase();
      if (!optSeen.has(k)) {
        optSeen.add(k);
        dedupOptions.push(o);
      }
    }

    // Resolve letter-only correct_answer ("A", "B", "C", "D") to exact option text for MCQ
    if (type === 'mcq' && dedupOptions.length >= 3) {
      const letterMatch = correctAnswer.match(/^([A-D])$/i);
      if (letterMatch) {
        const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (dedupOptions[idx]) correctAnswer = dedupOptions[idx];
      } else if (
        correctAnswer &&
        !dedupOptions.some((o) => o.toLowerCase() === correctAnswer.toLowerCase())
      ) {
        // Check partial match, otherwise match first non-empty option if needed
        const partial = dedupOptions.find(
          (o) =>
            o.toLowerCase().includes(correctAnswer.toLowerCase()) ||
            correctAnswer.toLowerCase().includes(o.toLowerCase())
        );
        if (partial) correctAnswer = partial;
      }
    }

    // Parse matching pairs cleanly
    const pairs: MatchingPair[] = Array.isArray(raw.pairs)
      ? raw.pairs
          .map((p: any) => ({
            left: String(p?.left ?? p?.term ?? p?.item ?? '').trim(),
            right: String(p?.right ?? p?.match ?? p?.definition ?? '').trim(),
          }))
          .filter((p: MatchingPair) => p.left.length >= 2 && p.right.length >= 2)
      : [];

    if (type === 'matching' && pairs.length >= 3 && !correctAnswer) {
      correctAnswer = pairs.map((p, idx) => `${idx + 1}) ${p.left} -> ${p.right}`).join('; ');
    }

    // Parse word_bank cleanly
    let wordBank: string[] | undefined = Array.isArray(raw.word_bank)
      ? Array.from(
          new Set(
            raw.word_bank
              .map((w: any) => String(w ?? '').trim())
              .filter((w: string) => w.length > 0 && !containsBannedStubText(w))
          )
        )
      : undefined;
    if (type === 'word_bank') {
      if ((!wordBank || wordBank.length < 3) && dedupOptions.length >= 3) {
        wordBank = dedupOptions.slice(0, 6);
      }
      if (wordBank && correctAnswer && !wordBank.some((w) => w.toLowerCase() === correctAnswer.toLowerCase())) {
        wordBank = [correctAnswer, ...wordBank].slice(0, 6);
      }
    }

    // Parse sentence_reorder tokens cleanly
    const tokens: string[] | undefined = Array.isArray(raw.tokens)
      ? raw.tokens.map((t: any) => String(t ?? '').trim()).filter(Boolean)
      : type === 'sentence_reorder' && correctAnswer.split(/\s+/).length >= 4
        ? correctAnswer
            .replace(/[.?!]+$/, '')
            .split(/\s+/)
            .slice()
            .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
        : undefined;

    const erroneousSentence = raw.erroneous_sentence
      ? String(raw.erroneous_sentence).trim()
      : undefined;
    const errorSegment = raw.error_segment ? String(raw.error_segment).trim() : undefined;
    const targetWord = raw.target_word
      ? String(raw.target_word).trim()
      : type === 'vocab_audio'
        ? correctAnswer.split(/\s+/)[0]
        : undefined;
    const phonetic = raw.phonetic ? String(raw.phonetic).trim() : undefined;
    const audioText = raw.audio_text
      ? String(raw.audio_text).trim()
      : type === 'vocab_audio'
        ? correctAnswer
        : undefined;

    const candidate: ValidatedExerciseQuestion = {
      id: String(raw.id || `q_${out.length + 1}`),
      type,
      prompt,
      options: type === 'mcq' ? dedupOptions.slice(0, 4) : [],
      ...(wordBank && wordBank.length >= 3 ? { word_bank: wordBank } : {}),
      ...(pairs.length >= 3 ? { pairs: pairs.slice(0, 6) } : {}),
      ...(tokens && tokens.length >= 4 ? { tokens } : {}),
      ...(erroneousSentence ? { erroneous_sentence: erroneousSentence } : {}),
      ...(errorSegment ? { error_segment: errorSegment } : {}),
      ...(targetWord ? { target_word: targetWord } : {}),
      ...(phonetic ? { phonetic } : {}),
      ...(audioText ? { audio_text: audioText } : {}),
      correct_answer: correctAnswer,
      explanation_uz: explanationUz,
      source_page: Math.floor(sourcePage),
    };

    if (isStubOrCorruptQuestion(candidate)) continue;
    const promptKey = candidate.prompt.toLowerCase().slice(0, 120);
    if (seenPrompts.has(promptKey)) continue;
    seenPrompts.add(promptKey);
    out.push({ ...candidate, id: `q_${out.length + 1}` });
  }

  return out;
}

/**
 * Deterministic, real-text grounded exercise builder used ONLY when external AI endpoints
 * are completely unreachable. Derives genuine exercises strictly from actual sentences and
 * vocabulary found in the book's selected pages — NEVER fake "Contextually accurate form" stubs!
 */
export function buildGroundedExercisesFromPassages(params: {
  chunks: Array<{ content: string; page_number?: number }>;
  bookTitle: string;
  allowedTypes: ClassroomExerciseType[];
  count: number;
  pageStart?: number;
  pageEnd?: number;
}): ValidatedExerciseQuestion[] {
  const allowed =
    params.allowedTypes.length > 0 ? params.allowedTypes : ALL_CLASSROOM_EXERCISE_TYPES;
  const fallbackPage = Math.max(1, Number(params.pageStart) || Number(params.chunks[0]?.page_number) || 1);

  const sentenceEntries: Array<{ text: string; page: number }> = [];
  for (const ch of params.chunks) {
    const pNum = Math.max(1, Number(ch.page_number) || fallbackPage);
    const sents = String(ch.content || '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 35 && s.length <= 190 && /[A-Za-z]{4,}/.test(s));
    for (const s of sents) {
      sentenceEntries.push({ text: s, page: pNum });
    }
  }

  const vocabPool = extractKeyVocabularyFromChunks(
    params.chunks.map((c) => ({ content: c.content, page_number: c.page_number || fallbackPage })),
    24
  );
  const words = vocabPool.map((v) => v.word).filter((w) => w.length >= 4);

  const generated: ValidatedExerciseQuestion[] = [];
  const targetCount = Math.max(4, Math.min(12, params.count || 6));

  for (let i = 0; i < sentenceEntries.length && generated.length < targetCount; i++) {
    const entry = sentenceEntries[i];
    const desiredType = allowed[generated.length % allowed.length];
    const tokensInSentence = entry.text.match(/[A-Za-z][A-Za-z'-]{3,}/g) || [];
    const contentWord =
      tokensInSentence.find(
        (w) =>
          w.length >= 5 &&
          !/^(there|their|about|which|would|could|should|these|those|where|while|after|before|between)$/i.test(w)
      ) || tokensInSentence[0];

    if (!contentWord) continue;
    const blanked = entry.text.replace(new RegExp(`\\b${contentWord}\\b`), '___');
    if (blanked === entry.text) continue;

    const distractors = words
      .filter((w) => w.toLowerCase() !== contentWord.toLowerCase())
      .slice(0, 12);
    const pickedDistractors: string[] = [];
    for (let d = 0; d < distractors.length && pickedDistractors.length < 3; d++) {
      const candidate = distractors[(i * 3 + d) % distractors.length];
      if (!pickedDistractors.includes(candidate)) pickedDistractors.push(candidate);
    }

    if (desiredType === 'mcq' && pickedDistractors.length >= 3) {
      const opts = [contentWord, ...pickedDistractors].sort((a, b) => a.localeCompare(b));
      generated.push({
        id: `q_${generated.length + 1}`,
        type: 'mcq',
        prompt: `Complete the sentence from ${params.bookTitle} (${entry.page}-bet): "${blanked}"`,
        options: opts,
        correct_answer: contentWord,
        explanation_uz: `Kitobning ${entry.page}-betidagi matn mazmuniga ko'ra bo'sh joyga "${contentWord}" so'zi to'g'ri keladi.`,
        source_page: entry.page,
      });
    } else if (desiredType === 'word_bank' && pickedDistractors.length >= 3) {
      const bank = [contentWord, ...pickedDistractors].sort((a, b) => a.localeCompare(b));
      generated.push({
        id: `q_${generated.length + 1}`,
        type: 'word_bank',
        prompt: `Choose the right word from the bank to complete: "${blanked}"`,
        options: [],
        word_bank: bank,
        correct_answer: contentWord,
        explanation_uz: `So'z bankidan kontekstga aniq mos tushadigan so'z: "${contentWord}" (${entry.page}-bet).`,
        source_page: entry.page,
      });
    } else if (desiredType === 'sentence_reorder') {
      const cleanWords = entry.text
        .replace(/[.?!]+$/, '')
        .split(/\s+/)
        .filter(Boolean);
      if (cleanWords.length >= 5 && cleanWords.length <= 14) {
        const shuffled = cleanWords.slice().sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
        generated.push({
          id: `q_${generated.length + 1}`,
          type: 'sentence_reorder',
          prompt: `Put the words in the correct order to rebuild the sentence (${entry.page}-bet):`,
          options: [],
          tokens: shuffled,
          correct_answer: entry.text,
          explanation_uz: `Ingliz tilida ega-kesim-to'ldiruvchi tartibiga ko'ra to'g'ri gap: "${entry.text}".`,
          source_page: entry.page,
        });
      }
    } else if (desiredType === 'vocab_audio') {
      generated.push({
        id: `q_${generated.length + 1}`,
        type: 'vocab_audio',
        prompt: `Listen carefully and write the key term from ${entry.page}-bet used in: "${blanked}"`,
        options: [],
        target_word: contentWord,
        audio_text: entry.text,
        correct_answer: contentWord,
        explanation_uz: `Diktant va talaffuz uchun ${entry.page}-betdagi asosiy tayanch so'z: "${contentWord}".`,
        source_page: entry.page,
      });
    } else {
      generated.push({
        id: `q_${generated.length + 1}`,
        type: 'fill_blank',
        prompt: `Fill in the missing word from ${entry.page}-bet: "${blanked}"`,
        options: [],
        correct_answer: contentWord,
        explanation_uz: `${entry.page}-betdagi asl gap mazmuniga ko'ra "${contentWord}" so'zi yoziladi.`,
        source_page: entry.page,
      });
    }
  }

  return sanitizeAndValidateQuestions(generated, {
    allowedTypes: allowed,
    defaultPage: fallbackPage,
    pageStart: params.pageStart,
    pageEnd: params.pageEnd,
  });
}

