import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, ArrowRight, ShieldCheck } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { formatUzPhoneInput, isValidStrictUzPhone, normalizeStrictUzPhone } from '../../shared/utils/validation';
import Select from '../../shared/components/ui/Select';

const COURSE_OPTIONS = [
  { value: 'General English', label: 'General English' },
  { value: 'IELTS Preparation', label: 'IELTS Preparation' },
  { value: 'Kids English', label: 'Kids English' },
  { value: 'CEFR / Multi-Level', label: 'CEFR / Multi-Level' },
  { value: 'Rus tili', label: 'Rus tili' },
  { value: 'Boshqa kurs', label: 'Boshqa kurs' },
];

const TIME_OPTIONS = [
  { value: 'Ertalab (08:30–12:00)', label: 'Ertalab (08:30–12:00)' },
  { value: 'Kunduzi (12:00–17:00)', label: 'Kunduzi (12:00–17:00)' },
  { value: 'Kechki (17:00–21:00)', label: 'Kechki (17:00–21:00)' },
  { value: 'Farqi yo\'q', label: 'Farqi yo\'q' },
];

export default function ApplyPage() {
  const { branch } = useParams();
  const isEmbed =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('embed') === '1';

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [course, setCourse] = useState('General English');
  const [preferredTime, setPreferredTime] = useState('Kechki (17:00–21:00)');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedCode, setSubmittedCode] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Ismingizni kiriting.');
      return;
    }
    if (!isValidStrictUzPhone(phone)) {
      setError("To'g'ri telefon raqamini kiriting (+998 90 123 45 67).");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch(resolveApiUrl('/api/public/apply'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: normalizeStrictUzPhone(phone) || phone.trim(),
          interestedCourse: course,
          preferredTime,
          note: note.trim(),
          branchName: branch ? decodeURIComponent(branch) : 'Asosiy filial',
          source: isEmbed ? 'website' : 'instagram',
          sourceDetail: isEmbed ? 'Sayt vidjeti (/apply)' : 'Bio havola (/apply)',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        setError(data?.error || "Arizani yuborib bo'lmadi. Qayta urinib ko'ring.");
        return;
      }
      setSubmittedCode(data.leadCode || 'OK');
    } catch {
      setError("Aloqa uzildi. Internetni tekshirib qayta urinib ko'ring.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 ${
        isEmbed ? 'bg-white' : 'bg-[#F4F6FA]'
      }`}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 sm:p-7 space-y-5 text-slate-900">
        {!isEmbed && (
          <div className="flex items-center gap-3">
            <img
              src="/icon-512.png"
              alt="Blue Education"
              className="w-10 h-10 rounded-xl object-cover border border-slate-200"
            />
            <div>
              <h1 className="text-lg font-bold tracking-[-0.02em] text-slate-900">
                Blue Education
              </h1>
              <p className="text-xs text-slate-600">
                Bepul sinov darsiga yoziling{branch ? ` · ${decodeURIComponent(branch)}` : ''}
              </p>
            </div>
          </div>
        )}

        {submittedCode ? (
          <div className="py-6 text-center space-y-3" data-testid="apply-success">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 size={24} />
            </div>
            <h2 className="text-base font-bold text-slate-900">Arizangiz qabul qilindi!</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tez orada menejerimiz siz bilan bog&apos;lanib, qulay sinov darsi vaqtini belgilaydi.
              {submittedCode !== 'OK' ? ` Ariza raqamingiz: ${submittedCode}` : ''}
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmittedCode('');
                setFullName('');
                setPhone('');
                setNote('');
              }}
              className="h-9 px-4 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Yana ariza yuborish
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5" data-testid="apply-form">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ism va familiya
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Masalan: Alisher Karimov"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Telefon raqam
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(formatUzPhoneInput(e.target.value))}
                placeholder="+998 90 123 45 67"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kurs yo&apos;nalishi
                </label>
                <Select
                  value={course}
                  onChange={setCourse}
                  options={COURSE_OPTIONS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Qulay vaqt
                </label>
                <Select
                  value={preferredTime}
                  onChange={setPreferredTime}
                  options={TIME_OPTIONS}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Izoh (ixtiyoriy)
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Savolingiz yoki darajangiz haqida..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#2563EB] focus:bg-white resize-none"
              />
            </div>

            {error && (
              <div className="rounded-xl px-3 py-2 bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>
                  <span>Ariza yuborish</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 pt-1">
              <ShieldCheck size={12} />
              <span>Ma&apos;lumotlaringiz faqat markaz bilan bog&apos;lanish uchun ishlatiladi</span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
