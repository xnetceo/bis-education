import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Headphones,
  LayoutDashboard,
  Smartphone,
  CheckCircle2,
  Phone,
  Mail,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth, getDefaultHomeRoute } from '../auth/AuthContext';

const CAPABILITY_CARDS = [
  {
    icon: BookOpen,
    title: "O'qituvchilar",
    desc: "Jonli dars taymeri, HD PDF darsliklar, 1-bosish davomat, AI uyga vazifa tekshiruvi va oylik/KPI nazorati.",
  },
  {
    icon: Headphones,
    title: 'Support ustozlar',
    desc: "Zaif mavzular bo'yicha individual mashg'ulot navbati, natijalarni qayd etish va asosiy ustozga avtomatik xabar.",
  },
  {
    icon: LayoutDashboard,
    title: 'Reception va Boshqaruv',
    desc: "Besabab kelmaganlar bo'yicha ota-ona qo'ng'iroq navbati, yangi hisoblar, SMS tizimi va Blue AI dispetcher.",
  },
  {
    icon: Smartphone,
    title: "O'quvchilar ilovasi",
    desc: "Dars jadvali, interaktiv uyga vazifalar, oflayn saqlanadigan darsliklar, coinlar, reyting va Supportga yozilish.",
  },
];

const PLATFORM_PILLARS = [
  "Yagona ID orqali avtomatik rolga yo'naltirish (O'quvchi, Ustoz, Support, Reception)",
  "Real vaqtli davomat ogohlantirishlari va ota-onalarga avtomatik SMS xabarnomalar",
  "Desktop va 390px mobil ekranlar uchun moslashtirilgan tezkor interfeys",
];

export default function LandingPage() {
  const { isAuthenticated, user } = useAuth();
  const homeRoute = isAuthenticated ? getDefaultHomeRoute(user) : '/login';

  return (
    <div
      className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col relative overflow-x-hidden"
      data-testid="landing-page"
    >
      {/* Subtle top matte blue ambient light (no neon glow) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[540px]"
        style={{
          background:
            'radial-gradient(62% 50% at 50% 0%, rgba(37, 99, 235, 0.16) 0%, rgba(6, 10, 20, 0) 75%)',
        }}
      />

      {/* 3-zone matte navbar */}
      <header className="relative z-10 w-full border-b border-white/[0.08] bg-[#060A14]/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="inline-flex items-center shrink-0 focus:outline-none">
            <BlueLogo size={30} textSize={20} tone="light" />
          </Link>

          <nav
            aria-label="Asosiy navigatsiya"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300"
          >
            <a href="#imkoniyatlar" className="hover:text-white transition-colors">
              Imkoniyatlar
            </a>
            <a href="#tizim" className="hover:text-white transition-colors">
              Tizim
            </a>
            <a href="#aloqa" className="hover:text-white transition-colors">
              Aloqa
            </a>
          </nav>

          <Link
            to={homeRoute}
            id="btnLandingNavLogin"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <span>{isAuthenticated ? "Kabinetga o'tish" : 'Kirish'}</span>
            <ArrowRight size={15} strokeWidth={2} />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1">
        {/* Hero */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-16 sm:pt-24 pb-16 text-center">
          <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-bold tracking-[-0.03em] leading-[1.08] text-white max-w-3xl mx-auto">
            Bitta tizimda hamma imkoniyat.
          </h1>
          <p className="mt-5 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
            O&apos;quv markazlari, o&apos;qituvchilar va o&apos;quvchilar uchun yagona raqamli platforma.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={homeRoute}
              id="btnLandingHeroLogin"
              className="inline-flex items-center justify-center gap-2.5 h-12 px-7 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[15px] font-semibold transition-colors"
            >
              <span>{isAuthenticated ? "Kabinetga o'tish" : 'Hisobga kirish'}</span>
              <ArrowRight size={17} strokeWidth={2} />
            </Link>
            <a
              href="#imkoniyatlar"
              className="inline-flex items-center justify-center h-12 px-6 rounded-xl bg-[#0E1525] hover:bg-[#141E33] border border-white/[0.1] text-slate-200 text-[15px] font-medium transition-colors"
            >
              Imkoniyatlar
            </a>
          </div>
        </section>

        {/* 4 compact matte capability cards */}
        <section id="imkoniyatlar" className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {CAPABILITY_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.title}
                  className="rounded-2xl bg-[#0E1525] border border-white/[0.08] p-6 flex flex-col gap-4 hover:border-blue-500/35 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                    <Icon size={20} strokeWidth={1.65} />
                  </div>
                  <div>
                    <h2 className="text-[16px] font-semibold text-white tracking-[-0.01em]">
                      {card.title}
                    </h2>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
                      {card.desc}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* System Architecture Summary */}
        <section id="tizim" className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          <div className="rounded-2xl bg-[#0E1525] border border-white/[0.08] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7">
              <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-[-0.02em]">
                Markazning barcha jarayonlari uzluksiz bog&apos;langan
              </h2>
              <p className="mt-3 text-sm sm:text-[15px] text-slate-300 leading-relaxed">
                Ustoz davomatni belgilashi bilan besabab qolgan o&apos;quvchilar Reception qo&apos;ng&apos;iroq navbatiga tushadi. Support ustoz natijasi asosiy ustoz va o&apos;quvchiga darhol yetib boradi.
              </p>
              <ul className="mt-6 space-y-3">
                {PLATFORM_PILLARS.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-slate-200">
                    <CheckCircle2 size={17} strokeWidth={1.75} className="text-blue-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              {[
                { label: 'Portallar', value: '4 ta', sub: "O'quvchi · Ustoz · Support · Reception" },
                { label: 'Qurilmalar', value: 'Web + Mobil', sub: 'Desktop va 390px ilova' },
                { label: 'Xabarnoma', value: 'SMS + Real vaqt', sub: 'Ota-ona va xodimlar uchun' },
                { label: 'Darsliklar', value: 'Oflayn PDF', sub: 'Qurilmada doimiy saqlanadi' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl bg-[#060A14] border border-white/[0.08] p-4"
                >
                  <div className="text-xs font-medium text-slate-400">{stat.label}</div>
                  <div className="mt-1.5 text-lg font-bold text-white tabular-nums">{stat.value}</div>
                  <div className="mt-1 text-xs text-slate-400 leading-snug">{stat.sub}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Contact strip */}
        <section id="aloqa" className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-16">
          <div className="rounded-2xl bg-[#0E1525] border border-white/[0.08] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div>
              <h2 className="text-xl font-bold text-white">Hisobingiz tayyormi?</h2>
              <p className="mt-1 text-sm text-slate-300">
                Markaz tomonidan berilgan ID raqami va parol bilan tizimga kiring.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Phone size={14} strokeWidth={1.7} className="text-blue-400" />
                  Reception bo&apos;limi orqali hisob ochiladi
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Mail size={14} strokeWidth={1.7} className="text-blue-400" />
                  support@blue.uz
                </span>
              </div>
            </div>
            <Link
              to={homeRoute}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors shrink-0"
            >
              <span>{isAuthenticated ? "Kabinetga o'tish" : 'Hisobga kirish'}</span>
              <ArrowRight size={15} strokeWidth={2} />
            </Link>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 border-t border-white/[0.08] py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <span>© 2026 Blue · Barcha huquqlar himoyalangan.</span>
          <div className="flex items-center gap-4">
            <Link to="/login/student" className="hover:text-slate-200 transition-colors">
              O&apos;quvchi kirishi
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/login/staff" className="hover:text-slate-200 transition-colors">
              O&apos;qituvchi kirishi
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
