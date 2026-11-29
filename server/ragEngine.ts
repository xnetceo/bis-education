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

    return combined;
  } catch {
    return '';
  }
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
    return buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  }

  if (
    lowName.endsWith('.docx') ||
    lowMime.includes('wordprocessingml.document')
  ) {
    return extractTextFromDocxBuffer(buffer);
  }

  if (lowName.endsWith('.pdf') || lowMime.includes('pdf')) {
    return extractTextFromPdfBuffer(buffer);
  }

  // Generic UTF-8 printable text fallback
  const utf8 = buffer.toString('utf8');
  const printableRatio =
    utf8.length > 0
      ? utf8.replace(/[^\x20-\x7E\n\r\t\u0400-\u04FF]/g, '').length / utf8.length
      : 0;
  return printableRatio > 0.72 ? utf8.trim() : '';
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
