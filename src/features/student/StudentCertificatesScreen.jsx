import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  ShieldCheck,
  Loader2,
  Clock,
} from 'lucide-react';
import { studentBattleApi } from '../../services/studentBattleApi';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';

const FALLBACK_LEVELS = [
  {
    levelName: 'Beginner',
    cefr: 'A1',
    subtitleUz: 'Ingliz tilining poydevori va kundalik muloqot',
    order: 1,
    status: 'issued',
    progressPct: 100,
    certificate: {
      id: 'preview-beg',
      studentId: 'me',
      studentName: "O'quvchi",
      levelName: 'Beginner',
      scorePct: 96,
      certificateCode: 'BLUE-2026-A1B9K',
      teacherName: 'Blue Academic Board',
      centerName: 'Blue',
      issuedAt: new Date().toISOString(),
    },
  },
  {
    levelName: 'Elementary',
    cefr: 'A2',
    subtitleUz: 'Asosiy zamonlar, matn tushunish va erkin gapirish',
    order: 2,
    status: 'in_progress',
    progressPct: 68,
    certificate: null,
  },
  {
    levelName: 'Pre-Intermediate',
    cefr: 'B1-',
    subtitleUz: 'Murakkab gaplar, mustaqil yozish va tinglab tushunish',
    order: 3,
    status: 'locked',
    progressPct: 0,
    certificate: null,
  },
  {
    levelName: 'Intermediate',
    cefr: 'B1+',
    subtitleUz: 'Akademik va kasbiy muhitda ishonchli muloqot',
    order: 4,
    status: 'locked',
    progressPct: 0,
    certificate: null,
  },
  {
    levelName: 'Upper-Intermediate',
    cefr: 'B2',
    subtitleUz: 'Ravon nutq, tahliliy insho va boy lug‘at zaxirasi',
    order: 5,
    status: 'locked',
    progressPct: 0,
    certificate: null,
  },
  {
    levelName: 'IELTS',
    cefr: 'B2–C1',
    subtitleUz: 'Xalqaro IELTS imtihoni uchun mukammal tayyorgarlik',
    order: 6,
    status: 'locked',
    progressPct: 0,
    certificate: null,
  },
];

function formatDiplomaDate(iso) {
  try {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '2026';
  }
}

/**
 * Renders a crisp high-DPI (2400x1700) official Blue international academic diploma
 * onto an offscreen HTML5 Canvas and returns a PNG data URL.
 */
