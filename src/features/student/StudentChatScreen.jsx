import React, { useEffect, useState, useRef, useCallback } from 'react';
import { MessageCircle, Send, Users, User, ArrowLeft, Loader2 } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { socketService } from '../../services/socket';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';

export default function StudentChatScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();

  const [chats, setChats] = useState([]);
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
        const list = Array.isArray(res.items) ? res.items : [];
        setChats(list);
        if (list.length > 0 && window.innerWidth >= 768) {
          setSelectedChat(list[0]);
        }
      })
      .finally(() => {
        if (alive) setLoadingChats(false);
      });
    return () => {
      alive = false;
    };
  }, []);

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
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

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
    const optimistic = {
      id: `tmp_${Date.now()}`,
      text: clean,
      content: clean,
      mine: true,
      senderName: user?.name || 'Men',
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      await studentApi.sendChatMessage(selectedChat.chatKey, clean);
    } catch {
      // keep optimistic message visible and refresh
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
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Muloqot</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Guruh chati, asosiy ustoz, Support ustoz va Reception bilan aloqa
        </p>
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
          ) : chats.length === 0 ? (
            <div className={`p-6 text-center text-xs ${muted}`}>Suhbatlar hali mavjud emas.</div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {chats.map((c) => {
                const active = selectedChat?.chatKey === c.chatKey;
                return (
                  <button
                    key={c.chatKey}
                    type="button"
                    onClick={() => setSelectedChat(c)}
                    className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors ${
                      active
                        ? isDark
                          ? 'bg-blue-600/18'
                          : 'bg-blue-50'
                        : isDark
                          ? 'hover:bg-white/[0.04]'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-blue-500/12 text-blue-500 flex items-center justify-center shrink-0">
                      {c.type === 'group' ? <Users size={17} /> : <User size={17} />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{c.title}</div>
                      <div className={`text-xs truncate ${muted}`}>{c.subtitle}</div>
                    </div>
                  </button>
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
