import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnitsFromOutlineEntries,
  extractUnitsFromPageHeadings,
  normalizeManualUnits,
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

test('bookStructureExtractor — extractUnitsFromPageHeadings detects Unit, Lesson, and Chapter headings cleanly', () => {
  const pageTexts = new Map<number, string>([
    [1, 'Cover Page'],
    [4, 'Lesson 1: Greetings and Introductions\nExercise 1: Listen and repeat.'],
    [12, 'Lesson 2: Daily Routine\nMatch the verbs with the pictures.'],
    [21, 'Lesson 3: Past Adventures\nRead the dialogue below.'],
  ]);
  const units = extractUnitsFromPageHeadings(pageTexts, 30);
  assert.equal(units.length, 3);
  assert.equal(units[0].title, 'Lesson 1: Greetings and Introductions');
  assert.equal(units[0].pageStart, 4);
  assert.equal(units[0].pageEnd, 11);
  assert.equal(units[1].pageStart, 12);
  assert.equal(units[1].pageEnd, 20);
  assert.equal(units[2].pageStart, 21);
  assert.equal(units[2].pageEnd, 30);
});

test('bookStructureExtractor — normalizeManualUnits sorts, clamps, and formats teacher-defined unit ranges', () => {
  const normalized = normalizeManualUnits(
    [
      { title: 'Unit 2: Past Simple', pageStart: 13, pageEnd: 24 },
      { title: 'Unit 1: Present Simple', pageStart: 4, pageEnd: 12 },
      { title: '', pageStart: 25, pageEnd: 999 },
    ],
    40
  );
  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].unitNumber, 1);
  assert.equal(normalized[0].title, 'Unit 1: Present Simple');
  assert.equal(normalized[0].pageStart, 4);
  assert.equal(normalized[0].pageEnd, 12);
  assert.equal(normalized[1].unitNumber, 2);
  assert.equal(normalized[1].pageStart, 13);
  assert.equal(normalized[1].pageEnd, 24);
  assert.equal(normalized[2].unitNumber, 3);
  assert.equal(normalized[2].title, 'Unit 3');
  assert.equal(normalized[2].pageStart, 25);
  assert.equal(normalized[2].pageEnd, 40);
});
