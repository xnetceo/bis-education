import crypto from 'crypto';
import path from 'path';

export type UploadCategory = 'image' | 'pdf' | 'video' | 'audio' | 'document' | 'archive';

export interface UploadValidationInput {
  buffer: Buffer;
  fileName?: string;
  mimeType?: string;
  maxBytes?: number;
  allowedCategories?: UploadCategory[];
}

export interface UploadValidationSuccess {
  ok: true;
  ext: string;
  mimeType: string;
  category: UploadCategory;
  sizeBytes: number;
}

export interface UploadValidationFailure {
  ok: false;
  httpStatus: number;
  code: string;
  error: string;
}

export type UploadValidationResult = UploadValidationSuccess | UploadValidationFailure;

const DEFAULT_MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

export const BLOCKED_EXTENSIONS = new Set([
  '.svg', '.svgz',
  '.html', '.htm', '.xhtml', '.shtml', '.mhtml', '.mht',
  '.xml', '.xsl', '.xslt', '.dtd', '.swf',
  '.exe', '.bat', '.cmd', '.com', '.msi', '.dll', '.scr', '.pif', '.cpl', '.ocx',
  '.sh', '.bash', '.zsh', '.csh', '.ksh', '.ps1', '.psm1', '.vbs', '.vbe', '.wsf', '.wsh', '.hta',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.php', '.phtml', '.phar',
  '.py', '.pyc', '.rb', '.pl', '.cgi', '.asp', '.aspx', '.jsp',
  '.jar', '.war', '.ear', '.class', '.apk', '.ipa', '.dmg', '.pkg', '.deb', '.rpm', '.so', '.dylib',
]);

export const BLOCKED_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'text/xml',
  'application/xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-elf',
  'application/x-mach-binary',
  'application/x-sh',
  'application/x-shellscript',
  'application/x-httpd-php',
  'text/x-php',
  'application/java-archive',
  'application/x-shockwave-flash',
]);

const ZIP_DOC_EXT_TO_MIME: Record<string, { mime: string; category: UploadCategory }> = {
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', category: 'document' },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', category: 'document' },
  '.pptx': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', category: 'document' },
  '.odt': { mime: 'application/vnd.oasis.opendocument.text', category: 'document' },
  '.ods': { mime: 'application/vnd.oasis.opendocument.spreadsheet', category: 'document' },
  '.odp': { mime: 'application/vnd.oasis.opendocument.presentation', category: 'document' },
  '.epub': { mime: 'application/epub+zip', category: 'document' },
  '.zip': { mime: 'application/zip', category: 'archive' },
};

const OLE_DOC_EXT_TO_MIME: Record<string, { mime: string; category: UploadCategory }> = {
  '.doc': { mime: 'application/msword', category: 'document' },
  '.xls': { mime: 'application/vnd.ms-excel', category: 'document' },
  '.ppt': { mime: 'application/vnd.ms-powerpoint', category: 'document' },
};

const PLAIN_TEXT_EXT_TO_MIME: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
};

const DANGEROUS_TEXT_MARKERS = [
  '<!doctype html',
  '<html',
  '<head',
  '<body',
  '<script',
  '<svg',
  '<?php',
  '<iframe',
  '<object',
  '<embed',
  'xmlns="http://www.w3.org/2000/svg"',
  "xmlns='http://www.w3.org/2000/svg'",
];

