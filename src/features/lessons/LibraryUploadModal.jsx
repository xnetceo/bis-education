import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Video,
  FileCheck2,
  X,
  Upload,
  Loader2,
  Link as LinkIcon,
  Plus,
  Trash2,
  Download,
  Image as ImageIcon,
  FileSpreadsheet,
  FileText,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  uploadPlatformFile,
  uploadLibraryBook,
  saveLibraryBookPlan,
  validateYouTubeUrl,
  deleteMediaObject,
} from '../../services/nvidiaAiService';
import {
  buildTestTemplateCsv,
  parseTestTemplateCsv,
  buildDefaultAnswerKey,
} from './libraryUtils';
import { buildUnitPlan } from './curriculumPlanner';

const LEVELS_ORDER = [
  'Beginner',
  'Elementary',
  'Pre-Intermediate',
  'Intermediate',
  'Upper-Intermediate',
  'IELTS',
];

const LEVEL_TITLES = {
  Beginner: 'Beginner',
  Elementary: 'Elementary',
  'Pre-Intermediate': 'Pre-Intermediate',
  Intermediate: 'Intermediate',
  'Upper-Intermediate': 'Upper-Intermediate',
  IELTS: 'IELTS Academic',
};

const SUBJECT_OPTIONS = [
  'Ingliz tili',
  'IELTS',
  'Grammatika',
  'Matematika',
  'Fizika',
  'Tarix',
  'IT / Dasturlash',
  'Boshqa',
];

function createEmptyQuestion() {
  return {
    question: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    imageUrl: '',
    formula: '',
  };
}

function createInitialDrafts(defaultLevel = 'Pre-Intermediate', defaultGroupId = '') {
  const todayIso = new Date().toISOString().slice(0, 10);
  return {
    book: {
      title: '',
      level: defaultLevel,
      subject: 'Ingliz tili',
      groupId: defaultGroupId || '',
      sourceType: 'center',
      totalUnits: 12,
      lessonsPerMonth: 12,
      startDateIso: todayIso,
      desc: '',
      fileUrl: '',
      storagePath: '',
      fileName: '',
      fileSize: '',
      cover: '',
      isPrimary: false,
    },
    video: {
      title: '',
      level: defaultLevel,
      subject: 'Ingliz tili',
      desc: '',
      duration: '',
      videoInputMode: 'url', // 'url' | 'upload'
      videoUrl: '',
      fileUrl: '',
      fileName: '',
      fileSize: '',
      cover: '',
      isPrimary: false,
    },
    test: {
      title: '',
      level: defaultLevel,
      subject: 'Ingliz tili',
      desc: '',
      timeLimitMin: 45,
      passScorePct: 70,
      testMode: 'template', // 'template' | 'manual' | 'pdf_mock'
      quizQuestions: [createEmptyQuestion()],
      fileUrl: '',
      fileName: '',
      fileSize: '',
      totalQuestions: 20,
      answerKey: buildDefaultAnswerKey(20),
      cover: '',
      isPrimary: false,
    },
  };
}

const INPUT_CLS =
  'w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50/70 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-slate-400 dark:focus:border-white/25 focus:bg-white dark:focus:bg-white/[0.05] transition';

const LABEL_CLS =
  'block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5';

const SECONDARY_BTN_CLS =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.04] text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.08] disabled:opacity-50 transition cursor-pointer';

const PRIMARY_BTN_CLS =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-950 text-[13px] font-semibold hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 transition cursor-pointer';

