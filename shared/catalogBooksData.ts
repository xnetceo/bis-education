/**
 * BIS Education — Centralized 10-Textbook Structured Catalog
 *
 * Single source of truth for all 10 ready English textbooks:
 *  1. New Round-Up Starter (Students' Book)
 *  2. New Round-Up 1 (Students' Book)
 *  3. New Round-Up 2 (Students' Book)
 *  4. Grammarway 1 (Student's Book)
 *  5. Grammarway 2 (with answers)
 *  6. Laser A1+ (Student's Book)
 *  7. Laser A1+ (Workbook)
 *  8. Laser A2 (Student's Book)
 *  9. Laser A2 (Workbook)
 * 10. Yu. Golitsinskiy — Grammatika: Sbornik uprajneniy (7-nashr)
 *
 * Pure module (zero Node-only imports) shared safely between Express backend,
 * PostgreSQL/Supabase seed generator, React UI, and node:test suites.
 */

export interface CatalogSubUnit {
  code: string;
  title: string;
  pageStart: number;
  pageEnd: number;
  wbPageStart?: number;
  wbPageEnd?: number;
  sbPageStart?: number;
  sbPageEnd?: number;
  exercisesNote?: string;
}

export interface CatalogRevisionItem {
  id: string;
  title: string;
  kind: 'progress_check' | 'revision' | 'final_check' | 'control_test';
  afterUnitNumber: number;
  coversUnits: string;
  pageStart: number;
  pageEnd: number;
  /** Optional back-of-book Revision pages (e.g., New Round-Up Starter/1/2) */
  revisionPageStart?: number;
  revisionPageEnd?: number;
  revisionLabel?: string;
  /** Linked Workbook check pages (Laser A1+ & Laser A2) */
  wbPageStart?: number;
  wbPageEnd?: number;
  wbLabel?: string;
  sbPageStart?: number;
  sbPageEnd?: number;
  homeworkText?: string;
}

export interface CatalogUnitItem {
  unitNumber: number;
  code: string;
  title: string;
  pageStart: number;
  pageEnd: number;
  sbPageStart?: number;
  sbPageEnd?: number;
  wbPageStart?: number;
  wbPageEnd?: number;
  homeworkText: string;
  subUnits: CatalogSubUnit[];
}

export interface CatalogBookDefinition {
  slug: string;
  orderIndex: number;
  title: string;
  shortTitle: string;
  series: 'New Round-Up' | 'Grammarway' | 'Laser' | 'Golitsinskiy';
  level: string;
  category: 'grammar' | 'coursebook' | 'workbook' | 'practice';
  bookRole: 'student_book' | 'workbook' | 'grammar_book';
  r2Key: string;
  pairedSlug?: string;
  pairedR2Key?: string;
  defaultPageOffset: number;
  coverAccent: string;
  coverGradient: string;
  descriptionUz: string;
  totalPrintedPages: number;
  units: CatalogUnitItem[];
  revisions: CatalogRevisionItem[];
}

// ============================================================================
// 1. NEW ROUND-UP STARTER (Students' Book)
// ============================================================================
const NEW_ROUND_UP_STARTER: CatalogBookDefinition = {
  slug: 'new-round-up-starter-sb',
  orderIndex: 1,
  title: "New Round-Up Starter (Students' Book)",
  shortTitle: 'Round-Up Starter',
  series: 'New Round-Up',
  level: 'Starter (Pre-A1)',
  category: 'grammar',
  bookRole: 'student_book',
  r2Key: 'catalog-books/new-round-up-starter-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#E11D48',
  coverGradient: 'from-rose-500 to-orange-500',
  descriptionUz: "Boshlang'ich daraja grammatika darsligi · 17 ta Unit, 8 ta Progress Check & Revision.",
  totalPrintedPages: 110,
  units: [
    {
      unitNumber: 1,
      code: 'Unit 1',
      title: 'The Alphabet',
      pageStart: 3,
      pageEnd: 8,
      homeworkText: '6–8-betlardagi 1–8-mashqlar.',
      subUnits: [
        { code: '1.1', title: 'A–F, G–P, Q–Z harflari va so‘zlar', pageStart: 3, pageEnd: 5 },
        { code: '1.2', title: 'Mashqlar va tovushlar (th, ch, ph, sh)', pageStart: 6, pageEnd: 8 },
      ],
    },
    {
      unitNumber: 2,
      code: 'Unit 2',
      title: 'A – An',
      pageStart: 9,
      pageEnd: 12,
      homeworkText: '10–12-betlardagi 3, 5–8-mashqlar va Writing Activity.',
      subUnits: [
        { code: '2.1', title: 'Unli va undosh harflar, a / an qoidalari', pageStart: 9, pageEnd: 10 },
        { code: '2.2', title: 'Amaliy mashqlar va Speaking/Writing', pageStart: 11, pageEnd: 12 },
      ],
    },
    {
      unitNumber: 3,
      code: 'Unit 3',
      title: 'Numbers',
      pageStart: 15,
      pageEnd: 16,
      homeworkText: '15–16-betlardagi 1–3-mashqlar.',
      subUnits: [
        { code: '3.1', title: '1–20 gacha raqamlar', pageStart: 15, pageEnd: 15 },
        { code: '3.2', title: '30–100 gacha o‘nliklar va mashqlar', pageStart: 16, pageEnd: 16 },
      ],
    },
    {
      unitNumber: 4,
      code: 'Unit 4',
      title: 'Plurals',
      pageStart: 17,
      pageEnd: 19,
      homeworkText: '17–19-betlardagi 1–5-mashqlar.',
      subUnits: [
        { code: '4.1', title: '-s, -es, -ies qo‘shimchalari', pageStart: 17, pageEnd: 18 },
        { code: '4.2', title: 'Talaffuz (/s/, /z/, /ɪz/) va Irregular Plurals', pageStart: 18, pageEnd: 19 },
      ],
    },
    {
      unitNumber: 5,
      code: 'Unit 5',
      title: 'Personal Pronouns',
      pageStart: 22,
      pageEnd: 25,
      homeworkText: '23–25-betlardagi 1–7-mashqlar.',
      subUnits: [
        { code: '5.1', title: 'I, you, he, she, it, we, they', pageStart: 22, pageEnd: 23 },
        { code: '5.2', title: 'Amaliy mashqlar', pageStart: 24, pageEnd: 25 },
      ],
    },
    {
      unitNumber: 6,
      code: 'Unit 6',
      title: "The verb 'to be'",
      pageStart: 26,
      pageEnd: 30,
      homeworkText: '27–30-betlardagi 2–9-mashqlar va Writing Activity.',
      subUnits: [
        { code: '6.1', title: 'Darak va inkor shakllar (am, is, are)', pageStart: 26, pageEnd: 28 },
        { code: '6.2', title: 'So‘roq shakli, qisqa javoblar va Writing', pageStart: 28, pageEnd: 30 },
      ],
    },
    {
      unitNumber: 7,
      code: 'Unit 7',
      title: 'This / These – That / Those',
      pageStart: 33,
      pageEnd: 36,
      homeworkText: '33–36-betlardagi 1–6-mashqlar.',
      subUnits: [
        { code: '7.1', title: 'Yaqin va uzoqdagi narsalar', pageStart: 33, pageEnd: 34 },
        { code: '7.2', title: 'So‘roq va javob mashqlari', pageStart: 35, pageEnd: 36 },
      ],
    },
    {
      unitNumber: 8,
      code: 'Unit 8',
      title: "'Have / Have got'",
      pageStart: 37,
      pageEnd: 41,
      homeworkText: '38–41-betlardagi 2–8-mashqlar va Writing Activity.',
      subUnits: [
        { code: '8.1', title: 'Darak va inkor shakllar', pageStart: 37, pageEnd: 38 },
        { code: '8.2', title: 'So‘roq, qisqa javoblar va Writing', pageStart: 39, pageEnd: 41 },
      ],
    },
    {
      unitNumber: 9,
      code: 'Unit 9',
      title: 'There is / There are',
      pageStart: 44,
      pageEnd: 47,
      homeworkText: '44–47-betlardagi 1–6-mashqlar va Writing Activity.',
      subUnits: [
        { code: '9.1', title: 'Darak, inkor va so‘roq shakllari', pageStart: 44, pageEnd: 45 },
        { code: '9.2', title: 'Amaliy mashqlar va Writing', pageStart: 46, pageEnd: 47 },
      ],
    },
    {
      unitNumber: 10,
      code: 'Unit 10',
      title: "'Can'",
      pageStart: 48,
      pageEnd: 52,
      homeworkText: '49–52-betlardagi 2–7-mashqlar va Writing Activity.',
      subUnits: [
        { code: '10.1', title: "can / can't qobiliyatni ifodalash", pageStart: 48, pageEnd: 49 },
        { code: '10.2', title: 'So‘roq, qisqa javoblar va Writing', pageStart: 50, pageEnd: 52 },
      ],
    },
    {
      unitNumber: 11,
      code: 'Unit 11',
      title: 'Possessives',
      pageStart: 55,
      pageEnd: 59,
      homeworkText: '55–59-betlardagi 1–8-mashqlar va Writing Activity.',
      subUnits: [
        { code: '11.1', title: 'Egalik olmoshlari (my, your, his, her, its, our, their)', pageStart: 55, pageEnd: 56 },
        { code: '11.2', title: "Possessive case ('s / s') va Writing", pageStart: 57, pageEnd: 59 },
      ],
    },
    {
      unitNumber: 12,
      code: 'Unit 12',
      title: 'The Imperative',
      pageStart: 60,
      pageEnd: 62,
      homeworkText: '60–62-betlardagi 1–6-mashqlar.',
      subUnits: [
        { code: '12.1', title: 'Buyruq mayli (bo‘lishli va bo‘lishsiz)', pageStart: 60, pageEnd: 61 },
        { code: '12.2', title: 'Amaliy mashqlar', pageStart: 62, pageEnd: 62 },
      ],
    },
    {
      unitNumber: 13,
      code: 'Unit 13',
      title: 'Present Continuous',
      pageStart: 65,
      pageEnd: 69,
      homeworkText: '65–69-betlardagi 1–9-mashqlar va Writing Activity.',
      subUnits: [
        { code: '13.1', title: 'Darak va inkor shakllar, imlo qoidalari', pageStart: 65, pageEnd: 67 },
        { code: '13.2', title: 'So‘roq shakli, qisqa javoblar va Writing', pageStart: 68, pageEnd: 69 },
      ],
    },
    {
      unitNumber: 14,
      code: 'Unit 14',
      title: 'Present Simple',
      pageStart: 70,
      pageEnd: 78,
      homeworkText: '70–78-betlardagi 1–17-mashqlar va Writing Activity.',
      subUnits: [
        { code: '14.1', title: 'Darak va inkor shakllar, 3-shaxs birlik', pageStart: 70, pageEnd: 72 },
        { code: '14.2', title: 'So‘roq va qisqa javoblar', pageStart: 73, pageEnd: 74 },
        { code: '14.3', title: 'Present Simple vs Present Continuous', pageStart: 75, pageEnd: 78 },
      ],
    },
    {
      unitNumber: 15,
      code: 'Unit 15',
      title: 'Prepositions of Place',
      pageStart: 81,
      pageEnd: 84,
      homeworkText: '81–84-betlardagi 1–6-mashqlar va Writing Activity.',
      subUnits: [
        { code: '15.1', title: 'on, in, under, behind', pageStart: 81, pageEnd: 84 },
      ],
    },
    {
      unitNumber: 16,
      code: 'Unit 16',
      title: 'Prepositions of Time',
      pageStart: 85,
      pageEnd: 89,
      homeworkText: '85–89-betlardagi 1–10-mashqlar va Writing Activity.',
      subUnits: [
        { code: '16.1', title: 'in, at, on vaqt predloglari', pageStart: 85, pageEnd: 89 },
      ],
    },
    {
      unitNumber: 17,
      code: 'Unit 17',
      title: 'Who – What',
      pageStart: 90,
      pageEnd: 92,
      homeworkText: '90–92-betlardagi 1–6-mashqlar.',
      subUnits: [
        { code: '17.1', title: 'Who va What so‘roq so‘zlari', pageStart: 90, pageEnd: 92 },
      ],
    },
  ],
  revisions: [
    {
      id: 'pc-1',
      title: 'Progress Check 1 (Units 1–2) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 2,
      coversUnits: 'Units 1–2',
      pageStart: 13,
      pageEnd: 14,
      revisionPageStart: 95,
      revisionPageEnd: 96,
      revisionLabel: 'Revision 1',
    },
    {
      id: 'pc-2',
      title: 'Progress Check 2 (Units 3–4) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 4,
      coversUnits: 'Units 3–4',
      pageStart: 20,
      pageEnd: 21,
      revisionPageStart: 97,
      revisionPageEnd: 98,
      revisionLabel: 'Revision 2 (Units 1–4)',
    },
    {
      id: 'pc-3',
      title: 'Progress Check 3 (Units 5–6) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 6,
      coversUnits: 'Units 5–6',
      pageStart: 31,
      pageEnd: 32,
      revisionPageStart: 99,
      revisionPageEnd: 100,
      revisionLabel: 'Revision 3 (Units 1–6)',
    },
    {
      id: 'pc-4',
      title: 'Progress Check 4 (Units 7–8) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 8,
      coversUnits: 'Units 7–8',
      pageStart: 42,
      pageEnd: 43,
      revisionPageStart: 101,
      revisionPageEnd: 102,
      revisionLabel: 'Revision 4 (Units 1–8)',
    },
    {
      id: 'pc-5',
      title: 'Progress Check 5 (Units 9–10) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 10,
      coversUnits: 'Units 9–10',
      pageStart: 53,
      pageEnd: 54,
      revisionPageStart: 103,
      revisionPageEnd: 104,
      revisionLabel: 'Revision 5 (Units 1–10)',
    },
    {
      id: 'pc-6',
      title: 'Progress Check 6 (Units 11–12) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 12,
      coversUnits: 'Units 11–12',
      pageStart: 63,
      pageEnd: 64,
      revisionPageStart: 105,
      revisionPageEnd: 106,
      revisionLabel: 'Revision 6 (Units 1–12)',
    },
    {
      id: 'pc-7',
      title: 'Progress Check 7 (Units 13–14) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 14,
      coversUnits: 'Units 13–14',
      pageStart: 79,
      pageEnd: 80,
      revisionPageStart: 107,
      revisionPageEnd: 108,
      revisionLabel: 'Revision 7 (Units 1–14)',
    },
    {
      id: 'pc-8',
      title: 'Progress Check 8 (Units 15–17) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 17,
      coversUnits: 'Units 15–17',
      pageStart: 93,
      pageEnd: 94,
      revisionPageStart: 109,
      revisionPageEnd: 110,
      revisionLabel: 'Revision 8 (Units 1–17)',
    },
  ],
};

