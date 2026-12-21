import React, { useEffect, useState, useCallback } from 'react';
import { Loader2, Save, Smartphone, Upload, Trash2, HelpCircle } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';

export default function AdminSettingsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingPlatform, setUploadingPlatform] = useState('');
  const [form, setForm] = useState({
    centerName: 'Blue Education',
    supportPhone: '',
    telegramBotUrl: '',
    instagramUrl: '',
    workingHours: '08:00 – 20:00',
    defaultMonthlyPrice: '550000',
    defaultMinStudents: '4',
    maintenanceMode: false,
    announcementBanner: '',
    appAndroidApkUrl: '',
    appWindowsExeUrl: '',
    appMacosDmgUrl: '',
    appIosUrl: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSettings();
      if (res.settings) {
        setForm({
          ...res.settings,
          defaultMonthlyPrice: String(res.settings.defaultMonthlyPrice || 550000),
          defaultMinStudents: String(res.settings.defaultMinStudents || 4),
        });
      }
    } catch (err) {
      toast.error(err?.message || "Sozlamalarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await adminApi.saveSettings({
        ...form,
        defaultMonthlyPrice: Number(form.defaultMonthlyPrice) || 550000,
        defaultMinStudents: Number(form.defaultMinStudents) || 4,
      });
      toast.success('Platforma sozlamalari saqlandi!', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadInstaller = async (platform, fieldKey, file) => {
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) {
      toast.error("Fayl hajmi 100 MB dan oshmasligi kerak.");
      return;
    }
    setUploadingPlatform(platform);
    try {
      const res = await adminApi.uploadInstaller(platform, file);
      setForm((p) => ({ ...p, [fieldKey]: res.url }));
      toast.success(res.message || 'Fayl yuklandi!', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Yuklashda xatolik.');
    } finally {
      setUploadingPlatform('');
    }
  };

  const handleRemoveInstaller = async (platform, fieldKey) => {
    try {
      await adminApi.deleteInstaller(platform);
      setForm((p) => ({ ...p, [fieldKey]: '' }));
      toast.success('Installer olib tashlandi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Olib tashlashda xatolik.');
    }
  };

  const cardStyle = { background: 'var(--bg-card)', border: '1px solid var(--border-primary)' };
  const inputStyle = { background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' };

  if (loading) {
    return <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-5 max-w-4xl">
      <div className="rounded-xl p-5 space-y-4" style={cardStyle}>
        <h2 className="text-sm font-semibold">Markaz asosiy ma&apos;lumotlari (kod yozmasdan)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>O&apos;quv markaz nomi</label>
            <input type="text" value={form.centerName} onChange={(e) => setForm((p) => ({ ...p, centerName: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Qo&apos;llab-quvvatlash telefoni</label>
            <input type="text" value={form.supportPhone} onChange={(e) => setForm((p) => ({ ...p, supportPhone: e.target.value }))} placeholder="+998 90 123 45 67" className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Telegram bot havolasi</label>
            <input type="url" value={form.telegramBotUrl} onChange={(e) => setForm((p) => ({ ...p, telegramBotUrl: e.target.value }))} placeholder="https://t.me/blue_parents_bot" className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Instagram havolasi</label>
            <input type="url" value={form.instagramUrl} onChange={(e) => setForm((p) => ({ ...p, instagramUrl: e.target.value }))} placeholder="https://instagram.com/..." className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Ish vaqti</label>
            <input type="text" value={form.workingHours} onChange={(e) => setForm((p) => ({ ...p, workingHours: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
          <div>
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Standart oylik narx (so&apos;m)</label>
            <input type="number" value={form.defaultMonthlyPrice} onChange={(e) => setForm((p) => ({ ...p, defaultMonthlyPrice: e.target.value }))} className="w-full h-9 px-3 rounded-lg tabular-nums" style={inputStyle} />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Umumiy e&apos;lon banneri (bo&apos;sh bo&apos;lsa chiqmaydi)</label>
            <input type="text" value={form.announcementBanner} onChange={(e) => setForm((p) => ({ ...p, announcementBanner: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={Boolean(form.maintenanceMode)} onChange={(e) => setForm((p) => ({ ...p, maintenanceMode: e.target.checked }))} />
          <span>Texnik profilaktika rejimi</span>
        </label>
      </div>

      <div className="rounded-xl p-5 space-y-4" style={cardStyle}>
        <div className="flex items-center gap-2">
          <Smartphone size={16} style={{ color: 'var(--accent-primary)' }} />
          <h2 className="text-sm font-semibold">Yuklab olinadigan ilovalar (fayl yuklash yoki havola)</h2>
        </div>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Quyidagi tugmalar orqali tayyor <strong>.apk / .exe / .msi / .dmg / .ipa</strong> faylini kompyuteringizdan to&apos;g&apos;ridan-to&apos;g&apos;ri serverga yuklashingiz (100 MB gacha) yoki tayyor havola kiritishingiz mumkin. Yuklashingiz bilan barcha foydalanuvchilar Kabinetidan darhol yuklab oladi. Fayl yuklanmasa ham, hamma <strong>PWA ilova</strong> sifatida hoziroq o&apos;rnata oladi.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {[
            { platform: 'android', key: 'appAndroidApkUrl', label: 'Android (.apk)', accept: '.apk,.zip', placeholder: 'https://.../blue.apk' },
            { platform: 'windows', key: 'appWindowsExeUrl', label: 'Windows (.exe / .msi)', accept: '.exe,.msi,.zip', placeholder: 'https://.../Blue-Setup.exe' },
            { platform: 'macos', key: 'appMacosDmgUrl', label: 'macOS (.dmg / .pkg)', accept: '.dmg,.pkg,.zip', placeholder: 'https://.../Blue.dmg' },
            { platform: 'ios', key: 'appIosUrl', label: 'iOS (App Store / TestFlight / .ipa)', accept: '.ipa,.zip', placeholder: 'https://testflight.apple.com/...' },
          ].map((item) => {
            const isUploading = uploadingPlatform === item.platform;
            const currentVal = form[item.key] || '';
            return (
              <div key={item.platform} className="rounded-xl p-3 space-y-2" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{item.label}</span>
                  <div className="flex items-center gap-1.5">
                    <label
                      className="h-7 px-2.5 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--accent-primary)', opacity: isUploading ? 0.6 : 1 }}
                    >
                      {isUploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                      <span>{isUploading ? 'Yuklanmoqda...' : 'Fayl yuklash'}</span>
                      <input
                        type="file"
                        accept={item.accept}
                        className="hidden"
                        disabled={isUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) handleUploadInstaller(item.platform, item.key, f);
                        }}
                      />
                    </label>
                    {currentVal && (
                      <button
                        type="button"
                        onClick={() => handleRemoveInstaller(item.platform, item.key)}
                        className="h-7 w-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
                        style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}
                        title="Olib tashlash"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  value={currentVal}
                  onChange={(e) => setForm((p) => ({ ...p, [item.key]: e.target.value }))}
                  placeholder={item.placeholder}
                  className="w-full h-9 px-3 rounded-lg text-xs"
                  style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />
              </div>
            );
          })}
        </div>

        {/* Step-by-step Uzbek Guide */}
        <div className="rounded-xl p-4 space-y-2.5 text-xs leading-relaxed" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}>
          <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <HelpCircle size={14} style={{ color: 'var(--accent-primary)' }} />
            <span>Qo&apos;llanma: O&apos;rnatish fayllarini qayerdan olish va qanday ulash kerak?</span>
          </div>
          <ol className="list-decimal pl-4 space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
            <li><strong>Eng oson yo&apos;l (hoziroq tayyor):</strong> Hech narsa yuklamasangiz ham hamma Kabinetdan bir bosishda <strong>PWA ilova</strong> qilib o&apos;rnata oladi (Android Chrome, Windows/macOS Chrome-Edge, iPhone Safari → «Asosiy ekranga qo&apos;shish»).</li>
            <li><strong>Android (.apk) tayyorlash:</strong> Loyiha papkasida <code>npx cap sync android</code> va Android Studio&apos;da <em>Build → Build APK(s)</em> qilinadi. Chiqqan <code>app-debug.apk</code> yoki <code>app-release.apk</code> faylini yuqoridagi <strong>Android → Fayl yuklash</strong> tugmasidan yuklang.</li>
            <li><strong>Windows (.exe) / macOS (.dmg) tayyorlash:</strong> Kompyuteringizda (Rust + Node o&apos;rnatilgan) <code>npm run desktop:build</code> buyrug&apos;ini ishlating. Chiqqan <code>.exe</code> / <code>.msi</code> / <code>.dmg</code> faylini shu yerga yuklang.</li>
            <li><strong>iOS (iPhone):</strong> Apple qoidasi bo&apos;yicha iPhone to&apos;g&apos;ridan-to&apos;g&apos;ri <code>.ipa</code> o&apos;rnatmaydi — odatda <strong>TestFlight / App Store</strong> havolasini qo&apos;ying yoki foydalanuvchilar Safari qo&apos;llanmasi orqali o&apos;rnatsin.</li>
            <li>Fayl yuklangach serverda doimiy Docker xotirasida (<code>blue_app_uploads</code>) saqlanadi va qayta ishga tushganda ham o&apos;chib ketmaydi.</li>
          </ol>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="h-10 px-5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'var(--accent-primary)' }}
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          <span>Barcha sozlamalarni saqlash</span>
        </button>
      </div>
    </form>
  );
}

