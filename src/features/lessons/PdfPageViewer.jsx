import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { BookOpen, Loader2, UploadCloud, FileText, RotateCw, X as XIcon } from 'lucide-react';
import { fetchMediaStreamBuffer } from '../../services/nvidiaAiService';
import {
  MAX_PERSISTENT_PDF_CACHE_BYTES,
  collectBookCacheAliases,
  downloadAndSaveBookToDevice,
  readSessionCachedPdfBytes,
  resolveCanonicalBookCacheKey,
  writeSessionCachedPdfBytes,
} from '../../services/pdfSessionCache';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import {
  clampZoom,
  computePanScrollTarget,
  computePinchZoom,
  eraseStrokesAtPoint,
} from './readerInteractionUtils';

if (typeof window !== 'undefined' && pdfjsLib?.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_OBJECT_URL_CACHE = 28;
const DEFAULT_RENDER_DPI = 200;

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

/**
 * Streaming PDF.js options using HTTP Byte-Range requests (`Accept-Ranges: bytes` / `206 Partial Content`).
 * Opens page 1 in ~1–2s without waiting for an entire 40 MB PDF to finish downloading first.
 */
export function buildPdfJsStreamOptions({
  url,
  httpHeaders = undefined,
  rangeChunkSize = 65536,
} = {}) {
  const opts = {
    url,
    rangeChunkSize,
    disableAutoFetch: true,
    disableStream: false,
    disableRange: false,
    cMapUrl: resolveApiUrl('/api/pdfjs-assets/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: resolveApiUrl('/api/pdfjs-assets/standard_fonts/'),
    wasmUrl: resolveApiUrl('/api/pdfjs-assets/wasm/'),
    useSystemFonts: false,
    isEvalSupported: false,
  };
  if (httpHeaders && Object.keys(httpHeaders).length > 0) {
    opts.httpHeaders = httpHeaders;
  }
  return opts;
}

function formatBytesMb(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PdfPageViewer({
  material,
  rawUrl = '',
  storagePath = '',
  page = 1,
  printedPage = null,
  pageOffset = 0,
  catalogBookDef = null,
  unitContext = null,
  onOpenCatalogR2Manager = null,
  totalPages = 1,
  pageMode = 'single',
  fitMode = 'fit-width',
  zoom = 100,
  onZoomChange,
  enhanceScan = false,
  tool = 'hand',
  activeColor = '#FACC15',
  activeStrokeWidth = { pen: 4.5, marker: 24 },
  strokesByPage = {},
  onStrokesChange,
  onTotalPagesChange,
  onPageTextExtracted,
  onRenderEngineInfo,
  onPdfDocReady,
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
  const eraseSessionRef = useRef({ active: false, originalStrokes: null, currentStrokes: null, dirty: false });
  const laserTrailRef = useRef([]);
  const laserRafRef = useRef(0);

  // Hand drag-to-pan & 2-finger pinch-zoom refs
  const panStateRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
  });
  const activeTouchPointersRef = useRef(new Map());
  const pinchStateRef = useRef({
    active: false,
    initialDistance: 0,
    initialZoom: 100,
  });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const pdfDocRef = useRef(null);
  const activeLoadingTaskRef = useRef(null);
  const activeLoadAbortRef = useRef(null);
  const bgCacheAbortRef = useRef(null);
  const renderTaskRef = useRef([]);
  const pageTextCacheRef = useRef({});
  const serverFallbackTriedRef = useRef(false);

  // Stable callback refs so parent re-renders NEVER restart PDF loading or cancel downloads
  const onTotalPagesChangeRef = useRef(onTotalPagesChange);
  onTotalPagesChangeRef.current = onTotalPagesChange;
  const onRenderEngineInfoRef = useRef(onRenderEngineInfo);
  onRenderEngineInfoRef.current = onRenderEngineInfo;
  const onPdfDocReadyRef = useRef(onPdfDocReady);
  onPdfDocReadyRef.current = onPdfDocReady;
  const onPageTextExtractedRef = useRef(onPageTextExtracted);
  onPageTextExtractedRef.current = onPageTextExtracted;

  // LRU cache of server-rendered HD object URLs (key -> objectUrl)
  const pageImageCacheRef = useRef(new Map());
  const inflightFetchesRef = useRef(new Map());
  const latestRequestSeqRef = useRef(0);
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;

  const [renderMode, setRenderMode] = useState('pdfjs'); // 'pdfjs' primary (IndexedDB instant + 64KB Range streaming) | 'server' fallback
  const [leftImageUrl, setLeftImageUrl] = useState('');
  const [rightImageUrl, setRightImageUrl] = useState('');
  const [serverLoading, setServerLoading] = useState(false);

  const [pdfjsLoading, setPdfjsLoading] = useState(false);
  const [pdfjsReady, setPdfjsReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState({
    percent: null,
    loadedBytes: 0,
    totalBytes: 0,
    phase: 'init', // 'init' | 'cache' | 'stream' | 'download'
  });
  const [loadCancelled, setLoadCancelled] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [viewerError, setViewerError] = useState('');
  const [missingR2State, setMissingR2State] = useState(null);
  const [stageSize, setStageSize] = useState({ width: 980, height: 740 });
  const [isPanning, setIsPanning] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);

  const bookId = String(material?.id || '').trim();
  const catalogSlug = String(catalogBookDef?.slug || material?.catalogSlug || material?.catalog_slug || '').trim();
  const catalogR2Key = String(catalogBookDef?.r2Key || '').trim();
  const bookTitle = String(catalogBookDef?.title || material?.title || 'Darslik').trim();
  const isCatalogStoragePath =
    Boolean(catalogSlug) || String(storagePath || '').startsWith('catalog-books/');
  const canUseServerRender =
    Boolean(bookId) && !String(rawUrl || '').startsWith('data:application/pdf');

  const pageStrokes = useMemo(() => strokesByPage[page] || [], [strokesByPage, page]);
  const effectiveTool = isSpacePressed ? 'hand' : tool === 'pointer' ? 'hand' : tool;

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

  // Hold Space bar anywhere (except text inputs) to temporarily activate Hand drag-to-pan
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code !== 'Space') return;
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
      e.preventDefault();
      setIsSpacePressed(true);
    };
    const onKeyUp = (e) => {
      if (e.code !== 'Space') return;
      setIsSpacePressed(false);
    };
    const onBlur = () => setIsSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Smooth Ctrl/Meta + mousewheel zoom on stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof onZoomChange !== 'function') return undefined;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 15 : -15;
      onZoomChange(clampZoom(zoomRef.current + delta));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onZoomChange]);

  // Reset render mode & caches cleanly when switching books (primary = IndexedDB + 64KB Range streaming)
  useEffect(() => {
    setViewerError('');
    setMissingR2State(null);
    setLoadCancelled(false);
    setLoadProgress({ percent: null, loadedBytes: 0, totalBytes: 0, phase: 'init' });
    setLeftImageUrl('');
    setRightImageUrl('');
    setRenderMode('pdfjs');
    serverFallbackTriedRef.current = false;
    pageTextCacheRef.current = {};
  }, [bookId, storagePath, catalogBookDef?.slug]);

  // Revoke all object URLs and abort pending tasks on unmount
  useEffect(() => {
    const cache = pageImageCacheRef.current;
    return () => {
      try {
        activeLoadAbortRef.current?.abort?.();
        bgCacheAbortRef.current?.abort?.();
        activeLoadingTaskRef.current?.destroy?.();
      } catch {
        // ignore
      }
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

  const handleCancelLoad = useCallback(() => {
    try {
      activeLoadAbortRef.current?.abort?.();
      bgCacheAbortRef.current?.abort?.();
      activeLoadingTaskRef.current?.destroy?.();
    } catch {
      // ignore
    }
    setPdfjsLoading(false);
    setServerLoading(false);
    setLoadCancelled(true);
    setViewerError('');
  }, []);

  const handleRetryLoad = useCallback(() => {
    setLoadCancelled(false);
    setViewerError('');
    setMissingR2State(null);
    setRenderMode('pdfjs');
    setRetryNonce((n) => n + 1);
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
          let payload = null;
          try {
            payload = await resp.clone().json();
          } catch {
            // non-JSON response
          }
          const err = new Error(payload?.error || `Render status ${resp.status}`);
          err.status = resp.status;
          err.fallbackToClientPdfJs = Boolean(
            payload?.fallbackToClientPdfJs || resp.status === 503
          );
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

        // Wait 350ms after the user settles on a page before background prefetching ±2 neighbors
        prefetchTimer = window.setTimeout(() => {
          if (isStale()) return;
          const neighbors =
            pageMode === 'double'
              ? [page + 2, page + 3, page - 1, page - 2]
              : [page + 1, page + 2, page - 1, page - 2];
          const maxBound = resolvedTotal > 1 ? resolvedTotal : 9999;
          const toPrefetch = neighbors.filter((p) => p >= 1 && p <= maxBound);
          for (const nPage of toPrefetch) {
            if (isStale()) break;
            fetchServerRenderedPage(nPage, {
              enhance: enhanceScan,
              prefetch: true,
            }).catch(() => {});
          }
        }, 350);
      } catch (err) {
        if (isStale() || err?.name === 'AbortError') return;
        // Fast-fail immediately when Python/Ghostscript renderer is missing on server (503)
        if (err?.fallbackToClientPdfJs || err?.status === 503) {
          serverFallbackTriedRef.current = true;
          setServerLoading(false);
          setRenderMode('pdfjs');
          setViewerError('');
          return;
        }
        if (err?.status === 404 && isCatalogStoragePath) {
          setServerLoading(false);
          setMissingR2State({
            r2Key: catalogBookDef?.r2Key || storagePath,
            title: catalogBookDef?.title || material?.title || 'Darslik',
          });
          return;
        }
        serverFallbackTriedRef.current = true;
        setServerLoading(false);
        if (isCatalogStoragePath) {
          setMissingR2State({
            r2Key: catalogBookDef?.r2Key || storagePath,
            title: catalogBookDef?.title || material?.title || 'Darslik',
          });
        } else {
          setViewerError("PDF hujjatini ko'rsatib bo'lmadi. Qayta urinib ko'ring.");
        }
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

  // Primary Telegram-style Permanent Device-Local PDF Loader:
  // 1) Instant RAM / IndexedDB (`blue-books-device-storage-v2`) open -> 0 network requests!
  // 2) First-time download via uninterruptible module-level singleton (`downloadAndSaveBookToDevice`)
  //    so navigating away NEVER aborts saving the book to device storage.
  // 3) Extra-large books (> 60 MB) open immediately via HTTP 206 Range streaming while the
  //    background singleton finishes saving the full PDF permanently to IndexedDB.
  useEffect(() => {
    if (renderMode !== 'pdfjs' || loadCancelled) return undefined;

    let cancelled = false;
    const loadController = new AbortController();
    activeLoadAbortRef.current = loadController;

    setPdfjsLoading(true);
    setViewerError('');
    setMissingR2State(null);
    setPdfjsReady(false);
    setLoadProgress({ percent: null, loadedBytes: 0, totalBytes: 0, phase: 'cache' });

    const keyInput = {
      slug: catalogSlug,
      r2Key: catalogR2Key,
      storagePath,
      bookId,
      rawUrl,
    };
    const canonicalCacheKey = resolveCanonicalBookCacheKey(keyInput);
    const cacheAliases = collectBookCacheAliases(keyInput);

    const openDocFromTask = async (loadingTask) => {
      activeLoadingTaskRef.current = loadingTask;
      loadingTask.onProgress = ({ loaded = 0, total = 0 } = {}) => {
        if (cancelled) return;
        const pct =
          total > 0 ? Math.min(99, Math.max(1, Math.round((loaded / total) * 100))) : null;
        setLoadProgress((prev) => ({
          percent: pct !== null ? pct : prev.percent,
          loadedBytes: loaded || prev.loadedBytes,
          totalBytes: total || prev.totalBytes,
          phase: prev.phase === 'cache' ? 'cache' : 'stream',
        }));
      };
      const doc = await loadingTask.promise;
      if (cancelled) {
        doc.destroy?.();
        return null;
      }
      return doc;
    };

    const loadPdfJsDoc = async () => {
      try {
        // 1) Permanent Device Storage (RAM L1 -> IndexedDB L2 -> Cache API L3) — 0 network!
        const cachedBytes = canonicalCacheKey
          ? await readSessionCachedPdfBytes(canonicalCacheKey, cacheAliases)
          : null;
        if (cancelled) return;

        if (cachedBytes && cachedBytes.byteLength >= 64) {
          setLoadProgress({
            percent: 100,
            loadedBytes: cachedBytes.byteLength,
            totalBytes: cachedBytes.byteLength,
            phase: 'cache',
          });
          const doc = await openDocFromTask(
            pdfjsLib.getDocument(buildPdfJsDocumentOptions(cachedBytes))
          );
          if (!doc || cancelled) return;
          pdfDocRef.current?.destroy?.();
          pdfDocRef.current = doc;
          onTotalPagesChangeRef.current?.(doc.numPages || 1);
          onRenderEngineInfoRef.current?.({
            mode: 'pdfjs',
            engine: 'pdfjs-indexeddb-instant',
            savedOnDevice: true,
          });
          onPdfDocReadyRef.current?.(doc);
          setPdfjsReady(true);
          return;
        }

        // 2) First-time download from server -> permanent device storage
        const headers = getBearerHeaders();
        const authToken =
          typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
        let primaryStreamUrl = '';
        let primaryHeaders = headers;

        if (catalogSlug) {
          primaryStreamUrl = resolveApiUrl(
            `/api/catalog/books/${encodeURIComponent(catalogSlug)}/pdf-stream`
          );
        } else if (bookId || storagePath) {
          const qs = storagePath ? `?path=${encodeURIComponent(storagePath)}` : '';
          primaryStreamUrl = resolveApiUrl(
            `/api/books/${encodeURIComponent(bookId || 'file')}/pdf-stream${qs}`
          );
        } else if (rawUrl && !rawUrl.startsWith('data:')) {
          primaryStreamUrl = rawUrl;
          primaryHeaders = rawUrl.startsWith('/') ? headers : {};
        }

        const LARGE_BOOK_STREAM_THRESHOLD = 60 * 1024 * 1024; // 60 MB
        let knownSizeBytes = 0;

        if (primaryStreamUrl && !primaryStreamUrl.startsWith('data:')) {
          // Quick HEAD probe (non-fatal) to detect 404 catalog books or >60MB streaming books
          try {
            const headResp = await fetch(primaryStreamUrl, {
              method: 'HEAD',
              headers: primaryHeaders,
              signal: loadController.signal,
            });
            if (headResp.status === 404 && isCatalogStoragePath) {
              if (!cancelled) {
                setMissingR2State({
                  r2Key: catalogR2Key || storagePath,
                  title: bookTitle,
                });
              }
              return;
            }
            if (headResp.ok) {
              const cl = Number(headResp.headers.get('content-length') || 0);
              if (Number.isFinite(cl) && cl > 0) knownSizeBytes = cl;
            }
          } catch {
            // HEAD optional; proceed cleanly
          }
        }

        if (cancelled) return;

        // 2A) Very large book (> 60 MB): open immediately via Range stream while uninterruptible singleton saves to IndexedDB
        if (primaryStreamUrl && knownSizeBytes > LARGE_BOOK_STREAM_THRESHOLD) {
          setLoadProgress({ percent: 5, loadedBytes: 0, totalBytes: knownSizeBytes, phase: 'stream' });
          try {
            const doc = await openDocFromTask(
              pdfjsLib.getDocument(
                buildPdfJsStreamOptions({
                  url: primaryStreamUrl,
                  httpHeaders: primaryHeaders,
                  rangeChunkSize: 65536,
                })
              )
            );
            if (!doc || cancelled) return;
            pdfDocRef.current?.destroy?.();
            pdfDocRef.current = doc;
            onTotalPagesChangeRef.current?.(doc.numPages || 1);
            onRenderEngineInfoRef.current?.({
              mode: 'pdfjs',
              engine: 'pdfjs-range-stream',
              savedOnDevice: false,
            });
            onPdfDocReadyRef.current?.(doc);
            setPdfjsReady(true);
            // Fire-and-forget uninterruptible background singleton download -> IndexedDB
            if (canonicalCacheKey) {
              void downloadAndSaveBookToDevice({
                key: canonicalCacheKey,
                aliases: cacheAliases,
                title: bookTitle,
                url: primaryStreamUrl,
                authToken,
              });
            }
            return;
          } catch (rangeErr) {
            if (cancelled || loadController.signal.aborted) return;
            if (Number(rangeErr?.status || 0) === 404 && isCatalogStoragePath) {
              setMissingR2State({
                r2Key: catalogR2Key || storagePath,
                title: bookTitle,
              });
              return;
            }
          }
        }

        // 2B) Standard textbook (<= 60 MB): single uninterruptible download -> save to IndexedDB -> instant local open!
        if (primaryStreamUrl && canonicalCacheKey && !primaryStreamUrl.startsWith('data:')) {
          setLoadProgress({
            percent: 1,
            loadedBytes: 0,
            totalBytes: knownSizeBytes,
            phase: 'download',
          });
          const downloadedBytes = await downloadAndSaveBookToDevice({
            key: canonicalCacheKey,
            aliases: cacheAliases,
            title: bookTitle,
            url: primaryStreamUrl,
            authToken,
            onProgress: (p) => {
              if (cancelled) return;
              setLoadProgress({
                percent: p.percent,
                loadedBytes: p.loadedBytes,
                totalBytes: p.totalBytes || knownSizeBytes,
                phase: p.status === 'saving' ? 'saving' : 'download',
              });
            },
          });
          if (cancelled) return;
          if (downloadedBytes && downloadedBytes.byteLength >= 64) {
            const doc = await openDocFromTask(
              pdfjsLib.getDocument(buildPdfJsDocumentOptions(downloadedBytes))
            );
            if (!doc || cancelled) return;
            pdfDocRef.current?.destroy?.();
            pdfDocRef.current = doc;
            onTotalPagesChangeRef.current?.(doc.numPages || 1);
            onRenderEngineInfoRef.current?.({
              mode: 'pdfjs',
              engine: 'pdfjs-device-saved',
              savedOnDevice: true,
            });
            onPdfDocReadyRef.current?.(doc);
            setPdfjsReady(true);
            return;
          }
        }

        // 3) Fallback for data URLs or legacy media-stream endpoints
        setLoadProgress({ percent: 8, loadedBytes: 0, totalBytes: 0, phase: 'download' });
        let arrayBuffer = null;

        if (rawUrl && rawUrl.startsWith('data:application/pdf;base64,')) {
          const b64 = rawUrl.split(',')[1] || '';
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
          arrayBuffer = bytes.buffer;
        } else if (storagePath || bookId) {
          try {
            arrayBuffer = await fetchMediaStreamBuffer(storagePath, bookId);
          } catch (fallbackErr) {
            if (
              fallbackErr?.code === 'R2_PDF_NOT_UPLOADED' ||
              (fallbackErr?.status === 404 && isCatalogStoragePath)
            ) {
              if (!cancelled) {
                setMissingR2State({
                  r2Key: fallbackErr?.r2Key || catalogR2Key || storagePath,
                  title: bookTitle,
                });
              }
              return;
            }
            arrayBuffer = null;
          }
        }

        if (!arrayBuffer && rawUrl && !rawUrl.startsWith('data:') && canonicalCacheKey) {
          const fallbackBytes = await downloadAndSaveBookToDevice({
            key: canonicalCacheKey,
            aliases: cacheAliases,
            title: bookTitle,
            url: rawUrl,
            authToken,
          });
          if (fallbackBytes) arrayBuffer = fallbackBytes.buffer;
        }

        if (!arrayBuffer) {
          if (isCatalogStoragePath) {
            if (!cancelled) {
              setMissingR2State({
                r2Key: catalogR2Key || storagePath,
                title: bookTitle,
              });
            }
            return;
          }
          throw new Error('PDF fayli topilmadi');
        }

        if (canonicalCacheKey && arrayBuffer.byteLength <= MAX_PERSISTENT_PDF_CACHE_BYTES) {
          await writeSessionCachedPdfBytes(canonicalCacheKey, arrayBuffer, {
            aliases: cacheAliases,
            title: bookTitle,
          });
        }

        const doc = await openDocFromTask(
          pdfjsLib.getDocument(buildPdfJsDocumentOptions(arrayBuffer))
        );
        if (!doc || cancelled) return;
        pdfDocRef.current?.destroy?.();
        pdfDocRef.current = doc;
        onTotalPagesChangeRef.current?.(doc.numPages || 1);
        onRenderEngineInfoRef.current?.({
          mode: 'pdfjs',
          engine: 'pdfjs-device-saved',
          savedOnDevice: true,
        });
        onPdfDocReadyRef.current?.(doc);
        setPdfjsReady(true);
      } catch (err) {
        if (cancelled || err?.name === 'AbortError' || loadController.signal.aborted) return;
        if (err?.status === 404 && isCatalogStoragePath) {
          setMissingR2State({
            r2Key: catalogR2Key || storagePath,
            title: bookTitle,
          });
        } else if (canUseServerRender && !serverFallbackTriedRef.current && !isCatalogStoragePath) {
          serverFallbackTriedRef.current = true;
          setRenderMode('server');
          setViewerError('');
        } else if (isCatalogStoragePath) {
          setMissingR2State({
            r2Key: catalogR2Key || storagePath,
            title: bookTitle,
          });
        } else {
          setViewerError(err?.message || "PDF hujjatini ochib bo'lmadi");
        }
      } finally {
        activeLoadingTaskRef.current = null;
        if (!cancelled) setPdfjsLoading(false);
      }
    };

    loadPdfJsDoc();
    return () => {
      cancelled = true;
      loadController.abort();
      // NEVER abort in-flight module-level book downloads (`activeBookDownloads`)!
      try {
        activeLoadingTaskRef.current?.destroy?.();
      } catch {
        // ignore
      }
    };
  }, [
    renderMode,
    loadCancelled,
    retryNonce,
    storagePath,
    bookId,
    rawUrl,
    canUseServerRender,
    isCatalogStoragePath,
    catalogSlug,
    catalogR2Key,
    bookTitle,
  ]);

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
      cssScale = Math.max(0.4, Math.min(4.0, cssScale));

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

    // Quietly pre-warm ±2 adjacent pages in pdfjs page cache for instant flipping
    const neighbors = [page + 1, page + 2, page - 1, page - 2].filter(
      (n) => n >= 1 && n <= doc.numPages && n !== page && !(pageMode === 'double' && n === page + 1)
    );
    neighbors.forEach((n) => {
      doc.getPage(n).catch(() => {});
    });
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
      const targetW = Math.round(perPageW * (clampZoom(zoom) / 100));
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

    const baseList = eraseSessionRef.current.active && Array.isArray(eraseSessionRef.current.currentStrokes)
      ? eraseSessionRef.current.currentStrokes
      : pageStrokes;

    const list = activeStrokeRef.current
      ? [...baseList, activeStrokeRef.current]
      : baseList;

    // Render translucent highlighters first, then opaque pen strokes on top so text stays legible
    const ordered = [
      ...list.filter((s) => s?.tool === 'highlighter'),
      ...list.filter((s) => s?.tool !== 'highlighter'),
    ];

    ordered.forEach((stroke) => {
      if (!stroke?.points?.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Scale stroke thickness proportionally with page width so zoom feels natural
      const scaleFactor = Math.max(0.65, Math.min(2.4, canvas.width / 820));
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = (stroke.width || 28) * scaleFactor;
      } else if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = hexToRgba(stroke.color, 0.38);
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

  // Smooth fading classroom laser pointer loop (~1.4s glow dissolve so students follow easily)
  useEffect(() => {
    if (effectiveTool !== 'laser') {
      laserTrailRef.current = [];
      const lc = laserCanvasRef.current;
      lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height);
      return undefined;
    }

    const TRAIL_DURATION_MS = 1400;
    const animate = () => {
      const lc = laserCanvasRef.current;
      const ctx = lc?.getContext('2d');
      if (lc && ctx) {
        ctx.clearRect(0, 0, lc.width, lc.height);
        const now = performance.now();
        laserTrailRef.current = laserTrailRef.current.filter(
          (p) => now - p.t < TRAIL_DURATION_MS
        );
        const pts = laserTrailRef.current;
        if (pts.length > 1) {
          for (let i = 1; i < pts.length; i += 1) {
            const age = (now - pts[i].t) / TRAIL_DURATION_MS;
            const alpha = Math.max(0, 1 - age);
            ctx.beginPath();
            ctx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.8})`;
            ctx.lineWidth = Math.max(2, (1 - age) * 7.5);
            ctx.lineCap = 'round';
            ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
            ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
        }
        if (pts.length > 0) {
          const head = pts[pts.length - 1];
          const headAlpha = Math.max(0, 1 - (now - head.t) / TRAIL_DURATION_MS);
          if (headAlpha > 0.05) {
            ctx.save();
            ctx.globalAlpha = headAlpha;
            ctx.shadowColor = '#EF4444';
            ctx.shadowBlur = 16;
            ctx.fillStyle = '#EF4444';
            ctx.beginPath();
            ctx.arc(head.x, head.y, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(head.x, head.y, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      laserRafRef.current = requestAnimationFrame(animate);
    };
    laserRafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(laserRafRef.current);
  }, [effectiveTool]);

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

  // Stage-level Hand Drag-to-Pan + 2-finger Touch Pinch-to-Zoom
  const handleStagePointerDown = (e) => {
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointersRef.current.size === 2) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStateRef.current = {
          active: true,
          initialDistance: dist,
          initialZoom: zoomRef.current,
        };
        panStateRef.current.active = false;
        setIsPanning(false);
        return;
      }
    }

    if (effectiveTool !== 'hand') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('button, a, input, select, textarea')) {
      return;
    }

    const stageEl = stageRef.current;
    if (!stageEl) return;

    panStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: stageEl.scrollLeft,
      startScrollTop: stageEl.scrollTop,
    };
    setIsPanning(true);
    try {
      stageEl.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if synthetic pointerId cannot be captured
    }
  };

  const handleStagePointerMove = (e) => {
    if (e.pointerType === 'touch' && activeTouchPointersRef.current.has(e.pointerId)) {
      activeTouchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinchStateRef.current.active && activeTouchPointersRef.current.size === 2) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const nextZ = computePinchZoom(
          pinchStateRef.current.initialZoom,
          pinchStateRef.current.initialDistance,
          dist
        );
        onZoomChange?.(nextZ);
        return;
      }
    }

    const pan = panStateRef.current;
    if (!pan.active) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const target = computePanScrollTarget({
      startScrollLeft: pan.startScrollLeft,
      startScrollTop: pan.startScrollTop,
      startX: pan.startX,
      startY: pan.startY,
      currentX: e.clientX,
      currentY: e.clientY,
    });
    stageEl.scrollLeft = target.scrollLeft;
    stageEl.scrollTop = target.scrollTop;
  };

  const handleStagePointerUp = (e) => {
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2) {
        pinchStateRef.current.active = false;
      }
    }
    if (panStateRef.current.active) {
      const stageEl = stageRef.current;
      try {
        if (stageEl?.hasPointerCapture?.(e.pointerId)) {
          stageEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      panStateRef.current.active = false;
      panStateRef.current.pointerId = null;
      setIsPanning(false);
    }
  };

  // Overlay Canvas Drawing / Precision Erasing / Laser Pointer Handlers
  const handleAnnoPointerDown = (e) => {
    if (effectiveTool === 'hand') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }

    const pt = getNormalizedPoint(e);
    if (effectiveTool === 'laser') {
      isDrawingRef.current = true;
      laserTrailRef.current.push({ x: pt.px, y: pt.py, t: performance.now() });
      return;
    }

    if (effectiveTool === 'eraser') {
      isDrawingRef.current = true;
      const hit = eraseStrokesAtPoint(pageStrokes, pt.nx, pt.ny, 0.028);
      eraseSessionRef.current = {
        active: true,
        originalStrokes: pageStrokes,
        currentStrokes: hit.nextStrokes,
        dirty: hit.removedCount > 0,
      };
      redrawAnnotations();
      return;
    }

    isDrawingRef.current = true;
    activeStrokeRef.current = {
      tool: effectiveTool,
      color: activeColor,
      width:
        effectiveTool === 'highlighter'
          ? activeStrokeWidth.marker
          : activeStrokeWidth.pen,
      points: [{ x: pt.nx, y: pt.ny }],
    };
    redrawAnnotations();
  };

  const handleAnnoPointerMove = (e) => {
    if (effectiveTool === 'hand') return;
    const pt = getNormalizedPoint(e);
    if (effectiveTool === 'laser') {
      laserTrailRef.current.push({ x: pt.px, y: pt.py, t: performance.now() });
      return;
    }
    if (!isDrawingRef.current) return;

    if (effectiveTool === 'eraser' && eraseSessionRef.current.active) {
      const base = eraseSessionRef.current.currentStrokes || pageStrokes;
      const hit = eraseStrokesAtPoint(base, pt.nx, pt.ny, 0.028);
      if (hit.removedCount > 0) {
        eraseSessionRef.current.currentStrokes = hit.nextStrokes;
        eraseSessionRef.current.dirty = true;
        redrawAnnotations();
      }
      return;
    }

    if (!activeStrokeRef.current) return;
    activeStrokeRef.current.points.push({ x: pt.nx, y: pt.ny });
    redrawAnnotations();
  };

  const handleAnnoPointerUp = (e) => {
    try {
      if (e?.currentTarget?.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (effectiveTool === 'laser') {
      isDrawingRef.current = false;
      return;
    }

    if (eraseSessionRef.current.active) {
      const { dirty, originalStrokes, currentStrokes } = eraseSessionRef.current;
      eraseSessionRef.current = {
        active: false,
        originalStrokes: null,
        currentStrokes: null,
        dirty: false,
      };
      isDrawingRef.current = false;
      if (dirty && Array.isArray(currentStrokes)) {
        onStrokesChange?.(page, currentStrokes, originalStrokes);
      }
      return;
    }

    if (isDrawingRef.current && activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      onStrokesChange?.(page, [...pageStrokes, finished], pageStrokes);
    }
    isDrawingRef.current = false;
  };

  const isLoading =
    (renderMode === 'server' && serverLoading && !leftImageUrl) ||
    (renderMode === 'pdfjs' && pdfjsLoading);

  const stageCursorClass =
    effectiveTool === 'hand'
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : '';

  return (
    <div
      ref={stageRef}
      data-testid="pdf-page-viewer-stage"
      data-render-mode={renderMode}
      data-active-tool={effectiveTool}
      data-panning={isPanning ? '1' : '0'}
      data-enhance-scan={enhanceScan ? '1' : '0'}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      className={`flex-1 relative overflow-auto p-2 sm:p-4 flex items-start bg-[#0B0F17] touch-none ${stageCursorClass}`}
    >
      {isLoading && (
        <div
          data-testid="pdf-loading-progress-card"
          className="mx-auto my-20 w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#161B26] p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2 size={18} className="animate-spin text-indigo-400 shrink-0" />
              <span
                data-testid="pdf-loading-status-text"
                className="text-[14px] font-semibold text-white truncate"
              >
                {loadProgress.phase === 'cache'
                  ? 'Qurilmadan ochilmoqda...'
                  : loadProgress.phase === 'saving'
                    ? 'Qurilmaga saqlanmoqda...'
                    : loadProgress.totalBytes > 0
                      ? `Qurilmaga yuklanmoqda: ${formatBytesMb(loadProgress.loadedBytes)} / ${formatBytesMb(loadProgress.totalBytes)} (${loadProgress.percent ?? 0}%)`
                      : typeof loadProgress.percent === 'number'
                        ? `Qurilmaga yuklanmoqda: ${loadProgress.percent}%`
                        : 'Sahifa tayyorlanmoqda...'}
              </span>
            </div>
            {loadProgress.totalBytes > 0 && (
              <span className="text-[12px] font-medium text-slate-300 tabular-nums shrink-0">
                {formatBytesMb(loadProgress.loadedBytes)} / {formatBytesMb(loadProgress.totalBytes)}
              </span>
            )}
          </div>

          <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              data-testid="pdf-loading-progress-bar"
              className="h-full rounded-full bg-indigo-500 transition-[width] duration-200"
              style={{
                width: `${
                  typeof loadProgress.percent === 'number'
                    ? Math.max(6, Math.min(100, loadProgress.percent))
                    : 28
                }%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[12px] text-slate-400">
              {loadProgress.phase === 'stream'
                ? '1-bet tezkor oqim orqali ochilmoqda'
                : 'Bir marta yuklangach, keyin darhol ochiladi'}
            </span>
            <button
              type="button"
              data-testid="btn-pdf-cancel-load"
              onClick={handleCancelLoad}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg !border !border-solid border-white/[0.14] !bg-white/[0.06] hover:!bg-white/[0.12] text-[12px] font-semibold text-slate-200 cursor-pointer transition-colors shrink-0"
            >
              <XIcon size={13} />
              <span>Bekor qilish</span>
            </button>
          </div>
        </div>
      )}

      {!isLoading && renderMode === 'server' && serverLoading && leftImageUrl && (
        <div
          data-testid="pdf-page-transition-pill"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#161B22] px-3 py-1.5 text-[12px] font-semibold text-slate-200"
        >
          <Loader2 size={13} className="animate-spin text-indigo-400" />
          <span>
            {printedPage && printedPage !== page
              ? `${printedPage}-bet (PDF ${page})`
              : `${printedPage || page}-bet`}
            ...
          </span>
        </div>
      )}

      {missingR2State && !isLoading && (
        <div
          data-testid="catalog-r2-missing-notice"
          className="w-full max-w-2xl my-8 mx-auto rounded-2xl border border-amber-400/30 bg-[#161B26] p-6 sm:p-7 space-y-5 select-text"
        >
          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-[17px] font-bold text-white leading-snug">
                {missingR2State.title} — PDF fayl hali R2 ga yuklanmagan
              </h3>
              <p className="text-[13px] text-slate-300 leading-relaxed">
                Ushbu darslikning barcha Unit rejasi, sahifa oraliqlari va uyga vazifalari tayyor.
                Sahifalarni HD ko&apos;rinishda ochish uchun rasmiy PDF faylni Cloudflare R2
                omboriga yuklang.
              </p>
              <div className="pt-1 text-[12px] font-mono text-amber-200/90 break-all">
                R2 manzil: {missingR2State.r2Key || storagePath}
              </div>
            </div>
          </div>

          {unitContext?.unitTitle && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1117] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[14px] font-bold text-indigo-200">
                  {unitContext.unitTitle}
                </div>
                <div className="text-[12px] font-semibold text-slate-400 tabular-nums">
                  {printedPage ? `Bosma bet: ${printedPage}` : `PDF bet: ${page}`}
                  {pageOffset ? ` (moslash: ${pageOffset > 0 ? `+${pageOffset}` : pageOffset})` : ''}
                </div>
              </div>
              {Array.isArray(unitContext.subUnits) && unitContext.subUnits.length > 0 && (
                <ul className="space-y-1 text-[12.5px] text-slate-300">
                  {unitContext.subUnits.map((su, idx) => (
                    <li key={`${su.code || idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {su.code ? `${su.code} — ` : ''}
                        {su.title}
                      </span>
                      {su.pageStart && (
                        <span className="text-[11.5px] text-slate-400 tabular-nums shrink-0">
                          {su.pageStart}
                          {su.pageEnd && su.pageEnd !== su.pageStart ? `–${su.pageEnd}` : ''}-bet
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {unitContext.homeworkText && (
                <div className="pt-2 border-t border-white/[0.07] text-[12.5px] text-emerald-200">
                  <span className="font-semibold text-emerald-300">Uyga vazifa: </span>
                  {unitContext.homeworkText}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 flex-wrap">
            <button
              type="button"
              data-testid="btn-pdf-retry-missing"
              onClick={handleRetryLoad}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl !border !border-solid border-white/[0.14] !bg-white/[0.05] hover:!bg-white/[0.1] text-[13px] font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCw size={14} />
              <span>Qayta tekshirish</span>
            </button>
            {typeof onOpenCatalogR2Manager === 'function' && (
              <button
                type="button"
                data-testid="btn-open-r2-from-missing-notice"
                onClick={onOpenCatalogR2Manager}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl !bg-indigo-600 hover:!bg-indigo-500 text-[13px] font-semibold text-white transition-colors cursor-pointer"
              >
                <UploadCloud size={15} />
                <span>R2 ga PDF yuklash</span>
              </button>
            )}
          </div>
        </div>
      )}

      {(viewerError || loadCancelled) && !missingR2State && !isLoading && (
        <div
          data-testid="pdf-error-or-cancelled-card"
          className="max-w-lg my-16 mx-auto rounded-2xl border border-white/[0.12] bg-[#161B26] p-6 text-center space-y-4"
        >
          <div className="text-[15px] font-bold text-white">
            {loadCancelled ? 'Yuklash bekor qilindi' : viewerError}
          </div>
          <p className="text-[13px] text-slate-300">
            {loadCancelled
              ? "Kitobni qayta ochish uchun quyidagi tugmani bosing."
              : "Tarmoq uzilishi yoki vaqtinchalik xatolik yuz berdi. Qayta urinib ko'ring."}
          </p>
          <div className="flex items-center justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              data-testid="btn-pdf-retry-load"
              onClick={handleRetryLoad}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-xl !bg-indigo-600 hover:!bg-indigo-500 text-[13px] font-semibold text-white cursor-pointer transition-colors"
            >
              <RotateCw size={14} />
              <span>Qayta urinish</span>
            </button>
            {rawUrl && !rawUrl.startsWith('data:') && (
              <a
                href={rawUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 h-9 rounded-xl border border-white/[0.14] bg-white/[0.06] px-4 text-[13px] font-semibold text-slate-200 hover:bg-white/[0.12]"
              >
                <BookOpen size={14} />
                <span>Alohida oynada ochish</span>
              </a>
            )}
          </div>
        </div>
      )}

      {!viewerError && !loadCancelled && !missingR2State && !isLoading && (
        <div
          ref={pageFrameRef}
          data-testid="pdf-page-frame"
          className="relative mx-auto inline-flex items-start justify-center gap-3 shrink-0"
        >
          {renderMode === 'server' ? (
            <>
              {leftImageUrl && (
                <img
                  src={leftImageUrl}
                  alt={`${material?.title || 'Kitob'} — ${printedPage || page}-bet`}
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
                  alt={`${material?.title || 'Kitob'} — ${(printedPage || page) + 1}-bet`}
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
            data-stroke-count={String(pageStrokes.length)}
            onPointerDown={handleAnnoPointerDown}
            onPointerMove={handleAnnoPointerMove}
            onPointerUp={handleAnnoPointerUp}
            onPointerCancel={handleAnnoPointerUp}
            className={`absolute inset-0 w-full h-full z-20 ${
              effectiveTool === 'hand'
                ? 'pointer-events-none'
                : effectiveTool === 'eraser'
                  ? 'cursor-cell pointer-events-auto touch-none'
                  : effectiveTool === 'laser'
                    ? 'cursor-none pointer-events-auto touch-none'
                    : 'cursor-crosshair pointer-events-auto touch-none'
            }`}
          />

          {/* Page-Locked Laser Pointer Canvas */}
          <canvas
            ref={laserCanvasRef}
            data-testid="pdf-laser-overlay"
            className="absolute inset-0 w-full h-full z-30 pointer-events-none"
          />
        </div>
      )}
    </div>
  );
}