// ============================================================================
// 2. NEW ROUND-UP 1 (Students' Book)
// ============================================================================
const NEW_ROUND_UP_1: CatalogBookDefinition = {
  slug: 'new-round-up-1-sb',
  orderIndex: 2,
  title: "New Round-Up 1 (Students' Book)",
  shortTitle: 'Round-Up 1',
  series: 'New Round-Up',
  level: 'Beginner (A1)',
  category: 'grammar',
  bookRole: 'student_book',
  r2Key: 'catalog-books/new-round-up-1-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#EA580C',
  coverGradient: 'from-orange-500 to-amber-500',
  descriptionUz: 'A1 daraja grammatika kursi · 19 ta Unit, 9 ta Progress Check & Revision.',
  totalPrintedPages: 126,
  units: [
    {
      unitNumber: 1,
      code: 'Unit 1',
      title: 'A – An',
      pageStart: 3,
      pageEnd: 5,
      homeworkText: '3–5-betlardagi 1–3-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 2,
      code: 'Unit 2',
      title: 'Plurals',
      pageStart: 6,
      pageEnd: 11,
      homeworkText: '6–11-betlardagi 1–7-mashqlar.',
      subUnits: [
        { code: '2.1', title: 'Regular plurals (-s, -es, -ies, -ves)', pageStart: 6, pageEnd: 8 },
        { code: '2.2', title: 'Irregular plurals', pageStart: 9, pageEnd: 11 },
      ],
    },
    {
      unitNumber: 3,
      code: 'Unit 3',
      title: 'Personal Pronouns',
      pageStart: 14,
      pageEnd: 16,
      homeworkText: '14–16-betlardagi 1–4-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 4,
      code: 'Unit 4',
      title: "The verb 'to be'",
      pageStart: 17,
      pageEnd: 21,
      homeworkText: '17–21-betlardagi 1–7-mashqlar va Writing Activity.',
      subUnits: [
        { code: '4.1', title: 'Affirmative & Negative', pageStart: 17, pageEnd: 19 },
        { code: '4.2', title: 'Interrogative & Short Answers', pageStart: 20, pageEnd: 21 },
      ],
    },
    {
      unitNumber: 5,
      code: 'Unit 5',
      title: 'This / That – These / Those',
      pageStart: 24,
      pageEnd: 26,
      homeworkText: '24–26-betlardagi 1–3-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 6,
      code: 'Unit 6',
      title: 'There is / There are',
      pageStart: 27,
      pageEnd: 29,
      homeworkText: '27–29-betlardagi 1–3-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 7,
      code: 'Unit 7',
      title: 'Possessives',
      pageStart: 32,
      pageEnd: 36,
      homeworkText: '33–36-betlardagi 1–10-mashqlar.',
      subUnits: [
        { code: '7.1', title: "Possessive case ('s / s')", pageStart: 32, pageEnd: 33 },
        { code: '7.2', title: 'Possessive adjectives & pronouns', pageStart: 34, pageEnd: 36 },
      ],
    },
    {
      unitNumber: 8,
      code: 'Unit 8',
      title: "'Can'",
      pageStart: 37,
      pageEnd: 39,
      homeworkText: '37–39-betlardagi 1–4-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 9,
      code: 'Unit 9',
      title: 'The Imperative',
      pageStart: 42,
      pageEnd: 43,
      homeworkText: '42–43-betlardagi 1–3-mashqlar.',
      subUnits: [
        { code: '9.1', title: "Positive / Negative Imperative & Let's", pageStart: 42, pageEnd: 43 },
      ],
    },
    {
      unitNumber: 10,
      code: 'Unit 10',
      title: "'Have / Have got'",
      pageStart: 44,
      pageEnd: 49,
      homeworkText: '45–49-betlardagi 1–10-mashqlar.',
      subUnits: [
        { code: '10.1', title: 'Affirmative & Negative', pageStart: 44, pageEnd: 47 },
        { code: '10.2', title: 'Interrogative & Short Answers', pageStart: 48, pageEnd: 49 },
      ],
    },
    {
      unitNumber: 11,
      code: 'Unit 11',
      title: 'Present Simple',
      pageStart: 52,
      pageEnd: 58,
      homeworkText: '52–58-betlardagi 1–12-mashqlar va Writing Activity.',
      subUnits: [
        { code: '11.1', title: 'Affirmative, Spelling & Short answers', pageStart: 52, pageEnd: 54 },
        { code: '11.2', title: 'Negative & Questions', pageStart: 54, pageEnd: 58 },
      ],
    },
    {
      unitNumber: 12,
      code: 'Unit 12',
      title: 'Present Continuous',
      pageStart: 59,
      pageEnd: 66,
      homeworkText: '59–66-betlardagi 1–14-mashqlar va Writing Activity.',
      subUnits: [
        { code: '12.1', title: 'Affirmative & Spelling rules', pageStart: 59, pageEnd: 61 },
        { code: '12.2', title: 'Questions, Negative & Practice', pageStart: 62, pageEnd: 66 },
      ],
    },
    {
      unitNumber: 13,
      code: 'Unit 13',
      title: 'Present Simple – Present Continuous',
      pageStart: 70,
      pageEnd: 73,
      homeworkText: '70–73-betlardagi 1–6-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 14,
      code: 'Unit 14',
      title: 'Prepositions of Place',
      pageStart: 74,
      pageEnd: 77,
      homeworkText: '75–77-betlardagi 1–4-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 15,
      code: 'Unit 15',
      title: 'Prepositions of Time',
      pageStart: 81,
      pageEnd: 84,
      homeworkText: '81–84-betlardagi 1–8-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 16,
      code: 'Unit 16',
      title: 'Question Words',
      pageStart: 85,
      pageEnd: 87,
      homeworkText: '85–87-betlardagi 1–6-mashqlar.',
      subUnits: [
        { code: '16.1', title: 'What, Where, When, Who, Whose', pageStart: 85, pageEnd: 87 },
      ],
    },
    {
      unitNumber: 17,
      code: 'Unit 17',
      title: 'How much – How many',
      pageStart: 91,
      pageEnd: 93,
      homeworkText: '91–93-betlardagi 1–5-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 18,
      code: 'Unit 18',
      title: 'Some – Any',
      pageStart: 94,
      pageEnd: 96,
      homeworkText: '94–96-betlardagi 1–4-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 19,
      code: 'Unit 19',
      title: '-ing form / The to infinitive',
      pageStart: 97,
      pageEnd: 98,
      homeworkText: '97–98-betlardagi 1–4-mashqlar.',
      subUnits: [],
    },
  ],
  revisions: [
    {
      id: 'pc-1',
      title: 'Progress Check 1 (Units 1–2) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 2,
      coversUnits: 'Units 1–2',
      pageStart: 12,
      pageEnd: 13,
      revisionPageStart: 102,
      revisionPageEnd: 103,
      revisionLabel: 'Revision 1',
    },
    {
      id: 'pc-2',
      title: 'Progress Check 2 (Units 3–4) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 4,
      coversUnits: 'Units 3–4',
      pageStart: 22,
      pageEnd: 23,
      revisionPageStart: 104,
      revisionPageEnd: 105,
      revisionLabel: 'Revision 2 (Units 1–4)',
    },
    {
      id: 'pc-3',
      title: 'Progress Check 3 (Units 5–6) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 6,
      coversUnits: 'Units 5–6',
      pageStart: 30,
      pageEnd: 31,
      revisionPageStart: 106,
      revisionPageEnd: 107,
      revisionLabel: 'Revision 3 (Units 1–6)',
    },
    {
      id: 'pc-4',
      title: 'Progress Check 4 (Units 7–8) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 8,
      coversUnits: 'Units 7–8',
      pageStart: 40,
      pageEnd: 41,
      revisionPageStart: 108,
      revisionPageEnd: 110,
      revisionLabel: 'Revision 4 (Units 1–8)',
    },
    {
      id: 'pc-5',
      title: 'Progress Check 5 (Units 9–10) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 10,
      coversUnits: 'Units 9–10',
      pageStart: 50,
      pageEnd: 51,
      revisionPageStart: 111,
      revisionPageEnd: 113,
      revisionLabel: 'Revision 5 (Units 1–10)',
    },
    {
      id: 'pc-6',
      title: 'Progress Check 6 (Units 11–12) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 12,
      coversUnits: 'Units 11–12',
      pageStart: 67,
      pageEnd: 69,
      revisionPageStart: 114,
      revisionPageEnd: 116,
      revisionLabel: 'Revision 6 (Units 1–12)',
    },
    {
      id: 'pc-7',
      title: 'Progress Check 7 (Units 13–14) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 14,
      coversUnits: 'Units 13–14',
      pageStart: 78,
      pageEnd: 80,
      revisionPageStart: 117,
      revisionPageEnd: 119,
      revisionLabel: 'Revision 7 (Units 1–14)',
    },
    {
      id: 'pc-8',
      title: 'Progress Check 8 (Units 15–16) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 16,
      coversUnits: 'Units 15–16',
      pageStart: 88,
      pageEnd: 90,
      revisionPageStart: 120,
      revisionPageEnd: 122,
      revisionLabel: 'Revision 8 (Units 1–16)',
    },
    {
      id: 'pc-9',
      title: 'Progress Check 9 (Units 17–19) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 19,
      coversUnits: 'Units 17–19',
      pageStart: 99,
      pageEnd: 101,
      revisionPageStart: 123,
      revisionPageEnd: 126,
      revisionLabel: 'Revision 9 (Units 1–19)',
    },
  ],
};

