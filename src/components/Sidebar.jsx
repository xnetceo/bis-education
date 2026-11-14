import React, { useEffect, useRef } from "react";
import {
  PanelLeftOpen,
  PanelLeftClose,
  Home,
  CheckSquare,
  Users,
  BookOpen,
  Calendar,
  MessageSquare,
  Trophy,
  Settings
} from "lucide-react";

const NAV_ITEMS = [
  { id: "home", label: "Bosh sahifa", icon: Home },
  { id: "marks", label: "Jurnal va Davomat", icon: CheckSquare, badge: "14:00" },
  { id: "students", label: "O'quvchilar va Moliya", icon: Users, badge: "98" },
  { id: "lessons", label: "Darsliklar va Doska", icon: BookOpen, badge: "TV" },
  { id: "timetable", label: "Dars Jadvali va Ko'mak", icon: Calendar },
  { id: "messages", label: "Guruh Kanallari va Chat", icon: MessageSquare, badge: "4" },
  { id: "ranking", label: "Ustozlar Reytingi", icon: Trophy }
];

export default function Sidebar({ activeScreen, onSelectScreen, isExpanded, onToggleExpand, onCloseExpand }) {
  const sidebarRef = useRef(null);

  // Sidebardan tashqarini bosganda avtomatik yopilish
  useEffect(() => {
    function handleClickOutside(e) {
      if (isExpanded && sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        onCloseExpand();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isExpanded, onCloseExpand]);

  // Sidebardagi bo'sh joy bosilganda ochiladi, ochiq bo'lsa yana bo'sh joy bosilganda yopiladi
  const handleSidebarEmptyClick = (e) => {
    if (!e.target.closest("button, a, [data-brand-home]")) {
      onToggleExpand();
    }
  };

  return (
    <aside
      ref={sidebarRef}
      onClick={handleSidebarEmptyClick}
      className={`fixed top-0 left-0 bottom-0 z-50 bg-bg-primary text-text-primary border-r border-border-primary flex flex-col transition-all duration-300 ease-out ${isExpanded ? "w-[268px] shadow-2xl" : "w-[78px]"
        }`}
    >
      <div className="p-3 border-b border-border-primary flex items-center justify-between gap-2 min-h-[68px]">
        <div
          data-brand-home="true"
          onClick={() => onSelectScreen("home")}
          className="flex items-center gap-2.5 cursor-pointer overflow-hidden"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent-primary to-accent-secondary flex items-center justify-center font-black text-xs shrink-0 text-white">
            BIS
          </div>
          {isExpanded && (
            <div className="truncate">
              <div className="font-extrabold text-sm leading-tight text-text-primary">BIS Teacher</div>
              <div className="text-[10px] text-text-muted uppercase tracking-wider">LMS Platformasi</div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleExpand}
          className="w-9 h-9 rounded-xl bg-bg-hover hover:bg-accent-primary hover:text-white flex items-center justify-center transition-colors shrink-0 text-text-secondary"
          title="Yon panelni kengaytirish / yig'ish"
        >
          {isExpanded ? <PanelLeftClose className="w-5 h-5" /> : <PanelLeftOpen className="w-5 h-5" />}
        </button>
      </div>

      <nav className="flex-1 p-2.5 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const IconComp = item.icon;
          const active = activeScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectScreen(item.id)}
              className={`w-full flex items-center ${isExpanded ? "justify-start px-3.5" : "justify-center"
                } gap-3 py-3 rounded-xl font-semibold text-sm transition-all ${active
                  ? "bg-accent-primary text-white font-extrabold shadow-lg shadow-accent-primary/30"
                  : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                }`}
              title={!isExpanded ? item.label : undefined}
            >
              <IconComp className={`w-5 h-5 shrink-0 ${active ? "text-white" : ""}`} />
              {isExpanded && <span className="truncate">{item.label}</span>}
              {isExpanded && item.badge && (
                <span className="ml-auto px-2 py-0.5 text-[11px] font-bold rounded-full bg-accent-primary/20 text-accent-primary">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-border-primary space-y-2">
        <button
          type="button"
          className="group w-full flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-accent-primary/15 border border-accent-primary/30 text-accent-primary hover:bg-accent-primary hover:text-white transition-all"
        >
          <Settings className="w-5 h-5 transition-transform duration-500 group-hover:rotate-90" />
          <span className="text-[10px] font-extrabold tracking-tight leading-none text-center">Tizim sozlamalari</span>
        </button>
      </div>
    </aside>
  );
}
