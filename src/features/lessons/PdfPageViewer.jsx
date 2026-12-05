import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { BookOpen, Loader2 } from 'lucide-react';
import { fetchMediaStreamBuffer } from '../../services/nvidiaAiService';
import { resolveApiUrl } from '../../shared/utils/apiBase';

if (typeof window !== 'undefined' && pdfjsLib?.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_OBJECT_URL_CACHE = 28;
const DEFAULT_RENDER_DPI = 200;
const MAX_PDF_BUFFER_CACHE = 5;
const globalPdfBufferCache = new Map();

function readCachedPdfBytes(cacheKey) {
  if (!cacheKey || !globalPdfBufferCache.has(cacheKey)) return null;
  const hit = globalPdfBufferCache.get(cacheKey);
  globalPdfBufferCache.delete(cacheKey);
  globalPdfBufferCache.set(cacheKey, hit);
  // Return a fresh copy so pdf.js worker transfer never detaches our cached Uint8Array
  return hit.slice(0);
}

function writeCachedPdfBytes(cacheKey, arrayBuffer) {
  if (!cacheKey || !arrayBuffer) return;
  try {
    const copy = new Uint8Array(arrayBuffer).slice(0);
    if (copy.byteLength < 64) return;
    if (globalPdfBufferCache.has(cacheKey)) {
      globalPdfBufferCache.delete(cacheKey);
    }
    globalPdfBufferCache.set(cacheKey, copy);
    while (globalPdfBufferCache.size > MAX_PDF_BUFFER_CACHE) {
      const oldest = globalPdfBufferCache.keys().next().value;
      globalPdfBufferCache.delete(oldest);
    }
  } catch {
    // ignore cache write failure
  }
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '#FACC15').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 250;
  const g = parseInt(clean.slice(2, 4), 16) || 204;
  const b = parseInt(clean.slice(4, 6), 16) || 21;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getBearerHeaders() {
  const token =
    typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function buildPdfJsDocumentOptions(arrayBuffer) {
  return {
    data: arrayBuffer,
    cMapUrl: resolveApiUrl('/api/pdfjs-assets/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: resolveApiUrl('/api/pdfjs-assets/standard_fonts/'),
    wasmUrl: resolveApiUrl('/api/pdfjs-assets/wasm/'),
    useSystemFonts: false,
    isEvalSupported: false,
  };
}

export default function PdfPageViewer({
  material,
  rawUrl = '',
  storagePath = '',
  page = 1,
  totalPages = 1,
  pageMode = 'single',
  fitMode = 'fit-width',
  zoom = 100,
  enhanceScan = false,
  tool = 'pointer',
  activeColor = '#FACC15',
  activeStrokeWidth = { pen: 4.5, marker: 24 },
  strokesByPage = {},
  onStrokesChange,
  onTotalPagesChange,
  onPageTextExtracted,
  onRenderEngineInfo,
  layoutDepsKey = '',
}) {
  const stageRef = useRef(null);
  const pageFrameRef = useRef(null);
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
  const pageTextCacheRef = useRef({});

  // LRU cache of server-rendered HD object URLs (key -> objectUrl)
  const pageImageCacheRef = useRef(new Map());
  const inflightFetchesRef = useRef(new Map());
  const latestRequestSeqRef = useRef(0);
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;

  const [renderMode, setRenderMode] = useState('pdfjs'); // 'pdfjs' primary (full book loaded once -> instant page flips) | 'server' fallback
  const [leftImageUrl, setLeftImageUrl] = useState('');
  const [rightImageUrl, setRightImageUrl] = useState('');
  const [serverLoading, setServerLoading] = useState(false);

  const [pdfjsLoading, setPdfjsLoading] = useState(false);
  const [pdfjsReady, setPdfjsReady] = useState(false);
  const [viewerError, setViewerError] = useState('');
  const [stageSize, setStageSize] = useState({ width: 980, height: 740 });

  const bookId = String(material?.id || '').trim();
  const canUseServerRender = Boolean(bookId) && !String(rawUrl || '').startsWith('data:application/pdf');

  const pageStrokes = useMemo(() => strokesByPage[page] || [], [strokesByPage, page]);

  // Observe outer stage dimensions so image & fallback canvas fit cleanly
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [layoutDepsKey]);

  // Reset render mode & caches cleanly when switching books (primary = instant full-book pdfjs)
  useEffect(() => {
    setViewerError('');
    setLeftImageUrl('');
    setRightImageUrl('');
    setRenderMode('pdfjs');
    pageTextCacheRef.current = {};
  }, [bookId, storagePath]);

  // Revoke all object URLs on unmount
  useEffect(() => {
    const cache = pageImageCacheRef.current;
    return () => {
      for (const url of cache.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      cache.clear();
      pdfDocRef.current?.destroy?.();
      pdfDocRef.current = null;
    };
  }, []);

  const cacheObjectUrl = useCallback((key, objectUrl) => {
    const cache = pageImageCacheRef.current;
    if (cache.has(key)) {
      cache.delete(key);
    }
    cache.set(key, objectUrl);
    while (cache.size > MAX_OBJECT_URL_CACHE) {
      const oldestKey = cache.keys().next().value;
      const oldestUrl = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const fetchServerRenderedPage = useCallback(
    async (pageNum, { enhance, signal, prefetch = false } = {}) => {
      if (!bookId || pageNum < 1) return null;
      const enhVal = enhance ? 1 : 0;
      const cacheKey = `${bookId}|${pageNum}|${enhVal}|${storagePath}`;
      const cache = pageImageCacheRef.current;
      if (cache.has(cacheKey)) {
        const hit = cache.get(cacheKey);
        cache.delete(cacheKey);
        cache.set(cacheKey, hit);
        return { url: hit, totalPages: 0, engine: 'cache' };
      }

      if (inflightFetchesRef.current.has(cacheKey)) {
        return inflightFetchesRef.current.get(cacheKey);
      }

      const qs = new URLSearchParams({
        dpi: String(DEFAULT_RENDER_DPI),
        enhance: String(enhVal),
      });
      if (prefetch) qs.set('prefetch', '1');
      if (storagePath) qs.set('path', storagePath);

      const endpoint = resolveApiUrl(
        `/api/books/${encodeURIComponent(bookId)}/pages/${pageNum}/render?${qs.toString()}`
      );

      const task = (async () => {
        const resp = await fetch(endpoint, {
          method: 'GET',
          headers: getBearerHeaders(),
          signal,
        });
        if (!resp.ok) {
          const err = new Error(`Render status ${resp.status}`);
          err.status = resp.status;
          throw err;
        }
        const totalHdr = Number(resp.headers.get('X-BIS-Total-Pages') || 0);
        const engineHdr = String(resp.headers.get('X-BIS-Render-Engine') || 'server-hd');
        const blob = await resp.blob();
        if (!blob || blob.size < 64) {
          throw new Error('Bo‘sh sahifa tasviri qaytdi');
        }
        const objUrl = URL.createObjectURL(blob);
        cacheObjectUrl(cacheKey, objUrl);
        return { url: objUrl, totalPages: totalHdr, engine: engineHdr };
      })().finally(() => {
        inflightFetchesRef.current.delete(cacheKey);
      });

      inflightFetchesRef.current.set(cacheKey, task);
      return task;
    },
    [bookId, storagePath, cacheObjectUrl]
  );

  // Fetch total page count once per book in server mode
  useEffect(() => {
    if (renderMode !== 'server' || !bookId) return undefined;
    let active = true;
    const qs = storagePath ? `?path=${encodeURIComponent(storagePath)}` : '';
    fetch(resolveApiUrl(`/api/books/${encodeURIComponent(bookId)}/pages/meta${qs}`), {
      headers: getBearerHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const count = Number(data.totalPages || 0);
        if (count > 0) onTotalPagesChange?.(count);
        if (data.engine) onRenderEngineInfo?.({ mode: 'server', engine: data.engine });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [renderMode, bookId, storagePath, onTotalPagesChange, onRenderEngineInfo]);

  // Primary HD Server Render Effect:
  // - Instant hit from memory LRU cache (0ms)
  // - 75ms click-coalescing debounce when flipping pages rapidly so server never gets flooded
  // - Monotonic request token so stale responses never overwrite newer pages
  // - Delayed background neighbor prefetch (+1, +2, -1) with prefetch=1 priority
  useEffect(() => {
    if (renderMode !== 'server' || !bookId) return undefined;

    const reqSeq = latestRequestSeqRef.current + 1;
    latestRequestSeqRef.current = reqSeq;
    const controller = new AbortController();
    let cancelled = false;
    let prefetchTimer = null;
    let debounceTimer = null;

    const leftCacheKey = `${bookId}|${page}|${enhanceScan ? 1 : 0}|${storagePath}`;
    const alreadyCached = pageImageCacheRef.current.has(leftCacheKey);

    const isStale = () => cancelled || latestRequestSeqRef.current !== reqSeq;

    const loadCurrentPages = async () => {
      if (isStale()) return;
      if (!alreadyCached) setServerLoading(true);
      setViewerError('');

      try {
        const leftResult = await fetchServerRenderedPage(page, {
          enhance: enhanceScan,
          signal: controller.signal,
          prefetch: false,
        });
        if (isStale()) return;

        setLeftImageUrl(leftResult?.url || '');
        const resolvedTotal = Math.max(
          Number(totalPagesRef.current || 1),
          Number(leftResult?.totalPages || 0)
        );
        if (leftResult?.totalPages > 0) {
          onTotalPagesChange?.(leftResult.totalPages);
        }
        if (leftResult?.engine && leftResult.engine !== 'cache') {
          onRenderEngineInfo?.({ mode: 'server', engine: leftResult.engine });
        }

        if (pageMode === 'double' && (resolvedTotal <= 1 || page + 1 <= resolvedTotal)) {
          try {
            const rightResult = await fetchServerRenderedPage(page + 1, {
              enhance: enhanceScan,
              signal: controller.signal,
              prefetch: false,
            });
            if (!isStale()) setRightImageUrl(rightResult?.url || '');
          } catch {
            if (!isStale()) setRightImageUrl('');
          }
        } else {
          setRightImageUrl('');
        }

        if (!isStale()) setServerLoading(false);

        // Wait 400ms after the user settles on a page before background prefetching neighbors
        prefetchTimer = window.setTimeout(() => {
          if (isStale()) return;
          const neighbors =
            pageMode === 'double' ? [page + 2, page + 3, page - 1] : [page + 1, page + 2, page - 1];
          const maxBound = resolvedTotal > 1 ? resolvedTotal : 9999;
          const toPrefetch = neighbors.filter((p) => p >= 1 && p <= maxBound);
          for (const nPage of toPrefetch) {
            if (isStale()) break;
            fetchServerRenderedPage(nPage, {
              enhance: enhanceScan,
              prefetch: true,
            }).catch(() => {});
          }
        }, 400);
      } catch (err) {
        if (isStale() || err?.name === 'AbortError') return;
        // Retry once cleanly before falling back to client pdfjs-dist so transient contention never breaks server HD mode
        try {
          const retryResult = await fetchServerRenderedPage(page, {
            enhance: enhanceScan,
            signal: controller.signal,
            prefetch: false,
          });
          if (isStale()) return;
          if (retryResult?.url) {
            setLeftImageUrl(retryResult.url);
            setServerLoading(false);
            return;
          }
        } catch (retryErr) {
          if (isStale() || retryErr?.name === 'AbortError') return;
        }
        // Genuine permanent failure -> seamless fallback to pdfjs-dist with full WASM + HiDPI
        setServerLoading(false);
        setRenderMode('pdfjs');
      }
    };

    if (alreadyCached) {
      void loadCurrentPages();
    } else {
      // Short 45ms debounce coalesces rapid consecutive clicks without sluggish lag
      debounceTimer = window.setTimeout(() => {
        void loadCurrentPages();
      }, 45);
    }

    return () => {
      cancelled = true;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (prefetchTimer) window.clearTimeout(prefetchTimer);
      controller.abort();
    };
  }, [
    renderMode,
    bookId,
    page,
    pageMode,
    enhanceScan,
    storagePath,
    fetchServerRenderedPage,
    onTotalPagesChange,
    onRenderEngineInfo,
  ]);

  // Fallback pdfjs-dist loader (configured with wasmUrl, cMapUrl, standardFontDataUrl)
  useEffect(() => {
    if (renderMode !== 'pdfjs') return undefined;

    let cancelled = false;
    setPdfjsLoading(true);
    setViewerError('');
    setPdfjsReady(false);

    const loadPdfJsDoc = async () => {
      try {
        const bufferCacheKey = bookId || storagePath || (rawUrl ? rawUrl.slice(0, 120) : '');
        const cachedBytes = readCachedPdfBytes(bufferCacheKey);
        let arrayBuffer = cachedBytes ? cachedBytes.buffer : null;

        if (!arrayBuffer && (storagePath || bookId)) {
          try {
            arrayBuffer = await fetchMediaStreamBuffer(storagePath, bookId);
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

        if (!cachedBytes && bufferCacheKey) {
          writeCachedPdfBytes(bufferCacheKey, arrayBuffer);
        }

        const loadingTask = pdfjsLib.getDocument(buildPdfJsDocumentOptions(arrayBuffer));
        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.destroy?.();
          return;
        }
        pdfDocRef.current?.destroy?.();
        pdfDocRef.current = doc;
        onTotalPagesChange?.(doc.numPages || 1);
        onRenderEngineInfo?.({ mode: 'pdfjs', engine: 'pdfjs-instant-fullbook' });
        setPdfjsReady(true);
      } catch (err) {
        if (!cancelled) {
          if (canUseServerRender) {
            setRenderMode('server');
            setViewerError('');
          } else {
            setViewerError(err?.message || "PDF hujjatini ochib bo'lmadi");
          }
        }
      } finally {
        if (!cancelled) setPdfjsLoading(false);
      }
    };

    loadPdfJsDoc();
    return () => {
      cancelled = true;
    };
  }, [renderMode, storagePath, bookId, rawUrl, canUseServerRender, onTotalPagesChange, onRenderEngineInfo]);

  // Fallback pdfjs-dist >= 2x HiDPI Canvas Renderer
  const renderFallbackCanvases = useCallback(async () => {
    const doc = pdfDocRef.current;
    if (renderMode !== 'pdfjs' || !doc || !pdfjsReady) return;

    renderTaskRef.current.forEach((t) => {
      try {
        t?.cancel?.();
      } catch {
        // ignore
      }
    });
    renderTaskRef.current = [];

    const availW = Math.max(320, stageSize.width - 28);
    const availH = Math.max(360, stageSize.height - 28);
    // Guarantee at least 2x pixel density for sharp scanned text
    const dpr = Math.max(2, Math.min(window.devicePixelRatio || 2, 3));

    const renderSingleCanvas = async (pageNum, canvasEl, targetWidth) => {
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

      const ctx = canvasEl.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

      const task = pdfPage.render({ canvasContext: ctx, viewport: renderViewport });
      renderTaskRef.current.push(task);
      await task.promise.catch(() => {});
    };

    const perPageWidth = pageMode === 'double' ? Math.floor((availW - 16) / 2) : availW;
    await renderSingleCanvas(page, pdfCanvasLeftRef.current, perPageWidth);
    if (pageMode === 'double' && page + 1 <= doc.numPages) {
      await renderSingleCanvas(page + 1, pdfCanvasRightRef.current, perPageWidth);
    }
  }, [renderMode, pdfjsReady, stageSize.width, stageSize.height, page, pageMode, fitMode, zoom]);

  useEffect(() => {
    renderFallbackCanvases();
  }, [renderFallbackCanvases]);

  // Extract visible text when fallback pdfjs document is active
  useEffect(() => {
    const doc = pdfDocRef.current;
    if (renderMode !== 'pdfjs' || !doc || !pdfjsReady) return undefined;
    let cancelled = false;
    const cacheKey = `${bookId || 'doc'}_${page}_${pageMode}`;
    if (pageTextCacheRef.current[cacheKey]) {
      onPageTextExtracted?.(page, pageTextCacheRef.current[cacheKey]);
      return undefined;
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
        const joined = parts.join('\n').slice(0, 2200);
        if (!cancelled && joined) {
          pageTextCacheRef.current[cacheKey] = joined;
          onPageTextExtracted?.(page, joined);
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [renderMode, pdfjsReady, bookId, page, pageMode, onPageTextExtracted]);

  // Compute crisp CSS box for server-rendered HD page images (pure white paper, zero CSS filter/blend)
  const serverPageImgStyle = useMemo(() => {
    const availW = Math.max(320, stageSize.width - 32);
    const availH = Math.max(360, stageSize.height - 32);
    const perPageW = pageMode === 'double' ? Math.floor((availW - 14) / 2) : availW;

    if (fitMode === 'fit-page') {
      return {
        imageRendering: 'high-quality',
        maxHeight: `${availH}px`,
        maxWidth: `${perPageW}px`,
        width: 'auto',
        height: 'auto',
      };
    }

    if (fitMode === 'custom') {
      const targetW = Math.round(perPageW * (Math.max(55, Math.min(240, zoom)) / 100));
      return {
        imageRendering: 'high-quality',
        width: `${targetW}px`,
        height: 'auto',
      };
    }

    // fit-width (default)
    return {
      imageRendering: 'high-quality',
      width: `${perPageW}px`,
      height: 'auto',
    };
  }, [stageSize.width, stageSize.height, pageMode, fitMode, zoom]);

  // Page-locked Annotation Overlay Canvas (locked directly to pageFrameRef so zoom/scroll NEVER shifts strokes)
  const redrawAnnotations = useCallback(() => {
    const canvas = annoCanvasRef.current;
    const frame = pageFrameRef.current;
    if (!canvas || !frame) return;
    const rect = frame.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w <= 0 || h <= 0) return;

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const laserCanvas = laserCanvasRef.current;
    if (laserCanvas && (laserCanvas.width !== w || laserCanvas.height !== h)) {
      laserCanvas.width = w;
      laserCanvas.height = h;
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
      // Scale stroke thickness proportionally with page width so zoom feels natural
      const scaleFactor = Math.max(0.65, Math.min(2.2, canvas.width / 820));
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = (stroke.width || 28) * scaleFactor;
      } else if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = hexToRgba(stroke.color, 0.32);
        ctx.lineWidth = (stroke.width || 24) * scaleFactor;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color || '#EF4444';
        ctx.lineWidth = (stroke.width || 4) * scaleFactor;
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

  // Keep page-locked annotation canvas synced with pageFrameRef size changes
  useEffect(() => {
    const frame = pageFrameRef.current;
    if (!frame) return undefined;
    redrawAnnotations();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => redrawAnnotations());
      ro.observe(frame);
      return () => ro.disconnect();
    }
    const onResize = () => redrawAnnotations();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [redrawAnnotations, leftImageUrl, rightImageUrl, pdfjsReady, pageMode, fitMode, zoom, page]);

  // Smooth fading laser pointer loop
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
          ctx.shadowBlur = 14;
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

  const getNormalizedPoint = (e) => {
    const canvas = annoCanvasRef.current;
    if (!canvas) return { nx: 0, ny: 0, px: 0, py: 0 };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { nx: 0, ny: 0, px: 0, py: 0 };
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const px = ((clientX - rect.left) / rect.width) * canvas.width;
    const py = ((clientY - rect.top) / rect.height) * canvas.height;
    return {
      nx: Math.max(0, Math.min(1, px / Math.max(1, canvas.width))),
      ny: Math.max(0, Math.min(1, py / Math.max(1, canvas.height))),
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
      onStrokesChange?.(page, [...pageStrokes, finished]);
    }
    isDrawingRef.current = false;
  };

  const isLoading = (renderMode === 'server' && serverLoading && !leftImageUrl) || (renderMode === 'pdfjs' && pdfjsLoading);

  return (
    <div
      ref={stageRef}
      data-testid="pdf-page-viewer-stage"
      data-render-mode={renderMode}
      data-enhance-scan={enhanceScan ? '1' : '0'}
      className="flex-1 relative overflow-auto p-3.5 flex items-start justify-center bg-[#0B0F17]"
    >
      {isLoading && (
        <div className="flex items-center gap-2.5 py-24 text-[14px] text-slate-300">
          <Loader2 size={20} className="animate-spin text-indigo-400" />
          <span>Sahifa ochilmoqda...</span>
        </div>
      )}

      {!isLoading && renderMode === 'server' && serverLoading && leftImageUrl && (
        <div
          data-testid="pdf-page-transition-pill"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#161B22]/90 px-3 py-1.5 text-[12px] font-semibold text-slate-200 shadow-lg backdrop-blur"
        >
          <Loader2 size={13} className="animate-spin text-indigo-400" />
          <span>{page}-bet...</span>
        </div>
      )}

      {viewerError && !isLoading && (
        <div className="max-w-lg my-12 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-3">
          <div className="text-[15px] font-bold text-rose-200">{viewerError}</div>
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

      {!viewerError && !isLoading && (
        <div
          ref={pageFrameRef}
          data-testid="pdf-page-frame"
          className="relative inline-flex items-start justify-center gap-3 shrink-0"
        >
          {renderMode === 'server' ? (
            <>
              {leftImageUrl && (
                <img
                  src={leftImageUrl}
                  alt={`${material?.title || 'Kitob'} — ${page}-bet`}
                  data-testid="pdf-hd-page-left"
                  draggable={false}
                  onLoad={redrawAnnotations}
                  style={serverPageImgStyle}
                  className="block rounded-lg bg-white shadow-[0_14px_42px_rgba(0,0,0,0.48)] select-none"
                />
              )}
              {pageMode === 'double' && rightImageUrl && (
                <img
                  src={rightImageUrl}
                  alt={`${material?.title || 'Kitob'} — ${page + 1}-bet`}
                  data-testid="pdf-hd-page-right"
                  draggable={false}
                  onLoad={redrawAnnotations}
                  style={serverPageImgStyle}
                  className="block rounded-lg bg-white shadow-[0_14px_42px_rgba(0,0,0,0.48)] select-none"
                />
              )}
            </>
          ) : (
            <>
              <canvas
                ref={pdfCanvasLeftRef}
                data-testid="pdf-page-canvas-left"
                className="rounded-lg bg-white shadow-[0_14px_42px_rgba(0,0,0,0.48)] block"
              />
              {pageMode === 'double' && page + 1 <= totalPages && (
                <canvas
                  ref={pdfCanvasRightRef}
                  data-testid="pdf-page-canvas-right"
                  className="rounded-lg bg-white shadow-[0_14px_42px_rgba(0,0,0,0.48)] block"
                />
              )}
            </>
          )}

          {/* Page-Locked Vector Annotation Canvas (moves & zooms 1:1 with the page box) */}
          <canvas
            ref={annoCanvasRef}
            data-testid="pdf-annotation-overlay"
            onMouseDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onMouseUp={handlePointerUp}
            onMouseLeave={handlePointerUp}
            onTouchStart={handlePointerDown}
            onTouchMove={handlePointerMove}
            onTouchEnd={handlePointerUp}
            className={`absolute inset-0 w-full h-full z-20 ${
              tool === 'pointer'
                ? 'pointer-events-none'
                : tool === 'eraser'
                  ? 'cursor-cell pointer-events-auto'
                  : tool === 'laser'
                    ? 'cursor-none pointer-events-auto'
                    : 'cursor-crosshair pointer-events-auto'
            }`}
          />

          {/* Page-Locked Laser Pointer Canvas */}
          <canvas
            ref={laserCanvasRef}
            className="absolute inset-0 w-full h-full z-30 pointer-events-none"
          />
        </div>
      )}
    </div>
  );
}