// ============================================================================
// 3. NEW ROUND-UP 2 (Students' Book)
// ============================================================================
const NEW_ROUND_UP_2: CatalogBookDefinition = {
  slug: 'new-round-up-2-sb',
  orderIndex: 3,
  title: "New Round-Up 2 (Students' Book)",
  shortTitle: 'Round-Up 2',
  series: 'New Round-Up',
  level: 'Elementary (A1+ / A2)',
  category: 'grammar',
  bookRole: 'student_book',
  r2Key: 'catalog-books/new-round-up-2-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#D97706',
  coverGradient: 'from-amber-500 to-yellow-500',
  descriptionUz: 'Elementary grammatika darsligi · 22 ta Unit, 11 ta Progress Check & Revision.',
  totalPrintedPages: 157,
  units: [
    {
      unitNumber: 1,
      code: 'Unit 1',
      title: "Personal Pronouns – 'Be' – 'Have (got)' – 'Can'",
      pageStart: 3,
      pageEnd: 11,
      homeworkText: '3–11-betlardagi 1–17-mashqlar va Writing Activity.',
      subUnits: [
        { code: '1.1', title: 'Subject & Object Pronouns', pageStart: 3, pageEnd: 4 },
        { code: '1.2', title: "The verb 'to be'", pageStart: 4, pageEnd: 6 },
        { code: '1.3', title: "The verb 'have got'", pageStart: 6, pageEnd: 8 },
        { code: '1.4', title: "The verb 'can'", pageStart: 9, pageEnd: 11 },
      ],
    },
    {
      unitNumber: 2,
      code: 'Unit 2',
      title: 'Plurals – This / These – That / Those',
      pageStart: 12,
      pageEnd: 23,
      homeworkText: '12–23-betlardagi 1–17-mashqlar va Writing Activity.',
      subUnits: [
        { code: '2.1', title: 'Regular & Irregular Plurals', pageStart: 12, pageEnd: 16 },
        { code: '2.2', title: 'Uncountable Nouns & Partitives', pageStart: 17, pageEnd: 19 },
        { code: '2.3', title: 'This / These – That / Those', pageStart: 20, pageEnd: 23 },
      ],
    },
    {
      unitNumber: 3,
      code: 'Unit 3',
      title: 'Possessives',
      pageStart: 26,
      pageEnd: 30,
      homeworkText: '26–30-betlardagi 1–8-mashqlar va Writing Activity.',
      subUnits: [
        { code: '3.1', title: 'Possessive Adjectives & Pronouns', pageStart: 26, pageEnd: 27 },
        { code: '3.2', title: "Possessive Case ('s / s' / of) & Who's / Whose", pageStart: 27, pageEnd: 30 },
      ],
    },
    {
      unitNumber: 4,
      code: 'Unit 4',
      title: 'There is / There are – Some / Any',
      pageStart: 31,
      pageEnd: 35,
      homeworkText: '31–35-betlardagi 1–8-mashqlar va Writing Activity.',
      subUnits: [
        { code: '4.1', title: 'There is / There are', pageStart: 31, pageEnd: 33 },
        { code: '4.2', title: 'Some / Any', pageStart: 33, pageEnd: 35 },
      ],
    },
    {
      unitNumber: 5,
      code: 'Unit 5',
      title: 'Present Continuous',
      pageStart: 38,
      pageEnd: 43,
      homeworkText: '38–43-betlardagi 1–10-mashqlar va Writing Activity.',
      subUnits: [
        { code: '5.1', title: 'Affirmative, Negative & Spelling', pageStart: 38, pageEnd: 40 },
        { code: '5.2', title: 'Interrogative, Short Answers & Time Expressions', pageStart: 40, pageEnd: 43 },
      ],
    },
    {
      unitNumber: 6,
      code: 'Unit 6',
      title: 'Present Simple',
      pageStart: 44,
      pageEnd: 51,
      homeworkText: '45–51-betlardagi 1–14-mashqlar va Writing Activity.',
      subUnits: [
        { code: '6.1', title: 'Affirmative, Negative & Questions', pageStart: 44, pageEnd: 47 },
        { code: '6.2', title: 'Adverbs of frequency', pageStart: 47, pageEnd: 48 },
        { code: '6.3', title: 'Present Continuous vs Present Simple', pageStart: 49, pageEnd: 51 },
      ],
    },
    {
      unitNumber: 7,
      code: 'Unit 7',
      title: 'The Imperative',
      pageStart: 54,
      pageEnd: 55,
      homeworkText: '54–55-betlardagi 1–2-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 8,
      code: 'Unit 8',
      title: 'Prepositions of Place',
      pageStart: 56,
      pageEnd: 57,
      homeworkText: '56–57-betlardagi 1–3-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 9,
      code: 'Unit 9',
      title: 'Prepositions of Time',
      pageStart: 60,
      pageEnd: 62,
      homeworkText: '60–62-betlardagi 1–5-mashqlar va Writing Activity.',
      subUnits: [
        { code: '9.1', title: 'in, at, on', pageStart: 60, pageEnd: 61 },
        { code: '9.2', title: 'before / after', pageStart: 61, pageEnd: 62 },
      ],
    },
    {
      unitNumber: 10,
      code: 'Unit 10',
      title: 'How much – How many',
      pageStart: 63,
      pageEnd: 65,
      homeworkText: '63–65-betlardagi 1–4-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 11,
      code: 'Unit 11',
      title: "'Be going to'",
      pageStart: 68,
      pageEnd: 71,
      homeworkText: '68–71-betlardagi 1–6-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 12,
      code: 'Unit 12',
      title: 'Like / Love / Hate + -ing form – Want + to form',
      pageStart: 72,
      pageEnd: 75,
      homeworkText: '72–75-betlardagi 1–5-mashqlar va Writing Activity.',
      subUnits: [
        { code: '12.1', title: 'Like / Love / Hate + -ing', pageStart: 72, pageEnd: 73 },
        { code: '12.2', title: 'Want + to', pageStart: 74, pageEnd: 75 },
      ],
    },
    {
      unitNumber: 13,
      code: 'Unit 13',
      title: "Must – Mustn't – Have to – Shall – May",
      pageStart: 78,
      pageEnd: 83,
      homeworkText: '78–83-betlardagi 1–6-mashqlar va Writing Activities.',
      subUnits: [
        { code: '13.1', title: "Must / Mustn't", pageStart: 78, pageEnd: 79 },
        { code: '13.2', title: "Have to / Don't have to", pageStart: 80, pageEnd: 82 },
        { code: '13.3', title: 'Shall / May', pageStart: 82, pageEnd: 83 },
      ],
    },
    {
      unitNumber: 14,
      code: 'Unit 14',
      title: 'Past Simple (Was – Were)',
      pageStart: 84,
      pageEnd: 87,
      homeworkText: '84–87-betlardagi 1–5-mashqlar va Writing Activity.',
      subUnits: [
        { code: '14.1', title: 'Was / Were', pageStart: 84, pageEnd: 85 },
        { code: '14.2', title: 'There was / There were', pageStart: 86, pageEnd: 87 },
      ],
    },
    {
      unitNumber: 15,
      code: 'Unit 15',
      title: 'Past Simple (Had – Could)',
      pageStart: 90,
      pageEnd: 94,
      homeworkText: '90–94-betlardagi 1–7-mashqlar va Writing Activity.',
      subUnits: [
        { code: '15.1', title: 'Had', pageStart: 90, pageEnd: 92 },
        { code: '15.2', title: 'Could', pageStart: 93, pageEnd: 94 },
      ],
    },
    {
      unitNumber: 16,
      code: 'Unit 16',
      title: 'Past Simple (Regular Verbs)',
      pageStart: 95,
      pageEnd: 101,
      homeworkText: '96–101-betlardagi 1–12-mashqlar va Writing Activity.',
      subUnits: [
        { code: '16.1', title: 'Affirmative, Spelling & Pronunciation', pageStart: 95, pageEnd: 97 },
        { code: '16.2', title: 'Negative & Interrogative', pageStart: 98, pageEnd: 101 },
      ],
    },
    {
      unitNumber: 17,
      code: 'Unit 17',
      title: 'Past Simple (Irregular Verbs)',
      pageStart: 104,
      pageEnd: 109,
      homeworkText: '104–109-betlardagi 1–11-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 18,
      code: 'Unit 18',
      title: 'Simple Future',
      pageStart: 110,
      pageEnd: 113,
      homeworkText: '110–113-betlardagi 1–5-mashqlar va Writing Activity.',
      subUnits: [
        { code: '18.1', title: "Will / Won't", pageStart: 110, pageEnd: 112 },
        { code: '18.2', title: 'Will vs Be going to', pageStart: 112, pageEnd: 113 },
      ],
    },
    {
      unitNumber: 19,
      code: 'Unit 19',
      title: 'Question Words',
      pageStart: 116,
      pageEnd: 118,
      homeworkText: '116–118-betlardagi 1–3-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 20,
      code: 'Unit 20',
      title: 'Adjectives – Adverbs of manner',
      pageStart: 119,
      pageEnd: 121,
      homeworkText: '119–121-betlardagi 1–6-mashqlar va Writing Activity.',
      subUnits: [
        { code: '20.1', title: 'Adjectives', pageStart: 119, pageEnd: 119 },
        { code: '20.2', title: 'Adverbs of manner', pageStart: 120, pageEnd: 121 },
      ],
    },
    {
      unitNumber: 21,
      code: 'Unit 21',
      title: 'Comparisons',
      pageStart: 124,
      pageEnd: 128,
      homeworkText: '125–128-betlardagi 1–9-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 22,
      code: 'Unit 22',
      title: 'And – But – Or – Because',
      pageStart: 129,
      pageEnd: 131,
      homeworkText: '129–131-betlardagi 1–4-mashqlar va Writing Activity.',
      subUnits: [],
    },
  ],
  revisions: [
    {
      id: 'pc-1',
      title: 'Progress Check 1 (Units 1–2) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 2,
      coversUnits: 'Units 1–2',
      pageStart: 24,
      pageEnd: 25,
      revisionPageStart: 134,
      revisionPageEnd: 135,
      revisionLabel: 'Revision 1',
    },
    {
      id: 'pc-2',
      title: 'Progress Check 2 (Units 3–4) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 4,
      coversUnits: 'Units 3–4',
      pageStart: 36,
      pageEnd: 37,
      revisionPageStart: 136,
      revisionPageEnd: 137,
      revisionLabel: 'Revision 2 (Units 1–4)',
    },
    {
      id: 'pc-3',
      title: 'Progress Check 3 (Units 5–6) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 6,
      coversUnits: 'Units 5–6',
      pageStart: 52,
      pageEnd: 53,
      revisionPageStart: 138,
      revisionPageEnd: 139,
      revisionLabel: 'Revision 3 (Units 1–6)',
    },
    {
      id: 'pc-4',
      title: 'Progress Check 4 (Units 7–8) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 8,
      coversUnits: 'Units 7–8',
      pageStart: 58,
      pageEnd: 59,
      revisionPageStart: 140,
      revisionPageEnd: 141,
      revisionLabel: 'Revision 4 (Units 1–8)',
    },
    {
      id: 'pc-5',
      title: 'Progress Check 5 (Units 9–10) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 10,
      coversUnits: 'Units 9–10',
      pageStart: 66,
      pageEnd: 67,
      revisionPageStart: 142,
      revisionPageEnd: 143,
      revisionLabel: 'Revision 5 (Units 1–10)',
    },
    {
      id: 'pc-6',
      title: 'Progress Check 6 (Units 11–12) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 12,
      coversUnits: 'Units 11–12',
      pageStart: 76,
      pageEnd: 77,
      revisionPageStart: 144,
      revisionPageEnd: 145,
      revisionLabel: 'Revision 6 (Units 1–12)',
    },
    {
      id: 'pc-7',
      title: 'Progress Check 7 (Units 13–14) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 14,
      coversUnits: 'Units 13–14',
      pageStart: 88,
      pageEnd: 89,
      revisionPageStart: 146,
      revisionPageEnd: 147,
      revisionLabel: 'Revision 7 (Units 1–14)',
    },
    {
      id: 'pc-8',
      title: 'Progress Check 8 (Units 15–16) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 16,
      coversUnits: 'Units 15–16',
      pageStart: 102,
      pageEnd: 103,
      revisionPageStart: 148,
      revisionPageEnd: 149,
      revisionLabel: 'Revision 8 (Units 1–16)',
    },
    {
      id: 'pc-9',
      title: 'Progress Check 9 (Units 17–18) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 18,
      coversUnits: 'Units 17–18',
      pageStart: 114,
      pageEnd: 115,
      revisionPageStart: 150,
      revisionPageEnd: 151,
      revisionLabel: 'Revision 9 (Units 1–18)',
    },
    {
      id: 'pc-10',
      title: 'Progress Check 10 (Units 19–20) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 20,
      coversUnits: 'Units 19–20',
      pageStart: 122,
      pageEnd: 123,
      revisionPageStart: 152,
      revisionPageEnd: 154,
      revisionLabel: 'Revision 10 (Units 1–20)',
    },
    {
      id: 'pc-11',
      title: 'Progress Check 11 (Units 21–22) — Takrorlash va Test',
      kind: 'progress_check',
      afterUnitNumber: 22,
      coversUnits: 'Units 21–22',
      pageStart: 132,
      pageEnd: 133,
      revisionPageStart: 155,
      revisionPageEnd: 157,
      revisionLabel: 'Revision 11 (Units 1–22)',
    },
  ],
};

// ============================================================================
// 4. GRAMMARWAY 1 (Student's Book)
// ============================================================================
const GRAMMARWAY_1: CatalogBookDefinition = {
  slug: 'grammarway-1-sb',
  orderIndex: 4,
  title: "Grammarway 1 (Student's Book)",
  shortTitle: 'Grammarway 1',
  series: 'Grammarway',
  level: 'Beginner / Elementary (A1)',
  category: 'grammar',
  bookRole: 'student_book',
  r2Key: 'catalog-books/grammarway-1-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#059669',
  coverGradient: 'from-emerald-600 to-teal-500',
  descriptionUz: 'Tizimli ingliz tili grammatikasi · 20 ta Unit va 4 ta yirik Revision testlari.',
  totalPrintedPages: 125,
  units: [
    {
      unitNumber: 1,
      code: 'Unit 1',
      title: 'Plurals / Countables – Uncountables',
      pageStart: 6,
      pageEnd: 10,
      homeworkText: '6–10-betlardagi 1–11-mashqlar va Writing Activity.',
      subUnits: [
        { code: '1.1', title: 'Plural Number & Irregular Plurals', pageStart: 6, pageEnd: 8 },
        { code: '1.2', title: 'Countable – Uncountable Nouns & Partitives', pageStart: 8, pageEnd: 10 },
      ],
    },
    {
      unitNumber: 2,
      code: 'Unit 2',
      title: 'Subject Personal Pronouns / The Verb "To Be"',
      pageStart: 11,
      pageEnd: 15,
      homeworkText: '11–15-betlardagi 1–11-mashqlar va Writing Activity.',
      subUnits: [
        { code: '2.1', title: 'Subject Personal Pronouns', pageStart: 11, pageEnd: 11 },
        { code: '2.2', title: 'The Verb "To Be"', pageStart: 12, pageEnd: 15 },
      ],
    },
    {
      unitNumber: 3,
      code: 'Unit 3',
      title: 'Articles (A/An – The) / This – That – These – Those',
      pageStart: 16,
      pageEnd: 20,
      homeworkText: '16–20-betlardagi 1–11-mashqlar.',
      subUnits: [
        { code: '3.1', title: 'Indefinite & Definite Articles (a/an, the)', pageStart: 16, pageEnd: 18 },
        { code: '3.2', title: 'This / That / These / Those', pageStart: 19, pageEnd: 20 },
      ],
    },
    {
      unitNumber: 4,
      code: 'Unit 4',
      title: 'The Verbs "Have Got" – "Can"',
      pageStart: 21,
      pageEnd: 25,
      homeworkText: '21–25-betlardagi 1–10-mashqlar va Writing Activities.',
      subUnits: [
        { code: '4.1', title: '"Have (got)"', pageStart: 21, pageEnd: 23 },
        { code: '4.2', title: '"Can"', pageStart: 24, pageEnd: 25 },
      ],
    },
    {
      unitNumber: 5,
      code: 'Unit 5',
      title: 'Possessives',
      pageStart: 26,
      pageEnd: 31,
      homeworkText: '27–31-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '5.1', title: "Possessive Case ('s / s' / of)", pageStart: 26, pageEnd: 27 },
        { code: '5.2', title: 'Possessive Adjectives & Pronouns', pageStart: 28, pageEnd: 31 },
      ],
    },
    {
      unitNumber: 6,
      code: 'Unit 6',
      title: 'Present Continuous',
      pageStart: 34,
      pageEnd: 38,
      homeworkText: '34–38-betlardagi 1–14-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 7,
      code: 'Unit 7',
      title: 'Object Pronouns / The Imperative',
      pageStart: 39,
      pageEnd: 41,
      homeworkText: '39–41-betlardagi 1–9-mashqlar va Writing Activity.',
      subUnits: [
        { code: '7.1', title: 'Object Pronouns', pageStart: 39, pageEnd: 39 },
        { code: '7.2', title: 'The Imperative', pageStart: 40, pageEnd: 41 },
      ],
    },
    {
      unitNumber: 8,
      code: 'Unit 8',
      title: 'There is – Are / Some – Any – No',
      pageStart: 42,
      pageEnd: 46,
      homeworkText: '42–46-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '8.1', title: 'There is / There are', pageStart: 42, pageEnd: 42 },
        { code: '8.2', title: 'Some / Any / No & Somebody / Something / Somewhere', pageStart: 43, pageEnd: 46 },
      ],
    },
    {
      unitNumber: 9,
      code: 'Unit 9',
      title: 'Present Simple',
      pageStart: 47,
      pageEnd: 53,
      homeworkText: '47–53-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '9.1', title: 'Form, Spelling, Pronunciation & Adverbs of Frequency', pageStart: 47, pageEnd: 50 },
        { code: '9.2', title: 'Present Simple vs Present Continuous & Non-Continuous Verbs', pageStart: 51, pageEnd: 53 },
      ],
    },
    {
      unitNumber: 10,
      code: 'Unit 10',
      title: 'A lot of – Much – Many / (A) little – (A) few',
      pageStart: 54,
      pageEnd: 57,
      homeworkText: '54–57-betlardagi 1–11-mashqlar va Writing Activity.',
      subUnits: [
        { code: '10.1', title: 'A lot of – Much – Many', pageStart: 54, pageEnd: 55 },
        { code: '10.2', title: 'A little / Little – A few / Few', pageStart: 56, pageEnd: 57 },
      ],
    },
    {
      unitNumber: 11,
      code: 'Unit 11',
      title: 'Past Simple (Was/Were – Had)',
      pageStart: 60,
      pageEnd: 65,
      homeworkText: '60–65-betlardagi 1–13-mashqlar va Writing Activity.',
      subUnits: [
        { code: '11.1', title: 'Was / Were & There was / There were', pageStart: 60, pageEnd: 62 },
        { code: '11.2', title: 'Had', pageStart: 63, pageEnd: 65 },
      ],
    },
    {
      unitNumber: 12,
      code: 'Unit 12',
      title: 'Past Simple (Regular / Irregular Verbs)',
      pageStart: 66,
      pageEnd: 71,
      homeworkText: '66–71-betlardagi 1–15-mashqlar va Writing Activity.',
      subUnits: [],
    },
    {
      unitNumber: 13,
      code: 'Unit 13',
      title: 'Present Perfect',
      pageStart: 72,
      pageEnd: 77,
      homeworkText: '73–77-betlardagi 1–17-mashqlar va Writing Activity.',
      subUnits: [
        { code: '13.1', title: 'Form, Use & Time Expressions', pageStart: 72, pageEnd: 75 },
        { code: '13.2', title: 'Past Simple vs Present Perfect', pageStart: 75, pageEnd: 77 },
      ],
    },
    {
      unitNumber: 14,
      code: 'Unit 14',
      title: 'Prepositions (Time – Place – Movement)',
      pageStart: 78,
      pageEnd: 83,
      homeworkText: '78–83-betlardagi 1–11-mashqlar va Writing Activities.',
      subUnits: [
        { code: '14.1', title: 'Prepositions of Time', pageStart: 78, pageEnd: 79 },
        { code: '14.2', title: 'Prepositions of Place', pageStart: 80, pageEnd: 81 },
        { code: '14.3', title: 'Prepositions of Movement', pageStart: 82, pageEnd: 83 },
      ],
    },
    {
      unitNumber: 15,
      code: 'Unit 15',
      title: 'The Future (Will – Be Going to – Present Continuous)',
      pageStart: 84,
      pageEnd: 89,
      homeworkText: '84–89-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '15.1', title: 'Future Simple (Will)', pageStart: 84, pageEnd: 86 },
        { code: '15.2', title: 'Be going to vs Will vs Present Continuous', pageStart: 86, pageEnd: 89 },
      ],
    },
    {
      unitNumber: 16,
      code: 'Unit 16',
      title: 'Adjectives / Adverbs / Comparisons',
      pageStart: 92,
      pageEnd: 97,
      homeworkText: '92–97-betlardagi 1–19-mashqlar va Writing Activity.',
      subUnits: [
        { code: '16.1', title: 'Adjectives & Adverbs', pageStart: 92, pageEnd: 93 },
        { code: '16.2', title: 'Comparisons', pageStart: 94, pageEnd: 97 },
      ],
    },
    {
      unitNumber: 17,
      code: 'Unit 17',
      title: 'Questions',
      pageStart: 98,
      pageEnd: 105,
      homeworkText: '98–105-betlardagi 1–23-mashqlar va Writing Activity.',
      subUnits: [
        { code: '17.1', title: 'Yes/No & Wh-questions', pageStart: 98, pageEnd: 99 },
        { code: '17.2', title: 'Subject / Object Questions', pageStart: 100, pageEnd: 102 },
        { code: '17.3', title: 'Question Tags', pageStart: 103, pageEnd: 105 },
      ],
    },
    {
      unitNumber: 18,
      code: 'Unit 18',
      title: 'Modal Verbs',
      pageStart: 106,
      pageEnd: 113,
      homeworkText: '106–113-betlardagi 1–23-mashqlar va Writing Activity.',
      subUnits: [
        { code: '18.1', title: 'Can / Could / May', pageStart: 106, pageEnd: 108 },
        { code: '18.2', title: "Must / Mustn't / Needn't", pageStart: 109, pageEnd: 111 },
        { code: '18.3', title: 'Shall / Will', pageStart: 112, pageEnd: 113 },
      ],
    },
    {
      unitNumber: 19,
      code: 'Unit 19',
      title: 'Infinitive / The "-ing form" / Too – Enough',
      pageStart: 114,
      pageEnd: 119,
      homeworkText: '114–119-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '19.1', title: 'The Infinitive & Too / Enough', pageStart: 114, pageEnd: 115 },
        { code: '19.2', title: 'The "-ing form" & Too many / Too much', pageStart: 116, pageEnd: 119 },
      ],
    },
    {
      unitNumber: 20,
      code: 'Unit 20',
      title: 'Both / Neither – All / None',
      pageStart: 120,
      pageEnd: 122,
      homeworkText: '120–122-betlardagi 1–7-mashqlar va Writing Activity.',
      subUnits: [],
    },
  ],
  revisions: [
    {
      id: 'rev-1',
      title: 'Revision 1 (Units 1–5) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 5,
      coversUnits: 'Units 1–5',
      pageStart: 32,
      pageEnd: 33,
    },
    {
      id: 'rev-2',
      title: 'Revision 2 (Units 1–10) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 10,
      coversUnits: 'Units 1–10',
      pageStart: 58,
      pageEnd: 59,
    },
    {
      id: 'rev-3',
      title: 'Revision 3 (Units 1–15) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 15,
      coversUnits: 'Units 1–15',
      pageStart: 90,
      pageEnd: 91,
    },
    {
      id: 'rev-4',
      title: 'Revision 4 (Units 1–20) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 20,
      coversUnits: 'Units 1–20',
      pageStart: 123,
      pageEnd: 125,
    },
  ],
};

