import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Palette,
  Pipette,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  COLOR_THEMES,
  DEFAULT_CHAT_SETTINGS,
  SOLID_COLOR_PRESETS,
  WALLPAPER_PRESETS,
} from '../messengerConstants';
import { uploadPlatformFile } from '../../../services/nvidiaAiService';

function hexToRgbString(hex) {
  const clean = String(hex || '#b1e0fa').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '177, 224, 250';
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r}, ${g}, ${b}`;
}

function hslToHex(h, s, l) {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n) =>
    lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

/**
 * Chap panel ichida ochiladigan Umumiy sozlamalar / Chat fon rasmi / Rang tanlash oynasi
 * (Screenshots 4, 5, 6, 7, 8 uslubida)
 */
export function ChatSettingsSubview({
  settings,
  onUpdateSettings,
  chatTheme,
  onChangeChatTheme,
  onBack,
  onToast,
}) {
  const [subScreen, setSubScreen] = useState('main'); // 'main' | 'wallpaper' | 'colorPicker'
  const [hue, setHue] = useState(202);
  const [satPos, setSatPos] = useState({ x: 82, y: 12 }); // % inside 2D picker
  const [hexInput, setHexInput] = useState(settings?.customHex || '#b1e0fa');
  const [rgbInput, setRgbInput] = useState(() => hexToRgbString(settings?.customHex || '#b1e0fa'));

  const wpFileInputRef = useRef(null);
  const satBoxRef = useRef(null);

  const safeFont = settings?.fontSize ?? 15;
  const activeColorThemeId =
    settings?.colorThemeId || (chatTheme === 'day' ? 'diamond_day' : 'classic_dark');
  const activeRadio =
    settings?.themeRadioMode || (chatTheme === 'day' ? 'kun' : 'system');

  useEffect(() => {
    const hVal = settings?.customHex || '#b1e0fa';
    setHexInput(hVal);
    setRgbInput(hexToRgbString(hVal));
  }, [settings?.customHex]);

  const applyVisualTheme = (themeObj, customRadio) => {
    if (!themeObj) return;
    onChangeChatTheme(themeObj.mode === 'day' ? 'day' : 'slate');
    onUpdateSettings({
      ...settings,
      colorThemeId: themeObj.id,
      themeRadioMode: customRadio || themeObj.radioGroup || (themeObj.mode === 'day' ? 'kun' : 'tun'),
      wallpaperType: 'theme',
      wallpaperValue: themeObj.wallpaper,
      bubbleMine: themeObj.bubbleMine,
      bubbleMineText: themeObj.bubbleMineText,
      bubbleTheirs: themeObj.bubbleTheirs,
      bubbleTheirsText: themeObj.bubbleTheirsText,
      headerBg: themeObj.headerBg,
      inputBg: themeObj.inputBg,
      accentColor: themeObj.accent,
    });
  };

  const handleSelectRadioMode = (radioKey) => {
    let targetTheme = COLOR_THEMES.find((t) => t.id === activeColorThemeId);
    if (radioKey === 'kun') {
      targetTheme = COLOR_THEMES.find((t) => t.id === 'diamond_day') || COLOR_THEMES[4];
    } else if (radioKey === 'day') {
      targetTheme = COLOR_THEMES.find((t) => t.id === 'sky_day') || COLOR_THEMES[3];
    } else if (radioKey === 'tun') {
      targetTheme = COLOR_THEMES.find((t) => t.id === 'duck_dark') || COLOR_THEMES[1];
    } else if (radioKey === 'dark' || radioKey === 'system') {
      targetTheme = COLOR_THEMES.find((t) => t.id === 'classic_dark') || COLOR_THEMES[0];
    }
    applyVisualTheme(targetTheme, radioKey);
  };

  const handleUploadWallpaperFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast?.('Faqat rasm faylini tanlang');
      return;
    }
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name || 'wallpaper.png',
        mimeType: file.type || 'image/png',
        bucket: 'bis-chat-media',
      });
      if (uploaded?.url) {
        onUpdateSettings({
          ...settings,
          wallpaperType: 'custom',
          wallpaperValue: `url("${uploaded.url}") center / cover no-repeat`,
        });
      }
    } catch {
      onToast?.('Fon rasmini yuklab bo‘lmadi');
    }
  };

  const handleResetWallpaper = () => {
    const defaultTheme =
      COLOR_THEMES.find((t) => t.id === activeColorThemeId) || COLOR_THEMES[0];
    onUpdateSettings({
      ...DEFAULT_CHAT_SETTINGS,
      fontSize: safeFont,
      colorThemeId: defaultTheme.id,
      wallpaperType: 'theme',
      wallpaperValue: defaultTheme.wallpaper,
      blurWallpaper: false,
    });
    onToast?.('Chat fon rasmi asliga qaytarildi');
  };

  const applyCustomHexColor = (hexVal) => {
    const cleanHex = hexVal.startsWith('#') ? hexVal : `#${hexVal}`;
    setHexInput(cleanHex);
    setRgbInput(hexToRgbString(cleanHex));
    onUpdateSettings({
      ...settings,
      customHex: cleanHex,
      wallpaperType: 'solid',
      wallpaperValue: cleanHex,
    });
  };

  const handlePickFrom2DBox = (clientX, clientY) => {
    const box = satBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const yPct = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    setSatPos({ x: xPct, y: yPct });
    const lightness = Math.max(12, Math.min(92, Math.round(92 - yPct * 0.78)));
    const saturation = Math.max(15, Math.min(96, xPct));
    const computedHex = hslToHex(hue, saturation, lightness);
    applyCustomHexColor(computedHex);
  };

  // ==================== 2-EKRAN: CHAT FON RASMI (Screenshot 4) ====================
  if (subScreen === 'wallpaper') {
    return (
      <div id="leftPanelSubView" className="left-panel-subview open tg-settings-panel">
        <div className="tg-settings-topbar">
          <button
            type="button"
            className="tg-settings-back-btn"
            onClick={() => setSubScreen('main')}
            aria-label="Orqaga"
          >
            <ArrowLeft size={20} />
          </button>
          <h3 className="tg-settings-top-title">Chat fon rasmi</h3>
        </div>

        <div className="tg-settings-scroll">
          <div className="tg-settings-card">
            <button
              type="button"
              onClick={() => wpFileInputRef.current?.click()}
              className="tg-wp-action-row"
            >
              <Camera size={20} className="tg-wp-action-icon" />
              <span>Fon rasmi yuklash</span>
            </button>
            <input
              ref={wpFileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.gif,image/*"
              className="hidden"
              onChange={handleUploadWallpaperFile}
            />

            <button
              type="button"
              onClick={() => setSubScreen('colorPicker')}
              className="tg-wp-action-row"
            >
              <Pipette size={20} className="tg-wp-action-icon" />
              <span>Rang tanlash</span>
            </button>

            <button
              type="button"
              onClick={handleResetWallpaper}
              className="tg-wp-action-row"
            >
              <Star size={20} className="tg-wp-action-icon" />
              <span>Asliga qaytarish</span>
            </button>

            <label className="tg-wp-action-row justify-between">
              <span className="opacity-75">Fon rasmini xiralashtirish</span>
              <input
                type="checkbox"
                checked={Boolean(settings?.blurWallpaper)}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    blurWallpaper: e.target.checked,
                  })
                }
                className="tg-ios-switch"
              />
            </label>
          </div>

          {/* 3 ustunli Fon rasmlari setkasi (Screenshot 4) */}
          <div className="tg-wp-presets-grid">
            {WALLPAPER_PRESETS.map((wp) => {
              const isSelected =
                settings?.wallpaperType === 'preset' && settings?.wallpaperValue === wp.css;
              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({
                      ...settings,
                      wallpaperType: 'preset',
                      wallpaperValue: wp.css,
                    });
                  }}
                  style={{ background: wp.css }}
                  className={`tg-wp-preset-tile ${isSelected ? 'active' : ''}`}
                  title={wp.label}
                >
                  <span className="tg-wp-doodle-overlay" />
                  {isSelected && (
                    <span className="tg-wp-check-badge">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 3-EKRAN: RANG TANLASH (Screenshot 5) ====================
  if (subScreen === 'colorPicker') {
    return (
      <div id="leftPanelSubView" className="left-panel-subview open tg-settings-panel">
        <div className="tg-settings-topbar">
          <button
            type="button"
            className="tg-settings-back-btn"
            onClick={() => setSubScreen('wallpaper')}
            aria-label="Orqaga"
          >
            <ArrowLeft size={20} />
          </button>
          <h3 className="tg-settings-top-title">Rang tanlash</h3>
        </div>

        <div className="tg-settings-scroll">
          <div className="tg-settings-card p-3.5">
            {/* 2D Saturation / Value Box */}
            <div
              ref={satBoxRef}
              onClick={(e) => handlePickFrom2DBox(e.clientX, e.clientY)}
              style={{
                background: `linear-gradient(to bottom, transparent, #000000), linear-gradient(to right, #ffffff, hsl(${hue}, 100%, 50%))`,
              }}
              className="tg-color-2d-spectrum"
            >
              <span
                style={{
                  left: `${satPos.x}%`,
                  top: `${satPos.y}%`,
                  backgroundColor: hexInput,
                }}
                className="tg-color-2d-thumb"
              />
            </div>

            {/* Rainbow Hue Slider */}
            <div className="mt-4">
              <input
                type="range"
                min={0}
                max={360}
                value={hue}
                onChange={(e) => {
                  const nextHue = Number(e.target.value);
                  setHue(nextHue);
                  const lightness = Math.max(12, Math.min(92, Math.round(92 - satPos.y * 0.78)));
                  const saturation = Math.max(15, Math.min(96, satPos.x));
                  applyCustomHexColor(hslToHex(nextHue, saturation, lightness));
                }}
                className="tg-hue-rainbow-slider"
              />
            </div>

            {/* O'n oltilik & RGB inputs */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="tg-color-field-box">
                <span className="tg-color-field-label">O&apos;n oltilik</span>
                <input
                  type="text"
                  value={hexInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setHexInput(val);
                    if (/^#?[0-9A-Fa-f]{6}$/.test(val.trim())) {
                      applyCustomHexColor(val.trim());
                    }
                  }}
                  className="tg-color-field-input"
                />
              </div>

              <div className="tg-color-field-box">
                <span className="tg-color-field-label">RGB</span>
                <input
                  type="text"
                  value={rgbInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRgbInput(val);
                    const parts = val.split(',').map((n) => parseInt(n.trim(), 10));
                    if (
                      parts.length === 3 &&
                      parts.every((n) => !Number.isNaN(n) && n >= 0 && n <= 255)
                    ) {
                      const hex = `#${parts
                        .map((n) => n.toString(16).padStart(2, '0'))
                        .join('')}`;
                      applyCustomHexColor(hex);
                    }
                  }}
                  className="tg-color-field-input"
                />
              </div>
            </div>
          </div>

          {/* 3 ustunli tayyor ranglar setkasi (Screenshot 5) */}
          <div className="tg-solid-colors-grid">
            {SOLID_COLOR_PRESETS.map((colorHex) => {
              const isSelected =
                settings?.wallpaperType === 'solid' &&
                String(settings?.wallpaperValue).toLowerCase() === colorHex.toLowerCase();
              return (
                <button
                  key={colorHex}
                  type="button"
                  onClick={() => applyCustomHexColor(colorHex)}
                  style={{ backgroundColor: colorHex }}
                  className={`tg-solid-color-tile ${isSelected ? 'active' : ''}`}
                >
                  {isSelected && (
                    <span className="tg-wp-check-badge">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 1-EKRAN: UMUMIY SOZLAMALAR (Screenshots 6, 7, 8) ====================
  return (
    <div id="leftPanelSubView" className="left-panel-subview open tg-settings-panel">
      <div className="tg-settings-topbar">
        <button
          type="button"
          className="tg-settings-back-btn"
          onClick={onBack}
          title="Orqaga"
          aria-label="Orqaga"
        >
          <ArrowLeft size={20} />
        </button>
        <h3 className="tg-settings-top-title">Umumiy sozlamalar</h3>
      </div>

      <div className="tg-settings-scroll">
        {/* 1-KARTA: Sozlamalar */}
        <div className="tg-settings-card p-4">
          <div className="tg-settings-section-heading">Sozlamalar</div>

          {/* Xabar matni o'lchami */}
          <div className="mt-3 mb-3">
            <div className="flex items-center justify-between text-[14.5px] font-medium">
              <span>Xabar matni o&apos;lchami</span>
              <span className="font-bold opacity-70">{safeFont}</span>
            </div>
            <input
              type="range"
              min={12}
              max={20}
              value={safeFont}
              onChange={(e) =>
                onUpdateSettings({ ...settings, fontSize: Number(e.target.value) })
              }
              className="tg-font-range-slider mt-3 w-full cursor-pointer"
            />
          </div>

          {/* Chat fon rasmi */}
          <button
            type="button"
            onClick={() => setSubScreen('wallpaper')}
            className="tg-settings-menu-row"
          >
            <span className="tg-settings-circle-icon bg-[#F59E0B]">
              <Palette size={18} className="text-white" />
            </span>
            <span className="flex-1 text-left text-[14.5px] font-medium">
              Chat fon rasmi
            </span>
          </button>

          {/* Quvvat tejash */}
          <button
            type="button"
            onClick={() => {
              const nextPower = !settings?.powerSaving;
              onUpdateSettings({
                ...settings,
                powerSaving: nextPower,
                animations: !nextPower,
              });
              onToast?.(
                nextPower ? 'Quvvat tejash rejimi yoqildi' : "Quvvat tejash rejimi o'chirildi"
              );
            }}
            className="tg-settings-menu-row"
          >
            <span className="tg-settings-circle-icon bg-[#8B5CF6]">
              <Sparkles size={18} className="text-white" />
            </span>
            <span className="min-w-0 flex-1 truncate text-left text-[14.5px] font-medium">
              Quvvat tejash
            </span>
            <span className="shrink-0 text-[13.5px] opacity-55">
              {settings?.powerSaving ? 'Yoqilgan' : 'Faolsizlantirilgan'}
            </span>
          </button>
        </div>

        {/* 2-KARTA: Rangli mavzu (Vizual kartochkalar + Radio tugmalar) */}
        <div className="tg-settings-card p-4">
          <div className="tg-settings-section-heading">Rangli mavzu</div>

          {/* Gorizontal suriladigan vizual mini-chat kartochkalari */}
          <div className="tg-theme-cards-strip">
            {COLOR_THEMES.map((themeItem) => {
              const isSelected = activeColorThemeId === themeItem.id;
              return (
                <button
                  key={themeItem.id}
                  type="button"
                  onClick={() => applyVisualTheme(themeItem)}
                  style={{ background: themeItem.previewBg }}
                  className={`tg-mini-theme-card ${isSelected ? 'active' : ''}`}
                  title={themeItem.name}
                >
                  <span
                    style={{ background: themeItem.bubbleMine }}
                    className="tg-mini-bubble-mine"
                  />
                  <span
                    style={{ background: themeItem.bubbleTheirs }}
                    className="tg-mini-bubble-theirs"
                  />
                  <span className="tg-mini-theme-emoji">{themeItem.emoji}</span>
                </button>
              );
            })}
          </div>

          {/* 5 ta Radio tanlov qatori (Kun, Tun, Day, Dark, Standart tizim) */}
          <div className="mt-3 flex flex-col gap-1">
            {[
              { id: 'kun', label: 'Kun' },
              { id: 'tun', label: 'Tun' },
              { id: 'day', label: 'Day' },
              { id: 'dark', label: 'Dark' },
              { id: 'system', label: 'Standart tizim' },
            ].map((item) => {
              const checked = activeRadio === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectRadioMode(item.id)}
                  className={`tg-theme-radio-row ${checked ? 'active' : ''}`}
                >
                  <span className={`tg-radio-circle ${checked ? 'checked' : ''}`}>
                    {checked && <span className="tg-radio-dot" />}
                  </span>
                  <span className="text-[14.5px] font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>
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
    <div id="leftPanelSubView" className="left-panel-subview open tg-settings-panel">
      <div className="tg-settings-topbar">
        <button
          type="button"
          className="tg-settings-back-btn"
          onClick={onBack}
          title="Orqaga"
          aria-label="Orqaga"
        >
          <ArrowLeft size={20} />
        </button>
        <h3 className="tg-settings-top-title">Bo&apos;limni tahrirlash</h3>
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
