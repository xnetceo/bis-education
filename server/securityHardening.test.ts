import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isPublicAvatarFileName,
  signLocalUploadUrl,
  validateUploadedBuffer,
  verifyLocalUploadSignature,
} from './uploadValidation.ts';
import {
  isLocalFileFallbackAllowed,
  readLocalJsonStore,
  writeLocalJsonStoreAtomic,
} from './localStoreGuard.ts';
import { resolveSafeExt } from './ragRoutes.ts';

test('uploadValidation: accepts real PDF, PNG, JPEG, WebP, GIF, MP4, WebM, OGG, MP3, WAV, DOCX', () => {
  const cases = [
    { name: 'lesson.pdf', mime: 'application/pdf', buf: Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii'), ext: '.pdf' },
    {
      name: 'photo.png',
      mime: 'image/png',
      buf: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
      ext: '.png',
    },
    { name: 'avatar.jpg', mime: 'image/jpeg', buf: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), ext: '.jpg' },
    {
      name: 'slide.webp',
      mime: 'image/webp',
      buf: Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP', 'ascii')]),
      ext: '.webp',
    },
    { name: 'anim.gif', mime: 'image/gif', buf: Buffer.from('GIF89a\x01\x00\x01\x00', 'binary'), ext: '.gif' },
    {
      name: 'clip.mp4',
      mime: 'video/mp4',
      buf: Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'ascii')]),
      ext: '.mp4',
    },
    { name: 'voice.webm', mime: 'audio/webm', buf: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]), ext: '.webm' },
    { name: 'voice.ogg', mime: 'audio/ogg', buf: Buffer.from('OggS\x00\x02', 'binary'), ext: '.ogg' },
    { name: 'track.mp3', mime: 'audio/mpeg', buf: Buffer.from('ID3\x03\x00\x00', 'binary'), ext: '.mp3' },
    {
      name: 'sound.wav',
      mime: 'audio/wav',
      buf: Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVE', 'ascii')]),
      ext: '.wav',
    },
    {
      name: 'worksheet.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buf: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      ext: '.docx',
    },
  ];

  for (const tc of cases) {
    const res = validateUploadedBuffer({ buffer: tc.buf, fileName: tc.name, mimeType: tc.mime });
    assert.equal(res.ok, true, `expected ${tc.name} to pass, got ${JSON.stringify(res)}`);
    if (res.ok) {
      assert.equal(res.ext, tc.ext);
    }
  }
});

test('uploadValidation: blocks SVG, HTML, scripts, executables, and spoofed extensions', () => {
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  const htmlBuf = Buffer.from('<!doctype html><html><body><script>alert(1)</script></body></html>', 'utf8');
  const exeBuf = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  const elfBuf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]);
  const shBuf = Buffer.from('#!/bin/bash\nrm -rf /\n', 'utf8');
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

  const blockedCases = [
    { buffer: svgBuf, fileName: 'icon.svg', mimeType: 'image/svg+xml' },
    { buffer: svgBuf, fileName: 'avatar.png', mimeType: 'image/png' },
    { buffer: htmlBuf, fileName: 'report.html', mimeType: 'text/html' },
    { buffer: htmlBuf, fileName: 'notes.txt', mimeType: 'text/plain' },
    { buffer: htmlBuf, fileName: 'fake.pdf', mimeType: 'application/pdf' },
    { buffer: exeBuf, fileName: 'tool.exe', mimeType: 'application/octet-stream' },
    { buffer: exeBuf, fileName: 'disguised.pdf', mimeType: 'application/pdf' },
    { buffer: elfBuf, fileName: 'binary.pdf', mimeType: 'application/pdf' },
    { buffer: shBuf, fileName: 'run.sh', mimeType: 'text/plain' },
    // Spoofed extension: real PNG uploaded with .pdf extension
    { buffer: pngBuf, fileName: 'wrong.pdf', mimeType: 'application/pdf' },
    // Category enforcement: PDF uploaded to avatar image-only endpoint
    {
      buffer: Buffer.from('%PDF-1.7\n', 'ascii'),
      fileName: 'avatar.pdf',
      mimeType: 'application/pdf',
      allowedCategories: ['image' as const],
    },
  ];

  for (const tc of blockedCases) {
    const res = validateUploadedBuffer(tc);
    assert.equal(res.ok, false, `expected ${tc.fileName} to be blocked`);
  }

  // Oversized file check
  const bigRes = validateUploadedBuffer({
    buffer: Buffer.from('%PDF-1.7\n1234567890', 'ascii'),
    fileName: 'big.pdf',
    mimeType: 'application/pdf',
    maxBytes: 8,
  });
  assert.equal(bigRes.ok, false);
  if (!bigRes.ok) {
    assert.equal(bigRes.httpStatus, 413);
  }
});

