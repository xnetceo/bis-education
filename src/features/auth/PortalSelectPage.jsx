import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, GraduationCap, Briefcase } from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth, getDefaultHomeRoute } from './AuthContext';

export default function PortalSelectPage() {
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(getDefaultHomeRoute(user), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  return (
    <div
      className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col items-center justify-center px-4 py-10 relative overflow-x-hidden"
      data-testid="portal-select-page"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
        style={{
          background:
            'radial-gradient(58% 55% at 50% 0%, rgba(37, 99, 235, 0.14) 0%, rgba(6, 10, 20, 0) 75%)',
        }}
      />

      <main className="relative z-10 w-full max-w-2xl">
        <div className="flex flex-col items-center text-center mb-10">
          <BlueLogo size={38} textSize={30} tone="light" />
          <h1 className="mt-6 text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
            Hisob turini tanlang
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-md">
            O&apos;zingizga tegishli bo&apos;limni tanlab ID raqamingiz orqali tizimga kiring.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Link
            to="/login/student"
            id="btnSelectStudentPortal"
            className="group rounded-2xl bg-[#0E1525] border border-white/[0.09] hover:border-blue-500/50 hover:bg-[#111B30] p-6 flex flex-col justify-between gap-6 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400">
                <GraduationCap size={22} strokeWidth={1.65} />
              </div>
              <h2 className="mt-5 text-lg font-semibold text-white">
                O&apos;quvchi
              </h2>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Darslar, uyga vazifalar, jadval va natijalar
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-blue-400 group-hover:text-blue-300 transition-colors">
              <span>Davom etish</span>
              <ArrowRight size={16} strokeWidth={2} />
            </div>
          </Link>

          <Link
            to="/login/staff"
            id="btnSelectStaffPortal"
            className="group rounded-2xl bg-[#0E1525] border border-white/[0.09] hover:border-blue-500/50 hover:bg-[#111B30] p-6 flex flex-col justify-between gap-6 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400">
                <Briefcase size={22} strokeWidth={1.65} />
              </div>
              <h2 className="mt-5 text-lg font-semibold text-white">
                O&apos;qituvchi
              </h2>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                O&apos;qituvchilar, Support ustozlar va markaz xodimlari
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-blue-400 group-hover:text-blue-300 transition-colors">
              <span>Davom etish</span>
              <ArrowRight size={16} strokeWidth={2} />
            </div>
          </Link>
        </div>

        <div className="mt-8 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white transition-colors"
          >
            <ArrowLeft size={15} strokeWidth={1.8} />
            <span>Bosh sahifaga qaytish</span>
          </Link>
        </div>
      </main>

      <footer className="relative z-10 mt-12 text-xs text-slate-400 text-center">
        © 2026 Blue · Barcha huquqlar himoyalangan.
      </footer>
    </div>
  );
}
