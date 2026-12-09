export interface HomeworkAiReview {
  vocabPct: number | null;
  accuracyPct: number | null;
  scorePct: number | null;
  weakAreas: string[];
  mistakes: string[];
  recommendations: string[];
  matchedWords: string[];
  missedWords: string[];
  summary: string;
  reviewedAt: string;
}

export interface HomeworkSubmissionAttachment {
  url: string;
  storagePath: string;
  kind: 'image' | 'audio' | 'file';
  fileName: string;
}

export interface HomeworkSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  studentAvatar: string;
  submittedAt: string;
  status: 'submitted' | 'reviewed' | 'late' | 'pending';
  textAnswer: string;
  testAnswers: Array<{ question: string; studentAnswer: string; correctAnswer?: string; isCorrect?: boolean }>;
  audioUrl: string;
  audioStoragePath: string;
  attachments: HomeworkSubmissionAttachment[];
  score: number | null;
  teacherNote: string;
  aiReview: HomeworkAiReview | null;
}

export type HomeworkCategory = 'course_lesson' | 'extra_library';

export interface NormalizedHomeworkQuestion {
  id: string;
  type: string;
  prompt: string;
  options: string[];
  word_bank?: string[];
  pairs?: Array<{ left: string; right: string }>;
  tokens?: string[];
  erroneous_sentence?: string;
  error_segment?: string;
  target_word?: string;
  phonetic?: string;
  audio_text?: string;
  correct_answer: string;
  explanation_uz: string;
  source_page?: number;
}

export interface HomeworkAssignment {
  id: string;
  groupId: string;
  bookId: string;
  sourceBookId: string;
  bookTitle: string;
  unitLabel: string;
  pageRange: string;
  pageStart: number | null;
  pageEnd: number | null;
  category: HomeworkCategory;
  videoUrl: string;
  contentJson: Record<string, unknown> | null;
  questions: NormalizedHomeworkQuestion[];
  title: string;
  description: string;
  type: 'text' | 'test' | 'voice' | 'vocab' | 'dictation' | 'video' | 'mixed';
  dueAt: string;
  createdAt: string;
  submissions: HomeworkSubmission[];
  submittedCount: number;
  totalStudents: number;
}

function clampPct(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function toStringList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return String(obj.text || obj.detail || obj.mistake || obj.area || obj.title || '').trim();
        }
        return '';
      })
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\n|;/)
      .map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim())
      .filter(Boolean);
  }
  return [];
}

export function normalizeAiReview(raw: unknown): HomeworkAiReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const nested = (obj.review && typeof obj.review === 'object' ? obj.review : obj) as Record<
    string,
    unknown
  >;

  const vocabPct = clampPct(
    nested.vocabPct ??
      nested.vocab_pct ??
      nested.vocabularyScore ??
      nested.vocabulary_pct ??
      nested.wordRetentionPct
  );
  const accuracyPct = clampPct(
    nested.accuracyPct ??
      nested.accuracy_pct ??
      nested.accuracy ??
      nested.testScorePct ??
      nested.scorePct
  );
  const scorePct =
    clampPct(nested.scorePct ?? nested.score_pct ?? nested.overallPct ?? nested.overall_score) ??
    accuracyPct ??
    vocabPct;

  const weakAreas = toStringList(
    nested.weakAreas ?? nested.weak_areas ?? nested.weakTopics ?? nested.gaps
  );
  const mistakes = toStringList(
    nested.mistakes ?? nested.errors ?? nested.wrongWords ?? nested.specificMistakes
  );
  const recommendations = toStringList(
    nested.recommendations ??
      nested.teacherRecommendations ??
      nested.teacher_recommendations ??
      nested.advice ??
      nested.nextSteps
  );
  const summary = String(nested.summary || nested.feedback || nested.overview || '').trim();

  const matchedWords = toStringList(
    nested.matchedWords ?? nested.matched_words ?? nested.knownWords
  );
  const missedWords = toStringList(
    nested.missedWords ?? nested.missed_words ?? nested.missingWords
  );

  if (
    vocabPct === null &&
    accuracyPct === null &&
    scorePct === null &&
    weakAreas.length === 0 &&
    mistakes.length === 0 &&
    recommendations.length === 0 &&
    matchedWords.length === 0 &&
    missedWords.length === 0 &&
    !summary
  ) {
    return null;
  }

  return {
    vocabPct,
    accuracyPct,
    scorePct,
    weakAreas,
    mistakes,
    recommendations,
    matchedWords,
    missedWords,
    summary,
    reviewedAt: String(nested.reviewedAt || nested.reviewed_at || new Date().toISOString()),
  };
}