// ============================================================================
// 5. GRAMMARWAY 2 (with answers)
// ============================================================================
const GRAMMARWAY_2: CatalogBookDefinition = {
  slug: 'grammarway-2-sb',
  orderIndex: 5,
  title: 'Grammarway 2 (with answers)',
  shortTitle: 'Grammarway 2',
  series: 'Grammarway',
  level: 'Elementary / Pre-Int (A2)',
  category: 'grammar',
  bookRole: 'student_book',
  r2Key: 'catalog-books/grammarway-2-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#0D9488',
  coverGradient: 'from-teal-600 to-cyan-600',
  descriptionUz: 'A2–B1 grammatika kursi (javoblar bilan) · 20 ta Unit va 4 ta Revision testi.',
  totalPrintedPages: 151,
  units: [
    {
      unitNumber: 1,
      code: 'Unit 1',
      title: 'Present Continuous – Present Simple',
      pageStart: 6,
      pageEnd: 13,
      homeworkText: '6–13-betlardagi 1–17-mashqlar va Writing Activity.',
      subUnits: [
        { code: '1.1', title: 'Present Continuous', pageStart: 6, pageEnd: 7 },
        { code: '1.2', title: 'Present Simple & Adverbs of Frequency', pageStart: 8, pageEnd: 10 },
        { code: '1.3', title: 'Present Simple vs Present Continuous & Non-Continuous Verbs', pageStart: 11, pageEnd: 13 },
      ],
    },
    {
      unitNumber: 2,
      code: 'Unit 2',
      title: 'Past Simple – Used to',
      pageStart: 14,
      pageEnd: 19,
      homeworkText: '14–19-betlardagi 1–14-mashqlar va Writing Activity.',
      subUnits: [
        { code: '2.1', title: 'Past Simple (Regular & Irregular Verbs)', pageStart: 14, pageEnd: 17 },
        { code: '2.2', title: 'Used to', pageStart: 18, pageEnd: 19 },
      ],
    },
    {
      unitNumber: 3,
      code: 'Unit 3',
      title: 'Past Continuous',
      pageStart: 20,
      pageEnd: 25,
      homeworkText: '20–25-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '3.1', title: 'Past Continuous Form & Use', pageStart: 20, pageEnd: 22 },
        { code: '3.2', title: 'Past Continuous vs Past Simple', pageStart: 23, pageEnd: 25 },
      ],
    },
    {
      unitNumber: 4,
      code: 'Unit 4',
      title: 'Present Perfect Simple',
      pageStart: 26,
      pageEnd: 31,
      homeworkText: '26–31-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '4.1', title: 'Form, Use, Time Expressions & Have gone / Have been', pageStart: 26, pageEnd: 28 },
        { code: '4.2', title: 'Past Simple vs Present Perfect Simple', pageStart: 29, pageEnd: 31 },
      ],
    },
    {
      unitNumber: 5,
      code: 'Unit 5',
      title: 'The Future',
      pageStart: 32,
      pageEnd: 37,
      homeworkText: '33–37-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '5.1', title: 'Future Simple (Will / Shall)', pageStart: 32, pageEnd: 34 },
        { code: '5.2', title: 'Be Going To, Present Continuous & Present Simple', pageStart: 34, pageEnd: 37 },
      ],
    },
    {
      unitNumber: 6,
      code: 'Unit 6',
      title: 'Relatives',
      pageStart: 40,
      pageEnd: 45,
      homeworkText: '40–45-betlardagi 1–15-mashqlar va Writing Activity.',
      subUnits: [
        { code: '6.1', title: 'Relative Pronouns & Adverbs (who, which, whose, where, when, why)', pageStart: 40, pageEnd: 43 },
        { code: '6.2', title: 'Identifying / Non-Identifying Clauses', pageStart: 44, pageEnd: 45 },
      ],
    },
    {
      unitNumber: 7,
      code: 'Unit 7',
      title: 'Present Perfect Continuous',
      pageStart: 46,
      pageEnd: 51,
      homeworkText: '46–51-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '7.1', title: 'Form & Use', pageStart: 46, pageEnd: 48 },
        { code: '7.2', title: 'Present Perfect Continuous vs Present Perfect Simple', pageStart: 49, pageEnd: 51 },
      ],
    },
    {
      unitNumber: 8,
      code: 'Unit 8',
      title: 'Pronouns – Both/Neither – All/None – Possessives',
      pageStart: 52,
      pageEnd: 59,
      homeworkText: '52–59-betlardagi 1–22-mashqlar va Writing Activity.',
      subUnits: [
        { code: '8.1', title: 'Reflexive Pronouns & each other', pageStart: 52, pageEnd: 53 },
        { code: '8.2', title: 'Both/Neither, All/None, Both...and / Neither...nor', pageStart: 54, pageEnd: 56 },
        { code: '8.3', title: 'Possessives', pageStart: 57, pageEnd: 59 },
      ],
    },
    {
      unitNumber: 9,
      code: 'Unit 9',
      title: 'Modal Verbs I',
      pageStart: 60,
      pageEnd: 65,
      homeworkText: '60–65-betlardagi 1–15-mashqlar va Writing Activity.',
      subUnits: [
        { code: '9.1', title: "Must / Have to / Mustn't / Needn't", pageStart: 60, pageEnd: 61 },
        { code: '9.2', title: "Can / Could / Be able to & Must / Can't", pageStart: 62, pageEnd: 65 },
      ],
    },
    {
      unitNumber: 10,
      code: 'Unit 10',
      title: 'Infinitive – Too/Enough – The "-ing form"',
      pageStart: 66,
      pageEnd: 71,
      homeworkText: '66–71-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '10.1', title: 'The Infinitive & Subject of the Infinitive', pageStart: 66, pageEnd: 67 },
        { code: '10.2', title: 'Too / Enough & The "-ing form"', pageStart: 68, pageEnd: 71 },
      ],
    },
    {
      unitNumber: 11,
      code: 'Unit 11',
      title: 'Past Perfect Simple – Past Perfect Continuous',
      pageStart: 74,
      pageEnd: 79,
      homeworkText: '74–79-betlardagi 1–14-mashqlar va Writing Activity.',
      subUnits: [
        { code: '11.1', title: 'Past Perfect Simple', pageStart: 74, pageEnd: 76 },
        { code: '11.2', title: 'Past Perfect Continuous', pageStart: 77, pageEnd: 79 },
      ],
    },
    {
      unitNumber: 12,
      code: 'Unit 12',
      title: 'Modal Verbs II',
      pageStart: 80,
      pageEnd: 85,
      homeworkText: '80–85-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '12.1', title: 'May / Might / Could, Should / Ought to, Shall / Will', pageStart: 80, pageEnd: 81 },
        { code: '12.2', title: 'Functions of Modal Verbs', pageStart: 82, pageEnd: 85 },
      ],
    },
    {
      unitNumber: 13,
      code: 'Unit 13',
      title: 'The Passive',
      pageStart: 86,
      pageEnd: 91,
      homeworkText: '86–91-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '13.1', title: 'Form & Use', pageStart: 86, pageEnd: 87 },
        { code: '13.2', title: 'Turning Active into Passive', pageStart: 88, pageEnd: 91 },
      ],
    },
    {
      unitNumber: 14,
      code: 'Unit 14',
      title: 'Reported Speech',
      pageStart: 92,
      pageEnd: 99,
      homeworkText: '92–99-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '14.1', title: 'Say / Tell & Reported Statements', pageStart: 92, pageEnd: 94 },
        { code: '14.2', title: 'Reported Questions, Commands, Requests & Introductory Verbs', pageStart: 95, pageEnd: 99 },
      ],
    },
    {
      unitNumber: 15,
      code: 'Unit 15',
      title: 'Conditionals – Wishes',
      pageStart: 100,
      pageEnd: 107,
      homeworkText: '100–107-betlardagi 1–24-mashqlar va Writing Activity.',
      subUnits: [
        { code: '15.1', title: 'Type 1, 2, 3 Conditionals', pageStart: 100, pageEnd: 104 },
        { code: '15.2', title: 'Wishes (I wish / If only)', pageStart: 105, pageEnd: 107 },
      ],
    },
    {
      unitNumber: 16,
      code: 'Unit 16',
      title: 'Adjectives – Adverbs – Comparisons',
      pageStart: 110,
      pageEnd: 117,
      homeworkText: '110–117-betlardagi 1–24-mashqlar va Writing Activity.',
      subUnits: [
        { code: '16.1', title: 'Adjectives & Adverbs', pageStart: 110, pageEnd: 112 },
        { code: '16.2', title: 'Comparisons', pageStart: 113, pageEnd: 117 },
      ],
    },
    {
      unitNumber: 17,
      code: 'Unit 17',
      title: 'Nouns – Articles',
      pageStart: 118,
      pageEnd: 125,
      homeworkText: '119–125-betlardagi 1–21-mashqlar va Writing Activity.',
      subUnits: [
        { code: '17.1', title: 'The Plural & Countable / Uncountable Nouns', pageStart: 118, pageEnd: 121 },
        { code: '17.2', title: 'Indefinite & Definite Articles (a/an, the)', pageStart: 122, pageEnd: 125 },
      ],
    },
    {
      unitNumber: 18,
      code: 'Unit 18',
      title: 'Some/Any/No – A lot of/Much/Many – (A) little/(A) few',
      pageStart: 126,
      pageEnd: 131,
      homeworkText: '126–131-betlardagi 1–16-mashqlar va Writing Activity.',
      subUnits: [
        { code: '18.1', title: 'Some / Any / No & Derivatives', pageStart: 126, pageEnd: 128 },
        { code: '18.2', title: 'A lot of / Much / Many & (A) little / (A) few', pageStart: 128, pageEnd: 131 },
      ],
    },
    {
      unitNumber: 19,
      code: 'Unit 19',
      title: 'Questions',
      pageStart: 132,
      pageEnd: 139,
      homeworkText: '132–139-betlardagi 1–22-mashqlar va Writing Activity.',
      subUnits: [
        { code: '19.1', title: 'Yes/No, Negative & Wh-questions', pageStart: 132, pageEnd: 135 },
        { code: '19.2', title: 'Subject/Object Questions & Question Tags', pageStart: 136, pageEnd: 139 },
      ],
    },
    {
      unitNumber: 20,
      code: 'Unit 20',
      title: 'Prepositions – Linking Words',
      pageStart: 140,
      pageEnd: 147,
      homeworkText: '140–147-betlardagi 1–20-mashqlar.',
      subUnits: [
        { code: '20.1', title: 'Prepositions of Time, Place & Movement', pageStart: 140, pageEnd: 145 },
        { code: '20.2', title: 'Linking Words', pageStart: 146, pageEnd: 147 },
      ],
    },
  ],
  revisions: [
    {
      id: 'rev-1',
      title: 'Revision 1 (Units 1–5) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 5,
      coversUnits: 'Units 1–5',
      pageStart: 38,
      pageEnd: 39,
    },
    {
      id: 'rev-2',
      title: 'Revision 2 (Units 1–10) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 10,
      coversUnits: 'Units 1–10',
      pageStart: 72,
      pageEnd: 73,
    },
    {
      id: 'rev-3',
      title: 'Revision 3 (Units 1–15) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 15,
      coversUnits: 'Units 1–15',
      pageStart: 108,
      pageEnd: 109,
    },
    {
      id: 'rev-4',
      title: 'Revision 4 (Units 1–20) — Takrorlash va Test',
      kind: 'revision',
      afterUnitNumber: 20,
      coversUnits: 'Units 1–20',
      pageStart: 148,
      pageEnd: 151,
    },
  ],
};

