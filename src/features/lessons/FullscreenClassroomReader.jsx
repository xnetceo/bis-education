import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Highlighter,
  PenTool,
  Eraser,
  MousePointer2,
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
} from 'lucide-react';
import { getMaterialAccessUrl } from '../../services/nvidiaAiService';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { extractStoragePath } from '../../services/chatMediaCache';
import { getYouTubeEmbedUrl } from './libraryUtils';
import { ReaderArtifactViewer } from './ReaderArtifactViewer';
import { getBookTypeMeta } from './lessonUploadUtils';
import { readCachedBookUnitKits } from './MyLessonsScreen';
import PdfPageViewer from './PdfPageViewer';
import BookAiSidePanel from './BookAiSidePanel';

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
  initialUnit = null,
  initialUnitTitle = '',
  onClose,
}) {
  const safeStartPage = Math.max(1, Math.floor(Number(initialPage) || 1));
  const [activeMaterial, setActiveMaterial] = useState(initialMaterial);
  const [page, setPage] = useState(safeStartPage);
  const [totalPages, setTotalPages] = useState(Math.max(1, safeStartPage));
  const [pageInput, setPageInput] = useState(String(safeStartPage));

  useEffect(() => {
    setActiveMaterial(initialMaterial);
  }, [initialMaterial]);

  useEffect(() => {
    const nextStart = Math.max(1, Math.floor(Number(initialPage) || 1));
    setPage(nextStart);
    setPageInput(String(nextStart));
    setTotalPages((prev) => Math.max(prev, nextStart));
  }, [initialPage, initialMaterial?.id]);

  const material = activeMaterial || initialMaterial;
  const containerRef = useRef(null);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [fitMode, setFitMode] = useState('fit-width'); // 'fit-width' | 'fit-page' | 'custom'
  const [zoom, setZoom] = useState(100);
  const [pageMode, setPageMode] = useState('single'); // 'single' | 'double'
  const [signedUrl, setSignedUrl] = useState('');

  // Pro annotation tools (per-page vector strokes locked to page coordinates)
  const [tool, setTool] = useState('pointer'); // 'pointer' | 'highlighter' | 'pen' | 'laser' | 'eraser'
  const [activeColor, setActiveColor] = useState(ANNOTATION_COLORS[0].value);
  const [widthId, setWidthId] = useState('medium');
  const [strokesByPage, setStrokesByPage] = useState({});

  // Lesson timer state
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(15 * 60);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState(15 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Clean Classroom Assistant drawer & optional visual artifact modal
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [artifactMode, setArtifactMode] = useState('presentation'); // 'split' | 'presentation'
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  // Force single-page view on narrow screens so mobile reading is crisp & readable
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncViewport = () => {
      if (window.innerWidth < 768) {
        setPageMode('single');
      }
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  // Live visible page text hint (when client fallback pdfjs extracts text)
  const [currentPageText, setCurrentPageText] = useState('');
  const [visualLoading, setVisualLoading] = useState(false);

  const rawUrl = signedUrl || material?.fileUrl || material?.url || material?.videoUrl || '';
  const storagePath = useMemo(
    () => material?.storagePath || material?.storage_path || extractStoragePath(rawUrl) || '',
    [material?.storagePath, material?.storage_path, rawUrl]
  );

  const isPdf = useMemo(() => {
    const u = String(rawUrl || '').toLowerCase();
    const fn = String(material?.fileName || '').toLowerCase();
    const sp = String(storagePath || '').toLowerCase();
    return (
      u.includes('.pdf') ||
      fn.endsWith('.pdf') ||
      sp.endsWith('.pdf') ||
      u.startsWith('data:application/pdf')
    );
  }, [rawUrl, material?.fileName, storagePath]);

  const isImage = useMemo(() => {
    const u = String(rawUrl || '').toLowerCase();
    const fn = String(material?.fileName || '').toLowerCase();
    return (
      /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u) ||
      /\.(png|jpe?g|webp|gif)$/i.test(fn) ||
      u.startsWith('data:image/')
    );
  }, [rawUrl, material?.fileName]);

  const ytEmbed = useMemo(() => {
    if (material?.kind !== 'video') return '';
    return getYouTubeEmbedUrl(material?.videoUrl || rawUrl);
  }, [material?.kind, material?.videoUrl, rawUrl]);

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
        setFitMode('custom');
        setZoom((z) => Math.min(220, z + 15));
      } else if (e.key === '-') {
        setFitMode('custom');
        setZoom((z) => Math.max(60, z - 15));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pageMode, totalPages, activeArtifact]);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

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

  const handleStrokesChange = useCallback((targetPage, nextStrokes) => {
    setStrokesByPage((prev) => ({
      ...prev,
      [targetPage]: nextStrokes,
    }));
  }, []);

  const handleUndoStroke = () => {
    setStrokesByPage((prev) => {
      const current = prev[page] || [];
      if (current.length === 0) return prev;
      return { ...prev, [page]: current.slice(0, -1) };
    });
  };

  const handleClearPageStrokes = () => {
    setStrokesByPage((prev) => ({ ...prev, [page]: [] }));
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
    if (initialUnitTitle) return String(initialUnitTitle);
    if (Number(initialUnit) > 0) return `Unit ${Number(initialUnit)}`;
    if (!material?.isLibraryExtra && todaysUnit?.unitLabel) return String(todaysUnit.unitLabel);
    return '';
  }, [initialUnitTitle, initialUnit, material?.isLibraryExtra, todaysUnit?.unitLabel]);

  const handlePageSubmit = (e) => {
    e.preventDefault();
    const parsed = Math.min(totalPages, Math.max(1, parseInt(pageInput, 10) || 1));
    setPage(parsed);
  };

  if (!material) return null;

  const readerNode = (
    <div
      ref={containerRef}
      id="fullscreenClassroomReader"
      data-testid="fullscreen-classroom-reader"
      className="fixed inset-0 z-[1500] w-screen h-[100dvh] max-w-none overflow-hidden flex flex-col bg-[#0D1117] text-slate-100 select-none"
    >
      {/* Compact Pro Classroom Header — Clean on Desktop & Mobile */}
      <header
        data-testid="reader-topbar-header"
        className="w-full min-w-0 flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 border-b border-white/[0.08] bg-[#161B22] shrink-0"
      >
        {/* Left: Book Title + Group + Multi-Book Switcher */}
        <div className="flex items-center gap-2 min-w-0 flex-1 md:flex-initial overflow-hidden">
          <div className="hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 border border-indigo-400/25">
            <BookOpen size={14} />
          </div>
          <div className="min-w-0 overflow-hidden">
            <div
              data-testid="reader-book-title"
              className="text-[12.5px] font-bold text-white truncate max-w-[155px] sm:max-w-[190px] xl:max-w-[220px]"
            >
              {material.title}
            </div>
            <div className="flex items-center gap-1 text-[10.5px] text-slate-400 min-w-0 overflow-hidden">
              <Users size={10} className="text-indigo-300 shrink-0" />
              <span className="font-semibold text-indigo-200 truncate max-w-[105px]">
                {activeGroup?.name || 'Darslik'}
              </span>
              {activeUnitBadge ? (
                <>
                  <span className="shrink-0">·</span>
                  <span className="text-emerald-300 font-semibold truncate max-w-[130px]">
                    {activeUnitBadge}
                  </span>
                </>
              ) : (
                <>
                  <span className="shrink-0">·</span>
                  <span className="text-sky-300 font-semibold tabular-nums shrink-0">{page}-bet</span>
                </>
              )}
            </div>
          </div>

          {Array.isArray(groupBooks) && groupBooks.length > 1 && (
            <div
              data-testid="reader-group-books-switcher"
              className="inline-flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] p-0.5 ml-1 shrink-0"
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
                    className={`inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="truncate max-w-[100px]">{gb.title}</span>
                    <span className="text-[9.5px] opacity-80 hidden 2xl:inline">({meta.label})</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Center: Fit modes, Zoom, Page Nav, Single/Double Spread (Desktop/Tablet) */}
        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => {
                setFitMode('fit-width');
                setZoom(100);
              }}
              title="Eniga moslash"
              className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                fitMode === 'fit-width' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Maximize size={12} />
              <span>Eniga</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode('fit-page');
                setZoom(100);
              }}
              title="Sahifaga moslash"
              className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                fitMode === 'fit-page' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Scan size={12} />
              <span>Sahifa</span>
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => Math.max(60, z - 15));
              }}
              title="Kichiklashtirish"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ZoomOut size={14} />
            </button>
            <span className="px-1.5 text-[11.5px] font-semibold tabular-nums text-slate-200 min-w-[40px] text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => Math.min(220, z + 15));
              }}
              title="Kattalashtirish"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ZoomIn size={14} />
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              data-testid="reader-prev-page"
              onClick={() => setPage((p) => Math.max(1, p - (pageMode === 'double' ? 2 : 1)))}
              title="Oldingi sahifa"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ChevronLeft size={15} />
            </button>
            <form onSubmit={handlePageSubmit} className="inline-flex items-center px-1">
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                onBlur={handlePageSubmit}
                aria-label="Sahifa raqami"
                className="w-9 h-6 rounded-md bg-white/[0.08] text-center text-[12px] font-semibold text-white outline-none tabular-nums"
              />
              <span className="ml-1 text-[11.5px] text-slate-400 tabular-nums">
                / {totalPages}
              </span>
            </form>
            <button
              type="button"
              data-testid="reader-next-page"
              onClick={() =>
                setPage((p) => Math.min(totalPages, p + (pageMode === 'double' ? 2 : 1)))
              }
              title="Keyingi sahifa"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => setPageMode('single')}
              className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                pageMode === 'single' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Square size={11} />
              <span>1-bet</span>
            </button>
            <button
              type="button"
              onClick={() => setPageMode('double')}
              className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                pageMode === 'double' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Columns2 size={11} />
              <span>2-bet</span>
            </button>
          </div>
        </div>

        {/* Right: Mobile Draw Toggle, Timer, Assistant, Fullscreen & Close */}
        <div className="flex items-center gap-1.5 relative shrink-0">
          {isPdf && (
            <button
              type="button"
              data-testid="btn-toggle-mobile-draw-tools"
              onClick={() => setMobileToolsOpen((prev) => !prev)}
              aria-label="Chizish vositalari"
              title="Chizish vositalari"
              className={`md:hidden inline-flex items-center justify-center h-9 w-9 rounded-xl border transition cursor-pointer ${
                mobileToolsOpen || tool !== 'pointer'
                  ? 'border-indigo-400/60 bg-indigo-600 text-white'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200'
              }`}
            >
              <PenTool size={15} />
            </button>
          )}

          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setTimerOpen((p) => !p)}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-[12px] font-semibold tabular-nums transition cursor-pointer ${
                timerRunning
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <Timer size={13} />
              <span>{formatTimerClock(timerSeconds)}</span>
            </button>

            {timerOpen && (
              <div className="absolute right-0 top-10 z-40 w-64 rounded-2xl border border-white/[0.12] bg-[#161B22] p-3.5 shadow-2xl space-y-3">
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
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl bg-indigo-600 text-[12px] font-semibold text-white hover:bg-indigo-500 cursor-pointer"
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
                    className="h-8 w-8 inline-flex items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.05] text-slate-300 hover:text-white cursor-pointer"
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Single Clean Assistant Toggle */}
          <button
            type="button"
            data-testid="btn-toggle-book-assistant"
            aria-pressed={aiPanelOpen}
            onClick={() => {
              setActiveArtifact(null);
              setAiPanelOpen((prev) => !prev);
            }}
            className={`inline-flex items-center justify-center gap-1.5 h-9 md:h-8 px-2.5 rounded-xl border text-[11.5px] font-semibold transition cursor-pointer ${
              aiPanelOpen
                ? 'border-indigo-400/60 bg-indigo-600 text-white'
                : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            {aiPanelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span className="hidden sm:inline">Yordamchi</span>
          </button>

          <button
            type="button"
            onClick={toggleNativeFullscreen}
            title={isNativeFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
            className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1] cursor-pointer"
          >
            {isNativeFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex items-center justify-center gap-1 h-9 md:h-8 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-[11.5px] font-semibold text-white cursor-pointer"
          >
            <X size={15} />
            <span className="hidden sm:inline">Chiqish</span>
          </button>
        </div>
      </header>

      {/* Main Workspace: Maximized Book Stage + Collapsible Live-Page Book Assistant */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div className="flex-1 flex flex-col min-w-0 relative bg-[#0B0F17]">
          {/* Pro Annotation Toolbar: Always visible on desktop, collapsible on mobile */}
          {isPdf && (
            <div
              data-testid="reader-annotation-toolbar"
              className={`${
                mobileToolsOpen ? 'flex' : 'hidden md:flex'
              } items-center justify-start md:justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 border-b border-white/[0.07] bg-[#121721] overflow-x-auto md:flex-wrap shrink-0`}
            >
              {[
                { id: 'pointer', label: 'Kursor', icon: MousePointer2 },
                { id: 'highlighter', label: 'Marker', icon: Highlighter },
                { id: 'pen', label: 'Qalam', icon: PenTool },
                { id: 'laser', label: 'Lazer', icon: Crosshair },
                { id: 'eraser', label: "O'chirgich", icon: Eraser },
              ].map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTool(item.id)}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-[12px] font-semibold transition cursor-pointer ${
                      active
                        ? item.id === 'laser'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-indigo-600 text-white shadow-sm'
                        : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              {(tool === 'pen' || tool === 'highlighter') && (
                <div className="flex items-center gap-1.5 pl-2 ml-1 border-l border-white/[0.1]">
                  {ANNOTATION_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setActiveColor(c.value)}
                      title={c.label}
                      aria-label={c.label}
                      className={`h-5 w-5 rounded-full border-2 transition cursor-pointer ${
                        activeColor === c.value
                          ? 'border-white scale-110 ring-2 ring-white/40'
                          : 'border-white/25 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c.value }}
                    />
                  ))}

                  <div className="inline-flex items-center gap-1 pl-2 ml-1 border-l border-white/[0.1]">
                    {STROKE_WIDTHS.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setWidthId(w.id)}
                        title={w.label}
                        className={`h-7 px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          widthId === w.id
                            ? 'bg-white/20 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1 pl-2 ml-1 border-l border-white/[0.1]">
                <button
                  type="button"
                  onClick={handleUndoStroke}
                  disabled={pageStrokes.length === 0}
                  title="Oxirgi chizmani qaytarish"
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[12px] font-semibold text-slate-300 hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 size={13} />
                  <span>Orqaga</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearPageStrokes}
                  disabled={pageStrokes.length === 0}
                  title="Joriy sahifadagi chizmalarni tozalash"
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Tozalash</span>
                </button>
              </div>
            </div>
          )}

          {/* Document Stage */}
          {material.kind === 'video' && ytEmbed ? (
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
              <div className="w-full max-w-[1280px] aspect-video rounded-2xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl">
                <iframe
                  src={ytEmbed}
                  title={material.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          ) : material.kind === 'video' && rawUrl ? (
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
              <video
                src={rawUrl}
                controls
                className="w-full max-w-[1280px] max-h-[84vh] rounded-2xl bg-black border border-white/[0.1]"
              />
            </div>
          ) : isPdf ? (
            <PdfPageViewer
              material={material}
              rawUrl={rawUrl}
              storagePath={storagePath}
              page={page}
              totalPages={totalPages}
              pageMode={pageMode}
              fitMode={fitMode}
              zoom={zoom}
              enhanceScan={false}
              tool={tool}
              activeColor={activeColor}
              activeStrokeWidth={activeStrokeWidth}
              strokesByPage={strokesByPage}
              onStrokesChange={handleStrokesChange}
              onTotalPagesChange={handleTotalPagesChange}
              onPageTextExtracted={handlePageTextExtracted}
              layoutDepsKey={`${aiPanelOpen}-${Boolean(activeArtifact)}-${artifactMode}`}
            />
          ) : isImage && rawUrl ? (
            <div className="flex-1 overflow-auto p-4 flex justify-center items-start">
              <img
                src={rawUrl}
                alt={material.title}
                style={{
                  transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
                  transformOrigin: 'top center',
                  imageRendering: 'high-quality',
                }}
                className="max-w-full max-h-[84vh] rounded-xl border border-white/[0.1] object-contain shadow-2xl bg-white"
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
            totalPages={totalPages}
            pageMode={pageMode}
            storagePath={storagePath}
            pageTextHint={currentPageText}
            onOpenPresentation={handleOpenPresentation}
            onGenerateVisual={handleGenerateClassroomVisual}
            visualLoading={visualLoading}
            onClose={() => setAiPanelOpen(false)}
          />
        )}
      </div>

      {/* Thumb-Friendly Mobile Bottom Navigation Bar for Books */}
      {isPdf && (
        <div
          data-testid="reader-mobile-bottom-bar"
          className="md:hidden flex items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.08] bg-[#161B22] shrink-0"
          style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              aria-label="Oldingi sahifa"
              className="h-10 w-10 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft size={18} />
            </button>
            <form onSubmit={handlePageSubmit} className="inline-flex items-center px-1.5">
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                onBlur={handlePageSubmit}
                aria-label="Sahifa raqami"
                className="w-11 h-9 rounded-lg bg-white/[0.09] text-center text-[13px] font-bold text-white outline-none tabular-nums"
              />
              <span className="ml-1.5 text-[12px] font-semibold text-slate-400 tabular-nums">
                / {totalPages}
              </span>
            </form>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              aria-label="Keyingi sahifa"
              className="h-10 w-10 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => Math.max(60, z - 15));
              }}
              aria-label="Kichiklashtirish"
              className="h-10 w-10 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-slate-200 cursor-pointer"
            >
              <ZoomOut size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode('fit-width');
                setZoom(100);
              }}
              className="h-10 px-2.5 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-[12px] font-bold text-slate-200 tabular-nums cursor-pointer"
            >
              {fitMode === 'fit-width' ? 'Mos' : `${zoom}%`}
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => Math.min(220, z + 15));
              }}
              aria-label="Kattalashtirish"
              className="h-10 w-10 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-slate-200 cursor-pointer"
            >
              <ZoomIn size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(readerNode, document.body)
    : readerNode;
}
