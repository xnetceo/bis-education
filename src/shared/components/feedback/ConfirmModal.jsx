import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, Trash2, X } from 'lucide-react';

/**
 * Reusable matte confirmation modal in Uzbek.
 * Required before destructive or critical mutations (delete, archive, transfer,
 * password reset, freeze/unfreeze, status changes, payment edits).
 */
export function ConfirmModal({
  open = false,
  title = 'Tasdiqlaysizmi?',
  description = '',
  details = null,
  confirmLabel = 'Tasdiqlash',
  cancelLabel = 'Bekor qilish',
  variant = 'danger', // 'danger' | 'warning' | 'primary' | 'success'
  loading = false,
  disabled = false,
  onConfirm,
  onCancel,
  children = null,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const toneMap = {
    danger: {
      iconBg: 'rgba(220, 38, 38, 0.12)',
      iconColor: '#dc2626',
      btnBg: '#dc2626',
      btnBorder: '#b91c1c',
      btnColor: '#ffffff',
      Icon: Trash2,
    },
    warning: {
      iconBg: 'rgba(217, 119, 6, 0.14)',
      iconColor: '#b45309',
      btnBg: '#d97706',
      btnBorder: '#b45309',
      btnColor: '#ffffff',
      Icon: AlertTriangle,
    },
    success: {
      iconBg: 'rgba(22, 163, 74, 0.12)',
      iconColor: '#15803d',
      btnBg: '#16a34a',
      btnBorder: '#15803d',
      btnColor: '#ffffff',
      Icon: CheckCircle2,
    },
    primary: {
      iconBg: 'rgba(37, 99, 235, 0.12)',
      iconColor: '#2563eb',
      btnBg: '#2563eb',
      btnBorder: '#1d4ed8',
      btnColor: '#ffffff',
      Icon: Info,
    },
  };

  const tone = toneMap[variant] || toneMap.danger;
  const IconComp = tone.Icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bis-confirm-modal-title"
      onClick={() => {
        if (!loading) onCancel?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 12000,
        background: 'rgba(9, 13, 22, 0.62)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--bg-card, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          border: '1px solid var(--border, rgba(15, 23, 42, 0.14))',
          borderRadius: 14,
          padding: 20,
          boxShadow: '0 20px 50px rgba(9, 13, 22, 0.28)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 40,
                height: 40,
                minWidth: 40,
                borderRadius: 10,
                background: tone.iconBg,
                color: tone.iconColor,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: `1px solid ${tone.iconColor}25`,
              }}
            >
              <IconComp size={19} />
            </div>
            <h3
              id="bis-confirm-modal-title"
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 700,
                lineHeight: 1.3,
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Yopish"
            disabled={loading}
            onClick={() => onCancel?.()}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: '1px solid var(--border, rgba(15, 23, 42, 0.12))',
              background: 'var(--bg-subtle, #f8fafc)',
              color: 'var(--text-secondary, #475569)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: loading ? 'not-allowed' : 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {description ? (
          <p
            style={{
              margin: '14px 0 0',
              fontSize: 14,
              lineHeight: 1.5,
              color: 'var(--text-secondary, #475569)',
            }}
          >
            {description}
          </p>
        ) : null}

        {details ? (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-subtle, #f8fafc)',
              border: '1px solid var(--border, rgba(15, 23, 42, 0.1))',
              fontSize: 13,
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            {details}
          </div>
        ) : null}

        {children ? <div style={{ marginTop: 12 }}>{children}</div> : null}

        <div
          style={{
            marginTop: 20,
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            disabled={loading}
            onClick={() => onCancel?.()}
            style={{
              padding: '9px 16px',
              borderRadius: 9,
              border: '1px solid var(--border, rgba(15, 23, 42, 0.18))',
              background: 'var(--bg-card, #ffffff)',
              color: 'var(--text-primary, #0f172a)',
              fontSize: 13.5,
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading || disabled}
            onClick={() => onConfirm?.()}
            style={{
              padding: '9px 18px',
              borderRadius: 9,
              border: `1px solid ${tone.btnBorder}`,
              background: tone.btnBg,
              color: tone.btnColor,
              fontSize: 13.5,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              cursor: loading || disabled ? 'not-allowed' : 'pointer',
              opacity: loading || disabled ? 0.65 : 1,
            }}
          >
            {loading ? <Loader2 size={15} className="spin" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmModal;