// ============================================================================
// 6 & 7. LASER A1+ (Student's Book & Workbook)
// ============================================================================
const LASER_A1_PLUS_UNITS: CatalogUnitItem[] = [
  {
    unitNumber: 1,
    code: 'Unit 1',
    title: 'This is Me!',
    pageStart: 6,
    pageEnd: 13,
    sbPageStart: 6,
    sbPageEnd: 13,
    wbPageStart: 4,
    wbPageEnd: 9,
    homeworkText: 'WB 4–9-betlar.',
    subUnits: [
      { code: '1.1', title: 'Reading, Wordpower! (1) & Grammar 1: be, have/have got', pageStart: 6, pageEnd: 8, sbPageStart: 6, sbPageEnd: 8, wbPageStart: 4, wbPageEnd: 6 },
      { code: '1.2', title: 'Wordpower! (2): Family members, Listening, Speaking & Grammar 2: Possessives', pageStart: 9, pageEnd: 11, sbPageStart: 9, sbPageEnd: 11, wbPageStart: 7, wbPageEnd: 9 },
      { code: '1.3', title: 'Writing: Personal profile', pageStart: 12, pageEnd: 13, sbPageStart: 12, sbPageEnd: 13, wbPageStart: 9, wbPageEnd: 9 },
    ],
  },
  {
    unitNumber: 2,
    code: 'Unit 2',
    title: 'On the Farm!',
    pageStart: 14,
    pageEnd: 21,
    sbPageStart: 14,
    sbPageEnd: 21,
    wbPageStart: 10,
    wbPageEnd: 15,
    homeworkText: 'WB 10–15-betlar.',
    subUnits: [
      { code: '2.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present simple', pageStart: 14, pageEnd: 16, sbPageStart: 14, sbPageEnd: 16, wbPageStart: 10, wbPageEnd: 12 },
      { code: '2.2', title: 'Wordpower! (2): Time, Listening, Speaking & Grammar 2: Adverbs of frequency', pageStart: 17, pageEnd: 19, sbPageStart: 17, sbPageEnd: 19, wbPageStart: 13, wbPageEnd: 15 },
      { code: '2.3', title: 'Writing: Informal email (1)', pageStart: 20, pageEnd: 21, sbPageStart: 20, sbPageEnd: 21, wbPageStart: 15, wbPageEnd: 15 },
    ],
  },
  {
    unitNumber: 3,
    code: 'Unit 3',
    title: 'Going Shopping!',
    pageStart: 24,
    pageEnd: 31,
    sbPageStart: 24,
    sbPageEnd: 31,
    wbPageStart: 17,
    wbPageEnd: 22,
    homeworkText: 'WB 17–22-betlar.',
    subUnits: [
      { code: '3.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present continuous', pageStart: 24, pageEnd: 26, sbPageStart: 24, sbPageEnd: 26, wbPageStart: 17, wbPageEnd: 20 },
      { code: '3.2', title: 'Wordpower! (2): Size & shape, Listening, Speaking & Grammar 2: Pronouns', pageStart: 27, pageEnd: 29, sbPageStart: 27, sbPageEnd: 29, wbPageStart: 20, wbPageEnd: 22 },
      { code: '3.3', title: 'Writing: Description of a picture of people', pageStart: 30, pageEnd: 31, sbPageStart: 30, sbPageEnd: 31, wbPageStart: 22, wbPageEnd: 22 },
    ],
  },
  {
    unitNumber: 4,
    code: 'Unit 4',
    title: 'Read All About It!',
    pageStart: 32,
    pageEnd: 39,
    sbPageStart: 32,
    sbPageEnd: 39,
    wbPageStart: 23,
    wbPageEnd: 28,
    homeworkText: 'WB 23–28-betlar.',
    subUnits: [
      { code: '4.1', title: 'Reading, Wordpower! (1) & Grammar 1: Question words', pageStart: 32, pageEnd: 34, sbPageStart: 32, sbPageEnd: 34, wbPageStart: 23, wbPageEnd: 25 },
      { code: '4.2', title: 'Wordpower! (2): Ways of talking, Listening, Speaking & Grammar 2: too and very', pageStart: 35, pageEnd: 37, sbPageStart: 35, sbPageEnd: 37, wbPageStart: 26, wbPageEnd: 28 },
      { code: '4.3', title: 'Writing: Interview (dialogue) (1)', pageStart: 38, pageEnd: 39, sbPageStart: 38, sbPageEnd: 39, wbPageStart: 28, wbPageEnd: 28 },
    ],
  },
  {
    unitNumber: 5,
    code: 'Unit 5',
    title: 'The Travel Bug!',
    pageStart: 42,
    pageEnd: 49,
    sbPageStart: 42,
    sbPageEnd: 49,
    wbPageStart: 30,
    wbPageEnd: 35,
    homeworkText: 'WB 30–35-betlar.',
    subUnits: [
      { code: '5.1', title: 'Reading, Wordpower! (1) & Grammar 1: Past simple: basic irregular verbs', pageStart: 42, pageEnd: 44, sbPageStart: 42, sbPageEnd: 44, wbPageStart: 30, wbPageEnd: 32 },
      { code: '5.2', title: 'Wordpower! (2): Countries, Listening, Speaking & Grammar 2: Past simple: regular verbs and more irregular verbs', pageStart: 45, pageEnd: 47, sbPageStart: 45, sbPageEnd: 47, wbPageStart: 33, wbPageEnd: 35 },
      { code: '5.3', title: 'Writing: Blog post (1)', pageStart: 48, pageEnd: 49, sbPageStart: 48, sbPageEnd: 49, wbPageStart: 35, wbPageEnd: 35 },
    ],
  },
  {
    unitNumber: 6,
    code: 'Unit 6',
    title: 'Animal Magic!',
    pageStart: 50,
    pageEnd: 57,
    sbPageStart: 50,
    sbPageEnd: 57,
    wbPageStart: 36,
    wbPageEnd: 41,
    homeworkText: 'WB 36–41-betlar.',
    subUnits: [
      { code: '6.1', title: 'Reading, Wordpower! (1) & Grammar 1: Regular and irregular plurals', pageStart: 50, pageEnd: 52, sbPageStart: 50, sbPageEnd: 52, wbPageStart: 36, wbPageEnd: 38 },
      { code: '6.2', title: 'Wordpower! (2): Ways of moving, Listening, Speaking & Grammar 2: Articles', pageStart: 53, pageEnd: 55, sbPageStart: 53, sbPageEnd: 55, wbPageStart: 39, wbPageEnd: 41 },
      { code: '6.3', title: 'Writing: Note (giving instructions)', pageStart: 56, pageEnd: 57, sbPageStart: 56, sbPageEnd: 57, wbPageStart: 41, wbPageEnd: 41 },
    ],
  },
  {
    unitNumber: 7,
    code: 'Unit 7',
    title: 'At the Airport!',
    pageStart: 60,
    pageEnd: 67,
    sbPageStart: 60,
    sbPageEnd: 67,
    wbPageStart: 43,
    wbPageEnd: 48,
    homeworkText: 'WB 43–48-betlar.',
    subUnits: [
      { code: '7.1', title: 'Reading, Wordpower! (1) & Grammar 1: Countable and uncountable nouns', pageStart: 60, pageEnd: 62, sbPageStart: 60, sbPageEnd: 62, wbPageStart: 43, wbPageEnd: 45 },
      { code: '7.2', title: 'Wordpower! (2): Materials, Listening, Speaking & Grammar 2: Quantitative adjectives (some, any, many, much, a lot of, no)', pageStart: 63, pageEnd: 65, sbPageStart: 63, sbPageEnd: 65, wbPageStart: 46, wbPageEnd: 48 },
      { code: '7.3', title: 'Writing: Description of a scene', pageStart: 66, pageEnd: 67, sbPageStart: 66, sbPageEnd: 67, wbPageStart: 48, wbPageEnd: 48 },
    ],
  },
  {
    unitNumber: 8,
    code: 'Unit 8',
    title: 'Lucky Escapes!',
    pageStart: 68,
    pageEnd: 75,
    sbPageStart: 68,
    sbPageEnd: 75,
    wbPageStart: 49,
    wbPageEnd: 54,
    homeworkText: 'WB 49–54-betlar.',
    subUnits: [
      { code: '8.1', title: 'Reading, Wordpower! (1) & Grammar 1: Past continuous', pageStart: 68, pageEnd: 70, sbPageStart: 68, sbPageEnd: 70, wbPageStart: 49, wbPageEnd: 51 },
      { code: '8.2', title: 'Wordpower! (2): Gestures, Listening, Speaking & Grammar 2: Short answer forms', pageStart: 71, pageEnd: 73, sbPageStart: 71, sbPageEnd: 73, wbPageStart: 52, wbPageEnd: 54 },
      { code: '8.3', title: 'Writing: Story', pageStart: 74, pageEnd: 75, sbPageStart: 74, sbPageEnd: 75, wbPageStart: 54, wbPageEnd: 54 },
    ],
  },
  {
    unitNumber: 9,
    code: 'Unit 9',
    title: 'Friends and Family!',
    pageStart: 78,
    pageEnd: 85,
    sbPageStart: 78,
    sbPageEnd: 85,
    wbPageStart: 56,
    wbPageEnd: 61,
    homeworkText: 'WB 56–61-betlar.',
    subUnits: [
      { code: '9.1', title: 'Reading, Wordpower! (1) & Grammar 1: can and could', pageStart: 78, pageEnd: 80, sbPageStart: 78, sbPageEnd: 80, wbPageStart: 56, wbPageEnd: 58 },
      { code: '9.2', title: 'Wordpower! (2): Feelings, Listening, Speaking & Grammar 2: should, must and have to', pageStart: 81, pageEnd: 83, sbPageStart: 81, sbPageEnd: 83, wbPageStart: 59, wbPageEnd: 61 },
      { code: '9.3', title: 'Writing: Set of household rules', pageStart: 84, pageEnd: 85, sbPageStart: 84, sbPageEnd: 85, wbPageStart: 61, wbPageEnd: 61 },
    ],
  },
  {
    unitNumber: 10,
    code: 'Unit 10',
    title: 'Being the Best!',
    pageStart: 86,
    pageEnd: 93,
    sbPageStart: 86,
    sbPageEnd: 93,
    wbPageStart: 62,
    wbPageEnd: 67,
    homeworkText: 'WB 62–67-betlar.',
    subUnits: [
      { code: '10.1', title: 'Reading, Wordpower! (1) & Grammar 1: Comparatives', pageStart: 86, pageEnd: 88, sbPageStart: 86, sbPageEnd: 88, wbPageStart: 62, wbPageEnd: 64 },
      { code: '10.2', title: 'Wordpower! (2): Appearance, Listening, Speaking & Grammar 2: Superlatives', pageStart: 89, pageEnd: 91, sbPageStart: 89, sbPageEnd: 91, wbPageStart: 65, wbPageEnd: 67 },
      { code: '10.3', title: "Writing: Description (comparing people's appearance)", pageStart: 92, pageEnd: 93, sbPageStart: 92, sbPageEnd: 93, wbPageStart: 67, wbPageEnd: 67 },
    ],
  },
  {
    unitNumber: 11,
    code: 'Unit 11',
    title: 'Planning for Tomorrow!',
    pageStart: 96,
    pageEnd: 103,
    sbPageStart: 96,
    sbPageEnd: 103,
    wbPageStart: 69,
    wbPageEnd: 74,
    homeworkText: 'WB 69–74-betlar.',
    subUnits: [
      { code: '11.1', title: 'Reading, Wordpower! (1) & Grammar 1: be going to', pageStart: 96, pageEnd: 98, sbPageStart: 96, sbPageEnd: 98, wbPageStart: 69, wbPageEnd: 71 },
      { code: '11.2', title: 'Wordpower! (2): Quantity, Listening, Speaking & Grammar 2: will', pageStart: 99, pageEnd: 101, sbPageStart: 99, sbPageEnd: 101, wbPageStart: 72, wbPageEnd: 74 },
      { code: '11.3', title: 'Writing: Informal email (2)', pageStart: 102, pageEnd: 103, sbPageStart: 102, sbPageEnd: 103, wbPageStart: 74, wbPageEnd: 74 },
    ],
  },
  {
    unitNumber: 12,
    code: 'Unit 12',
    title: 'Lights! Camera! Action!',
    pageStart: 104,
    pageEnd: 111,
    sbPageStart: 104,
    sbPageEnd: 111,
    wbPageStart: 75,
    wbPageEnd: 80,
    homeworkText: 'WB 75–80-betlar.',
    subUnits: [
      { code: '12.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present continuous for future arrangements', pageStart: 104, pageEnd: 106, sbPageStart: 104, sbPageEnd: 106, wbPageStart: 75, wbPageEnd: 77 },
      { code: '12.2', title: 'Wordpower! (2): Places, Listening, Speaking & Grammar 2: Prepositions of time and place', pageStart: 107, pageEnd: 109, sbPageStart: 107, sbPageEnd: 109, wbPageStart: 78, wbPageEnd: 80 },
      { code: '12.3', title: 'Writing: Interview (dialogue) (2)', pageStart: 110, pageEnd: 111, sbPageStart: 110, sbPageEnd: 111, wbPageStart: 80, wbPageEnd: 80 },
    ],
  },
  {
    unitNumber: 13,
    code: 'Unit 13',
    title: 'Raising Money!',
    pageStart: 114,
    pageEnd: 121,
    sbPageStart: 114,
    sbPageEnd: 121,
    wbPageStart: 82,
    wbPageEnd: 87,
    homeworkText: 'WB 82–87-betlar.',
    subUnits: [
      { code: '13.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present perfect simple (ever, never)', pageStart: 114, pageEnd: 116, sbPageStart: 114, sbPageEnd: 116, wbPageStart: 82, wbPageEnd: 84 },
      { code: '13.2', title: 'Wordpower! (2): Position, Listening, Speaking & Grammar 2: Adverbs of manner', pageStart: 117, pageEnd: 119, sbPageStart: 117, sbPageEnd: 119, wbPageStart: 85, wbPageEnd: 87 },
      { code: '13.3', title: 'Writing: Blog post (2)', pageStart: 120, pageEnd: 121, sbPageStart: 120, sbPageEnd: 121, wbPageStart: 87, wbPageEnd: 87 },
    ],
  },
  {
    unitNumber: 14,
    code: 'Unit 14',
    title: 'Looking Ahead!',
    pageStart: 122,
    pageEnd: 129,
    sbPageStart: 122,
    sbPageEnd: 129,
    wbPageStart: 88,
    wbPageEnd: 93,
    homeworkText: 'WB 88–93-betlar.',
    subUnits: [
      { code: '14.1', title: 'Reading, Wordpower! (1) & Grammar 1: First conditional', pageStart: 122, pageEnd: 124, sbPageStart: 122, sbPageEnd: 124, wbPageStart: 88, wbPageEnd: 90 },
      { code: '14.2', title: 'Wordpower! (2): Directions, Listening, Speaking & Grammar 2: Adverbs of degree', pageStart: 125, pageEnd: 127, sbPageStart: 125, sbPageEnd: 127, wbPageStart: 91, wbPageEnd: 93 },
      { code: '14.3', title: 'Writing: Article', pageStart: 128, pageEnd: 129, sbPageStart: 128, sbPageEnd: 129, wbPageStart: 93, wbPageEnd: 93 },
    ],
  },
];

