import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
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
  Trash2,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  PanelRightClose,
  PanelRightOpen,
  BookOpen,
  Columns2,
  Square,
  Send,
  Loader2,
  Users,
  FileText,
} from 'lucide-react';
import {
  askNvidiaAI,
  getMaterialAccessUrl,
} from '../../services/nvidiaAiService';
import { getYouTubeEmbedUrl } from './libraryUtils';

const PEN_COLORS = [
  { id: 'indigo', label: "Ko'k", value: '#4F46E5' },
  { id: 'rose', label: 'Qizil', value: '#E11D48' },
  { id: 'emerald', label: 'Yashil', value: '#059669' },
  { id: 'amber', label: 'Sariq', value: '#F59E0B' },
  { id: 'white', label: 'Oq', value: '#F8FAFC' },
];

const HIGHLIGHTER_COLOR = 'rgba(250, 204, 21, 0.36)';

const TIMER_PRESETS_MIN = [5, 10, 15, 30, 45];

const READER_AI_PROMPTS = [
  'Ushbu unit mavzusini sinfda tushuntirish uchun sodda izoh ber',
  "O'quvchilar uchun 3 ta hayotiy misol tuz",
  'Dars oxirida tekshirish uchun 5 ta tezkor savol ber',
];

function formatTimerClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function buildPdfPageUrl(baseUrl, pageNum) {
  if (!baseUrl) return '';
  const clean = String(baseUrl).split('#')[0];
  return `${clean}#page=${Math.max(1, Number(pageNum) || 1)}&toolbar=0&navpanes=0&view=FitH`;
}

