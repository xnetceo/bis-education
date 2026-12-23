import React, { useEffect, useMemo, useState } from 'react';
import EmojiPicker, { Theme as EmojiTheme } from 'emoji-picker-react';
import {
  Bookmark,
  CheckCircle2,
  Eye,
  Forward,
  Image as ImageIcon,
  Mail,
  Pencil,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { QUICK_REACTIONS, getInitials } from '../messengerConstants';
import UserAvatar from '../../../shared/components/ui/UserAvatar';

const TELEGRAM_QUICK_REACTIONS =
  Array.isArray(QUICK_REACTIONS) && QUICK_REACTIONS.length >= 7
    ? QUICK_REACTIONS.slice(0, 7)
    : ['👍', '❤️', '🔥', '😂', '😮', '😢', '🙏'];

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
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  useEffect(() => {
    setShowEmojiPicker(false);
  }, [context]);

  if (!context) return null;
  const { x, y, idx, msg } = context;
  const posStyle = clampMenuPos(
    x,
    y,
    showEmojiPicker ? 336 : 296,
    showEmojiPicker ? 430 : 350
  );

  // Faqat xabar muallifi o'zining ovozli bo'lmagan xabarini tahrirlashi mumkin
  const isMine = Boolean(msg && (msg.mine || msg.me));
  const isVoiceMessage = Boolean(msg && (msg.isVoice || msg.type === 'voice'));
  const canEditTextOrCaption = Boolean(isMine && !isVoiceMessage);
  const isDarkUi =
    typeof document !== 'undefined' &&
    (document.documentElement.classList.contains('dark') ||
      document.documentElement.dataset.theme === 'dark');

  return (
    <div
      id="chatMsgContextMenu"
      className="tg-context-menu-wrap open"
      style={posStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="tg-reaction-quick-bar">
        {TELEGRAM_QUICK_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="tg-react-quick-btn"
            onClick={() => {
              setShowEmojiPicker(false);
              onReact(idx, emoji);
            }}
          >
            {emoji}
          </button>
        ))}
        <button
          type="button"
          className="tg-react-quick-btn inline-flex items-center justify-center rounded-full border border-white/15 bg-white/10 text-current hover:bg-white/20"
          title="Barcha emojilar"
          aria-label="Barcha emojilar"
          onClick={(e) => {
            e.stopPropagation();
            setShowEmojiPicker((v) => !v);
          }}
        >
          <Plus size={15} strokeWidth={2.5} />
        </button>
      </div>

      {showEmojiPicker ? (
        <div
          className="mt-1.5 overflow-hidden rounded-2xl border border-slate-500/25 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <EmojiPicker
            theme={isDarkUi ? EmojiTheme.DARK : EmojiTheme.LIGHT}
            width={316}
            height={340}
            searchPlaceholder="Emoji qidirish..."
            previewConfig={{ showPreview: false }}
            skinTonesDisabled
            lazyLoadEmojis
            onEmojiClick={(emojiData) => {
              if (emojiData?.emoji) {
                onReact(idx, emojiData.emoji);
                setShowEmojiPicker(false);
              }
            }}
          />
        </div>
      ) : (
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
      )}
    </div>
  );
}

function getFileBadgeMeta(fileName = '') {
  const ext = String(fileName).split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return { label: 'pdf', bg: '#E53935' };
  if (ext === 'doc' || ext === 'docx') return { label: 'doc', bg: '#2563EB' };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { label: 'xls', bg: '#16A34A' };
  if (ext === 'ppt' || ext === 'pptx') return { label: 'ppt', bg: '#EA580C' };
  if (ext === 'zip' || ext === 'rar' || ext === '7z') return { label: 'zip', bg: '#7C3AED' };
  if (ext === 'mp3' || ext === 'wav' || ext === 'ogg' || ext === 'm4a') return { label: 'aud', bg: '#0EA5E9' };
  return { label: ext.slice(0, 4) || 'fayl', bg: '#6366F1' };
}

