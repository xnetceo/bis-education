import React, { useMemo } from "react";
import { FolderCog, Settings, CheckCheck, Check } from "lucide-react";

export default function GroupList({
  chats,
  activeChatId,
  onSelectChat,
  activeTab,
  onChangeTab,
  folders,
  onOpenFolderMenu,
  onOpenSettings,
}) {
  // Telegram kabi lastMessageTime bo'yicha eng yangi xabar kelgan chatni eng tepaga saralash
  const sortedChats = useMemo(() => {
    return [...chats].sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0));
  }, [chats]);

  const TABS = [
    { key: "channels", label: "Guruhlar" },
    { key: "direct", label: "Shaxsiy" },
    { key: "staff", label: "Xodimlar" },
  ];

  return (
    <div className="w-full md:w-[320px] shrink-0 flex flex-col border-r border-border-primary bg-bg-secondary text-text-primary">
      <div className="p-3.5 border-b border-border-primary">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-accent-primary ring-4 ring-accent-primary/20" />
            <strong className="text-sm font-extrabold">Muloqot va Chat</strong>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenFolderMenu}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-primary hover:border-accent-primary transition-all"
            >
              <FolderCog className="w-3.5 h-3.5" />
              <span>Bo'lim</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-primary hover:border-accent-primary transition-all"
            >
              <Settings className="w-3.5 h-3.5 transition-transform duration-500 group-hover:rotate-90" />
              <span>Sozlamalar</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-bg-tertiary">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChangeTab(tab.key)}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all ${activeTab === tab.key
                  ? "bg-accent-primary text-white shadow"
                  : "text-text-secondary hover:text-text-primary"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unread filter panel */}
      {folders?.unreadOnly && (
        <div className="flex items-center justify-between px-3.5 py-2 bg-accent-primary/15 border-b border-accent-primary/30 text-xs font-bold text-accent-primary">
          <span>Faqat o'qilmaganlar</span>
          <button
            type="button"
            onClick={folders.onCancelUnread}
            className="w-5 h-5 rounded-full hover:bg-accent-primary/25 flex items-center justify-center"
            title="Filtrni bekor qilish"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-border-primary">
        {sortedChats.map((chat) => {
          const isActive = chat.id === activeChatId;
          return (
            <div
              key={chat.id}
              onClick={() => onSelectChat(chat.id)}
              className={`flex items-center justify-between gap-3 px-3.5 py-3 cursor-pointer border-l-[3px] transition-all ${isActive
                  ? "bg-accent-primary/20 border-l-accent-primary text-text-primary"
                  : "border-l-transparent hover:bg-bg-hover"
                }`}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="relative w-11 h-11 rounded-full bg-gradient-to-br from-accent-primary to-accent-secondary text-white font-extrabold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                  {chat.avatar ? (
                    <img src={chat.avatar} alt={chat.name} className="w-full h-full object-cover" />
                  ) : (
                    <span>{chat.name.slice(0, 3)}</span>
                  )}
                  {chat.online && (
                    <span className="absolute right-0 bottom-0 w-3 h-3 rounded-full bg-accent-success ring-2 ring-bg-secondary" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <strong className="text-[13.5px] font-extrabold truncate">{chat.name}</strong>
                    <span className="text-[10.5px] font-bold text-text-muted shrink-0">{chat.lastTimeStr || ""}</span>
                  </div>
                  <div className="text-xs text-text-secondary truncate mt-0.5">{chat.lastMessage || "Yangi xabar yo'q"}</div>
                </div>
              </div>
              {chat.unreadCount > 0 ? (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-accent-primary text-white text-[11px] font-extrabold inline-flex items-center justify-center shadow">
                  {chat.unreadCount}
                </span>
              ) : chat.read ? (
                <CheckCheck className={`w-4 h-4 shrink-0 ${isActive ? "text-white" : "text-accent-primary"}`} />
              ) : (
                <Check className={`w-4 h-4 shrink-0 ${isActive ? "text-white/70" : "text-text-muted"}`} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
