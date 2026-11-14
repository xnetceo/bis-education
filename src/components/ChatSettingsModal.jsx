import React from "react";
import { Sun, Moon, X } from "lucide-react";

export default function ChatSettingsModal({
  isOpen,
  onClose,
  isDark,
  onChangeTheme,
  customStyles,
  onChangeStyle,
  onResetStyle
}) {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[500] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      {/* 1-TALAB: TO'Q RANGLI (DARK-THEME) IXCHAM MARKAZIY MODAL VA JONLI CSS VARIABLES */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#181D2B] text-slate-100 border border-slate-700/80 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#131722] border-b border-slate-700/80 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-100">Chat Sozlamalari va Tashqi Ko'rinish</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5">
          <div className="p-3.5 rounded-xl bg-[#131722] border border-slate-700/80">
            <div className="text-xs font-extrabold text-indigo-400 mb-2.5">1. Chat Rejimi (Kun va Tun)</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme(false)}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl font-bold text-xs ${
                  !isDark ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300 border border-slate-700"
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Tongi Akademik</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme(true)}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl font-bold text-xs ${
                  isDark ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300 border border-slate-700"
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Tungi Slate (Dark)</span>
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131722] border border-slate-700/80">
            <div className="text-xs font-extrabold text-indigo-400 mb-2.5">2. Xabar va Yozuvlar Kattaligi</div>
            <div className="grid grid-cols-4 gap-2">
              {["12px", "13.5px", "15.5px", "17.5px"].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onChangeStyle("fontSize", sz)}
                  className={`py-2 rounded-lg font-bold text-xs border ${
                    customStyles.fontSize === sz
                      ? "bg-indigo-600 text-white border-indigo-500"
                      : "bg-slate-800 text-slate-200 border-slate-700 hover:bg-indigo-600"
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131722] border border-slate-700/80">
            <div className="text-xs font-extrabold text-indigo-400 mb-2.5">3. Jonli Ranglar Palitrasi</div>
            <div className="grid grid-cols-3 gap-2.5 items-center mb-3">
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-300 cursor-pointer">
                <span>Orqa fon:</span>
                <input
                  type="color"
                  value={customStyles.bgColor || "#131722"}
                  onChange={(e) => onChangeStyle("bgColor", e.target.value)}
                  className="w-full h-8 rounded border border-slate-600 bg-slate-900 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-300 cursor-pointer">
                <span>Xabar qutisi:</span>
                <input
                  type="color"
                  value={customStyles.bubbleColor || "#4338CA"}
                  onChange={(e) => onChangeStyle("bubbleColor", e.target.value)}
                  className="w-full h-8 rounded border border-slate-600 bg-slate-900 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-300 cursor-pointer">
                <span>Matn rangi:</span>
                <input
                  type="color"
                  value={customStyles.textColor || "#F8FAFC"}
                  onChange={(e) => onChangeStyle("textColor", e.target.value)}
                  className="w-full h-8 rounded border border-slate-600 bg-slate-900 cursor-pointer"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={onResetStyle}
              className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700"
            >
              Standart holatga qaytarish
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
