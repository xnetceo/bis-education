import React, { useState, useEffect } from 'react';
import { Upload, Users, Sparkles, PhoneCall, Loader2, CheckCircle2, UserPlus } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { useTheme } from '../../shared/hooks/useTheme';
import Select from '../../shared/components/ui/Select';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

function parseCsvText(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    if (i === 0 && /ism|name|telefon|phone/i.test(lines[0])) continue;
    rows.push({
      fullName: cols[0] || '',
      phone: cols[1] || '',
      groupCode: cols[2] || '',
      debtSom: Number(String(cols[3] || '0').replace(/[^\d.-]/g, '')) || 0,
      course: cols[4] || '',
    });
  }
  return rows;
}

export default function ReceptionMigrationPage() {
  const { isDark } = useTheme();
  const [target, setTarget] = useState('students');
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Telephony config
  const [telCfg, setTelCfg] = useState({ provider: 'onlinepbx', apiUrl: '', apiKey: '', webhookSecret: '', callerId: '', isActive: false, webhookUrl: '', connected: false });

  // Waitlist & Schedule AI
  const [waitlist, setWaitlist] = useState([]);
  const [advisor, setAdvisor] = useState(null);

  // Create Parent Account (P-101)
  const [parentForm, setParentForm] = useState({ fullName: '', phone: '', studentIdsCsv: '' });
  const [parentMsg, setParentMsg] = useState('');

  useEffect(() => {
    Promise.all([
      fetch(resolveApiUrl('/api/reception/telephony'), { headers: authHeaders() }).then((r) => r.json()).catch(() => null),
      fetch(resolveApiUrl('/api/reception/leads/grouped-waitlist'), { headers: authHeaders() }).then((r) => r.json()).catch(() => null),
      fetch(resolveApiUrl('/api/reception/schedule/ai-advisor'), { headers: authHeaders() }).then((r) => r.json()).catch(() => null),
    ]).then(([t, w, a]) => {
      if (t?.ok) setTelCfg((prev) => ({ ...prev, ...t }));
      if (w?.ok) setWaitlist(w.items || []);
      if (a?.ok) setAdvisor(a);
    });
  }, []);

  const cardCls = isDark
    ? 'bg-[#0F1011] border border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border border-slate-200 text-slate-900';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const inputCls = isDark
    ? 'h-9 px-3 rounded-lg bg-[#141516] border border-[#23252A] text-xs text-white outline-none focus:border-[#2563EB]'
    : 'h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 outline-none focus:border-[#2563EB]';

  const runImport = async (dryRun) => {
    const rows = parseCsvText(csvText);
    if (rows.length === 0) {
      setStatusMsg('Avval CSV / Excel qatorlarini kiriting.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      const r = await fetch(resolveApiUrl('/api/reception/migration/import'), {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ target, dryRun, rows }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Import xatosi');
      setPreview(d);
      if (!dryRun) {
        setStatusMsg(`${d.summary.imported} ta yozuv bazaga muvaffaqiyatli ko'chirildi!`);
      }
    } catch (err) {
      setStatusMsg(err?.message || 'Xatolik');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTelephony = async (e) => {
    e.preventDefault();
    const r = await fetch(resolveApiUrl('/api/reception/telephony'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(telCfg),
    });
    const d = await r.json();
    setStatusMsg(d.message || d.error || '');
  };

  const handleCreateParent = async (e) => {
    e.preventDefault();
    setParentMsg('');
    const studentIds = parentForm.studentIdsCsv.split(',').map((s) => s.trim()).filter(Boolean);
    const r = await fetch(resolveApiUrl('/api/reception/parents'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ fullName: parentForm.fullName, phone: parentForm.phone, studentIds }),
    });
    const d = await r.json();
    setParentMsg(d.message || d.error || '');
    if (d.ok) setParentForm({ fullName: '', phone: '', studentIdsCsv: '' });
  };

  return (
    <div className="space-y-5 max-w-5xl" data-testid="reception-migration-page">
      <div>
        <h1 className="text-xl font-bold tracking-[-0.02em]">Ko&apos;chirish, Telefoniya, Kutish guruhlari va Ota-ona akkaunti</h1>
        <p className={`text-xs mt-0.5 ${muted}`}>Eski tizimdan Excel/CSV import, IP-telefoniya audio yozuv webhooki, AI bo&apos;sh xona tavsiyasi va Blue Parent akkaunti yaratish</p>
      </div>

      {statusMsg && <div className={`rounded-xl px-4 py-2.5 border text-xs ${borderCls}`}>{statusMsg}</div>}

      {/* 1. Legacy System Migration */}
      <section className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold"><Upload size={15} className="text-[#2563EB]" /> Eski tizimdan ma&apos;lumot ko&apos;chirish (CSV / Excel)</div>
          <div className="w-44">
            <Select value={target} onChange={setTarget} options={[{ value: 'students', label: "O'quvchilar + Qarz" }, { value: 'leads', label: 'Lidlar bazasi' }]} />
          </div>
        </div>
        <p className={`text-xs ${muted}`}>
          Excel&apos;dan nusxa olib shu yerga tashlang: <code>Ism, Telefon, Guruh kodi, Qarz (so&apos;m), Kurs</code>. Takroriy telefonlar avtomatik o&apos;tkazib yuboriladi.
        </p>
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Ali Valiyev, +998901234567, ENG-101, 450000, General English"
          className={`w-full p-3 rounded-xl border text-xs font-mono outline-none ${isDark ? 'bg-[#141516] border-[#23252A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => runImport(true)} className={`h-9 px-3.5 rounded-lg border text-xs font-semibold cursor-pointer ${borderCls}`}>
            {busy ? <Loader2 size={13} className="animate-spin inline" /> : 'Tekshirish (Preview)'}
          </button>
          <button type="button" disabled={busy || !preview} onClick={() => runImport(false)} className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
            Bazaga ko&apos;chirish
          </button>
        </div>
        {preview?.summary && (
          <div className={`rounded-xl p-3 border text-xs space-y-1 ${borderCls}`}>
            <div className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-[#27a644]" />
              Jami: {preview.summary.total} · Tayyor: {preview.summary.valid} · Takroriy: {preview.summary.duplicates} · Xato: {preview.summary.invalid}
            </div>
            <div className={muted}>Jami boshlang&apos;ich qarz balansi: {Number(preview.summary.totalOpeningDebtSom || 0).toLocaleString('uz-UZ')} so&apos;m</div>
          </div>
        )}
      </section>

      {/* 2. Create Blue Parent Account */}
      <section className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
        <div className="flex items-center gap-2 text-sm font-semibold"><UserPlus size={15} className="text-[#2563EB]" /> Blue Parent (Ota-ona ilovasi) akkaunti yaratish</div>
        <p className={`text-xs ${muted}`}>Bir ota-onaga bir nechta farzand UUID ni vergul bilan biriktirish mumkin. Login: <code>/login/parent</code></p>
        <form onSubmit={handleCreateParent} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input type="text" required placeholder="Ota-ona ismi" value={parentForm.fullName} onChange={(e) => setParentForm((p) => ({ ...p, fullName: e.target.value }))} className={inputCls} />
          <input type="tel" required placeholder="+998 90 123 45 67" value={parentForm.phone} onChange={(e) => setParentForm((p) => ({ ...p, phone: e.target.value }))} className={inputCls} />
          <input type="text" required placeholder="Farzand UUID (vergul bilan)" value={parentForm.studentIdsCsv} onChange={(e) => setParentForm((p) => ({ ...p, studentIdsCsv: e.target.value }))} className={inputCls} />
          <button type="submit" className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">Yaratish / Biriktirish</button>
        </form>
        {parentMsg && <div className="text-xs font-semibold text-[#27a644]">{parentMsg}</div>}
      </section>

      {/* 3. IP-Telephony Ready Setup (Audio Recording Webhook) */}
      <section className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold"><PhoneCall size={15} className="text-[#2563EB]" /> IP-Telefoniya (Qo&apos;ng&apos;iroq yozib olish)</div>
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${telCfg.connected ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
            {telCfg.connected ? 'Ulangan' : 'Ulanmagan'}
          </span>
        </div>
        <p className={`text-xs ${muted}`}>
          OnlinePBX / Sipuni / Utel webhook manzili: <code className="break-all">{telCfg.webhookUrl}</code>
        </p>
        <form onSubmit={handleSaveTelephony} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <Select value={telCfg.provider} onChange={(v) => setTelCfg((p) => ({ ...p, provider: v }))} options={[{ value: 'onlinepbx', label: 'OnlinePBX' }, { value: 'sipuni', label: 'Sipuni' }, { value: 'utel', label: 'Utel' }, { value: 'custom', label: 'Custom Webhook' }]} />
          <input type="text" placeholder="API URL" value={telCfg.apiUrl} onChange={(e) => setTelCfg((p) => ({ ...p, apiUrl: e.target.value }))} className={inputCls} />
          <input type="password" placeholder="API Key (ixtiyoriy)" value={telCfg.apiKey || ''} onChange={(e) => setTelCfg((p) => ({ ...p, apiKey: e.target.value }))} className={inputCls} />
          <button type="submit" className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">Saqlash</button>
        </form>
      </section>

      {/* 4. Grouped Waitlist + Schedule AI Advisor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
          <div className="flex items-center gap-2 text-sm font-semibold"><Users size={15} className="text-[#2563EB]" /> Guruhlab kutish ro&apos;yxati</div>
          {waitlist.length === 0 ? (
            <p className={`text-xs ${muted}`}>Kutayotgan lidlar yo&apos;q.</p>
          ) : (
            <div className="space-y-2">
              {waitlist.slice(0, 8).map((w) => (
                <div key={w.key} className={`rounded-xl p-3 border flex items-center justify-between text-xs ${borderCls}`}>
                  <div><div className="font-semibold">{w.course}</div><div className={muted}>{w.preferredTime}</div></div>
                  <span className="px-2 py-0.5 rounded bg-[#2563EB]/12 text-[#2563EB] font-bold tabular-nums">{w.count} ta lid</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
          <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} className="text-[#2563EB]" /> Dars jadvali — Bo&apos;sh xona va vaqtlar</div>
          <div className="flex flex-wrap gap-1.5">
            {(advisor?.freeSlots || []).slice(0, 10).map((fs, i) => (
              <span key={i} className={`px-2 py-1 rounded-lg border text-[11px] tabular-nums ${borderCls}`}>
                {fs.days} · {fs.time} ({fs.room})
              </span>
            ))}
          </div>
          {(advisor?.demandSuggestions || []).length > 0 && (
            <div className="pt-2 space-y-1 text-xs">
              <div className={`font-semibold ${muted}`}>Yangi guruh ochish tavsiyasi:</div>
              {advisor.demandSuggestions.map((d, i) => (
                <div key={i} className="flex justify-between">
                  <span>{d.label}</span>
                  <strong className={d.readyToOpenGroup ? 'text-[#27a644]' : muted}>{d.waitingCount} ta kutmoqda</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