export function normalizeSubmission(raw: Record<string, unknown> = {}): HomeworkSubmission {
  const rawAtts = Array.isArray(raw.attachments)
    ? raw.attachments
    : Array.isArray(raw.files)
      ? raw.files
      : Array.isArray(raw.photos)
        ? raw.photos
        : [];

  const attachments: HomeworkSubmissionAttachment[] = rawAtts
    .map((item) => {
      if (typeof item === 'string') {
        return {
          url: item,
          storagePath: '',
          kind: /\.(mp3|wav|ogg|webm|m4a)(\?|$)/i.test(item) ? ('audio' as const) : ('image' as const),
          fileName: 'Fayl',
        };
      }
      const o = (item || {}) as Record<string, unknown>;
      const url = String(o.url || o.signedUrl || o.photoUrl || o.fileUrl || '').trim();
      const storagePath = String(o.storagePath || o.storage_path || '').trim();
      const mime = String(o.mimeType || o.mime || o.kind || '').toLowerCase();
      const kind: 'image' | 'audio' | 'file' =
        mime.includes('audio') || mime === 'voice'
          ? 'audio'
          : mime.includes('image') || mime === 'photo' || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)
            ? 'image'
            : 'file';
      return {
        url,
        storagePath,
        kind,
        fileName: String(o.fileName || o.name || 'Ilova').trim(),
      };
    })
    .filter((a) => a.url || a.storagePath);

  if (raw.imageUrl || raw.photoUrl) {
    const u = String(raw.imageUrl || raw.photoUrl);
    if (!attachments.some((a) => a.url === u)) {
      attachments.unshift({
        url: u,
        storagePath: String(raw.imageStoragePath || raw.storagePath || raw.storage_path || ''),
        kind: 'image',
        fileName: 'Vazifa rasmi',
      });
    }
  }

  const answerJson =
    raw.answerJson && typeof raw.answerJson === 'object'
      ? (raw.answerJson as Record<string, unknown>)
      : raw.answer_json && typeof raw.answer_json === 'object'
        ? (raw.answer_json as Record<string, unknown>)
        : null;

  const ANSWER_META_KEYS = new Set([
    'text',
    'textAnswer',
    'studentName',
    'testAnswers',
    'answers',
    'audioUrl',
    'attachments',
    'submittedAt',
    'score',
  ]);

  const rawTestAnswers = Array.isArray(raw.testAnswers)
    ? raw.testAnswers
    : Array.isArray(raw.answers)
      ? raw.answers
      : Array.isArray(answerJson?.testAnswers)
        ? (answerJson.testAnswers as unknown[])
        : Array.isArray(answerJson?.answers)
          ? (answerJson.answers as unknown[])
          : answerJson?.answers && typeof answerJson.answers === 'object'
            ? Object.entries(answerJson.answers as Record<string, unknown>).map(([k, v]) => ({
                questionId: k,
                question: k,
                studentAnswer: String(v ?? ''),
              }))
            : answerJson
              ? Object.entries(answerJson)
                  .filter(([k, v]) => !ANSWER_META_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number'))
                  .map(([k, v]) => ({
                    questionId: k,
                    question: k,
                    studentAnswer: String(v ?? ''),
                  }))
              : [];

  const testAnswers = rawTestAnswers.map((a, i) => {
    const obj = (a && typeof a === 'object' ? a : { studentAnswer: String(a || '') }) as Record<
      string,
      unknown
    >;
    return {
      question: String(obj.question || obj.prompt || obj.questionId || `${i + 1}-savol`),
      studentAnswer: String(obj.studentAnswer || obj.answer || obj.selected || '—'),
      correctAnswer: obj.correctAnswer ? String(obj.correctAnswer) : undefined,
      isCorrect: typeof obj.isCorrect === 'boolean' ? obj.isCorrect : undefined,
    };
  });

  const statusRaw = String(raw.status || 'submitted').toLowerCase();
  const status: HomeworkSubmission['status'] =
    statusRaw === 'reviewed' || statusRaw === 'graded'
      ? 'reviewed'
      : statusRaw === 'late'
        ? 'late'
        : statusRaw === 'pending'
          ? 'pending'
          : 'submitted';

  return {
    id: String(raw.id || raw.submission_id || `sub-${Date.now()}`),
    assignmentId: String(raw.assignmentId || raw.assignment_id || ''),
    studentId: String(raw.studentId || raw.student_id || ''),
    studentName: String(
      raw.studentName || raw.student_name || answerJson?.studentName || "O'quvchi"
    ).trim(),
    studentAvatar: String(raw.studentAvatar || raw.student_avatar || '').trim(),
    submittedAt: String(raw.submittedAt || raw.submitted_at || raw.created_at || ''),
    status,
    textAnswer: String(
      raw.textAnswer ||
        raw.text_answer ||
        raw.content ||
        raw.answerText ||
        answerJson?.text ||
        answerJson?.textAnswer ||
        ''
    ).trim(),
    testAnswers,
    audioUrl: String(raw.audioUrl || raw.audio_url || raw.voiceUrl || raw.voice_url || '').trim(),
    audioStoragePath: String(
      raw.audioStoragePath || raw.audio_storage_path || raw.audio_path || ''
    ).trim(),
    attachments,
    score: clampPct(raw.score ?? raw.grade),
    teacherNote: String(raw.teacherNote || raw.teacher_note || '').trim(),
    aiReview: normalizeAiReview(raw.aiReview || raw.ai_review),
  };
}

