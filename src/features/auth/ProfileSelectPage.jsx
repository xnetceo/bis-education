import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { useAuth } from './AuthContext';

export default function ProfileSelectPage() {
    const navigate = useNavigate();
    const { quickDemoLogin } = useAuth();
    const [selectedProfile, setSelectedProfile] = useState('staff');
    const [isLoading, setIsLoading] = useState(false);

    const handleNext = () => {
        if (!selectedProfile) return;
        setIsLoading(true);

        setTimeout(() => {
            if (selectedProfile === 'staff') {
                quickDemoLogin('staff');
                navigate('/app/home');
            } else {
                alert("O'quvchi mobil ilovasi tez orada ishga tushadi!");
                setIsLoading(false);
            }
        }, 300);
    };

    return (
        <div className="min-h-screen w-full bg-[#FFFFFF] flex flex-col justify-between p-6 lg:p-10 font-sans text-slate-900 select-none">
            <div className="w-full max-w-[1400px] mx-auto flex-1 flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-12">

                {/* ==================== CHAP QISM: PROFIL TANLASH ==================== */}
                <div className="w-full lg:w-[46%] max-w-[520px] flex flex-col justify-between py-4">
                    {/* Brand & Website row */}
                    <div className="flex items-center justify-between mb-8 lg:mb-12">
                        {/* Logo */}
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-slate-950 flex items-center justify-center text-white font-black text-sm tracking-tighter">
                                <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current">
                                    <circle cx="12" cy="12" r="3" />
                                    <circle cx="12" cy="4" r="1.5" />
                                    <circle cx="12" cy="20" r="1.5" />
                                    <circle cx="4" cy="12" r="1.5" />
                                    <circle cx="20" cy="12" r="1.5" />
                                    <circle cx="6.34" cy="6.34" r="1.2" />
                                    <circle cx="17.66" cy="17.66" r="1.2" />
                                    <circle cx="6.34" cy="17.66" r="1.2" />
                                    <circle cx="17.66" cy="6.34" r="1.2" />
                                </svg>
                            </div>
                            <div className="leading-none">
                                <span className="block text-xl font-extrabold text-slate-900 tracking-tight">BIS</span>
                                <span className="block text-xs font-semibold text-slate-500 tracking-normal mt-0.5">English school</span>
                            </div>
                        </div>

                        {/* Mobile Pill Button */}
                        <a
                            href="https://bis-school.uz"
                            target="_blank"
                            rel="noreferrer"
                            className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 transition-all shadow-sm"
                        >
                            <span>bis-school.uz</span>
                            <span className="text-slate-400">↗</span>
                        </a>
                    </div>

                    {/* Sarlavha */}
                    <h1 className="text-4xl lg:text-[46px] font-black text-slate-950 tracking-tight mb-8 leading-tight">
                        Choose your profile
                    </h1>

                    {/* Tanlov kartalari */}
                    <div className="space-y-4 mb-8">
                        {/* 1. STUDENT */}
                        <div
                            onClick={() => setSelectedProfile('student')}
                            className={`w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl transition-all duration-200 cursor-pointer ${selectedProfile === 'student'
                                    ? 'bg-[#FFFBEB] border-2 border-[#FACC15] shadow-sm'
                                    : 'bg-[#F3F4F6] border-2 border-transparent hover:border-slate-300'
                                }`}
                        >
                            <div className="flex items-center gap-4">
                                <div className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${selectedProfile === 'student' ? 'text-amber-600 bg-amber-100' : 'text-slate-500 bg-slate-200/70'
                                    }`}>
                                    <svg viewBox="0 0 24 24" className="w-6 h-6 fill-none stroke-current stroke-2 stroke-linecap-round stroke-linejoin-round">
                                        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                                        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                                        <circle cx="12" cy="6" r="2" />
                                    </svg>
                                </div>
                                <div>
                                    <div className="text-base sm:text-lg font-bold text-slate-900 leading-tight">Student</div>
                                    <div className="text-xs sm:text-sm font-medium text-slate-500 mt-0.5">Do your homework on your computer</div>
                                </div>
                            </div>

                            {/* Radio Indicator */}
                            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedProfile === 'student' ? 'border-[#FACC15]' : 'border-slate-300'
                                }`}>
                                {selectedProfile === 'student' && (
                                    <div className="w-3 h-3 rounded-full bg-[#FACC15]" />
                                )}
                            </div>
                        </div>

                        {/* 2. STAFF (TEACHER) */}
                        <div
                            onClick={() => setSelectedProfile('staff')}
                            className={`w-full flex items-center justify-between p-4 sm:p-5 rounded-2xl transition-all duration-200 cursor-pointer ${selectedProfile === 'staff'
                                    ? 'bg-[#FFFBEB] border-2 border-[#FACC15] shadow-sm'
                                    : 'bg-[#F3F4F6] border-2 border-transparent hover:border-slate-300'
                                }`}
                        >
                            <div className="flex items-center gap-4">
                                <div className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${selectedProfile === 'staff' ? 'text-amber-600 bg-amber-100' : 'text-slate-500 bg-slate-200/70'
                                    }`}>
                                    <svg viewBox="0 0 24 24" className="w-6 h-6 fill-none stroke-current stroke-2 stroke-linecap-round stroke-linejoin-round">
                                        <rect x="4" y="4" width="16" height="16" rx="2" />
                                        <path d="M9 9h6" />
                                        <path d="M9 13h6" />
                                        <path d="M9 17h4" />
                                        <circle cx="12" cy="2" r="1" />
                                    </svg>
                                </div>
                                <div>
                                    <div className="text-base sm:text-lg font-bold text-slate-900 leading-tight">Staff</div>
                                    <div className="text-xs sm:text-sm font-medium text-slate-500 mt-0.5">Automated chain of process</div>
                                </div>
                            </div>

                            {/* Radio Indicator */}
                            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedProfile === 'staff' ? 'border-[#FACC15]' : 'border-slate-300'
                                }`}>
                                {selectedProfile === 'staff' && (
                                    <div className="w-3 h-3 rounded-full bg-[#FACC15]" />
                                )}
                            </div>
                        </div>
                    </div>

                    {/* NEXT TUGMASI */}
                    <button
                        onClick={handleNext}
                        disabled={!selectedProfile || isLoading}
                        className={`w-full py-4 px-6 rounded-2xl font-black text-base flex items-center justify-center gap-2 transition-all duration-200 ${selectedProfile
                                ? 'bg-[#FFC700] hover:bg-[#FBBF24] active:scale-[0.99] text-slate-950 shadow-md shadow-amber-500/20 cursor-pointer'
                                : 'bg-[#F3F4F6] text-slate-400 cursor-not-allowed'
                            }`}
                    >
                        {isLoading ? (
                            <>
                                <Loader2 className="w-5 h-5 animate-spin text-slate-950" />
                                <span>Yuklanmoqda...</span>
                            </>
                        ) : (
                            <>
                                <span>Next</span>
                                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
                            </>
                        )}
                    </button>
                </div>

                {/* ==================== O'NG QISM: 3D iMAC DESK MOCKUP ==================== */}
                <div className="hidden lg:block w-[54%] max-w-[720px] aspect-[1366/633] relative rounded-[28px] overflow-hidden shadow-2xl border border-slate-200/80 bg-slate-900">
                    {/* bis-school.uz pill button on top-right */}
                    <div className="absolute top-5 right-5 z-20">
                        <a
                            href="https://bis-school.uz"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/20 bg-white/90 backdrop-blur-md hover:bg-white text-xs font-bold text-slate-900 transition-all shadow-md"
                        >
                            <span>bis-school.uz</span>
                            <span className="text-slate-500">↗</span>
                        </a>
                    </div>

                    {/* Real 3D Desk Studio Rendering */}
                    <img
                        src={selectedProfile === 'staff' ? '/desk_mockup_staff.png' : '/desk_mockup_yellow.png'}
                        alt="BIS Platform Mockup"
                        className="w-full h-full object-cover object-center transition-all duration-300"
                    />
                </div>

            </div>

            {/* Footer */}
            <div className="w-full max-w-[1400px] mx-auto pt-6 text-left text-xs font-medium text-slate-400">
                <span>https://bis-school.uz</span>
            </div>
        </div>
    );
}