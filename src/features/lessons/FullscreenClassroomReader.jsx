import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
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
  GraduationCap,
  PanelRightClose,
  PanelRightOpen,
  BookOpen,
  Columns2,
  Square,
  Send,
  Loader2,
  Users,
  FileText,
  Scan,
  Maximize,
  Image as ImageIcon,
  MonitorPlay,
} from 'lucide-react';
import {
  askNvidiaAI,
  getMaterialAccessUrl,
  fetchMediaStreamBuffer,
} from '../../services/nvidiaAiService';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { extractStoragePath } from '../../services/chatMediaCache';
import { getYouTubeEmbedUrl } from './libraryUtils';
import { extractReaderArtifact } from '../ai/aiUxUtils';
import { AiThinkingIndicator } from '../ai/AiMessageBlock';
import { ReaderArtifactCard, ReaderArtifactViewer } from './ReaderArtifactViewer';
import { getBookTypeMeta } from './lessonUploadUtils';

if (typeof window !== 'undefined' && pdfjsLib?.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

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

const READER_PROMPTS = [
  'Shu betni qiziqarli va sodda tushuntirib ber',
  "O'quvchilar uchun 3 ta hayotiy misol va qoida taxtasi tuz",
  'Dars oxirida tekshirish uchun 5 ta tezkor savol ber',
];

function formatTimerClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '#FACC15').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 250;
  const g = parseInt(clean.slice(2, 4), 16) || 204;
  const b = parseInt(clean.slice(4, 6), 16) || 21;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function FullscreenClassroomReader({
  material: initialMaterial,
  groupBooks = [],
  activeGroup,
  todaysUnit,
  onClose,
}) {
  const [activeMaterial, setActiveMaterial] = useState(initialMaterial);
  useEffect(() => {
    setActiveMaterial(initialMaterial);
  }, [initialMaterial]);
  const material = activeMaterial || initialMaterial;
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const pdfCanvasLeftRef = useRef(null);
  const pdfCanvasRightRef = useRef(null);
  const annoCanvasRef = useRef(null);
  const laserCanvasRef = useRef(null);

  const isDrawingRef = useRef(false);
  const activeStrokeRef = useRef(null);
  const laserTrailRef = useRef([]);
  const laserRafRef = useRef(0);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef([]);
  const aiMessagesEndRef = useRef(null);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [fitMode, setFitMode] = useState('fit-width'); // 'fit-width' | 'fit-page' | 'custom'
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageMode, setPageMode] = useState('single'); // 'single' | 'double'
  const [signedUrl, setSignedUrl] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfReady, setPdfReady] = useState(false);

  // Pro annotation tools (per-page vector strokes so switching pages preserves drawings!)
  const [tool, setTool] = useState('pointer'); // 'pointer' | 'highlighter' | 'pen' | 'laser' | 'eraser'
  const [activeColor, setActiveColor] = useState(ANNOTATION_COLORS[0].value);
  const [widthId, setWidthId] = useState('medium');
  const [strokesByPage, setStrokesByPage] = useState({}); // Record<number, Stroke[]>

  // Lesson timer state
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(15 * 60);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState(15 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Collapsible right-side AI Dars Taxtasi & Book Assistant (starts collapsed so book gets full viewport)
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState([]);
  // Live pdfjs-dist page text cache for context-aware open-page AI & visual generation
  const pageTextCacheRef = useRef({});
  const [currentPageText, setCurrentPageText] = useState('');
  // Classroom Visual / Image Generator inside AI Dars Taxtasi
  const [visualComposerOpen, setVisualComposerOpen] = useState(false);
  const [visualPrompt, setVisualPrompt] = useState('');
  const [visualStyle, setVisualStyle] = useState('diagram'); // 'illustration' | 'diagram'
  const [visualLoading, setVisualLoading] = useState(false);
  // Expandable Artifact Viewer for long explanations, examples, games & generated visuals
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [artifactMode, setArtifactMode] = useState('split'); // 'split' | 'presentation'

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

  // Load PDF document via authenticated /api/media/stream byte stream -> pdfjs-dist
  useEffect(() => {
    if (!isPdf) {
      setPdfReady(false);
      setPdfLoading(false);
      setPdfError('');
      return undefined;
    }

    let cancelled = false;
    setPdfLoading(true);
    setPdfError('');
    setPdfReady(false);

    const loadPdf = async () => {
      try {
        let arrayBuffer = null;
        if (storagePath || material?.id) {
          try {
            arrayBuffer = await fetchMediaStreamBuffer(storagePath, material?.id || '');
          } catch {
            arrayBuffer = null;
          }
        }

        if (!arrayBuffer && rawUrl) {
          if (rawUrl.startsWith('data:application/pdf;base64,')) {
            const b64 = rawUrl.split(',')[1] || '';
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
            arrayBuffer = bytes.buffer;
          } else {
            const resp = await fetch(rawUrl);
            if (!resp.ok) throw new Error(`PDF yuklanmadi (${resp.status})`);
            arrayBuffer = await resp.arrayBuffer();
          }
        }

        if (!arrayBuffer) {
          throw new Error('PDF fayli topilmadi');
        }

        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.destroy?.();
          return;
        }
        pdfDocRef.current?.destroy?.();
        pdfDocRef.current = doc;
        setTotalPages(doc.numPages || 1);
        setPage((p) => Math.min(doc.numPages || 1, Math.max(1, p)));
        setPdfReady(true);
      } catch (err) {
        if (!cancelled) {
          setPdfError(err?.message || "PDF hujjatini ochib bo'lmadi");
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    };

    loadPdf();
    return () => {
      cancelled = true;
    };
  }, [isPdf, storagePath, rawUrl]);

  // Clean up PDF document on unmount
  useEffect(() => {
    return () => {
      pdfDocRef.current?.destroy?.();
      pdfDocRef.current = null;
    };
  }, []);

  // Render high-DPI PDF page(s) to canvas
  const renderPdfPages = useCallback(async () => {
    const doc = pdfDocRef.current;
    const stage = stageRef.current;
    if (!doc || !pdfReady || !stage) return;

    // Cancel any previous render tasks
    renderTaskRef.current.forEach((t) => {
      try {
        t?.cancel?.();
      } catch {
        // ignore
      }
    });
    renderTaskRef.current = [];

    const stageRect = stage.getBoundingClientRect();
    const availW = Math.max(320, stageRect.width - 28);
    const availH = Math.max(360, stageRect.height - 28);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    const renderSinglePage = async (pageNum, canvasEl, targetWidth) => {
      if (!canvasEl || pageNum < 1 || pageNum > doc.numPages) return;
      const pdfPage = await doc.getPage(pageNum);
      const baseViewport = pdfPage.getViewport({ scale: 1 });

      let cssScale = 1;
      if (fitMode === 'fit-page') {
        cssScale = Math.min(targetWidth / baseViewport.width, availH / baseViewport.height);
      } else if (fitMode === 'fit-width') {
        cssScale = targetWidth / baseViewport.width;
      } else {
        cssScale = (targetWidth / baseViewport.width) * (zoom / 100);
      }
      cssScale = Math.max(0.45, Math.min(3.0, cssScale));

      const displayViewport = pdfPage.getViewport({ scale: cssScale });
      const renderViewport = pdfPage.getViewport({ scale: cssScale * dpr });

      canvasEl.width = Math.floor(renderViewport.width);
      canvasEl.height = Math.floor(renderViewport.height);
      canvasEl.style.width = `${Math.floor(displayViewport.width)}px`;
      canvasEl.style.height = `${Math.floor(displayViewport.height)}px`;

      const ctx = canvasEl.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const task = pdfPage.render({ canvasContext: ctx, viewport: renderViewport });
      renderTaskRef.current.push(task);
      await task.promise.catch(() => {});
    };

    const perPageWidth = pageMode === 'double' ? Math.floor((availW - 16) / 2) : availW;
    await renderSinglePage(page, pdfCanvasLeftRef.current, perPageWidth);
    if (pageMode === 'double' && page + 1 <= doc.numPages) {
      await renderSinglePage(page + 1, pdfCanvasRightRef.current, perPageWidth);
    }
  }, [pdfReady, page, pageMode, fitMode, zoom]);

  useEffect(() => {
    renderPdfPages();
    const onResize = () => renderPdfPages();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [renderPdfPages, aiPanelOpen, activeArtifact, artifactMode]);

  // Extract live visible text from the currently open PDF page (for page-aware AI & Visuals)
  useEffect(() => {
    const doc = pdfDocRef.current;
    if (!doc || !pdfReady) {
      setCurrentPageText(String(material?.desc || '').slice(0, 1400));
      return;
    }
    let cancelled = false;
    const cacheKey = `${material?.id || 'doc'}_${page}`;
    if (pageTextCacheRef.current[cacheKey]) {
      setCurrentPageText(pageTextCacheRef.current[cacheKey]);
      return;
    }
    (async () => {
      try {
        const pageNums = [page];
        if (pageMode === 'double' && page + 1 <= doc.numPages) pageNums.push(page + 1);
        const parts = [];
        for (const pNum of pageNums) {
          const pdfPage = await doc.getPage(pNum);
          const content = await pdfPage.getTextContent();
          const line = (content?.items || [])
            .map((item) => String(item?.str || '').trim())
            .filter(Boolean)
            .join(' ');
          if (line) parts.push(`[${pNum}-bet] ${line}`);
        }
        const joined = parts.join('\n').slice(0, 2000);
        if (!cancelled) {
          pageTextCacheRef.current[cacheKey] = joined;
          setCurrentPageText(joined);
        }
      } catch {
        if (!cancelled) setCurrentPageText(String(material?.desc || '').slice(0, 1200));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfReady, page, pageMode, material?.id, material?.desc]);

  // Redraw vector strokes for current page whenever strokes or canvas size changes
  const redrawAnnotations = useCallback(() => {
    const canvas = annoCanvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
      canvas.width = Math.round(rect.width);
      canvas.height = Math.round(rect.height);
    }
    const laserCanvas = laserCanvasRef.current;
    if (
      laserCanvas &&
      (laserCanvas.width !== canvas.width || laserCanvas.height !== canvas.height)
    ) {
      laserCanvas.width = canvas.width;
      laserCanvas.height = canvas.height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const list = activeStrokeRef.current
      ? [...pageStrokes, activeStrokeRef.current]
      : pageStrokes;

    list.forEach((stroke) => {
      if (!stroke?.points?.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = stroke.width || 28;
      } else if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = hexToRgba(stroke.color, 0.34);
        ctx.lineWidth = stroke.width || 24;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color || '#EF4444';
        ctx.lineWidth = stroke.width || 4;
      }

      ctx.beginPath();
      stroke.points.forEach((pt, idx) => {
        const x = pt.x * canvas.width;
        const y = pt.y * canvas.height;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.lineTo(pt.x * canvas.width + 0.5, pt.y * canvas.height + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    });
  }, [pageStrokes]);

  useEffect(() => {
    redrawAnnotations();
    const onResize = () => redrawAnnotations();
    window.addEventListener('resize', onResize);
    const t = setTimeout(redrawAnnotations, 160);
    return () => {
      window.removeEventListener('resize', onResize);
      clearTimeout(t);
    };
  }, [redrawAnnotations, aiPanelOpen, activeArtifact, artifactMode, pageMode, page]);

  // Laser pointer smooth fading loop
  useEffect(() => {
    if (tool !== 'laser') {
      laserTrailRef.current = [];
      const lc = laserCanvasRef.current;
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height);
      return undefined;
    }

    const animate = () => {
      const lc = laserCanvasRef.current;
      const ctx = lc?.getContext('2d');
      if (lc && ctx) {
        ctx.clearRect(0, 0, lc.width, lc.height);
        const now = performance.now();
        laserTrailRef.current = laserTrailRef.current.filter((p) => now - p.t < 420);
        const pts = laserTrailRef.current;
        if (pts.length > 1) {
          for (let i = 1; i < pts.length; i += 1) {
            const age = (now - pts[i].t) / 420;
            const alpha = Math.max(0, 1 - age);
            ctx.beginPath();
            ctx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.7})`;
            ctx.lineWidth = Math.max(2, (1 - age) * 7);
            ctx.lineCap = 'round';
            ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
            ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
        }
        if (pts.length > 0) {
          const head = pts[pts.length - 1];
          ctx.save();
          ctx.shadowColor = '#EF4444';
          ctx.shadowBlur = 16;
          ctx.fillStyle = '#EF4444';
          ctx.beginPath();
          ctx.arc(head.x, head.y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(head.x, head.y, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      laserRafRef.current = requestAnimationFrame(animate);
    };
    laserRafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(laserRafRef.current);
  }, [tool]);

  // Enter browser Fullscreen API automatically when opened
  useEffect(() => {
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    const handleFsChange = () => setIsNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      const step = pageMode === 'double' ? 2 : 1;
      if (e.key === 'Escape' && !document.fullscreenElement) {
        if (activeArtifact) return;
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

  useEffect(() => {
    aiMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages, aiLoading]);

  const toggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (containerRef.current?.requestFullscreen) await containerRef.current.requestFullscreen();
    } catch {
      // ignore
    }
  };

  const getNormalizedPoint = (e) => {
    const canvas = annoCanvasRef.current;
    if (!canvas) return { nx: 0, ny: 0, px: 0, py: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const px = ((clientX - rect.left) / rect.width) * canvas.width;
    const py = ((clientY - rect.top) / rect.height) * canvas.height;
    return {
      nx: px / Math.max(1, canvas.width),
      ny: py / Math.max(1, canvas.height),
      px,
      py,
    };
  };

  const handlePointerDown = (e) => {
    if (tool === 'pointer') return;
    const pt = getNormalizedPoint(e);
    if (tool === 'laser') {
      isDrawingRef.current = true;
      laserTrailRef.current.push({ x: pt.px, y: pt.py, t: performance.now() });
      return;
    }
    isDrawingRef.current = true;
    activeStrokeRef.current = {
      tool,
      color: activeColor,
      width:
        tool === 'eraser'
          ? 28
          : tool === 'highlighter'
            ? activeStrokeWidth.marker
            : activeStrokeWidth.pen,
      points: [{ x: pt.nx, y: pt.ny }],
    };
    redrawAnnotations();
  };

  const handlePointerMove = (e) => {
    const pt = getNormalizedPoint(e);
    if (tool === 'laser') {
      laserTrailRef.current.push({ x: pt.px, y: pt.py, t: performance.now() });
      return;
    }
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    activeStrokeRef.current.points.push({ x: pt.nx, y: pt.ny });
    redrawAnnotations();
  };

  const handlePointerUp = () => {
    if (tool === 'laser') {
      isDrawingRef.current = false;
      return;
    }
    if (isDrawingRef.current && activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setStrokesByPage((prev) => ({
        ...prev,
        [page]: [...(prev[page] || []), finished],
      }));
    }
    isDrawingRef.current = false;
  };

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

  const handleAskBookAssistant = async (customPrompt) => {
    const q = (typeof customPrompt === 'string' ? customPrompt : aiInput).trim();
    if (!q || aiLoading) return;
    setAiInput('');

    const userEntry = { id: `u-${Date.now()}`, role: 'user', content: q };
    const nextList = [...aiMessages, userEntry];
    setAiMessages(nextList);
    setAiLoading(true);

    try {
      const unitContext = todaysUnit?.unitLabel || `${page}-bet`;
      const unitNumMatch = String(todaysUnit?.unitNumber || '').match(/\d+/);
      const numericUnit = unitNumMatch ? Number(unitNumMatch[0]) : undefined;
      const pStart = Math.max(1, page - 1);
      const pEnd = Math.min(Math.max(1, totalPages), page + 1);
      const visibleExcerpt = String(currentPageText || '').trim().slice(0, 1400);
      const contextPrefix = [
        `Kitob: "${material?.title || 'Darslik'}"`,
        `Guruh: "${activeGroup?.name || 'Guruh'}"`,
        `Hozir ochiq sahifa: ${page}-bet (kontekst oralig'i: ${pStart}–${pEnd}-bet)`,
        visibleExcerpt ? `Ochiq sahifa matni:\n"""\n${visibleExcerpt}\n"""` : '',
        `Ustoz so'rovi: ${q}`,
        `Javobni sinfda o'quvchilarga ko'rsatishga qulay qisqa, tushunarli dars taxtasi formatida (qoida + 3 ta misol + sinf uchun tezkor savol) yozing.`,
      ]
        .filter(Boolean)
        .join('\n');

      const res = await askNvidiaAI({
        prompt: contextPrefix,
        messages: nextList.map((m) => ({ role: m.role, content: m.fullContent || m.content })),
        groupId: activeGroup?.id || '',
        bookId: material?.id || '',
        unit: unitContext,
        activeUnit: numericUnit,
      });

      const rawReply = res?.reply || 'Javob tayyorlandi.';
      const extracted = extractReaderArtifact(rawReply, q, {
        bookTitle: material?.title || 'Darslik',
        unitLabel: `${page}-bet`,
        page,
      });
      const boardArtifact =
        extracted.artifact ||
        (rawReply.length >= 160
          ? {
              id: `board-${Date.now()}`,
              kind: 'explanation',
              kindLabel: 'Dars taxtasi',
              title: q.slice(0, 72),
              subtitle: `${material?.title || 'Kitob'} · ${page}-bet`,
              bookTitle: material?.title || 'Kitob',
              content: rawReply,
            }
          : null);

      setAiMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: extracted.summaryText || rawReply,
          fullContent: rawReply,
          artifact: boardArtifact,
          sources: Array.isArray(res?.sources) ? res.sources : [],
          thinkingSteps: Array.isArray(res?.thinkingSteps) ? res.thinkingSteps : [],
          durationSec: Number(res?.durationSec) || 0,
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err?.message || "Hozircha javob olib bo'lmadi. Qaytadan urinib ko'ring.",
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateClassroomVisual = async (overrideTopic = '', overrideStyle = null) => {
    const cleanTopic = String(
      overrideTopic || visualPrompt || `${material?.title || 'Dars mavzusi'} (${page}-bet)`
    ).trim();
    if (!cleanTopic || visualLoading) return;
    const chosenStyle = overrideStyle || visualStyle || 'diagram';

    setAiPanelOpen(true);
    setVisualLoading(true);
    setVisualPrompt('');
    setVisualComposerOpen(false);

    const userMsg = {
      id: `vu-${Date.now()}`,
      role: 'user',
      content: `Vizual ${chosenStyle === 'diagram' ? 'diagramma' : 'rasm'} yaratish: ${cleanTopic}`,
    };
    setAiMessages((prev) => [...prev, userMsg]);

    try {
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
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
          style: chosenStyle,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.visual?.imageUrl) {
        throw new Error(data?.error || "Vizual tasvirni yaratib bo'lmadi");
      }

      const v = data.visual;
      const visualArtifact = {
        id: v.id || `vis-${Date.now()}`,
        kind: 'visual',
        kindLabel: v.source === 'flux' ? 'AI Vizual tasvir' : 'Sinf vizual sxemasi',
        title: v.title || cleanTopic,
        subtitle: `${material?.title || 'Kitob'} · ${page}-bet`,
        bookTitle: material?.title || 'Kitob',
        imageUrl: v.imageUrl,
        mimeType: v.mimeType || 'image/png',
        caption: v.caption || '',
        content: v.caption || v.title || '',
        source: v.source,
      };

      setAiMessages((prev) => [
        ...prev,
        {
          id: `va-${Date.now()}`,
          role: 'assistant',
          content: v.caption || `"${cleanTopic}" mavzusi bo'yicha sinf uchun vizual tasvir tayyorlandi.`,
          artifact: visualArtifact,
        },
      ]);
      setActiveArtifact(visualArtifact);
      setArtifactMode('split');
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `verr-${Date.now()}`,
          role: 'assistant',
          content: err?.message || "Vizual tasvir yaratishda xatolik yuz berdi.",
        },
      ]);
    } finally {
      setVisualLoading(false);
    }
  };

  // Current 3-mode view state derived cleanly from activeArtifact & aiPanelOpen
  const readerViewMode =
    activeArtifact && artifactMode === 'presentation'
      ? 'presentation'
      : aiPanelOpen || activeArtifact
        ? 'split'
        : 'book';

  const latestArtifact = useMemo(() => {
    if (activeArtifact) return activeArtifact;
    for (let i = aiMessages.length - 1; i >= 0; i--) {
      if (aiMessages[i]?.artifact) return aiMessages[i].artifact;
    }
    return null;
  }, [activeArtifact, aiMessages]);

  const handleSelectViewMode = (modeId) => {
    if (modeId === 'book') {
      setAiPanelOpen(false);
      setActiveArtifact(null);
      setArtifactMode('split');
    } else if (modeId === 'split') {
      setAiPanelOpen(true);
      if (activeArtifact) setArtifactMode('split');
    } else if (modeId === 'presentation') {
      if (latestArtifact) {
        setActiveArtifact(latestArtifact);
        setArtifactMode('presentation');
      } else {
        // Create an instant open-page classroom summary presentation card if nothing generated yet
        const quickBoard = {
          id: `board-page-${page}`,
          kind: 'explanation',
          kindLabel: 'Sinf taqdimot taxtasi',
          title: `${material?.title || 'Darslik'} — ${page}-bet`,
          subtitle: `${activeGroup?.name || 'Sinf'} · Taqdimot rejimi`,
          bookTitle: material?.title || 'Darslik',
          content: [
            `# ${material?.title || 'Darslik'} (${page}-bet)`,
            '',
            currentPageText
              ? currentPageText
              : material?.desc ||
                "AI Dars Taxtasi orqali shu bet bo'yicha tushuntirish yoki vizual sxema yaratib, bu oynada butun sinfga kattalashtirib ko'rsatishingiz mumkin.",
          ].join('\n'),
        };
        setActiveArtifact(quickBoard);
        setArtifactMode('presentation');
      }
    }
  };

  const handlePageSubmit = (e) => {
    e.preventDefault();
    const parsed = Math.min(totalPages, Math.max(1, parseInt(pageInput, 10) || 1));
    setPage(parsed);
  };

  if (!material) return null;

  return (
    <div
      ref={containerRef}
      id="fullscreenClassroomReader"
      data-testid="fullscreen-classroom-reader"
      className="fixed inset-0 z-[1500] flex flex-col bg-[#0D1117] text-slate-100 select-none"
    >
      {/* Compact Pro Classroom Header */}
      <header className="flex items-center justify-between gap-2.5 px-4 py-2 border-b border-white/[0.08] bg-[#161B22] shrink-0 flex-wrap">
        {/* Left: Book Title + Group + Multi-Book Switcher */}
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/25">
            <BookOpen size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold text-white truncate max-w-[220px] sm:max-w-[300px]">
              {material.title}
            </div>
            <div className="flex items-center gap-1.5 text-[11.5px] text-slate-400 truncate">
              <Users size={11} className="text-indigo-300 shrink-0" />
              <span className="font-semibold text-indigo-200">{activeGroup?.name || 'Darslik'}</span>
              {!material?.isLibraryExtra && todaysUnit?.unitLabel ? (
                <>
                  <span>·</span>
                  <span className="text-emerald-300 font-semibold">{todaysUnit.unitLabel}</span>
                </>
              ) : (
                <>
                  <span>·</span>
                  <span className="text-sky-300 font-semibold">Kutubxona · {page}-bet</span>
                </>
              )}
            </div>
          </div>

          {Array.isArray(groupBooks) && groupBooks.length > 1 && (
            <div
              data-testid="reader-group-books-switcher"
              className="inline-flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] p-1 ml-1 flex-wrap"
            >
              {groupBooks.map((gb) => {
                const isSelected = gb?.id === material?.id;
                const meta = getBookTypeMeta(gb?.bookType || gb?.book_type);
                return (
                  <button
                    key={gb.id}
                    type="button"
                    onClick={() => {
                      setActiveMaterial(gb);
                      setPage(1);
                      setPageInput('1');
                    }}
                    className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="truncate max-w-[130px]">{gb.title}</span>
                    <span className="text-[9.5px] opacity-80">({meta.label})</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Center: Fit modes, Zoom, Page Nav, Single/Double Spread */}
        <div className="flex items-center gap-1.5 flex-wrap">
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
              <span className="hidden md:inline">Eniga</span>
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
              <span className="hidden md:inline">Sahifa</span>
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
            <span className="px-1.5 text-[11.5px] font-semibold tabular-nums text-slate-200 min-w-[42px] text-center">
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
                className="w-9 h-6 rounded-md bg-white/[0.08] text-center text-[12px] font-semibold text-white outline-none"
              />
              <span className="ml-1 text-[11.5px] text-slate-400 tabular-nums">
                / {totalPages}
              </span>
            </form>
            <button
              type="button"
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

        {/* Right: Timer, Book Assistant Toggle, Fullscreen & Close */}
        <div className="flex items-center gap-1.5 relative">
          <div className="relative">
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

          {/* 3-Mode Classroom Layout Switcher: Faqat kitob | Yonma-yon | Taqdimot */}
          <div
            data-testid="reader-view-mode-switcher"
            className="inline-flex items-center rounded-xl border border-white/[0.12] bg-white/[0.04] p-0.5"
            role="group"
            aria-label="Ko'rinish rejimlari"
          >
            <button
              type="button"
              onClick={() => handleSelectViewMode('book')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                readerViewMode === 'book'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <BookOpen size={12} />
              <span className="hidden md:inline">Faqat kitob</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectViewMode('split')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                readerViewMode === 'split'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {aiPanelOpen ? <PanelRightClose size={12} /> : <PanelRightOpen size={12} />}
              <span>Yonma-yon</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectViewMode('presentation')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                readerViewMode === 'presentation'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MonitorPlay size={12} />
              <span className="hidden sm:inline">Taqdimot</span>
            </button>
          </div>

          <button
            type="button"
            onClick={toggleNativeFullscreen}
            title={isNativeFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
            className="h-8 w-8 inline-flex items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1] cursor-pointer"
          >
            {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-[12px] font-semibold text-white cursor-pointer"
          >
            <X size={14} />
            <span className="hidden sm:inline">Chiqish</span>
          </button>
        </div>
      </header>

      {/* Main Workspace: Maximized Stage (>=85%) + Collapsible Book Assistant */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div className="flex-1 flex flex-col min-w-0 relative bg-[#0B0F17]">
          {/* Pro Annotation Toolbar: Pointer, Highlighter, Pen, Laser, Eraser + 6 Colors + 3 Widths + Undo/Clear */}
          <div
            data-testid="reader-annotation-toolbar"
            className="flex items-center justify-center gap-1.5 px-3 py-1.5 border-b border-white/[0.07] bg-[#121721] flex-wrap shrink-0"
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

            {/* 6-Color Palette (for Pen & Marker) */}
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
                        ? 'border-white scale-115 ring-2 ring-white/40'
                        : 'border-white/25 opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}

                {/* 3 Stroke Widths */}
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

            {/* Undo & Clear Page */}
            <div className="flex items-center gap-1 pl-2 ml-1 border-l border-white/[0.1]">
              <button
                type="button"
                onClick={handleUndoStroke}
                disabled={pageStrokes.length === 0}
                title="Oxirgi chizmani qaytarish"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[12px] font-semibold text-slate-300 hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer"
              >
                <Undo2 size={13} />
                <span className="hidden sm:inline">Orqaga</span>
              </button>
              <button
                type="button"
                onClick={handleClearPageStrokes}
                disabled={pageStrokes.length === 0}
                title="Joriy sahifadagi chizmalarni tozalash"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
              >
                <Trash2 size={13} />
                <span className="hidden sm:inline">Tozalash</span>
              </button>
            </div>
          </div>

          {/* Maximized Document Stage + Per-Page Annotation & Laser Canvases */}
          <div
            ref={stageRef}
            className="flex-1 relative overflow-auto p-3 flex items-start justify-center"
          >
            {material.kind === 'video' && ytEmbed ? (
              <div className="w-full max-w-[1280px] aspect-video rounded-2xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl">
                <iframe
                  src={ytEmbed}
                  title={material.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : material.kind === 'video' && rawUrl ? (
              <video
                src={rawUrl}
                controls
                className="w-full max-w-[1280px] max-h-[84vh] rounded-2xl bg-black border border-white/[0.1]"
              />
            ) : isPdf ? (
              <div className="w-full flex flex-col items-center justify-center min-h-full">
                {pdfLoading && (
                  <div className="flex items-center gap-2.5 py-20 text-[14px] text-slate-300">
                    <Loader2 size={20} className="animate-spin text-indigo-400" />
                    <span>PDF sahifasi yuqori aniqlikda tayyorlanmoqda...</span>
                  </div>
                )}

                {pdfError && !pdfLoading && (
                  <div className="max-w-lg rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-3">
                    <div className="text-[15px] font-bold text-rose-200">{pdfError}</div>
                    {rawUrl && (
                      <a
                        href={rawUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-indigo-500"
                      >
                        <BookOpen size={14} />
                        <span>Faylni alohida oynada ochish</span>
                      </a>
                    )}
                  </div>
                )}

                {!pdfLoading && !pdfError && (
                  <div className="flex items-start justify-center gap-3">
                    <canvas
                      ref={pdfCanvasLeftRef}
                      data-testid="pdf-page-canvas-left"
                      className="rounded-lg bg-white shadow-[0_12px_40px_rgba(0,0,0,0.45)] block"
                    />
                    {pageMode === 'double' && page + 1 <= totalPages && (
                      <canvas
                        ref={pdfCanvasRightRef}
                        data-testid="pdf-page-canvas-right"
                        className="rounded-lg bg-white shadow-[0_12px_40px_rgba(0,0,0,0.45)] block"
                      />
                    )}
                  </div>
                )}
              </div>
            ) : isImage && rawUrl ? (
              <div className="flex justify-center">
                <img
                  src={rawUrl}
                  alt={material.title}
                  style={{
                    transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
                    transformOrigin: 'top center',
                  }}
                  className="max-w-full max-h-[84vh] rounded-xl border border-white/[0.1] object-contain shadow-2xl bg-white/5"
                />
              </div>
            ) : (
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
            )}

            {/* Vector Annotation Overlay Canvas (per-page persisted) */}
            <canvas
              ref={annoCanvasRef}
              onMouseDown={handlePointerDown}
              onMouseMove={handlePointerMove}
              onMouseUp={handlePointerUp}
              onMouseLeave={handlePointerUp}
              onTouchStart={handlePointerDown}
              onTouchMove={handlePointerMove}
              onTouchEnd={handlePointerUp}
              className={`absolute inset-0 z-20 ${
                tool === 'pointer'
                  ? 'pointer-events-none'
                  : tool === 'eraser'
                    ? 'cursor-cell pointer-events-auto'
                    : tool === 'laser'
                      ? 'cursor-none pointer-events-auto'
                      : 'cursor-crosshair pointer-events-auto'
              }`}
            />

            {/* Laser Pointer Overlay Canvas */}
            <canvas
              ref={laserCanvasRef}
              className="absolute inset-0 z-30 pointer-events-none"
            />
          </div>
        </div>

        {/* Expandable Split Reading Panel (or Fullscreen Classroom Presentation) */}
        {activeArtifact && (
          <ReaderArtifactViewer
            artifact={activeArtifact}
            mode={artifactMode}
            onModeChange={setArtifactMode}
            onClose={() => setActiveArtifact(null)}
          />
        )}

        {/* Collapsible Right Sidebar: AI Dars Taxtasi & Book Assistant */}
        {aiPanelOpen && (
          <aside
            data-testid="reader-ai-board-panel"
            className="w-[340px] sm:w-[380px] shrink-0 border-l border-white/[0.08] bg-[#151922] flex flex-col min-h-0"
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <GraduationCap size={16} className="text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">
                    AI Dars Taxtasi va Yordamchi
                  </div>
                  <div className="text-[11.5px] text-slate-400 truncate tabular-nums">
                    Ochiq sahifa: {page}-bet · {Math.max(1, page - 1)}–{Math.min(totalPages, page + 1)} kontekst
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                aria-label="Yordamchi panelini yopish"
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            {/* Quick Classroom Visual / Diagram Generator Bar */}
            <div className="px-3.5 py-2.5 border-b border-white/[0.07] bg-[#11151E] space-y-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  id="btnToggleVisualComposer"
                  onClick={() => setVisualComposerOpen((v) => !v)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-semibold transition cursor-pointer ${
                    visualComposerOpen
                      ? 'border-indigo-400 bg-indigo-600/25 text-indigo-200'
                      : 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <ImageIcon size={13} />
                  <span>Rasm / Diagramma yaratish</span>
                </button>
                <button
                  type="button"
                  id="btnQuickPageDiagram"
                  disabled={visualLoading}
                  onClick={() =>
                    handleGenerateClassroomVisual(
                      `${material?.title || 'Dars mavzusi'} (${page}-bet asosiy tushunchasi)`,
                      'diagram'
                    )
                  }
                  className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] font-semibold disabled:opacity-50 transition cursor-pointer shrink-0"
                >
                  {visualLoading ? <Loader2 size={12} className="animate-spin" /> : <MonitorPlay size={12} />}
                  <span>Shu bet sxemasi</span>
                </button>
              </div>

              {visualComposerOpen && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleGenerateClassroomVisual();
                  }}
                  className="space-y-2 pt-1"
                >
                  <input
                    type="text"
                    value={visualPrompt}
                    onChange={(e) => setVisualPrompt(e.target.value)}
                    placeholder="Masalan: Past Continuous timeline yoki Airport vocabulary..."
                    aria-label="Rasm yoki diagramma mavzusi"
                    className="w-full h-8 rounded-lg border border-white/[0.12] bg-[#0D1117] px-2.5 text-[12.5px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-white/[0.1] bg-white/[0.03] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setVisualStyle('illustration')}
                        className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                          visualStyle === 'illustration'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Illyustratsiya
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisualStyle('diagram')}
                        className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                          visualStyle === 'diagram'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Sxema
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={visualLoading || !visualPrompt.trim()}
                      className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      {visualLoading ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
                      <span>Yaratish</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 select-text">
              {aiMessages.length === 0 ? (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[12.5px] text-slate-400 leading-relaxed">
                    Hozir ochiq turgan <strong className="text-slate-200">{page}-bet</strong>{' '}
                    bo&apos;yicha qiziqarli tushuntirish, doska qoidasi, hayotiy misol yoki sinf
                    uchun vizual rasm yarating.
                  </p>
                  <div className="space-y-1.5">
                    {READER_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAskBookAssistant(prompt)}
                        className="w-full text-left rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-3 py-2 text-[12.5px] text-slate-200 leading-snug transition cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                aiMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white ml-6'
                        : 'bg-white/[0.04] border border-white/[0.08] text-slate-100 mr-1'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <>
                        <div className="prose prose-invert prose-sm max-w-none">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                        </div>
                        {msg.artifact && (
                          <ReaderArtifactCard
                            artifact={msg.artifact}
                            isActive={activeArtifact?.id === msg.artifact.id}
                            onOpenSplit={(art) => {
                              setActiveArtifact(art);
                              setArtifactMode('split');
                            }}
                            onOpenPresentation={(art) => {
                              setActiveArtifact(art);
                              setArtifactMode('presentation');
                            }}
                          />
                        )}
                      </>
                    ) : (
                      <span>{msg.content}</span>
                    )}
                  </div>
                ))
              )}

              {(aiLoading || visualLoading) && (
                <div className="px-1">
                  <AiThinkingIndicator
                    groupName={activeGroup?.name || ''}
                    bookTitle={material?.title || ''}
                    unitLabel={visualLoading ? `${page}-bet uchun vizual tayyorlanmoqda` : `${page}-bet`}
                  />
                </div>
              )}
              <div ref={aiMessagesEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskBookAssistant();
              }}
              className="p-3 border-t border-white/[0.08] flex items-center gap-2"
            >
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder={`${page}-bet bo'yicha savol yozing...`}
                disabled={aiLoading || visualLoading}
                className="flex-1 h-9 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 text-[13px] text-white placeholder:text-slate-400 outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={aiLoading || visualLoading || !aiInput.trim()}
                aria-label="Yuborish"
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
              >
                <Send size={14} />
              </button>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}
