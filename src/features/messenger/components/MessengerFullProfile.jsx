import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  Mic,
  Pause,
  Play,
  Users,
} from 'lucide-react';
import { getInitials } from '../messengerConstants';
import UserAvatar from '../../../shared/components/ui/UserAvatar';
import { uploadPlatformFile } from '../../../services/nvidiaAiService';
import {
  extractStoragePath,
  resolveAuthenticatedMediaUrl,
} from '../../../services/chatMediaCache';
import {
  extractLinksFromMessages,
  formatGroupPresenceLabel,
} from '../messengerUtils';

export default function MessengerFullProfile({
  chat,
  isMuted,
  sharedMedia,
  messages,
  onClose,
  onToggleMute,
  onUpdateGroupPhoto,
  onOpenImage,
  onSelectDirectChat,
  onOpenMemberProfile,
  onToast,
}) {
  const isGroup = chat?.type === 'group';
  const [activeTab, setActiveTab] = useState(isGroup ? 'members' : 'media');
  const [playingVoiceIdx, setPlayingVoiceIdx] = useState(-1);
  const voiceAudioRef = useRef(null);
  const groupPhotoInputRef = useRef(null);

  useEffect(() => {
    setActiveTab(isGroup ? 'members' : 'media');
    setPlayingVoiceIdx(-1);
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current = null;
    }
  }, [chat?.id, isGroup]);

  useEffect(() => {
    return () => {
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        voiceAudioRef.current = null;
      }
    };
  }, []);

  if (!chat) return null;

  const roster = Array.isArray(chat.roster) ? chat.roster : [];
  const onlineCount = roster.filter((m) => m.online).length;
  const subStatus = isGroup
    ? formatGroupPresenceLabel(roster.length, onlineCount)
    : chat.online
    ? 'Hozir onlayn'
    : chat.lastSeen || 'yaqinda onlayn edi';

  const safeMessages = Array.isArray(messages) ? messages : [];
  const mediaPhotos = [
    ...(sharedMedia?.photos || []),
    ...safeMessages
      .filter((m) => (m.isPhoto || m.photoUrl) && !(sharedMedia?.photos || []).some((p) => p.url === (m.photoUrl || m.mediaUrl)))
      .map((m) => ({
        url: resolveAuthenticatedMediaUrl(m.photoUrl || m.mediaUrl, extractStoragePath(m)),
        title: m.photoTitle || m.fileName || 'Rasm',
      })),
  ].filter((p) => Boolean(p?.url));

  const mediaFiles = [
    ...(sharedMedia?.files || []),
    ...safeMessages
      .filter((m) => (m.isDoc || m.docName) && !(sharedMedia?.files || []).some((f) => f.name === m.docName))
      .map((m) => ({
        name: m.docName || m.fileName || 'Hujjat',
        size: m.docSize || '',
        url: resolveAuthenticatedMediaUrl(m.docUrl || m.mediaUrl || '', extractStoragePath(m)),
        date: m.date || m.time || '',
      })),
  ];

  const mediaLinks = extractLinksFromMessages(safeMessages, sharedMedia?.links || []);

  const mediaVoices = [
    ...(sharedMedia?.voices || []),
    ...safeMessages
      .filter((m) => m.isVoice && !(sharedMedia?.voices || []).some((v) => v.src && v.src === (m.voiceSrc || m.audioUrl || m.mediaUrl)))
      .map((m) => ({
        src: resolveAuthenticatedMediaUrl(m.voiceSrc || m.audioUrl || m.mediaUrl || '', extractStoragePath(m)),
        dur: m.voiceDur || m.voiceDuration || '0:05',
        date: m.date || m.time || '',
        sender: m.sender || chat.title,
      })),
  ];

  const copyValue = (val, label) => {
    if (!val) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(val).catch(() => {});
    }
    onToast?.(`${label} nusxalandi`);
  };

  const handleToggleVoicePlay = (idx, src) => {
    if (!src) {
      onToast?.("Ovozli fayl manzili topilmadi", 'error');
      return;
    }
    if (playingVoiceIdx === idx && voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      setPlayingVoiceIdx(-1);
      return;
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
    }
    const audio = new Audio(src);
    voiceAudioRef.current = audio;
    setPlayingVoiceIdx(idx);
    audio.onended = () => setPlayingVoiceIdx(-1);
    audio.onerror = () => {
      setPlayingVoiceIdx(-1);
      onToast?.("Ovozli xabarni ijro etib bo'lmadi", 'error');
    };
    audio.play().catch(() => {
      setPlayingVoiceIdx(-1);
      onToast?.("Ovozli xabarni ijro etib bo'lmadi", 'error');
    });
  };

  const handleGroupAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const uploaded = await uploadPlatformFile(file, {
        bucket: 'bis-avatars',
        fileName: file.name,
        mimeType: file.type,
      });
      if (uploaded?.url) {
        onUpdateGroupPhoto?.(chat.id, uploaded.url);
      } else {
        onToast?.("Rasmni yuklab bo'lmadi, qayta urinib ko'ring", 'error');
      }
    } catch {
      onToast?.("Rasmni yuklab bo'lmadi, qayta urinib ko'ring", 'error');
    }
  };

  // NOTE: "Saqlangan" tab is intentionally NOT shown in other users' or groups' profiles!
  const tabs = [
    ...(isGroup ? [{ id: 'members', label: `A'zolar (${roster.length})` }] : []),
    { id: 'media', label: `Media${mediaPhotos.length ? ` (${mediaPhotos.length})` : ''}` },
    { id: 'files', label: `Fayllar${mediaFiles.length ? ` (${mediaFiles.length})` : ''}` },
    { id: 'links', label: `Havolalar${mediaLinks.length ? ` (${mediaLinks.length})` : ''}` },
    { id: 'voice', label: `Ovozli${mediaVoices.length ? ` (${mediaVoices.length})` : ''}` },
  ];

  return (
    <div className="tg-full-profile-view flex h-full w-full flex-col overflow-y-auto px-4 pb-8 pt-4 sm:px-8">
      <div className="mx-auto w-full max-w-[680px]">
        {/* Yuqori qaytish qatori */}
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="tg-prof-back-btn"
            aria-label="Suhbatga qaytish"
          >
            <ArrowLeft size={18} />
            <span>Suhbatga qaytish</span>
          </button>
        </div>

        {/* Katta profil avatar + ism + status */}
        <div className="tg-prof-hero">
          <div className="relative mb-3">
            <div className="tg-prof-avatar-circle" style={{ overflow: 'hidden' }}>
              <UserAvatar src={chat.avatar} name={chat.title} size={92} />
            </div>
            {isGroup && (
              <>
                <button
                  type="button"
                  onClick={() => groupPhotoInputRef.current?.click()}
                  className="tg-prof-cam-badge"
                  title="Guruh rasmini o'zgartirish"
                >
                  <Camera size={14} />
                </button>
                <input
                  ref={groupPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleGroupAvatarUpload}
                />
              </>
            )}
          </div>

          <h2 className="tg-prof-name">{chat.title}</h2>
          <p className="tg-prof-status">{subStatus}</p>
        </div>

        {/* 2 ta toza tugma */}
        <div className="tg-prof-actions-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          <button
            type="button"
            onClick={() => {
              onSelectDirectChat?.(chat.id, chat);
              onClose();
            }}
            className="tg-prof-action-tile"
          >
            <MessageCircle size={19} />
            <span>Xabar yozish</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleMute(chat.id)}
            className="tg-prof-action-tile"
          >
            {isMuted ? <BellOff size={19} /> : <Bell size={19} />}
            <span>{isMuted ? 'Ovozini yoqish' : 'Sukut qilish'}</span>
          </button>
        </div>

        {/* Ma'lumotlar kartasi */}
        <div className="tg-prof-info-card">
          {chat.phone && (
            <>
              <button
                type="button"
                onClick={() => copyValue(chat.phone, 'Telefon raqami')}
                className="tg-prof-info-row"
              >
                <div className="text-left">
                  <div className="tg-prof-info-val">{chat.phone}</div>
                  <div className="tg-prof-info-sub">Telefon raqam</div>
                </div>
                <Copy size={15} className="opacity-50" />
              </button>
              <div className="tg-prof-info-divider" />
            </>
          )}

          {chat.username && (
            <>
              <button
                type="button"
                onClick={() => copyValue(chat.username, 'Foydalanuvchi nomi')}
                className="tg-prof-info-row"
              >
                <div className="text-left">
                  <div className="tg-prof-info-val text-[#60A5FA]">{chat.username}</div>
                  <div className="tg-prof-info-sub">Foydalanuvchi nomi</div>
                </div>
                <Copy size={15} className="opacity-50" />
              </button>
              <div className="tg-prof-info-divider" />
            </>
          )}

          <div className="tg-prof-info-row is-static">
            <div className="text-left">
              <div className="tg-prof-info-val">
                {isGroup
                  ? `${chat.room || 'Asosiy xona'} • ${chat.time || 'Jadval bo‘yicha'}`
                  : chat.sub || chat.role || "Blue a'zosi"}
              </div>
              <div className="tg-prof-info-sub">
                {isGroup ? "Guruh ma'lumotlari" : "Lavozim va bo'lim ma'lumoti"}
              </div>
            </div>
          </div>
        </div>

        {/* Profil Media/Fayl/Havola/Ovozli/A'zolar tablari */}
        <div className="tg-prof-tabs-capsule">
          {tabs.map((tab) => (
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

        {/* Tab kontenti */}
        <div className="mt-3">
          {activeTab === 'members' && isGroup && (
            <div className="flex flex-col gap-1.5">
              {roster.length === 0 ? (
                <div className="py-10 text-center text-[13px] opacity-60">
                  <Users size={24} className="mx-auto mb-2 opacity-50" />
                  Guruhga hali o&apos;quvchilar biriktirilmagan
                </div>
              ) : (
                roster.map((m, i) => (
                  <button
                    key={m.id || i}
                    type="button"
                    onClick={() =>
                      onOpenMemberProfile?.({
                        id: m.id,
                        sender: m.name,
                        role: m.role,
                        avatar: m.avatar,
                        phone: m.phone,
                      })
                    }
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/5"
                  >
                    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
                      <UserAvatar src={m.avatar} name={m.name} size={40} />
                      {m.online && (
                        <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#0E1422] bg-emerald-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-bold">{m.name}</div>
                      <div className="text-[12px] opacity-65">
                        {m.role} • {m.online ? 'Hozir onlayn' : 'Oflayn'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {activeTab === 'media' && (
            <>
              {mediaPhotos.length === 0 ? (
                <div className="py-10 text-center text-[13px] opacity-60">
                  <ImageIcon size={24} className="mx-auto mb-2 opacity-50" />
                  Hozircha media fayllar yo&apos;q
                </div>
              ) : (
                <div className="tg-prof-media-grid">
                  {mediaPhotos.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onOpenImage(p.title || 'Rasm', p.url)}
                      className="tg-prof-media-tile"
                    >
                      <img
                        src={p.url}
                        alt={p.title || 'Media'}
                        className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'files' && (
            <div className="flex flex-col gap-2">
              {mediaFiles.length === 0 ? (
                <div className="py-10 text-center text-[13px] opacity-60">
                  Hozircha hujjatlar yo&apos;q
                </div>
              ) : (
                mediaFiles.map((f, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400">
                      <FileText size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{f.name}</div>
                      <div className="text-[11.5px] opacity-60">
                        {[f.size, f.date].filter(Boolean).join(' • ') || 'Hujjat'}
                      </div>
                    </div>
                    {f.url && (
                      <a
                        href={f.url}
                        download={f.name}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-indigo-500/30"
                        title="Yuklab olish"
                      >
                        <Download size={16} />
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'links' && (
            <div className="flex flex-col gap-2">
              {mediaLinks.length === 0 ? (
                <div className="py-10 text-center text-[13px] opacity-60">
                  Hozircha havolalar yo&apos;q
                </div>
              ) : (
                mediaLinks.map((l, i) => (
                  <a
                    key={i}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5 transition-colors hover:bg-white/10"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                      <Link2 size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{l.title}</div>
                      <div className="truncate text-[11.5px] text-sky-400">{l.url}</div>
                    </div>
                    <ExternalLink size={15} className="shrink-0 opacity-60" />
                  </a>
                ))
              )}
            </div>
          )}

          {activeTab === 'voice' && (
            <div className="flex flex-col gap-2">
              {mediaVoices.length === 0 ? (
                <div className="py-10 text-center text-[13px] opacity-60">
                  Hozircha ovozli xabarlar yo&apos;q
                </div>
              ) : (
                mediaVoices.map((v, i) => {
                  const isPlaying = playingVoiceIdx === i;
                  return (
                    <div
                      key={i}
                      className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleVoicePlay(i, v.src)}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-500 text-white transition-transform hover:scale-105"
                        title={isPlaying ? "To'xtatish" : 'Tinglash'}
                      >
                        {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                          <Mic size={13} className="opacity-70" />
                          <span>Ovozli xabar ({v.dur})</span>
                        </div>
                        <div className="text-[11.5px] opacity-60">
                          {[v.sender, v.date].filter(Boolean).join(' • ')}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
