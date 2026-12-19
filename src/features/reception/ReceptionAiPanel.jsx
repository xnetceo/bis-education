import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
  SquarePen,
  History,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import { runAiCursorActions } from '../../shared/components/ai/AiAgentCursor';

const QUICK_CHIPS = [
  'Javobsiz lidlar',
  'Bugungi darslar va xonalar',
  'Mos guruh topish',
  'Besabab kelmaganlar',
  'Ota-onaga SMS skript',
  'Support navbati',
];

const WELCOME_MESSAGE = {
  id: 'welcome',
  role: 'assistant',
  content:
    "Assalomu alaykum! Bugungi holat, besabab kelmaganlar, Red List va ota-onaga qo'ng'iroq/SMS matnlari bo'yicha yordam beraman.",
  studentCards: [],
  actionCard: null,
};

const RECEPTION_AI_CONV_KEY = 'bis_reception_ai_conv_id';

export default function ReceptionAiPanel({
  open,
  onClose,
  onDataChanged,
  onActionCompleted,
  sidebarExpanded = false,
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [conversationId, setConversationId] = useState(() => {
    try {
      return localStorage.getItem(RECEPTION_AI_CONV_KEY) || '';
    } catch {
      return '';
    }
  });
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [executingCardId, setExecutingCardId] = useState('');
  const listRef = useRef(null);
  const initialConvIdRef = useRef(conversationId);
  const sessionTokenRef = useRef(0);

  useEffect(() => {
    if (!open || historyLoaded) return;
    let alive = true;
    const reqTok = sessionTokenRef.current;
    receptionApi
      .getAiHistory(initialConvIdRef.current)
      .then((res) => {
        if (!alive || reqTok !== sessionTokenRef.current) return;
        const rows = Array.isArray(res?.messages) ? res.messages : [];
        if (res?.conversationId) {
          setConversationId(res.conversationId);
          initialConvIdRef.current = res.conversationId;
          try {
            localStorage.setItem(RECEPTION_AI_CONV_KEY, res.conversationId);
          } catch {}
        }
        if (rows.length > 0) {
          setMessages(rows.map((m) => ({ ...m, studentCards: [], actionCard: null })));
        }
        setHistoryLoaded(true);
      })
      .catch(() => {
        if (alive) setHistoryLoaded(true);
      });
    receptionApi
      .getAiSessions()
      .then((sRes) => {
        if (alive && Array.isArray(sRes?.items)) setSessions(sRes.items);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, historyLoaded]);

  const handleSelectSession = async (convId) => {
    setSessionsOpen(false);
    if (!convId) return;
    const reqTok = ++sessionTokenRef.current;
    try {
      const res = await receptionApi.getAiHistory(convId);
      if (reqTok !== sessionTokenRef.current) return;
      const rows = Array.isArray(res?.messages) ? res.messages : [];
      setConversationId(res?.conversationId || convId);
      try {
        localStorage.setItem(RECEPTION_AI_CONV_KEY, res?.conversationId || convId);
      } catch {}
      setMessages(rows.length > 0 ? rows.map((m) => ({ ...m, studentCards: [], actionCard: null })) : [WELCOME_MESSAGE]);
    } catch {
      toast.error("Suhbat tarixini yuklab bo'lmadi.");
    }
  };

  const handleNewConversation = () => {
    sessionTokenRef.current += 1;
    setConversationId('');
    setMessages([WELCOME_MESSAGE]);
    setHistoryLoaded(true);
    setSessionsOpen(false);
    try {
      localStorage.removeItem(RECEPTION_AI_CONV_KEY);
    } catch {}
  };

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
    const nextHistory = [...messages, userMsg]
      .filter((m) => m.id !== 'welcome' && !String(m.id || '').startsWith('e_'))
      .slice(-12)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));
    const reqTok = ++sessionTokenRef.current;

    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setInput('');
    setSending(true);

    try {
      const res = await receptionApi.chatAi({
        message: prompt,
        conversationId: conversationId || undefined,
        history: nextHistory.slice(0, -1),
      });
      if (res?.conversationId) {
        setConversationId(res.conversationId);
        try {
          localStorage.setItem(RECEPTION_AI_CONV_KEY, res.conversationId);
        } catch {}
        receptionApi.getAiSessions().then((sRes) => {
          if (Array.isArray(sRes?.items)) setSessions(sRes.items);
        }).catch(() => {});
      }
      if (Array.isArray(res?.clientActions) && res.clientActions.length > 0) {
        runAiCursorActions(res.clientActions, {
          navigate,
          onOpenChat: (targetId, tab) => {
            const qs = new URLSearchParams();
            if (targetId) qs.set('chat', String(targetId));
            if (tab) qs.set('tab', String(tab));
            const s = qs.toString();
            navigate(s ? `/reception/messages?${s}` : '/reception/messages');
          },
        }).catch(() => {});
      }
      if (reqTok !== sessionTokenRef.current) return;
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
      onActionCompleted?.();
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

  return (
    <div
      className={`fixed inset-y-0 right-0 z-[1550] flex justify-start items-stretch bg-slate-950/30 md:bg-transparent md:pointer-events-none p-2.5 sm:p-3.5 transition-[left] duration-200 ${
        sidebarExpanded ? 'left-0 md:left-[64px] lg:left-[256px]' : 'left-0 md:left-[64px]'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Blue AI"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <aside
        className="bis-ai-left-panel pointer-events-auto relative w-full h-full md:w-[460px] lg:w-[500px] max-w-full rounded-[24px] flex flex-col overflow-hidden"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
          boxShadow: '0 24px 64px -18px rgba(2, 6, 23, 0.45)',
        }}
        data-testid="reception-ai-panel"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--border-primary)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: 'var(--accent-soft)',
                color: 'var(--accent-primary)',
              }}
            >
              <Sparkles size={17} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold truncate">Blue AI</h2>
              <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                Qabulxona yordamchisi
              </p>
            </div>
          </div>
          <div className="relative flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSessionsOpen((v) => !v);
                receptionApi.getAiSessions().then((sRes) => {
                  if (Array.isArray(sRes?.items)) setSessions(sRes.items);
                }).catch(() => {});
              }}
              title="Suhbatlar tarixi"
              aria-label="Suhbatlar tarixi"
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
              style={{
                background: sessionsOpen ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                border: `1px solid ${sessionsOpen ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                color: sessionsOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              <History size={15} strokeWidth={1.8} />
            </button>
            {sessionsOpen && (
              <div
                className="absolute right-0 top-10 z-30 w-72 max-h-72 overflow-y-auto rounded-xl p-1.5 space-y-1"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-primary)',
                  boxShadow: '0 14px 36px -12px rgba(2, 6, 23, 0.35)',
                }}
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  Saqlangan suhbatlar
                </div>
                {sessions.length === 0 ? (
                  <div className="px-2.5 py-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Hozircha saqlangan suhbat yo&apos;q.
                  </div>
                ) : (
                  sessions.map((s) => {
                    const sid = s.conversationId || s.id;
                    const active = sid === conversationId;
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => handleSelectSession(sid)}
                        className="w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer"
                        style={{
                          background: active ? 'var(--accent-soft)' : 'transparent',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <div className="text-xs font-semibold truncate">
                          {s.title || s.preview || 'Suhbat'}
                        </div>
                        <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {s.messageCount ? `${s.messageCount} ta xabar` : s.updatedAt ? String(s.updatedAt).slice(0, 16).replace('T', ' ') : ''}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleNewConversation}
              title="Yangi suhbat"
              aria-label="Yangi suhbat"
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-secondary)',
              }}
            >
              <SquarePen size={15} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Yopish"
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-secondary)',
              }}
            >
              <X size={16} strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {/* Quick chips */}
        <div
          className="px-4 py-3 flex flex-wrap gap-1.5 shrink-0"
          style={{ borderBottom: '1px solid var(--border-primary)' }}
        >
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending}
              onClick={() => sendMessage(chip)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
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
                className="max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap"
                style={
                  msg.role === 'user'
                    ? {
                        background: 'var(--accent-primary)',
                        color: '#ffffff',
                      }
                    : {
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        color: 'var(--text-primary)',
                      }
                }
              >
                {msg.content}
              </div>

              {/* Student contact cards */}
              {Array.isArray(msg.studentCards) && msg.studentCards.length > 0 && (
                <div className="w-full space-y-2">
                  {msg.studentCards.map((card, idx) => {
                    const cKey = `${msg.id}_${card.studentId}_${idx}`;
                    return (
                      <div
                        key={cKey}
                        className="rounded-xl p-3"
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {card.studentName}{' '}
                              <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                                ({card.groupCode})
                              </span>
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              Ota-ona: {card.parentName}
                            </div>
                            {card.reason && (
                              <div className="text-xs mt-0.5" style={{ color: 'var(--warning)' }}>
                                {card.reason}
                              </div>
                            )}
                          </div>
                          {card.parentPhone && (
                            <div className="flex items-center gap-1 shrink-0">
                              <a
                                href={`tel:${card.parentPhone}`}
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{
                                  background: 'var(--accent-soft)',
                                  color: 'var(--accent-primary)',
                                }}
                                title="Qo'ng'iroq qilish"
                              >
                                <Phone size={13} strokeWidth={1.8} />
                              </a>
                              <button
                                type="button"
                                onClick={() => copyPhone(card.parentPhone, cKey)}
                                className="h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                                style={{
                                  background: 'var(--bg-card)',
                                  border: '1px solid var(--border-primary)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {copiedKey === cKey ? (
                                  <>
                                    <Check size={12} strokeWidth={2} style={{ color: 'var(--success)' }} />
                                    <span>Nusxalandi</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={12} strokeWidth={1.8} />
                                    <span className="tabular-nums">{card.parentPhone}</span>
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
                <div
                  className="w-full rounded-xl p-3.5"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  <div className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                    {msg.actionCard.title}
                  </div>
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {msg.actionCard.description}
                  </p>

                  {msg.actionStatus === 'confirmed' ? (
                    <div
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium"
                      style={{ color: 'var(--success)' }}
                    >
                      <CheckCircle2 size={14} strokeWidth={2} />
                      <span>{msg.actionResult || 'Tasdiqlandi'}</span>
                    </div>
                  ) : msg.actionStatus === 'cancelled' ? (
                    <div
                      className="mt-3 inline-flex items-center gap-1.5 text-xs"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <AlertCircle size={14} strokeWidth={1.8} />
                      <span>Bekor qilindi</span>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={executingCardId === msg.id}
                        onClick={() => handleConfirmAction(msg.id, msg.actionCard)}
                        className="flex-1 h-8 px-3 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                        style={{ background: 'var(--accent-primary)' }}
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
                        className="h-8 px-3 rounded-lg text-xs font-medium transition-colors"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }}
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
            <div className="flex items-center gap-2 text-xs px-1" style={{ color: 'var(--accent-primary)' }}>
              <Loader2 size={14} className="animate-spin" />
              <span>Tekshirilmoqda...</span>
            </div>
          )}
        </div>

        {/* Input footer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-3.5 flex items-center gap-2 shrink-0"
          style={{ borderTop: '1px solid var(--border-primary)' }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Savolingizni yozing..."
            disabled={sending}
            className="flex-1 h-10 px-3.5 rounded-xl text-sm outline-none"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Yuborish"
            className="w-10 h-10 rounded-xl text-white flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Send size={16} strokeWidth={1.8} />
          </button>
        </form>
      </aside>
    </div>
  );
}