function stripOptionPrefix(val: unknown): string {
  let s = String(val ?? '').trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(/^(?:[A-Da-d]|[1-9])[\)\.\:]\s+/, '').trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

function normalizeQuestionItem(raw: unknown, idx: number): NormalizedHomeworkQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  const prompt = String(q.prompt || q.question || '').trim();
  if (!prompt) return null;
  const options = Array.isArray(q.options)
    ? q.options.map((o) => stripOptionPrefix(o)).filter(Boolean)
    : [];
  const word_bank = Array.isArray(q.word_bank)
    ? q.word_bank.map((w) => String(w || '').trim()).filter(Boolean)
    : undefined;
  const pairs = Array.isArray(q.pairs)
    ? q.pairs
        .map((p: any) => ({
          left: String(p?.left || '').trim(),
          right: String(p?.right || '').trim(),
        }))
        .filter((p) => p.left && p.right)
    : undefined;
  const tokens = Array.isArray(q.tokens)
    ? q.tokens.map((t) => String(t || '').trim()).filter(Boolean)
    : undefined;

  let correctAnswer = stripOptionPrefix(q.correct_answer ?? q.answer ?? '');
  if (/^[A-D]$/i.test(correctAnswer) && options.length > 0) {
    const optIdx = correctAnswer.toUpperCase().charCodeAt(0) - 65;
    if (options[optIdx]) correctAnswer = options[optIdx];
  }

  const sourcePageNum = Number(q.source_page ?? q.page);

  return {
    id: String(q.id || `q_${idx + 1}`),
    type: String(q.type || 'mcq').toLowerCase(),
    prompt,
    options,
    ...(word_bank && word_bank.length > 0 ? { word_bank } : {}),
    ...(pairs && pairs.length > 0 ? { pairs } : {}),
    ...(tokens && tokens.length > 0 ? { tokens } : {}),
    ...(q.erroneous_sentence ? { erroneous_sentence: String(q.erroneous_sentence).trim() } : {}),
    ...(q.error_segment ? { error_segment: String(q.error_segment).trim() } : {}),
    ...(q.target_word ? { target_word: String(q.target_word).trim() } : {}),
    ...(q.phonetic ? { phonetic: String(q.phonetic).trim() } : {}),
    ...(q.audio_text ? { audio_text: String(q.audio_text).trim() } : {}),
    correct_answer: correctAnswer,
    explanation_uz: String(q.explanation_uz || q.explanation || '').trim(),
    ...(Number.isFinite(sourcePageNum) && sourcePageNum > 0
      ? { source_page: Math.floor(sourcePageNum) }
      : {}),
  };
}

