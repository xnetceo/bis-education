import React, { useState } from "react";
import { Bell, BellOff, Settings, MoreVertical, Paperclip, Send, Clock, CheckSquare, Eraser, Trash2, Reply, Edit3, Copy, X } from "lucide-react";

export default function ChatArea({
  activeChat,
  messages,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onClearHistory,
  onOpenProfile,
  onOpenSettings,
  isDark
}) {
  const [text, setText] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [dotsOpen, setDotsOpen] = useState(false);
  const [autoDelVal, setAutoDelVal] = useState("O'chirilgan");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [editingIdx, setEditingIdx] = useState(null);
  const [replyTo, setReplyTo] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (editingIdx !== null) {
      onEditMessage?.(editingIdx, text.trim());
      setEditingIdx(null);
    } else {
      onSendMessage(text.trim(), replyTo);
      setReplyTo(null);
    }
    setText("");
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full relative" onClick={() => { setDotsOpen(false); setCtxMenu(null); }}>
      {/* YUQORI CHAT SARLAVHASI (1-RASM: O'RTADA SUZIB TURUVCHI YUMALOQ KAPSULA, TAGIDAN XABARLAR KO'RINADI) */}
      <div
        className={`absolute top-2 left-1/2 -translate-x-1/2 w-[min(680px,calc(100%-28px))] z-30 px-3 py-1.5 rounded-full border shadow-lg backdrop-blur-md flex items-center justify-between gap-3 ${
          isDark ? "bg-[#212121]/85 border-white/10 text-slate-100" : "bg-white/85 border-slate-200 text-slate-900"
        }`}
      >
        <div onClick={onOpenProfile} className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
          <div className="relative w-9 h-9 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0 overflow-hidden">
            {activeChat?.avatar ? <img src={activeChat.avatar} alt={activeChat.name} className="w-full h-full object-cover" /> : <span>BIS</span>}
          </div>
          <div className="min-w-0 flex-1">
            <strong className="text-[14px] font-extrabold block truncate">{activeChat?.name}</strong>
            <span className="text-[11.5px] text-emerald-500 font-bold">{activeChat?.subtitle}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setDotsOpen((o) => !o); }}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-400/15 hover:text-slate-100"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {dotsOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              onMouseLeave={() => setDotsOpen(false)}
              className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-[#1B202E] text-slate-100 border border-slate-700 shadow-2xl p-1.5 z-50"
            >
              <button
                type="button"
                onClick={() => { setIsMuted((m) => !m); setDotsOpen(false); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold hover:bg-indigo-600/20"
              >
                {isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                <span>{isMuted ? "Ovozni yoqish" : "Ovozni o'chirish"}</span>
              </button>
              <div className="relative group/autodel">
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold hover:bg-indigo-600/20"
                >
                  <span className="flex items-center gap-2.5">
                    <Clock className="w-4 h-4" />
                    <span>Avto-o'chirish</span>
                  </span>
                  <span className="text-indigo-300 font-bold">{autoDelVal} ›</span>
                </button>
                <div className="hidden group-hover/autodel:block absolute right-full top-0 mr-1.5 w-44 rounded-2xl bg-[#1B202E] text-slate-100 border border-slate-700 shadow-2xl p-1.5 z-50">
                  {["O'chirilgan", "1 kun", "1 hafta", "1 oy"].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => { setAutoDelVal(opt); setDotsOpen(false); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold hover:bg-indigo-600/20"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>
              <button type="button" onClick={() => { setSelectMode((s) => !s); setDotsOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 mt-1 rounded-xl text-xs font-semibold hover:bg-indigo-600/20">
                <CheckSquare className="w-4 h-4" /> <span>Xabarlarni tanlash</span>
              </button>
              <button type="button" onClick={() => { onClearHistory?.(); setDotsOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold hover:bg-indigo-600/20">
                <Eraser className="w-4 h-4" /> <span>Tarixni tozalash</span>
              </button>
              <button type="button" onClick={() => { onClearHistory?.(); setDotsOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/20">
                <Trash2 className="w-4 h-4" /> <span>Chatni o'chirish</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* O'RTA YOZISHMALAR OYNASI ("QIMMAT AKADEMIK" DOT-GRID CANVAS) */}
      <div
        className={`flex-1 p-5 overflow-y-auto flex flex-col gap-3.5 ${
          isDark ? "bg-[#131722]" : "bg-[#F1F5F9]"
        }`}
        style={{
          backgroundImage: isDark
            ? "radial-gradient(rgba(148,163,184,0.14) 1px, transparent 1px)"
            : "radial-gradient(#CBD5E1 1.15px, transparent 1.15px)",
          backgroundSize: "18px 18px"
        }}
      >
        {messages.map((m, idx) => (
          <div
            key={idx}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setCtxMenu({ idx, x: e.clientX, y: e.clientY });
            }}
            className={`flex items-end gap-2.5 max-w-[82%] md:max-w-[74%] ${
              m.mine ? "self-end flex-row-reverse" : "self-start"
            }`}
          >
            {selectMode && (
              <input
                type="checkbox"
                checked={selectedIds.includes(idx)}
                onChange={(e) =>
                  setSelectedIds((prev) =>
                    e.target.checked ? [...prev, idx] : prev.filter((i) => i !== idx)
                  )
                }
                className="w-4 h-4 accent-indigo-500 cursor-pointer shrink-0"
              />
            )}
            <img
              src={m.avatar}
              alt={m.sender}
              className="w-8 h-8 rounded-full object-cover shrink-0 shadow"
            />
            <div
              className={`px-4 py-3 shadow-sm cursor-context-menu ${
                m.mine
                  ? "bg-gradient-to-br from-[#4338CA] to-[#3730A3] text-white rounded-[18px_18px_4px_18px]"
                  : isDark
                  ? "bg-[#202738] border border-slate-700 text-slate-100 rounded-[18px_18px_18px_4px]"
                  : "bg-white border border-slate-200 text-slate-900 rounded-[18px_18px_18px_4px]"
              }`}
            >
              {m.replyTo && (
                <div className="mb-1.5 pl-2.5 border-l-2 border-indigo-400/80 text-xs opacity-80 truncate">
                  <strong>{m.replyTo.sender}:</strong> {m.replyTo.text}
                </div>
              )}
              <div className="flex items-center justify-between gap-4 mb-1">
                <strong className={`text-xs font-extrabold ${m.mine ? "text-indigo-100" : "text-indigo-700"}`}>
                  {m.sender}
                </strong>
                <span className={`text-[10.5px] font-bold ${m.mine ? "text-indigo-200" : "text-slate-400"}`}>
                  {m.edited ? "tahrirlandi • " : ""}
                  {m.time}
                </span>
              </div>
              <div className="text-[13.5px] leading-relaxed">{m.text}</div>
            </div>
          </div>
        ))}
      </div>

      {/* 3-TALAB: TELEGRAM KONTEKST MENYUSI (REPLY, EDIT, COPY, DELETE) */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-xl bg-[#181D2B] text-slate-100 border border-slate-700 shadow-2xl p-1.5"
        >
          <button type="button" onClick={() => { setReplyTo(messages[ctxMenu.idx]); setCtxMenu(null); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-600/20">
            <Reply className="w-3.5 h-3.5" /> <span>Reply (Javob yozish)</span>
          </button>
          <button type="button" onClick={() => { setEditingIdx(ctxMenu.idx); setText(messages[ctxMenu.idx]?.text || ""); setCtxMenu(null); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-600/20">
            <Edit3 className="w-3.5 h-3.5" /> <span>Edit (Tahrirlash)</span>
          </button>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(messages[ctxMenu.idx]?.text || ""); setCtxMenu(null); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-600/20">
            <Copy className="w-3.5 h-3.5" /> <span>Copy (Nusxalash)</span>
          </button>
          <button type="button" onClick={() => { onDeleteMessage?.(ctxMenu.idx); setCtxMenu(null); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-400 hover:bg-rose-500/20">
            <Trash2 className="w-3.5 h-3.5" /> <span>Delete (O'chirish)</span>
          </button>
        </div>
      )}

      {(editingIdx !== null || replyTo) && (
        <div className="flex items-center justify-between px-4 py-2 bg-indigo-950 text-indigo-100 border-t border-indigo-500/30 text-xs">
          <div className="truncate pr-3">
            <strong className="text-indigo-400 block font-extrabold">
              {editingIdx !== null ? "Xabarni tahrirlash (Edit)" : `Javob yozish: ${replyTo?.sender}`}
            </strong>
            <span className="opacity-80 truncate block">
              {editingIdx !== null ? messages[editingIdx]?.text : replyTo?.text}
            </span>
          </div>
          <button type="button" onClick={() => { setEditingIdx(null); setReplyTo(null); setText(""); }} className="w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* XABAR YOZISH PANELI (O'RTADA SUZIB TURUVCHI VA PASTGA BINO BO'LIB KENGAYADIGAN) */}
      <form
        onSubmit={handleSubmit}
        className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 w-[min(680px,calc(100%-28px))] z-30 px-2.5 py-1.5 rounded-3xl border shadow-xl backdrop-blur-md flex items-end gap-2 ${
          isDark ? "bg-[#212121]/85 border-white/10" : "bg-white/85 border-slate-200"
        }`}
      >
        <button
          type="button"
          className="w-8 h-8 rounded-full bg-indigo-600/15 text-indigo-400 flex items-center justify-center shrink-0"
        >
          <Paperclip className="w-4 h-4" />
        </button>
        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          placeholder="Xabar yozing..."
          className="flex-1 px-2 py-1.5 bg-transparent text-sm outline-none resize-none max-h-28 overflow-y-auto break-words"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-br from-[#6366F1] to-[#4F46E5] text-white font-bold text-xs shadow-md shrink-0"
        >
          <span>Yuborish</span>
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
