import React, { useState } from "react";
import { X } from "lucide-react";

export default function EditFolderModal({ isOpen, onClose, folderName, items, excludedIds, onSave }) {
  const [name, setName] = useState(folderName || "Guruhlar");
  const [search, setSearch] = useState("");
  const [excluded, setExcluded] = useState(excludedIds || []);

  if (!isOpen) return null;

  const filteredItems = items.filter(
    (it) => !search.trim() || it.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  const toggleItem = (id) => {
    setExcluded((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[500] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      {/* 5-TALAB: BO'LIM TAHRIRLASH OYNASI VA RO'YXAT TEPASIDAGI QIDIRUV INPUTI */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#181D2B] text-slate-100 border border-slate-700/80 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#131722] border-b border-slate-700/80 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-100">Bo'limni tahrirlash (Edit Folder)</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div className="p-4 rounded-xl bg-[#131722] border border-slate-700/80">
            <label className="text-xs font-extrabold text-indigo-400 block mb-1.5">Bo'lim nomi (Folder name)</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-sm font-bold outline-none focus:border-indigo-500"
            />
          </div>

          <div className="p-4 rounded-xl bg-[#131722] border border-slate-700/80">
            <div className="text-xs font-extrabold text-indigo-400 mb-2">Qo'shilgan va Chiqarilgan Chatlar</div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ro'yxatdan o'quvchi yoki guruhni qidiring..."
              className="w-full px-3.5 py-2 mb-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-xs outline-none focus:border-indigo-500"
            />
            <div className="max-h-56 overflow-y-auto flex flex-col gap-1.5">
              {filteredItems.map((it) => {
                const isChecked = !excluded.includes(it.id);
                return (
                  <label
                    key={it.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 hover:border-indigo-500/50 cursor-pointer"
                  >
                    <span className="font-bold text-xs text-slate-200">{it.name}</span>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleItem(it.id)}
                      className="w-4 h-4 accent-indigo-500"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onSave(name, excluded)}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs"
            >
              Saqlash
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
