import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeR2Endpoint,
  buildR2ClientOptions,
  validateR2StoragePath,
  isR2KeyOwnedByTeacher,
  classifyR2Error,
  getR2Config,
} from './r2Storage';

describe('r2Storage — Cloudflare R2 endpoint, checksums, key ownership & error classification', () => {
  it('strips trailing slashes and /<bucket_name> from Cloudflare R2_ENDPOINT', () => {
    assert.equal(
      normalizeR2Endpoint('https://abc123def456.r2.cloudflarestorage.com/bis-media/', '', 'bis-media'),
      'https://abc123def456.r2.cloudflarestorage.com'
    );
    assert.equal(
      normalizeR2Endpoint('https://abc123def456.r2.cloudflarestorage.com/any-bucket/extra', '', 'bis-media'),
      'https://abc123def456.r2.cloudflarestorage.com'
    );
    assert.equal(
      normalizeR2Endpoint('', 'abc123def456', 'bis-media'),
      'https://abc123def456.r2.cloudflarestorage.com'
    );
  });

  it('builds AWS SDK v3 S3Client options with WHEN_REQUIRED checksums and forcePathStyle', () => {
    const cfg = getR2Config({
      R2_ENDPOINT: 'https://acc999.r2.cloudflarestorage.com/bis-books/',
      R2_ACCESS_KEY_ID: 'key_123',
      R2_SECRET_ACCESS_KEY: 'secret_456',
      R2_BUCKET_NAME: '<bis-books>',
    } as NodeJS.ProcessEnv);

    assert.equal(cfg.configured, true);
    assert.equal(cfg.bucketName, 'bis-books');
    assert.equal(cfg.endpoint, 'https://acc999.r2.cloudflarestorage.com');

    const opts = buildR2ClientOptions(cfg);
    assert.equal(opts.region, 'auto');
    assert.equal(opts.forcePathStyle, true);
    assert.equal(opts.requestChecksumCalculation, 'WHEN_REQUIRED');
    assert.equal(opts.responseChecksumValidation, 'WHEN_REQUIRED');
  });

  it('validates storage paths and verifies teacher key ownership without crashing', () => {
    const valid = validateR2StoragePath('bis-library/teacher_42/170000-abcd-laser.pdf');
    assert.equal(valid.valid, true);
    assert.equal(valid.normalizedPath, 'library-books/teacher_42/170000-abcd-laser.pdf');
    assert.equal(valid.key, 'library-books/teacher_42/170000-abcd-laser.pdf');

    assert.equal(isR2KeyOwnedByTeacher('library-books/teacher_42/170000-abcd-laser.pdf', 'teacher_42'), true);
    assert.equal(isR2KeyOwnedByTeacher('library-books/teacher_99/170000-abcd-laser.pdf', 'teacher_42'), false);
    assert.equal(isR2KeyOwnedByTeacher('../secret/file.pdf', 'teacher_42'), false);
  });

  it('classifies SignatureDoesNotMatch, NoSuchBucket, and network errors accurately', () => {
    const sigErr = classifyR2Error({ name: 'SignatureDoesNotMatch', $metadata: { httpStatusCode: 403 } });
    assert.equal(sigErr.code, 'SignatureDoesNotMatch');
    assert.equal(sigErr.httpStatus, 403);
    assert.match(sigErr.message, /SignatureDoesNotMatch/);

    const bucketErr = classifyR2Error({ Code: 'NoSuchBucket', $metadata: { httpStatusCode: 404 } });
    assert.equal(bucketErr.code, 'NoSuchBucket');
    assert.equal(bucketErr.httpStatus, 404);
    assert.match(bucketErr.message, /NoSuchBucket/);

    const netErr = classifyR2Error(new Error('fetch failed: ENOTFOUND'));
    assert.equal(netErr.code, 'R2_NETWORK_ERROR');
    assert.equal(netErr.httpStatus, 502);
  });
});
