import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2, MessageSquare, Send, User } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { socketService } from '../../services/socket';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Real 2-way Direct Chat between Blue Parent App <-> Teacher / Support / Reception.
 * Uses PostgreSQL `direct_conversations` + `direct_messages` and live WS (`parent_chat:message`).
 *
 * @param {{ mode: 'parent' | 'staff' }} props
 */
export default function DirectParentChatPanel({ mode = 'parent' }) {
  const [threads, setThreads] = useState([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [activePeer, setActivePeer] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const endRef = useRef(null);

  const listEndpoint =
    mode === 'parent' ? '/api/chat/parent/contacts' : '/api/chat/staff/parent-threads';

  const loadThreads = useCallback(async (silent = false) => {
    if (!silent) setLoadingThreads(true);
    try {
      const r = await fetch(resolveApiUrl(listEndpoint), { headers: authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Chat ro'yxatini yuklab bo'lmadi.");
      const list = Array.isArray(d.items) ? d.items : [];
      setThreads(list);
      setActivePeer((prev) => {
        if (!prev) return null;
        return list.find((t) => t.userId === prev.userId) || prev;
      });
    } catch (err) {
      if (!silent) setErrorMsg(err?.message || "Xatolik yuz berdi.");
    } finally {
      if (!silent) setLoadingThreads(false);
    }
  }, [listEndpoint]);

  const loadMessages = useCallback(async (peerUserId, silent = false) => {
    if (!peerUserId) return;
    if (!silent) setLoadingMsgs(true);
    try {
      const r = await fetch(
        resolveApiUrl(`/api/chat/direct-pair/${encodeURIComponent(peerUserId)}/messages`),
        { headers: authHeaders() }
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Xabarlarni yuklab bo'lmadi.");
      setMessages(Array.isArray(d.items) ? d.items : []);
      setThreads((prev) =>
        prev.map((t) => (t.userId === peerUserId ? { ...t, unreadCount: 0 } : t))
      );
    } catch (err) {
      if (!silent) setErrorMsg(err?.message || "Xabarlarni yuklab bo'lmadi.");
    } finally {
      if (!silent) setLoadingMsgs(false);
    }
  }, []);

  useEffect(() => {
    loadThreads(false);
  }, [loadThreads]);

  useEffect(() => {
    if (activePeer?.userId) {
      loadMessages(activePeer.userId, false);
    }
  }, [activePeer?.userId, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const unsub = socketService.onPlatformEvent((evt) => {
      if (evt?.type === 'parent_chat:message' || (evt?.type === 'data:changed' && evt?.payload?.action === 'parent_chat_message')) {
        loadThreads(true);
        if (activePeer?.userId) {
          loadMessages(activePeer.userId, true);
        }
      }
    });
    return () => unsub?.();
  }, [activePeer?.userId, loadMessages, loadThreads]);

  const handleSend = async (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || !activePeer?.userId || sending) return;
    setSending(true);
    setErrorMsg('');
    try {
      const r = await fetch(
        resolveApiUrl(`/api/chat/direct-pair/${encodeURIComponent(activePeer.userId)}/messages`),
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ text: clean }),
        }
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Xabarni yuborib bo'lmadi.");
      setText('');
      if (d.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === d.message.id) ? prev : [...prev, d.message]
        );
      }
      loadThreads(true);
    } catch (err) {
      setErrorMsg(err?.message || "Xabarni yuborib bo'lmadi.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="h-full min-h-[480px] rounded-xl overflow-hidden flex border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
      data-testid={`direct-parent-chat-${mode}`}
    >
      {/* Contacts List */}
      <aside
        className={`${
          activePeer ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-80 shrink-0 border-r border-[var(--border-primary)] bg-[var(--bg-card)]`}
      >
        <div className="px-4 py-3 border-b border-[var(--border-primary)]">
          <div className="text-sm font-bold">
            {mode === 'parent' ? 'Ustoz va Qabulxona' : 'Ota-onalar chatlari'}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {mode === 'parent'
              ? "Farzandingiz ustozi, support yoki markaz bilan yozishing"
              : "Blue Parent ilovasidan kelgan to'g'ridan-to'g'ri xabarlar"}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingThreads ? (
            <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
              <Loader2 size={16} className="animate-spin inline mr-1.5" />
              Yuklanmoqda...
            </div>
          ) : threads.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-secondary)] space-y-1">
              <MessageSquare size={22} className="mx-auto opacity-50" />
              <div className="font-semibold text-[var(--text-primary)]">
                {mode === 'parent' ? "Kontaktlar topilmadi" : "Ota-onalar ulangan akkauntlar yo'q"}
              </div>
              <p>
                {mode === 'parent'
                  ? "Farzandingiz guruhga qo'shilgach ustoz va qabulxona shu yerda ko'rinadi."
                  : "Ota-onaga login ochilgandan so'ng u bilan shu yerda yozishishingiz mumkin."}
              </p>
            </div>
          ) : (
            threads.map((t) => {
              const selected = activePeer?.userId === t.userId;
              return (
                <button
                  key={t.userId}
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setActivePeer(t);
                  }}
                  className="w-full text-left px-3.5 py-3 flex items-start gap-3 border-b border-[var(--border-primary)] cursor-pointer transition-colors"
                  style={{
                    background: selected ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <div className="w-9 h-9 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-center shrink-0 text-[var(--text-secondary)]">
                    <User size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold truncate">{t.fullName}</span>
                      {t.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent-primary)] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                          {t.unreadCount}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {t.roleLabel}
                      {t.contextLabel ? ` · ${t.contextLabel}` : ''}
                    </div>
                    {t.lastMessageText && (
                      <div className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
                        {t.lastMessageText}
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Conversation */}
      <section className={`${activePeer ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0 bg-[var(--bg-primary)]`}>
        {!activePeer ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-xs text-[var(--text-secondary)] gap-2">
            <MessageSquare size={28} className="opacity-40" />
            <div className="text-sm font-semibold text-[var(--text-primary)]">Suhbatni tanlang</div>
            <p className="max-w-xs">
              Chap ro&apos;yxatdan suhbatdoshni tanlab, darhol xabar yozishingiz mumkin.
            </p>
          </div>
        ) : (
          <>
            <div className="h-14 px-3.5 border-b border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setActivePeer(null)}
                className="md:hidden h-8 w-8 rounded-lg border border-[var(--border-primary)] inline-flex items-center justify-center cursor-pointer"
                aria-label="Orqaga"
              >
                <ArrowLeft size={15} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold truncate">{activePeer.fullName}</div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                  {activePeer.roleLabel}
                  {activePeer.contextLabel ? ` · ${activePeer.contextLabel}` : ''}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {loadingMsgs ? (
                <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
                  <Loader2 size={16} className="animate-spin inline mr-1.5" />
                  Xabarlar yuklanmoqda...
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
                  Hali xabarlar yo&apos;q. Birinchi bo&apos;lib yozing.
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className="max-w-[80%] sm:max-w-[70%] rounded-xl px-3.5 py-2 text-[13px] border"
                      style={{
                        background: m.isMine ? 'var(--accent-primary)' : 'var(--bg-card)',
                        borderColor: m.isMine ? 'var(--accent-primary)' : 'var(--border-primary)',
                        color: m.isMine ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      <div className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</div>
                      <div
                        className="text-[10px] mt-1 text-right tabular-nums"
                        style={{ opacity: 0.78 }}
                      >
                        {fmtTime(m.createdAt)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            {errorMsg && (
              <div className="px-4 py-1.5 text-xs text-rose-500 bg-[var(--bg-card)] border-t border-[var(--border-primary)]">
                {errorMsg}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Xabar yozing..."
                className="flex-1 h-10 px-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="h-10 px-4 rounded-lg bg-[var(--accent-primary)] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span className="hidden sm:inline">Yuborish</span>
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

