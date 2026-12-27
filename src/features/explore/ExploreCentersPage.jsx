import React, { useEffect, useState } from 'react';
import { Building2, Clock, Users, CheckCircle2, XCircle, Loader2, ArrowLeft, FileCheck2, MessageSquare } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { formatUzPhoneInput } from '../../shared/utils/validation';

export default function ExploreCentersPage() {
  const [centers, setCenters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCenter, setSelectedCenter] = useState(null);
  const [openGroups, setOpenGroups] = useState([]);
  const [tests, setTests] = useState([]);
  const [activeTest, setActiveTest] = useState(null);
  const [answers, setAnswers] = useState({});
  const [candName, setCandName] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [candGroup, setCandGroup] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [inquiryMsg, setInquiryMsg] = useState('');
  const [inquiryNote, setInquiryNote] = useState('');

  useEffect(() => {
    fetch(resolveApiUrl('/api/public/centers'))
      .then((r) => r.json())
      .then((d) => setCenters(Array.isArray(d?.items) ? d.items : []))
      .finally(() => setLoading(false));
  }, []);

  const openCenter = async (c) => {
    setSelectedCenter(c);
    setActiveTest(null);
    setTestResult(null);
    setInquiryMsg('');
    setCandGroup('');
    const [gRes, tRes] = await Promise.all([
      fetch(resolveApiUrl(`/api/public/centers/${encodeURIComponent(c.centerCode)}/open-groups`)).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch(resolveApiUrl(`/api/public/centers/${encodeURIComponent(c.centerCode)}/tests`)).then((r) => r.json()).catch(() => ({ items: [] })),
    ]);
    setOpenGroups(Array.isArray(gRes?.items) ? gRes.items : []);
    setTests(Array.isArray(tRes?.items) ? tRes.items : []);
  };

  const handleSubmitTest = async (e) => {
    e.preventDefault();
    if (!selectedCenter || !activeTest) return;
    setBusy(true);
    try {
      const orderedAnswers = activeTest.questions.map((_, i) => (answers[i] !== undefined ? answers[i] : null));
      const r = await fetch(
        resolveApiUrl(`/api/public/centers/${encodeURIComponent(selectedCenter.centerCode)}/tests/${encodeURIComponent(activeTest.id)}/submit`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answers: orderedAnswers,
            fullName: candName.trim(),
            phone: candPhone.trim(),
            groupCode: candGroup,
          }),
        }
      );
      const d = await r.json();
      setTestResult(d);
    } finally {
      setBusy(false);
    }
  };

  const handleInquiry = async (kind, groupCode = '') => {
    if (!selectedCenter || !candName.trim() || !candPhone.trim()) {
      setInquiryMsg("So'rov yuborish uchun ism va telefon raqamingizni kiriting.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(resolveApiUrl(`/api/public/centers/${encodeURIComponent(selectedCenter.centerCode)}/inquiry`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: candName.trim(),
          phone: candPhone.trim(),
          groupCode,
          kind,
          note: inquiryNote.trim(),
        }),
      });
      const d = await r.json();
      setInquiryMsg(d.message || d.error || '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] px-4 py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/icon-512.png" alt="Blue" className="w-10 h-10 rounded-xl object-cover border border-[var(--border-primary)]" />
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Blue — O&apos;quv markazlar va Daraja testi</h1>
              <p className="text-xs text-[var(--text-secondary)]">O&apos;zingizga mos markazni tanlang, bo&apos;sh guruhlarni ko&apos;ring va testdan o&apos;ting</p>
            </div>
          </div>
          {selectedCenter && (
            <button
              type="button"
              onClick={() => {
                setSelectedCenter(null);
                setActiveTest(null);
                setTestResult(null);
              }}
              className="h-9 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={14} /> Barcha markazlar
            </button>
          )}
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-[var(--text-secondary)]"><Loader2 size={18} className="animate-spin inline mr-2" /> Yuklanmoqda...</div>
        ) : !selectedCenter ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {centers.length === 0 ? (
              <div className="col-span-full rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] p-10 text-center text-sm text-[var(--text-secondary)]">
                Hozircha ochiq markazlar yo&apos;q.
              </div>
            ) : (
              centers.map((c) => (
                <button
                  key={c.centerId}
                  type="button"
                  onClick={() => openCenter(c)}
                  className="text-left rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] p-5 space-y-2.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                        <Building2 size={18} />
                      </div>
                      <div>
                        <div className="text-base font-bold">{c.name}</div>
                        <div className="text-xs text-[var(--text-secondary)]">Kod: {c.centerCode} {c.city ? `· ${c.city}` : ''}</div>
                      </div>
                    </div>
                  </div>
                  {c.description && <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{c.description}</p>}
                  <div className="flex items-center gap-3 text-xs pt-1 text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1"><Users size={13} /> {c.openGroupsCount} ta ochiq guruh</span>
                    <span className="inline-flex items-center gap-1"><FileCheck2 size={13} /> {c.testsCount} ta test</span>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] p-5">
              <div className="text-lg font-bold">{selectedCenter.name}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                Markaz kodi: <strong>{selectedCenter.centerCode}</strong> {selectedCenter.address ? `· ${selectedCenter.address}` : ''}
              </div>
            </div>

            {/* Candidate contact box (optional for test, required for booking/support) */}
            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={candName}
                onChange={(e) => setCandName(e.target.value)}
                placeholder="Ismingiz (yozilish uchun)"
                className="h-10 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs outline-none focus:border-[var(--accent-primary)]"
              />
              <input
                type="tel"
                value={candPhone}
                onChange={(e) => setCandPhone(formatUzPhoneInput(e.target.value))}
                placeholder="+998 90 123 45 67"
                className="h-10 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs tabular-nums outline-none focus:border-[var(--accent-primary)]"
              />
              <input
                type="text"
                value={inquiryNote}
                onChange={(e) => setInquiryNote(e.target.value)}
                placeholder="Savol yoki izoh (ixtiyoriy)"
                className="h-10 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs outline-none focus:border-[var(--accent-primary)]"
              />
              {inquiryMsg && <div className="sm:col-span-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{inquiryMsg}</div>}
            </div>

            {/* Open (non-full) groups */}
            <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">To&apos;lmagan (ochiq) guruhlar</h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleInquiry('support')}
                  className="h-8 px-3 rounded-lg border border-[var(--border-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--accent-primary)]"
                >
                  <MessageSquare size={13} /> Supportga yozish
                </button>
              </div>
              {openGroups.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">Hozircha bo&apos;sh o&apos;rinli ochiq guruhlar kiritilmagan.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {openGroups.map((g) => (
                    <div key={g.groupId} className="rounded-xl p-3.5 bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{g.groupCode}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold">{g.spotsLeft} joy bo&apos;sh</span>
                      </div>
                      <div className="text-[var(--text-secondary)] flex items-center gap-2">
                        <span>{g.level || g.direction}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1"><Clock size={11} /> {g.startTime}–{g.endTime}</span>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCandGroup(g.groupCode);
                          handleInquiry('trial', g.groupCode);
                        }}
                        className="w-full h-8 rounded-lg bg-[var(--accent-primary)] hover:opacity-95 text-white font-semibold cursor-pointer"
                      >
                        Sinov darsiga yozilish
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Placement / Mock Tests */}
            <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] p-5 space-y-3">
              <h2 className="text-sm font-bold">Darajani aniqlash testlari (Placement / Mock)</h2>
              {tests.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">Ushbu markaz hali test yuklamagan. Markaz supportiga murojaat qilishingiz mumkin.</p>
              ) : !activeTest ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {tests.map((t) => (
                    <div key={t.id} className="rounded-xl p-4 bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-xs">
                      <div className="font-bold text-sm">{t.title}</div>
                      <div className="text-[var(--text-secondary)]">Daraja: {t.levelTarget} · {t.questionsCount} savol · O&apos;tish bali: {t.passingScorePct}%</div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTest(t);
                          setAnswers({});
                          setTestResult(null);
                        }}
                        className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-white font-semibold cursor-pointer"
                      >
                        Testni boshlash
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <form onSubmit={handleSubmitTest} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm">{activeTest.title} ({activeTest.levelTarget})</div>
                    <button type="button" onClick={() => setActiveTest(null)} className="text-xs text-[var(--text-secondary)] cursor-pointer">Bekor qilish</button>
                  </div>
                  {activeTest.questions.map((q, qi) => (
                    <div key={qi} className="rounded-xl p-4 bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-xs">
                      <div className="font-semibold">{qi + 1}. {q.prompt}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, oi) => (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => setAnswers((p) => ({ ...p, [qi]: oi }))}
                            className={`text-left px-3 py-2 rounded-lg border cursor-pointer ${
                              answers[qi] === oi ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white font-semibold' : 'border-[var(--border-primary)] hover:border-[var(--accent-primary)]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button type="submit" disabled={busy} className="h-10 px-5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-semibold cursor-pointer">
                    {busy ? 'Tekshirilmoqda...' : 'Natijani tekshirish'}
                  </button>
                  {testResult && (
                    <div className={`rounded-xl p-4 border text-xs flex items-center gap-2.5 ${testResult.passed ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
                      {testResult.passed ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                      <span>{testResult.message} {testResult.leadCreated ? '(Natija markazga yuborildi!)' : ''}</span>
                    </div>
                  )}
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

