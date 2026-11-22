import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Bookmark,
  Camera,
  FileText,
  Link2,
  MessageCircle,
  Mic,
  Trash2,
} from 'lucide-react';
import { getInitials } from '../messengerConstants';
import { uploadPlatformFile } from '../../../services/nvidiaAiService';

/**
 * To'liq markaziy oynada ochiladigan guruh / foydalanuvchi profili (#chatFullProfileView)
 * - Yuqorida "Saqlangan xabarlar" tugmasi olib tashlandi
 * - Foydalanuvchi nomi (@username) va Telefon raqami olib tashlandi
 */
export default function MessengerFullProfile({
  chat,
  isMuted,
  sharedMedia,
  messages,
  savedMessages = [],
  onClose,
  onToggleMute,
  onRequestClearHistory,
  onUpdateGroupPhoto,
  onOpenImage,
  onSelectDirectChat,
  onOpenMemberProfile,
}) {
  const [activeTab, setActiveTab] = useState(chat?.type === 'group' ? 'members' : 'media');
  const photoInputRef = useRef(null);

  if (!chat) return null;

  const roster = chat.type === 'group' && Array.isArray(chat.rosterList) ? chat.rosterList : [];
  const totalMembers = chat.type === 'group' ? (chat.memberCount ?? roster.length ?? 0) : 0;
  const onlineMembers =
    chat.type === 'group'
      ? (chat.onlineCount ?? roster.filter((m) => m.online).length ?? 0)
      : 0;

  const statusSubtitle =
    chat.type === 'group'
      ? `${totalMembers} ta a'zo, ${onlineMembers} tasi onlayn`
      : chat.online
      ? 'Hozir onlayn'
      : chat.lastSeen || 'yaqinda onlayn edi';

  const safeMessages = Array.isArray(messages) ? messages : [];
  const safeSharedMedia = Array.isArray(sharedMedia) ? sharedMedia : [];

  const photos = [
    ...safeMessages
      .filter((m) => (m.isPhoto && m.photoUrl) || (m.isVideo && m.videoUrl))
      .map((m) => ({
        title: m.photoTitle || m.videoTitle || 'Yuborilgan media',
        url: m.photoUrl || m.videoUrl,
        isVideo: Boolean(m.isVideo),
        date: m.time || 'Bugun',
      })),
    ...safeSharedMedia.filter((m) => m.type === 'photo'),
  ];

  const combinedSaved = [
    ...(Array.isArray(savedMessages) ? savedMessages : []),
    ...safeMessages.filter(
      (m) => (m.reactions && m.reactions.length > 0) || m.isDoc || m.isPhoto
    ),
  ];

  const files = [
    ...safeMessages
      .filter((m) => m.isDoc || m.docName)
      .map((m) => ({
        title: m.docName || 'Hujjat',
        size: m.docSize || 'Fayl',
        date: m.time || 'Bugun',
      })),
    ...safeSharedMedia.filter((m) => m.type === 'file'),
  ];

  const links = safeSharedMedia.filter((m) => m.type === 'link');

  const voices = [
    ...safeMessages
      .filter((m) => m.isVoice)
      .map((m) => ({
        title: `${m.sender || chat.title} — Ovozli xabar (${m.voiceDur || '0:05'})`,
        size: m.voiceDur || '0:05',
        date: m.time || 'Bugun',
      })),
    ...safeSharedMedia.filter((m) => m.type === 'voice'),
  ];

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name || 'group-avatar.png',
        mimeType: file.type || 'image/png',
        bucket: 'bis-avatars',
      });
      if (uploaded?.url) {
        onUpdateGroupPhoto(chat.id, uploaded.url);
      }
    } catch {
      // keep existing avatar silently on failure
    }
  };

  return (
    <div id="chatFullProfileView" className="chat-full-profile-view open !pt-4">
      <div className="mx-auto w-full max-w-[660px] px-4 pb-12 pt-1">
        {/* Orqaga qaytish satri (Saqlangan xabarlar tugmasi olib tashlandi) */}
        <div className="mb-3 flex items-center justify-start">
          <button
            type="button"
            onClick={onClose}
            className="tg-prof-back-btn"
          >
            <ArrowLeft size={17} />
            <span>Suhbatga qaytish</span>
          </button>
        </div>

        {/* Markaziy Avatar + Ism + Onlayn/A'zolar soni */}
        <div className="tg-prof-hero">
          <div className="relative mb-3">
            <div className="tg-prof-avatar-circle">
              {chat.id === 'saved' ? (
                <Bookmark size={36} />
              ) : chat.avatar ? (
                <img src={chat.avatar} alt={chat.title} />
              ) : (
                getInitials(chat.title)
              )}
            </div>
            {chat.type === 'group' && (
              <>
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  title="Guruh rasmini o'zgartirish"
                  className="tg-prof-cam-badge"
                >
                  <Camera size={14} />
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/*"
                  className="hidden"
                  onChange={handlePhotoChange}
                />
              </>
            )}
          </div>

          <h2 className="tg-prof-name">{chat.title}</h2>
          <p className="tg-prof-status">{statusSubtitle}</p>
        </div>

        {/* Amal tugmalari qatori — Qo'ng'iroq / Video tugmalarisiz */}
        <div className="tg-prof-actions-grid">
          <button
            type="button"
            onClick={() => {
              if (chat.isExternalSenderProfile && onSelectDirectChat) {
                onSelectDirectChat(chat.id, chat);
              } else {
                onClose();
              }
            }}
            className="tg-prof-action-tile"
          >
            <MessageCircle size={20} />
            <span>Xabar yozish</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleMute(chat.id)}
            className={`tg-prof-action-tile ${isMuted ? 'is-active' : ''}`}
          >
            {isMuted ? <BellOff size={20} /> : <Bell size={20} />}
            <span>{isMuted ? 'Ovozni yoqish' : 'Sukut qilish'}</span>
          </button>

          <button
            type="button"
            onClick={() => onRequestClearHistory(chat.id)}
            className="tg-prof-action-tile is-danger"
          >
            <Trash2 size={20} />
            <span>Tozalash</span>
          </button>
        </div>

        {/* Faqat Guruh / Daraja ma'lumoti (Telefon raqami va @username olib tashlandi) */}
        {chat.sub && (
          <div className="tg-prof-info-card">
            <div className="tg-prof-info-row is-static">
              <div className="min-w-0 flex-1 text-left">
                <div className="tg-prof-info-val">{chat.sub}</div>
                <div className="tg-prof-info-sub">
                  {chat.type === 'staff'
                    ? "Lavozim va bo'lim ma'lumoti"
                    : chat.type === 'group'
                    ? `Guruh jadvali • ${totalMembers} ta o'quvchi (${onlineMembers} tasi onlayn)`
                    : "Guruh va daraja ma'lumoti"}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Kapsula Tablar */}
        <div className="tg-prof-tabs-capsule">
          {[
            ...(chat.type === 'group'
              ? [{ id: 'members', label: `A'zolar (${totalMembers})` }]
              : []),
            { id: 'media', label: 'Media' },
            { id: 'saved', label: 'Saqlangan' },
            { id: 'files', label: 'Fayllar' },
            { id: 'links', label: 'Havolalar' },
            { id: 'voice', label: 'Ovozli' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`tg-prof-tab-pill ${activeTab === tab.id ? 'active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab tarkibi */}
        {activeTab === 'media' && (
          <div className="tg-prof-media-grid">
            {photos.map((p, idx) => (
              <button
                key={`${p.title}-${idx}`}
                type="button"
                onClick={() => !p.isVideo && onOpenImage(p.title, p.url)}
                className="tg-prof-media-tile group"
              >
                {p.isVideo ? (
                  <video src={p.url} className="h-full w-full object-cover" muted />
                ) : (
                  <img
                    src={p.url}
                    alt={p.title}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                  />
                )}
              </button>
            ))}
            {photos.length === 0 && (
              <div className="col-span-full py-10 text-center text-[13px] opacity-65">
                Hozircha media fayllar yo&apos;q
              </div>
            )}
          </div>
        )}

        {activeTab === 'saved' && (
          <div className="flex flex-col gap-2">
            {combinedSaved.map((m, idx) => (
              <div key={idx} className="member-row-card">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8774E1]/20 text-[#8774E1]">
                    <Bookmark size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-bold">
                      {m.text || m.photoTitle || m.docName || 'Saqlangan xabar'}
                    </div>
                    <div className="text-[11px] opacity-65">
                      {m.sender || chat.title} • {m.time || 'Bugun'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {combinedSaved.length === 0 && (
              <div className="py-8 text-center text-[13px] opacity-65">
                Hozircha saqlangan xabarlar yo&apos;q
              </div>
            )}
          </div>
        )}

        {activeTab === 'members' && (
          <div className="flex flex-col gap-2">
            {roster.map((member) => (
              <div key={member.id} className="member-row-card">
                <button
                  type="button"
                  onClick={() => onOpenMemberProfile?.(member)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <div className="chat-avatar-circle !h-10 !w-10">
                    <img src={member.avatar} alt={member.name} />
                    {member.online && <span className="chat-online-dot" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-bold hover:underline">
                      {member.name}
                    </div>
                    <div className="truncate text-[11.5px] opacity-70">
                      {member.online ? 'Hozir onlayn' : 'yaqinda onlayn edi'} • {member.level}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectDirectChat(member.id, member)}
                  className="chat-header-action-btn shrink-0"
                >
                  Yozish
                </button>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'files' && (
          <div className="flex flex-col gap-2">
            {files.map((f, idx) => (
              <div key={`${f.title}-${idx}`} className="member-row-card">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#8774E1]/20 text-[#8774E1]">
                    <FileText size={18} />
                  </span>
                  <div>
                    <div className="text-[13px] font-bold">{f.title}</div>
                    <div className="text-[11px] opacity-65">
                      {f.size || 'Hujjat'} • {f.date}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {files.length === 0 && (
              <div className="py-8 text-center text-[13px] opacity-65">
                Hozircha hujjatlar yo&apos;q
              </div>
            )}
          </div>
        )}

        {activeTab === 'links' && (
          <div className="flex flex-col gap-2">
            {links.map((l, idx) => (
              <a
                key={`${l.title}-${idx}`}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="member-row-card"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                    <Link2 size={18} />
                  </span>
                  <div>
                    <div className="text-[13px] font-bold">{l.title}</div>
                    <div className="text-[11px] opacity-65">{l.url}</div>
                  </div>
                </div>
              </a>
            ))}
            {links.length === 0 && (
              <div className="py-8 text-center text-[13px] opacity-65">
                Hozircha havolalar yo&apos;q
              </div>
            )}
          </div>
        )}

        {activeTab === 'voice' && (
          <div className="flex flex-col gap-2">
            {voices.map((v, idx) => (
              <div key={`${v.title}-${idx}`} className="member-row-card">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                    <Mic size={18} />
                  </span>
                  <div>
                    <div className="text-[13px] font-bold">{v.title}</div>
                    <div className="text-[11px] opacity-65">
                      {v.size} • {v.date}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {voices.length === 0 && (
              <div className="py-8 text-center text-[13px] opacity-65">
                Hozircha ovozli xabarlar yo&apos;q
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
