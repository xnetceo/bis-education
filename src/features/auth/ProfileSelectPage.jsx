import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, BookOpen, Briefcase } from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';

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
      <div className="v3-login-glow" aria-hidden="true" />

      <main className="v3-login-main">
        <div className="v3-login-header">
          <BlueLogo size={38} textSize={30} tone="light" />
          <h1 className="v3-login-headline">Profilingizni tanlang.</h1>
          <p className="v3-login-subtitle">
            O&apos;qituvchi boshqaruv paneli yoki o&apos;quvchi kabinetiga kiring.
          </p>
        </div>

        <section className="v3-login-card" aria-label="Profil turi">
          <h2 className="v3-login-card-title">Rolni tanlang</h2>
          <p className="v3-login-card-desc">
            Davom etish uchun kerakli ish maydonini belgilang
          </p>

          <div className="space-y-3 mb-5" role="radiogroup" aria-label="Profil turi">
            <button
              type="button"
              role="radio"
              aria-checked={selectedProfile === 'staff'}
              onClick={() => setSelectedProfile('staff')}
              className={`w-full flex items-center justify-between gap-4 p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                selectedProfile === 'staff'
                  ? 'border-[#3B82F6] bg-[#16233B]'
                  : 'border-white/10 bg-[#141D30] hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ${
                    selectedProfile === 'staff'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  <Briefcase size={19} />
                </span>
                <div>
                  <div className="text-[14.5px] font-semibold text-white">O&apos;qituvchilar</div>
                  <div className="text-[12.5px] text-slate-400">
                    Guruhlar, jurnal, darsliklar va moliya boshqaruvi
                  </div>
                </div>
              </div>
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  selectedProfile === 'staff' ? 'border-[#3B82F6]' : 'border-slate-600'
                }`}
              >
                {selectedProfile === 'staff' && (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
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
                  ? 'border-[#3B82F6] bg-[#16233B]'
                  : 'border-white/10 bg-[#141D30] hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ${
                    selectedProfile === 'student'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  <BookOpen size={19} />
                </span>
                <div>
                  <div className="text-[14.5px] font-semibold text-white">O&apos;quvchi</div>
                  <div className="text-[12.5px] text-slate-400">
                    Uyga vazifalar va test topshiriqlari
                  </div>
                </div>
              </div>
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  selectedProfile === 'student' ? 'border-[#3B82F6]' : 'border-slate-600'
                }`}
              >
                {selectedProfile === 'student' && (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
                )}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleNext}
            disabled={!selectedProfile || isLoading}
            className="v3-login-submit"
          >
            {isLoading ? (
              <>
                <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                <span>Yuklanmoqda...</span>
              </>
            ) : (
              <>
                <span>Davom etish</span>
                <ArrowRight size={16} strokeWidth={2} />
              </>
            )}
          </button>
        </section>
      </main>

      <footer className="v3-login-footer">
        <div className="v3-login-footer-copy">
          © 2026 Blue · Barcha huquqlar himoyalangan.
        </div>
      </footer>
    </div>
  );
}