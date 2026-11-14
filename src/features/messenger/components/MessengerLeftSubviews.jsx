import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Palette, RotateCcw, Sliders, Sparkles } from 'lucide-react';
import { DEFAULT_CHAT_SETTINGS } from '../messengerConstants';

/**
 * Chap panel ichida ochiladigan Chat sozlamalari oynasi (#leftPanelSubView)
 */
export function ChatSettingsSubview({
  settings,
  onUpdateSettings,
  chatTheme,
  onChangeChatTheme,
  onBack,
  onToast,
}) {
  const safeFont = settings?.fontSize ?? 15;

  const handleResetColors = () => {
    onUpdateSettings({
      ...DEFAULT_CHAT_SETTINGS,
      fontSize: safeFont,
      powerSaving: settings?.powerSaving ?? false,
    });
    onToast?.('Barcha chat ranglari asl holatiga qaytarildi');
  };

  return (
    <div id="leftPanelSubView" className="left-panel-subview open">
      <div className="left-subview-header">
        <button
          type="button"
          className="left-back-arrow-btn"
          onClick={onBack}
          title="Orqaga"
          aria-label="Orqaga"
        >
          <ArrowLeft size={17} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-bold">Chat sozlamalari</div>
          <div className="text-[11px] opacity-65">Ko'rinish, shrift va ranglar</div>
        </div>
      </div>

      <div className="flex flex-col gap-4 p-4">
        {/* Mavzu tanlash */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider opacity-70">
            <Sparkles size={13} />
            <span>Mavzu (Theme)</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangeChatTheme('slate')}
              className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-[12.5px] font-bold transition ${
                chatTheme === 'slate'
                  ? 'border-[#8774E1] bg-[#8774E1]/20 text-white'
                  : 'border-slate-500/25 bg-transparent opacity-80 hover:opacity-100'
              }`}
            >
              <span>Tungi (Slate)</span>
              {chatTheme === 'slate' && <Check size={14} className="text-[#8774E1]" />}
            </button>
            <button
              type="button"
              onClick={() => onChangeChatTheme('day')}
              className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-[12.5px] font-bold transition ${
                chatTheme === 'day'
                  ? 'border-[#3390EC] bg-[#3390EC]/15 text-[#3390EC]'
                  : 'border-slate-500/25 bg-transparent opacity-80 hover:opacity-100'
              }`}
            >
              <span>Kunduzgi (Day)</span>
              {chatTheme === 'day' && <Check size={14} className="text-[#3390EC]" />}
            </button>
          </div>
        </div>

        {/* Matn o'lchami */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-500/20 p-3">
          <div className="flex items-center justify-between text-[12px] font-bold">
            <span className="flex items-center gap-1.5">
              <Sliders size={13} />
              <span>Matn hajmi</span>
            </span>
            <span className="text-[#8774E1]">{safeFont}px</span>
          </div>
          <input
            type="range"
            min={12}
            max={20}
            value={safeFont}
            onChange={(e) => onUpdateSettings({ ...settings, fontSize: Number(e.target.value) })}
            className="w-full accent-[#8774E1] cursor-pointer"
          />
          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {[
              { label: '13px', val: 13 },
              { label: '15px', val: 15 },
              { label: '17px', val: 17 },
              { label: '19px', val: 19 },
            ].map((item) => (
              <button
                key={item.val}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, fontSize: item.val })}
                className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                  safeFont === item.val
                    ? 'bg-[#8774E1] text-white'
                    : 'bg-slate-500/15 opacity-80 hover:opacity-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Energiyani tejash */}
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-500/20 p-3">
          <div>
            <div className="text-[12.5px] font-bold">Energiyani tejash</div>
            <div className="text-[11px] opacity-65">Animatsiya va blur effektini kamaytirish</div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(settings?.powerSaving)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                powerSaving: e.target.checked,
                animations: !e.target.checked,
              })
            }
            className="h-4 w-4 accent-[#8774E1]"
          />
        </label>

        {/* Maxsus ranglar */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-slate-500/20 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-bold">
              <Palette size={13} />
              <span>Maxsus pufak ranglari</span>
            </span>
            <button
              type="button"
              onClick={handleResetColors}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#8774E1] hover:bg-[#8774E1]/15"
            >
              <RotateCcw size={12} />
              <span>Tiklash</span>
            </button>
          </div>

          {[
            { key: 'bubbleMine', label: 'Mening xabarim', fallback: '#766AC8' },
            { key: 'bubbleTheirs', label: 'Boshqalar xabari', fallback: '#212121' },
            { key: 'headerBg', label: 'Yuqori panel', fallback: '#212121' },
            { key: 'inputBg', label: 'Yozish maydoni', fallback: '#212121' },
          ].map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="opacity-85">{row.label}</span>
              <input
                type="color"
                value={settings?.[row.key] || row.fallback}
                onChange={(e) => onUpdateSettings({ ...settings, [row.key]: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-slate-500/30 bg-transparent p-0.5"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Chap panel ichida ochiladigan Bo'lim (Folder) tahrirlash oynasi (#leftPanelSubView)
 */
export function FolderEditSubview({
  folderKey,
  folderConfig,
  allItems,
  onSave,
  onBack,
}) {
  const [name, setName] = useState(folderConfig?.name || '');
  const [excluded, setExcluded] = useState(() => folderConfig?.excluded || []);

  useEffect(() => {
    setName(folderConfig?.name || '');
    setExcluded(folderConfig?.excluded || []);
  }, [folderKey, folderConfig]);

  const toggleItem = (id) => {
    setExcluded((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(folderKey, name.trim() || folderConfig?.name, excluded);
    onBack();
  };

  return (
    <div id="leftPanelSubView" className="left-panel-subview open">
      <div className="left-subview-header">
        <button
          type="button"
          className="left-back-arrow-btn"
          onClick={onBack}
          title="Orqaga"
          aria-label="Orqaga"
        >
          <ArrowLeft size={17} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-bold">Bo&apos;limni tahrirlash</div>
          <div className="text-[11px] opacity-65">Nomi va ko&apos;rinadigan chatlar</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-[11.5px] font-bold opacity-75">Bo&apos;lim nomi</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Bo'lim nomi..."
            className="w-full rounded-xl border border-slate-500/25 bg-slate-500/10 px-3 py-2 text-[13px] outline-none focus:border-[#8774E1]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11.5px] font-bold opacity-75">
            <span>Chatlar ({allItems.length - excluded.length}/{allItems.length})</span>
            {excluded.length > 0 && (
              <button
                type="button"
                onClick={() => setExcluded([])}
                className="text-[11px] font-bold text-[#8774E1] hover:underline"
              >
                Barchasini yoqish
              </button>
            )}
          </div>
          <div className="flex max-h-[320px] flex-col gap-1 overflow-y-auto pr-1">
            {allItems.map((item) => {
              const included = !excluded.includes(item.id);
              return (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-500/15 px-3 py-2 text-[12.5px] hover:border-[#8774E1]/50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{item.title}</div>
                    <div className="truncate text-[11px] opacity-60">{item.sub}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={included}
                    onChange={() => toggleItem(item.id)}
                    className="h-4 w-4 accent-[#8774E1]"
                  />
                </label>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          className="mt-1 w-full rounded-xl bg-[#8774E1] py-2.5 text-[13px] font-bold text-white shadow transition hover:bg-[#7663D7]"
        >
          Saqlash
        </button>
      </form>
    </div>
  );
}

