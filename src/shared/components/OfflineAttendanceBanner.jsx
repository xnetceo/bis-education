import React, { useCallback, useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2, AlertCircle, X, CloudUpload } from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';

export const OFFLINE_ATTENDANCE_QUEUE_KEY = 'bis_offline_attendance_queue_v1';
const QUEUE_EVENT_NAME = 'bis-offline-attendance-changed';

function emitQueueChange() {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new Event(QUEUE_EVENT_NAME));
  } catch {
    // ignore dispatch failures
  }
}

function makeClientOpId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reads queued offline attendance records from localStorage safely.
 */
export function readOfflineAttendanceQueue() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_ATTENDANCE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineAttendanceQueue(items) {
  if (typeof window === 'undefined') return;
  try {
    const safe = Array.isArray(items) ? items : [];
    if (safe.length === 0) {
      window.localStorage.removeItem(OFFLINE_ATTENDANCE_QUEUE_KEY);
    } else {
      window.localStorage.setItem(OFFLINE_ATTENDANCE_QUEUE_KEY, JSON.stringify(safe));
    }
    emitQueueChange();
  } catch {
    // storage quota errors leave memory unchanged
  }
}

/**
 * Queues a single attendance update offline with an idempotent clientOpId.
 * Deduplicates by clientOpId or (groupId, studentId, lessonDate).
 */
export function enqueueOfflineAttendance(entry) {
  if (!entry || !entry.groupId || !entry.studentId || !entry.lessonDate) {
    return { queued: false, error: "Guruh, o'quvchi va dars sanasi majburiy." };
  }
  const normalized = {
    clientOpId: String(entry.clientOpId || makeClientOpId()),
    groupId: String(entry.groupId),
    studentId: String(entry.studentId),
    lessonDate: String(entry.lessonDate).slice(0, 10),
    attendance: String(entry.attendance || 'present'),
    reason: entry.reason ? String(entry.reason) : '',
    queuedAt: new Date().toISOString(),
  };

  const current = readOfflineAttendanceQueue();
  const filtered = current.filter(
    (item) =>
      item.clientOpId !== normalized.clientOpId &&
      !(
        item.groupId === normalized.groupId &&
        item.studentId === normalized.studentId &&
        item.lessonDate === normalized.lessonDate
      )
  );
  const next = [...filtered, normalized];
  writeOfflineAttendanceQueue(next);
  return { queued: true, item: normalized, count: next.length };
}

/**
 * Clears all queued offline attendance records.
 */
export function clearOfflineAttendanceQueue() {
  writeOfflineAttendanceQueue([]);
}

/**
 * Synchronizes queued attendance records idempotently via POST /api/attendance/sync-batch.
 * Keeps only items that actually failed so nothing is silently dropped.
 */
export async function syncOfflineAttendanceQueue() {
  const items = readOfflineAttendanceQueue();
  if (items.length === 0) {
    return { ok: true, saved: 0, duplicate: 0, failed: 0, remaining: 0, errors: [] };
  }

  const token =
    typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') || '' : '';
  let res;
  try {
    res = await fetch(resolveApiUrl('/api/attendance/sync-batch'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        items: items.map((it) => ({
          clientOpId: it.clientOpId,
          groupId: it.groupId,
          studentId: it.studentId,
          lessonDate: it.lessonDate,
          attendance: it.attendance,
          reason: it.reason || '',
        })),
      }),
    });
  } catch {
    return {
      ok: false,
      saved: 0,
      duplicate: 0,
      failed: items.length,
      remaining: items.length,
      errors: ["Internet aloqasi yo'q yoki server javob bermadi."],
    };
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    return {
      ok: false,
      saved: 0,
      duplicate: 0,
      failed: items.length,
      remaining: items.length,
      errors: [data?.error || data?.message || "Sinxronlashda xatolik yuz berdi."],
    };
  }

  const results = Array.isArray(data?.results)
    ? data.results
    : Array.isArray(data?.items)
      ? data.items
      : [];

  let saved = 0;
  let duplicate = 0;
  const failedOpIds = new Set();
  const errors = [];

  if (results.length > 0) {
    results.forEach((r) => {
      const status = String(r?.status || '').toLowerCase();
      const opId = r?.clientOpId || r?.client_op_id || '';
      if (status === 'saved' || status === 'ok' || status === 'synced') {
        saved += 1;
      } else if (status === 'duplicate' || status === 'skipped' || status === 'exists') {
        duplicate += 1;
      } else {
        if (opId) failedOpIds.add(String(opId));
        if (r?.error || r?.message) errors.push(String(r.error || r.message));
      }
    });
  } else {
    saved = Number(data?.savedCount ?? data?.saved ?? items.length);
    duplicate = Number(data?.duplicateCount ?? data?.duplicates ?? 0);
  }

  const remainingItems =
    failedOpIds.size > 0 ? items.filter((it) => failedOpIds.has(String(it.clientOpId))) : [];
  writeOfflineAttendanceQueue(remainingItems);

  return {
    ok: remainingItems.length === 0,
    saved,
    duplicate,
    failed: remainingItems.length,
    remaining: remainingItems.length,
    errors,
  };
}

