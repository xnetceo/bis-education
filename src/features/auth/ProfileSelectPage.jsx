import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, BookOpen, Briefcase } from 'lucide-react';
import atriumImg from '../../assets/images/bis_academy_atrium_1795802277391.jpg';

export default function ProfileSelectPage() {
  const navigate = useNavigate();
  const [selectedProfile, setSelectedProfile] = useState('staff');
  const [isLoading, setIsLoading] = useState(false);

  const handleNext = () => {
    if (!selectedProfile) return;
    setIsLoading(true);
    setTimeout(() => {
      if (selectedProfile === 'staff') {
        navigate('/login');
      } else {
        setIsLoading(false);
      }
    }, 180);
  };

  return (
    <div className="v3-login-shell">
      <div className="v3-backdrop-layer" aria-hidden="true">
        <img
          src={atriumImg}
          alt=""
          referrerPolicy="no-referrer"
          className="v3-backdrop-img"
        />
        <div className="v3-backdrop-scrim" />
      </div>

      <header className="v3-top-bar">
        <div className="v3-brand-lockup">
          <img
            src="/bis-owl-white.png"
            alt="BIS Ustoz"
            className="v3-brand-mark"
            width="36"
            height="36"
          />
          <span className="v3-brand-wordmark">BIS Ustoz</span>
        </div>
        <a
          href="https://bis-school.uz"
          target="_blank"
          rel="noreferrer"
          className="v3-top-meta hover:underline"
        >
          bis-school.uz
        </a>
      </header>

      <main className="v3-stage">
        <section className="v3-hero-copy">
          <h1 className="v3-hero-title">Profilingizni tanlang.</h1>
          <p className="v3-hero-subtitle">
            O&apos;qituvchi boshqaruv paneli yoki o&apos;quvchi kabinetiga kiring.
          </p>
        </section>

        <section className="v3-login-sheet" aria-label="Profil turi">
          <h2 className="v3-sheet-heading">Rolni tanlang</h2>

          <div className="space-y-3 mb-6" role="radiogroup" aria-label="Profil turi">
            <button
              type="button"
              role="radio"
              aria-checked={selectedProfile === 'staff'}
              onClick={() => setSelectedProfile('staff')}
              className={`w-full flex items-center justify-between gap-4 p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                selectedProfile === 'staff'
                  ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                  : 'border-[#E2E6EC] bg-[#F8FAFC] hover:border-[#CBD5E1]'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ${
                    selectedProfile === 'staff'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-[#E2E8F0] text-[#334155]'
                  }`}
                >
                  <Briefcase size={19} />
                </span>
                <div>
                  <div className="text-[15px] font-bold text-[#0C1322]">Ustoz va xodimlar</div>
                  <div className="text-[13px] text-[#4B5565]">
                    Guruhlar, jurnal, darsliklar va moliya boshqaruvi
                  </div>
                </div>
              </div>
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  selectedProfile === 'staff' ? 'border-[#1D4ED8]' : 'border-[#CBD5E1]'
                }`}
              >
                {selectedProfile === 'staff' && (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1D4ED8]" />
                )}
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedProfile === 'student'}
              onClick={() => setSelectedProfile('student')}
              className={`w-full flex items-center justify-between gap-4 p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                selectedProfile === 'student'
                  ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                  : 'border-[#E2E6EC] bg-[#F8FAFC] hover:border-[#CBD5E1]'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ${
                    selectedProfile === 'student'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-[#E2E8F0] text-[#334155]'
                  }`}
                >
                  <BookOpen size={19} />
                </span>
                <div>
                  <div className="text-[15px] font-bold text-[#0C1322]">O&apos;quvchi</div>
                  <div className="text-[13px] text-[#4B5565]">
                    Uyga vazifalar va test topshiriqlari
                  </div>
                </div>
              </div>
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  selectedProfile === 'student' ? 'border-[#1D4ED8]' : 'border-[#CBD5E1]'
                }`}
              >
                {selectedProfile === 'student' && (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1D4ED8]" />
                )}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleNext}
            disabled={!selectedProfile || isLoading}
            className={`v3-btn ${selectedProfile ? 'is-ready' : 'is-idle'}`}
          >
            {isLoading ? (
              <span className="v3-btn-loading">
                <Loader2 size={18} className="animate-spin" />
                <span>Yuklanmoqda...</span>
              </span>
            ) : (
              <span className="v3-btn-loading">
                <span>Davom etish</span>
                <ArrowRight size={17} strokeWidth={2.2} />
              </span>
            )}
          </button>
        </section>
      </main>
    </div>
  );
}