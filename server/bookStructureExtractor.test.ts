import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnitsFromOutlineEntries,
  parseTocTextToUnits,
} from './bookStructureExtractor';

test('bookStructureExtractor — extracts exact real unit count (e.g. 20 units, NOT 12) from PDF outline', () => {
  const outlineEntries = [
    { title: 'Cover', page: 1 },
    { title: 'Contents', page: 2 },
    ...Array.from({ length: 20 }, (_, i) => ({
      title: `Unit ${i + 1} Grammar Topic ${i + 1}`,
      page: 4 + i * 7,
    })),
    { title: 'Irregular Verbs', page: 142 },
  ];

  const units = buildUnitsFromOutlineEntries(outlineEntries, 144);
  assert.equal(units.length, 20);
  assert.equal(units[0].pageStart, 4);
  assert.equal(units[0].pageEnd, 10);
  assert.equal(units[1].pageStart, 11);
  assert.equal(units[19].pageStart, 137);
  assert.equal(units[19].pageEnd, 144);
  assert.equal(units[0].title, 'Unit 1: Grammar Topic 1');
});

test('bookStructureExtractor — parses real Table of Contents text with 8 units (not 12)', () => {
  const tocText = `
    CONTENTS
    1  Present Simple and Continuous ........ 6
    2  Past Simple and Used To .............. 14
    3  Present Perfect ...................... 22
    4  Future Forms ......................... 30
    5  Modal Verbs .......................... 38
    6  Passive Voice ........................ 46
    7  Conditionals ......................... 54
    8  Reported Speech ...................... 62
  `;

  const units = parseTocTextToUnits(tocText, 72);
  assert.equal(units.length, 8);
  assert.equal(units[0].title, 'Unit 1: Present Simple and Continuous');
  assert.equal(units[0].pageStart, 6);
  assert.equal(units[0].pageEnd, 13);
  assert.equal(units[2].pageStart, 22);
  assert.equal(units[2].pageEnd, 29);
  assert.equal(units[7].pageStart, 62);
  assert.equal(units[7].pageEnd, 72);
});
