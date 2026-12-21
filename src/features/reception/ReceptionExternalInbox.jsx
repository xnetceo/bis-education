import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Send,
  Loader2,
  MessageSquare,
  Instagram,
  Phone,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  Plus,
  Search,
  Link2,
  X,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

function fmtTime(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MSG_TYPE_LABELS = {
  payment_reminder: "To'lov eslatmasi",
  reminder_reply: "To'lov javobi",
  schedule_change: "Vaqt/guruh so'rovi",
  support: 'Support',
  reception_reply: 'Reception javobi',
  general: 'Xabar',
};

export default function ReceptionExternalInbox({ mode = 'parent_tg' }) {
  const isIg = mode === 'instagram_dm';
  const { toast } = useToast();
  const navigate = useNavigate();

  // Direct Parent Picker Modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [directory, setDirectory] = useState([]);
  const [botSessions, setBotSessions] = useState([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [dirSearch, setDirSearch] = useState('');
  const [dirFilter, setDirFilter] = useState('all'); // 'all' | 'linked' | 'unlinked'
  const [pickedStu, setPickedStu] = useState(null);
  const [directText, setDirectText] = useState('');
  const [sendingDirect, setSendingDirect] = useState(false);
  const [linkChatId, setLinkChatId] = useState('');
  const [linking, setLinking] = useState(false);

  // Instagram Direct compose modal state
  const [igComposeOpen, setIgComposeOpen] = useState(false);
  const [igForm, setIgForm] = useState({ recipientId: '', username: '', recipientName: '', text: '' });
  const [sendingIgDirect, setSendingIgDirect] = useState(false);

  const handleSendIgDirect = async (e) => {
    e.preventDefault();
    if (!igForm.recipientId.trim() || !igForm.text.trim()) {
      toast.error("Instagram ID (IGSID) va xabar matnini kiriting.");
      return;
    }
    setSendingIgDirect(true);
    try {
      const res = await receptionApi.sendInstagramDirect({
        recipientId: igForm.recipientId.trim(),
        username: igForm.username.trim(),
        recipientName: igForm.recipientName.trim(),
        text: igForm.text.trim(),
      });
      toast.success(res?.message || 'Instagram Direct xabar yuborildi!', { force: true });
      setIgComposeOpen(false);
      setIgForm({ recipientId: '', username: '', recipientName: '', text: '' });
      await loadThreads();
      if (res?.threadId) setSelectedId(res.threadId);
    } catch (err) {
      toast.error(err?.message || "Instagram xabar yuborib bo'lmadi.");
    } finally {
      setSendingIgDirect(false);
    }
  };

  const openDirectPicker = async () => {
    setPickerOpen(true);
    setPickedStu(null);
    setDirectText('');
    setDirSearch('');
    setLinkChatId('');
    setLoadingDir(true);
    try {
      const res = await receptionApi.getParentTelegramDirectory();
      setDirectory(Array.isArray(res?.items) ? res.items : []);
      setBotSessions(Array.isArray(res?.availableBotSessions) ? res.availableBotSessions : []);
    } catch (err) {
      toast.error(err?.message || "Ota-onalar ro'yxatini yuklab bo'lmadi.");
    } finally {
      setLoadingDir(false);
    }
  };

  const handleLinkSession = async () => {
    if (!pickedStu || !linkChatId) return;
    setLinking(true);
    try {
      await receptionApi.linkParentTelegramSession({ studentId: pickedStu.studentId, chatId: linkChatId });
      toast.success("Ota-ona Telegram botga bog'landi!", { force: true });
      setDirectory((prev) => prev.map((d) => (d.studentId === pickedStu.studentId ? { ...d, chatId: linkChatId, isLinked: true } : d)));
      setPickedStu((p) => (p ? { ...p, chatId: linkChatId, isLinked: true } : p));
    } catch (err) {
      toast.error(err?.message || "Bog'lashda xatolik.");
    } finally {
      setLinking(false);
    }
  };

  const handleSendDirectToParent = async (e) => {
    e.preventDefault();
    if (!pickedStu || !directText.trim()) return;
    setSendingDirect(true);
    try {
      const res = await receptionApi.sendParentTelegramToStudent({
        studentId: pickedStu.studentId,
        text: directText.trim(),
      });
      toast.success(res?.message || "Ota-onaga xabar yuborildi!", { force: true });
      setPickerOpen(false);
      await loadThreads();
      if (res?.chatId) setSelectedId(res.chatId);
    } catch (err) {
      toast.error(err?.message || "Xabar yuborib bo'lmadi.");
    } finally {
      setSendingDirect(false);
    }
  };

  const [threads, setThreads] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [metaConnected, setMetaConnected] = useState(true);
  const [setupHint, setSetupHint] = useState('');
  const endRef = useRef(null);

  const loadThreads = useCallback(async () => {
    setLoadingThreads(true);
    try {
      if (isIg) {
        const res = await receptionApi.getInstagramThreads();
        setMetaConnected(res?.connected !== false);
        setSetupHint(res?.setupHint || '');
        const list = Array.isArray(res?.threads) ? res.threads : [];
        setThreads(list);
        setSelectedId((prev) => (prev && list.some((t) => t.threadId === prev) ? prev : list[0]?.threadId || ''));
      } else {
        const res = await receptionApi.getParentTelegramThreads();
        const list = Array.isArray(res?.threads) ? res.threads : [];
        setThreads(list);
        setSelectedId((prev) => (prev && list.some((t) => t.chatId === prev) ? prev : list[0]?.chatId || ''));
      }
    } catch (err) {
      toast.error(err?.message || "Xabarlarni yuklab bo'lmadi.");
    } finally {
      setLoadingThreads(false);
    }
  }, [isIg, toast]);

  useEffect(() => {
    setSelectedId('');
    setMessages([]);
    loadThreads();
  }, [loadThreads]);

  const loadMessages = useCallback(
    async (id) => {
      if (!id) {
        setMessages([]);
        return;
      }
      setLoadingMsgs(true);
      try {
        const res = isIg
          ? await receptionApi.getInstagramThreadMessages(id)
          : await receptionApi.getParentTelegramMessages(id);
        setMessages(Array.isArray(res?.items) ? res.items : []);
        if (!isIg) {
          setThreads((prev) => prev.map((t) => (t.chatId === id ? { ...t, unreadCount: 0 } : t)));
        }
      } catch (err) {
        toast.error(err?.message || "Yozishmani yuklab bo'lmadi.");
      } finally {
        setLoadingMsgs(false);
      }
    },
    [isIg, toast]
  );

  useEffect(() => {
    loadMessages(selectedId);
  }, [selectedId, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const selectedThread = threads.find((t) => (isIg ? t.threadId : t.chatId) === selectedId) || null;

  const handleSend = async (e) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean || !selectedId) return;
    setSending(true);
    try {
      const res = isIg
        ? await receptionApi.replyInstagramThread(selectedId, clean)
        : await receptionApi.replyParentTelegramThread(selectedId, clean);
      if (res?.message) {
        setMessages((prev) => [...prev, res.message]);
      } else {
        await loadMessages(selectedId);
      }
      setReplyText('');
      toast.success(isIg ? 'Instagram Direct ga yuborildi!' : 'Ota-onaning Telegramiga yuborildi!', { force: true });
      loadThreads();
    } catch (err) {
      toast.error(err?.message || 'Javob yuborilmadi.');
    } finally {
      setSending(false);
    }
  };

  const panelStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3 p-3 sm:p-4" data-testid={`external-inbox-${mode}`}>
      {isIg && !metaConnected && (
        <div
          className="rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--warning, #F59E0B)' }} />
            <span>
              {setupHint ||
                "Instagram Messaging API ulanmagan. Haqiqiy Direct xabarlarini qabul qilish va javob yozish uchun Kanallar bo'limida Meta Page Access Token va Webhook ulang."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reception/channels')}
            className="h-8 px-3 rounded-lg text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)', color: '#FFFFFF' }}
          >
            <span>Kanallarni ochish</span>
            <ExternalLink size={12} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-[460px]">
        {/* Thread List */}
        <aside className="lg:col-span-4 rounded-2xl flex flex-col min-h-0 overflow-hidden" style={panelStyle}>
          <div
            className="px-4 py-3 flex items-center justify-between shrink-0"
            style={{ borderBottom: '1px solid var(--border-primary)' }}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              {isIg ? <Instagram size={16} /> : <MessageSquare size={16} style={{ color: 'var(--accent-primary)' }} />}
              <span>{isIg ? 'Instagram Direct' : 'Ota-ona (Telegram bot)'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => (isIg ? setIgComposeOpen(true) : openDirectPicker())}
                className="h-8 px-2.5 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                style={{ background: 'var(--accent-primary)' }}
                title={isIg ? 'Instagram Direct xabar yozish' : 'Istalgan ota-onaga yozish'}
              >
                <Plus size={13} />
                <span>Yozish</span>
              </button>
              <button
                type="button"
                onClick={loadThreads}
                className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                title="Yangilash"
                aria-label="Yangilash"
              >
                <RefreshCw size={13} className={loadingThreads ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-primary)' }}>
            {loadingThreads && threads.length === 0 ? (
              <div className="p-8 text-center text-xs flex items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <Loader2 size={15} className="animate-spin" />
                <span>Yuklanmoqda...</span>
              </div>
            ) : threads.length === 0 ? (
              <div className="p-8 text-center text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {isIg
                  ? "Hozircha Instagram Direct xabarlari yo'q. Meta Webhook ulangach yangi xabarlar shu yerda ko'rinadi."
                  : "Hozircha ota-onalardan Telegram bot xabarlari yo'q. Ota-ona botga yozsa yoki to'lov eslatmasiga javob bersa shu yerda chiqadi."}
              </div>
            ) : (
              threads.map((t) => {
                const tid = isIg ? t.threadId : t.chatId;
                const active = tid === selectedId;
                return (
                  <button
                    key={tid}
                    type="button"
                    onClick={() => setSelectedId(tid)}
                    className="w-full text-left px-4 py-3 transition-colors cursor-pointer"
                    style={{
                      background: active ? 'var(--bg-secondary)' : 'transparent',
                      borderLeft: active ? '3px solid var(--accent-primary)' : '3px solid transparent',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">
                        {isIg ? t.senderName : `${t.parentName}${t.studentName ? ` · ${t.studentName}` : ''}`}
                      </span>
                      <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {fmtTime(t.lastAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.lastDirection === 'outbound' ? 'Siz: ' : ''}
                        {t.lastMessage || '—'}
                      </span>
                      {!isIg && t.unreadCount > 0 && (
                        <span
                          className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold text-white shrink-0 tabular-nums"
                          style={{ background: 'var(--accent-primary)' }}
                        >
                          {t.unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Conversation */}
        <section className="lg:col-span-8 rounded-2xl flex flex-col min-h-0 overflow-hidden" style={panelStyle}>
          {!selectedThread ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Yozishmani ko&apos;rish va javob yozish uchun chap tomondan suhbatni tanlang.
            </div>
          ) : (
            <>
              <div
                className="px-4 py-3 flex items-center justify-between gap-2 shrink-0"
                style={{ borderBottom: '1px solid var(--border-primary)' }}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">
                    {isIg
                      ? selectedThread.senderName
                      : `${selectedThread.parentName}${selectedThread.studentName ? ` (${selectedThread.studentName})` : ''}`}
                  </div>
                  <div className="text-[11px] flex flex-wrap items-center gap-2 mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {isIg ? (
                      <span>{selectedThread.senderUsername ? `@${selectedThread.senderUsername}` : `ID: ${selectedThread.threadId}`}</span>
                    ) : (
                      <>
                        {selectedThread.groupCode && <span>Guruh: {selectedThread.groupCode}</span>}
                        {selectedThread.parentPhone && (
                          <a href={`tel:${selectedThread.parentPhone}`} className="inline-flex items-center gap-1 underline">
                            <Phone size={11} /> {selectedThread.parentPhone}
                          </a>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-[260px]" style={{ background: 'var(--bg-body)' }}>
                {loadingMsgs ? (
                  <div className="text-xs text-center py-6 flex items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                    <Loader2 size={14} className="animate-spin" /> Yuklanmoqda...
                  </div>
                ) : (
                  messages.map((m) => {
                    const out = String(m.direction) === 'outbound';
                    const typeLbl = !isIg && m.message_type ? MSG_TYPE_LABELS[m.message_type] || '' : '';
                    return (
                      <div key={m.id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className="max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                          style={{
                            background: out ? 'var(--accent-primary)' : 'var(--bg-card)',
                            color: out ? '#FFFFFF' : 'var(--text-primary)',
                            border: out ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                          }}
                        >
                          {typeLbl && (
                            <div className="text-[10px] font-semibold mb-1 opacity-80">{typeLbl}</div>
                          )}
                          <div className="whitespace-pre-wrap break-words">{m.message_text}</div>
                          <div className="text-[10px] mt-1 opacity-75 text-right tabular-nums">
                            {fmtTime(m.created_at)}
                            {out && m.delivery_status ? ` · ${m.delivery_status === 'sent' ? 'Yuborildi' : m.delivery_status}` : ''}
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
                className="p-3 flex items-center gap-2 shrink-0"
                style={{ borderTop: '1px solid var(--border-primary)', background: 'var(--bg-card)' }}
              >
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={isIg ? 'Instagram Direct ga javob yozing...' : "Ota-onaning Telegramiga javob yozing..."}
                  className="flex-1 h-10 px-3.5 rounded-xl text-xs outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim() || (isIg && !metaConnected)}
                  className="h-10 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>Yuborish</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Direct Parent Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/55 flex items-center justify-center p-4"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl p-5 space-y-4 max-h-[88vh] flex flex-col"
            style={panelStyle}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Ota-onani tanlab yozish (Telegram bot)</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Istalgan o&apos;quvchining ota-onasini tanlang va to&apos;g&apos;ridan-to&apos;g&apos;ri xabar yuboring.
                </p>
              </div>
              <button type="button" onClick={() => setPickerOpen(false)} className="cursor-pointer"><X size={16} /></button>
            </div>

            {!pickedStu ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {[
                    { id: 'all', label: 'Barchasi', count: directory.length },
                    { id: 'linked', label: 'Ulangan', count: directory.filter((d) => d.isLinked).length },
                    { id: 'unlinked', label: 'Ulanmagan', count: directory.filter((d) => !d.isLinked).length },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDirFilter(f.id)}
                      className="h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{
                        background: dirFilter === f.id ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                        color: dirFilter === f.id ? '#FFFFFF' : 'var(--text-secondary)',
                        border: '1px solid var(--border-primary)',
                      }}
                    >
                      <span>{f.label}</span>
                      <span className="tabular-nums opacity-85">({f.count})</span>
                    </button>
                  ))}
                </div>
                <div className="relative shrink-0">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
                  <input
                    type="text"
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                    placeholder="O'quvchi, ota-ona, telefon yoki guruh..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg text-xs"
                    style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                  />
                </div>
                <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[200px]">
                  {loadingDir ? (
                    <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>
                  ) : (
                    directory
                      .filter((d) => {
                        if (dirFilter === 'linked' && !d.isLinked) return false;
                        if (dirFilter === 'unlinked' && d.isLinked) return false;
                        const q = dirSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [d.studentName, d.parentName, d.parentPhone, d.groupCode, d.displayCode].join(' ').toLowerCase().includes(q);
                      })
                      .map((d) => (
                        <button
                          key={d.studentId}
                          type="button"
                          onClick={() => { setPickedStu(d); setLinkChatId(botSessions[0]?.chatId || ''); }}
                          className="w-full text-left p-3 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {d.studentName} {d.groupCode ? `· ${d.groupCode}` : ''}
                            </div>
                            <div className="text-[11px] truncate tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              {d.parentName} {d.parentPhone ? `· ${d.parentPhone}` : ''}
                            </div>
                          </div>
                          <span
                            className="shrink-0 px-2 py-0.5 rounded text-[10.5px] font-semibold"
                            style={{
                              background: d.isLinked ? 'rgba(39,166,68,0.14)' : 'rgba(245,158,11,0.14)',
                              color: d.isLinked ? '#27a644' : '#B45309',
                            }}
                          >
                            {d.isLinked ? 'Bot ulangan' : 'Ulanmagan'}
                          </span>
                        </button>
                      ))
                  )}
                </div>
              </>
            ) : (
              <form onSubmit={handleSendDirectToParent} className="space-y-3 text-xs">
                <div className="p-3 rounded-xl flex items-center justify-between gap-2" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}>
                  <div>
                    <div className="font-semibold">{pickedStu.studentName} ({pickedStu.parentName})</div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{pickedStu.parentPhone || 'Telefon kiritilmagan'}</div>
                  </div>
                  <button type="button" onClick={() => setPickedStu(null)} className="text-[11px] font-medium cursor-pointer" style={{ color: 'var(--accent-primary)' }}>
                    Almashtirish
                  </button>
                </div>

                {!pickedStu.isLinked && (
                  <div className="p-3 rounded-xl space-y-2" style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)' }}>
                    <div className="font-semibold" style={{ color: '#B45309' }}>Bu ota-ona hali Telegram botga ulanmagan</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Ota-ona botda <strong>/start</strong> bosishi kerak. Agar allaqachon yozgan bo&apos;lsa, quyidan bog&apos;lang:
                    </div>
                    {botSessions.length > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Select
                            value={linkChatId}
                            onChange={setLinkChatId}
                            options={botSessions.map((bs) => ({
                              value: bs.chatId,
                              label: `${bs.parentName} (${bs.phone || bs.chatId})`,
                            }))}
                            placeholder="Bot chatni tanlang..."
                            fullWidth
                          />
                        </div>
                        <button
                          type="button"
                          disabled={linking || !linkChatId}
                          onClick={handleLinkSession}
                          className="h-9 px-3 rounded-lg text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          style={{ background: 'var(--accent-primary)' }}
                        >
                          <Link2 size={13} />
                          <span>Bog&apos;lash</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <textarea
                  rows={4}
                  required
                  value={directText}
                  onChange={(e) => setDirectText(e.target.value)}
                  placeholder="Ota-onaga yuboriladigan xabar matnini yozing..."
                  className="w-full p-3 rounded-xl text-xs resize-none"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />

                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setPickerOpen(false)} className="h-9 px-3.5 rounded-lg font-medium cursor-pointer" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}>
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={sendingDirect || !pickedStu.isLinked || !directText.trim()}
                    className="h-9 px-4 rounded-lg text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {sendingDirect ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                    <span>Yuborish</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      {/* Instagram Direct Compose Modal */}
      {igComposeOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/55 flex items-center justify-center p-4"
          onClick={() => setIgComposeOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 space-y-4"
            style={panelStyle}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Instagram Direct ga yozish</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Meta API orqali foydalanuvchining Direct&apos;iga to&apos;g&apos;ridan-to&apos;g&apos;ri xabar yuboring.
                </p>
              </div>
              <button type="button" onClick={() => setIgComposeOpen(false)} className="cursor-pointer"><X size={16} /></button>
            </div>

            {!metaConnected && (
              <div
                className="rounded-xl p-3 space-y-2 text-xs"
                style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)' }}
              >
                <div className="font-semibold" style={{ color: '#B45309' }}>Instagram API hali ulanmagan</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Haqiqiy Direct xabar yuborish uchun Kanallar bo&apos;limida <strong>Meta Page Access Token</strong> va <strong>IG Business Account ID</strong> ni saqlang.
                </div>
                <button
                  type="button"
                  onClick={() => { setIgComposeOpen(false); navigate('/reception/channels'); }}
                  className="h-8 px-3 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  <span>Kanallarni ochish</span>
                  <ExternalLink size={12} />
                </button>
              </div>
            )}

            <form onSubmit={handleSendIgDirect} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Qabul qiluvchi ID (IGSID) *
                </label>
                <input
                  type="text"
                  required
                  value={igForm.recipientId}
                  onChange={(e) => setIgForm((p) => ({ ...p, recipientId: e.target.value }))}
                  placeholder="Masalan: 17841405309211844"
                  className="w-full h-9 px-3 rounded-lg font-mono"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Username (ixtiyoriy)</label>
                  <input
                    type="text"
                    value={igForm.username}
                    onChange={(e) => setIgForm((p) => ({ ...p, username: e.target.value }))}
                    placeholder="@username"
                    className="w-full h-9 px-3 rounded-lg"
                    style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Ismi (ixtiyoriy)</label>
                  <input
                    type="text"
                    value={igForm.recipientName}
                    onChange={(e) => setIgForm((p) => ({ ...p, recipientName: e.target.value }))}
                    placeholder="Ism"
                    className="w-full h-9 px-3 rounded-lg"
                    style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Xabar matni *</label>
                <textarea
                  rows={4}
                  required
                  value={igForm.text}
                  onChange={(e) => setIgForm((p) => ({ ...p, text: e.target.value }))}
                  placeholder="Salom! Sizni Blue o'quv markaziga taklif qilamiz..."
                  className="w-full p-3 rounded-xl text-xs resize-none"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIgComposeOpen(false)}
                  className="h-9 px-3.5 rounded-lg font-medium cursor-pointer"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={sendingIgDirect || !metaConnected || !igForm.recipientId.trim() || !igForm.text.trim()}
                  className="h-9 px-4 rounded-lg text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {sendingIgDirect ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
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

