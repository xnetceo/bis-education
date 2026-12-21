import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageCircle, Send, Users, User, ArrowLeft, Loader2, Pin, Mic } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { socketService } from '../../services/socket';
import { sortChatsWithPins } from './studentLearningUtils';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { resolveApiUrl } from '../../shared/utils/apiBase';

const PIN_STORAGE_KEY = 'blue_student_pinned_chats';

const FALLBACK_CHATS = [];

export default function StudentChatScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [chats, setChats] = useState([]);
  const [pinnedKeys, setPinnedKeys] = useState(() => {
    try {
      const saved = localStorage.getItem(PIN_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [selectedChat, setSelectedChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    socketService.connect().catch(() => {});
    let alive = true;
    studentApi
      .getChats()
      .then((res) => {
        if (!alive) return;
        const list = Array.isArray(res.items) ? res.items : FALLBACK_CHATS;
        setChats(list);
        if (list.length > 0 && window.innerWidth >= 768) {
          setSelectedChat(list[0]);
        }
      })
      .catch(() => {
        if (!alive) return;
        setChats(FALLBACK_CHATS);
        if (window.innerWidth >= 768) setSelectedChat(FALLBACK_CHATS[0]);
      })
      .finally(() => {
        if (alive) setLoadingChats(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const togglePin = (chatKey, e) => {
    e.stopPropagation();
    setPinnedKeys((prev) => {
      const next = prev.includes(chatKey)
        ? prev.filter((k) => k !== chatKey)
        : [chatKey, ...prev];
      try {
        localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const orderedChats = useMemo(() => {
    const normalized = chats.map((c) => ({ ...c, key: c.chatKey }));
    return sortChatsWithPins(normalized, pinnedKeys);
  }, [chats, pinnedKeys]);

  const loadMessages = useCallback(async (chatKey) => {
    if (!chatKey) return;
    setLoadingMessages(true);
    try {
      const res = await studentApi.getChatMessages(chatKey);
      const list = Array.isArray(res?.messages)
        ? res.messages
        : Array.isArray(res?.items)
          ? res.items
          : [];
      setMessages(list);
      const unreadIds = list
        .filter((m) => !(m.mine ?? m.me) && m.id && !String(m.id).startsWith('tmp-'))
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        const token = localStorage.getItem('bis_access_token') || '';
        fetch(resolveApiUrl(`/api/chat/${encodeURIComponent(chatKey)}/read`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ messageIds: unreadIds }),
        }).catch(() => {});
      }
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedChat?.chatKey) return undefined;
    const rawKey = String(selectedChat.chatKey).replace(/^(group|grp|dm):/i, '').toLowerCase();
    const unsub = socketService.onPlatformEvent((evt) => {
      if (evt.type === 'chat:message' && evt.payload?.message) {
        const evtKey = String(evt.payload.chatKey || evt.room || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        const peerKey = String(evt.payload.peerChatKey || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        if (evtKey === rawKey || peerKey === rawKey) {
          const incoming = evt.payload.message;
          setMessages((prev) => {
            const exists = prev.some(
              (m) =>
                (incoming.id && String(m.id) === String(incoming.id)) ||
                (incoming.clientMsgId &&
                  (String(m.id) === String(incoming.clientMsgId) ||
                    String(m.clientMsgId || '') === String(incoming.clientMsgId)))
            );
            if (exists) {
              return prev.map((m) =>
                (incoming.id && String(m.id) === String(incoming.id)) ||
                (incoming.clientMsgId &&
                  (String(m.id) === String(incoming.clientMsgId) ||
                    String(m.clientMsgId || '') === String(incoming.clientMsgId)))
                  ? { ...m, ...incoming, mine: Boolean(m.mine ?? incoming.mine) }
                  : m
              );
            }
            return [...prev, incoming];
          });
        }
      }
    });
    return () => unsub();
  }, [selectedChat?.chatKey]);

  useEffect(() => {
    if (selectedChat?.chatKey) {
      loadMessages(selectedChat.chatKey);
    }
  }, [selectedChat, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || !selectedChat || sending) return;
    setSending(true);
    setText('');
    const clientMsgId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimistic = {
      id: clientMsgId,
      clientMsgId,
      text: clean,
      content: clean,
      mine: true,
      status: 'sending',
      senderName: user?.name || 'Men',
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      const token = localStorage.getItem('bis_access_token') || '';
      const resp = await fetch(resolveApiUrl(`/api/chat/${encodeURIComponent(selectedChat.chatKey)}/messages`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ text: clean, type: 'text', clientMsgId }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data?.ok === false) {
        setMessages((prev) =>
          prev.map((m) => (m.id === clientMsgId ? { ...m, status: 'failed' } : m))
        );
      } else if (data?.sentMessage?.id) {
        setMessages((prev) => {
          const updated = prev.map((m) =>
            m.id === clientMsgId || m.clientMsgId === clientMsgId || m.id === data.sentMessage.id
              ? { ...m, ...data.sentMessage, mine: true, status: data.sentMessage.status || 'sent' }
              : m
          );
          const seen = new Set();
          return updated.filter((m) => {
            const k = String(m.id || '');
            if (!k) return true;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        });
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === clientMsgId ? { ...m, status: 'failed' } : m))
      );
    } finally {
      setSending(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-4" data-testid="student-chat-screen">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Muloqot</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Ustoz, Support, Guruh, Administrator va AI Speaker bilan aloqa
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/student/speaking')}
          className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Mic size={14} />
          <span>AI Speaker suhbati</span>
        </button>
      </div>

      <div className={`rounded-2xl border overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[520px] ${cardClass}`}>
        {/* Chat list */}
        <aside
          className={`md:col-span-4 border-r ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          } ${selectedChat ? 'hidden md:block' : 'block'}`}
        >
          <div className={`px-4 py-3 border-b text-xs font-semibold uppercase tracking-wider ${muted} ${isDark ? 'border-white/[0.08]' : 'border-slate-200'}`}>
            Suhbatlar
          </div>
          {loadingChats ? (
            <div className={`p-6 text-center text-xs ${muted}`}>Yuklanmoqda...</div>
          ) : orderedChats.length === 0 ? (
            <div className={`p-6 text-center text-xs ${muted}`}>Suhbatlar hali mavjud emas.</div>
          ) : (
            <div className="divide-y divide-current/10">
              {orderedChats.map((c) => {
                const active = selectedChat?.chatKey === c.chatKey;
                const isPinned = pinnedKeys.includes(c.chatKey);
                return (
                  <div
                    key={c.chatKey}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedChat(c)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedChat(c);
                      }
                    }}
                    className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      active
                        ? isDark
                          ? 'bg-blue-600/18'
                          : 'bg-blue-50'
                        : isDark
                          ? 'hover:bg-white/[0.04]'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-blue-500/12 text-blue-500 flex items-center justify-center shrink-0">
                        {c.type === 'group' ? <Users size={17} /> : <User size={17} />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{c.title}</div>
                        <div className={`text-xs truncate ${muted}`}>{c.subtitle}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => togglePin(c.chatKey, e)}
                      aria-label={isPinned ? 'Qadashni olib tashlash' : 'Yuqoriga qadash'}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isPinned ? 'text-blue-500 bg-blue-500/12' : `${muted} hover:text-blue-500`
                      }`}
                    >
                      <Pin size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Chat thread */}
        <section
          className={`md:col-span-8 flex flex-col ${
            selectedChat ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <MessageCircle size={28} className={`mb-2 ${muted}`} />
              <div className="text-sm font-semibold">Suhbatni tanlang</div>
              <p className={`text-xs mt-1 ${muted}`}>
                Guruh yoki ustozingizga xabar yozish uchun chapdan tanlang.
              </p>
            </div>
          ) : (
            <>
              <div
                className={`px-4 py-3 border-b flex items-center gap-3 ${
                  isDark ? 'border-white/[0.08]' : 'border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedChat(null)}
                  className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center"
                  aria-label="Orqaga"
                >
                  <ArrowLeft size={17} />
                </button>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{selectedChat.title}</div>
                  <div className={`text-xs truncate ${muted}`}>{selectedChat.subtitle}</div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[380px]">
                {loadingMessages ? (
                  <div className={`py-8 text-center text-xs ${muted}`}>Xabarlar yuklanmoqda...</div>
                ) : messages.length === 0 ? (
                  <div className={`py-10 text-center text-xs ${muted}`}>
                    Hali xabarlar yo&apos;q. Birinchi xabarni yozing.
                  </div>
                ) : (
                  messages.map((m, idx) => {
                    const isMine = Boolean(m.mine || m.senderId === user?.uuid);
                    const body = m.text || m.content || m.messageText || '';
                    return (
                      <div
                        key={m.id || idx}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        {!isMine && m.senderName && (
                          <span className={`text-[11px] mb-0.5 px-1 ${muted}`}>{m.senderName}</span>
                        )}
                        <div
                          className={`max-w-[82%] rounded-xl px-3.5 py-2 text-sm leading-relaxed ${
                            isMine
                              ? 'bg-[#2563EB] text-white'
                              : isDark
                                ? 'bg-[#060A14] border border-white/[0.08] text-slate-100'
                                : 'bg-slate-100 text-slate-900'
                          }`}
                        >
                          {body}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              <form
                onSubmit={handleSend}
                className={`p-3 border-t flex items-center gap-2 ${
                  isDark ? 'border-white/[0.08]' : 'border-slate-200'
                }`}
              >
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Xabar yozing..."
                  className={`flex-1 h-10 px-3.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
                    isDark
                      ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500'
                  }`}
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  aria-label="Yuborish"
                  className="w-10 h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center disabled:opacity-50"
                >
                  {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