test('ragRoutes.resolveSafeExt blocks .svg and .html and arbitrary unknown extensions', () => {
  assert.equal(resolveSafeExt('xss.svg', 'image/svg+xml'), '');
  assert.equal(resolveSafeExt('page.html', 'text/html'), '');
  assert.equal(resolveSafeExt('payload.htm', 'text/html'), '');
  assert.equal(resolveSafeExt('shell.php', 'application/x-httpd-php'), '');
  assert.equal(resolveSafeExt('weird.unknownext', 'application/octet-stream'), '');
  assert.equal(resolveSafeExt('book.pdf', 'application/pdf'), '.pdf');
});

test('local upload signing: public avatars bypass signature, private files enforce valid HMAC and expiry', () => {
  assert.equal(isPublicAvatarFileName('avatar-1710000.png'), true);
  assert.equal(isPublicAvatarFileName('avatar-user.webp'), true);
  assert.equal(isPublicAvatarFileName('avatar-xss.svg'), false);
  assert.equal(isPublicAvatarFileName('1710000-chat-doc.pdf'), false);

  const signed = signLocalUploadUrl('1710000-chat-doc.pdf', 600);
  const urlObj = new URL(signed, 'http://localhost');
  const exp = urlObj.searchParams.get('exp');
  const sig = urlObj.searchParams.get('sig');

  assert.equal(verifyLocalUploadSignature('1710000-chat-doc.pdf', exp, sig), true);
  // Tampered filename must fail
  assert.equal(verifyLocalUploadSignature('other-file.pdf', exp, sig), false);
  // Expired timestamp must fail
  assert.equal(verifyLocalUploadSignature('1710000-chat-doc.pdf', String(Math.floor(Date.now() / 1000) - 10), sig), false);
  // Missing signature must fail
  assert.equal(verifyLocalUploadSignature('1710000-chat-doc.pdf', exp, ''), false);
});

test('localStoreGuard: performs atomic writes in dev and strictly disables local JSON files in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bis-local-guard-'));
  const storeFile = path.join(tmpDir, '.bis-test-store.json');

  try {
    process.env.NODE_ENV = 'development';
    assert.equal(isLocalFileFallbackAllowed(), true);

    const wrote = writeLocalJsonStoreAtomic(storeFile, { version: 1, items: ['a', 'b'] });
    assert.equal(wrote, true);
    assert.deepEqual(readLocalJsonStore(storeFile, { version: 0, items: [] }), {
      version: 1,
      items: ['a', 'b'],
    });
    // Ensure no leftover .tmp files remain after atomic rename
    const leftover = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp'));
    assert.equal(leftover.length, 0);

    // Production mode: reads return fallback and writes are strictly disabled
    process.env.NODE_ENV = 'production';
    assert.equal(isLocalFileFallbackAllowed(), false);
    assert.deepEqual(readLocalJsonStore(storeFile, { version: 0, items: [] }), {
      version: 0,
      items: [],
    });
    const wroteInProd = writeLocalJsonStoreAtomic(storeFile, { version: 2, items: ['hacked'] });
    assert.equal(wroteInProd, false);

    // Verify original file on disk was untouched during production mode
    process.env.NODE_ENV = 'development';
    assert.deepEqual(readLocalJsonStore(storeFile, { version: 0, items: [] }), {
      version: 1,
      items: ['a', 'b'],
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hardening regression checks: no hardcoded bis2026 password fallback or public key-format leaks remain', () => {
  const fallbackSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/supabaseFallback.ts'), 'utf8');
  const goStoreSrc = fs.readFileSync(path.resolve(process.cwd(), 'backend/internal/platform/store.go'), 'utf8');
  const goAuthSrc = fs.readFileSync(path.resolve(process.cwd(), 'backend/internal/middleware/auth.go'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));

  assert.equal(fallbackSrc.includes("'bis2026'"), false, 'hardcoded bis2026 must be removed from supabaseFallback.ts');
  assert.equal(goStoreSrc.includes('"bis2026"'), false, 'hardcoded bis2026 must be removed from Go store.go');
  assert.equal(
    goAuthSrc.includes('resolvedRole = models.RoleMainTeacher'),
    false,
    'RoleMainTeacher fallback must be removed from Go auth middleware'
  );
  assert.equal(serverSrc.includes('anonKeyFormat'), false, 'anonKeyFormat must not be exposed in /api/health/system');
  assert.equal(
    serverSrc.includes('serviceRoleFormat'),
    false,
    'serviceRoleFormat must not be exposed in /api/health/system'
  );
  assert.equal(pkgJson.scripts.start, 'tsx server.ts');
});
