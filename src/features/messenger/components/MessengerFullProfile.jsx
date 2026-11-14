import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  FileText,
  Image as ImageIcon,
  Link2,
  Mic,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GROUP_ROSTERS_BY_ID } from '../../platform/mockData';
import { getInitials } from '../messengerConstants';

/**
 * To'liq markaziy oynada ochiladigan guruh / foydalanuvchi profili (#chatFullProfileView)
 */
export default function MessengerFullProfile({
  chat,
  isMuted,
  sharedMedia,
  messages,
  onClose,
  onToggleMute,
  onRequestClearHistory,
  onUpdateGroupPhoto,
  onOpenImage,
  onSelectDirectChat,
}) {
  const [activeTab, setActiveTab] = useState('members');
  const photoInputRef = useRef(null);

  if (!chat) return null;

  const roster = chat.type === 'group' ? GROUP_ROSTERS_BY_ID[chat.id] || [] : [];

  const photos = [
    ...messages
      .filter((m) => m.isPhoto && m.photoUrl)
      .map((m) => ({
        title: m.photoTitle || 'Yuborilgan rasm',
        url: m.photoUrl,
        date: m.time || 'Bugun',
      })),
    ...sharedMedia.filter((m) => m.type === 'photo'),
  ];

  const files = [
    ...messages
      .filter((m) => m.isDoc || m.docName)
      .map((m) => ({
        title: m.docName || 'Hujjat',
        size: m.docSize || 'Fayl',
        date: m.time || 'Bugun',
      })),
    ...sharedMedia.filter((m) => m.type === 'file'),
  ];

  const links = sharedMedia.filter((m) => m.type === 'link');

  const voices = [
    ...messages
      .filter((m) => m.isVoice)
      .map((m) => ({
        title: `${m.sender} — Ovozli xabar (${m.voiceDur || '0:04'})`,
        size: m.voiceDur || '0:04',
        date: m.time || 'Bugun',
      })),
    ...sharedMedia.filter((m) => m.type === 'voice'),
  ];

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateGroupPhoto(chat.id, reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div id="chatFullProfileView" className="chat-full-profile-view open">
      <div className="mx-auto w-full max-w-[680px] px-4 pb-10">
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-500/25 px-3 py-2 text-[13px] font-bold hover:border-[#8774E1] hover:text-[#8774E1]"
          >
            <ArrowLeft size={16} />
            <span>Chatga qaytish</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleMute(chat.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-500/25 px-3 py-2 text-[12.5px] font-bold hover:border-[#8774E1]"
            >
              {isMuted ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span>{isMuted ? 'Ovozni yoqish' : "Ovozni o'chirish"}</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestClearHistory(chat.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-3 py-2 text-[12.5px] font-bold text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 size={15} />
              <span>Tozalash</span>
            </button>
          </div>
        </div>

        {/* Asosiy profil kartasi */}
        <div className="mb-5 flex flex-col items-center rounded-2xl border border-slate-500/20 bg-slate-500/5 p-6 text-center">
          <div className="relative mb-3">
            <div className="chat-avatar-circle !h-20 !w-20 !text-[22px]">
              {chat.avatar ? (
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
                  className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#8774E1] text-white shadow-md hover:bg-[#7663D7]"
                >
                  <Camera size={14} />
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoChange}
                />
              </>
            )}
          </div>

          <h2 className="text-[19px] font-extrabold">{chat.title}</h2>
          <p className="mt-1 text-[13px] opacity-75">{chat.sub}</p>
        </div>

        {/* Profil tablari */}
        <div className="profile-media-tabs mb-4">
          {[
            {
              id: 'members',
              label: chat.type === 'group' ? `A'zolar (${roster.length})` : "Ma'lumot",
              icon: <Users size={14} />,
            },
            { id: 'media', label: `Media (${photos.length})`, icon: <ImageIcon size={14} /> },
            { id: 'files', label: `Fayllar (${files.length})`, icon: <FileText size={14} /> },
            { id: 'links', label: `Havolalar (${links.length})`, icon: <Link2 size={14} /> },
            { id: 'voice', label: `Ovozli (${voices.length})`, icon: <Mic size={14} /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`profile-tab-btn inline-flex items-center gap-1.5 ${
                activeTab === tab.id ? 'active' : ''
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Tab tarkibi */}
        {activeTab === 'members' && (
          <div>
            {chat.type === 'group' ? (
              roster.map((member) => (
                <div key={member.id} className="member-row-card">
                  <div className="flex items-center gap-3">
                    <div className="chat-avatar-circle !h-10 !w-10">
                      <img src={member.avatar} alt={member.name} />
                      {member.online && <span className="chat-online-dot" />}
                    </div>
                    <div>
                      <div className="text-[13.5px] font-bold">{member.name}</div>
                      <div className="text-[11.5px] opacity-70">
                        {member.level} • {member.origin}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectDirectChat(member.id)}
                    className="chat-header-action-btn"
                  >
                    Yozish
                  </button>
                </div>
              ))
            ) : (
              <div className="member-row-card">
                <div>
                  <div className="text-[13px] font-bold">Holat va ma&apos;lumot</div>
                  <div className="mt-1 text-[12.5px] opacity-75">
                    {chat.sub} • Oxirgi faollik: {chat.lastSeen || 'Bugun'}
                  </div>
                </div>
                <span className="rounded-full bg-[#8774E1]/20 px-3 py-1 text-[11.5px] font-bold text-[#8774E1]">
                  {chat.online ? 'Onlayn' : 'Oflayn'}
                </span>
              </div>
            )}
          </div>
        )}

        {activeTab === 'media' && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p, idx) => (
              <button
                key={`${p.title}-${idx}`}
                type="button"
                onClick={() => onOpenImage(p.title, p.url)}
                className="group overflow-hidden rounded-xl border border-slate-500/20 text-left"
              >
                <img
                  src={p.url}
                  alt={p.title}
                  className="h-32 w-full object-cover transition group-hover:scale-105"
                />
                <div className="truncate p-2 text-[11.5px] font-semibold">{p.title}</div>
              </button>
            ))}
            {photos.length === 0 && (
              <div className="col-span-full py-8 text-center text-[13px] opacity-65">
                Hozircha media fayllar yo&apos;q
              </div>
            )}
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

