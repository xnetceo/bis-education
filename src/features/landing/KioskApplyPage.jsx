import React, { useState } from 'react';
import { CheckCircle2, Loader2, ArrowRight } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { formatUzPhoneInput, isValidStrictUzPhone, normalizeStrictUzPhone } from '../../shared/utils/validation';

const COURSES = ['General English', 'IELTS Preparation', 'Kids English', 'CEFR / Multi-Level', 'Rus tili'];
const TIMES = ['Ertalab (08:30–12:00)', 'Kunduzi (12:00–17:00)', 'Kechki (17:00–21:00)'];

export default function KioskApplyPage() {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [course, setCourse] = useState(COURSES[0]);
  const [timeSlot, setTimeSlot] = useState(TIMES[1]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [doneCode, setDoneCode] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2 || !isValidStrictUzPhone(phone)) {
      setError("Ism va to'g'ri telefon raqamini kiriting.");
      return;
    }
    setSubmitting(true);
    try {
      const r = await fetch(resolveApiUrl('/api/public/apply'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: normalizeStrictUzPhone(phone) || phone.trim(),
          interestedCourse: course,
          preferredTime: timeSlot,
          source: 'walk_in',
          sourceDetail: 'Qabul plansheti (Kiosk)',
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Yuborib bo‘lmadi.');
      setDoneCode(d.leadCode || 'OK');
      setTimeout(() => {
        setDoneCode('');
        setFullName('');
        setPhone('');
      }, 6000);
    } catch (err) {
      setError(err?.message || 'Xatolik yuz berdi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-2xl rounded-2xl bg-[#0F1011] border border-[#23252A] p-8 sm:p-10 space-y-6">
        <div className="flex items-center gap-4">
          <img src="/icon-512.png" alt="Blue Education" className="w-12 h-12 rounded-xl object-cover border border-white/10" />
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em]">Blue Education — Qabul ekrani</h1>
            <p className="text-sm text-[#8A8F98]">Bepul sinov darsiga 20 soniyada yoziling</p>
          </div>
        </div>

        {doneCode ? (
          <div className="py-12 text-center space-y-3">
            <CheckCircle2 size={44} className="mx-auto text-[#27a644]" />
            <h2 className="text-xl font-bold">Rahmat! Ro&apos;yxatga olindingiz.</h2>
            <p className="text-sm text-[#8A8F98]">
              Administratorimiz hozir sizga guruh va sinov darsi vaqtini aytib beradi. {doneCode !== 'OK' ? `(№ ${doneCode})` : ''}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#D0D6E0] mb-1.5">Ism va familiyangiz</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Masalan: Jasur Karimov"
                  className="w-full h-12 px-4 rounded-xl bg-[#141516] border border-[#23252A] text-base outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#D0D6E0] mb-1.5">Telefon raqamingiz</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(formatUzPhoneInput(e.target.value))}
                  placeholder="+998 90 123 45 67"
                  className="w-full h-12 px-4 rounded-xl bg-[#141516] border border-[#23252A] text-base tabular-nums outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D0D6E0] mb-2">Qaysi kursga qiziqasiz?</label>
              <div className="flex flex-wrap gap-2">
                {COURSES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCourse(c)}
                    className={`h-11 px-4 rounded-xl text-sm font-semibold border cursor-pointer ${
                      course === c ? 'bg-[#2563EB] border-[#2563EB] text-white' : 'bg-[#141516] border-[#23252A] text-[#D0D6E0]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D0D6E0] mb-2">Qaysi vaqt qulay?</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TIMES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTimeSlot(t)}
                    className={`h-11 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                      timeSlot === t ? 'bg-[#2563EB] border-[#2563EB] text-white' : 'bg-[#141516] border-[#23252A] text-[#D0D6E0]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-500/30 text-sm text-rose-300">{error}</div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-14 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {submitting ? <Loader2 size={18} className="animate-spin" /> : <><span>Ro&apos;yxatdan o&apos;tish</span><ArrowRight size={18} /></>}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
