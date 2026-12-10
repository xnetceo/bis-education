import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import {
  DEVICE_BOOKS_CHANGED_EVENT,
  collectBookCacheAliases,
  downloadAndSaveBookToDevice,
  getActiveBookDownloadProgress,
  hasBookInDeviceStorage,
  resolveCanonicalBookCacheKey,
  subscribeBookDownloadProgress,
} from '../../services/pdfSessionCache';
import { resolveApiUrl } from '../../shared/utils/apiBase';

function formatMbShort(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Crisp matte device-storage status badge & optional 1-click download button
 * for textbooks (zero neon glow, strict DESIGN.md matte tokens).
 */
export default function DeviceBookStatusBadge({
  slug = '',
  r2Key = '',
  storagePath = '',
  bookId = '',
  rawUrl = '',
  title = 'Darslik',
  interactive = false,
  compact = false,
  darkSurface = false,
  className = '',
}) {
  const canonicalKey = useMemo(
    () =>
      resolveCanonicalBookCacheKey({
        slug,
        r2Key,
        storagePath,
        bookId,
        rawUrl,
      }),
    [slug, r2Key, storagePath, bookId, rawUrl]
  );

  const aliases = useMemo(
    () =>
      collectBookCacheAliases({
        slug,
        r2Key,
        storagePath,
        bookId,
        rawUrl,
      }),
    [slug, r2Key, storagePath, bookId, rawUrl]
  );

  const [saved, setSaved] = useState(false);
  const [progress, setProgress] = useState(() =>
    canonicalKey ? getActiveBookDownloadProgress(canonicalKey) : null
  );

  useEffect(() => {
    if (!canonicalKey) {
      setSaved(false);
      return undefined;
    }
    let alive = true;
    const refresh = () => {
      hasBookInDeviceStorage(canonicalKey, aliases)
        .then((hit) => {
          if (alive) setSaved(Boolean(hit));
        })
        .catch(() => {});
    };
    refresh();

    const unsub = subscribeBookDownloadProgress(canonicalKey, (p) => {
      if (!alive) return;
      setProgress(p);
      if (p?.status === 'saved') {
        setSaved(true);
      }
    });

    const onChanged = () => refresh();
    if (typeof window !== 'undefined') {
      window.addEventListener(DEVICE_BOOKS_CHANGED_EVENT, onChanged);
    }
    return () => {
      alive = false;
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener(DEVICE_BOOKS_CHANGED_EVENT, onChanged);
      }
    };
  }, [canonicalKey, aliases]);

  const resolveDownloadUrl = () => {
    if (slug) {
      return resolveApiUrl(`/api/catalog/books/${encodeURIComponent(slug)}/pdf-stream`);
    }
    if (bookId || storagePath) {
      const qs = storagePath ? `?path=${encodeURIComponent(storagePath)}` : '';
      return resolveApiUrl(`/api/books/${encodeURIComponent(bookId || 'file')}/pdf-stream${qs}`);
    }
    if (rawUrl && !rawUrl.startsWith('data:')) {
      return rawUrl;
    }
    return '';
  };

  const handleDownloadClick = async (e) => {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    if (!canonicalKey || saved) return;
    const dlUrl = resolveDownloadUrl();
    if (!dlUrl) return;
    const authToken =
      typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
    await downloadAndSaveBookToDevice({
      key: canonicalKey,
      aliases,
      title,
      url: dlUrl,
      authToken,
      onProgress: (p) => {
        setProgress(p);
        if (p.status === 'saved') setSaved(true);
      },
    });
  };

  if (!canonicalKey) return null;

  const isDownloading =
    progress && (progress.status === 'downloading' || progress.status === 'saving');

  if (isDownloading) {
    const pct = Number(progress.percent || 0);
    const label =
      progress.status === 'saving'
        ? 'Saqlanmoqda...'
        : progress.totalBytes > 0
          ? `${formatMbShort(progress.loadedBytes)} / ${formatMbShort(progress.totalBytes)} (${pct}%)`
          : `${pct}%`;
    return (
      <span
        data-testid="device-book-badge-downloading"
        className={`inline-flex items-center gap-1.5 rounded-md border font-semibold whitespace-nowrap shrink-0 tabular-nums ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[11.5px]'
        } ${
          darkSurface
            ? 'bg-indigo-500/15 border-indigo-400/30 text-indigo-200'
            : 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-200'
        } ${className}`}
      >
        <Loader2 size={12} className="animate-spin shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (saved) {
    return (
      <span
        data-testid="device-book-badge-saved"
        title="Kitob ushbu qurilmada saqlangan — internetsiz ham 0ms ochiladi"
        className={`inline-flex items-center gap-1 rounded-md border font-semibold whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[11.5px]'
        } ${
          darkSurface
            ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
            : 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-200'
        } ${className}`}
      >
        <CheckCircle2 size={12} className="shrink-0" />
        <span>Qurilmada saqlangan</span>
      </span>
    );
  }

  if (!interactive) {
    return (
      <span
        data-testid="device-book-badge-remote"
        className={`inline-flex items-center gap-1 rounded-md border font-medium whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[11.5px]'
        } ${
          darkSurface
            ? 'bg-white/[0.06] border-white/[0.12] text-slate-300'
            : 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
        } ${className}`}
      >
        <Download size={12} className="shrink-0" />
        <span>Yuklab olish</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      data-testid="btn-download-book-to-device"
      onClick={handleDownloadClick}
      className={`inline-flex items-center gap-1.5 rounded-md border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[11.5px]'
      } ${
        darkSurface
          ? 'bg-white/[0.08] border-white/[0.16] text-slate-100 hover:bg-white/[0.14]'
          : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-700'
      } ${className}`}
    >
      <Download size={12} className="shrink-0" />
      <span>Yuklab olish</span>
    </button>
  );
}