const LASER_A1_PLUS_REVISIONS: CatalogRevisionItem[] = [
  {
    id: 'rev-1-2',
    title: 'Revision Units 1–2 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 2,
    coversUnits: 'Units 1–2',
    pageStart: 22,
    pageEnd: 23,
    sbPageStart: 22,
    sbPageEnd: 23,
    wbPageStart: 16,
    wbPageEnd: 16,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-3-4',
    title: 'Revision Units 3–4 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 4,
    coversUnits: 'Units 3–4',
    pageStart: 40,
    pageEnd: 41,
    sbPageStart: 40,
    sbPageEnd: 41,
    wbPageStart: 29,
    wbPageEnd: 29,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-5-6',
    title: 'Revision Units 5–6 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 6,
    coversUnits: 'Units 5–6',
    pageStart: 58,
    pageEnd: 59,
    sbPageStart: 58,
    sbPageEnd: 59,
    wbPageStart: 42,
    wbPageEnd: 42,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-7-8',
    title: 'Revision Units 7–8 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 8,
    coversUnits: 'Units 7–8',
    pageStart: 76,
    pageEnd: 77,
    sbPageStart: 76,
    sbPageEnd: 77,
    wbPageStart: 55,
    wbPageEnd: 55,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-9-10',
    title: 'Revision Units 9–10 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 10,
    coversUnits: 'Units 9–10',
    pageStart: 94,
    pageEnd: 95,
    sbPageStart: 94,
    sbPageEnd: 95,
    wbPageStart: 68,
    wbPageEnd: 68,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-11-12',
    title: 'Revision Units 11–12 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 12,
    coversUnits: 'Units 11–12',
    pageStart: 112,
    pageEnd: 113,
    sbPageStart: 112,
    sbPageEnd: 113,
    wbPageStart: 81,
    wbPageEnd: 81,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-13-14',
    title: 'Revision Units 13–14 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 14,
    coversUnits: 'Units 13–14',
    pageStart: 130,
    pageEnd: 131,
    sbPageStart: 130,
    sbPageEnd: 131,
    wbPageStart: 94,
    wbPageEnd: 94,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'final-check',
    title: 'Final Check your progress! (Units 1–14) — Yakuniy Test',
    kind: 'final_check',
    afterUnitNumber: 14,
    coversUnits: 'Units 1–14',
    pageStart: 95,
    pageEnd: 95,
    wbPageStart: 95,
    wbPageEnd: 95,
    wbLabel: 'WB Final Check',
  },
];

function mapLaserUnitsForWorkbook(units: CatalogUnitItem[]): CatalogUnitItem[] {
  return units.map((u) => ({
    ...u,
    pageStart: u.wbPageStart ?? u.pageStart,
    pageEnd: u.wbPageEnd ?? u.pageEnd,
    subUnits: u.subUnits.map((su) => ({
      ...su,
      pageStart: su.wbPageStart ?? su.pageStart,
      pageEnd: su.wbPageEnd ?? su.pageEnd,
    })),
  }));
}

function mapLaserRevisionsForWorkbook(revisions: CatalogRevisionItem[]): CatalogRevisionItem[] {
  return revisions.map((r) => ({
    ...r,
    pageStart: r.wbPageStart ?? r.pageStart,
    pageEnd: r.wbPageEnd ?? r.pageEnd,
  }));
}

const LASER_A1_PLUS_SB: CatalogBookDefinition = {
  slug: 'laser-a1-plus-sb',
  orderIndex: 6,
  title: "Laser A1+ (Student's Book + Workbook)",
  shortTitle: 'Laser A1+ SB',
  series: 'Laser',
  level: 'A1+ (Elementary)',
  category: 'coursebook',
  bookRole: 'student_book',
  r2Key: 'catalog-books/laser-a1-plus-sb.pdf',
  pairedSlug: 'laser-a1-plus-wb',
  pairedR2Key: 'catalog-books/laser-a1-plus-wb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#2563EB',
  coverGradient: 'from-blue-600 to-indigo-600',
  descriptionUz: 'Asosiy kurs darsligi (SB + bog‘langan WB) · 14 ta Unit, 7 ta Revision va Final Check.',
  totalPrintedPages: 131,
  units: LASER_A1_PLUS_UNITS,
  revisions: LASER_A1_PLUS_REVISIONS,
};

const LASER_A1_PLUS_WB: CatalogBookDefinition = {
  slug: 'laser-a1-plus-wb',
  orderIndex: 7,
  title: 'Laser A1+ (Workbook)',
  shortTitle: 'Laser A1+ WB',
  series: 'Laser',
  level: 'A1+ (Elementary)',
  category: 'workbook',
  bookRole: 'workbook',
  r2Key: 'catalog-books/laser-a1-plus-wb.pdf',
  pairedSlug: 'laser-a1-plus-sb',
  pairedR2Key: 'catalog-books/laser-a1-plus-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#3B82F6',
  coverGradient: 'from-sky-600 to-blue-600',
  descriptionUz: 'Laser A1+ ish daftari (Workbook) · 14 ta Unit mashqlari, Check your progress va Final Test.',
  totalPrintedPages: 95,
  units: mapLaserUnitsForWorkbook(LASER_A1_PLUS_UNITS),
  revisions: mapLaserRevisionsForWorkbook(LASER_A1_PLUS_REVISIONS),
};