export default function LibraryUploadModal({
  open,
  defaultLevel = 'Pre-Intermediate',
  teacherName = "O'qituvchi",
  groups = [],
  activeGroupId = '',
  onClose,
  onCreateMaterial,
  onBookSaved,
}) {
  const [activeKind, setActiveKind] = useState('book'); // 'book' | 'video' | 'test'
  const [drafts, setDrafts] = useState(() => createInitialDrafts(defaultLevel, activeGroupId));
  const [uploadingState, setUploadingState] = useState({
    book: false,
    video: false,
    testPdf: false,
    cover: false,
    questionImgIdx: -1,
  });
  const [uploadProgressMap, setUploadProgressMap] = useState({
    book: 0,
    video: 0,
    testPdf: 0,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [ytCheck, setYtCheck] = useState({
    status: 'idle', // 'idle' | 'checking' | 'valid' | 'invalid'
    videoId: '',
    title: '',
    authorName: '',
    thumbnailUrl: '',
    error: '',
  });

  const bookFileRef = useRef(null);
  const videoFileRef = useRef(null);
  const pdfMockFileRef = useRef(null);
  const templateImportRef = useRef(null);
  const coverFileRef = useRef(null);
  const questionImgRef = useRef(null);
  const activeQuestionImgIdxRef = useRef(-1);
  const abortControllersRef = useRef({});

  if (!open) return null;

  const currentDraft = drafts[activeKind];

  const updateDraft = (kind, updater) => {
    setInlineError('');
    setDrafts((prev) => ({
      ...prev,
      [kind]:
        typeof updater === 'function'
          ? updater(prev[kind])
          : { ...prev[kind], ...updater },
    }));
  };

  const hasUnsavedContent = () => {
    const b = drafts.book;
    const v = drafts.video;
    const t = drafts.test;
    return Boolean(
      b.title.trim() ||
        b.fileUrl ||
        v.title.trim() ||
        v.videoUrl.trim() ||
        v.fileUrl ||
        t.title.trim() ||
        t.fileUrl ||
        t.quizQuestions.some((q) => q.question.trim())
    );
  };

  const cancelAllUploads = () => {
    Object.values(abortControllersRef.current).forEach((ctrl) => {
      try {
        ctrl?.abort();
      } catch {
        // ignore
      }
    });
    abortControllersRef.current = {};
  };

  const cancelUploadKey = (stateKey) => {
    const ctrl = abortControllersRef.current[stateKey];
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
      delete abortControllersRef.current[stateKey];
    }
    setUploadingState((prev) => ({ ...prev, [stateKey]: false }));
    setUploadProgressMap((prev) => ({ ...prev, [stateKey]: 0 }));
  };

  const resetAndClose = () => {
    cancelAllUploads();
    [drafts.book?.storagePath, drafts.video?.storagePath, drafts.test?.storagePath]
      .filter(Boolean)
      .forEach((sp) => deleteMediaObject(sp).catch(() => {}));
    setDrafts(createInitialDrafts(defaultLevel));
    setActiveKind('book');
    setUploadingState({
      book: false,
      video: false,
      testPdf: false,
      cover: false,
      questionImgIdx: -1,
    });
    setUploadProgressMap({ book: 0, video: 0, testPdf: 0 });
    setInlineError('');
    setYtCheck({
      status: 'idle',
      videoId: '',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      error: '',
    });
    setExitConfirmOpen(false);
    onClose();
  };

  const verifyYouTubeLink = async (rawUrl) => {
    const clean = String(rawUrl || '').trim();
    if (!clean) {
      setYtCheck({ status: 'idle', videoId: '', title: '', authorName: '', thumbnailUrl: '', error: '' });
      return null;
    }
    setYtCheck((p) => ({ ...p, status: 'checking', error: '' }));
    const result = await validateYouTubeUrl(clean);
    if (result?.valid) {
      setYtCheck({
        status: 'valid',
        videoId: result.videoId || '',
        title: result.title || '',
        authorName: result.authorName || '',
        thumbnailUrl: result.thumbnailUrl || '',
        error: '',
      });
      updateDraft('video', (d) => ({
        ...d,
        videoUrl: result.canonicalUrl || clean,
        title: d.title.trim() ? d.title : result.title || d.title,
        cover: d.cover || result.thumbnailUrl || '',
      }));
      return result;
    }
    const errText = result?.error || "Faqat haqiqiy va mavjud YouTube video havolasini kiriting";
    setYtCheck({
      status: 'invalid',
      videoId: '',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      error: errText,
    });
    return null;
  };

  const requestClose = () => {
    if (hasUnsavedContent() && !isSubmitting) {
      setExitConfirmOpen(true);
    } else {
      resetAndClose();
    }
  };

  const formatSize = (bytes) =>
    bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  const handleUploadAsset = async (kind, file) => {
    if (!file) return;
    setInlineError('');
    const sizeLabel = formatSize(file.size);
    const stateKey = kind === 'test' ? 'testPdf' : kind;

    cancelUploadKey(stateKey);
    const controller = new AbortController();
    abortControllersRef.current[stateKey] = controller;

    setUploadingState((prev) => ({ ...prev, [stateKey]: true }));
    setUploadProgressMap((prev) => ({ ...prev, [stateKey]: 6 }));

    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name,
        mimeType: file.type,
        bucket: 'bis-library',
        signal: controller.signal,
        onProgress: ({ percent, loaded, total }) => {
          const pct =
            typeof percent === 'number'
              ? Math.max(6, Math.min(99, percent))
              : total > 0
                ? Math.max(6, Math.min(99, Math.round((loaded / total) * 100)))
                : 35;
          setUploadProgressMap((prev) => ({ ...prev, [stateKey]: pct }));
        },
      });
      setUploadProgressMap((prev) => ({ ...prev, [stateKey]: 100 }));
      updateDraft(kind, (d) => ({
        ...d,
        fileUrl: uploaded.url,
        ...(kind === 'video' ? { videoUrl: uploaded.url } : {}),
        fileName: file.name,
        fileSize: sizeLabel,
        title: d.title || file.name.replace(/\.[^.]+$/, ''),
      }));
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setInlineError('Fayl yuklanmadi — qaytadan urining');
      }
    } finally {
      delete abortControllersRef.current[stateKey];
      setUploadingState((prev) => ({ ...prev, [stateKey]: false }));
    }
  };

  const handleCoverUpload = async (file) => {
    if (!file) return;
    setInlineError('');
    setUploadingState((prev) => ({ ...prev, cover: true }));
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name,
        mimeType: file.type,
        bucket: 'bis-library',
      });
      updateDraft(activeKind, { cover: uploaded.url });
    } catch {
      setInlineError('Muqova yuklanmadi — qaytadan urining');
    } finally {
      setUploadingState((prev) => ({ ...prev, cover: false }));
    }
  };

  const handleQuestionImageUpload = async (file) => {
    const qIdx = activeQuestionImgIdxRef.current;
    if (!file || qIdx < 0) return;
    setUploadingState((prev) => ({ ...prev, questionImgIdx: qIdx }));
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name,
        mimeType: file.type,
        bucket: 'bis-library',
      });
      updateDraft('test', (d) => ({
        ...d,
        quizQuestions: d.quizQuestions.map((q, i) =>
          i === qIdx ? { ...q, imageUrl: uploaded.url } : q
        ),
      }));
    } catch {
      setInlineError('Savol rasmi yuklanmadi — qaytadan urining');
    } finally {
      setUploadingState((prev) => ({ ...prev, questionImgIdx: -1 }));
    }
  };

  const handleDownloadTemplate = () => {
    const csv = buildTestTemplateCsv();
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'BIS_Test_Shabloni.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTemplateImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setInlineError('');
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseTestTemplateCsv(String(reader.result || ''));
      if (parsed.length === 0) {
        setInlineError(
          'Shablondan savollar topilmadi. CSV ustunlarini tekshiring (Savol, A, B, C, D, Togri_Javob).'
        );
        return;
      }
      updateDraft('test', (d) => ({
        ...d,
        quizQuestions: parsed,
        title: d.title || file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
      }));
    };
    reader.readAsText(file, 'UTF-8');
  };

  const isAnyUploadingForActive =
    uploadingState.cover ||
    (activeKind === 'book' && uploadingState.book) ||
    (activeKind === 'video' && uploadingState.video) ||
    (activeKind === 'test' &&
      (uploadingState.testPdf || uploadingState.questionImgIdx >= 0));

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    setInlineError('');
    setExitConfirmOpen(false);

    if (isAnyUploadingForActive) {
      setInlineError('Fayl hali yuklanmadi — yuklanish tugashini kuting');
      return;
    }

    const d = drafts[activeKind];
    const cleanTitle = d.title.trim();
    if (!cleanTitle) {
      setInlineError('Material nomini kiriting');
      return;
    }

    if (activeKind === 'book' && !d.fileUrl) {
      setInlineError('Fayl hali yuklanmadi — kitob faylini tanlang');
      return;
    }

    if (activeKind === 'video') {
      const resolvedVideo =
        d.videoInputMode === 'url' ? d.videoUrl.trim() : d.fileUrl;
      if (!resolvedVideo) {
        setInlineError(
          d.videoInputMode === 'url'
            ? 'YouTube video havolasini kiriting'
            : 'Fayl hali yuklanmadi — video faylini tanlang'
        );
        return;
      }
      if (d.videoInputMode === 'url') {
        const verified =
          ytCheck.status === 'valid' && ytCheck.videoId
            ? ytCheck
            : await verifyYouTubeLink(resolvedVideo);
        if (!verified || !verified.videoId) {
          setInlineError(
            "Faqat haqiqiy va mavjud YouTube video havolasi qabul qilinadi (masalan: https://www.youtube.com/watch?v=...)"
          );
          return;
        }
      }
    }

    let payload = null;
    if (activeKind === 'book') {
      payload = {
        kind: 'book',
        source: 'teacher',
        title: cleanTitle,
        level: d.level,
        levelBadge: LEVEL_TITLES[d.level] || d.level,
        subject: d.subject,
        groupId: d.groupId || activeGroupId || '',
        sourceType: d.sourceType || 'personal',
        totalUnits: Math.max(1, Number(d.totalUnits) || 12),
        lessonsPerMonth: Math.max(1, Number(d.lessonsPerMonth) || 12),
        startDateIso: d.startDateIso || new Date().toISOString().slice(0, 10),
        author: teacherName,
        authorRole: d.sourceType === 'personal' ? 'Shaxsiy kitob' : 'Markaz kitobi',
        duration: `${Math.max(1, Number(d.totalUnits) || 12)} unit`,
        pagesCount: Math.max(1, Number(d.totalUnits) || 12),
        cover: d.cover || '',
        fileUrl: d.fileUrl,
        storagePath: d.storagePath || '',
        fileName: d.fileName,
        fileSize: d.fileSize,
        isPrimary: Boolean(d.isPrimary),
        desc:
          d.desc.trim() ||
          "Dars va mustaqil o'qish uchun o'quv qo'llanma.",
        isRecommended: true,
      };
    } else if (activeKind === 'video') {
      const resolvedVideo =
        d.videoInputMode === 'url' ? d.videoUrl.trim() : d.fileUrl;
      payload = {
        kind: 'video',
        source: 'teacher',
        title: cleanTitle,
        level: d.level,
        levelBadge: LEVEL_TITLES[d.level] || d.level,
        subject: d.subject,
        author: teacherName,
        authorRole: 'Ustoz tavsiyasi',
        duration: d.duration.trim() || d.fileSize || 'Video dars',
        cover: d.cover || '',
        fileUrl: resolvedVideo,
        videoUrl: resolvedVideo,
        fileName: d.fileName,
        fileSize: d.fileSize,
        isPrimary: Boolean(d.isPrimary),
        desc: d.desc.trim() || 'Mavzuni mustahkamlash uchun video dars.',
        isRecommended: true,
      };
    } else {
      const isPdfMock = d.testMode === 'pdf_mock';
      const validQuestions = d.quizQuestions
        .filter((q) => q.question.trim() && q.options.some((o) => o.trim()))
        .map((q) => ({
          question: q.question.trim(),
          options: q.options.map((o) => o.trim()).filter(Boolean),
          correctIndex: Math.max(0, Number(q.correctIndex) || 0),
          imageUrl: q.imageUrl || '',
          formula: q.formula || '',
        }));

      if (isPdfMock && !d.fileUrl) {
        setInlineError('Fayl hali yuklanmadi — test faylini tanlang');
        return;
      }
      if (!isPdfMock && validQuestions.length === 0) {
        setInlineError("Kamida 1 ta test savolini kiriting yoki shablondan yuklang");
        return;
      }

      const qCount = isPdfMock
        ? Math.max(1, Number(d.totalQuestions) || 20)
        : validQuestions.length;
      payload = {
        kind: 'test',
        source: 'teacher',
        title: cleanTitle,
        level: d.level,
        levelBadge: LEVEL_TITLES[d.level] || d.level,
        subject: d.subject,
        timeLimitMin: Math.max(5, Number(d.timeLimitMin) || 45),
        passScorePct: Math.max(10, Math.min(100, Number(d.passScorePct) || 70)),
        testMode: d.testMode,
        totalQuestions: qCount,
        answerKey: isPdfMock ? d.answerKey : {},
        quizQuestions: isPdfMock ? [] : validQuestions,
        author: teacherName,
        authorRole: 'Ustoz tavsiyasi',
        duration: `${qCount} savol · ${d.timeLimitMin || 45} daq`,
        pagesCount: qCount,
        cover: d.cover || '',
        fileUrl: isPdfMock ? d.fileUrl : '',
        fileName: d.fileName,
        fileSize: d.fileSize,
        isPrimary: Boolean(d.isPrimary),
        desc:
          d.desc.trim() ||
          `${d.subject} · ${qCount} savol · o'tish balli ${d.passScorePct}%`,
        isRecommended: true,
      };
    }

    setIsSubmitting(true);
    try {
      let created = null;
      if (activeKind === 'book') {
        let savedBook = null;
        try {
          const bookRes = await uploadLibraryBook({
            title: payload.title,
            level: payload.level,
            subject: payload.subject,
            groupId: payload.groupId,
            sourceType: payload.sourceType,
            fileUrl: payload.fileUrl,
            storagePath: payload.storagePath,
            fileName: payload.fileName,
            fileSize: payload.fileSize,
            cover: payload.cover,
            desc: payload.desc,
            isPrimary: payload.isPrimary,
            totalUnits: payload.totalUnits,
            lessonsPerMonth: payload.lessonsPerMonth,
          });
          savedBook = bookRes?.book || bookRes?.data || bookRes;
          const bookId = savedBook?.id || savedBook?.book_id || '';
          const planPreview = buildUnitPlan({
            totalUnits: payload.totalUnits,
            lessonsPerMonth: payload.lessonsPerMonth,
            startDateIso: payload.startDateIso,
          });
          await saveLibraryBookPlan({
            bookId,
            groupId: payload.groupId,
            totalUnits: payload.totalUnits,
            lessonsPerMonth: payload.lessonsPerMonth,
            startDateIso: payload.startDateIso,
            slots: planPreview.slots,
          }).catch(() => {});
          created = savedBook || payload;
          onBookSaved?.(created);
        } catch {
          // Graceful fallback to existing createLibraryMaterial route
        }
      }

      if (!created) {
        created = await onCreateMaterial(payload);
      } else {
        onCreateMaterial(payload).catch(() => {});
      }

      if (created) {
        resetAndClose();
      } else {
        setInlineError('Qaytadan urining');
      }
    } catch {
      setInlineError('Qaytadan urining');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Material qo'shish"
        className="w-full max-w-[680px] max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.09] bg-white dark:bg-[#111622] shadow-[0_24px_64px_rgba(0,0,0,0.45)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.07]">
          <h3 className="text-[16px] font-bold tracking-tight text-slate-900 dark:text-white">
            Material qo&apos;shish
          </h3>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Yopish"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={bookFileRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleUploadAsset('book', f);
          }}
        />
        <input
          ref={videoFileRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleUploadAsset('video', f);
          }}
        />
        <input
          ref={pdfMockFileRef}
          type="file"
          accept=".pdf,image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleUploadAsset('test', f);
          }}
        />
        <input
          ref={templateImportRef}
          type="file"
          accept=".csv,.txt,.tsv"
          className="hidden"
          onChange={handleTemplateImport}
        />
        <input
          ref={coverFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleCoverUpload(f);
          }}
        />
        <input
          ref={questionImgRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleQuestionImageUpload(f);
          }}
        />

        {/* Form Body */}
        <form
          autoComplete="off"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
        >
          {/* Quiet Segmented Type Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.03] p-1">
            {[
              { id: 'book', label: 'Kitob', icon: BookOpen },
              { id: 'video', label: 'Video dars', icon: Video },
              { id: 'test', label: 'Test', icon: FileCheck2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeKind === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`upload-kind-${tab.id}`}
                  onClick={() => {
                    setInlineError('');
                    setActiveKind(tab.id);
                  }}
                  className={`flex items-center justify-center gap-2 h-9 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-white/[0.1] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon size={15} strokeWidth={2} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Core Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-1">
              <label className={LABEL_CLS}>
                {activeKind === 'test'
                  ? 'Test nomi'
                  : activeKind === 'video'
                    ? 'Video nomi'
                    : 'Kitob nomi'}{' '}
                *
              </label>
              <input
                type="text"
                autoComplete="off"
                value={currentDraft.title}
                onChange={(e) => updateDraft(activeKind, { title: e.target.value })}
                placeholder={
                  activeKind === 'test'
                    ? 'IELTS Reading Mock #1'
                    : activeKind === 'video'
                      ? 'Present Perfect'
                      : 'English File B1'
                }
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className={LABEL_CLS}>Daraja</label>
              <select
                value={currentDraft.level}
                onChange={(e) => updateDraft(activeKind, { level: e.target.value })}
                className={INPUT_CLS}
              >
                {LEVELS_ORDER.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {LEVEL_TITLES[lvl]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={LABEL_CLS}>Fan</label>
              <select
                value={currentDraft.subject}
                onChange={(e) => updateDraft(activeKind, { subject: e.target.value })}
                className={INPUT_CLS}
              >
                {SUBJECT_OPTIONS.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* BOOK PANEL */}
          {activeKind === 'book' && (
            <div className="space-y-4">
              {/* Book Scope + Target Group */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Kitob turi</label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-100/70 dark:bg-white/[0.03] p-1">
                    {[
                      { id: 'personal', label: 'Shaxsiy kitobim' },
                      { id: 'center', label: 'Markaz kitobi' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateDraft('book', { sourceType: opt.id })}
                        className={`h-8 rounded-md text-[12.5px] font-semibold transition cursor-pointer ${
                          (currentDraft.sourceType || 'personal') === opt.id
                            ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLS}>Qaysi guruh uchun</label>
                  <select
                    value={currentDraft.groupId || activeGroupId || ''}
                    onChange={(e) => updateDraft('book', { groupId: e.target.value })}
                    className={INPUT_CLS}
                  >
                    <option value="">Barcha guruhlarim</option>
                    {(Array.isArray(groups) ? groups : []).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Monthly Lesson & Unit Allocation Planner */}
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                    Dars va Unit taqsimoti
                  </span>
                  <span className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400">
                    Har darsda ≈{' '}
                    {Math.max(
                      0.5,
                      Number(
                        (
                          (Number(currentDraft.totalUnits) || 12) /
                          Math.max(1, Number(currentDraft.lessonsPerMonth) || 12)
                        ).toFixed(1)
                      )
                    )}{' '}
                    unit
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={LABEL_CLS}>1 oyda nechta dars</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={currentDraft.lessonsPerMonth ?? 12}
                      onChange={(e) =>
                        updateDraft('book', {
                          lessonsPerMonth: Math.max(1, Math.min(31, Number(e.target.value) || 12)),
                        })
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Kitobda nechta unit bor</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={currentDraft.totalUnits ?? 12}
                      onChange={(e) =>
                        updateDraft('book', {
                          totalUnits: Math.max(1, Math.min(120, Number(e.target.value) || 12)),
                        })
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400">
                  Har dars kuni ochilganda tanlangan guruh uchun bugungi Unit avtomatik birinchi bo&apos;lib ko&apos;rsatiladi.
                </p>
              </div>

              {/* File Picker */}
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300">
                      {uploadingState.book ? (
                        <Loader2 size={17} className="animate-spin" />
                      ) : (
                        <FileText size={17} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                        {uploadingState.book
                          ? `Yuklanmoqda · ${uploadProgressMap.book}%`
                          : currentDraft.fileName || 'PDF, DOCX yoki rasm fayl'}
                      </div>
                      <div className="text-[12px] text-slate-500 dark:text-slate-400">
                        {currentDraft.fileUrl
                          ? `Yuklandi · ${currentDraft.fileSize}`
                          : 'Maksimal hajm 25 MB'}
                      </div>
                    </div>
                  </div>

                  {uploadingState.book ? (
                    <button
                      type="button"
                      onClick={() => cancelUploadKey('book')}
                      className={SECONDARY_BTN_CLS}
                    >
                      <X size={14} />
                      <span>Bekor qilish</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => bookFileRef.current?.click()}
                      className={SECONDARY_BTN_CLS}
                    >
                      <Upload size={14} />
                      <span>{currentDraft.fileUrl ? 'Almashtirish' : 'Fayl tanlash'}</span>
                    </button>
                  )}
                </div>

                {uploadingState.book && (
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-slate-900 dark:bg-white transition-all duration-150"
                      style={{ width: `${uploadProgressMap.book}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIDEO PANEL */}
          {activeKind === 'video' && (
            <div className="space-y-3.5">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-100/70 dark:bg-white/[0.03] p-0.5">
                <button
                  type="button"
                  onClick={() => updateDraft('video', { videoInputMode: 'url' })}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition cursor-pointer ${
                    currentDraft.videoInputMode === 'url'
                      ? 'bg-white dark:bg-white/[0.1] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <LinkIcon size={13} />
                  <span>Havola</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateDraft('video', { videoInputMode: 'upload' })}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition cursor-pointer ${
                    currentDraft.videoInputMode === 'upload'
                      ? 'bg-white dark:bg-white/[0.1] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Upload size={13} />
                  <span>Video yuklash</span>
                </button>
              </div>

              {currentDraft.videoInputMode === 'url' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className={LABEL_CLS}>YouTube havolasi *</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          autoComplete="off"
                          value={currentDraft.videoUrl}
                          onChange={(e) => {
                            updateDraft('video', { videoUrl: e.target.value });
                            if (ytCheck.status !== 'idle') {
                              setYtCheck({
                                status: 'idle',
                                videoId: '',
                                title: '',
                                authorName: '',
                                thumbnailUrl: '',
                                error: '',
                              });
                            }
                          }}
                          onBlur={() => {
                            if (currentDraft.videoUrl.trim()) {
                              verifyYouTubeLink(currentDraft.videoUrl);
                            }
                          }}
                          placeholder="https://www.youtube.com/watch?v=..."
                          className={INPUT_CLS}
                        />
                        <button
                          type="button"
                          onClick={() => verifyYouTubeLink(currentDraft.videoUrl)}
                          disabled={!currentDraft.videoUrl.trim() || ytCheck.status === 'checking'}
                          className={SECONDARY_BTN_CLS + ' shrink-0 h-10'}
                        >
                          {ytCheck.status === 'checking' ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          <span>Tekshirish</span>
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Davomiyligi</label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={currentDraft.duration}
                        onChange={(e) => updateDraft('video', { duration: e.target.value })}
                        placeholder="14:30"
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>

                  {ytCheck.status === 'invalid' && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-600 dark:text-rose-300"
                    >
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{ytCheck.error}</span>
                    </div>
                  )}

                  {ytCheck.status === 'valid' && (
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                      {ytCheck.thumbnailUrl && (
                        <img
                          src={ytCheck.thumbnailUrl}
                          alt={ytCheck.title || 'YouTube preview'}
                          className="h-14 w-24 rounded-lg object-cover shrink-0 border border-white/10"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={13} />
                          <span>YouTube videosi tasdiqlandi</span>
                        </div>
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate mt-0.5">
                          {ytCheck.title || currentDraft.title || 'YouTube video'}
                        </div>
                        {ytCheck.authorName && (
                          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                            Kanal: {ytCheck.authorName}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300">
                        {uploadingState.video ? (
                          <Loader2 size={17} className="animate-spin" />
                        ) : (
                          <Video size={17} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                          {uploadingState.video
                            ? `Yuklanmoqda (${uploadProgressMap.video}%)`
                            : currentDraft.fileName || 'MP4 yoki WebM fayl'}
                        </div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">
                          {currentDraft.fileUrl
                            ? `Yuklandi · ${currentDraft.fileSize}`
                            : 'Maksimal hajm 25 MB'}
                        </div>
                      </div>
                    </div>

                    {uploadingState.video ? (
                      <button
                        type="button"
                        onClick={() => cancelUploadKey('video')}
                        className={SECONDARY_BTN_CLS}
                      >
                        <X size={14} />
                        <span>Bekor qilish</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => videoFileRef.current?.click()}
                        className={SECONDARY_BTN_CLS}
                      >
                        <Upload size={14} />
                        <span>Video yuklash</span>
                      </button>
                    )}
                  </div>

                  {uploadingState.video && (
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-slate-900 dark:bg-white transition-all duration-150"
                        style={{ width: `${uploadProgressMap.video}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3-MODE ELECTRONIC TEST BUILDER */}
          {activeKind === 'test' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Vaqt chegarasi, daqiqa</label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={currentDraft.timeLimitMin}
                    onChange={(e) =>
                      updateDraft('test', { timeLimitMin: Number(e.target.value) || 30 })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>O&apos;tish foizi</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={currentDraft.passScorePct}
                    onChange={(e) =>
                      updateDraft('test', { passScorePct: Number(e.target.value) || 70 })
                    }
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/70 dark:bg-white/[0.03] p-1">
                {[
                  { id: 'template', label: 'CSV shablon', icon: FileSpreadsheet },
                  { id: 'manual', label: "Qo'lda kiritish", icon: Plus },
                  { id: 'pdf_mock', label: 'PDF / Rasm Mock', icon: FileText },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = currentDraft.testMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      id={`test-mode-${m.id}`}
                      onClick={() => updateDraft('test', { testMode: m.id })}
                      className={`flex items-center justify-center gap-1.5 h-8 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-white/[0.1] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon size={13} />
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Mode 1: CSV Template Import */}
              {currentDraft.testMode === 'template' && (
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-4 space-y-3">
                  <div className="text-[13px] text-slate-600 dark:text-slate-300">
                    Shablonni yuklab oling, savollarni to&apos;ldiring va qayta yuklang.
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className={SECONDARY_BTN_CLS}
                    >
                      <Download size={14} />
                      <span>Shablonni yuklab olish</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => templateImportRef.current?.click()}
                      className={PRIMARY_BTN_CLS}
                    >
                      <Upload size={14} />
                      <span>CSV fayl yuklash</span>
                    </button>
                  </div>

                  {currentDraft.quizQuestions.some((q) => q.question.trim()) && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 size={14} />
                        {currentDraft.quizQuestions.filter((q) => q.question.trim()).length} ta savol yuklandi
                      </span>
                      <button
                        type="button"
                        onClick={() => updateDraft('test', { testMode: 'manual' })}
                        className="underline font-semibold cursor-pointer"
                      >
                        Tahrirlash
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Mode 2: Manual Question Editor */}
              {currentDraft.testMode === 'manual' && (
                <div className="space-y-3">
                  {currentDraft.quizQuestions.map((q, qIdx) => (
                    <div
                      key={qIdx}
                      className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-200">
                          Savol #{qIdx + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              activeQuestionImgIdxRef.current = qIdx;
                              questionImgRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 dark:border-white/[0.08] text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            {uploadingState.questionImgIdx === qIdx ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <ImageIcon size={12} />
                            )}
                            <span>{q.imageUrl ? 'Rasmni almashtirish' : 'Rasm'}</span>
                          </button>
                          {currentDraft.quizQuestions.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft('test', (d) => ({
                                  ...d,
                                  quizQuestions: d.quizQuestions.filter((_, i) => i !== qIdx),
                                }))
                              }
                              aria-label="Savolni o'chirish"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        type="text"
                        autoComplete="off"
                        value={q.question}
                        onChange={(e) =>
                          updateDraft('test', (d) => ({
                            ...d,
                            quizQuestions: d.quizQuestions.map((item, i) =>
                              i === qIdx ? { ...item, question: e.target.value } : item
                            ),
                          }))
                        }
                        placeholder="Savol matni..."
                        className={INPUT_CLS}
                      />

                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt={`Savol ${qIdx + 1}`}
                          className="max-h-28 rounded-lg object-contain"
                        />
                      )}

                      <input
                        type="text"
                        autoComplete="off"
                        value={q.formula || ''}
                        onChange={(e) =>
                          updateDraft('test', (d) => ({
                            ...d,
                            quizQuestions: d.quizQuestions.map((item, i) =>
                              i === qIdx ? { ...item, formula: e.target.value } : item
                            ),
                          }))
                        }
                        placeholder="Formula yoki qoida"
                        className="w-full h-9 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.02] px-3 text-[12.5px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 outline-none focus:border-slate-400 dark:focus:border-white/25"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, oIdx) => {
                          const isCorrect = q.correctIndex === oIdx;
                          return (
                            <div key={oIdx} className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft('test', (d) => ({
                                    ...d,
                                    quizQuestions: d.quizQuestions.map((item, i) =>
                                      i === qIdx ? { ...item, correctIndex: oIdx } : item
                                    ),
                                  }))
                                }
                                title="To'g'ri javob"
                                className={`h-7 w-7 shrink-0 rounded-md text-[12px] font-bold transition cursor-pointer ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-slate-400 hover:border-slate-400'
                                }`}
                              >
                                {String.fromCharCode(65 + oIdx)}
                              </button>
                              <input
                                type="text"
                                autoComplete="off"
                                value={opt}
                                onChange={(e) =>
                                  updateDraft('test', (d) => ({
                                    ...d,
                                    quizQuestions: d.quizQuestions.map((item, i) =>
                                      i === qIdx
                                        ? {
                                            ...item,
                                            options: item.options.map((o, j) =>
                                              j === oIdx ? e.target.value : o
                                            ),
                                          }
                                        : item
                                    ),
                                  }))
                                }
                                placeholder={`${String.fromCharCode(65 + oIdx)} variant`}
                                className="w-full h-8 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-white/[0.03] px-2.5 text-[12.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-slate-400 dark:focus:border-white/25"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      updateDraft('test', (d) => ({
                        ...d,
                        quizQuestions: [...d.quizQuestions, createEmptyQuestion()],
                      }))
                    }
                    className={SECONDARY_BTN_CLS}
                  >
                    <Plus size={14} />
                    <span>Savol qo&apos;shish</span>
                  </button>
                </div>
              )}

              {/* Mode 3: PDF / Image Mock Test + Answer Key */}
              {currentDraft.testMode === 'pdf_mock' && (
                <div className="space-y-3.5">
                  <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                          {uploadingState.testPdf
                            ? `Yuklanmoqda (${uploadProgressMap.testPdf}%)`
                            : currentDraft.fileName || 'PDF yoki rasm test fayli'}
                        </div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">
                          {currentDraft.fileUrl
                            ? `Yuklandi · ${currentDraft.fileSize}`
                            : 'Savollar chapda, javob varaqasi o‘ngda ko‘rsatiladi'}
                        </div>
                      </div>
                      {uploadingState.testPdf ? (
                        <button
                          type="button"
                          onClick={() => cancelUploadKey('testPdf')}
                          className={SECONDARY_BTN_CLS}
                        >
                          <X size={14} />
                          <span>Bekor qilish</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => pdfMockFileRef.current?.click()}
                          className={SECONDARY_BTN_CLS}
                        >
                          <Upload size={14} />
                          <span>Fayl tanlash</span>
                        </button>
                      )}
                    </div>
                    {uploadingState.testPdf && (
                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-slate-900 dark:bg-white transition-all duration-150"
                          style={{ width: `${uploadProgressMap.testPdf}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
                        Javoblar kaliti
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={currentDraft.totalQuestions}
                        onChange={(e) => {
                          const cnt = Math.max(
                            1,
                            Math.min(60, Number(e.target.value) || 10)
                          );
                          updateDraft('test', (d) => {
                            const nextKey = { ...d.answerKey };
                            for (let i = 0; i < cnt; i++) {
                              if (!nextKey[i]) nextKey[i] = 'A';
                            }
                            return { ...d, totalQuestions: cnt, answerKey: nextKey };
                          });
                        }}
                        className="w-20 h-8 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04] px-2.5 text-[13px] font-semibold text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.02] p-3">
                      {Array.from({
                        length: Math.min(60, Math.max(1, currentDraft.totalQuestions || 10)),
                      }).map((_, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <span className="w-6 text-[11.5px] font-semibold text-slate-400 tabular-nums">
                            {idx + 1}.
                          </span>
                          {(['A', 'B', 'C', 'D']).map((letter) => {
                            const selected = (currentDraft.answerKey?.[idx] || 'A') === letter;
                            return (
                              <button
                                key={letter}
                                type="button"
                                onClick={() =>
                                  updateDraft('test', (d) => ({
                                    ...d,
                                    answerKey: { ...d.answerKey, [idx]: letter },
                                  }))
                                }
                                className={`h-6 w-6 rounded text-[11px] font-bold transition cursor-pointer ${
                                  selected
                                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                                    : 'border border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-slate-400 hover:border-slate-400'
                                }`}
                              >
                                {letter}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Description + Cover */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
            <div>
              <label className={LABEL_CLS}>Izoh</label>
              <input
                type="text"
                autoComplete="off"
                value={currentDraft.desc}
                onChange={(e) => updateDraft(activeKind, { desc: e.target.value })}
                placeholder="Material haqida qisqacha..."
                className={INPUT_CLS}
              />
            </div>

            <button
              type="button"
              disabled={uploadingState.cover}
              onClick={() => coverFileRef.current?.click()}
              className={`${SECONDARY_BTN_CLS} h-10`}
            >
              {uploadingState.cover ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <ImageIcon size={14} />
              )}
              <span>{currentDraft.cover ? 'Muqova tanlandi' : 'Muqova'}</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(currentDraft.isPrimary)}
              onChange={(e) => updateDraft(activeKind, { isPrimary: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-slate-900 dark:accent-white"
            />
            <span>Asosiy qo&apos;llanma sifatida belgilash</span>
          </label>

          {/* Inline Error */}
          {inlineError && (
            <div
              id="libraryUploadInlineError"
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-600 dark:text-rose-400"
            >
              <AlertCircle size={15} className="shrink-0" />
              <span>{inlineError}</span>
            </div>
          )}

          {/* Unsaved Exit Confirmation */}
          {exitConfirmOpen && (
            <div className="flex items-center justify-between flex-wrap gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
              <span className="text-[13px] font-semibold text-slate-900 dark:text-amber-100">
                Yuklangan ma&apos;lumotlarni saqlamoqchimisiz?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className={SECONDARY_BTN_CLS}
                >
                  Saqlamasdan chiqish
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={PRIMARY_BTN_CLS}
                >
                  Saqlash
                </button>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200/80 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={requestClose}
              className={SECONDARY_BTN_CLS}
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              id="btnSubmitLibraryUpload"
              disabled={isSubmitting}
              className={PRIMARY_BTN_CLS}
            >
              {isSubmitting ? 'Saqlanmoqda...' : 'Saqlash'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
