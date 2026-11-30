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

export interface HomeworkAssignment {
  id: string;
  groupId: string;
  bookId: string;
  bookTitle: string;
  unitLabel: string;
  pageRange: string;
  videoUrl: string;
  contentJson: Record<string, unknown> | null;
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

  const rawTestAnswers = Array.isArray(raw.testAnswers)
    ? raw.testAnswers
    : Array.isArray(raw.answers)
      ? raw.answers
      : [];

  const testAnswers = rawTestAnswers.map((a, i) => {
    const obj = (a && typeof a === 'object' ? a : { studentAnswer: String(a || '') }) as Record<
      string,
      unknown
    >;
    return {
      question: String(obj.question || obj.prompt || `${i + 1}-savol`),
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
    studentName: String(raw.studentName || raw.student_name || "O'quvchi").trim(),
    studentAvatar: String(raw.studentAvatar || raw.student_avatar || '').trim(),
    submittedAt: String(raw.submittedAt || raw.submitted_at || raw.created_at || ''),
    status,
    textAnswer: String(raw.textAnswer || raw.text_answer || raw.content || raw.answerText || '').trim(),
    testAnswers,
    audioUrl: String(raw.audioUrl || raw.audio_url || raw.voiceUrl || raw.voice_url || '').trim(),
    audioStoragePath: String(raw.audioStoragePath || raw.audio_storage_path || '').trim(),
    attachments,
    score: clampPct(raw.score ?? raw.grade),
    teacherNote: String(raw.teacherNote || raw.teacher_note || '').trim(),
    aiReview: normalizeAiReview(raw.aiReview || raw.ai_review),
  };
}

export function normalizeAssignment(raw: Record<string, unknown> = {}): HomeworkAssignment {
  const subs = Array.isArray(raw.submissions)
    ? raw.submissions.map((s) => normalizeSubmission((s || {}) as Record<string, unknown>))
    : [];

  const typeRaw = String(raw.type || raw.homeworkType || raw.homework_type || 'mixed').toLowerCase();
  const type: HomeworkAssignment['type'] =
    typeRaw === 'test' || typeRaw === 'quiz'
      ? 'test'
      : typeRaw === 'voice' || typeRaw === 'speaking'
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

  return {
    id: String(raw.id || raw.assignment_id || `hw-${Date.now()}`),
    groupId: String(raw.groupId || raw.group_id || ''),
    bookId: String(raw.bookId || raw.book_id || ''),
    bookTitle: String(raw.bookTitle || raw.book_title || contentJson?.source_book || '').trim(),
    unitLabel: String(raw.unitLabel || raw.unit_label || raw.unit || contentJson?.unit_or_pages || '').trim(),
    pageRange: String(raw.pageRange || raw.page_range || contentJson?.pageRange || '').trim(),
    videoUrl: String(raw.videoUrl || raw.video_url || contentJson?.videoUrl || '').trim(),
    contentJson,
    title: String(raw.title || 'Uyga vazifa').trim(),
    description: String(raw.description || raw.instructions || raw.content || '').trim(),
    type,
    dueAt: String(raw.dueAt || raw.due_at || raw.deadline || ''),
    createdAt: String(raw.createdAt || raw.created_at || ''),
    submissions: subs,
    submittedCount: Number(raw.submittedCount ?? raw.submitted_count ?? subs.length) || 0,
    totalStudents: Number(raw.totalStudents ?? raw.total_students ?? 0) || 0,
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

