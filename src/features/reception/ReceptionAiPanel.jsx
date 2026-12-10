import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  Sparkles,
  Copy,
  Check,
  Phone,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const QUICK_CHIPS = [
  'Bugungi holat',
  'Besabab kelmaganlar',
  'Ketib qolish xavfi',
  'Ota-onaga SMS skript',
  'Ustozlar faolligi',
  'Support & Shikoyatlar',
];

export default function ReceptionAiPanel({ open, onClose, onDataChanged }) {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        "Assalomu alaykum! Men Blue Reception AI dispetcheriman. Bugungi besabab kelmaganlar, ota-onaga qo'ng'iroq yoki SMS skripti, xavf o'quvchilari va Support navbati bo'yicha darhol yordam beraman.",
      studentCards: [],
      actionCard: null,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [executingCardId, setExecutingCardId] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  if (!open) return null;

  const copyPhone = async (phone, key) => {
    if (!phone) return;
    try {
      await navigator.clipboard?.writeText(phone);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const sendMessage = async (textOverride) => {
    const prompt = String(textOverride ?? input).trim();
    if (!prompt || sending) return;

    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextHistory = [...messages, userMsg].slice(-12).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setInput('');
    setSending(true);

    try {
      const res = await receptionApi.chatAi({
        message: prompt,
        history: nextHistory.slice(0, -1),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.reply || "Ma'lumot tayyor.",
          studentCards: Array.isArray(res.studentCards) ? res.studentCards : [],
          actionCard: res.actionCard || null,
          actionStatus: 'pending',
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: err?.message || "Blue AI bilan bog'lanishda xatolik yuz berdi.",
          studentCards: [],
          actionCard: null,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleConfirmAction = async (msgId, card) => {
    if (!card || executingCardId) return;
    setExecutingCardId(msgId);
    try {
      const res = await receptionApi.executeActionCard(card.endpoint, card.method, card.payload);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, actionStatus: 'confirmed', actionResult: res?.message || 'Amal bajarildi.' }
            : m
        )
      );
      toast.success(res?.message || 'Amal tasdiqlandi', { force: true });
      onDataChanged?.();
    } catch (err) {
      toast.error(err?.message || 'Amalni bajarishda xatolik.');
    } finally {
      setExecutingCardId('');
    }
  };

  const handleCancelAction = (msgId) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'cancelled' } : m))
    );
  };

  const surface = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const cardBg = isDark
    ? 'bg-[#060A14] border-white/[0.08]'
    : 'bg-slate-50 border-slate-200';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="Blue Reception AI paneli"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <aside
        className={`w-full max-w-[440px] h-full border-l flex flex-col ${surface}`}
        data-testid="reception-ai-panel"
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/25 flex items-center justify-center text-blue-500 shrink-0">
              <Sparkles size={18} strokeWidth={1.7} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold truncate">Blue Reception AI</h2>
              <p className={`text-xs truncate ${muted}`}>Tezkor dispetcher yordamchisi</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
              isDark
                ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        {/* Quick chips */}
        <div
          className={`px-4 py-3 border-b flex flex-wrap gap-1.5 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending}
              onClick={() => sendMessage(chip)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                isDark
                  ? 'bg-[#060A14] border-white/[0.09] text-slate-200 hover:border-blue-500/50 hover:text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-blue-500/50 hover:text-blue-700'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-[#2563EB] text-white'
                    : isDark
                      ? 'bg-[#060A14] border border-white/[0.08] text-slate-100'
                      : 'bg-slate-100 border border-slate-200 text-slate-900'
                }`}
              >
                {msg.content}
              </div>

              {/* Student contact cards with 1-click copy */}
              {Array.isArray(msg.studentCards) && msg.studentCards.length > 0 && (
                <div className="w-full space-y-2">
                  {msg.studentCards.map((card, idx) => {
                    const cKey = `${msg.id}_${card.studentId}_${idx}`;
                    return (
                      <div key={cKey} className={`rounded-xl border p-3 ${cardBg}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {card.studentName}{' '}
                              <span className={`font-normal ${muted}`}>({card.groupCode})</span>
                            </div>
                            <div className={`text-xs mt-0.5 ${muted}`}>
                              Ota-ona: {card.parentName}
                            </div>
                            {card.reason && (
                              <div className="text-xs text-amber-500 mt-0.5">{card.reason}</div>
                            )}
                          </div>
                          {card.parentPhone && (
                            <div className="flex items-center gap-1 shrink-0">
                              <a
                                href={`tel:${card.parentPhone}`}
                                className="w-7 h-7 rounded-lg bg-blue-600/15 text-blue-500 hover:bg-blue-600/25 flex items-center justify-center"
                                title="Qo'ng'iroq qilish"
                              >
                                <Phone size={13} strokeWidth={1.8} />
                              </a>
                              <button
                                type="button"
                                onClick={() => copyPhone(card.parentPhone, cKey)}
                                className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                                  isDark
                                    ? 'border-white/[0.1] text-slate-200 hover:bg-white/[0.06]'
                                    : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {copiedKey === cKey ? (
                                  <>
                                    <Check size={12} strokeWidth={2} className="text-emerald-500" />
                                    <span>Nusxalandi</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={12} strokeWidth={1.8} />
                                    <span>{card.parentPhone}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Action confirmation card */}
              {msg.actionCard && (
                <div className={`w-full rounded-xl border p-3.5 ${cardBg}`}>
                  <div className="text-xs font-semibold text-blue-500">
                    {msg.actionCard.title}
                  </div>
                  <p className={`text-xs mt-1 leading-relaxed ${muted}`}>
                    {msg.actionCard.description}
                  </p>

                  {msg.actionStatus === 'confirmed' ? (
                    <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500">
                      <CheckCircle2 size={14} strokeWidth={2} />
                      <span>{msg.actionResult || 'Tasdiqlandi va bajarildi'}</span>
                    </div>
                  ) : msg.actionStatus === 'cancelled' ? (
                    <div className={`mt-3 inline-flex items-center gap-1.5 text-xs ${muted}`}>
                      <AlertCircle size={14} strokeWidth={1.8} />
                      <span>Bekor qilindi</span>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={executingCardId === msg.id}
                        onClick={() => handleConfirmAction(msg.id, msg.actionCard)}
                        className="flex-1 h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                      >
                        {executingCardId === msg.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Check size={13} strokeWidth={2.2} />
                        )}
                        <span>{msg.actionCard.confirmLabel || 'Tasdiqlash'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={executingCardId === msg.id}
                        onClick={() => handleCancelAction(msg.id)}
                        className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                          isDark
                            ? 'border-white/[0.1] text-slate-300 hover:bg-white/[0.06]'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Bekor qilish
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-blue-500 px-1">
              <Loader2 size={14} className="animate-spin" />
              <span>Ma&apos;lumotlar tekshirilmoqda...</span>
            </div>
          )}
        </div>

        {/* Input footer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className={`p-3 border-t flex items-center gap-2 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Masalan: Bugun kimlar besabab kelmadi?"
            disabled={sending}
            className={`flex-1 h-10 px-3.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
              isDark
                ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
                : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500'
            }`}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Yuborish"
            className="w-10 h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
          >
            <Send size={16} strokeWidth={1.8} />
          </button>
        </form>
      </aside>
    </div>
  );
}
