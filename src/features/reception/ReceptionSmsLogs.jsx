import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Send, RotateCw, MessageSquareText, X, Loader2 } from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const SMS_TYPE_OPTIONS = [
  { value: 'custom', label: 'Umumiy xabarnoma' },
  { value: 'absence_alert', label: 'Davomat ogohlantirishi' },
  { value: 'payment_reminder', label: "To'lov eslatmasi" },
  { value: 'support_booking', label: 'Support darsi' },
];

const STATUS_BADGE = {
  sent: { label: 'Yuborildi', cls: 'bg-emerald-500/15 text-emerald-500' },
  simulated_queued: { label: 'Navbatda (Simulyatsiya)', cls: 'bg-sky-500/15 text-sky-500' },
  queued: { label: 'Navbatda', cls: 'bg-amber-500/15 text-amber-500' },
  failed: { label: 'Xatolik', cls: 'bg-rose-500/15 text-rose-500' },
};

export default function ReceptionSmsLogs() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState('');

  const [sendOpen, setSendOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [smsType, setSmsType] = useState('custom');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getSmsLogs();
      setLogs(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      toast.error(err?.message || 'SMS jurnalini yuklab bo\'lmadi.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, outlet.refreshTick]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!phone.trim() || !message.trim()) {
      toast.error('Telefon raqami va SMS matnini kiriting.');
      return;
    }
    setSending(true);
    try {
      const res = await receptionApi.sendSms({ phone, message, smsType });
      toast.success(res.message || 'SMS yuborildi', { force: true });
      setSendOpen(false);
      setPhone('');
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

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500';

  return (
    <div className="space-y-5" data-testid="reception-sms-logs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">SMS jurnali</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Traccar / SMS gateway orqali yuborilgan barcha xabarnomalar tarixi
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSendOpen(true)}
          className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Send size={14} strokeWidth={2} />
          <span>Tezkor SMS yuborish</span>
        </button>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {loading ? (
          <div className={`p-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center">
            <MessageSquareText size={26} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Yuborilgan SMS xabarlar hali yo&apos;q</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr
                  className={`border-b text-[11px] font-semibold uppercase tracking-wider ${
                    isDark
                      ? 'border-white/[0.08] text-slate-400 bg-[#060A14]/60'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  <th className="py-3 px-4">Vaqt</th>
                  <th className="py-3 px-4">Telefon / Qabul qiluvchi</th>
                  <th className="py-3 px-4">Turi / Provayder</th>
                  <th className="py-3 px-4">Holati</th>
                  <th className="py-3 px-4">Matn</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-white/[0.06]' : 'divide-slate-200/80'}`}>
                {logs.map((l) => {
                  const st = STATUS_BADGE[l.status] || STATUS_BADGE.queued;
                  return (
                    <tr
                      key={l.id}
                      className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-3.5 px-4 text-xs tabular-nums whitespace-nowrap">
                        {l.createdAt ? l.createdAt.slice(0, 16).replace('T', ' ') : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-semibold tabular-nums">{l.recipientPhone}</div>
                        {l.recipientName && <div className={muted}>{l.recipientName}</div>}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">{l.smsType}</div>
                        <div className={muted}>{l.provider}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs max-w-[300px]">
                        <p className="line-clamp-2">{l.messageBody}</p>
                        {l.errorText && <p className="text-rose-500 mt-0.5">{l.errorText}</p>}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={retryingId === l.id}
                          onClick={() => handleRetry(l.id)}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                            isDark
                              ? 'border-white/[0.1] text-slate-200 hover:bg-white/[0.06]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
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
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSendOpen(false);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Tezkor SMS yuborish</h2>
              <button type="button" onClick={() => setSendOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSend} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Telefon raqami *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+998 90 123 45 67"
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Xabar turi</label>
                <Select
                  value={smsType}
                  onChange={setSmsType}
                  options={SMS_TYPE_OPTIONS}
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">SMS matni *</label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Blue: Assalomu alaykum..."
                  className={`w-full p-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSendOpen(false)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
