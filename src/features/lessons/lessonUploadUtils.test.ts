import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOK_TYPES,
  normalizeBookType,
  getBookTypeLabel,
  formatUnifiedUnitDisplay,
  resolveUnifiedCurrentUnitNumber,
  getNextSequentialMergeCandidate,
  computeSequentialMergeUnits,
  createLatestRequestGuard,
  buildBookUnitKitsDraft,
  formatBytesCompact,
} from './lessonUploadUtils.ts';

describe('lessonUploadUtils — sequential progression, unified display & race guard', () => {
  it('normalizes and labels all 4 book types accurately', () => {
    assert.equal(BOOK_TYPES.length, 4);
    assert.equal(normalizeBookType('main_textbook'), 'main_textbook');
    assert.equal(normalizeBookType("So'z yodlash"), 'vocabulary');
    assert.equal(normalizeBookType('reading'), 'reading');
    assert.equal(normalizeBookType('workbook'), 'workbook');
    assert.equal(getBookTypeLabel('vocabulary'), "So'z yodlash");
    assert.equal(getBookTypeLabel('workbook'), "Qo'shimcha mashqlar");
  });

  it('formats unified unit label identically for single and sequentially merged units', () => {
    assert.equal(formatUnifiedUnitDisplay({ current_unit: 2, merged_units: [] }, 'Unit 12.3'), 'Unit 2');
    assert.equal(formatUnifiedUnitDisplay({ current_unit: 1, merged_units: [1, 2] }, 'Unit 12.3'), 'Unit 1–2');
    // Ignores non-contiguous jumps like [1, 9]
    assert.equal(formatUnifiedUnitDisplay({ current_unit: 1, merged_units: [1, 9] }, 'Unit 12.3'), 'Unit 1');
    assert.equal(formatUnifiedUnitDisplay(null, 'Unit 4'), 'Unit 4');
    assert.equal(resolveUnifiedCurrentUnitNumber({ current_unit: 3 }, 'Unit 12.3'), 3);
  });

  it('allows ONLY immediately next sequential unit merge and rejects jumping to Unit 9', () => {
    assert.equal(getNextSequentialMergeCandidate(1, [], 12), 2);
    assert.equal(getNextSequentialMergeCandidate(1, [1, 2], 12), 3);
    // Max span 3 prevents merging endlessly
    assert.equal(getNextSequentialMergeCandidate(1, [1, 2, 3], 12), null);
    // End of book returns null
    assert.equal(getNextSequentialMergeCandidate(12, [], 12), null);

    // Valid sequential merge: Unit 1 -> Unit 1+2
    assert.deepEqual(computeSequentialMergeUnits(1, [], 2, 12), [1, 2]);
    // Valid second sequential merge: Unit 1+2 -> Unit 1+2+3
    assert.deepEqual(computeSequentialMergeUnits(1, [1, 2], 3, 12), [1, 2, 3]);
    // Invalid jump: Unit 1 -> Unit 9 MUST be rejected (null)
    assert.equal(computeSequentialMergeUnits(1, [], 9, 12), null);
    assert.equal(computeSequentialMergeUnits(1, [], 4, 12), null);
  });

  it('prevents bounce-back race conditions via monotonic latest-request-wins guard', () => {
    const guard = createLatestRequestGuard();
    const req1 = guard.nextSeq();
    const req2 = guard.nextSeq();
    const req3 = guard.nextSeq();

    // Even if req1 resolves AFTER req3, guard rejects req1 and req2
    assert.equal(guard.isLatest(req1), false);
    assert.equal(guard.isLatest(req2), false);
    assert.equal(guard.isLatest(req3), true);

    guard.invalidate();
    assert.equal(guard.isLatest(req3), false);
  });

  it('builds editable unit kit drafts preserving existing titles and page ranges', () => {
    const existing = [
      { unit_number: 1, unit_title: 'Introduction', page_start: 4, page_end: 11 },
      { unit_number: 2, unit_title: 'Daily Routines', page_start: 12, page_end: 19 },
    ];
    const expanded = buildBookUnitKitsDraft(existing, 4, 8);
    assert.equal(expanded.length, 4);
    assert.equal(expanded[0].unit_title, 'Introduction');
    assert.equal(expanded[0].page_start, 4);
    assert.equal(expanded[1].page_end, 19);
    assert.equal(expanded[2].unit_number, 3);
    assert.equal(expanded[2].page_start, 20);
    assert.equal(expanded[2].page_end, 27);
    assert.equal(expanded[3].page_start, 28);

    const shrunk = buildBookUnitKitsDraft(expanded, 2, 8);
    assert.equal(shrunk.length, 2);
    assert.equal(formatBytesCompact(2 * 1024 * 1024), '2.0 MB');
  });
});