function renderDiplomaCanvasDataUrl(cert, cefr = 'A1') {
  const width = 2400;
  const height = 1700;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Ivory archival diploma paper
  ctx.fillStyle = '#FDFCF8';
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric guilloche corner watermarks (calm, refined, zero cheesy clutter)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.04)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i += 1) {
    ctx.strokeRect(48 + i * 10, 48 + i * 10, width - (96 + i * 20), height - (96 + i * 20));
  }

  // Outer Navy Academic Border
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 10;
  ctx.strokeRect(64, 64, width - 128, height - 128);

  // Inner Fine Gold-Slate Double Frame
  ctx.strokeStyle = '#B08D57';
  ctx.lineWidth = 3;
  ctx.strokeRect(86, 86, width - 172, height - 172);

  // Top Blue Brand Crest Bar
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(width / 2 - 48, 134, 96, 6);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 40px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BLUE EDUCATION', width / 2, 206);

  ctx.fillStyle = '#475569';
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.fillText('ACADEMIC ENGLISH LANGUAGE INSTITUTION', width / 2, 248);

  // Main Diploma Heading
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 76px Georgia, "Times New Roman", serif';
  ctx.fillText('CERTIFICATE OF ACHIEVEMENT', width / 2, 390);

  ctx.fillStyle = '#B08D57';
  ctx.fillRect(width / 2 - 180, 424, 360, 3);

  ctx.fillStyle = '#475569';
  ctx.font = '500 28px Georgia, "Times New Roman", serif';
  ctx.fillText('This official academic diploma certifies that', width / 2, 515);

  // Student Full Name
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 84px Georgia, "Times New Roman", serif';
  ctx.fillText(cert.studentName || "O'quvchi", width / 2, 645);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 480, 682);
  ctx.lineTo(width / 2 + 480, 682);
  ctx.stroke();

  // Level Achievement Copy
  ctx.fillStyle = '#334155';
  ctx.font = '400 32px Inter, system-ui, sans-serif';
  ctx.fillText(
    'has successfully completed the curriculum and passed the final assessment for',
    width / 2,
    766
  );

  // Level Pill Box
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(width / 2 - 420, 816, 840, 114);
  ctx.strokeStyle = '#B08D57';
  ctx.lineWidth = 3;
  ctx.strokeRect(width / 2 - 414, 822, 828, 102);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 46px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  ctx.fillText(`${cert.levelName.toUpperCase()}  ·  CEFR ${cefr}`, width / 2, 889);

  // Score & Date Metadata
  ctx.fillStyle = '#0F172A';
  ctx.font = '600 30px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Final Assessment Score: ${cert.scorePct}%    |    Issued: ${formatDiplomaDate(cert.issuedAt)}`,
    width / 2,
    1026
  );

  // Official Seal (Left-Center Subtle Circular Academic Stamp)
  const sealX = width / 2;
  const sealY = 1235;
  ctx.beginPath();
  ctx.arc(sealX, sealY, 96, 0, Math.PI * 2);
  ctx.strokeStyle = '#1E3A8A';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(sealX, sealY, 82, 0, Math.PI * 2);
  ctx.strokeStyle = '#B08D57';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#1E3A8A';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText('BLUE', sealX, sealY - 10);
  ctx.font = '600 16px Inter, system-ui, sans-serif';
  ctx.fillText('VERIFIED SEAL', sealX, sealY + 18);
  ctx.fillText('2026', sealX, sealY + 42);

  // Signatures (Left: Academic Teacher, Right: Director / Center)
  ctx.textAlign = 'center';
  const leftSigX = 520;
  const rightSigX = width - 520;
  const sigLineY = 1300;

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(leftSigX - 220, sigLineY);
  ctx.lineTo(leftSigX + 220, sigLineY);
  ctx.moveTo(rightSigX - 220, sigLineY);
  ctx.lineTo(rightSigX + 220, sigLineY);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'italic 36px Georgia, "Times New Roman", serif';
  ctx.fillText(cert.teacherName || 'Blue Academic Board', leftSigX, sigLineY - 22);
  ctx.fillText(`${cert.centerName || 'Blue'} Directorate`, rightSigX, sigLineY - 22);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 20px Inter, system-ui, sans-serif';
  ctx.fillText('ACADEMIC INSTRUCTOR', leftSigX, sigLineY + 36);
  ctx.fillText('CENTER DIRECTORATE', rightSigX, sigLineY + 36);

  // Footer Verification Code
  ctx.fillStyle = '#475569';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText(`VERIFICATION ID: ${cert.certificateCode}`, width / 2, 1520);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px Inter, system-ui, sans-serif';
  ctx.fillText('Blue Education Official Academic Registry · Authenticity Guaranteed', width / 2, 1562);

  return canvas.toDataURL('image/png');
}