// ============================================================================
// 8 & 9. LASER A2 (Student's Book & Workbook)
// ============================================================================
const LASER_A2_UNITS: CatalogUnitItem[] = [
  {
    unitNumber: 1,
    code: 'Unit 1',
    title: 'The Youth of Today!',
    pageStart: 6,
    pageEnd: 13,
    sbPageStart: 6,
    sbPageEnd: 13,
    wbPageStart: 4,
    wbPageEnd: 9,
    homeworkText: 'WB 4–9-betlar.',
    subUnits: [
      { code: '1.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present simple', pageStart: 6, pageEnd: 8, sbPageStart: 6, sbPageEnd: 8, wbPageStart: 4, wbPageEnd: 6 },
      { code: '1.2', title: 'Wordpower! (2): Phrasal verbs, Listening, Speaking & Grammar 2: Present simple and present continuous', pageStart: 9, pageEnd: 11, sbPageStart: 9, sbPageEnd: 11, wbPageStart: 7, wbPageEnd: 8 },
      { code: '1.3', title: 'Writing: Profile (social networking site)', pageStart: 12, pageEnd: 13, sbPageStart: 12, sbPageEnd: 13, wbPageStart: 9, wbPageEnd: 9 },
    ],
  },
  {
    unitNumber: 2,
    code: 'Unit 2',
    title: 'Having Fun!',
    pageStart: 14,
    pageEnd: 21,
    sbPageStart: 14,
    sbPageEnd: 21,
    wbPageStart: 10,
    wbPageEnd: 15,
    homeworkText: 'WB 10–15-betlar.',
    subUnits: [
      { code: '2.1', title: 'Reading, Wordpower! (1) & Grammar 1: Past simple: regular and basic irregular forms', pageStart: 14, pageEnd: 16, sbPageStart: 14, sbPageEnd: 16, wbPageStart: 10, wbPageEnd: 12 },
      { code: '2.2', title: 'Wordpower! (2): Word formation, Listening, Speaking & Grammar 2: Past simple: further irregular forms', pageStart: 17, pageEnd: 19, sbPageStart: 17, sbPageEnd: 19, wbPageStart: 13, wbPageEnd: 14 },
      { code: '2.3', title: 'Writing: Informal email', pageStart: 20, pageEnd: 21, sbPageStart: 20, sbPageEnd: 21, wbPageStart: 15, wbPageEnd: 15 },
    ],
  },
  {
    unitNumber: 3,
    code: 'Unit 3',
    title: 'Tell me a Story!',
    pageStart: 24,
    pageEnd: 31,
    sbPageStart: 24,
    sbPageEnd: 31,
    wbPageStart: 17,
    wbPageEnd: 22,
    homeworkText: 'WB 17–22-betlar.',
    subUnits: [
      { code: '3.1', title: 'Reading, Wordpower! (1) & Grammar 1: Past simple and past continuous', pageStart: 24, pageEnd: 26, sbPageStart: 24, sbPageEnd: 26, wbPageStart: 17, wbPageEnd: 19 },
      { code: '3.2', title: 'Wordpower! (2): Prepositions, Listening, Speaking & Grammar 2: Imperative, infinitives, -ing form', pageStart: 27, pageEnd: 29, sbPageStart: 27, sbPageEnd: 29, wbPageStart: 20, wbPageEnd: 22 },
      { code: '3.3', title: 'Writing: Story', pageStart: 30, pageEnd: 31, sbPageStart: 30, sbPageEnd: 31, wbPageStart: 22, wbPageEnd: 22 },
    ],
  },
  {
    unitNumber: 4,
    code: 'Unit 4',
    title: "Let's Celebrate!",
    pageStart: 32,
    pageEnd: 39,
    sbPageStart: 32,
    sbPageEnd: 39,
    wbPageStart: 23,
    wbPageEnd: 28,
    homeworkText: 'WB 23–28-betlar.',
    subUnits: [
      { code: '4.1', title: 'Reading, Wordpower! (1) & Grammar 1: Present perfect simple 1 (already/yet/just)', pageStart: 32, pageEnd: 34, sbPageStart: 32, sbPageEnd: 34, wbPageStart: 23, wbPageEnd: 25 },
      { code: '4.2', title: 'Wordpower! (2): Adjectives (-ed/-ing), Listening, Speaking & Grammar 2: Present perfect simple 2 (ever/never)', pageStart: 35, pageEnd: 37, sbPageStart: 35, sbPageEnd: 37, wbPageStart: 26, wbPageEnd: 27 },
      { code: '4.3', title: 'Writing: Note to a friend', pageStart: 38, pageEnd: 39, sbPageStart: 38, sbPageEnd: 39, wbPageStart: 28, wbPageEnd: 28 },
    ],
  },
  {
    unitNumber: 5,
    code: 'Unit 5',
    title: 'Off we Go!',
    pageStart: 42,
    pageEnd: 49,
    sbPageStart: 42,
    sbPageEnd: 49,
    wbPageStart: 30,
    wbPageEnd: 35,
    homeworkText: 'WB 30–35-betlar.',
    subUnits: [
      { code: '5.1', title: 'Reading, Wordpower! (1) & Grammar 1: will and be going to', pageStart: 42, pageEnd: 44, sbPageStart: 42, sbPageEnd: 44, wbPageStart: 30, wbPageEnd: 32 },
      { code: '5.2', title: 'Wordpower! (2): Compound nouns, Listening, Speaking & Grammar 2: Present simple and present continuous for the future', pageStart: 45, pageEnd: 47, sbPageStart: 45, sbPageEnd: 47, wbPageStart: 33, wbPageEnd: 35 },
      { code: '5.3', title: 'Writing: Postcard', pageStart: 48, pageEnd: 49, sbPageStart: 48, sbPageEnd: 49, wbPageStart: 35, wbPageEnd: 35 },
    ],
  },
  {
    unitNumber: 6,
    code: 'Unit 6',
    title: 'Doing it Right!',
    pageStart: 50,
    pageEnd: 57,
    sbPageStart: 50,
    sbPageEnd: 57,
    wbPageStart: 36,
    wbPageEnd: 41,
    homeworkText: 'WB 36–41-betlar.',
    subUnits: [
      { code: '6.1', title: 'Reading, Wordpower! (1) & Grammar 1: Modals 1 (ability, permission, obligation, advice)', pageStart: 50, pageEnd: 52, sbPageStart: 50, sbPageEnd: 52, wbPageStart: 36, wbPageEnd: 38 },
      { code: '6.2', title: 'Wordpower! (2): Word patterns, Listening, Speaking & Grammar 2: Modals 2 (possibility and probability)', pageStart: 53, pageEnd: 55, sbPageStart: 53, sbPageEnd: 55, wbPageStart: 39, wbPageEnd: 40 },
      { code: '6.3', title: 'Writing: Letter giving advice', pageStart: 56, pageEnd: 57, sbPageStart: 56, sbPageEnd: 57, wbPageStart: 41, wbPageEnd: 41 },
    ],
  },
  {
    unitNumber: 7,
    code: 'Unit 7',
    title: 'Make it, Build it!',
    pageStart: 60,
    pageEnd: 67,
    sbPageStart: 60,
    sbPageEnd: 67,
    wbPageStart: 43,
    wbPageEnd: 48,
    homeworkText: 'WB 43–48-betlar.',
    subUnits: [
      { code: '7.1', title: 'Reading, Wordpower! (1) & Grammar 1: The passive 1', pageStart: 60, pageEnd: 62, sbPageStart: 60, sbPageEnd: 62, wbPageStart: 43, wbPageEnd: 45 },
      { code: '7.2', title: 'Wordpower! (2): Compound nouns, Listening, Speaking & Grammar 2: The passive 2: using by', pageStart: 63, pageEnd: 65, sbPageStart: 63, sbPageEnd: 65, wbPageStart: 46, wbPageEnd: 47 },
      { code: '7.3', title: 'Writing: Advert', pageStart: 66, pageEnd: 67, sbPageStart: 66, sbPageEnd: 67, wbPageStart: 48, wbPageEnd: 48 },
    ],
  },
  {
    unitNumber: 8,
    code: 'Unit 8',
    title: 'Weird World!',
    pageStart: 68,
    pageEnd: 75,
    sbPageStart: 68,
    sbPageEnd: 75,
    wbPageStart: 49,
    wbPageEnd: 54,
    homeworkText: 'WB 49–54-betlar.',
    subUnits: [
      { code: '8.1', title: 'Reading, Wordpower! (1) & Grammar 1: Articles 1', pageStart: 68, pageEnd: 70, sbPageStart: 68, sbPageEnd: 70, wbPageStart: 49, wbPageEnd: 51 },
      { code: '8.2', title: 'Wordpower! (2): Word formation, Listening, Speaking & Grammar 2: Countable and uncountable nouns 1', pageStart: 71, pageEnd: 73, sbPageStart: 71, sbPageEnd: 73, wbPageStart: 52, wbPageEnd: 53 },
      { code: '8.3', title: 'Writing: Description of a local place', pageStart: 74, pageEnd: 75, sbPageStart: 74, sbPageEnd: 75, wbPageStart: 54, wbPageEnd: 54 },
    ],
  },
  {
    unitNumber: 9,
    code: 'Unit 9',
    title: 'Want any more?',
    pageStart: 78,
    pageEnd: 85,
    sbPageStart: 78,
    sbPageEnd: 85,
    wbPageStart: 56,
    wbPageEnd: 61,
    homeworkText: 'WB 56–61-betlar.',
    subUnits: [
      { code: '9.1', title: 'Reading, Wordpower! (1) & Grammar 1: Countable and uncountable nouns 2', pageStart: 78, pageEnd: 80, sbPageStart: 78, sbPageEnd: 80, wbPageStart: 56, wbPageEnd: 58 },
      { code: '9.2', title: 'Wordpower! (2): Prepositions, Listening, Speaking & Grammar 2: Clauses and connectives', pageStart: 81, pageEnd: 83, sbPageStart: 81, sbPageEnd: 83, wbPageStart: 59, wbPageEnd: 61 },
      { code: '9.3', title: 'Writing: Recipe', pageStart: 84, pageEnd: 85, sbPageStart: 84, sbPageEnd: 85, wbPageStart: 61, wbPageEnd: 61 },
    ],
  },
  {
    unitNumber: 10,
    code: 'Unit 10',
    title: 'All Sorts of People!',
    pageStart: 86,
    pageEnd: 93,
    sbPageStart: 86,
    sbPageEnd: 93,
    wbPageStart: 62,
    wbPageEnd: 67,
    homeworkText: 'WB 62–67-betlar.',
    subUnits: [
      { code: '10.1', title: 'Reading, Wordpower! (1) & Grammar 1: Articles 2', pageStart: 86, pageEnd: 88, sbPageStart: 86, sbPageEnd: 88, wbPageStart: 62, wbPageEnd: 64 },
      { code: '10.2', title: 'Wordpower! (2): Word formation, Listening, Speaking & Grammar 2: Adjectives and adverbs', pageStart: 89, pageEnd: 91, sbPageStart: 89, sbPageEnd: 91, wbPageStart: 65, wbPageEnd: 66 },
      { code: '10.3', title: 'Writing: Description of a person', pageStart: 92, pageEnd: 93, sbPageStart: 92, sbPageEnd: 93, wbPageStart: 67, wbPageEnd: 67 },
    ],
  },
  {
    unitNumber: 11,
    code: 'Unit 11',
    title: 'Looking Good!',
    pageStart: 96,
    pageEnd: 103,
    sbPageStart: 96,
    sbPageEnd: 103,
    wbPageStart: 69,
    wbPageEnd: 74,
    homeworkText: 'WB 69–74-betlar.',
    subUnits: [
      { code: '11.1', title: 'Reading, Wordpower! (1) & Grammar 1: Comparatives', pageStart: 96, pageEnd: 98, sbPageStart: 96, sbPageEnd: 98, wbPageStart: 69, wbPageEnd: 71 },
      { code: '11.2', title: 'Wordpower! (2): Phrasal verbs, Listening, Speaking & Grammar 2: Comparatives and superlatives', pageStart: 99, pageEnd: 101, sbPageStart: 99, sbPageEnd: 101, wbPageStart: 72, wbPageEnd: 74 },
      { code: '11.3', title: 'Writing: Poster (fashion show)', pageStart: 102, pageEnd: 103, sbPageStart: 102, sbPageEnd: 103, wbPageStart: 74, wbPageEnd: 74 },
    ],
  },
  {
    unitNumber: 12,
    code: 'Unit 12',
    title: "It's a Goal!",
    pageStart: 104,
    pageEnd: 111,
    sbPageStart: 104,
    sbPageEnd: 111,
    wbPageStart: 75,
    wbPageEnd: 80,
    homeworkText: 'WB 75–80-betlar.',
    subUnits: [
      { code: '12.1', title: 'Reading, Wordpower! (1) & Grammar 1: Zero and first conditional', pageStart: 104, pageEnd: 106, sbPageStart: 104, sbPageEnd: 106, wbPageStart: 75, wbPageEnd: 77 },
      { code: '12.2', title: 'Wordpower! (2): Collocations, Listening, Speaking & Grammar 2: Second conditional', pageStart: 107, pageEnd: 109, sbPageStart: 107, sbPageEnd: 109, wbPageStart: 78, wbPageEnd: 79 },
      { code: '12.3', title: 'Writing: Description of a sport', pageStart: 110, pageEnd: 111, sbPageStart: 110, sbPageEnd: 111, wbPageStart: 80, wbPageEnd: 80 },
    ],
  },
  {
    unitNumber: 13,
    code: 'Unit 13',
    title: 'Right Time, Right Place!',
    pageStart: 114,
    pageEnd: 121,
    sbPageStart: 114,
    sbPageEnd: 121,
    wbPageStart: 82,
    wbPageEnd: 87,
    homeworkText: 'WB 82–87-betlar.',
    subUnits: [
      { code: '13.1', title: 'Reading, Wordpower! (1) & Grammar 1: Prepositions of time and place', pageStart: 114, pageEnd: 116, sbPageStart: 114, sbPageEnd: 116, wbPageStart: 82, wbPageEnd: 84 },
      { code: '13.2', title: 'Wordpower! (2): Collocations, Listening, Speaking & Grammar 2: Present perfect simple 3 (for/since)', pageStart: 117, pageEnd: 119, sbPageStart: 117, sbPageEnd: 119, wbPageStart: 85, wbPageEnd: 87 },
      { code: '13.3', title: 'Writing: Informal email', pageStart: 120, pageEnd: 121, sbPageStart: 120, sbPageEnd: 121, wbPageStart: 87, wbPageEnd: 87 },
    ],
  },
  {
    unitNumber: 14,
    code: 'Unit 14',
    title: 'Words and Pictures!',
    pageStart: 122,
    pageEnd: 129,
    sbPageStart: 122,
    sbPageEnd: 129,
    wbPageStart: 88,
    wbPageEnd: 93,
    homeworkText: 'WB 88–93-betlar.',
    subUnits: [
      { code: '14.1', title: 'Reading, Wordpower! (1) & Grammar 1: Relative clauses', pageStart: 122, pageEnd: 124, sbPageStart: 122, sbPageEnd: 124, wbPageStart: 88, wbPageEnd: 90 },
      { code: '14.2', title: 'Wordpower! (2): Negative prefixes, Listening, Speaking & Grammar 2: Question tags', pageStart: 125, pageEnd: 127, sbPageStart: 125, sbPageEnd: 127, wbPageStart: 91, wbPageEnd: 92 },
      { code: '14.3', title: "Writing: Article (young people's magazine)", pageStart: 128, pageEnd: 129, sbPageStart: 128, sbPageEnd: 129, wbPageStart: 93, wbPageEnd: 93 },
    ],
  },
];

const LASER_A2_REVISIONS: CatalogRevisionItem[] = [
  {
    id: 'rev-1-2',
    title: 'Revision Units 1–2 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 2,
    coversUnits: 'Units 1–2',
    pageStart: 22,
    pageEnd: 23,
    sbPageStart: 22,
    sbPageEnd: 23,
    wbPageStart: 16,
    wbPageEnd: 16,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-3-4',
    title: 'Revision Units 3–4 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 4,
    coversUnits: 'Units 3–4',
    pageStart: 40,
    pageEnd: 41,
    sbPageStart: 40,
    sbPageEnd: 41,
    wbPageStart: 29,
    wbPageEnd: 29,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-5-6',
    title: 'Revision Units 5–6 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 6,
    coversUnits: 'Units 5–6',
    pageStart: 58,
    pageEnd: 59,
    sbPageStart: 58,
    sbPageEnd: 59,
    wbPageStart: 42,
    wbPageEnd: 42,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-7-8',
    title: 'Revision Units 7–8 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 8,
    coversUnits: 'Units 7–8',
    pageStart: 76,
    pageEnd: 77,
    sbPageStart: 76,
    sbPageEnd: 77,
    wbPageStart: 55,
    wbPageEnd: 55,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-9-10',
    title: 'Revision Units 9–10 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 10,
    coversUnits: 'Units 9–10',
    pageStart: 94,
    pageEnd: 95,
    sbPageStart: 94,
    sbPageEnd: 95,
    wbPageStart: 68,
    wbPageEnd: 68,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-11-12',
    title: 'Revision Units 11–12 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 12,
    coversUnits: 'Units 11–12',
    pageStart: 112,
    pageEnd: 113,
    sbPageStart: 112,
    sbPageEnd: 113,
    wbPageStart: 81,
    wbPageEnd: 81,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'rev-13-14',
    title: 'Revision Units 13–14 — Takrorlash va Test',
    kind: 'revision',
    afterUnitNumber: 14,
    coversUnits: 'Units 13–14',
    pageStart: 130,
    pageEnd: 131,
    sbPageStart: 130,
    sbPageEnd: 131,
    wbPageStart: 94,
    wbPageEnd: 94,
    wbLabel: 'WB Check your progress!',
  },
  {
    id: 'final-check',
    title: 'Final Check your progress! (Units 1–14) — Yakuniy Test',
    kind: 'final_check',
    afterUnitNumber: 14,
    coversUnits: 'Units 1–14',
    pageStart: 95,
    pageEnd: 95,
    wbPageStart: 95,
    wbPageEnd: 95,
    wbLabel: 'WB Final Check',
  },
];

const LASER_A2_SB: CatalogBookDefinition = {
  slug: 'laser-a2-sb',
  orderIndex: 8,
  title: "Laser A2 (Student's Book + Workbook)",
  shortTitle: 'Laser A2 SB',
  series: 'Laser',
  level: 'A2 (Pre-Intermediate)',
  category: 'coursebook',
  bookRole: 'student_book',
  r2Key: 'catalog-books/laser-a2-sb.pdf',
  pairedSlug: 'laser-a2-wb',
  pairedR2Key: 'catalog-books/laser-a2-wb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#4F46E5',
  coverGradient: 'from-indigo-600 to-violet-600',
  descriptionUz: 'Asosiy kurs darsligi (SB + bog‘langan WB) · 14 ta Unit, 7 ta Revision va Final Check.',
  totalPrintedPages: 131,
  units: LASER_A2_UNITS,
  revisions: LASER_A2_REVISIONS,
};

const LASER_A2_WB: CatalogBookDefinition = {
  slug: 'laser-a2-wb',
  orderIndex: 9,
  title: 'Laser A2 (Workbook)',
  shortTitle: 'Laser A2 WB',
  series: 'Laser',
  level: 'A2 (Pre-Intermediate)',
  category: 'workbook',
  bookRole: 'workbook',
  r2Key: 'catalog-books/laser-a2-wb.pdf',
  pairedSlug: 'laser-a2-sb',
  pairedR2Key: 'catalog-books/laser-a2-sb.pdf',
  defaultPageOffset: 0,
  coverAccent: '#6366F1',
  coverGradient: 'from-violet-600 to-purple-600',
  descriptionUz: 'Laser A2 ish daftari (Workbook) · 14 ta Unit mashqlari, Check your progress va Final Test.',
  totalPrintedPages: 95,
  units: mapLaserUnitsForWorkbook(LASER_A2_UNITS),
  revisions: mapLaserRevisionsForWorkbook(LASER_A2_REVISIONS),
};

