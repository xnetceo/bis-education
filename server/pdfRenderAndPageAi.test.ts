import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  buildR2PageCacheKey,
  clampRenderDpi,
  parseEnhanceFlag,
  parseHttpByteRange,
  registerPdfRenderRoutes,
  renderLocalPdfPage,
  resolveSafePdfJsAssetPath,
  sanitizeBookIdSegment,
  setServerPdfRenderCapabilityForTest,
} from './pdfRenderService.ts';
import {
  MAX_PERSISTENT_PDF_CACHE_BYTES,
  readRamCachedPdfBytes,
  selectLruEntriesToEvict,
  writeRamCachedPdfBytes,
} from '../src/services/pdfSessionCache.ts';
import {
  normalizeBookPageMode,
  normalizeDifficultyTier,
  registerBookPageAiRoutes,
  resolveNonGeminiProviderChain,
} from './bookPageAiRoutes.ts';

/**
 * Generates a minimal valid multi-page PDF document with readable ASCII text
 * on every page (page 6 holds Round-Up plural noun examples for realistic testing).
 */
function buildSampleMultiPagePdf(pageTexts: string[]): Buffer {
  const objects: string[] = [];
  const pageCount = pageTexts.length;
  // Obj 1: Catalog, Obj 2: Pages, Obj 3: Helvetica font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjNums: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjNums.push(4 + i * 2);
  }
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  );

  for (let i = 0; i < pageCount; i++) {
    const pageObjNum = 4 + i * 2;
    const contentObjNum = pageObjNum + 1;
    const safeText = pageTexts[i].replace(/[()\\]/g, ' ');
    const stream = `BT\n/F1 14 Tf\n50 720 Td\n(${safeText}) Tj\nET\n`;
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test('PDF HD render helpers clamp DPI, parse enhance flag, and build R2 book-pages-cache keys', () => {
  assert.equal(clampRenderDpi(undefined), 200);
  assert.equal(clampRenderDpi(80), 120);
  assert.equal(clampRenderDpi(400), 260);
  assert.equal(clampRenderDpi(220), 220);

  assert.equal(parseEnhanceFlag('1'), true);
  assert.equal(parseEnhanceFlag('true'), true);
  assert.equal(parseEnhanceFlag('0'), false);
  assert.equal(parseEnhanceFlag(undefined), false);

  assert.equal(sanitizeBookIdSegment('../book_123!'), 'book_123');
  assert.equal(
    buildR2PageCacheKey({ bookId: 'roundup-2', pageNum: 6, dpi: 200, enhance: false, ext: 'webp' }),
    'book-pages-cache/roundup-2/p6.webp'
  );
  assert.equal(
    buildR2PageCacheKey({ bookId: 'roundup-2', pageNum: 6, dpi: 220, enhance: true, ext: 'png' }),
    'book-pages-cache/roundup-2/p6_d220_enh.png'
  );
});

test('pdfjs-dist WASM (jbig2/openjpeg/qcms), cmaps, and standard_fonts resolve safely and block traversal', () => {
  const jbig2 = resolveSafePdfJsAssetPath('wasm', 'jbig2.wasm');
  const openjpeg = resolveSafePdfJsAssetPath('wasm', 'openjpeg.wasm');
  const qcms = resolveSafePdfJsAssetPath('wasm', 'qcms_bg.wasm');
  const cmap = resolveSafePdfJsAssetPath('cmaps', 'Adobe-GB1-0.bcmap');
  const font = resolveSafePdfJsAssetPath('standard_fonts', 'LiberationSans-Regular.ttf');

  assert.equal(jbig2.valid, true);
  assert.ok(jbig2.fullPath && fs.existsSync(jbig2.fullPath), 'jbig2.wasm must exist');
  assert.equal(jbig2.contentType, 'application/wasm');

  assert.equal(openjpeg.valid, true);
  assert.ok(openjpeg.fullPath && fs.existsSync(openjpeg.fullPath), 'openjpeg.wasm must exist');
  assert.equal(qcms.valid, true);
  assert.ok(qcms.fullPath && fs.existsSync(qcms.fullPath), 'qcms_bg.wasm must exist');
  assert.equal(cmap.valid, true);
  assert.ok(cmap.fullPath && fs.existsSync(cmap.fullPath), 'cmaps asset must exist');
  assert.equal(font.valid, true);
  assert.ok(font.fullPath && fs.existsSync(font.fullPath), 'standard_fonts asset must exist');

  assert.equal(resolveSafePdfJsAssetPath('wasm', '../package.json').valid, false);
  assert.equal(resolveSafePdfJsAssetPath('..', 'package.json').valid, false);
  assert.equal(resolveSafePdfJsAssetPath('build', 'pdf.mjs').valid, false);
});

test('Python/Ghostscript HD renderer produces crisp PNG/WebP page bytes at 200 DPI for page 6', async () => {
  const tmpPdf = path.join(os.tmpdir(), `bis-test-roundup-${Date.now()}.pdf`);
  const pages = [
    'New Round-Up 2 Cover Page',
    'Contents and Introduction',
    'Unit 1 Personal Pronouns and Verb To Be',
    'Practice Exercises for Unit 1',
    'Revision Worksheet',
    'Unit 2 Plurals of Countable Nouns: a car two cars, strawberry strawberries, wolf wolves, glass glasses.',
  ];
  fs.writeFileSync(tmpPdf, buildSampleMultiPagePdf(pages));

  try {
    const cleanRender = await renderLocalPdfPage({
      pdfFilePath: tmpPdf,
      pageNum: 6,
      dpi: 200,
      enhance: false,
    });
    assert.equal(cleanRender.ok, true, `Render failed: ${cleanRender.error || 'unknown'}`);
    assert.ok(cleanRender.buffer && cleanRender.buffer.length > 1000, 'Rendered image must be non-trivial');
    assert.equal(cleanRender.totalPages, 6);
    assert.equal(cleanRender.dpi, 200);
    assert.equal(cleanRender.enhanced, false);

    // Check PNG or WebP magic header
    const isPng =
      cleanRender.buffer[0] === 0x89 &&
      cleanRender.buffer[1] === 0x50 &&
      cleanRender.buffer[2] === 0x4e &&
      cleanRender.buffer[3] === 0x47;
    const isWebp =
      cleanRender.buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
      cleanRender.buffer.slice(8, 12).toString('ascii') === 'WEBP';
    assert.ok(isPng || isWebp, 'Rendered output must be valid PNG or WebP bytes');

    const enhancedRender = await renderLocalPdfPage({
      pdfFilePath: tmpPdf,
      pageNum: 6,
      dpi: 200,
      enhance: true,
    });
    assert.equal(enhancedRender.ok, true);
    assert.ok(enhancedRender.buffer && enhancedRender.buffer.length > 1000);
  } finally {
    try {
      fs.unlinkSync(tmpPdf);
    } catch {
      // ignore
    }
  }
});

test('Book Page AI provider chain strictly excludes Gemini and orders DeepInfra -> Groq -> OpenAI -> NVIDIA', () => {
  const chain = resolveNonGeminiProviderChain({
    GEMINI_API_KEY: 'should-never-be-used',
    DEEPINFRA_API_KEY: 'di-key',
    GROQ_API_KEY: 'groq-key',
    OPENAI_API_KEY: 'oa-key',
    NVIDIA_API_KEY: 'nv-key',
  });

  assert.deepEqual(
    chain.map((c) => c.provider),
    ['deepinfra', 'groq', 'openai', 'nvidia']
  );

  for (const item of chain) {
    assert.ok(!item.baseUrl.toLowerCase().includes('generativelanguage.googleapis.com'));
    for (const model of item.models) {
      assert.ok(!model.toLowerCase().includes('gemini'), `Gemini model leaked: ${model}`);
    }
  }

  assert.equal(normalizeBookPageMode('quiz'), 'quiz');
  assert.equal(normalizeBookPageMode('warmup_5min'), 'warmup_5min');
  assert.equal(normalizeBookPageMode('vocab_list'), 'vocab_list');
  assert.equal(normalizeDifficultyTier('Oson'), 'easy');
  assert.equal(normalizeDifficultyTier('Qiyin'), 'hard');
});

test('POST /api/books/:bookId/page-ai tracks exact pageStart=6, returns non-stub exercises, and persists history', async () => {
  const app = express();
  registerBookPageAiRoutes(app, {
    uploadsDir: os.tmpdir(),
    resolveSupabaseConfig: () => ({ url: '', serviceKey: '' }),
    verifyBearerWithGo: async (authHeader) =>
      authHeader === 'Bearer test-token'
        ? { id: 'teacher-test-1', uuid: 'teacher-test-1', role: 'teacher' }
        : null,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  const bookId = `test-roundup-${Date.now()}`;

  try {
    // Unauthorized request must be rejected
    const unauthResp = await fetch(`${baseUrl}/api/books/${bookId}/page-ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageStart: 6, mode: 'quiz' }),
    });
    assert.equal(unauthResp.status, 401);

    const pageHint =
      'Unit 2 Plurals of Countable Nouns. Regular nouns take -s: car -> cars, book -> books. ' +
      'Nouns ending in -s, -ss, -sh, -ch, -x, -o take -es: bus -> buses, glass -> glasses, box -> boxes. ' +
      'Nouns ending in consonant + y change to -ies: strawberry -> strawberries, baby -> babies. ' +
      'Nouns ending in -f or -fe change to -ves: wolf -> wolves, knife -> knives.';

    const quizResp = await fetch(`${baseUrl}/api/books/${bookId}/page-ai`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({
        pageStart: 6,
        pageEnd: 6,
        mode: 'quiz',
        difficulty: 'medium',
        bookTitle: 'New Round-Up 2',
        pageTextHint: pageHint,
      }),
    });

    assert.equal(quizResp.status, 200);
    const quizData: any = await quizResp.json();
    assert.equal(quizData.ok, true);
    assert.equal(quizData.pageStart, 6);
    assert.equal(quizData.pageEnd, 6);
    assert.equal(quizData.mode, 'quiz');
    assert.ok(Array.isArray(quizData.questions) && quizData.questions.length >= 4);

    const serialized = JSON.stringify(quizData);
    assert.ok(!serialized.includes('Contextually accurate form'), 'No placeholder stubs allowed');
    assert.ok(!serialized.includes('<tool_call>'), 'No <tool_call> leaks allowed');
    assert.ok(!serialized.includes('[object Object]'), 'No [object Object] leaks allowed');

    // Verify history persisted
    const histResp = await fetch(`${baseUrl}/api/books/${bookId}/page-ai/history`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    assert.equal(histResp.status, 200);
    const histData: any = await histResp.json();
    assert.equal(histData.ok, true);
    assert.ok(Array.isArray(histData.messages) && histData.messages.length >= 2);
    assert.equal(histData.messages[histData.messages.length - 1].pageStart, 6);

    // Clean up test history
    const delResp = await fetch(`${baseUrl}/api/books/${bookId}/page-ai/history`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    assert.equal(delResp.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('HTTP Range streaming returns Accept-Ranges: bytes & 206 Partial Content and fast-fails when Python renderer is absent', async () => {
  assert.deepEqual(parseHttpByteRange('bytes=0-65535', 100000), {
    status: 'ok',
    start: 0,
    end: 65535,
    chunkLength: 65536,
  });
  assert.deepEqual(parseHttpByteRange('bytes=99900-', 100000), {
    status: 'ok',
    start: 99900,
    end: 99999,
    chunkLength: 100,
  });
  assert.deepEqual(parseHttpByteRange('bytes=-128', 100000), {
    status: 'ok',
    start: 99872,
    end: 99999,
    chunkLength: 128,
  });
  assert.deepEqual(parseHttpByteRange('bytes=200000-250000', 100000), {
    status: 'unsatisfiable',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bis-range-test-'));
  const sampleFileName = 'range-sample.pdf';
  const samplePdfBuf = buildSampleMultiPagePdf([
    'Unit 1 Fast Streaming Page 1',
    'Unit 2 Second Page Content',
  ]);
  fs.writeFileSync(path.join(tmpDir, sampleFileName), samplePdfBuf);

  const app = express();
  registerPdfRenderRoutes(app, {
    uploadsDir: tmpDir,
    resolveSupabaseConfig: () => ({ url: '', serviceKey: '' }),
    verifyBearerWithGo: async (authHeader) =>
      authHeader === 'Bearer stream-tok'
        ? { id: 'teacher-1', uuid: 'teacher-1', role: 'teacher' }
        : null,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1) HEAD advertises Accept-Ranges: bytes & exact Content-Length
    const headRes = await fetch(
      `${baseUrl}/api/books/book-range-1/pdf-stream?path=${encodeURIComponent(sampleFileName)}`,
      {
        method: 'HEAD',
        headers: { Authorization: 'Bearer stream-tok' },
      }
    );
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(Number(headRes.headers.get('content-length')), samplePdfBuf.length);

    // 2) GET with Range: bytes=0-63 returns 206 Partial Content with exact PDF header slice
    const rangeRes = await fetch(
      `${baseUrl}/api/books/book-range-1/pdf-stream?path=${encodeURIComponent(sampleFileName)}`,
      {
        method: 'GET',
        headers: {
          Authorization: 'Bearer stream-tok',
          Range: 'bytes=0-63',
        },
      }
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(
      rangeRes.headers.get('content-range'),
      `bytes 0-63/${samplePdfBuf.length}`
    );
    const sliceBuf = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(sliceBuf.length, 64);
    assert.ok(sliceBuf.toString('ascii').startsWith('%PDF-1.4'));

    // 3) Out-of-bounds range returns 416
    const badRangeRes = await fetch(
      `${baseUrl}/api/books/book-range-1/pdf-stream?path=${encodeURIComponent(sampleFileName)}`,
      {
        method: 'GET',
        headers: {
          Authorization: 'Bearer stream-tok',
          Range: `bytes=${samplePdfBuf.length + 100}-${samplePdfBuf.length + 200}`,
        },
      }
    );
    assert.equal(badRangeRes.status, 416);

    // 4) Fast-fail when Python pypdfium2/PyMuPDF/Ghostscript is missing (< 50ms, immediate 503 fallbackToClientPdfJs)
    setServerPdfRenderCapabilityForTest({
      checked: true,
      available: false,
      engine: 'none',
      reason: 'pypdfium2 not installed on serverless runtime',
    });
    const t0 = Date.now();
    const renderRes = await fetch(
      `${baseUrl}/api/books/book-range-1/pages/1/render?path=${encodeURIComponent(sampleFileName)}`,
      {
        headers: { Authorization: 'Bearer stream-tok' },
      }
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(renderRes.status, 503);
    const renderJson: any = await renderRes.json();
    assert.equal(renderJson.fallbackToClientPdfJs, true);
    assert.ok(elapsedMs < 500, `Expected fast fail when Python is absent, took ${elapsedMs}ms`);
  } finally {
    setServerPdfRenderCapabilityForTest(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

test('pdfSessionCache enforces 2 GB persistent cap, LRU eviction policy, and serves intact Uint8Array copies from RAM L1', () => {
  const MB = 1024 * 1024;
  assert.equal(MAX_PERSISTENT_PDF_CACHE_BYTES, 2 * 1024 * MB);

  const entries = [
    { key: 'book-oldest', sizeBytes: 80 * MB, lastAccessedAt: 1000 },
    { key: 'book-middle', sizeBytes: 90 * MB, lastAccessedAt: 2000 },
    { key: 'book-recent', sizeBytes: 70 * MB, lastAccessedAt: 3000 },
  ];
  // Total = 240 MB. Incoming 60 MB => needs 50 MB freed => evicts ONLY 'book-oldest' (80 MB)!
  const evicted = selectLruEntriesToEvict(entries, 'book-new', 60 * MB, 250 * MB);
  assert.deepEqual(evicted, ['book-oldest']);

  // Incoming 120 MB => needs 110 MB freed => evicts 'book-oldest' (80 MB) + 'book-middle' (90 MB), keeping 'book-recent' (70 MB)!
  const evictedTwo = selectLruEntriesToEvict(entries, 'book-huge', 120 * MB, 250 * MB);
  assert.deepEqual(evictedTwo, ['book-oldest', 'book-middle']);

  // Verify RAM L1 write/read returns detached safe copies
  const payload = new Uint8Array(128).fill(42);
  writeRamCachedPdfBytes('test-roundup-ram', payload);
  const hit1 = readRamCachedPdfBytes('test-roundup-ram');
  assert.ok(hit1 && hit1.byteLength === 128 && hit1[0] === 42);
  hit1[0] = 99;
  const hit2 = readRamCachedPdfBytes('test-roundup-ram');
  assert.equal(hit2?.[0], 42, 'Mutating returned copy must never corrupt cached bytes');
});
