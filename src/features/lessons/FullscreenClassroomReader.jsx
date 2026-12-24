import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Highlighter,
  PenTool,
  Eraser,
  Hand,
  Crosshair,
  Undo2,
  Trash2,
  Timer,
  Play,
  Pause,
  RotateCcw,
  PanelRightClose,
  PanelRightOpen,
  BookOpen,
  Columns2,
  Square,
  Users,
  FileText,
  Scan,
  Maximize,
  SlidersHorizontal,
  Minus,
  Plus,
  ChevronUp,
  ChevronDown,
  PlayCircle,
} from 'lucide-react';
import {
  fetchCatalogBooks,
  getMaterialAccessUrl,
  updateCatalogBookOffset,
} from '../../services/nvidiaAiService';
import {
  getCatalogBookBySlug,
  getCatalogBookByR2Key,
  getPairedCatalogBook,
  computePdfPage,
  computePrintedPage,
  clampCatalogPageOffset,
  resolveUnitContextForPrintedPage,
} from '../../../shared/catalogBooksData';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { extractStoragePath } from '../../services/chatMediaCache';
import { getYouTubeEmbedUrl } from './libraryUtils';
import { ReaderArtifactViewer } from './ReaderArtifactViewer';
import { getBookTypeMeta } from './lessonUploadUtils';
import { readCachedBookUnitKits } from './MyLessonsScreen';
import { clampZoom, stepZoom } from './readerInteractionUtils';
import PdfPageViewer from './PdfPageViewer';
import BookAiSidePanel from './BookAiSidePanel';
import DeviceBookStatusBadge from './DeviceBookStatusBadge';

const ANNOTATION_COLORS = [
  { id: 'yellow', label: 'Sariq', value: '#FACC15' },
  { id: 'green', label: 'Yashil', value: '#22C55E' },
  { id: 'pink', label: 'Pushti', value: '#EC4899' },
  { id: 'blue', label: "Ko'k", value: '#3B82F6' },
  { id: 'red', label: 'Qizil', value: '#EF4444' },
  { id: 'black', label: 'Qora', value: '#0F172A' },
];

const STROKE_WIDTHS = [
  { id: 'thin', label: 'Ingichka', pen: 2.5, marker: 16 },
  { id: 'medium', label: "O'rta", pen: 4.5, marker: 24 },
  { id: 'thick', label: 'Qalin', pen: 8, marker: 34 },
];

const TIMER_PRESETS_MIN = [5, 10, 15, 30, 45];

function formatTimerClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export default function FullscreenClassroomReader({
  material: initialMaterial,
  groupBooks = [],
  activeGroup,
  todaysUnit,
  initialPage = 1,
  initialPrintedPage = null,
  initialPageOffset = 0,
  catalogSlug = '',
  initialUnit = null,
  initialUnitTitle = '',
  initialUnitContext = null,
  onOpenCatalogR2Manager = null,
  onClose,
}) {
  const safeStartPage = Math.max(1, Math.floor(Number(initialPage) || 1));
  const [activeMaterial, setActiveMaterial] = useState(initialMaterial);
  const [page, setPage] = useState(safeStartPage);
  const [totalPages, setTotalPages] = useState(Math.max(1, safeStartPage));
  const [pageInput, setPageInput] = useState(String(safeStartPage));
  const [offsetBySlug, setOffsetBySlug] = useState(() => {
    const slug = String(
      initialMaterial?.catalogSlug || initialMaterial?.catalog_slug || catalogSlug || ''
    ).trim();
    const rawOff = Number(initialPageOffset ?? initialMaterial?.pageOffset ?? 0);
    return slug && Number.isFinite(rawOff) ? { [slug]: Math.trunc(rawOff) } : {};
  });
  const [savingOffset, setSavingOffset] = useState(false);

  useEffect(() => {
    setActiveMaterial(initialMaterial);
    const slug = String(
      initialMaterial?.catalogSlug || initialMaterial?.catalog_slug || catalogSlug || ''
    ).trim();
    const rawOff = Number(initialPageOffset ?? initialMaterial?.pageOffset ?? 0);
    if (slug && Number.isFinite(rawOff)) {
      setOffsetBySlug((prev) => ({ ...prev, [slug]: Math.trunc(rawOff) }));
    }
  }, [initialMaterial, catalogSlug, initialPageOffset]);

  useEffect(() => {
    const nextStart = Math.max(1, Math.floor(Number(initialPage) || 1));
    setPage(nextStart);
    setPageInput(String(nextStart));
    setTotalPages((prev) => Math.max(prev, nextStart));
  }, [initialPage, initialMaterial?.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOffsetEvent = (ev) => {
      const slug = String(ev?.detail?.slug || '').trim();
      const nextOffset = Number(ev?.detail?.pageOffset);
      if (slug && Number.isFinite(nextOffset)) {
        setOffsetBySlug((prev) => ({ ...prev, [slug]: Math.trunc(nextOffset) }));
      }
    };
    window.addEventListener('bis:catalog-offset-updated', onOffsetEvent);
    return () => window.removeEventListener('bis:catalog-offset-updated', onOffsetEvent);
  }, []);

  const material = activeMaterial || initialMaterial;
  const containerRef = useRef(null);

  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [fitMode, setFitMode] = useState('fit-width'); // 'fit-width' | 'fit-page' | 'custom'
  const [zoom, setZoom] = useState(100);
  const [pageMode, setPageMode] = useState('single'); // 'single' | 'double'
  const [signedUrl, setSignedUrl] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleViewportResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobileViewport(mobile);
      if (mobile) {
        setPageMode('single');
      }
    };
    handleViewportResize();
    window.addEventListener('resize', handleViewportResize);
    return () => window.removeEventListener('resize', handleViewportResize);
  }, []);

  // Classroom annotation & navigation tools — Hand ('hand') is default active tool
  const [tool, setTool] = useState('hand'); // 'hand' | 'highlighter' | 'pen' | 'laser' | 'eraser'
  const [activeColor, setActiveColor] = useState(ANNOTATION_COLORS[0].value);
  const [widthId, setWidthId] = useState('medium');
  const [strokesByPage, setStrokesByPage] = useState({});
  const [undoHistoryByPage, setUndoHistoryByPage] = useState({});

  // Lesson timer state
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(15 * 60);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState(15 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Clean Classroom Assistant drawer, optional visual artifact modal, collapsible Row 2 tools
  // Desktop (>=768px) starts open; Mobile (<768px) starts collapsed to maximize textbook viewport
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [artifactMode, setArtifactMode] = useState('presentation'); // 'split' | 'presentation'
  const [toolsBarOpen, setToolsBarOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 768
  );

  // Live visible page text hint (when client pdfjs extracts text)
  const [currentPageText, setCurrentPageText] = useState('');
  const [visualLoading, setVisualLoading] = useState(false);

  const rawUrl = signedUrl || material?.fileUrl || material?.url || material?.videoUrl || '';
  const storagePath = useMemo(
    () =>
      material?.storagePath ||
      material?.storage_path ||
      material?.r2_key ||
      material?.file_path ||
      extractStoragePath(rawUrl) ||
      '',
    [
      material?.storagePath,
      material?.storage_path,
      material?.r2_key,
      material?.file_path,
      rawUrl,
    ]
  );

  const catalogDef = useMemo(() => {
    const slug = String(
      material?.catalogSlug || material?.catalog_slug || catalogSlug || ''
    ).trim();
    if (slug) {
      const bySlug = getCatalogBookBySlug(slug);
      if (bySlug) return bySlug;
    }
    if (storagePath) {
      const byKey = getCatalogBookByR2Key(storagePath);
      if (byKey) return byKey;
    }
    return null;
  }, [material?.catalogSlug, material?.catalog_slug, catalogSlug, storagePath]);

  const [catalogReadyMap, setCatalogReadyMap] = useState({});

  const pairedCatalogDef = useMemo(
    () => (catalogDef ? getPairedCatalogBook(catalogDef.slug) : null),
    [catalogDef]
  );

  useEffect(() => {
    if (!pairedCatalogDef?.slug) return undefined;
    let alive = true;
    fetchCatalogBooks({ refresh: false })
      .then((res) => {
        if (!alive || !Array.isArray(res?.books)) return;
        const next = {};
        res.books.forEach((b) => {
          if (b?.slug) next[b.slug] = Boolean(b.r2Exists);
        });
        setCatalogReadyMap(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pairedCatalogDef?.slug]);

  const canSwitchSbWb = Boolean(
    pairedCatalogDef &&
      catalogDef &&
      catalogReadyMap[catalogDef.slug] === true &&
      catalogReadyMap[pairedCatalogDef.slug] === true
  );

  const pageOffset = useMemo(() => {
    if (!catalogDef) return 0;
    const mapped = offsetBySlug[catalogDef.slug];
    if (Number.isFinite(Number(mapped))) return clampCatalogPageOffset(Number(mapped));
    const matOff = Number(material?.pageOffset ?? material?.page_offset);
    if (Number.isFinite(matOff)) return clampCatalogPageOffset(matOff);
    return clampCatalogPageOffset(catalogDef.defaultPageOffset || 0);
  }, [catalogDef, offsetBySlug, material?.pageOffset, material?.page_offset]);

  const printedPage = useMemo(() => {
    if (!catalogDef) return initialPrintedPage || page;
    return computePrintedPage(page, pageOffset);
  }, [catalogDef, initialPrintedPage, page, pageOffset]);

  const liveUnitContext = useMemo(() => {
    if (catalogDef) {
      const resolved = resolveUnitContextForPrintedPage(catalogDef, printedPage, pageOffset);
      if (resolved) return resolved;
    }
    if (initialUnitContext) {
      return {
        ...initialUnitContext,
        pageOffset,
      };
    }
    return null;
  }, [catalogDef, printedPage, pageOffset, initialUnitContext]);

  const handleAdjustPageOffset = useCallback(
    async (delta) => {
      if (!catalogDef || savingOffset) return;
      const prevOffset = pageOffset;
      const nextOffset = clampCatalogPageOffset(pageOffset + delta);
      if (nextOffset === prevOffset) return;
      // PDF sahifa joyidan jilmaydi — faqat bosma bet raqami to'g'rilanadi va bazaga abadiy saqlanadi
      setOffsetBySlug((prev) => ({ ...prev, [catalogDef.slug]: nextOffset }));
      setSavingOffset(true);
      try {
        const res = await updateCatalogBookOffset(catalogDef.slug, nextOffset);
        if (res && res.ok === false) {
          throw new Error(res.error || "Moslash saqlanmadi");
        }
        window.dispatchEvent(
          new CustomEvent('bis:catalog-offset-updated', {
            detail: { slug: catalogDef.slug, pageOffset: nextOffset },
          })
        );
      } catch (err) {
        setOffsetBySlug((prev) => ({ ...prev, [catalogDef.slug]: prevOffset }));
        window.alert?.(err?.message || "Sahifa moslashini saqlab bo'lmadi. Qayta urinib ko'ring.");
      } finally {
        setSavingOffset(false);
      }
    },
    [catalogDef, savingOffset, pageOffset]
  );

  const handleSwitchPairedBook = useCallback(
    (targetRole) => {
      if (!catalogDef || !pairedCatalogDef) return;
      const currentIsWb = catalogDef.bookRole === 'workbook';
      if ((targetRole === 'wb' && currentIsWb) || (targetRole === 'sb' && !currentIsWb)) {
        return;
      }
      const targetDef = pairedCatalogDef;
      const targetOffset = clampCatalogPageOffset(
        Number(offsetBySlug[targetDef.slug] ?? targetDef.defaultPageOffset ?? 0)
      );
      const activeUnitNum = Number(
        liveUnitContext?.unitNumber || initialUnit || activeGroup?.currentUnit || 1
      );
      const matchingUnit =
        targetDef.units.find((u) => Number(u.unitNumber) === activeUnitNum) ||
        targetDef.units[0] ||
        null;

      let targetPrinted = 1;
      if (targetRole === 'wb') {
        targetPrinted =
          Number(liveUnitContext?.wbPageStart) ||
          Number(matchingUnit?.wbPageStart) ||
          Number(matchingUnit?.pageStart) ||
          1;
      } else {
        targetPrinted =
          Number(liveUnitContext?.sbPageStart) ||
          Number(matchingUnit?.sbPageStart) ||
          Number(matchingUnit?.pageStart) ||
          1;
      }
      const nextPdfPage = computePdfPage(targetPrinted, targetOffset);
      setActiveMaterial({
        ...material,
        id: targetDef.slug,
        title: targetDef.title,
        storagePath: targetDef.r2Key,
        r2_key: targetDef.r2Key,
        file_path: targetDef.r2Key,
        catalogSlug: targetDef.slug,
        catalog_slug: targetDef.slug,
        pairedCatalogSlug: catalogDef.slug,
        pageOffset: targetOffset,
        totalPages: targetDef.totalPrintedPages,
      });
      setPage(nextPdfPage);
      setPageInput(String(nextPdfPage));
      setTotalPages(Math.max(nextPdfPage, targetDef.totalPrintedPages || 1));
    },
    [
      catalogDef,
      pairedCatalogDef,
      offsetBySlug,
      liveUnitContext,
      initialUnit,
      activeGroup?.currentUnit,
      material,
    ]
  );

  const isPdf = useMemo(() => {
    const u = String(rawUrl || '').toLowerCase();
    const fn = String(material?.fileName || '').toLowerCase();
    const sp = String(storagePath || '').toLowerCase();
    return (
      Boolean(catalogDef) ||
      u.includes('.pdf') ||
      fn.endsWith('.pdf') ||
      sp.endsWith('.pdf') ||
      u.startsWith('data:application/pdf')
    );
  }, [catalogDef, rawUrl, material?.fileName, storagePath]);

  const isImage = useMemo(() => {
    const u = String(rawUrl || '').toLowerCase();
    const fn = String(material?.fileName || '').toLowerCase();
    return (
      /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u) ||
      /\.(png|jpe?g|webp|gif)$/i.test(fn) ||
      u.startsWith('data:image/')
    );
  }, [rawUrl, material?.fileName]);

  const isVideo = material?.kind === 'video';

  const ytEmbed = useMemo(() => {
    if (!isVideo) return '';
    return getYouTubeEmbedUrl(material?.videoUrl || rawUrl);
  }, [isVideo, material?.videoUrl, rawUrl]);

  const ytCinemaUrl = useMemo(() => {
    if (!ytEmbed) return '';
    const sep = ytEmbed.includes('?') ? '&' : '?';
    return `${ytEmbed}${sep}rel=0&modestbranding=1&fs=1`;
  }, [ytEmbed]);

  const activeStrokeWidth = useMemo(
    () => STROKE_WIDTHS.find((w) => w.id === widthId) || STROKE_WIDTHS[1],
    [widthId]
  );

  const pageStrokes = useMemo(() => strokesByPage[page] || [], [strokesByPage, page]);

  // Resolve fresh signed URL if material has ID
  useEffect(() => {
    let active = true;
    setSignedUrl('');
    setCurrentPageText('');
    if (!material?.id) return undefined;
    getMaterialAccessUrl(material.id, 'read')
      .then((fresh) => {
        if (active && fresh) setSignedUrl(fresh);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [material?.id]);

  // Track browser Fullscreen state (native fullscreen entered only via user click to avoid console warnings)
  useEffect(() => {
    const handleFsChange = () => setIsNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  const handleZoomIn = useCallback(() => {
    setFitMode('custom');
    setZoom((z) => stepZoom(z, 1));
  }, []);

  const handleZoomOut = useCallback(() => {
    setFitMode('custom');
    setZoom((z) => stepZoom(z, -1));
  }, []);

  const handleZoomReset = useCallback(() => {
    setFitMode('fit-width');
    setZoom(100);
  }, []);

  const handleInteractiveZoomChange = useCallback((nextZoomValue) => {
    setFitMode('custom');
    setZoom(clampZoom(nextZoomValue));
  }, []);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      const step = pageMode === 'double' ? 2 : 1;
      if (e.key === 'Escape' && !document.fullscreenElement) {
        if (activeArtifact) {
          setActiveArtifact(null);
          return;
        }
        onClose?.();
      } else if (e.key === 'ArrowRight') {
        setPage((p) => Math.min(totalPages, p + step));
      } else if (e.key === 'ArrowLeft') {
        setPage((p) => Math.max(1, p - step));
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-') {
        handleZoomOut();
      } else if (e.key === '0') {
        handleZoomReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pageMode, totalPages, activeArtifact, handleZoomIn, handleZoomOut, handleZoomReset]);

  useEffect(() => {
    setPageInput(String(catalogDef ? printedPage : page));
  }, [page, printedPage, catalogDef]);

  useEffect(() => {
    if (!timerRunning) return undefined;
    const id = setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const toggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (containerRef.current?.requestFullscreen) await containerRef.current.requestFullscreen();
    } catch {
      // ignore
    }
  };

  const handleTotalPagesChange = useCallback((count) => {
    const safe = Math.max(1, Number(count) || 1);
    setTotalPages(safe);
    setPage((prev) => Math.min(safe, Math.max(1, prev)));
  }, []);

  const handlePageTextExtracted = useCallback((_pageNum, extractedText) => {
    if (extractedText) setCurrentPageText(extractedText);
  }, []);

  const handleStrokesChange = useCallback((targetPage, nextStrokes, prevSnapshot = null) => {
    setStrokesByPage((prev) => {
      const previous = Array.isArray(prevSnapshot) ? prevSnapshot : prev[targetPage] || [];
      setUndoHistoryByPage((hist) => {
        const stack = hist[targetPage] || [];
        return {
          ...hist,
          [targetPage]: [...stack.slice(-24), previous],
        };
      });
      return {
        ...prev,
        [targetPage]: nextStrokes,
      };
    });
  }, []);

  const pageUndoStack = useMemo(() => undoHistoryByPage[page] || [], [undoHistoryByPage, page]);

  const handleUndoStroke = () => {
    if (pageUndoStack.length > 0) {
      const prevStrokes = pageUndoStack[pageUndoStack.length - 1];
      setUndoHistoryByPage((hist) => ({
        ...hist,
        [page]: (hist[page] || []).slice(0, -1),
      }));
      setStrokesByPage((prev) => ({
        ...prev,
        [page]: prevStrokes,
      }));
      return;
    }
    setStrokesByPage((prev) => {
      const current = prev[page] || [];
      if (current.length === 0) return prev;
      return { ...prev, [page]: current.slice(0, -1) };
    });
  };

  const handleClearPageStrokes = () => {
    if (pageStrokes.length === 0) return;
    handleStrokesChange(page, [], pageStrokes);
  };

  const handleOpenPresentation = useCallback((artifact) => {
    if (!artifact) return;
    setActiveArtifact(artifact);
    setArtifactMode('presentation');
  }, []);

  const handleGenerateClassroomVisual = async (topic, style = 'diagram') => {
    const cleanTopic = String(topic || `${material?.title || 'Dars mavzusi'} (${page}-bet)`).trim();
    if (!cleanTopic || visualLoading) return;
    setVisualLoading(true);
    try {
      const token =
        typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
      const resp = await fetch(resolveApiUrl('/api/library/generate-visual'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          prompt: cleanTopic,
          topic: cleanTopic,
          bookId: material?.id || '',
          bookTitle: material?.title || 'BIS Kutubxona',
          page,
          pageText: currentPageText,
          style,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.visual?.imageUrl) {
        return;
      }
      const v = data.visual;
      const visualArtifact = {
        id: v.id || `vis-${Date.now()}`,
        kind: 'visual',
        kindLabel: 'Sinf vizual sxemasi',
        title: v.title || cleanTopic,
        subtitle: `${material?.title || 'Kitob'} · ${page}-bet`,
        bookTitle: material?.title || 'Kitob',
        imageUrl: v.imageUrl,
        mimeType: v.mimeType || 'image/png',
        caption: v.caption || '',
        content: v.caption || v.title || '',
      };
      setActiveArtifact(visualArtifact);
      setArtifactMode('presentation');
    } catch {
      // non-fatal
    } finally {
      setVisualLoading(false);
    }
  };

  const activeUnitBadge = useMemo(() => {
    if (liveUnitContext?.unitTitle) return String(liveUnitContext.unitTitle);
    if (initialUnitTitle) return String(initialUnitTitle);
    if (Number(initialUnit) > 0) return `Unit ${Number(initialUnit)}`;
    if (!material?.isLibraryExtra && todaysUnit?.unitLabel) return String(todaysUnit.unitLabel);
    return '';
  }, [
    liveUnitContext?.unitTitle,
    initialUnitTitle,
    initialUnit,
    material?.isLibraryExtra,
    todaysUnit?.unitLabel,
  ]);

  const maxDisplayedPrintedPage = useMemo(() => {
    if (!catalogDef) return totalPages;
    return Math.max(1, totalPages - pageOffset);
  }, [catalogDef, totalPages, pageOffset]);

  const handlePageSubmit = (e) => {
    e.preventDefault();
    const rawNum = parseInt(pageInput, 10) || 1;
    if (catalogDef) {
      const targetPdf = computePdfPage(rawNum, pageOffset);
      setPage(Math.min(totalPages, Math.max(1, targetPdf)));
    } else {
      const parsed = Math.min(totalPages, Math.max(1, rawNum));
      setPage(parsed);
    }
  };

  if (!material) return null;

  const readerNode = (
    <div
      ref={containerRef}
      id="fullscreenClassroomReader"
      data-testid="fullscreen-classroom-reader"
      className="fixed inset-0 z-[1500] w-screen h-[100dvh] max-w-none overflow-hidden flex flex-col bg-[#0B0F17] text-slate-100 select-none"
    >
      {/* Row 1: Navigation & View Header — Clean minimal bar for Video Cinema mode; full controls for Books */}
      {!(isVideo && isNativeFullscreen) && (
      <header
        data-testid="reader-topbar-header"
        className={`w-full min-w-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2.5 sm:px-3.5 border-b border-white/[0.08] shrink-0 ${
          isVideo ? 'h-12 py-0 bg-[#0E131D]' : 'py-2 bg-[#161B26]'
        }`}
      >
        {/* Row 1 Left (order-1): Title + Compact Metadata */}
        <div
          className={`order-1 flex items-center gap-2.5 min-w-0 flex-1 ${
            isVideo
              ? 'max-w-[calc(100%-210px)] sm:max-w-[65%]'
              : 'md:flex-initial max-w-[calc(100%-156px)] sm:max-w-[320px] xl:max-w-[360px]'
          }`}
        >
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
              isVideo
                ? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
                : 'bg-indigo-500/20 text-indigo-300 border-indigo-400/25'
            }`}
          >
            {isVideo ? <PlayCircle size={16} /> : <BookOpen size={15} />}
          </div>
          <div className="min-w-0 overflow-hidden">
            <div
              data-testid="reader-book-title"
              className="text-[13.5px] font-bold text-white truncate leading-tight"
            >
              {material.title}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 min-w-0 overflow-hidden">
              {isVideo ? (
                <>
                  <span className="font-semibold text-slate-300 truncate">
                    {material.levelBadge || material.level || 'Video dars'}
                  </span>
                  {material.subject && (
                    <>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      <span className="text-slate-400 truncate">{material.subject}</span>
                    </>
                  )}
                  {material.duration && (
                    <>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0">{material.duration}</span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <Users size={10} className="text-indigo-300 shrink-0" />
                  <span className="font-medium text-slate-300 truncate max-w-[100px]">
                    {activeGroup?.name || 'Darslik'}
                  </span>
                  {activeUnitBadge ? (
                    <>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      <span className="text-emerald-300 font-semibold truncate max-w-[140px]">
                        {activeUnitBadge}
                      </span>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      <span className="text-sky-300 font-semibold tabular-nums shrink-0">
                        {catalogDef ? `${printedPage}-bet` : `${page}-bet`}
                      </span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      <span className="text-sky-300 font-semibold tabular-nums shrink-0">
                        {catalogDef ? `${printedPage}-bet` : `${page}-bet`}
                      </span>
                    </>
                  )}
                </>
              )}
              {!isVideo && (
                <DeviceBookStatusBadge
                  slug={catalogDef?.slug || ''}
                  r2Key={catalogDef?.r2Key || ''}
                  storagePath={storagePath}
                  bookId={material?.id || ''}
                  rawUrl={signedUrl || material?.fileUrl || ''}
                  title={catalogDef?.title || material?.title || 'Darslik'}
                  interactive
                  compact
                  darkSurface
                  className="ml-1.5"
                />
              )}
            </div>
          </div>

          {canSwitchSbWb && (
            <div
              data-testid="reader-laser-sb-wb-switch"
              className="inline-flex items-center rounded-lg border border-white/[0.12] bg-white/[0.04] p-0.5 ml-1 shrink-0"
              role="group"
              aria-label="Student's Book va Workbook almashtirgich"
            >
              <button
                type="button"
                data-testid="btn-reader-switch-sb"
                onClick={() => handleSwitchPairedBook('sb')}
                className={`h-7 px-2.5 rounded-md text-[11.5px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  catalogDef.bookRole !== 'workbook'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                SB
              </button>
              <button
                type="button"
                data-testid="btn-reader-switch-wb"
                onClick={() => handleSwitchPairedBook('wb')}
                className={`h-7 px-2.5 rounded-md text-[11.5px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  catalogDef.bookRole === 'workbook'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                WB
              </button>
            </div>
          )}

          {!isVideo && Array.isArray(groupBooks) && groupBooks.length > 1 && !pairedCatalogDef && (
            <div
              data-testid="reader-group-books-switcher"
              className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5 ml-1 shrink-0"
            >
              {groupBooks.map((gb) => {
                const isSelected = gb?.id === material?.id;
                const meta = getBookTypeMeta(gb?.bookType || gb?.book_type);
                return (
                  <button
                    key={gb.id}
                    type="button"
                    onClick={() => {
                      const targetU = Number(initialUnit || activeGroup?.currentUnit || 1);
                      const cachedKits = readCachedBookUnitKits(gb.id) || [];
                      const matchedKit =
                        cachedKits.find((k) => Number(k?.unit_number) === targetU) ||
                        cachedKits[0] ||
                        null;
                      const jumpP = Math.max(1, Number(matchedKit?.page_start) || 1);
                      setActiveMaterial(gb);
                      setPage(jumpP);
                      setPageInput(String(jumpP));
                    }}
                    className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="truncate max-w-[96px]">{gb.title}</span>
                    <span className="text-[10px] opacity-80 hidden 2xl:inline">({meta.label})</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Row 2 on Mobile / Center on Desktop: Book View Controls (Hidden for Video lessons) */}
        {!isVideo && (
        <div
          data-testid="reader-view-controls"
          className="order-3 md:order-2 w-full md:w-auto flex items-center gap-1.5 min-w-0 overflow-x-auto md:overflow-visible md:flex-wrap pt-1.5 md:pt-0 border-t border-white/[0.07] md:border-t-0"
        >
          {/* Fit Mode: Eniga | Sahifa */}
          <div
            className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5 shrink-0"
            role="group"
            aria-label="Sahifa o'lchami rejimi"
          >
            <button
              type="button"
              data-testid="btn-reader-fit-width"
              aria-pressed={fitMode === 'fit-width'}
              onClick={() => {
                setFitMode('fit-width');
                setZoom(100);
              }}
              title="Eniga moslash"
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                fitMode === 'fit-width'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Maximize size={12} />
              <span>Eniga</span>
            </button>
            <button
              type="button"
              data-testid="btn-reader-fit-page"
              aria-pressed={fitMode === 'fit-page'}
              onClick={() => {
                setFitMode('fit-page');
                setZoom(100);
              }}
              title="Sahifaga to'liq moslash"
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                fitMode === 'fit-page'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Scan size={12} />
              <span>Sahifa</span>
            </button>
          </div>

          {/* Zoom: - | 100% (click resets to 100%) | + */}
          <div
            className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5 shrink-0"
            role="group"
            aria-label="Yaqinlashtirish boshqaruvi"
          >
            <button
              type="button"
              data-testid="btn-reader-zoom-out"
              onClick={handleZoomOut}
              disabled={zoom <= 50}
              aria-label="Kichiklashtirish"
              title="Kichiklashtirish (-)"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-200 hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer transition-colors"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              data-testid="btn-reader-zoom-reset"
              onClick={handleZoomReset}
              title="100% ga qaytarish (0)"
              aria-label={`Masshtab ${zoom}%, 100% ga qaytarish`}
              className={`h-7 px-2 rounded-md text-[12px] font-semibold tabular-nums min-w-[48px] text-center cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                zoom !== 100
                  ? 'bg-indigo-500/25 text-indigo-100 hover:bg-indigo-500/35'
                  : 'text-slate-100 hover:bg-white/[0.1]'
              }`}
            >
              {zoom}%
            </button>
            <button
              type="button"
              data-testid="btn-reader-zoom-in"
              onClick={handleZoomIn}
              disabled={zoom >= 250}
              aria-label="Kattalashtirish"
              title="Kattalashtirish (+)"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-200 hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer transition-colors"
            >
              <Plus size={14} />
            </button>
          </div>

          {/* Page Navigation: < [page] / total > */}
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5 shrink-0">
            <button
              type="button"
              data-testid="reader-prev-page"
              onClick={() => setPage((p) => Math.max(1, p - (pageMode === 'double' ? 2 : 1)))}
              disabled={page <= 1}
              aria-label="Oldingi sahifa"
              title="Oldingi sahifa (←)"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-200 hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer transition-colors"
            >
              <ChevronLeft size={15} />
            </button>
            <form onSubmit={handlePageSubmit} className="inline-flex items-center px-1">
              <input
                type="text"
                inputMode="numeric"
                data-testid="reader-page-input"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                onBlur={handlePageSubmit}
                aria-label="Sahifa raqami"
                className="w-10 h-6 rounded bg-white/[0.09] text-center text-[12px] font-semibold text-white outline-none focus:ring-1 focus:ring-indigo-400 tabular-nums"
              />
              <span className="ml-1 text-[12px] text-slate-400 tabular-nums whitespace-nowrap">
                / {catalogDef ? maxDisplayedPrintedPage : totalPages}
                {catalogDef && pageOffset !== 0 ? ` (PDF ${page})` : ''}
              </span>
            </form>
            <button
              type="button"
              data-testid="reader-next-page"
              onClick={() =>
                setPage((p) => Math.min(totalPages, p + (pageMode === 'double' ? 2 : 1)))
              }
              disabled={page >= totalPages}
              aria-label="Keyingi sahifa"
              title="Keyingi sahifa (→)"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-200 hover:bg-white/[0.1] hover:text-white disabled:opacity-35 cursor-pointer transition-colors"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Spread Mode: 1-bet | 2-bet (Always available) */}
          <div
            className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5 shrink-0"
            role="group"
            aria-label="Sahifa ko'rinishi: 1-bet yoki 2-bet"
          >
            <button
              type="button"
              data-testid="btn-reader-mode-single"
              aria-pressed={pageMode === 'single'}
              onClick={() => setPageMode('single')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                pageMode === 'single'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Square size={11} />
              <span>1-bet</span>
            </button>
            <button
              type="button"
              data-testid="btn-reader-mode-double"
              aria-pressed={pageMode === 'double'}
              disabled={isMobileViewport}
              onClick={() => {
                if (!isMobileViewport) setPageMode('double');
              }}
              title={isMobileViewport ? "Kichik ekranda faqat 1-bet rejimi faol" : '2-bet ko\'rinish'}
              className={`hidden md:inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                pageMode === 'double'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Columns2 size={11} />
              <span>2-bet</span>
            </button>
          </div>

          {/* Catalog Printed-to-PDF Page Calibration */}
          {catalogDef && (
            <div
              data-testid="reader-page-offset-control"
              title="Bosma kitob betini PDF sahifasiga moslash"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 shrink-0"
            >
              <SlidersHorizontal size={11} className="text-indigo-300 mr-0.5 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-300 whitespace-nowrap hidden sm:inline">
                Moslash
              </span>
              <button
                type="button"
                data-testid="btn-reader-offset-minus"
                disabled={savingOffset}
                onClick={() => handleAdjustPageOffset(-1)}
                aria-label="Bet moslash -1"
                className="h-6 w-6 inline-flex items-center justify-center rounded text-slate-300 hover:bg-white/[0.1] hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <Minus size={12} />
              </button>
              <span
                data-testid="reader-offset-value"
                className="min-w-[26px] text-center text-[11.5px] font-bold tabular-nums text-indigo-200"
              >
                {pageOffset > 0 ? `+${pageOffset}` : String(pageOffset)}
              </span>
              <button
                type="button"
                data-testid="btn-reader-offset-plus"
                disabled={savingOffset}
                onClick={() => handleAdjustPageOffset(1)}
                aria-label="Bet moslash +1"
                className="h-6 w-6 inline-flex items-center justify-center rounded text-slate-300 hover:bg-white/[0.1] hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <Plus size={12} />
              </button>
            </div>
          )}
        </div>
        )}

        {/* Row 1 Right on Mobile (order-2) / Right on Desktop (md:order-3): Tools Toggle, Timer, AI Assistant, Fullscreen, Exit */}
        <div className="order-2 md:order-3 flex items-center gap-1 sm:gap-1.5 relative shrink-0">
          {isPdf && (
            <button
              type="button"
              data-testid="btn-toggle-annotation-toolbar"
              aria-expanded={toolsBarOpen}
              onClick={() => setToolsBarOpen((prev) => !prev)}
              title={toolsBarOpen ? "Asboblar panelini yig'ish" : 'Asboblar panelini ochish'}
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsBarOpen
                  ? 'border-indigo-400/45 bg-indigo-500/20 text-indigo-100'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <PenTool size={13} />
              <span className="hidden sm:inline">Asboblar</span>
              {toolsBarOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              data-testid="btn-reader-timer"
              onClick={() => setTimerOpen((p) => !p)}
              aria-label="Dars taymeri"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                timerRunning
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <Timer size={13} />
              <span>{formatTimerClock(timerSeconds)}</span>
            </button>

            {timerOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-white/[0.12] bg-[#161B26] p-3.5 shadow-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-slate-200">Dars taymeri</span>
                  <span className="text-[16px] font-bold tabular-nums text-white">
                    {formatTimerClock(timerSeconds)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TIMER_PRESETS_MIN.map((min) => (
                    <button
                      key={min}
                      type="button"
                      onClick={() => {
                        setTimerRunning(false);
                        setTimerInitialSeconds(min * 60);
                        setTimerSeconds(min * 60);
                      }}
                      className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[11.5px] font-semibold text-slate-300 hover:bg-white/[0.12] cursor-pointer"
                    >
                      {min} daq
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimerRunning((r) => !r)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg bg-indigo-600 text-[12px] font-semibold text-white hover:bg-indigo-500 cursor-pointer"
                  >
                    {timerRunning ? <Pause size={13} /> : <Play size={13} />}
                    <span>{timerRunning ? "To'xtatish" : 'Boshlash'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerSeconds(timerInitialSeconds);
                    }}
                    title="Qayta boshlash"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-slate-300 hover:text-white cursor-pointer"
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isVideo && (
            <button
              type="button"
              data-testid="btn-toggle-book-assistant"
              aria-pressed={aiPanelOpen}
              onClick={() => {
                setActiveArtifact(null);
                setAiPanelOpen((prev) => !prev);
              }}
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                aiPanelOpen
                  ? 'border-indigo-400/60 bg-indigo-600 text-white'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              {aiPanelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              <span>Yordamchi</span>
            </button>
          )}

          <button
            type="button"
            data-testid="btn-reader-fullscreen"
            onClick={toggleNativeFullscreen}
            aria-label={isNativeFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
            title={isNativeFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
            className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border text-[12px] font-semibold cursor-pointer transition-colors shrink-0 ${
              isVideo
                ? 'px-2.5 border-indigo-400/40 bg-indigo-600 hover:bg-indigo-500 text-white'
                : 'w-8 border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {isVideo && (
              <span className="hidden sm:inline">
                {isNativeFullscreen ? 'Kichraytirish' : "To'liq ekran"}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="btn-reader-close"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-[12px] font-semibold text-white cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <X size={14} />
            <span>Chiqish</span>
          </button>
        </div>
      </header>
      )}

      {/* Row 2: Classroom Tools Bar (Always open by default, collapses in 1 click, never hidden behind split-screen) */}
      {isPdf && toolsBarOpen && (
        <div
          data-testid="reader-annotation-toolbar"
          className="w-full flex flex-wrap items-center justify-start sm:justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 border-b border-white/[0.07] bg-[#111622] shrink-0"
        >
          <div
            className="flex flex-wrap items-center gap-0.5 sm:gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 max-w-full"
            role="group"
            aria-label="Dars asboblari"
          >
            {[
              {
                id: 'hand',
                label: "Qo'l",
                icon: Hand,
                hint: "Qo'l — sahifani ushlab surish (yoki Space)",
              },
              {
                id: 'highlighter',
                label: 'Marker',
                icon: Highlighter,
                hint: 'Marker — matnni belgilash',
              },
              {
                id: 'pen',
                label: 'Qalam',
                icon: PenTool,
                hint: 'Qalam — erkin chizish',
              },
              {
                id: 'laser',
                label: 'Lazer',
                icon: Crosshair,
                hint: "Lazer ko'rsatkich — sinf e'tiborini qaratish",
              },
              {
                id: 'eraser',
                label: "O'chirgich",
                icon: Eraser,
                hint: "O'chirgich — chizilgan chiziqni aniq o'chirish",
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`btn-tool-${item.id}`}
                  aria-pressed={active}
                  title={item.hint}
                  onClick={() => setTool(item.id)}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-[11.5px] sm:text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? item.id === 'laser'
                        ? 'bg-rose-600 text-white'
                        : 'bg-indigo-600 text-white'
                      : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {(tool === 'pen' || tool === 'highlighter') && (
            <div className="flex flex-wrap items-center gap-1.5 sm:pl-2 sm:ml-1 sm:border-l sm:border-white/[0.1] max-w-full">
              {ANNOTATION_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`btn-color-${c.id}`}
                  onClick={() => setActiveColor(c.value)}
                  title={c.label}
                  aria-label={`Rang: ${c.label}`}
                  className={`h-5 w-5 rounded-full border-2 transition-transform cursor-pointer shrink-0 ${
                    activeColor === c.value
                      ? 'border-white scale-110 ring-2 ring-white/45'
                      : c.id === 'black'
                        ? 'border-white/70 opacity-95 hover:opacity-100 hover:scale-105'
                        : 'border-white/40 opacity-90 hover:opacity-100 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}

              <div className="inline-flex items-center gap-0.5 pl-1.5 ml-0.5 border-l border-white/[0.1] shrink-0">
                {STROKE_WIDTHS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    data-testid={`btn-width-${w.id}`}
                    onClick={() => setWidthId(w.id)}
                    title={`Qalinlik: ${w.label}`}
                    className={`h-7 px-2 rounded-md text-[11.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      widthId === w.id
                        ? 'bg-white/20 text-white'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1 sm:pl-2 sm:ml-1 sm:border-l sm:border-white/[0.1] shrink-0">
            <button
              type="button"
              data-testid="btn-tool-undo"
              onClick={handleUndoStroke}
              disabled={pageStrokes.length === 0 && pageUndoStack.length === 0}
              title="Oxirgi amalni qaytarish"
              className="inline-flex items-center gap-1 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border border-white/[0.08] bg-white/[0.04] text-[11.5px] sm:text-[12px] font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 size={13} />
              <span>Orqaga</span>
            </button>
            <button
              type="button"
              data-testid="btn-tool-clear"
              onClick={handleClearPageStrokes}
              disabled={pageStrokes.length === 0}
              title="Joriy sahifadagi barcha chizmalarni tozalash"
              className="inline-flex items-center gap-1 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/12 text-[11.5px] sm:text-[12px] font-semibold text-rose-200 hover:bg-rose-500/22 disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 size={13} />
              <span>Tozalash</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace: Maximized Stage + Collapsible Live-Page Book Assistant */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div
          className={`flex-1 flex flex-col min-w-0 relative ${
            isVideo ? 'bg-black' : 'bg-[#0B0F17]'
          }`}
        >
          {/* Native Fullscreen Floating Controls for Video Projection */}
          {isVideo && isNativeFullscreen && (
            <div className="absolute top-3 right-3 z-30 flex items-center gap-1.5 opacity-25 hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={toggleNativeFullscreen}
                aria-label="To'liq ekrandan chiqish"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0E131D]/90 border border-white/15 text-[12px] font-semibold text-white hover:bg-[#1B2335] cursor-pointer"
              >
                <Minimize2 size={13} />
                <span>Kichraytirish</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Yopish"
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-[12px] font-semibold text-white cursor-pointer"
              >
                <X size={13} />
                <span>Chiqish</span>
              </button>
            </div>
          )}

          {/* Document / Cinema Video Stage */}
          {isVideo && ytCinemaUrl ? (
            <div
              data-testid="fullscreen-video-stage"
              className="flex-1 w-full h-full min-h-0 bg-black overflow-hidden flex items-center justify-center"
            >
              <iframe
                src={ytCinemaUrl}
                title={material.title}
                className="w-full h-full border-0 block"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
          ) : isVideo && rawUrl ? (
            <div
              data-testid="fullscreen-video-stage"
              className="flex-1 w-full h-full min-h-0 bg-black overflow-hidden flex items-center justify-center"
            >
              <video
                src={rawUrl}
                controls
                playsInline
                className="w-full h-full object-contain bg-black block"
              />
            </div>
          ) : isVideo ? (
            <div
              data-testid="fullscreen-video-stage"
              className="flex-1 w-full h-full min-h-0 bg-black flex flex-col items-center justify-center gap-2 text-slate-400"
            >
              <PlayCircle size={40} />
              <span className="text-[14px] font-medium">Video manzili topilmadi</span>
            </div>
          ) : isPdf ? (
            <PdfPageViewer
              material={material}
              rawUrl={rawUrl}
              storagePath={storagePath}
              page={page}
              printedPage={printedPage}
              pageOffset={pageOffset}
              catalogBookDef={catalogDef}
              unitContext={liveUnitContext}
              onOpenCatalogR2Manager={
                onOpenCatalogR2Manager
                  ? () => {
                      onClose?.();
                      onOpenCatalogR2Manager();
                    }
                  : null
              }
              totalPages={totalPages}
              pageMode={pageMode}
              fitMode={fitMode}
              zoom={zoom}
              onZoomChange={handleInteractiveZoomChange}
              enhanceScan={false}
              tool={tool}
              activeColor={activeColor}
              activeStrokeWidth={activeStrokeWidth}
              strokesByPage={strokesByPage}
              onStrokesChange={handleStrokesChange}
              onTotalPagesChange={handleTotalPagesChange}
              onPageTextExtracted={handlePageTextExtracted}
              layoutDepsKey={`${aiPanelOpen}-${toolsBarOpen}-${Boolean(activeArtifact)}-${artifactMode}`}
            />
          ) : isImage && rawUrl ? (
            <div className="flex-1 overflow-auto p-4 flex items-start">
              <img
                src={rawUrl}
                alt={material.title}
                style={{
                  transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
                  transformOrigin: 'top center',
                  imageRendering: 'high-quality',
                }}
                className="mx-auto max-w-full max-h-[84vh] rounded-xl border border-white/[0.1] object-contain shadow-2xl bg-white"
              />
            </div>
          ) : (
            <div className="flex-1 overflow-auto p-6 flex items-start justify-center">
              <div className="w-full max-w-[1040px] rounded-2xl border border-white/[0.1] bg-[#161B22] p-8 sm:p-10 shadow-2xl space-y-5 select-text">
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div>
                    <div className="text-[13px] font-semibold text-indigo-300">
                      {!material?.isLibraryExtra && todaysUnit?.unitLabel
                        ? `${todaysUnit.unitLabel} · `
                        : ''}
                      {material.cefrLevel || material.level || 'Kutubxona kitobi'}
                    </div>
                    <h2 className="mt-1 text-[24px] font-bold text-white leading-tight">
                      {material.title}
                    </h2>
                  </div>
                  <FileText size={26} className="text-slate-500 shrink-0" />
                </div>
                <p className="text-[16px] leading-relaxed text-slate-200 whitespace-pre-line">
                  {material.desc ||
                    "Ushbu qo'llanma uchun PDF fayl yuklanganda sahifalar to'liq ekranda yuqori aniqlikda ochiladi."}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Fullscreen / Split Classroom Presentation Viewer */}
        {activeArtifact && (
          <ReaderArtifactViewer
            artifact={activeArtifact}
            mode={artifactMode}
            onModeChange={setArtifactMode}
            onClose={() => setActiveArtifact(null)}
          />
        )}

        {/* Live-Page-Aware In-Book AI Side Panel */}
        {aiPanelOpen && (
          <BookAiSidePanel
            material={material}
            activeGroup={activeGroup}
            page={page}
            printedPage={printedPage}
            totalPages={totalPages}
            pageMode={pageMode}
            storagePath={storagePath}
            pageTextHint={currentPageText}
            unitContext={liveUnitContext}
            onOpenPresentation={handleOpenPresentation}
            onGenerateVisual={handleGenerateClassroomVisual}
            visualLoading={visualLoading}
            onClose={() => setAiPanelOpen(false)}
          />
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(readerNode, document.body)
    : readerNode;
}