export default function FullscreenClassroomReader({
  material,
  activeGroup,
  todaysUnit,
  onClose,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const aiMessagesEndRef = useRef(null);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageMode, setPageMode] = useState('single'); // 'single' | 'double'
  const [signedUrl, setSignedUrl] = useState('');

  // Teaching annotation tools
  const [tool, setTool] = useState('pointer'); // 'pointer' | 'highlighter' | 'pen' | 'eraser'
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [hasStrokes, setHasStrokes] = useState(false);

  // Lesson timer state
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(15 * 60);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState(15 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Collapsible right-side Book AI Assistant (NotebookLM style)
  const [aiPanelOpen, setAiPanelOpen] = useState(true);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState([]);

  const rawUrl = signedUrl || material?.fileUrl || material?.url || material?.videoUrl || '';
  const isPdf = useMemo(() => {
    const u = String(rawUrl || '').toLowerCase();
    const fn = String(material?.fileName || '').toLowerCase();
    return u.includes('.pdf') || fn.endsWith('.pdf') || u.startsWith('data:application/pdf');
  }, [rawUrl, material?.fileName]);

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

  // Enter browser Fullscreen API automatically when opened (graceful fallback if browser blocks)
  useEffect(() => {
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    const handleFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Keyboard shortcuts (Esc to close, arrows to change page when not typing)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose?.();
      } else if (e.key === 'ArrowRight') {
        setPage((p) => p + (pageMode === 'double' ? 2 : 1));
      } else if (e.key === 'ArrowLeft') {
        setPage((p) => Math.max(1, p - (pageMode === 'double' ? 2 : 1)));
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(200, z + 15));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(60, z - 15));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pageMode]);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  // Lesson countdown timer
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

  // Keep canvas dimensions synchronized with reading stage
  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Preserve existing drawing on resize
    let snapshot = null;
    if (canvas.width > 0 && canvas.height > 0 && hasStrokes) {
      snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      const snapCtx = snapshot.getContext('2d');
      snapCtx?.drawImage(canvas, 0, 0);
    }

    canvas.width = Math.round(rect.width);
    canvas.height = Math.round(rect.height);

    if (snapshot) {
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(snapshot, 0, 0, canvas.width, canvas.height);
    }
  }, [hasStrokes]);

  useEffect(() => {
    syncCanvasSize();
    window.addEventListener('resize', syncCanvasSize);
    const id = setTimeout(syncCanvasSize, 220);
    return () => {
      window.removeEventListener('resize', syncCanvasSize);
      clearTimeout(id);
    };
  }, [syncCanvasSize, aiPanelOpen, pageMode]);

  useEffect(() => {
    aiMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages, aiLoading]);

  const toggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // fallback already full-viewport
    }
  };

  const getCanvasCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e) => {
    if (tool === 'pointer') return;
    isDrawingRef.current = true;
    lastPointRef.current = getCanvasCoords(e);
    setHasStrokes(true);
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current || tool === 'pointer') return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !lastPointRef.current) return;

    const pt = getCanvasCoords(e);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 28;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else if (tool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 22;
      ctx.strokeStyle = HIGHLIGHTER_COLOR;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = penColor;
    }

    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStrokes(false);
  };

  const handleAskBookAi = async (customPrompt) => {
    const q = (typeof customPrompt === 'string' ? customPrompt : aiInput).trim();
    if (!q || aiLoading) return;
    setAiInput('');

    const userEntry = { id: `u-${Date.now()}`, role: 'user', content: q };
    const nextList = [...aiMessages, userEntry];
    setAiMessages(nextList);
    setAiLoading(true);

    try {
      const unitContext = todaysUnit?.unitLabel || 'Unit 1';
      const contextPrefix = `Kitob: "${material?.title || 'Darslik'}", Guruh: "${
        activeGroup?.name || 'Guruh'
      }", Bugungi mavzu: "${unitContext} — ${todaysUnit?.unitTitle || ''}", Sahifa: ${page}. Savol: ${q}`;

      const res = await askNvidiaAI({
        prompt: contextPrefix,
        messages: nextList.map((m) => ({ role: m.role, content: m.content })),
        groupId: activeGroup?.id || '',
        bookId: material?.id || '',
        unit: unitContext,
      });

      setAiMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res?.reply || "Javob tayyorlandi, yana qanday savol bor?",
          sources: Array.isArray(res?.sources) ? res.sources : [],
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err?.message || "AI bilan bog'lanib bo'lmadi. Birozdan so'ng qayta urinib ko'ring.",
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handlePageSubmit = (e) => {
    e.preventDefault();
    const parsed = Math.max(1, parseInt(pageInput, 10) || 1);
    setPage(parsed);
  };

  if (!material) return null;

  return (
    <div
      ref={containerRef}
      id="fullscreenClassroomReader"
      data-testid="fullscreen-classroom-reader"
      className="fixed inset-0 z-[1500] flex flex-col bg-[#0B101D] text-slate-100 select-none"
    >
      {/* Top Classroom Bar */}
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#111726] shrink-0 flex-wrap">
        {/* Left: Group + Today's Unit + Book Title */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300 border border-blue-400/20">
            <BookOpen size={17} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[14px] font-bold text-white truncate">
              <span className="truncate max-w-[240px] sm:max-w-[320px]">{material.title}</span>
            </div>
            <div className="flex items-center gap-2 text-[13px] text-slate-400 truncate">
              <span className="inline-flex items-center gap-1 font-semibold text-blue-300">
                <Users size={12} />
                {activeGroup?.name || 'Guruh'}
              </span>
              <span className="text-slate-600">·</span>
              <span className="font-semibold text-emerald-300">
                Bugungi dars: {todaysUnit?.unitLabel || 'Unit 1'}
                {todaysUnit?.unitTitle ? `: ${todaysUnit.unitTitle}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Center: Zoom, Page Nav & 1-bet / 2-bet */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              title="Kichiklashtirish"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ZoomOut size={14} />
            </button>
            <span className="px-2 text-[12px] font-semibold tabular-nums text-slate-200 min-w-[46px] text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(200, z + 15))}
              title="Kattalashtirish"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ZoomIn size={14} />
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - (pageMode === 'double' ? 2 : 1)))}
              title="Oldingi sahifa"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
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
                className="w-10 h-6 rounded bg-white/[0.08] text-center text-[12px] font-semibold text-white outline-none"
              />
              <span className="ml-1 text-[11.5px] text-slate-400">
                {pageMode === 'double' ? `–${page + 1} bet` : 'bet'}
              </span>
            </form>
            <button
              type="button"
              onClick={() => setPage((p) => p + (pageMode === 'double' ? 2 : 1))}
              title="Keyingi sahifa"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => setPageMode('single')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold transition-colors cursor-pointer ${
                pageMode === 'single'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Square size={12} />
              <span>1-bet</span>
            </button>
            <button
              type="button"
              onClick={() => setPageMode('double')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold transition-colors cursor-pointer ${
                pageMode === 'double'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Columns2 size={12} />
              <span>2-bet</span>
            </button>
          </div>
        </div>

        {/* Right: Lesson Timer, Book AI Toggle, Fullscreen & Close */}
        <div className="flex items-center gap-2 relative">
          {/* Lesson Timer */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setTimerOpen((p) => !p)}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12.5px] font-semibold tabular-nums transition cursor-pointer ${
                timerRunning
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <Timer size={14} />
              <span>{formatTimerClock(timerSeconds)}</span>
            </button>

            {timerOpen && (
              <div className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-white/[0.12] bg-[#161E31] p-3.5 shadow-2xl space-y-3">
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
                      className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[11.5px] font-semibold text-slate-300 hover:bg-white/[0.12] cursor-pointer"
                    >
                      {min} daq
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimerRunning((r) => !r)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg bg-blue-700 text-[12px] font-semibold text-white hover:bg-blue-600 cursor-pointer"
                  >
                    {timerRunning ? <Pause size={13} /> : <Play size={13} />}
                    <span>{timerRunning ? 'To‘xtatish' : 'Boshlash'}</span>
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

          <button
            type="button"
            onClick={() => setAiPanelOpen((p) => !p)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12.5px] font-semibold transition-colors cursor-pointer ${
              aiPanelOpen
                ? 'border-blue-400/50 bg-blue-600/20 text-blue-200'
                : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            {aiPanelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span className="hidden sm:inline">Kitob AI</span>
          </button>

          <button
            type="button"
            onClick={toggleNativeFullscreen}
            title={isNativeFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.1] cursor-pointer"
          >
            {isNativeFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-[12.5px] font-semibold text-white cursor-pointer"
          >
            <X size={15} />
            <span className="hidden sm:inline">Chiqish</span>
          </button>
        </div>
      </header>

      {/* Main Workspace: Stage + Collapsible Book AI */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left/Center Document Stage + Floating Teaching Toolbar */}
        <div className="flex-1 flex flex-col min-w-0 relative bg-[#0A0F1C]">
          {/* Classroom Teaching Tools Strip */}
          <div className="flex items-center justify-center gap-2 px-4 py-2 border-b border-white/[0.06] bg-[#0F1524] flex-wrap">
            {[
              { id: 'pointer', label: 'Kursor', icon: MousePointer2 },
              { id: 'highlighter', label: 'Marker', icon: Highlighter },
              { id: 'pen', label: 'Qalam', icon: PenTool },
              { id: 'eraser', label: "O'chirgich", icon: Eraser },
            ].map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTool(item.id)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-700 text-white shadow-sm'
                      : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {tool === 'pen' && (
              <div className="flex items-center gap-1.5 pl-2 border-l border-white/[0.1]">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPenColor(c.value)}
                    title={c.label}
                    aria-label={c.label}
                    className={`h-5 w-5 rounded-full border-2 transition cursor-pointer ${
                      penColor === c.value ? 'border-white scale-110' : 'border-transparent opacity-75'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            )}

            {hasStrokes && (
              <button
                type="button"
                onClick={handleClearCanvas}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 size={13} />
                <span>Chizmalarni tozalash</span>
              </button>
            )}
          </div>

          {/* Document Viewport + Annotation Canvas Overlay */}
          <div
            ref={stageRef}
            className="flex-1 relative overflow-auto p-4 sm:p-6 flex items-start justify-center"
          >
            <div
              className={`w-full transition-[transform,max-width] duration-150 ${
                pageMode === 'double' ? 'max-w-[1440px]' : 'max-w-[960px]'
              }`}
              style={{
                transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
                transformOrigin: 'top center',
              }}
            >
              {material.kind === 'video' && ytEmbed ? (
                <div className="w-full aspect-video rounded-2xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl">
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
                  className="w-full max-h-[76vh] rounded-2xl bg-black border border-white/[0.1]"
                />
              ) : isPdf && rawUrl ? (
                <div
                  className={`grid gap-4 ${
                    pageMode === 'double' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  <div className="rounded-xl overflow-hidden border border-white/[0.1] bg-white shadow-2xl h-[78vh]">
                    <iframe
                      key={`pdf-a-${page}`}
                      src={buildPdfPageUrl(rawUrl, page)}
                      title={`${material.title}: ${page}-bet`}
                      className="w-full h-full border-0"
                    />
                  </div>
                  {pageMode === 'double' && (
                    <div className="rounded-xl overflow-hidden border border-white/[0.1] bg-white shadow-2xl h-[78vh]">
                      <iframe
                        key={`pdf-b-${page + 1}`}
                        src={buildPdfPageUrl(rawUrl, page + 1)}
                        title={`${material.title}: ${page + 1}-bet`}
                        className="w-full h-full border-0"
                      />
                    </div>
                  )}
                </div>
              ) : isImage && rawUrl ? (
                <div className="flex justify-center">
                  <img
                    src={rawUrl}
                    alt={material.title}
                    className="max-w-full max-h-[78vh] rounded-xl border border-white/[0.1] object-contain shadow-2xl bg-white/5"
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-white/[0.1] bg-[#121A2E] p-8 sm:p-10 shadow-2xl space-y-5 select-text">
                  <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                    <div>
                      <div className="text-[13px] font-semibold text-blue-300">
                        {todaysUnit?.unitLabel || 'Unit 1'} · {material.level || 'Darslik'}
                      </div>
                      <h2 className="mt-1 text-[24px] font-bold text-white leading-tight">
                        {material.title}
                      </h2>
                    </div>
                    <FileText size={26} className="text-slate-500 shrink-0" />
                  </div>
                  <p className="text-[16px] leading-relaxed text-slate-200 whitespace-pre-line">
                    {material.desc ||
                      "Ushbu qo'llanma uchun PDF fayl yuklanganda sahifalar to'liq ekranda yirik va aniq ko'rinishda ochiladi."}
                  </p>
                  {rawUrl && (
                    <div className="pt-2">
                      <a
                        href={rawUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-[13.5px] font-semibold text-white hover:bg-indigo-500"
                      >
                        <BookOpen size={15} />
                        <span>Faylni alohida oynada ochish</span>
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Transparent Classroom Annotation Layer */}
            <canvas
              ref={canvasRef}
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
                    : 'cursor-crosshair pointer-events-auto'
              }`}
            />
          </div>
        </div>

        {/* Collapsible Right Sidebar: Book AI Assistant (NotebookLM style) */}
        {aiPanelOpen && (
          <aside className="w-[340px] sm:w-[370px] shrink-0 border-l border-white/[0.08] bg-[#101624] flex flex-col min-h-0">
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles size={15} className="text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-white truncate">
                    Kitob AI yordamchisi
                  </div>
                  <div className="text-[11.5px] text-slate-400 truncate">
                    {todaysUnit?.unitLabel || 'Unit 1'} · {page}-bet bo&apos;yicha
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                aria-label="Kitob AI panelini yopish"
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 select-text">
              {aiMessages.length === 0 ? (
                <div className="space-y-2.5 pt-2">
                  <p className="text-[12.5px] text-slate-400 leading-relaxed">
                    Dars jarayonida shu kitob va unit bo&apos;yicha tezkor tushuntirish, misol yoki
                    sinf uchun savollar so&apos;rang.
                  </p>
                  <div className="space-y-1.5">
                    {READER_AI_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAskBookAi(prompt)}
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
                        : 'bg-white/[0.05] border border-white/[0.07] text-slate-100 mr-2'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <div className="prose prose-invert prose-sm max-w-none">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <span>{msg.content}</span>
                    )}
                    {Array.isArray(msg.sources) && msg.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.sources.map((s, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-200"
                          >
                            <BookOpen size={10} />
                            {typeof s === 'string'
                              ? s
                              : [s.unit, s.page ? `${s.page}-bet` : ''].filter(Boolean).join(', ') ||
                                s.title ||
                                'Manba'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {aiLoading && (
                <div className="flex items-center gap-2 text-[12.5px] text-indigo-300 px-1">
                  <Loader2 size={14} className="animate-spin" />
                  <span>Kitob asosida javob tayyorlanmoqda...</span>
                </div>
              )}
              <div ref={aiMessagesEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskBookAi();
              }}
              className="p-3 border-t border-white/[0.08] flex items-center gap-2"
            >
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Shu unit bo'yicha savol yozing..."
                disabled={aiLoading}
                className="flex-1 h-9 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 text-[13px] text-white placeholder:text-slate-400 outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={aiLoading || !aiInput.trim()}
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