export function normalizeAssignment(raw: Record<string, unknown> = {}): HomeworkAssignment {
  const subs = Array.isArray(raw.submissions)
    ? raw.submissions.map((s) => normalizeSubmission((s || {}) as Record<string, unknown>))
    : [];

  const typeRaw = String(raw.type || raw.homeworkType || raw.homework_type || 'mixed').toLowerCase();
  const type: HomeworkAssignment['type'] =
    typeRaw === 'test' || typeRaw === 'quiz' || typeRaw === 'ielts_test'
      ? 'test'
      : typeRaw === 'voice' || typeRaw === 'speaking' || typeRaw === 'voice_test'
        ? 'voice'
        : typeRaw === 'dictation' || typeRaw === 'voice_dictation'
          ? 'dictation'
          : typeRaw === 'video'
            ? 'video'
            : typeRaw === 'vocab' || typeRaw === 'vocabulary'
              ? 'vocab'
              : typeRaw === 'text'
                ? 'text'
                : 'mixed';

  const contentJson =
    raw.contentJson && typeof raw.contentJson === 'object'
      ? (raw.contentJson as Record<string, unknown>)
      : raw.content_json && typeof raw.content_json === 'object'
        ? (raw.content_json as Record<string, unknown>)
        : null;

  const rawCat = String(raw.category || contentJson?.category || '').toLowerCase().trim();
  const hasExplicitSourceBook = Boolean(
    raw.sourceBookId || raw.source_book_id || contentJson?.source_book_id
  );
  const hasUnitNumber = Boolean(raw.unit_number || raw.unitNumber || raw.unit_label || raw.unitLabel);

  const rawPageStart = Number(raw.pageStart ?? raw.page_start ?? contentJson?.page_start);
  const rawPageEnd = Number(raw.pageEnd ?? raw.page_end ?? contentJson?.page_end);
  const pageStart = Number.isFinite(rawPageStart) && rawPageStart > 0 ? Math.floor(rawPageStart) : null;
  const pageEnd = Number.isFinite(rawPageEnd) && rawPageEnd > 0 ? Math.floor(rawPageEnd) : pageStart;

  const category: HomeworkCategory =
    rawCat === 'extra_library'
      ? 'extra_library'
      : rawCat === 'course_lesson'
        ? 'course_lesson'
        : hasExplicitSourceBook && pageStart !== null && !hasUnitNumber
          ? 'extra_library'
          : 'course_lesson';

  const rawPageRange = String(raw.pageRange || raw.page_range || contentJson?.pageRange || '').trim();
  const pageRange =
    rawPageRange || (pageStart ? `${pageStart}${pageEnd && pageEnd !== pageStart ? `–${pageEnd}` : ''}-bet` : '');

  const rawQuestionsSource = Array.isArray(raw.questions_json) && raw.questions_json.length > 0
    ? raw.questions_json
    : Array.isArray(raw.questionsJson) && raw.questionsJson.length > 0
      ? raw.questionsJson
      : Array.isArray(contentJson?.questions)
        ? contentJson.questions
        : [];

  const questions: NormalizedHomeworkQuestion[] = rawQuestionsSource
    .map((q, idx) => normalizeQuestionItem(q, idx))
    .filter((q): q is NormalizedHomeworkQuestion => q !== null);

  return {
    id: String(raw.id || raw.assignment_id || `hw-${Date.now()}`),
    groupId: String(raw.groupId || raw.group_id || ''),
    bookId: String(raw.bookId || raw.book_id || ''),
    sourceBookId: String(
      raw.sourceBookId || raw.source_book_id || contentJson?.source_book_id || raw.bookId || raw.book_id || ''
    ).trim(),
    bookTitle: String(raw.bookTitle || raw.book_title || contentJson?.source_book || '').trim(),
    unitLabel: String(
      raw.unitLabel || raw.unit_label || raw.unit || contentJson?.unit_or_pages || pageRange || ''
    ).trim(),
    pageRange,
    pageStart,
    pageEnd,
    category,
    videoUrl: String(raw.videoUrl || raw.video_url || contentJson?.videoUrl || '').trim(),
    contentJson,
    questions,
    title: String(raw.title || 'Uyga vazifa').trim(),
    description: String(
      raw.description || raw.instructions || raw.content || contentJson?.summary_uz || ''
    ).trim(),
    type,
    dueAt: String(raw.dueAt || raw.due_at || raw.deadline || ''),
    createdAt: String(raw.createdAt || raw.created_at || ''),
    submissions: subs,
    submittedCount: Number(raw.submittedCount ?? raw.submitted_count ?? subs.length) || 0,
    totalStudents:
      Number(
        raw.totalStudents ??
          raw.total_students ??
          (Array.isArray(raw.assigned_student_ids) ? raw.assigned_student_ids.length : 0)
      ) || 0,
  };
}

