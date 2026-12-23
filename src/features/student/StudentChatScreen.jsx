import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  MessageCircle,
  Send,
  Users,
  ArrowLeft,
  Loader2,
  Pin,
  Search,
  Check,
  CheckCheck,
  X,
} from 'lucide-react';
import studentApi from '../../services/studentApi';
import { socketService } from '../../services/socket';
import { sortChatsWithPins } from './studentLearningUtils';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { resolveApiUrl } from '../../shared/utils/apiBase';

const PIN_STORAGE_KEY = 'blue_student_pinned_chats';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'B';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getRoleMeta(chat) {
  if (!chat) return null;
  if (chat.type === 'group') return { label: 'Guruh', cls: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/20' };
  const role = String(chat.role || chat.subtitle || '').toLowerCase();
  if (role.includes('support') || role.includes('yordamchi')) {
    return { label: 'Support', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/20' };
  }
  if (role.includes('reception') || role.includes('qabulxona') || role.includes('admin')) {
    return { label: 'Qabulxona', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/20' };
  }
  return { label: 'Ustoz', cls: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/20' };
}

function formatMsgTime(iso, fallback) {
  if (fallback) return fallback;
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

function AvatarBadge({ name, avatar, isGroup, isOnline, size = 38 }) {
  const [imgErr, setImgErr] = useState(false);
  const showImg = avatar && !imgErr;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {showImg ? (
        <img
          src={avatar}
          alt={name}
          onError={() => setImgErr(true)}
          className="w-full h-full rounded-xl object-cover border border-slate-500/15"
        />
      ) : (
        <div
          className={`w-full h-full rounded-xl flex items-center justify-center font-semibold text-xs border ${
            isGroup
              ? 'bg-[#2563EB]/12 text-[#2563EB] border-[#2563EB]/20'
              : 'bg-slate-500/12 text-slate-700 dark:text-slate-200 border-slate-500/20'
          }`}
        >
          {isGroup ? <Users size={16} /> : getInitials(name)}
        </div>
      )}
      {!isGroup && isOnline && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#27a644] ring-2 ring-white dark:ring-[#0E1525]"
          title="Onlayn"
        />
      )}
    </div>
  );
}

export default function StudentChatScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();

  const [chats, setChats] = useState([]);
  const [filterTab, setFilterTab] = useState('all'); // all | groups | staff
  const [searchQ, setSearchQ] = useState('');
  const [onlineIds, setOnlineIds] = useState(() => new Set());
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

  const loadChats = useCallback(async () => {
    try {
      const res = await studentApi.getChats();
      const list = Array.isArray(res?.items) ? res.items : [];
      setChats(list);
      const initialOnline = new Set();
      list.forEach((c) => {
        if (c.isOnline && c.peerId) initialOnline.add(String(c.peerId));
      });
      if (initialOnline.size > 0) {
        setOnlineIds((prev) => new Set([...prev, ...initialOnline]));
      }
      setSelectedChat((prev) => {
        if (prev) return list.find((c) => c.chatKey === prev.chatKey) || prev;
        if (list.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768) {
          return list[0];
        }
        return null;
      });
    } catch {
      setChats([]);
    } finally {
      setLoadingChats(false);
    }
  }, []);

  useEffect(() => {
    socketService.connect().catch(() => {});
    loadChats();
  }, [loadChats]);

  const togglePin = (chatKey, e) => {
    e.stopPropagation();
    setPinnedKeys((prev) => {
      const next = prev.includes(chatKey)
        ? prev.filter((k) => k !== chatKey)
        : [chatKey, ...prev];
      try {
        localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const orderedChats = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const filtered = chats.filter((c) => {
      if (filterTab === 'groups' && c.type !== 'group') return false;
      if (filterTab === 'staff' && c.type === 'group') return false;
      if (q) {
        const hay = `${c.title || ''} ${c.subtitle || ''} ${c.role || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const normalized = filtered.map((c) => ({ ...c, key: c.chatKey }));
    return sortChatsWithPins(normalized, pinnedKeys);
  }, [chats, filterTab, searchQ, pinnedKeys]);

  const markRead = useCallback(async (chatKey, list) => {
    const unreadIds = (list || [])
      .filter((m) => !(m.mine ?? m.me) && m.id && !String(m.id).startsWith('tmp-'))
      .map((m) => m.id);
    if (unreadIds.length === 0) return;
    const token = localStorage.getItem('bis_access_token') || '';
    fetch(resolveApiUrl(`/api/chat/${encodeURIComponent(chatKey)}/read`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ messageIds: unreadIds }),
    }).catch(() => {});
  }, []);

  const loadMessages = useCallback(
    async (chatKey) => {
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
        markRead(chatKey, list);
      } catch {
        setMessages([]);
      } finally {
        setLoadingMessages(false);
      }
    },
    [markRead]
  );

  useEffect(() => {
    const unsub = socketService.onPlatformEvent((evt) => {
      if (evt.type === 'presence:sync' && Array.isArray(evt.payload?.onlineUserIds)) {
        setOnlineIds(new Set(evt.payload.onlineUserIds.map(String)));
        return;
      }
      if (evt.type === 'presence:update' && evt.payload?.userId) {
        setOnlineIds((prev) => {
          const next = new Set(prev);
          if (evt.payload.isOnline) next.add(String(evt.payload.userId));
          else next.delete(String(evt.payload.userId));
          return next;
        });
        return;
      }
      if (!selectedChat?.chatKey) return;
      const rawKey = String(selectedChat.chatKey).replace(/^(group|grp|dm):/i, '').toLowerCase();

      if (evt.type === 'chat:read') {
        const readKey = String(evt.payload?.chatKey || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        const peerReadKey = String(evt.payload?.peerChatKey || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        if (readKey === rawKey || peerReadKey === rawKey) {
          const ids = new Set((evt.payload?.messageIds || []).map(String));
          setMessages((prev) =>
            prev.map((m) =>
              (m.mine || m.me) && (ids.size === 0 || ids.has(String(m.id)))
                ? { ...m, status: 'read' }
                : m
            )
          );
        }
        return;
      }

      if (evt.type === 'chat:message' && evt.payload?.message) {
        const evtKey = String(evt.payload.chatKey || evt.room || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        const peerKey = String(evt.payload.peerChatKey || '').replace(/^(group|grp|dm):/i, '').toLowerCase();
        const senderCode = String(evt.payload.senderCode || '').toLowerCase();
        const senderUuid = String(evt.payload.senderUuid || '').toLowerCase();
        if (evtKey === rawKey || peerKey === rawKey || senderCode === rawKey || senderUuid === rawKey) {
          const incoming = evt.payload.message;
          const isMe = Boolean(
            user?.uuid && String(incoming.senderId || evt.payload.senderUuid || '') === String(user.uuid)
          );
          setMessages((prev) => {
            const idx = prev.findIndex(
              (m) =>
                (incoming.id && String(m.id) === String(incoming.id)) ||
                (incoming.clientMsgId &&
                  (String(m.id) === String(incoming.clientMsgId) ||
                    String(m.clientMsgId || '') === String(incoming.clientMsgId)))
            );
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = { ...copy[idx], ...incoming, mine: isMe || Boolean(copy[idx].mine) };
              return copy;
            }
            return [...prev, { ...incoming, mine: isMe, me: isMe }];
          });
          if (!isMe && incoming.id) {
            markRead(selectedChat.chatKey, [{ id: incoming.id, mine: false }]);
          }
        }
      }
    });
    return () => unsub();
  }, [selectedChat?.chatKey, user?.uuid, markRead]);

  useEffect(() => {
    if (selectedChat?.chatKey) {
      loadMessages(selectedChat.chatKey);
    }
  }, [selectedChat?.chatKey, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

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
      me: true,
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
              ? { ...m, ...data.sentMessage, mine: true, me: true, status: data.sentMessage.status || 'sent' }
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

  const surfaceCls = isDark
    ? 'bg-[#0F1011] border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border-slate-200 text-slate-900';
  const sidebarBg = isDark ? 'bg-[#0B0C0E]' : 'bg-slate-50/60';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const selectedOnline = Boolean(
    selectedChat &&
      (selectedChat.isOnline || (selectedChat.peerId && onlineIds.has(String(selectedChat.peerId))))
  );
  const selectedRole = getRoleMeta(selectedChat);

  return (
    <div className="space-y-3" data-testid="student-chat-screen">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em]">Blue Workspace Chat</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Ustoz, Support, Guruh va Qabulxona bilan to&apos;g&apos;ridan-to&apos;g&apos;ri jonli aloqa
          </p>
        </div>
      </div>

      <div className={`rounded-xl border overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-205px)] min-h-[500px] ${surfaceCls}`}>
        {/* Left: Conversations Directory */}
        <aside
          className={`md:col-span-4 lg:col-span-4 flex flex-col border-r ${borderCls} ${sidebarBg} ${
            selectedChat ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className={`p-3 border-b space-y-2.5 ${borderCls}`}>
            <div
              className={`flex items-center gap-2 h-9 px-3 rounded-lg border ${
                isDark
                  ? 'bg-[#141516] border-[#23252A] focus-within:border-[#2563EB]'
                  : 'bg-white border-slate-200 focus-within:border-[#2563EB]'
              }`}
            >
              <Search size={14} className={muted} />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Guruh yoki ustoz qidirish..."
                className="w-full bg-transparent text-xs outline-none"
              />
              {searchQ && (
                <button type="button" onClick={() => setSearchQ('')} aria-label="Tozalash" className="cursor-pointer">
                  <X size={13} className={muted} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              {[
                { id: 'all', label: 'Barchasi' },
                { id: 'groups', label: 'Guruhlar' },
                { id: 'staff', label: 'Ustozlar' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterTab(t.id)}
                  className={`flex-1 h-7 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors ${
                    filterTab === t.id
                      ? 'bg-[#2563EB] text-white'
                      : isDark
                        ? 'text-[#8A8F98] hover:bg-white/[0.06] hover:text-white'
                        : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-500/10">
            {loadingChats ? (
              <div className={`p-8 text-center text-xs flex items-center justify-center gap-2 ${muted}`}>
                <Loader2 size={14} className="animate-spin" />
                <span>Yuklanmoqda...</span>
              </div>
            ) : orderedChats.length === 0 ? (
              <div className={`p-8 text-center text-xs ${muted}`}>
                Mos suhbat topilmadi.
              </div>
            ) : (
              orderedChats.map((c) => {
                const active = selectedChat?.chatKey === c.chatKey;
                const isPinned = pinnedKeys.includes(c.chatKey);
                const isOnline = Boolean(c.isOnline || (c.peerId && onlineIds.has(String(c.peerId))));
                const rMeta = getRoleMeta(c);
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
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                      active
                        ? isDark
                          ? 'bg-[#2563EB]/16 border-l-2 border-[#2563EB]'
                          : 'bg-blue-50 border-l-2 border-[#2563EB]'
                        : isDark
                          ? 'border-l-2 border-transparent hover:bg-white/[0.04]'
                          : 'border-l-2 border-transparent hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarBadge
                        name={c.title}
                        avatar={c.avatar || c.avatarUrl}
                        isGroup={c.type === 'group'}
                        isOnline={isOnline}
                        size={38}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold truncate">{c.title}</span>
                          {rMeta && (
                            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${rMeta.cls}`}>
                              {rMeta.label}
                            </span>
                          )}
                        </div>
                        <div className={`text-[11.5px] truncate mt-0.5 ${muted}`}>
                          {c.type !== 'group' && isOnline ? 'Onlayn' : c.subtitle || 'Yozishish uchun bosing'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => togglePin(c.chatKey, e)}
                      aria-label={isPinned ? 'Qadashni olib tashlash' : 'Yuqoriga qadash'}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                        isPinned ? 'text-[#2563EB] bg-[#2563EB]/12' : `${muted} hover:text-[#2563EB]`
                      }`}
                    >
                      <Pin size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Active Thread */}
        <section
          className={`md:col-span-8 lg:col-span-8 flex flex-col min-h-0 ${
            selectedChat ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className={`w-12 h-12 rounded-xl border flex items-center justify-center mb-3 ${borderCls}`}>
                <MessageCircle size={22} className={muted} />
              </div>
              <div className="text-sm font-semibold">Suhbatni tanlang</div>
              <p className={`text-xs mt-1 max-w-xs ${muted}`}>
                Ustoz, Support, Qabulxona yoki guruhingizga to&apos;g&apos;ridan-to&apos;g&apos;ri xabar yozish uchun chap ro&apos;yxatdan tanlang.
              </p>
            </div>
          ) : (
            <>
              <div className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${borderCls}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedChat(null)}
                    className={`md:hidden w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${borderCls}`}
                    aria-label="Orqaga"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <AvatarBadge
                    name={selectedChat.title}
                    avatar={selectedChat.avatar || selectedChat.avatarUrl}
                    isGroup={selectedChat.type === 'group'}
                    isOnline={selectedOnline}
                    size={36}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold truncate">{selectedChat.title}</span>
                      {selectedRole && (
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${selectedRole.cls}`}>
                          {selectedRole.label}
                        </span>
                      )}
                    </div>
                    <div className={`text-[11.5px] truncate ${selectedOnline ? 'text-[#27a644] font-medium' : muted}`}>
                      {selectedChat.type !== 'group' && selectedOnline
                        ? 'Onlayn'
                        : selectedChat.subtitle || "To'g'ridan-to'g'ri aloqa"}
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={`flex-1 overflow-y-auto p-4 space-y-2.5 ${
                  isDark ? 'bg-[#090D16]' : 'bg-[#F4F6FA]'
                }`}
              >
                {loadingMessages ? (
                  <div className={`py-10 text-center text-xs flex items-center justify-center gap-2 ${muted}`}>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Xabarlar yuklanmoqda...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className={`py-12 text-center text-xs ${muted}`}>
                    Hali xabarlar yo&apos;q. Birinchi xabarni yozib suhbatni boshlang.
                  </div>
                ) : (
                  messages.map((m, idx) => {
                    const isMine = Boolean(m.mine || m.me || (user?.uuid && m.senderId === user.uuid));
                    const body = m.text || m.content || m.messageText || '';
                    const timeStr = formatMsgTime(m.createdAt, m.time);
                    const isRead = m.status === 'read';
                    const isFailed = m.status === 'failed';
                    return (
                      <div
                        key={m.id || idx}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        {!isMine && selectedChat.type === 'group' && (m.senderName || m.sender) && (
                          <span className={`text-[11px] font-medium mb-0.5 px-1 ${muted}`}>
                            {m.senderName || m.sender}
                          </span>
                        )}
                        <div
                          className={`max-w-[82%] rounded-xl px-3.5 py-2 text-[13.5px] leading-relaxed border ${
                            isMine
                              ? isFailed
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-[#2563EB] border-[#1D4ED8] text-white'
                              : isDark
                                ? 'bg-[#131826] border-[#23252A] text-[#F7F8F8]'
                                : 'bg-white border-slate-200 text-slate-900'
                          }`}
                        >
                          <div className="whitespace-pre-wrap break-words">{body}</div>
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                              isMine ? 'text-blue-100/90' : muted
                            }`}
                          >
                            <span>{timeStr}</span>
                            {isMine && (
                              isFailed ? (
                                <span className="font-semibold">Xato</span>
                              ) : isRead ? (
                                <CheckCheck size={12} />
                              ) : (
                                <Check size={12} />
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              <form
                onSubmit={handleSend}
                className={`p-3 border-t flex items-center gap-2 ${borderCls}`}
              >
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Xabar yozing..."
                  className={`flex-1 h-10 px-3.5 rounded-lg border text-sm outline-none transition-colors ${
                    isDark
                      ? 'bg-[#141516] border-[#23252A] text-[#F7F8F8] placeholder:text-[#8A8F98] focus:border-[#2563EB]'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500 focus:border-[#2563EB]'
                  }`}
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  aria-label="Yuborish"
                  className="h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span className="hidden sm:inline">Yuborish</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
