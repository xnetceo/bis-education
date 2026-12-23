import React, { useEffect, useMemo, useState } from 'react';
import { Download, Monitor, Smartphone, Share, CheckCircle2, X, HelpCircle } from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';

function detectPlatform() {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = String(navigator.userAgent || '').toLowerCase();
  const platform = String(navigator.platform || '').toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (platform.includes('mac') && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (/android/.test(ua)) return 'android';
  if (/win/.test(ua) || /win/.test(platform)) return 'windows';
  if (/mac/.test(ua) || /mac/.test(platform)) return 'macos';
  return 'desktop';
}

const PLATFORM_LABELS = {
  ios: 'iOS (iPhone / iPad)',
  android: 'Android',
  windows: 'Windows (.exe)',
  macos: 'macOS (.dmg)',
  desktop: 'Kompyuter',
};

export default function InstallAppCard({ compact = false }) {
  const detectedOs = useMemo(() => detectPlatform(), []);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [downloads, setDownloads] = useState({});
  const [guidePlatform, setGuidePlatform] = useState(''); // 'ios' | 'android' | 'windows' | 'macos' | ''
  const [hintMsg, setHintMsg] = useState('');

  useEffect(() => {
    try {
      const standalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        window.navigator?.standalone === true;
      setIsStandalone(Boolean(standalone));
      // Switch PWA manifest dynamically to role-specific Blue app
      const pathLow = String(window.location.pathname || '').toLowerCase();
      const manifestHref = pathLow.startsWith('/student')
        ? '/manifest-student.webmanifest'
        : pathLow.startsWith('/parent')
          ? '/manifest-parent.webmanifest'
          : pathLow.startsWith('/director')
            ? '/manifest-director.webmanifest'
            : pathLow.startsWith('/app')
              ? '/manifest-teacher.webmanifest'
              : '';
      if (manifestHref) {
        let link = document.querySelector('link[rel="manifest"]');
        if (link) link.setAttribute('href', manifestHref);
      }
    } catch {
      // ignore
    }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    fetch(resolveApiUrl('/api/public/app-config'))
      .then((r) => r.json())
      .then((d) => {
        if (d?.downloads && typeof d.downloads === 'object') {
          setDownloads(d.downloads);
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const triggerInstallFor = async (os) => {
    setHintMsg('');
    const directUrl = String(downloads?.[os] || '').trim();
    if (directUrl && (/^https?:\/\//i.test(directUrl) || directUrl.startsWith('/api/public/installers/'))) {
      // App Store / TestFlight web pages must open externally; all binary installers download right in-place on this page!
      const isAppleStoreLink = /apps\.apple\.com|testflight\.apple\.com/i.test(directUrl);
      const a = document.createElement('a');
      a.href = directUrl;
      if (isAppleStoreLink) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      } else {
        a.setAttribute('download', '');
        setHintMsg(`${PLATFORM_LABELS[os] || 'Ilova'} yuklab olinmoqda — brauzerning «Yuklamalar» bo'limini tekshiring.`);
      }
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (os === 'ios') {
      setGuidePlatform('ios');
      return;
    }
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        setIsStandalone(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setGuidePlatform(os === 'desktop' ? 'windows' : os);
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const pillStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  return (
    <div className={`rounded-2xl ${compact ? 'p-4' : 'p-5'} space-y-3.5`} style={cardStyle} data-testid="install-app-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--accent-primary)' }}
          >
            {detectedOs === 'ios' || detectedOs === 'android' ? <Smartphone size={18} /> : <Monitor size={18} />}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold">Blue ilovasini o&apos;rnatish</div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              Aniqlangan tizim: <strong>{PLATFORM_LABELS[detectedOs] || 'Qurilma'}</strong>
            </div>
          </div>
        </div>

        {isStandalone ? (
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
            style={{ background: 'rgba(39,166,68,0.14)', color: '#27a644' }}
          >
            <CheckCircle2 size={14} />
            <span>O&apos;rnatilgan</span>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => triggerInstallFor(detectedOs)}
            className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Download size={14} />
            <span>{PLATFORM_LABELS[detectedOs] || 'Ilova'} uchun o&apos;rnatish</span>
          </button>
        )}
      </div>

      {/* All Platforms Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { id: 'android', label: 'Android APK' },
          { id: 'ios', label: 'iOS (iPhone)' },
          { id: 'windows', label: 'Windows' },
          { id: 'macos', label: 'macOS' },
        ].map((p) => {
          const isCurrent = detectedOs === p.id;
          const hasDirect = Boolean(downloads?.[p.id]);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => triggerInstallFor(p.id)}
              className="h-9 px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              style={{
                ...pillStyle,
                borderColor: isCurrent ? 'var(--accent-primary)' : 'var(--border-primary)',
              }}
              title={hasDirect ? `To'g'ridan-to'g'ri yuklash: ${p.label}` : `PWA / qo'llanma: ${p.label}`}
            >
              <Download size={12} />
              <span className="truncate">{p.label}</span>
            </button>
          );
        })}
      </div>

      {hintMsg && (
        <div
          className="rounded-xl px-3 py-2 text-[11.5px] leading-relaxed"
          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
        >
          {hintMsg}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {Object.values(downloads || {}).some(Boolean)
            ? "Yuklash fayli tayyor — qurilmangizni tanlang."
            : "Hozircha to'g'ridan-to'g'ri PWA ilova sifatida o'rnatiladi."}
        </span>
        <button
          type="button"
          onClick={() => setGuidePlatform(detectedOs === 'desktop' ? 'windows' : detectedOs)}
          className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
          style={{ color: 'var(--accent-primary)' }}
        >
          <HelpCircle size={12} />
          <span>Qo&apos;llanma</span>
        </button>
      </div>

      {guidePlatform && (
        <div
          className="fixed inset-0 z-[360] bg-black/55 flex items-center justify-center p-4"
          onClick={() => setGuidePlatform('')}
        >
          <div className="w-full max-w-md rounded-2xl p-5 space-y-3.5" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {PLATFORM_LABELS[guidePlatform] || 'Ilova'} — o&apos;rnatish qo&apos;llanmasi
              </h3>
              <button type="button" onClick={() => setGuidePlatform('')} className="cursor-pointer"><X size={16} /></button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['android', 'ios', 'windows', 'macos'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setGuidePlatform(p)}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: guidePlatform === p ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                    color: guidePlatform === p ? '#FFFFFF' : 'var(--text-secondary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  {p === 'ios' ? 'iOS' : p === 'android' ? 'Android' : p === 'windows' ? 'Windows' : 'macOS'}
                </button>
              ))}
            </div>
            {guidePlatform === 'ios' ? (
              <ol className="space-y-2 text-xs leading-relaxed list-decimal pl-4" style={{ color: 'var(--text-secondary)' }}>
                <li>Saytni <strong>Safari</strong> brauzerida oching.</li>
                <li>Pastdagi <strong className="inline-flex items-center gap-0.5"><Share size={12} /> Ulashish</strong> tugmasini bosing.</li>
                <li><strong>«Asosiy ekranga qo&apos;shish»</strong> (Add to Home Screen) bandini tanlang.</li>
                <li><strong>«Qo&apos;shish»</strong> tugmasini bosing — Blue alohida ilova bo&apos;lib ochiladi.</li>
              </ol>
            ) : guidePlatform === 'android' ? (
              <ol className="space-y-2 text-xs leading-relaxed list-decimal pl-4" style={{ color: 'var(--text-secondary)' }}>
                <li>Saytni <strong>Google Chrome</strong> brauzerida oching.</li>
                <li>Yuqori o&apos;ng burchakdagi <strong>⋮ menyu</strong> tugmasini bosing.</li>
                <li><strong>«Ilovani o&apos;rnatish»</strong> yoki <strong>«Asosiy ekranga qo&apos;shish»</strong> bandini tanlang.</li>
                <li>Admin APK faylini yuklasa, shu tugmadan to&apos;g&apos;ridan-to&apos;g&apos;ri <code>.apk</code> fayl yuklanadi. Keyingi yangilanishlar o&apos;chirmasdan ustiga o&apos;rnatiladi.</li>
              </ol>
            ) : guidePlatform === 'macos' ? (
              <ol className="space-y-2 text-xs leading-relaxed list-decimal pl-4" style={{ color: 'var(--text-secondary)' }}>
                <li><strong>Chrome</strong> da manzil satridagi <strong>⊕ (O&apos;rnatish)</strong> tugmasini bosing (yoki <strong>Safari → File → Add to Dock</strong>).</li>
                <li><strong>«Install»</strong> ni tasdiqlang — Blue Mac Dock&apos;da alohida oyna bo&apos;lib ochiladi.</li>
                <li>Admin <code>.dmg</code> faylini yuklasa, shu tugmadan to&apos;g&apos;ridan-to&apos;g&apos;ri yuklanadi.</li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs leading-relaxed list-decimal pl-4" style={{ color: 'var(--text-secondary)' }}>
                <li>Saytni <strong>Chrome</strong> yoki <strong>Microsoft Edge</strong> brauzerida oching.</li>
                <li>Manzil satrining o&apos;ng chekkasidagi <strong>⊕ (Ilovani o&apos;rnatish)</strong> belgisini bosing.</li>
                <li><strong>«O&apos;rnatish»</strong> ni tasdiqlang — Blue ish stolida (Desktop) va Start menyusida alohida ilova bo&apos;lib chiqadi.</li>
                <li>Admin <code>.exe</code> faylini yuklasa, shu tugmadan yuklanadi. SmartScreen oynasi chiqsa: <strong>Подробнее → Выполнить в любом случае</strong> ni bosing.</li>
              </ol>
            )}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setGuidePlatform('')}
                className="h-9 px-4 rounded-xl text-white text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--accent-primary)' }}
              >
                Tushunarli
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