export function computeAssignmentStats(
  assignment: HomeworkAssignment,
  fallbackGroupStudentCount = 0
): {
  submittedCount: number;
  totalStudents: number;
  pendingCount: number;
  reviewedCount: number;
  completionPct: number;
} {
  const submittedCount = Math.max(assignment.submittedCount, assignment.submissions.length);
  const totalStudents = Math.max(
    submittedCount,
    assignment.totalStudents || fallbackGroupStudentCount
  );
  const pendingCount = Math.max(0, totalStudents - submittedCount);
  const reviewedCount = assignment.submissions.filter(
    (s) => s.status === 'reviewed' || Boolean(s.aiReview)
  ).length;
  const completionPct =
    totalStudents > 0 ? Math.min(100, Math.round((submittedCount / totalStudents) * 100)) : 0;

  return { submittedCount, totalStudents, pendingCount, reviewedCount, completionPct };
}

export function formatHomeworkDueLabel(dueAtIso?: string, nowMs = Date.now()): string {
  if (!dueAtIso) return 'Keyingi darsgacha';
  const dueTs = Date.parse(dueAtIso);
  if (!Number.isFinite(dueTs)) return dueAtIso;

  const diffMin = Math.round((dueTs - nowMs) / 60000);
  if (diffMin < 0) return "Muddati o'tgan";
  if (diffMin < 60) return `Darsgacha ${Math.max(1, diffMin)} daqiqa qoldi`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `Darsgacha ${diffHours} soat qoldi`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays} kun qoldi`;
}

export function homeworkTypeLabel(type: HomeworkAssignment['type']): string {
  switch (type) {
    case 'test':
      return 'Individual test';
    case 'voice':
      return 'Speaking topshirig‘i';
    case 'dictation':
      return 'Dictation va lug‘at';
    case 'video':
      return 'Video darslik';
    case 'vocab':
      return "So'z yodlash";
    case 'text':
      return 'Yozma mashq';
    default:
      return 'Kompleks vazifa';
  }
}

export interface ShufflableQuestion {
  id?: string;
  prompt?: string;
  question?: string;
  options?: string[];
  answer?: string;
  correctIndex?: number;
  explanation_uz?: string;
  page_ref?: string;
  [key: string]: unknown;
}

function hashSeedString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically shuffles question order AND multiple-choice options per student
 * while preserving exact answer-key alignment (0 AI tokens needed per student).
 */
export function shuffleQuestionsForStudent<T extends ShufflableQuestion>(
  questions: T[],
  studentId: string,
  assignmentId = 'hw'
): T[] {
  if (!Array.isArray(questions) || questions.length === 0) return [];
  const seed = hashSeedString(`${String(assignmentId || 'hw')}:${String(studentId || 'student')}`);
  const rng = createSeededRng(seed);

  const cloned = questions.map((q) => {
    const copy = { ...q } as T;
    if (Array.isArray(q.options) && q.options.length > 1) {
      // Determine current correct option index before shuffling options
      let correctIdx = typeof q.correctIndex === 'number' ? q.correctIndex : -1;
      if (correctIdx < 0 && typeof q.answer === 'string' && q.answer.trim()) {
        const cleanAns = q.answer.trim();
        if (/^[A-Za-z]$/.test(cleanAns)) {
          const letterIdx = cleanAns.toUpperCase().charCodeAt(0) - 65;
          if (letterIdx >= 0 && letterIdx < q.options.length) correctIdx = letterIdx;
        } else {
          correctIdx = q.options.findIndex(
            (opt) => String(opt || '').trim().toLowerCase() === cleanAns.toLowerCase()
          );
        }
      }

      const indexedOpts = q.options.map((text, origIdx) => ({ text, origIdx }));
      for (let i = indexedOpts.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [indexedOpts[i], indexedOpts[j]] = [indexedOpts[j], indexedOpts[i]];
      }

      copy.options = indexedOpts.map((item) => item.text);
      if (correctIdx >= 0) {
        const nextCorrectIdx = indexedOpts.findIndex((item) => item.origIdx === correctIdx);
        if (nextCorrectIdx >= 0) {
          copy.correctIndex = nextCorrectIdx;
          copy.answer = String.fromCharCode(65 + nextCorrectIdx);
        }
      }
    }
    return copy;
  });

  // Fisher-Yates shuffle question order
  for (let i = cloned.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cloned[i], cloned[j]] = [cloned[j], cloned[i]];
  }

  return cloned;
}

export function splitAssignmentsByCategory(assignments: HomeworkAssignment[]): {
  courseLessons: HomeworkAssignment[];
  extraLibrary: HomeworkAssignment[];
} {
  const courseLessons: HomeworkAssignment[] = [];
  const extraLibrary: HomeworkAssignment[] = [];
  for (const hw of Array.isArray(assignments) ? assignments : []) {
    if (hw.category === 'extra_library') extraLibrary.push(hw);
    else courseLessons.push(hw);
  }
  return { courseLessons, extraLibrary };
}

export function exerciseTypeUzLabel(type: string): string {
  switch (String(type || '').toLowerCase()) {
    case 'mcq':
    case 'multiple_choice':
      return 'ABCD test';
    case 'fill_blank':
    case 'gap_fill':
      return "Bo'sh joy to'ldirish";
    case 'word_bank':
      return "So'z banki";
    case 'matching':
    case 'matching_headings':
      return 'Juftlashtirish';
    case 'sentence_reorder':
      return 'Gap tuzish';
    case 'error_correction':
      return 'Xato tuzatish';
    case 'vocab_audio':
    case 'dictation':
      return "Lug'at / Audio";
    default:
      return 'Mashq';
  }
}

export interface QuestionComparisonRow {
  index: number;
  id: string;
  type: string;
  prompt: string;
  correctAnswer: string;
  studentAnswer: string;
  status: 'correct' | 'incorrect' | 'unanswered';
  explanationUz: string;
  sourcePage?: number;
}

function normalizeAnswerComparable(str: string): string {
  return stripOptionPrefix(str)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compares every assignment question against a student's submission so the teacher
 * can inspect question-by-question answers, exact correct keys, and mistakes.
 */
export function buildQuestionComparisonRows(
  assignment: HomeworkAssignment | null | undefined,
  submission: HomeworkSubmission | null | undefined
): QuestionComparisonRow[] {
  if (!assignment) return [];
  const questions = Array.isArray(assignment.questions) ? assignment.questions : [];
  const subAnswers = Array.isArray(submission?.testAnswers) ? submission.testAnswers : [];

  if (questions.length === 0) {
    return subAnswers.map((ans, idx) => {
      const hasAns = Boolean(ans.studentAnswer && ans.studentAnswer !== '—');
      const status: QuestionComparisonRow['status'] =
        ans.isCorrect === true
          ? 'correct'
          : ans.isCorrect === false
            ? 'incorrect'
            : hasAns && ans.correctAnswer
              ? normalizeAnswerComparable(ans.studentAnswer) ===
                normalizeAnswerComparable(ans.correctAnswer)
                ? 'correct'
                : 'incorrect'
              : 'unanswered';
      return {
        index: idx + 1,
        id: `sub_q_${idx + 1}`,
        type: 'mcq',
        prompt: ans.question,
        correctAnswer: ans.correctAnswer || '',
        studentAnswer: ans.studentAnswer || '—',
        status,
        explanationUz: '',
      };
    });
  }

  return questions.map((q, idx) => {
    const matched =
      subAnswers.find(
        (a) =>
          a.question === q.id ||
          normalizeAnswerComparable(a.question) === normalizeAnswerComparable(q.prompt)
      ) || subAnswers[idx];

    const rawStudent = matched?.studentAnswer ? String(matched.studentAnswer).trim() : '';
    const hasAnswer = Boolean(rawStudent && rawStudent !== '—');
    const correctAnswer = q.correct_answer || matched?.correctAnswer || '';

    let status: QuestionComparisonRow['status'] = 'unanswered';
    if (matched?.isCorrect === true) {
      status = 'correct';
    } else if (matched?.isCorrect === false) {
      status = 'incorrect';
    } else if (hasAnswer && correctAnswer) {
      status =
        normalizeAnswerComparable(rawStudent) === normalizeAnswerComparable(correctAnswer)
          ? 'correct'
          : 'incorrect';
    }

    return {
      index: idx + 1,
      id: q.id || `q_${idx + 1}`,
      type: q.type || 'mcq',
      prompt: q.prompt,
      correctAnswer,
      studentAnswer: hasAnswer ? rawStudent : 'Javob berilmagan',
      status,
      explanationUz: q.explanation_uz || '',
      sourcePage: q.source_page,
    };
  });
}


