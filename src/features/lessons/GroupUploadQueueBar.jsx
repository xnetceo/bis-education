import React from 'react';
import { X, RotateCcw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { getBookTypeMeta } from './lessonUploadUtils';

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function GroupUploadQueueBar({
  items = [],
  onCancelItem,
  onCancelAll,
  onRetryItem,
}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const activeItems = items.filter(
    (it) => it.status === 'queued' || it.status === 'compressing' || it.status === 'uploading' || it.status === 'confirming'
  );

  return (
    <div
      data-testid="telegram-upload-queue"
      style={{
        marginBottom: 14,
        padding: '12px 14px',
        borderRadius: 14,
        background: 'var(--bg-card)',
        border: '1px solid rgba(99,102,241,0.28)',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: activeItems.length > 0 ? '#6366f1' : '#10b981',
              display: 'inline-block',
            }}
          />
          <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)' }}>
            {activeItems.length > 0
              ? `Kitoblar bulutli xotiraga to'g'ridan-to'g'ri yuklanmoqda (${activeItems.length} ta faol)`
              : 'Yuklash navbati'}
          </span>
        </div>

        {activeItems.length >= 2 && typeof onCancelAll === 'function' && (
          <button
            type="button"
            data-testid="cancel-all-uploads-btn"
            onClick={onCancelAll}
            style={{
              height: 28,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(239,68,68,0.35)',
              background: 'rgba(239,68,68,0.1)',
              color: '#ef4444',
              fontSize: 11.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <X size={13} />
            <span>Hammasini bekor qilish</span>
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.map((item) => {
          const pct = Math.max(0, Math.min(100, Math.round(Number(item.progress) || 0)));
          const typeMeta = getBookTypeMeta(item.bookType);
          const radius = 15;
          const circumference = 2 * Math.PI * radius;
          const strokeDashoffset = circumference - (pct / 100) * circumference;
          const isError = item.status === 'error';
          const isDone = item.status === 'done';

          return (
            <div
              key={item.id}
              data-testid={`upload-queue-item-${item.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '8px 12px',
                borderRadius: 11,
                background: isError
                  ? 'rgba(239,68,68,0.07)'
                  : isDone
                    ? 'rgba(16,185,129,0.07)'
                    : 'var(--bg-input)',
                border: isError
                  ? '1px solid rgba(239,68,68,0.32)'
                  : isDone
                    ? '1px solid rgba(16,185,129,0.28)'
                    : '1px solid var(--border-color)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, flex: 1 }}>
                {/* Telegram-style circular progress ring */}
                <div
                  style={{
                    position: 'relative',
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isDone ? (
                    <CheckCircle2 size={22} style={{ color: '#10b981' }} />
                  ) : isError ? (
                    <AlertTriangle size={20} style={{ color: '#ef4444' }} />
                  ) : (
                    <>
                      <svg width="36" height="36" style={{ transform: 'rotate(-90deg)' }}>
                        <circle
                          cx="18"
                          cy="18"
                          r={radius}
                          fill="transparent"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3"
                        />
                        <circle
                          cx="18"
                          cy="18"
                          r={radius}
                          fill="transparent"
                          stroke={typeMeta.color || '#6366f1'}
                          strokeWidth="3"
                          strokeDasharray={circumference}
                          strokeDashoffset={strokeDashoffset}
                          strokeLinecap="round"
                        />
                      </svg>
                      <span
                        style={{
                          position: 'absolute',
                          fontSize: 9.5,
                          fontWeight: 800,
                          color: 'var(--text-main)',
                        }}
                      >
                        {pct}%
                      </span>
                    </>
                  )}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 800,
                        color: 'var(--text-main)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 280,
                      }}
                    >
                      {item.title || item.fileName}
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        padding: '1px 7px',
                        borderRadius: 6,
                        color: typeMeta.color,
                        background: typeMeta.bg,
                        border: `1px solid ${typeMeta.border}`,
                      }}
                    >
                      {typeMeta.label}
                    </span>
                    {item.fileSize > 0 && (
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {formatBytes(item.fileSize)}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      marginTop: 2,
                      color: isError
                        ? '#ef4444'
                        : isDone
                          ? '#10b981'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {item.statusText ||
                      (isDone
                        ? 'Yuklandi va saqlandi'
                        : isError
                          ? 'Internet aloqasini tekshiring'
                          : `Yuklanmoqda... ${pct}%`)}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {isError && typeof onRetryItem === 'function' && (
                  <button
                    type="button"
                    data-testid={`retry-upload-${item.id}`}
                    onClick={() => onRetryItem(item.id)}
                    style={{
                      height: 28,
                      padding: '0 10px',
                      borderRadius: 8,
                      border: '1px solid rgba(99,102,241,0.35)',
                      background: 'rgba(99,102,241,0.12)',
                      color: '#6366f1',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>Qayta urinish</span>
                  </button>
                )}

                {typeof onCancelItem === 'function' && (
                  <button
                    type="button"
                    data-testid={`cancel-upload-${item.id}`}
                    onClick={() => onCancelItem(item.id)}
                    title={isDone ? 'Yopish' : 'Yuklashni bekor qilish'}
                    aria-label={isDone ? 'Yopish' : 'Yuklashni bekor qilish'}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: '1px solid var(--border-color)',
                      background: 'transparent',
                      color: isError ? '#ef4444' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