export default function StudentCertificatesScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();

  const [levels, setLevels] = useState(FALLBACK_LEVELS);
  const [studentMeta, setStudentMeta] = useState({
    fullName: user?.name || "O'quvchi",
    currentLevel: 'Elementary',
    teacherName: 'Blue Academic Board',
    centerName: 'Blue',
  });
  const [selectedLevelName, setSelectedLevelName] = useState('Beginner');
  const [loading, setLoading] = useState(true);
  const [issuingLevel, setIssuingLevel] = useState(null);

  const loadCertificates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await studentBattleApi.getCertificates();
      if (data?.student) setStudentMeta(data.student);
      if (Array.isArray(data?.levels) && data.levels.length > 0) {
        setLevels(data.levels);
        const firstIssued =
          data.levels.find((l) => l.status === 'issued') ||
          data.levels.find((l) => l.status === 'eligible') ||
          data.levels[0];
        if (firstIssued) setSelectedLevelName(firstIssued.levelName);
      }
    } catch {
      setLevels((prev) =>
        prev.map((lvl) =>
          lvl.certificate
            ? {
                ...lvl,
                certificate: {
                  ...lvl.certificate,
                  studentName: user?.name || lvl.certificate.studentName,
                },
              }
            : lvl
        )
      );
    } finally {
      setLoading(false);
    }
  }, [user?.name]);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  const activeLevel = useMemo(
    () => levels.find((l) => l.levelName === selectedLevelName) || levels[0],
    [levels, selectedLevelName]
  );

  const handleIssueCertificate = async (levelName) => {
    setIssuingLevel(levelName);
    try {
      const res = await studentBattleApi.issueCertificate({ levelName, scorePct: 96 });
      if (res?.certificate) {
        setLevels((prev) =>
          prev.map((l) =>
            l.levelName === levelName
              ? { ...l, status: 'issued', progressPct: 100, certificate: res.certificate }
              : l
          )
        );
        setSelectedLevelName(levelName);
        toast.success(`${levelName} rasmiy sertifikati rasmiylashtirildi!`);
      }
    } catch (err) {
      toast.error(err?.message || 'Sertifikatni yaratishda xatolik.');
    } finally {
      setIssuingLevel(null);
    }
  };

  const handleDownloadPng = () => {
    if (!activeLevel?.certificate) return;
    const dataUrl = renderDiplomaCanvasDataUrl(activeLevel.certificate, activeLevel.cefr);
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `Blue-Certificate-${activeLevel.levelName}-${activeLevel.certificate.certificateCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success('Sertifikat yuqori sifatli PNG formatida yuklab olindi.');
  };

  const handleExportPdf = () => {
    if (!activeLevel?.certificate) return;
    const dataUrl = renderDiplomaCanvasDataUrl(activeLevel.certificate, activeLevel.cefr);
    if (!dataUrl) return;
    // Clean sandboxed hidden iframe print flow (no window.open popup blocking inside iframes)
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }

    doc.open();
    doc.title = `Blue Certificate — ${activeLevel.levelName}`;
    const style = doc.createElement('style');
    style.textContent =
      '@page { size: landscape; margin: 8mm; } body { margin: 0; display: flex; align-items: center; justify-content: center; background: #fff; } img { max-width: 100%; max-height: 100vh; height: auto; }';
    doc.head.appendChild(style);
    const img = doc.createElement('img');
    img.src = dataUrl;
    img.alt = 'Blue Official Certificate';
    img.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      }
    };
    doc.body.appendChild(img);
    doc.close();
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200/90';
  const softBg = isDark ? 'bg-[#070C18] border-white/[0.08]' : 'bg-slate-50 border-slate-200/80';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const issuedCount = levels.filter((l) => l.status === 'issued').length;

  return (
    <div className="space-y-6" data-testid="student-certificates-screen">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.07em] text-[#2563EB]">
            <Award size={14} strokeWidth={2} />
            <span>Blue Rasmiy Sertifikatlar</span>
          </div>
          <h1
            className="text-2xl sm:text-[28px] font-bold tracking-[-0.025em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Akademik diplomlar va darajalar
          </h1>
          <p className={`text-sm ${muted}`}>
            Har bir yakunlangan daraja uchun verifikatsiya kodli rasmiy Blue sertifikati beriladi
          </p>
        </div>

        <div className={`px-4 py-2.5 rounded-2xl border inline-flex items-center gap-2.5 self-start sm:self-auto ${cardBg}`}>
          <ShieldCheck size={17} className="text-emerald-500" />
          <div className="text-xs">
            <span className="font-bold tabular-nums">{issuedCount} / 6</span>
            <span className={`ml-1.5 ${muted}`}>daraja tasdiqlangan</span>
          </div>
        </div>
      </header>

      {/* Main Split: 6-Level Academic Roadmap + Official Diploma Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: 6 Official Blue Levels */}
        <section className="lg:col-span-5 space-y-2.5" aria-label="Darajalar ro'yxati">
          {loading && (
            <div className={`text-xs flex items-center gap-2 px-1 ${muted}`}>
              <Loader2 size={14} className="animate-spin text-[#2563EB]" />
              <span>Sertifikatlar tekshirilmoqda...</span>
            </div>
          )}

          {levels.map((lvl) => {
            const isSelected = activeLevel?.levelName === lvl.levelName;
            const isIssued = lvl.status === 'issued';
            const isEligible = lvl.status === 'eligible';
            const isInProgress = lvl.status === 'in_progress';

            return (
              <button
                key={lvl.levelName}
                type="button"
                onClick={() => setSelectedLevelName(lvl.levelName)}
                data-testid={`cert-level-${lvl.levelName.toLowerCase().replace(/\s+/g, '-')}`}
                className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                  isSelected
                    ? isDark
                      ? 'bg-[#2563EB]/14 border-[#2563EB]'
                      : 'bg-blue-50/80 border-[#2563EB]'
                    : cardBg
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">{lvl.levelName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide ${
                          isDark ? 'bg-white/[0.08] text-slate-300' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        CEFR {lvl.cefr}
                      </span>
                    </div>
                    <p className={`text-xs leading-relaxed ${muted}`}>{lvl.subtitleUz}</p>
                  </div>

                  <div className="shrink-0">
                    {isIssued ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                        <CheckCircle2 size={13} />
                        <span>Olingan</span>
                      </span>
                    ) : isEligible ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[11px] font-bold">
                        <Award size={13} />
                        <span>Tayyor</span>
                      </span>
                    ) : isInProgress ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold tabular-nums">
                        <Clock size={13} />
                        <span>{lvl.progressPct}%</span>
                      </span>
                    ) : (
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${softBg} ${muted}`}>
                        <Lock size={12} />
                        <span>Yopiq</span>
                      </span>
                    )}
                  </div>
                </div>

                {isInProgress && (
                  <div className={`mt-3 h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.08]' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-[#2563EB]"
                      style={{ width: `${lvl.progressPct}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </section>

        {/* Right: International Academic Diploma Showcase */}
        <section className="lg:col-span-7 space-y-4">
          {activeLevel?.certificate ? (
            <>
              {/* Official Ivory Archival Diploma Card (Always High-Contrast Classic Paper) */}
              <div
                data-testid="official-diploma-card"
                className="rounded-3xl bg-[#FDFCF8] text-[#0F172A] border-2 border-[#0F172A] p-3 sm:p-4 shadow-sm"
              >
                <div className="rounded-2xl border border-[#B08D57] p-5 sm:p-8 space-y-6">
                  {/* Top Institution Crest */}
                  <div className="flex flex-col items-center text-center space-y-2">
                    <div className="w-12 h-1 bg-[#2563EB] rounded-full" />
                    <BlueLogo size={28} textSize={19} tone="dark" />
                    <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-600">
                      Academic English Language Institution
                    </div>
                  </div>

                  {/* Diploma Title */}
                  <div className="text-center space-y-1.5">
                    <h2
                      className="text-xl sm:text-3xl font-bold tracking-[0.04em] text-[#0F172A]"
                      style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                    >
                      CERTIFICATE OF ACHIEVEMENT
                    </h2>
                    <div className="w-28 h-[2px] bg-[#B08D57] mx-auto" />
                    <p
                      className="text-xs sm:text-sm text-slate-600 pt-2"
                      style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                    >
                      This official academic diploma certifies that
                    </p>
                  </div>

                  {/* Recipient Full Name */}
                  <div className="text-center space-y-2">
                    <div
                      className="text-2xl sm:text-4xl font-bold text-[#0F172A] pb-2 border-b border-slate-300 max-w-md mx-auto"
                      style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                    >
                      {activeLevel.certificate.studentName}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
                      has successfully completed all curriculum modules and passed the official level examination for
                    </p>
                  </div>

                  {/* Level Plate */}
                  <div className="max-w-md mx-auto bg-[#0F172A] text-white px-5 py-3.5 text-center border border-[#B08D57]">
                    <div className="text-base sm:text-lg font-bold tracking-[0.08em] uppercase">
                      {activeLevel.levelName} · CEFR {activeLevel.cefr}
                    </div>
                  </div>

                  {/* Score & Issued Date */}
                  <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs sm:text-sm font-semibold text-slate-800">
                    <span className="tabular-nums">
                      Final Score: {activeLevel.certificate.scorePct}%
                    </span>
                    <span className="text-slate-400">|</span>
                    <span>Issued: {formatDiplomaDate(activeLevel.certificate.issuedAt)}</span>
                  </div>

                  {/* Signatures + Academic Seal */}
                  <div className="grid grid-cols-3 items-end gap-3 pt-4">
                    <div className="text-center">
                      <div
                        className="text-sm sm:text-base italic text-[#0F172A] pb-1 border-b border-slate-400 truncate"
                        style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                      >
                        {activeLevel.certificate.teacherName}
                      </div>
                      <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 mt-1">
                        Academic Instructor
                      </div>
                    </div>

                    <div className="flex justify-center">
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-[#1E3A8A] flex items-center justify-center p-1">
                        <div className="w-full h-full rounded-full border border-[#B08D57] flex flex-col items-center justify-center text-[#1E3A8A]">
                          <span className="text-[10px] font-extrabold tracking-widest">BLUE</span>
                          <span className="text-[8px] font-bold tracking-wider">VERIFIED</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-center">
                      <div
                        className="text-sm sm:text-base italic text-[#0F172A] pb-1 border-b border-slate-400 truncate"
                        style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                      >
                        {activeLevel.certificate.centerName} Board
                      </div>
                      <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 mt-1">
                        Center Directorate
                      </div>
                    </div>
                  </div>

                  {/* Verification Code */}
                  <div className="text-center pt-2 border-t border-slate-200/80">
                    <span
                      data-testid="certificate-code-badge"
                      className="text-[11px] font-mono font-bold tracking-[0.12em] text-slate-700"
                    >
                      VERIFICATION ID: {activeLevel.certificate.certificateCode}
                    </span>
                  </div>
                </div>
              </div>

              {/* Real PNG & PDF Export Actions */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  data-testid="cert-download-png-btn"
                  className="h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center gap-2 transition-all"
                >
                  <Download size={16} strokeWidth={2} />
                  <span>Yuklab olish (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  data-testid="cert-download-pdf-btn"
                  className={`h-11 px-5 rounded-2xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors ${cardBg}`}
                >
                  <FileText size={16} strokeWidth={1.8} />
                  <span>PDF chop etish</span>
                </button>
              </div>
            </>
          ) : (
            <div className={`rounded-3xl border p-8 sm:p-10 text-center space-y-4 ${cardBg}`}>
              <div className={`w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center ${softBg}`}>
                {activeLevel?.status === 'eligible' ? (
                  <Award size={26} className="text-[#2563EB]" />
                ) : (
                  <Lock size={24} className={muted} />
                )}
              </div>
              <div className="space-y-1.5">
                <h2
                  className="text-xl font-bold"
                  style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
                >
                  {activeLevel?.levelName} (CEFR {activeLevel?.cefr})
                </h2>
                <p className={`text-sm max-w-md mx-auto leading-relaxed ${muted}`}>
                  {activeLevel?.status === 'eligible'
                    ? `${studentMeta.fullName}, siz ushbu bosqichni muvaffaqiyatli yakunlagansiz. Rasmiy sertifikatingizni hoziroq rasmiylashtiring.`
                    : activeLevel?.status === 'in_progress'
                      ? `Hozirgi o'zlashtirish darajangiz ${activeLevel.progressPct}%. Daraja yakunlangach rasmiy verifikatsiya kodli diplom ochiladi.`
                      : "Ushbu bosqich sertifikati oldingi darajalar to'liq yakunlangandan so'ng ochiladi."}
                </p>
              </div>

              {activeLevel?.status === 'eligible' && (
                <button
                  type="button"
                  disabled={issuingLevel === activeLevel.levelName}
                  onClick={() => handleIssueCertificate(activeLevel.levelName)}
                  className="h-11 px-6 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold inline-flex items-center gap-2"
                >
                  {issuingLevel === activeLevel.levelName ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Award size={16} />
                  )}
                  <span>Sertifikatni rasmiylashtirish</span>
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
