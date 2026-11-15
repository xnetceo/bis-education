import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Eye,
  Forward,
  Image as ImageIcon,
  Mail,
  Pencil,
  Pin,
  Reply,
  Search,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { QUICK_REACTIONS, getInitials } from '../messengerConstants';

function clampMenuPos(x, y, width = 260, height = 360) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  return {
    left: `${Math.max(12, Math.min(x, vw - width - 12))}px`,
    top: `${Math.max(12, Math.min(y, vh - height - 12))}px`,
  };
}

/**
 * Xabar (matn, rasm, video, fayl) ustiga bosganda chiqadigan kontekst menyu
 * Screenshot 6 uslubida:
 * - Javob yozish
 * - Tahrirlash (rasm/fayl tagidagi yozuvni yoki xabar matnini tahrirlaydi; "Bu rasmni tahrirlash" YO'Q)
 * - Qadash
 * - Uzatish
 * - Tanlash
 * - O'chirish
 */
export function MessageContextMenu({
  context,
  isPinned,
  onReact,
  onReply,
  onEdit,
  onPin,
  onForward,
  onSelect,
  onDelete,
}) {
  if (!context) return null;
  const { x, y, idx, msg } = context;
  const posStyle = clampMenuPos(x, y, 270, 340);

  // Tahrirlash: matn, rasm, video va hujjat xabarlarida (tagidagi yozuvni tahrirlash uchun) chiqadi
  const canEditTextOrCaption = Boolean(
    msg && (msg.text || msg.isPhoto || msg.isVideo || msg.isDoc || msg.docName || msg.mine)
  );

  return (
    <div
      id="chatMsgContextMenu"
      className="tg-context-menu-wrap open"
      style={posStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="tg-reaction-quick-bar">
        {QUICK_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="tg-react-quick-btn"
            onClick={() => onReact(idx, emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>

      <div className="tg-context-menu">
        <button type="button" className="chat-dots-item" onClick={() => onReply(idx, msg)}>
          <Reply size={16} />
          <span>Javob yozish</span>
        </button>

        {canEditTextOrCaption && (
          <button type="button" className="chat-dots-item" onClick={() => onEdit(idx, msg)}>
            <Pencil size={16} />
            <span>Tahrirlash</span>
          </button>
        )}

        <button type="button" className="chat-dots-item" onClick={() => onPin(idx, msg)}>
          <Pin size={16} />
          <span>{isPinned ? 'Qadashdan olish' : 'Qadash'}</span>
        </button>

        <button type="button" className="chat-dots-item" onClick={() => onForward(msg)}>
          <Forward size={16} />
          <span>Uzatish</span>
        </button>

        <button type="button" className="chat-dots-item" onClick={() => onSelect(idx)}>
          <CheckCircle2 size={16} />
          <span>Tanlash</span>
        </button>

        <div className="tg-ctx-divider" />

        <button
          type="button"
          className="chat-dots-item danger"
          onClick={() => onDelete(idx)}
        >
          <Trash2 size={16} />
          <span>O&apos;chirish</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Telegram uslubida rasm yoki video yuborishdan oldin ko'rish va izoh qo'shish oynasi
 */
export function MediaUploadPreviewModal({
  pendingMedia,
  onCancel,
  onConfirmSend,
  onReplaceFile,
}) {
  const [caption, setCaption] = useState('');

  useEffect(() => {
    setCaption(pendingMedia?.initialCaption || '');
  }, [pendingMedia]);

  if (!pendingMedia) return null;

  const handleSubmit = (e) => {
    e?.preventDefault();
    onConfirmSend(caption.trim());
  };

  return (
    <div
      id="tgMediaUploadModalBackdrop"
      className="tg-confirm-backdrop"
      onClick={onCancel}
    >
      <form
        onSubmit={handleSubmit}
        className="tg-media-upload-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#8774E1]/20 text-[#8774E1]">
              <ImageIcon size={18} />
            </span>
            <div>
              <div className="text-[15px] font-bold">
                {pendingMedia.isVideo ? 'Video yuborish' : 'Rasm yuborish'}
              </div>
              <div className="text-[11.5px] opacity-65">
                {pendingMedia.name} • {pendingMedia.sizeLabel}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Yopish"
          >
            <X size={18} />
          </button>
        </div>

        <div className="tg-media-upload-preview-box">
          {pendingMedia.isVideo ? (
            <video
              src={pendingMedia.dataUrl}
              controls
              className="max-h-[320px] w-full rounded-xl object-contain"
            />
          ) : (
            <img
              src={pendingMedia.dataUrl}
              alt={pendingMedia.name}
              className="max-h-[320px] w-full rounded-xl object-contain"
            />
          )}
        </div>

        <div className="mt-3">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Rasm tagiga yozuv (izoh) qo'shish..."
            autoFocus
            className="w-full rounded-xl border border-slate-500/30 bg-black/20 px-3.5 py-2.5 text-[13.5px] outline-none focus:border-[#8774E1]"
          />
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          {onReplaceFile ? (
            <button
              type="button"
              onClick={onReplaceFile}
              className="rounded-xl px-3 py-2 text-[12.5px] font-bold text-[#8774E1] hover:bg-[#8774E1]/15"
            >
              Boshqa rasm tanlash
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl px-3.5 py-2 text-[13px] font-bold opacity-80 hover:bg-white/10"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#8774E1] px-4 py-2 text-[13px] font-bold text-white shadow hover:bg-[#7562D5]"
            >
              <Send size={14} />
              <span>Yuborish</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function ChatItemContextMenu({
  context,
  isPinned,
  isMuted,
  unreadCount,
  onOpenProfile,
  onTogglePin,
  onToggleMute,
  onToggleUnread,
  onClearHistory,
  onDeleteChat,
}) {
  if (!context) return null;
  const posStyle = clampMenuPos(context.x, context.y, 230, 290);

  return (
    <div
      id="chatItemContextMenu"
      className="tg-context-menu-wrap open"
      style={posStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="tg-context-menu">
        <button type="button" className="chat-dots-item" onClick={() => onOpenProfile(context.id)}>
          <Eye size={16} />
          <span>Ma&apos;lumotlarni ko&apos;rish</span>
        </button>
        <button type="button" className="chat-dots-item" onClick={() => onTogglePin(context.id)}>
          <Pin size={16} />
          <span>{isPinned ? 'Qadashdan olish' : 'Yuqoriga qadash'}</span>
        </button>
        <button type="button" className="chat-dots-item" onClick={() => onToggleMute(context.id)}>
          {isMuted ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <span>{isMuted ? 'Ovozni yoqish' : "Ovozni o'chirish"}</span>
        </button>
        <button type="button" className="chat-dots-item" onClick={() => onToggleUnread(context.id)}>
          <Mail size={16} />
          <span>{unreadCount > 0 ? "O'qilgan deb belgilash" : "O'qilmagan deb belgilash"}</span>
        </button>
        <div className="tg-ctx-divider" />
        <button type="button" className="chat-dots-item" onClick={() => onClearHistory(context.id)}>
          <Trash2 size={16} />
          <span>Tarixni tozalash</span>
        </button>
        {context.id !== 'saved' && (
          <button
            type="button"
            className="chat-dots-item danger"
            onClick={() => onDeleteChat(context.id, context.folderKey)}
          >
            <Trash2 size={16} />
            <span>Chatni o&apos;chirish</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function ForwardModal({
  open,
  messages,
  targets,
  onClose,
  onConfirmForward,
}) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('all');

  const filteredTargets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return targets.filter((t) => {
      if (t.id === 'saved') return false;
      if (tab === 'groups' && t.category !== 'groups') return false;
      if (tab === 'direct' && t.category === 'groups') return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.sub.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [targets, search, tab]);

  if (!open) return null;

  return (
    <div
      id="tgForwardModalBackdrop"
      className="tg-confirm-backdrop"
      onClick={onClose}
    >
      <div className="tg-forward-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="tg-forward-header">
          <div className="flex items-center gap-2.5">
            <span className="tg-forward-icon-badge">
              <Forward size={18} />
            </span>
            <div>
              <div className="text-[14px] font-bold text-white">Uzatish</div>
              <div className="text-[11.5px] text-slate-400">
                {messages.length} ta xabar tanlandi
              </div>
            </div>
          </div>
          <button
            type="button"
            className="tg-forward-close-btn"
            onClick={onClose}
            aria-label="Yopish"
          >
            <X size={18} />
          </button>
        </div>

        <div className="tg-forward-search-box">
          <Search size={15} className="text-slate-400" />
          <input
            id="forwardSearchInput"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Guruh yoki foydalanuvchi qidirish..."
          />
        </div>

        <button
          type="button"
          className="tg-forward-saved-link"
          onClick={() => onConfirmForward('saved', 'Saqlangan xabarlar')}
        >
          <span className="tg-forward-saved-avatar text-white">
            <Bookmark size={17} />
          </span>
          <div className="min-w-0 flex-1 text-left">
            <div className="text-[13.5px] font-bold text-white">Saqlangan xabarlar</div>
            <div className="text-[11px] text-slate-400">Shaxsiy xotira va saqlangan xabarlar</div>
          </div>
        </button>

        <div id="forwardTabsBar" className="tg-forward-tabs">
          {[
            { id: 'all', label: 'Barchasi' },
            { id: 'groups', label: 'Guruhlar' },
            { id: 'direct', label: 'Shaxsiy' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={`tg-forward-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="tg-forward-list">
          {filteredTargets.map((item) => (
            <button
              key={item.id}
              type="button"
              className="tg-forward-item w-full text-left"
              onClick={() => onConfirmForward(item.id, item.title)}
            >
              <span className="tg-forward-item-avatar">
                {item.avatar ? (
                  <img src={item.avatar} alt={item.title} />
                ) : (
                  getInitials(item.title)
                )}
              </span>
              <span className="tg-forward-item-info">
                <span className="tg-forward-item-name block">{item.title}</span>
                <span className="tg-forward-item-sub block">{item.sub}</span>
              </span>
            </button>
          ))}
          {filteredTargets.length === 0 && (
            <div className="py-6 text-center text-[12.5px] text-slate-400">
              Mos chat topilmadi
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ dialog, onCancel, onConfirm }) {
  if (!dialog) return null;
  return (
    <div id="tgConfirmDialogBackdrop" className="tg-confirm-backdrop" onClick={onCancel}>
      <div className="tg-confirm-card" onClick={(e) => e.stopPropagation()}>
        <div className="text-[16px] font-bold">{dialog.title}</div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
          {dialog.message}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="tg-confirm-btn cancel" onClick={onCancel}>
            Bekor qilish
          </button>
          <button type="button" className="tg-confirm-btn danger" onClick={onConfirm}>
            {dialog.confirmLabel || "O'chirish"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PinDialog({ dialog, onCancel, onConfirm }) {
  if (!dialog) return null;
  return (
    <div id="tgPinDialogBackdrop" className="tg-confirm-backdrop" onClick={onCancel}>
      <div className="tg-confirm-card" onClick={(e) => e.stopPropagation()}>
        <div className="text-[16px] font-bold">Xabarni qadash</div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
          Ushbu xabar chatning yuqori qismida ko&apos;rinib turishi uchun qadalsinmi?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="tg-confirm-btn cancel" onClick={onCancel}>
            Bekor qilish
          </button>
          <button
            type="button"
            className="tg-confirm-btn"
            style={{ color: '#8774E1' }}
            onClick={onConfirm}
          >
            Qadash
          </button>
        </div>
      </div>
    </div>
  );
}
