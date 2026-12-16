import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Send, RotateCw, MessageSquareText, X, Loader2 } from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import {
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
} from '../../shared/utils/validation';

const SMS_TYPE_OPTIONS = [
  { value: 'custom', label: 'Umumiy xabarnoma' },
  { value: 'absence_alert', label: 'Davomat ogohlantirishi' },
  { value: 'payment_reminder', label: "To'lov eslatmasi" },
  { value: 'support_booking', label: 'Support darsi' },
];

const STATUS_BADGE = {
  sent: { label: 'Yuborildi', style: { background: 'var(--accent-soft)', color: 'var(--accent-primary)' } },
  simulated_queued: { label: 'Navbatda', style: { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' } },
  queued: { label: 'Navbatda', style: { background: 'var(--warning-soft)', color: 'var(--warning)' } },
  failed: { label: 'Xatolik', style: { background: 'var(--danger-soft)', color: 'var(--danger)' } },
};

export default function ReceptionSmsLogs() {
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState('');

  const [sendOpen, setSendOpen] = useState(false);
  const [phone, setPhone] = useState('+998 ');
  const [smsType, setSmsType] = useState('custom');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getSmsLogs();
      setLogs(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      toast.error(err?.message || "SMS jurnalini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, outlet.refreshTick]);

  const handleSend = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!isValidStrictUzPhone(phone)) {
      errs.phone = "Telefon +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.";
    }
    if (!message.trim()) {
      errs.message = 'SMS matnini kiriting.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setSending(true);
    try {
      const res = await receptionApi.sendSms({
        phone: normalizeStrictUzPhone(phone),
        message: message.trim(),
        smsType,
      });
      toast.success(res.message || 'SMS yuborildi', { force: true });
      setSendOpen(false);
      setPhone('+998 ');
      setMessage('');
      await loadLogs();
    } catch (err) {
      toast.error(err?.message || 'SMS yuborishda xatolik.');
    } finally {
      setSending(false);
    }
  };

  const handleRetry = async (id) => {
    setRetryingId(id);
    try {
      const res = await receptionApi.retrySms(id);
      toast.success(res.message || 'SMS qayta yuborildi', { force: true });
      await loadLogs();
    } catch (err) {
      toast.error(err?.message || 'Qayta yuborishda xatolik.');
    } finally {
      setRetryingId('');
    }
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const inputStyle = (hasError = false) => ({
    background: 'var(--bg-secondary)',
    border: hasError ? '1px solid var(--danger)' : '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  });

  return (
    <div className="space-y-5 pb-8" data-testid="reception-sms-logs">
      {/* Header Bar (no duplicate H1) */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Jami {logs.length} ta SMS
        </p>
        <button
          type="button"
          onClick={() => {
            setErrors({});
            setSendOpen(true);
          }}
          className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Send size={14} strokeWidth={2} />
          <span>SMS yuborish</span>
        </button>
      </div>

      <div className="rounded-2xl overflow-hidden" style={cardStyle}>
        {loading ? (
          <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Yuklanmoqda...
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center">
            <MessageSquareText size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
            <div className="text-sm font-semibold">SMS xabarlar hali yo&apos;q</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{
                    background: 'var(--bg-secondary)',
                    borderBottom: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="py-3 px-4">Vaqt</th>
                  <th className="py-3 px-4">Qabul qiluvchi</th>
                  <th className="py-3 px-4">Turi</th>
                  <th className="py-3 px-4">Holati</th>
                  <th className="py-3 px-4">Matn</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => {
                  const st = STATUS_BADGE[l.status] || STATUS_BADGE.queued;
                  return (
                    <tr key={l.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td className="py-3.5 px-4 text-xs tabular-nums whitespace-nowrap">
                        {l.createdAt ? l.createdAt.slice(0, 16).replace('T', ' ') : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-semibold tabular-nums">{l.recipientPhone}</div>
                        {l.recipientName && (
                          <div style={{ color: 'var(--text-secondary)' }}>{l.recipientName}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">{l.smsType}</div>
                        <div style={{ color: 'var(--text-secondary)' }}>{l.provider}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-md text-xs font-semibold" style={st.style}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs max-w-[300px]">
                        <p className="line-clamp-2">{l.messageBody}</p>
                        {l.errorText && (
                          <p className="mt-0.5" style={{ color: 'var(--danger)' }}>
                            {l.errorText}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={retryingId === l.id}
                          onClick={() => handleRetry(l.id)}
                          className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={inputStyle(false)}
                        >
                          <RotateCw size={12} className={retryingId === l.id ? 'animate-spin' : ''} />
                          <span>Qayta yuborish</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Send SMS Modal */}
      {sendOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSendOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Tezkor SMS yuborish</h2>
              <button type="button" onClick={() => setSendOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSend} className="space-y-3.5" noValidate>
              <div>
                <label className="block text-xs font-medium mb-1">Telefon raqami *</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatUzPhoneInput(e.target.value));
                    if (errors.phone) setErrors({ ...errors, phone: '' });
                  }}
                  placeholder="+998 90 123 45 67"
                  className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                  style={inputStyle(Boolean(errors.phone))}
                />
                {errors.phone && (
                  <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                    {errors.phone}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Xabar turi</label>
                <Select value={smsType} onChange={setSmsType} options={SMS_TYPE_OPTIONS} fullWidth />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">SMS matni *</label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (errors.message) setErrors({ ...errors, message: '' });
                  }}
                  placeholder="Blue: Assalomu alaykum..."
                  className="w-full p-3 rounded-xl text-sm outline-none"
                  style={inputStyle(Boolean(errors.message))}
                />
                {errors.message && (
                  <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                    {errors.message}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSendOpen(false)}
                  className="h-9 px-4 rounded-xl text-xs font-medium cursor-pointer"
                  style={inputStyle(false)}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {sending && <Loader2 size={14} className="animate-spin" />}
                  <span>Yuborish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