/**
 * Compact matte banner displaying offline status and queued attendance count,
 * with automatic online resync and manual "Hozir sinxronlash" action.
 */
export default function OfflineAttendanceBanner({
  onSynced,
  className = '',
  compact = false,
}) {
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [queueCount, setQueueCount] = useState(() => readOfflineAttendanceQueue().length);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState(null); // { tone: 'success'|'error', text: string }

  const refreshQueueCount = useCallback(() => {
    setQueueCount(readOfflineAttendanceQueue().length);
  }, []);

  const handleSync = useCallback(async () => {
    if (syncing) return;
    const count = readOfflineAttendanceQueue().length;
    if (count === 0) {
      setQueueCount(0);
      return;
    }
    setSyncing(true);
    setFeedback(null);
    try {
      const result = await syncOfflineAttendanceQueue();
      setQueueCount(result.remaining);
      if (result.ok) {
        const parts = [`Saqlandi: ${result.saved}`];
        if (result.duplicate > 0) parts.push(`takroriy: ${result.duplicate}`);
        setFeedback({
          tone: 'success',
          text: `Oflayn davomat sinxronlandi (${parts.join(', ')}).`,
        });
        onSynced?.(result);
      } else {
        setFeedback({
          tone: 'error',
          text:
            result.errors?.[0] ||
            `${result.failed} ta yozuv sinxronlanmadi. Qayta urinib ko'ring.`,
        });
      }
    } finally {
      setSyncing(false);
    }
  }, [syncing, onSynced]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      if (readOfflineAttendanceQueue().length > 0) {
        handleSync();
      }
    };
    const onOffline = () => {
      setOnline(false);
    };
    const onStorage = (e) => {
      if (!e || e.key === OFFLINE_ATTENDANCE_QUEUE_KEY || e.key === null) {
        refreshQueueCount();
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('storage', onStorage);
    window.addEventListener(QUEUE_EVENT_NAME, refreshQueueCount);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(QUEUE_EVENT_NAME, refreshQueueCount);
    };
  }, [handleSync, refreshQueueCount]);

  if (online && queueCount === 0 && !feedback) {
    return null;
  }

  const isErrorTone = feedback?.tone === 'error';
  const isSuccessTone = online && queueCount === 0 && feedback?.tone === 'success';
  const iconColor = !online
    ? 'var(--warning)'
    : isErrorTone
      ? 'var(--danger)'
      : isSuccessTone
        ? 'var(--success)'
        : 'var(--accent-primary)';
  const bannerBg = !online
    ? 'var(--warning-soft)'
    : isErrorTone
      ? 'var(--danger-soft)'
      : isSuccessTone
        ? 'var(--success-soft)'
        : 'var(--accent-soft)';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-attendance-banner"
      className={`rounded-xl ${compact ? 'px-3 py-2' : 'px-4 py-3'} flex flex-wrap items-center justify-between gap-2.5 ${className}`}
      style={{
        background: bannerBg,
        border: '1px solid var(--border-primary)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
        <span className="shrink-0 mt-0.5 sm:mt-0" style={{ color: iconColor }} aria-hidden="true">
          {!online ? (
            <WifiOff size={16} />
          ) : isErrorTone ? (
            <AlertCircle size={16} />
          ) : isSuccessTone ? (
            <CheckCircle2 size={16} />
          ) : (
            <CloudUpload size={16} />
          )}
        </span>
        <div className="min-w-0 text-xs leading-snug">
          {!online ? (
            <div>
              <span className="font-semibold">Oflayn rejim:</span> Internet aloqasi yo&apos;q.
              {queueCount > 0 ? (
                <>
                  {' '}
                  <strong className="tabular-nums">{queueCount} ta</strong> davomat yozuvi navbatda saqlangan.
                </>
              ) : (
                " Davomat yozuvlari qurilmada navbatga saqlanadi va internet qaytganda yuboriladi."
              )}
            </div>
          ) : queueCount > 0 ? (
            <div>
              <strong className="tabular-nums">{queueCount} ta</strong> oflayn davomat yozuvi sinxronlashni kutmoqda.
              {feedback?.text && (
                <span className="block mt-0.5" style={{ color: isErrorTone ? 'var(--danger)' : 'var(--text-secondary)' }}>
                  {feedback.text}
                </span>
              )}
            </div>
          ) : (
            <span className="font-medium">{feedback?.text}</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {online && queueCount > 0 && (
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            data-testid="sync-offline-attendance-btn"
            className="h-8 px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-opacity"
            style={{ background: 'var(--accent-primary)' }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{syncing ? 'Sinxronlanmoqda…' : 'Hozir sinxronlash'}</span>
          </button>
        )}
        {feedback && queueCount === 0 && online && (
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Xabarni yopish"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