function hasPrefix(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function isExecutableSignature(buf: Buffer): boolean {
  if (buf.length < 2) return false;
  // Windows PE / DOS MZ
  if (hasPrefix(buf, [0x4d, 0x5a])) return true;
  // Linux ELF
  if (hasPrefix(buf, [0x7f, 0x45, 0x4c, 0x46])) return true;
  // Mach-O 32/64 & Fat Binary
  if (
    hasPrefix(buf, [0xfe, 0xed, 0xfa, 0xce]) ||
    hasPrefix(buf, [0xfe, 0xed, 0xfa, 0xcf]) ||
    hasPrefix(buf, [0xce, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(buf, [0xcf, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(buf, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return true;
  }
  // Unix shebang script
  if (hasPrefix(buf, [0x23, 0x21])) return true;
  return false;
}

function containsDangerousMarkup(buf: Buffer): boolean {
  const probe = buf
    .subarray(0, Math.min(buf.length, 4096))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  return DANGEROUS_TEXT_MARKERS.some((marker) => probe.includes(marker));
}

function isSafeUtf8PlainText(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i += 1) {
    const b = buf[i];
    if (b === 0x00) return false;
  }
  return !containsDangerousMarkup(buf);
}

interface MagicDetection {
  ext: string;
  mimeType: string;
  category: UploadCategory;
  compatibleExts: Set<string>;
}

function detectMagicType(buf: Buffer, claimedExt: string, claimedMime: string): MagicDetection | null {
  // 1. PDF: %PDF-
  if (hasPrefix(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return {
      ext: '.pdf',
      mimeType: 'application/pdf',
      category: 'pdf',
      compatibleExts: new Set(['.pdf']),
    };
  }

  // 2. PNG
  if (hasPrefix(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return {
      ext: '.png',
      mimeType: 'image/png',
      category: 'image',
      compatibleExts: new Set(['.png']),
    };
  }

  // 3. JPEG
  if (hasPrefix(buf, [0xff, 0xd8, 0xff])) {
    return {
      ext: '.jpg',
      mimeType: 'image/jpeg',
      category: 'image',
      compatibleExts: new Set(['.jpg', '.jpeg']),
    };
  }

  // 4. GIF87a / GIF89a
  if (
    hasPrefix(buf, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    hasPrefix(buf, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return {
      ext: '.gif',
      mimeType: 'image/gif',
      category: 'image',
      compatibleExts: new Set(['.gif']),
    };
  }

  // 5. RIFF container: WebP or WAV
  if (hasPrefix(buf, [0x52, 0x49, 0x46, 0x46]) && buf.length >= 12) {
    const fourCC = buf.subarray(8, 12).toString('ascii');
    if (fourCC === 'WEBP') {
      return {
        ext: '.webp',
        mimeType: 'image/webp',
        category: 'image',
        compatibleExts: new Set(['.webp']),
      };
    }
    if (fourCC === 'WAVE') {
      return {
        ext: '.wav',
        mimeType: 'audio/wav',
        category: 'audio',
        compatibleExts: new Set(['.wav']),
      };
    }
  }

  // 6. ISO Base Media (`ftyp` at byte offset 4): MP4, MOV, M4A, HEIC/HEIF
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return {
        ext: brand.startsWith('mif') || brand.startsWith('msf') ? '.heif' : '.heic',
        mimeType: brand.startsWith('mif') || brand.startsWith('msf') ? 'image/heif' : 'image/heic',
        category: 'image',
        compatibleExts: new Set(['.heic', '.heif']),
      };
    }
    if (brand === 'qt  ' || claimedExt === '.mov' || claimedMime === 'video/quicktime') {
      return {
        ext: '.mov',
        mimeType: 'video/quicktime',
        category: 'video',
        compatibleExts: new Set(['.mov', '.mp4']),
      };
    }
    if (
      brand === 'm4a ' ||
      claimedExt === '.m4a' ||
      claimedMime === 'audio/mp4' ||
      claimedMime === 'audio/x-m4a' ||
      claimedMime === 'audio/m4a'
    ) {
      return {
        ext: '.m4a',
        mimeType: 'audio/mp4',
        category: 'audio',
        compatibleExts: new Set(['.m4a', '.mp4']),
      };
    }
    return {
      ext: '.mp4',
      mimeType: 'video/mp4',
      category: 'video',
      compatibleExts: new Set(['.mp4', '.m4a', '.mov']),
    };
  }

  // 7. WebM / EBML (audio/webm or video/webm)
  if (hasPrefix(buf, [0x1a, 0x45, 0xdf, 0xa3])) {
    const isAudio =
      claimedMime.startsWith('audio/') ||
      (claimedExt === '.webm' && !claimedMime.startsWith('video/'));
    return {
      ext: '.webm',
      mimeType: isAudio ? 'audio/webm' : 'video/webm',
      category: isAudio ? 'audio' : 'video',
      compatibleExts: new Set(['.webm']),
    };
  }

  // 8. OGG / Opus
  if (hasPrefix(buf, [0x4f, 0x67, 0x67, 0x53])) {
    return {
      ext: '.ogg',
      mimeType: 'audio/ogg',
      category: 'audio',
      compatibleExts: new Set(['.ogg', '.oga', '.opus']),
    };
  }

  // 9. MP3 (ID3 tag or MPEG Layer III frame sync)
  if (
    hasPrefix(buf, [0x49, 0x44, 0x33]) ||
    hasPrefix(buf, [0xff, 0xfb]) ||
    hasPrefix(buf, [0xff, 0xf3]) ||
    hasPrefix(buf, [0xff, 0xf2]) ||
    hasPrefix(buf, [0xff, 0xe3])
  ) {
    return {
      ext: '.mp3',
      mimeType: 'audio/mpeg',
      category: 'audio',
      compatibleExts: new Set(['.mp3']),
    };
  }

  // 10. ZIP-based office documents & EPUB / ZIP archives
  if (
    hasPrefix(buf, [0x50, 0x4b, 0x03, 0x04]) ||
    hasPrefix(buf, [0x50, 0x4b, 0x05, 0x06]) ||
    hasPrefix(buf, [0x50, 0x4b, 0x07, 0x08])
  ) {
    const spec = ZIP_DOC_EXT_TO_MIME[claimedExt] || ZIP_DOC_EXT_TO_MIME['.zip'];
    const resolvedExt = ZIP_DOC_EXT_TO_MIME[claimedExt] ? claimedExt : '.zip';
    return {
      ext: resolvedExt,
      mimeType: spec.mime,
      category: spec.category,
      compatibleExts: new Set(Object.keys(ZIP_DOC_EXT_TO_MIME)),
    };
  }

  // 11. Legacy Microsoft OLE2 Office (.doc, .xls, .ppt)
  if (hasPrefix(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const spec = OLE_DOC_EXT_TO_MIME[claimedExt] || OLE_DOC_EXT_TO_MIME['.doc'];
    const resolvedExt = OLE_DOC_EXT_TO_MIME[claimedExt] ? claimedExt : '.doc';
    return {
      ext: resolvedExt,
      mimeType: spec.mime,
      category: spec.category,
      compatibleExts: new Set(Object.keys(OLE_DOC_EXT_TO_MIME)),
    };
  }

  // 12. RTF
  if (hasPrefix(buf, [0x7b, 0x5c, 0x72, 0x74, 0x66])) {
    return {
      ext: '.rtf',
      mimeType: 'application/rtf',
      category: 'document',
      compatibleExts: new Set(['.rtf']),
    };
  }

  // 13. RAR / 7z archives
  if (hasPrefix(buf, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) {
    return {
      ext: '.rar',
      mimeType: 'application/x-rar-compressed',
      category: 'archive',
      compatibleExts: new Set(['.rar']),
    };
  }
  if (hasPrefix(buf, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) {
    return {
      ext: '.7z',
      mimeType: 'application/x-7z-compressed',
      category: 'archive',
      compatibleExts: new Set(['.7z']),
    };
  }

  // 13b. DjVu ebook (`AT&TFORM`)
  if (hasPrefix(buf, [0x41, 0x54, 0x26, 0x54, 0x46, 0x4f, 0x52, 0x4d])) {
    return {
      ext: '.djvu',
      mimeType: 'image/vnd.djvu',
      category: 'document',
      compatibleExts: new Set(['.djvu', '.djv']),
    };
  }

  // 13c. FictionBook2 ebook (`.fb2` with <FictionBook header, strictly no HTML/SVG/scripts)
  if (claimedExt === '.fb2' && isSafeUtf8PlainText(buf)) {
    const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8');
    if (head.includes('<FictionBook')) {
      return {
        ext: '.fb2',
        mimeType: 'application/x-fictionbook+xml',
        category: 'document',
        compatibleExts: new Set(['.fb2']),
      };
    }
  }

  // 14. Plain UTF-8 text documents (.txt, .md, .csv, .json) — strictly no HTML/SVG/scripts
  const textExt =
    claimedExt && PLAIN_TEXT_EXT_TO_MIME[claimedExt]
      ? claimedExt
      : claimedMime === 'text/plain'
        ? '.txt'
        : claimedMime === 'text/markdown'
          ? '.md'
          : claimedMime === 'text/csv'
            ? '.csv'
            : claimedMime === 'application/json'
              ? '.json'
              : '';
  if (textExt && isSafeUtf8PlainText(buf)) {
    return {
      ext: textExt,
      mimeType: PLAIN_TEXT_EXT_TO_MIME[textExt],
      category: 'document',
      compatibleExts: new Set(Object.keys(PLAIN_TEXT_EXT_TO_MIME)),
    };
  }

  return null;
}

export function validateUploadedBuffer(input: UploadValidationInput): UploadValidationResult {
  const buf = input.buffer;
  const maxBytes = input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const rawName = String(input.fileName || '').trim();
  const claimedExt = path.extname(path.basename(rawName)).toLowerCase();
  const claimedMime = String(input.mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EMPTY_FILE',
      error: "Bo'sh fayl yuklanmaydi",
    };
  }

  if (buf.length > maxBytes) {
    const mb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
    return {
      ok: false,
      httpStatus: 413,
      code: 'FILE_TOO_LARGE',
      error: `Fayl hajmi ${mb} MB dan oshmasligi kerak`,
    };
  }

  if (claimedExt && BLOCKED_EXTENSIONS.has(claimedExt)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'BLOCKED_EXTENSION',
      error: "Xavfsizlik sababli bu turdagi faylni (HTML/SVG/ijro fayli) yuklab bo'lmaydi",
    };
  }

  if (claimedMime && BLOCKED_MIMES.has(claimedMime)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'BLOCKED_MIME',
      error: "Xavfsizlik sababli bu MIME turidagi faylni yuklab bo'lmaydi",
    };
  }

  if (isExecutableSignature(buf)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EXECUTABLE_SIGNATURE',
      error: "Xavfsizlik sababli ijro etiluvchi fayllarni yuklab bo'lmaydi",
    };
  }

  const detected = detectMagicType(buf, claimedExt, claimedMime);
  if (!detected) {
    if (containsDangerousMarkup(buf)) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'DANGEROUS_MARKUP',
        error: "Xavfsizlik sababli HTML, SVG yoki skript tarkibli fayl bloklandi",
      };
    }
    return {
      ok: false,
      httpStatus: 400,
      code: 'UNSUPPORTED_OR_INVALID_MAGIC_BYTES',
      error: "Fayl formati tasdiqlanmadi (magic bytes mos kelmadi yoki qo'llab-quvvatlanmaydigan tur)",
    };
  }

  // Prevent extension spoofing (e.g., uploading PNG/text renamed to .pdf, or PDF renamed to .png)
  if (claimedExt && !detected.compatibleExts.has(claimedExt)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EXTENSION_MISMATCH',
      error: `Fayl kengaytmasi (${claimedExt}) haqiqiy tarkibiga (${detected.ext}) mos kelmaydi`,
    };
  }

  if (input.allowedCategories && input.allowedCategories.length > 0) {
    if (!input.allowedCategories.includes(detected.category)) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'DISALLOWED_CATEGORY',
        error: "Ushbu bo'lim uchun ruxsat etilmagan fayl turi",
      };
    }
  }

  return {
    ok: true,
    ext: detected.ext,
    mimeType: detected.mimeType,
    category: detected.category,
    sizeBytes: buf.length,
  };
}

// =============================================================================
// LOCAL UPLOAD ACCESS CONTROL (Public Avatars vs HMAC-Signed Private URLs)
// =============================================================================

const EPHEMERAL_UPLOAD_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

function getUploadSigningSecret(): string {
  const configured = String(
    process.env.UPLOAD_SIGNING_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_JWT_SECRET ||
      ''
  ).trim();
  return configured || EPHEMERAL_UPLOAD_SIGNING_SECRET;
}

const PUBLIC_AVATAR_PATTERN = /^avatar-[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|gif)$/i;

export function isPublicAvatarFileName(fileName: string): boolean {
  const safeName = path.basename(String(fileName || ''));
  return Boolean(safeName && PUBLIC_AVATAR_PATTERN.test(safeName));
}

export function computeLocalUploadSignature(fileName: string, expiresAtSec: number): string {
  const safeName = path.basename(String(fileName || ''));
  return crypto
    .createHmac('sha256', getUploadSigningSecret())
    .update(`${safeName}:${expiresAtSec}`)
    .digest('hex');
}

export function signLocalUploadUrl(fileName: string, ttlSeconds = 3600): string {
  const safeName = path.basename(String(fileName || ''));
  if (isPublicAvatarFileName(safeName)) {
    return `/uploads/${encodeURIComponent(safeName)}`;
  }
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(ttlSeconds));
  const sig = computeLocalUploadSignature(safeName, exp);
  return `/uploads/${encodeURIComponent(safeName)}?exp=${exp}&sig=${sig}`;
}

export function verifyLocalUploadSignature(
  fileName: string,
  expRaw: unknown,
  sigRaw: unknown,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  const safeName = path.basename(String(fileName || ''));
  const exp = Number(expRaw);
  const sig = String(sigRaw || '').trim();
  if (!safeName || !Number.isFinite(exp) || exp <= nowSec || !/^[a-f0-9]{64}$/i.test(sig)) {
    return false;
  }
  const expected = computeLocalUploadSignature(safeName, Math.floor(exp));
  const a = Buffer.from(sig.toLowerCase(), 'hex');
  const b = Buffer.from(expected.toLowerCase(), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
