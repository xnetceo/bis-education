import React, { useEffect, useState } from 'react';
import { Send, CheckCircle2, ShieldCheck, ExternalLink, Loader2 } from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';

export default function TelegramSecurityCard({ compact = false }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('bis_access_token') || '';
    if (!token) {
      setLoading(false);
      return;
    }
    fetch(resolveApiUrl('/api/auth/telegram-status'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) setStatus(d);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  if (loading) {
    return (
      <div className={`rounded-2xl ${compact ? 'p-4' : 'p-5'} flex items-center gap-2 text-xs`} style={cardStyle}>
        <Loader2 size={14} className="animate-spin" />
        <span style={{ color: 'var(--text-secondary)' }}>Telegram xavfsizlik holati tekshirilmoqda...</span>
      </div>
    );
  }

  const linked = Boolean(status?.linked);
  const botConfigured = Boolean(status?.botConfigured);

  return (
    <div
      className={`rounded-2xl ${compact ? 'p-4' : 'p-5'} flex flex-wrap items-center justify-between gap-3`}
      style={cardStyle}
      data-testid="telegram-security-card"
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
          style={{
            background: linked ? 'rgba(39,166,68,0.12)' : 'var(--bg-secondary)',
            border: `1px solid ${linked ? 'rgba(39,166,68,0.3)' : 'var(--border-primary)'}`,
            color: linked ? '#27a644' : 'var(--accent-primary)',
          }}
        >
          {linked ? <CheckCircle2 size={18} /> : <ShieldCheck size={18} />}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold">
            Telegram xavfsizlik va parol xabarnomasi
          </div>
          <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {linked
              ? `Ulangan${status?.telegramHandle ? ` (${status.telegramHandle})` : ''}. Parolingiz o'zgartirilganda yoki tiklanganda xabarlar darhol shu Telegramga keladi.`
              : botConfigured
                ? "Botga kirib «Raqamni ulash» tugmasini bosing — parolingiz o'zgarsa yoki tiklansa darhol Telegramga boradi."
                : "Markaz Telegram boti hali ulanmagan (Reception → Kanallar bo'limidan bot tokeni kiritiladi)."}
          </p>
        </div>
      </div>

      {linked ? (
        <span
          className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          style={{ background: 'rgba(39,166,68,0.12)', color: '#27a644' }}
        >
          <CheckCircle2 size={13} />
          <span>Ulangan</span>
        </span>
      ) : botConfigured && status?.botDeepLink ? (
        <a
          href={status.botDeepLink}
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3.5 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Send size={13} />
          <span>Raqamni ulash</span>
          <ExternalLink size={12} />
        </a>
      ) : (
        <span
          className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center shrink-0"
          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
        >
          Ulanmagan
        </span>
      )}
    </div>
  );
}

