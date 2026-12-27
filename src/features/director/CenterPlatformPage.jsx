import React, { useEffect, useState, useCallback } from 'react';
import { Building2, Plus, Trash2, Loader2, Save } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { useTheme } from '../../shared/hooks/useTheme';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export default function CenterPlatformPage() {
  const { isDark } = useTheme();
  const [center, setCenter] = useState(null);
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  // New placement test form
  const [testTitle, setTestTitle] = useState('');
  const [levelTarget, setLevelTarget] = useState('Elementary');
  const [passingPct, setPassingPct] = useState(60);
  const [qPrompt, setQPrompt] = useState('');
  const [qOpts, setQOpts] = useState(['', '', '', '']);
  const [qCorrect, setQCorrect] = useState(0);
  const [draftQuestions, setDraftQuestions] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, t] = await Promise.all([
        fetch(resolveApiUrl('/api/centers/current'), { headers: authHeaders() }).then((r) => r.json()).catch(() => null),
        fetch(resolveApiUrl('/api/centers/placement-tests'), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
      ]);
      if (c?.ok) setCenter(c.center);
      setTests(Array.isArray(t?.items) ? t.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cardCls = isDark
    ? 'bg-[#0F1011] border border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border border-slate-200 text-slate-900';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const inputCls = isDark
    ? 'h-9 px-3 rounded-lg bg-[#141516] border border-[#23252A] text-xs text-white outline-none focus:border-[#2563EB]'
    : 'h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 outline-none focus:border-[#2563EB]';

  const handleSaveCenter = async () => {
    if (!center) return;
    const r = await fetch(resolveApiUrl('/api/centers/current'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({
        name: center.name,
        city: center.city,
        address: center.address,
        phone: center.phone,
        description: center.description,
        isPublic: center.is_public,
        usePlatformCatalog: center.use_platform_catalog !== false,
        paymentMethods: center.payment_methods_json,
      }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    if (d.ok && d.center) setCenter(d.center);
  };

  const addDraftQuestion = () => {
    const cleanOpts = qOpts.map((o) => o.trim()).filter(Boolean);
    if (!qPrompt.trim() || cleanOpts.length < 2) return;
    setDraftQuestions((p) => [...p, { prompt: qPrompt.trim(), options: cleanOpts, correctIndex: Math.min(qCorrect, cleanOpts.length - 1) }]);
    setQPrompt('');
    setQOpts(['', '', '', '']);
    setQCorrect(0);
  };

  const handleCreateTest = async (e) => {
    e.preventDefault();
    if (!testTitle.trim() || draftQuestions.length === 0) return;
    const r = await fetch(resolveApiUrl('/api/centers/placement-tests'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ title: testTitle.trim(), levelTarget, passingScorePct: passingPct, questions: draftQuestions }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    if (d.ok) {
      setTestTitle('');
      setDraftQuestions([]);
      load();
    }
  };

  const handleDeleteTest = async (id) => {
    await fetch(resolveApiUrl(`/api/centers/placement-tests/${encodeURIComponent(id)}`), { method: 'DELETE', headers: authHeaders() });
    load();
  };

  if (loading) {
    return <div className="py-16 text-center text-xs"><Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda...</div>;
  }

  return (
    <div className="space-y-5 max-w-5xl" data-testid="center-platform-page">
      <div>
        <h1 className="text-xl font-bold tracking-[-0.02em]">Markaz platformasi, 6 ta to&apos;lov usuli va Testlar</h1>
        <p className={`text-xs mt-0.5 ${muted}`}>O&apos;quvchiga beriladigan doimiy ID prefiksi: <strong>{center?.center_code || 'BIS'}-XXXXXX</strong> · Ochiq vitrina: <code>/explore</code></p>
      </div>

      {msg && <div className={`rounded-xl px-4 py-2.5 border text-xs ${borderCls}`}>{msg}</div>}

      {center && (
        <section className={`rounded-2xl p-5 space-y-4 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold"><Building2 size={16} className="text-[#2563EB]" /> Markaz ma&apos;lumotlari</div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={center.use_platform_catalog !== false}
                  onChange={(e) => setCenter((p) => ({ ...p, use_platform_catalog: e.target.checked }))}
                />
                <span>Standart katalog kitoblari</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(center.is_public)}
                  onChange={(e) => setCenter((p) => ({ ...p, is_public: e.target.checked }))}
                />
                <span>/explore da ko&apos;rsatish</span>
              </label>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input value={center.name || ''} onChange={(e) => setCenter((p) => ({ ...p, name: e.target.value }))} placeholder="Markaz nomi" className={inputCls} />
            <input value={center.city || ''} onChange={(e) => setCenter((p) => ({ ...p, city: e.target.value }))} placeholder="Shahar" className={inputCls} />
            <input value={center.phone || ''} onChange={(e) => setCenter((p) => ({ ...p, phone: e.target.value }))} placeholder="Telefon" className={inputCls} />
          </div>
          <textarea
            rows={2}
            value={center.description || ''}
            onChange={(e) => setCenter((p) => ({ ...p, description: e.target.value }))}
            placeholder="Markaz haqida qisqa tavsif..."
            className={`w-full p-3 rounded-lg border text-xs outline-none ${isDark ? 'bg-[#141516] border-[#23252A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
          />

          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold">6 ta to&apos;lov / tarif usuli (4 ta asosiy + 2 ta qo&apos;shimcha — narxlar kiritilmagan)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(center.payment_methods_json || []).map((pm, idx) => (
                <div key={pm.slot || idx} className={`rounded-xl p-3 border space-y-2 text-xs ${borderCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      #{pm.slot || idx + 1} · {pm.tier === 'auxiliary' ? "Qo'shimcha (aloqa)" : 'Asosiy'}
                    </span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pm.enabled)}
                        onChange={(e) => {
                          const next = [...center.payment_methods_json];
                          next[idx] = { ...pm, enabled: e.target.checked };
                          setCenter((p) => ({ ...p, payment_methods_json: next }));
                        }}
                      />
                      <span>Faol</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={pm.label || ''}
                      onChange={(e) => {
                        const next = [...center.payment_methods_json];
                        next[idx] = { ...pm, label: e.target.value };
                        setCenter((p) => ({ ...p, payment_methods_json: next }));
                      }}
                      placeholder="Nomi"
                      className={inputCls}
                    />
                    <input
                      type="number"
                      min={0}
                      value={pm.price_som ?? ''}
                      onChange={(e) => {
                        const next = [...center.payment_methods_json];
                        next[idx] = { ...pm, price_som: e.target.value === '' ? null : Number(e.target.value) };
                        setCenter((p) => ({ ...p, payment_methods_json: next }));
                      }}
                      placeholder="Narx belgilanmagan"
                      className={inputCls}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button type="button" onClick={handleSaveCenter} className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Save size={14} /> Saqlash
          </button>
        </section>
      )}

      {/* Placement / Mock Tests Manager */}
      <section className={`rounded-2xl p-5 space-y-4 ${cardCls}`}>
        <div className="text-sm font-semibold">Placement / Mock testlar ({tests.length})</div>
        <form onSubmit={handleCreateTest} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input required value={testTitle} onChange={(e) => setTestTitle(e.target.value)} placeholder="Test nomi (masalan: Elementary kirish testi)" className={inputCls} />
            <input value={levelTarget} onChange={(e) => setLevelTarget(e.target.value)} placeholder="Daraja (Elementary, B1, IELTS)" className={inputCls} />
            <input type="number" min={0} max={100} value={passingPct} onChange={(e) => setPassingPct(Number(e.target.value))} placeholder="O'tish bali (%)" className={inputCls} />
          </div>
          <div className={`rounded-xl p-3.5 border space-y-2.5 ${borderCls}`}>
            <input value={qPrompt} onChange={(e) => setQPrompt(e.target.value)} placeholder="Savol matni..." className={`${inputCls} w-full`} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {qOpts.map((val, oi) => (
                <div key={oi} className="flex items-center gap-2">
                  <input type="radio" name="correctOpt" checked={qCorrect === oi} onChange={() => setQCorrect(oi)} />
                  <input
                    value={val}
                    onChange={(e) => setQOpts((p) => p.map((x, idx) => (idx === oi ? e.target.value : x)))}
                    placeholder={`Variant ${oi + 1}`}
                    className={`${inputCls} flex-1`}
                  />
                </div>
              ))}
            </div>
            <button type="button" onClick={addDraftQuestion} className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center gap-1 ${borderCls}`}>
              <Plus size={13} /> Savol qo&apos;shish ({draftQuestions.length})
            </button>
          </div>
          <button type="submit" disabled={draftQuestions.length === 0} className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
            Testni saqlash
          </button>
        </form>

        <div className="divide-y divide-slate-500/10">
          {tests.map((t) => (
            <div key={t.id} className="py-3 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold">{t.title}</div>
                <div className={muted}>{t.level_target} · {Array.isArray(t.questions_json) ? t.questions_json.length : 0} savol · O&apos;tish: {t.passing_score_pct}%</div>
              </div>
              <button type="button" onClick={() => handleDeleteTest(t.id)} className="text-rose-500 cursor-pointer" aria-label="O'chirish"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

