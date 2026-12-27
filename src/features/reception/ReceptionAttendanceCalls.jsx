import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Phone,
  Copy,
  Check,
  X,
  Loader2,
  Calendar,
  PhoneCall,
  Send,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import OfflineAttendanceBanner from '../../shared/components/OfflineAttendanceBanner';
import { stripRoleParentheses } from '../../shared/utils/validation';

const FILTER_TABS = [
  { id: 'unexcused', label: 'Besabab' },
  { id: 'excused', label: 'Sababli' },
  { id: 'late', label: 'Kechikkan' },
  { id: 'present', label: 'Kelganlar' },
  { id: 'all', label: 'Barchasi' },
];

const OUTCOME_OPTIONS = [
  { value: 'excused', label: 'Sababli qilish (izoh bilan)' },
  { value: 'warned', label: 'Ogohlantirildi' },
  { value: 'no_answer', label: "Ko'tarmadi" },
  { value: 'will_attend_next', label: 'Keyingi darsga keladi' },
  { value: 'risk_dropout', label: 'Ketib qolish xavfi' },
  { value: 'resolved', label: 'Hal qilindi' },
];

const STATUS_BADGE = {
  absent: { label: 'Besabab', style: { background: 'var(--danger-soft)', color: 'var(--danger)' } },
  excused: { label: 'Sababli', style: { background: 'var(--warning-soft)', color: 'var(--warning)' } },
  late: { label: 'Kechikkan', style: { background: 'var(--accent-soft)', color: 'var(--accent-primary)' } },
  present: { label: 'Kelgan', style: { background: 'var(--bg-secondary)', color: 'var(--text-primary)' } },
  unmarked: { label: 'Belgilanmagan', style: { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' } },
};

const CALL_OUTCOME_LABELS = {
  excused: 'Sababli',
  no_answer: "Ko'tarmadi",
  will_come: 'Keladi',
  risk_dropout: 'Ketish xavfi',
  wrong_number: "Noto'g'ri raqam",
  promised_payment: "To'lov qiladi",
  callback: "Qayta qo'ng'iroq",
};

export default function ReceptionAttendanceCalls() {
  const { toast } = useToast();
  const outlet = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();
  const validFilters = new Set(['unexcused', 'excused', 'late', 'present', 'all']);
  const initialFilter = validFilters.has(searchParams.get('filter')) ? searchParams.get('filter') : 'unexcused';

  const [date, setDate] = useState('');
  const [filter, setFilter] = useState(initialFilter);
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState('');
  const [notifyingId, setNotifyingId] = useState('');

  useEffect(() => {
    const p = searchParams.get('filter');
    if (p && validFilters.has(p) && p !== filter) setFilter(p);
  }, [searchParams]);

  const handleNotifyTg = async (row) => {
    setNotifyingId(row.id);
    try {
      const res = await receptionApi.notifyParentAttendance({
        studentId: row.studentId,
        groupId: row.groupId,
        groupCode: row.groupCode,
        lessonDate: date || row.date,
        status: row.status,
        reason: row.reason || '',
      });
      toast.success(res?.message || "Ota-onaga Telegram bot orqali xabar yuborildi.", { force: true });
    } catch (err) {
      toast.error(err?.message || "Telegram xabar yuborilmadi.");
    } finally {
      setNotifyingId('');
    }
  };

  // Modal state
  const [selected, setSelected] = useState(null);
  const [outcome, setOutcome] = useState('excused');
  const [excuseReason, setExcuseReason] = useState('');
  const [notes, setNotes] = useState('');
  const [sendSms, setSendSms] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getAttendanceCalls({ date: date || undefined, filter });
      setItems(Array.isArray(res.items) ? res.items : []);
      setCounts(res.counts || {});
    } catch (err) {
      toast.error(err?.message || "Qo'ng'iroq navbatini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [date, filter, toast]);

  useEffect(() => {
    loadRows();
  }, [loadRows, outlet.refreshTick]);

  const copyPhone = async (phone, key) => {
    if (!phone) return;
    try {
      await navigator.clipboard?.writeText(phone);
      setCopiedId(key);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmitCall = async (e) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await receptionApi.logCall({
        studentId: selected.studentId,
        groupId: selected.groupId,
        lessonDate: date || selected.date,
        outcome,
        excuseReason,
        notes,
        sendSms,
        calledPhone: selected.parent?.primaryPhone,
        parentName: selected.parent?.primaryName,
      });
      toast.success("Qo'ng'iroq natijasi saqlandi", { force: true });
      setSelected(null);
      setExcuseReason('');
      setNotes('');
      setSendSms(false);
      await loadRows();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik yuz berdi.');
    } finally {
      setSaving(false);
    }
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const inputStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  return (
    <div className="space-y-5 pb-8" data-testid="reception-attendance-calls">
      <OfflineAttendanceBanner compact onSynced={loadRows} />
      {/* Filter Tabs + Date Picker (no duplicate H1) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            const cnt = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  const next = new URLSearchParams(searchParams);
                  next.set('filter', tab.id);
                  setSearchParams(next, { replace: true });
                }}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                style={{
                  background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
                  border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                  color: active ? '#FFFFFF' : 'var(--text-primary)',
                }}
              >
                <span>{tab.label}</span>
                {cnt !== undefined && (
                  <span
                    className="px-1.5 py-0.5 rounded-md text-[11px] tabular-nums"
                    style={{
                      background: active ? 'rgba(255,255,255,0.2)' : 'var(--bg-secondary)',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {cnt}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative flex items-center shrink-0">
          <Calendar
            size={14}
            className="absolute left-3 pointer-events-none"
            style={{ color: 'var(--text-tertiary)' }}
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Sana tanlash"
            className="h-9 pl-9 pr-3 rounded-xl text-xs font-medium tabular-nums outline-none"
            style={cardStyle}
          />
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl overflow-hidden" style={cardStyle}>
        {loading ? (
          <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Yuklanmoqda...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <PhoneCall size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
            <div className="text-sm font-semibold">Ushbu filtr bo&apos;yicha yozuvlar topilmadi</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{
                    background: 'var(--bg-secondary)',
                    borderBottom: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="py-3 px-4">O&apos;quvchi</th>
                  <th className="py-3 px-4">Guruh / Ustoz</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4">Ota-ona aloqasi</th>
                  <th className="py-3 px-4">Oxirgi qo&apos;ng&apos;iroq</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const st = STATUS_BADGE[row.status] || STATUS_BADGE.unmarked;
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td className="py-3.5 px-4">
                        <div className="text-sm font-semibold">{stripRoleParentheses(row.studentName)}</div>
                        <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {row.studentCode}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-sm font-medium">{row.groupCode}</div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {stripRoleParentheses(row.teacherName)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-md text-xs font-semibold" style={st.style}>
                          {st.label}
                        </span>
                        {row.reason && (
                          <div className="text-xs mt-1 max-w-[200px] truncate" style={{ color: 'var(--text-secondary)' }}>
                            {row.reason}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium">{row.parent?.primaryName || 'Ota-ona'}</div>
                        {row.parent?.primaryPhone ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <a
                              href={`tel:${row.parent.primaryPhone}`}
                              className="inline-flex items-center gap-1 text-xs font-medium hover:underline tabular-nums"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              <Phone size={12} />
                              <span>{row.parent.primaryPhone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => copyPhone(row.parent.primaryPhone, row.id)}
                              aria-label="Raqamni nusxalash"
                              className="p-1 rounded-md cursor-pointer"
                            >
                              {copiedId === row.id ? (
                                <Check size={12} style={{ color: 'var(--success)' }} />
                              ) : (
                                <Copy size={12} style={{ color: 'var(--text-tertiary)' }} />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                            Raqam kiritilmagan
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {row.lastCall ? (
                          <div className="text-xs">
                            <div className="font-medium">
                              {CALL_OUTCOME_LABELS[row.lastCall.outcome] || row.lastCall.outcome}
                            </div>
                            <div style={{ color: 'var(--text-secondary)' }}>
                              {row.lastCall.excuseReason || row.lastCall.notes || row.lastCall.lessonDate}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(row.status === 'absent' || row.status === 'excused' || row.status === 'late') && (
                            <button
                              type="button"
                              disabled={notifyingId === row.id}
                              onClick={() => handleNotifyTg(row)}
                              title="Ota-onaga Telegram bot orqali xabar yuborish"
                              className="h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                              style={{
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-primary)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {notifyingId === row.id ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Send size={12} />
                              )}
                              <span>TG xabar</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelected(row);
                              setOutcome(row.status === 'absent' ? 'excused' : 'resolved');
                              setExcuseReason(row.reason || '');
                              setNotes('');
                              setSendSms(false);
                            }}
                            className="h-8 px-3 rounded-lg text-white text-xs font-semibold transition-colors cursor-pointer"
                            style={{ background: 'var(--accent-primary)' }}
                          >
                            Qayd etish
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Call Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Qo&apos;ng&apos;iroq natijasi</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(selected.studentName)} · {selected.groupCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitCall} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Natija</label>
                <Select value={outcome} onChange={setOutcome} options={OUTCOME_OPTIONS} fullWidth />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Sabab / Izoh</label>
                <input
                  type="text"
                  value={excuseReason}
                  onChange={(e) => setExcuseReason(e.target.value)}
                  placeholder="Masalan: Betob, oilaviy sabab..."
                  className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Qo&apos;shimcha qayd</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Keyingi qadam..."
                  className="w-full p-3 rounded-xl text-sm outline-none"
                  style={inputStyle}
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendSms}
                  onChange={(e) => setSendSms(e.target.checked)}
                />
                <span>Ota-onaga SMS xabarnoma yuborish</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium cursor-pointer"
                  style={inputStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