// ============================================================================
// 10. YU. GOLITSINSKIY — GRAMMATIKA: SBORNIK UPRAJNENIY (7-nashr)
// ============================================================================
const GOLITSINSKIY_7TH: CatalogBookDefinition = {
  slug: 'golitsinskiy-7th',
  orderIndex: 10,
  title: 'Yu. Golitsinskiy — Grammatika: Sbornik uprajneniy (7-nashr)',
  shortTitle: 'Golitsinskiy (7-nashr)',
  series: 'Golitsinskiy',
  level: 'A1–B2 (Mashqlar to‘plami)',
  category: 'practice',
  bookRole: 'grammar_book',
  r2Key: 'catalog-books/golitsinskiy-7th.pdf',
  defaultPageOffset: 0,
  coverAccent: '#7C3AED',
  coverGradient: 'from-purple-600 to-fuchsia-600',
  descriptionUz: 'Klassik grammatika mashqlar to‘plami · 17 ta Bo‘lim (567 ta mashq) va nazorat testlari.',
  totalPrintedPages: 455,
  units: [
    {
      unitNumber: 1,
      code: 'Bo‘lim 1',
      title: 'Артикль (Articles)',
      pageStart: 5,
      pageEnd: 70,
      homeworkText: '1–88-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 2,
      code: 'Bo‘lim 2',
      title: 'Существительное (Nouns — Plural & Possessive Case)',
      pageStart: 71,
      pageEnd: 78,
      homeworkText: '89–101-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 3,
      code: 'Bo‘lim 3',
      title: 'Местоимения some, any, no, every и их производные',
      pageStart: 79,
      pageEnd: 94,
      homeworkText: '102–121-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 4,
      code: 'Bo‘lim 4',
      title: 'Much, many, (a) little, (a) few',
      pageStart: 95,
      pageEnd: 100,
      homeworkText: '122–130-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 5,
      code: 'Bo‘lim 5',
      title: 'Степени сравнения прилагательных (Degrees of Comparison)',
      pageStart: 101,
      pageEnd: 110,
      homeworkText: '131–143-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 6,
      code: 'Bo‘lim 6',
      title: 'Предлоги (Prepositions of Place, Time & Direction)',
      pageStart: 111,
      pageEnd: 127,
      homeworkText: '144–162-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 7,
      code: 'Bo‘lim 7',
      title: 'Употребление времен (Tenses — Active Voice)',
      pageStart: 128,
      pageEnd: 233,
      homeworkText: '163–279-mashqlar (7.1–7.6 kichik bo‘limlar bo‘yicha).',
      subUnits: [
        { code: '7.1', title: 'to be (Present, Past, Future Simple)', pageStart: 128, pageEnd: 135, exercisesNote: '163–171-mashqlar' },
        { code: '7.2', title: 'Present Continuous & Present Simple', pageStart: 136, pageEnd: 150, exercisesNote: '172–188-mashqlar' },
        { code: '7.3', title: 'Future Simple & Conditional/Time clauses', pageStart: 151, pageEnd: 159, exercisesNote: '189–198-mashqlar' },
        { code: '7.4', title: 'Past Simple & Past Continuous', pageStart: 159, pageEnd: 184, exercisesNote: '199–227-mashqlar' },
        { code: '7.5', title: 'Present Perfect & Past Perfect', pageStart: 184, pageEnd: 208, exercisesNote: '228–256-mashqlar' },
        { code: '7.6', title: 'Future Continuous, Future Perfect, Present Perfect Continuous & Future-in-the-Past', pageStart: 209, pageEnd: 233, exercisesNote: '257–279-mashqlar' },
      ],
    },
    {
      unitNumber: 8,
      code: 'Bo‘lim 8',
      title: 'Passive Voice (Stradatelniy zalog)',
      pageStart: 234,
      pageEnd: 255,
      homeworkText: '280–309-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 9,
      code: 'Bo‘lim 9',
      title: 'Согласование времен. Косвенная речь (Sequence of Tenses & Reported Speech)',
      pageStart: 256,
      pageEnd: 293,
      homeworkText: '310–365-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 10,
      code: 'Bo‘lim 10',
      title: 'Инфинитив (Infinitive)',
      pageStart: 294,
      pageEnd: 304,
      homeworkText: '366–376-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 11,
      code: 'Bo‘lim 11',
      title: 'Причастие (Participle)',
      pageStart: 305,
      pageEnd: 324,
      homeworkText: '377–398-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 12,
      code: 'Bo‘lim 12',
      title: 'Герундий (Gerund)',
      pageStart: 325,
      pageEnd: 345,
      homeworkText: '399–425-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 13,
      code: 'Bo‘lim 13',
      title: 'Причастие, герундий и отглагольное существительное',
      pageStart: 346,
      pageEnd: 351,
      homeworkText: '426–431-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 14,
      code: 'Bo‘lim 14',
      title: 'Сложное дополнение (Complex Object)',
      pageStart: 352,
      pageEnd: 373,
      homeworkText: '432–462-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 15,
      code: 'Bo‘lim 15',
      title: 'Сложное подлежащее (Complex Subject)',
      pageStart: 374,
      pageEnd: 381,
      homeworkText: '463–469-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 16,
      code: 'Bo‘lim 16',
      title: 'Условные предложения. Сослагательное наклонение после "I wish"',
      pageStart: 382,
      pageEnd: 398,
      homeworkText: '470–492-mashqlar.',
      subUnits: [],
    },
    {
      unitNumber: 17,
      code: 'Bo‘lim 17',
      title: 'Модальные глаголы (Modal Verbs)',
      pageStart: 399,
      pageEnd: 450,
      homeworkText: '493–567-mashqlar.',
      subUnits: [],
    },
  ],
  revisions: [
    {
      id: 'control-exercises',
      title: 'Контрольные упражнения — Takrorlash va Nazorat Testlari',
      kind: 'control_test',
      afterUnitNumber: 17,
      coversUnits: 'Bo‘limlar 1–17',
      pageStart: 451,
      pageEnd: 455,
      homeworkText: '1–3-nazorat mashqlari.',
    },
  ],
};

// ============================================================================
// MASTER EXPORT: ALL 10 CANONICAL BOOKS
// ============================================================================
export const CATALOG_BOOKS: readonly CatalogBookDefinition[] = [
  NEW_ROUND_UP_STARTER,
  NEW_ROUND_UP_1,
  NEW_ROUND_UP_2,
  GRAMMARWAY_1,
  GRAMMARWAY_2,
  LASER_A1_PLUS_SB,
  LASER_A1_PLUS_WB,
  LASER_A2_SB,
  LASER_A2_WB,
  GOLITSINSKIY_7TH,
] as const;

export const ALLOWED_CATALOG_R2_KEYS: ReadonlySet<string> = new Set(
  CATALOG_BOOKS.map((b) => b.r2Key)
);

export const CATALOG_BOOKS_BY_SLUG: ReadonlyMap<string, CatalogBookDefinition> = new Map(
  CATALOG_BOOKS.map((b) => [b.slug, b])
);

export const CATALOG_BOOKS_BY_R2_KEY: ReadonlyMap<string, CatalogBookDefinition> = new Map(
  CATALOG_BOOKS.map((b) => [b.r2Key, b])
);

export function getCatalogBookBySlug(slug: string | null | undefined): CatalogBookDefinition | null {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean) return null;
  return CATALOG_BOOKS_BY_SLUG.get(clean) || null;
}

export function getCatalogBookByR2Key(r2Key: string | null | undefined): CatalogBookDefinition | null {
  const clean = String(r2Key || '').trim().replace(/^\/+/, '');
  if (!clean) return null;
  return CATALOG_BOOKS_BY_R2_KEY.get(clean) || null;
}

export function getPairedCatalogBook(slug: string | null | undefined): CatalogBookDefinition | null {
  const book = getCatalogBookBySlug(slug);
  if (!book?.pairedSlug) return null;
  return getCatalogBookBySlug(book.pairedSlug);
}

/**
 * Computes actual PDF page index from a printed textbook page and book page_offset.
 * Clamped safely to >= 1 so pdf.js / renderer never receives page 0 or negative.
 */
export function computePdfPage(printedPage: number, pageOffset: number = 0): number {
  const base = Number.isFinite(Number(printedPage)) ? Math.floor(Number(printedPage)) : 1;
  const off = Number.isFinite(Number(pageOffset)) ? Math.floor(Number(pageOffset)) : 0;
  return Math.max(1, base + off);
}

/**
 * Inverse calculation: estimates the printed page number from the open PDF page and offset.
 */
export function computePrintedPage(pdfPage: number, pageOffset: number = 0): number {
  const p = Number.isFinite(Number(pdfPage)) ? Math.floor(Number(pdfPage)) : 1;
  const off = Number.isFinite(Number(pageOffset)) ? Math.floor(Number(pageOffset)) : 0;
  return Math.max(1, p - off);
}

/**
 * Validates page_offset within a safe range (-100..200).
 */
export function clampCatalogPageOffset(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 0;
  return Math.max(-100, Math.min(200, n));
}

/**
 * Converts a CatalogBookDefinition into `book_unit_kits`-compatible rows so
 * existing Homework, Journal, Roadmap and AI features consume real textbook data
 * seamlessly without losing any sub-unit, WB page range, homework, or revision.
 */
export function buildCatalogUnitKits(
  bookId: string,
  book: CatalogBookDefinition
): Array<Record<string, any>> {
  return book.units.map((u) => {
    const unitRevisions = book.revisions.filter((r) => r.afterUnitNumber === u.unitNumber);
    const fullTitle = `${u.code}: ${u.title}`;
    const pageSummary =
      u.sbPageStart && u.wbPageStart
        ? `SB: ${u.sbPageStart}–${u.sbPageEnd}-betlar · WB: ${u.wbPageStart}–${u.wbPageEnd}-betlar`
        : `${u.pageStart}–${u.pageEnd}-betlar`;

    return {
      book_id: bookId,
      unit_number: u.unitNumber,
      unit_title: fullTitle,
      page_start: u.pageStart,
      page_end: u.pageEnd,
      page_range: `${u.pageStart}–${u.pageEnd}`,
      sb_page_start: u.sbPageStart ?? null,
      sb_page_end: u.sbPageEnd ?? null,
      wb_page_start: u.wbPageStart ?? null,
      wb_page_end: u.wbPageEnd ?? null,
      homework_text: u.homeworkText,
      summary_uz: `${book.shortTitle} · ${fullTitle} (${pageSummary}). Uyga vazifa: ${u.homeworkText}`,
      sub_units: u.subUnits.map((su) => ({
        code: su.code,
        title: su.title,
        pageStart: su.pageStart,
        pageEnd: su.pageEnd,
        sbPageStart: su.sbPageStart ?? null,
        sbPageEnd: su.sbPageEnd ?? null,
        wbPageStart: su.wbPageStart ?? null,
        wbPageEnd: su.wbPageEnd ?? null,
        exercisesNote: su.exercisesNote || '',
      })),
      revisions_after: unitRevisions,
      recommended_test_types: [
        'grammar_practice',
        'vocabulary_match',
        'reading_quiz',
        'speaking_prompts',
      ],
      frozen_homework_json: {
        catalogSlug: book.slug,
        unitNumber: u.unitNumber,
        unitCode: u.code,
        unitTitle: u.title,
        pageRange: `${u.pageStart}-${u.pageEnd}`,
        sbPageStart: u.sbPageStart ?? null,
        sbPageEnd: u.sbPageEnd ?? null,
        wbPageStart: u.wbPageStart ?? null,
        wbPageEnd: u.wbPageEnd ?? null,
        homeworkText: u.homeworkText,
        sub_units: u.subUnits,
        revisions_after: unitRevisions,
      },
      frozen_vocab_json: [],
    };
  });
}

export interface ReaderUnitContext {
  catalogSlug: string;
  bookTitle: string;
  bookRole: 'student_book' | 'workbook' | 'grammar_book';
  unitNumber?: number | null;
  unitCode?: string;
  unitTitle?: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  wbPageStart?: number | null;
  wbPageEnd?: number | null;
  sbPageStart?: number | null;
  sbPageEnd?: number | null;
  homeworkText?: string;
  subUnits?: CatalogSubUnit[];
  revisionTitle?: string;
  pageOffset?: number;
}

/**
 * Resolves the active Unit (or Revision) context for any printed page of a catalog book,
 * enabling BookAiSidePanel to stay synchronized even as the teacher turns pages in Reader.
 */
export function resolveUnitContextForPrintedPage(
  book: CatalogBookDefinition | null,
  printedPage: number,
  pageOffset: number = 0
): ReaderUnitContext | null {
  if (!book) return null;
  const page = Math.max(1, Math.floor(Number(printedPage) || 1));

  // Check revisions first for exact match
  const matchedRevision = book.revisions.find(
    (r) =>
      (page >= r.pageStart && page <= r.pageEnd) ||
      (r.revisionPageStart &&
        r.revisionPageEnd &&
        page >= r.revisionPageStart &&
        page <= r.revisionPageEnd)
  );
  if (matchedRevision) {
    return {
      catalogSlug: book.slug,
      bookTitle: book.title,
      bookRole: book.bookRole,
      unitNumber: matchedRevision.afterUnitNumber,
      unitCode: matchedRevision.coversUnits,
      unitTitle: matchedRevision.title,
      printedPageStart: matchedRevision.pageStart,
      printedPageEnd: matchedRevision.pageEnd,
      wbPageStart: matchedRevision.wbPageStart ?? null,
      wbPageEnd: matchedRevision.wbPageEnd ?? null,
      sbPageStart: matchedRevision.sbPageStart ?? null,
      sbPageEnd: matchedRevision.sbPageEnd ?? null,
      homeworkText:
        matchedRevision.homeworkText ||
        (matchedRevision.wbPageStart
          ? `${matchedRevision.wbLabel || 'WB'}: ${matchedRevision.wbPageStart}-bet.`
          : `${matchedRevision.coversUnits} takrorlash va nazorat testi.`),
      subUnits: [],
      revisionTitle: matchedRevision.title,
      pageOffset,
    };
  }

  const matchedUnit = book.units.find((u) => page >= u.pageStart && page <= u.pageEnd);
  if (matchedUnit) {
    return {
      catalogSlug: book.slug,
      bookTitle: book.title,
      bookRole: book.bookRole,
      unitNumber: matchedUnit.unitNumber,
      unitCode: matchedUnit.code,
      unitTitle: `${matchedUnit.code}: ${matchedUnit.title}`,
      printedPageStart: matchedUnit.pageStart,
      printedPageEnd: matchedUnit.pageEnd,
      wbPageStart: matchedUnit.wbPageStart ?? null,
      wbPageEnd: matchedUnit.wbPageEnd ?? null,
      sbPageStart: matchedUnit.sbPageStart ?? null,
      sbPageEnd: matchedUnit.sbPageEnd ?? null,
      homeworkText: matchedUnit.homeworkText,
      subUnits: matchedUnit.subUnits,
      pageOffset,
    };
  }

  return {
    catalogSlug: book.slug,
    bookTitle: book.title,
    bookRole: book.bookRole,
    pageOffset,
  };
}