/**
 * Telegram uslubida (Image 7) fayl, rasm yoki video yuborishdan oldin ko'rish va izoh qo'shish oynasi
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

  const isDoc = Boolean(pendingMedia.isDoc);
  const isVideo = Boolean(pendingMedia.isVideo);
  const badge = getFileBadgeMeta(pendingMedia.name);
  const headerTitle = isDoc
    ? 'Fayl yuborish'
    : isVideo
    ? 'Video yuborish'
    : 'Rasm yuborish';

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
        className="w-full max-w-[420px] rounded-[22px] border border-white/10 bg-[#1B1C20] p-4 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar matching Telegram Image 7 */}
        <div className="flex items-center justify-between gap-2 pb-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Yopish"
            >
              <X size={20} />
            </button>
            <h3 className="text-[17px] font-bold tracking-tight text-white">{headerTitle}</h3>
          </div>
          {onReplaceFile && (
            <button
              type="button"
              onClick={onReplaceFile}
              className="rounded-lg px-2.5 py-1 text-[12px] font-semibold text-[#A594F9] hover:bg-white/10"
            >
              Almashtirish
            </button>
          )}
        </div>

        {/* File card OR Photo/Video preview */}
        {isDoc ? (
          <div className="mb-3.5 flex items-center gap-3.5 rounded-2xl bg-white/[0.06] p-3">
            <div
              className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-[13px] font-extrabold uppercase tracking-tight text-white shadow-inner"
              style={{ backgroundColor: badge.bg }}
            >
              <span
                className="absolute top-0 right-0 h-3.5 w-3.5 rounded-bl-md bg-black/25"
                style={{ clipPath: 'polygon(0 0, 100% 100%, 0 100%)' }}
              />
              {badge.label}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] font-bold text-white">
                {pendingMedia.name}
              </div>
              <div className="mt-0.5 text-[12.5px] font-medium text-slate-400">
                {pendingMedia.sizeLabel}
              </div>
            </div>
          </div>
        ) : (
          <div className="tg-media-upload-preview-box mb-3.5 overflow-hidden rounded-2xl bg-black/35">
            {isVideo ? (
              <video
                src={pendingMedia.dataUrl}
                controls
                className="max-h-[300px] w-full rounded-xl object-contain"
              />
            ) : (
              <img
                src={pendingMedia.dataUrl}
                alt={pendingMedia.name}
                className="max-h-[300px] w-full rounded-xl object-contain"
              />
            )}
          </div>
        )}

        {/* Caption capsule + circular purple send button matching Image 7 */}
        <div className="flex items-center gap-2 rounded-full bg-white/[0.07] py-1.5 pl-3.5 pr-1.5 ring-1 ring-white/10 focus-within:ring-[#2563EB]/70">
          <Smile size={19} className="shrink-0 text-slate-400" />
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Izoh qo'shish..."
            autoFocus
            data-transparent-input="true"
            className="bg-transparent min-w-0 flex-1 border-none py-1 text-[14px] text-white placeholder-slate-400 outline-none"
          />
          <button
            type="submit"
            aria-label="Yuborish"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-md transition-transform hover:bg-[#1D4ED8] active:scale-95"
          >
            <Send size={17} className="-ml-0.5" />
          </button>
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
}) {
  if (!context) return null;
  const posStyle = clampMenuPos(context.x, context.y, 230, 220);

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
              <span className="tg-forward-item-avatar" style={{ overflow: 'hidden' }}>
                <UserAvatar src={item.avatar} name={item.title} size={36} />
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
  const [deleteForEveryone, setDeleteForEveryone] = useState(false);

  useEffect(() => {
    setDeleteForEveryone(Boolean(dialog?.defaultScope === 'everyone' && dialog?.allowScopeChoice));
  }, [dialog?.type, dialog?.chatId, dialog?.defaultScope, dialog?.allowScopeChoice]);

  if (!dialog) return null;
  const allowScopeChoice = Boolean(dialog.allowScopeChoice);
  const defaultScope = dialog.defaultScope || 'me';
  const checkboxLabel = dialog.peerName
    ? `${dialog.peerName} uchun ham o'chirish`
    : "Barcha ishtirokchilar uchun ham o'chirish";

  return (
    <div id="tgConfirmDialogBackdrop" className="tg-confirm-backdrop" onClick={onCancel}>
      <div className="tg-confirm-card" onClick={(e) => e.stopPropagation()}>
        <div className="text-[16px] font-bold">{dialog.title}</div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
          {dialog.message}
        </p>

        {allowScopeChoice ? (
          <label
            className="mt-3.5 flex items-center gap-2.5 rounded-xl px-3 py-2.5 cursor-pointer select-none"
            style={{
              background: 'rgba(148, 163, 184, 0.1)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
            }}
          >
            <input
              type="checkbox"
              checked={deleteForEveryone}
              onChange={(e) => setDeleteForEveryone(e.target.checked)}
              className="h-4 w-4 accent-rose-500 cursor-pointer"
            />
            <span className="text-[13px] font-medium text-slate-100">
              {checkboxLabel}
            </span>
          </label>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="tg-confirm-btn cancel" onClick={onCancel}>
            Bekor qilish
          </button>
          <button
            type="button"
            className="tg-confirm-btn danger"
            onClick={() =>
              onConfirm(allowScopeChoice ? (deleteForEveryone ? 'everyone' : 'me') : defaultScope)
            }
          >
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
            style={{ color: '#2563EB' }}
            onClick={onConfirm}
          >
            Qadash
          </button>
        </div>
      </div>
    </div>
  );
}
