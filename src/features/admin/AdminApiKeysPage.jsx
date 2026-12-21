import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, KeyRound, Loader2, Play, Plus, Trash2, X, XCircle } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const PROVIDER_OPTIONS = [
  { value: 'groq', label: 'Groq (Whisper / Qwen / GPT-OSS)' },
  { value: 'explabs', label: 'ExpLabs (GPT-6 Luna / DeepSeek)' },
  { value: 'nvidia', label: 'NVIDIA NIM' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic Claude' },
  { value: 'custom', label: 'Custom (OpenAI-compatible Base URL)' },
];

export default function AdminApiKeysPage() {
  const { toast } = useToast();
  const [envKeys, setEnvKeys] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState('');
  const [form, setForm] = useState({
    provider: 'groq',
    label: '',
    apiKey: '',
    baseUrl: '',
    defaultModel: '',
    priority: '10',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getApiKeys();
      setEnvKeys(Array.isArray(res.envKeys) ? res.envKeys : []);
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      toast.error(err?.message || "API kalitlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.apiKey.trim()) {
      toast.error('API token kiriting.');
      return;
    }
    setSaving(true);
    try {
      const res = await adminApi.createApiKey({
        ...form,
        priority: Number(form.priority) || 10,
      });
      toast.success(res.message || 'API kalit saqlandi!', { force: true });
      setModalOpen(false);
      setForm({ provider: 'groq', label: '', apiKey: '', baseUrl: '', defaultModel: '', priority: '10' });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (k) => {
    try {
      await adminApi.updateApiKey(k.id, { isActive: !k.isActive });
      toast.success(k.isActive ? "Kalit vaqtincha o'chirildi" : 'Kalit yoqildi', { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Yangilab bo‘lmadi.');
    }
  };

  const handleTest = async (id) => {
    setTestingId(id);
    try {
      const res = await adminApi.testApiKey(id);
      if (res.ok) toast.success(res.message, { force: true });
      else toast.error(res.message || res.error || 'Sinov muvaffaqiyatsiz.');
      await load();
    } catch (err) {
      toast.error(err?.message || 'Sinovda xatolik.');
    } finally {
      setTestingId('');
    }
  };

  const handleDelete = async (id) => {
    try {
      await adminApi.deleteApiKey(id);
      toast.success("API kalit o'chirildi", { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || "O'chirishda xatolik.");
    }
  };

  const cardStyle = { background: 'var(--bg-card)', border: '1px solid var(--border-primary)' };
  const inputStyle = { background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Bu yerdan qo&apos;shilgan API tokenlar <strong>AES-256-GCM</strong> bilan shifrlangan holda bazada saqlanadi va qayta ishga tushirmasdan AI Router&apos;da darhol ishlaydi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="h-9 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Plus size={14} />
          <span>Yangi API token</span>
        </button>
      </div>

      {/* .env Active Providers */}
      <div className="rounded-xl p-4 space-y-3" style={cardStyle}>
        <h2 className="text-sm font-semibold">Server (.env) asosiy kalitlari</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {envKeys.map((ek) => (
            <div key={ek.provider} className="rounded-lg p-3 flex items-center justify-between" style={inputStyle}>
              <span className="text-xs font-semibold uppercase">{ek.provider}</span>
              <span
                className="text-[11px] font-semibold"
                style={{ color: ek.configured ? '#27a644' : 'var(--text-secondary)' }}
              >
                {ek.configured ? 'Ulangan' : "Yo'q"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Dynamic DB Keys */}
      <div className="rounded-xl overflow-hidden" style={cardStyle}>
        <div className="px-4 py-3 text-sm font-semibold" style={{ borderBottom: '1px solid var(--border-primary)' }}>
          Qo&apos;shimcha API tokenlar ({items.length})
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <KeyRound size={24} className="mx-auto" style={{ color: 'var(--text-secondary)' }} />
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Hali qo&apos;shimcha API kalit qo&apos;shilmagan. Yuklamani bo&apos;lishish yoki yangi model ulash uchun «Yangi API token» bosing.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2.5 px-4 font-semibold">Nom / Provayder</th>
                  <th className="py-2.5 px-4 font-semibold">Kalit (yashirilgan)</th>
                  <th className="py-2.5 px-4 font-semibold">Model / URL</th>
                  <th className="py-2.5 px-4 font-semibold">Sinov</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Amallar</th>
                </tr>
              </thead>
              <tbody>
                {items.map((k) => (
                  <tr key={k.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold">{k.label}</div>
                      <div className="text-[11px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                        {k.provider} · Ustuvorlik: {k.priority}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">{k.hint}</td>
                    <td className="py-2.5 px-4 text-[11px]">
                      <div>{k.defaultModel || 'Avto'}</div>
                      <div className="truncate max-w-[200px]" style={{ color: 'var(--text-secondary)' }}>{k.baseUrl || 'Standart'}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      {k.lastTestOk === true ? (
                        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: '#27a644' }}>
                          <CheckCircle2 size={13} /> OK
                        </span>
                      ) : k.lastTestOk === false ? (
                        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: '#DC2626' }} title={k.lastTestError}>
                          <XCircle size={13} /> {k.lastTestError || 'Xato'}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>Sinalmagan</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={testingId === k.id}
                          onClick={() => handleTest(k.id)}
                          className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={inputStyle}
                        >
                          {testingId === k.id ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
                          <span>Sinash</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggle(k)}
                          className="h-7 px-2.5 rounded text-[11px] font-semibold cursor-pointer"
                          style={{
                            background: k.isActive ? 'rgba(39,166,68,0.14)' : 'var(--bg-secondary)',
                            color: k.isActive ? '#27a644' : 'var(--text-secondary)',
                          }}
                        >
                          {k.isActive ? 'Faol' : "O'chiq"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(k.id)}
                          className="h-7 w-7 rounded inline-flex items-center justify-center cursor-pointer"
                          style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}
                          title="O'chirish"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
          <div className="w-full max-w-md rounded-2xl p-5 space-y-4" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Yangi AI API token qo&apos;shish</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleAdd} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Provayder</label>
                <Select
                  value={form.provider}
                  onChange={(v) => setForm((p) => ({ ...p, provider: v }))}
                  options={PROVIDER_OPTIONS}
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Nomi (masalan: Groq zaxira #2)</label>
                <input type="text" required value={form.label} onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>API Token *</label>
                <input type="password" required value={form.apiKey} onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))} placeholder="gsk_... / sk-..." className="w-full h-9 px-3 rounded-lg font-mono" style={inputStyle} />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Model (ixtiyoriy)</label>
                  <input type="text" value={form.defaultModel} onChange={(e) => setForm((p) => ({ ...p, defaultModel: e.target.value }))} placeholder="gpt-4o-mini" className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Ustuvorlik (1-100)</label>
                  <input type="number" min={1} max={100} value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))} className="w-full h-9 px-3 rounded-lg tabular-nums" style={inputStyle} />
                </div>
              </div>
              {(form.provider === 'custom' || form.provider === 'explabs' || form.provider === 'openai') && (
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Base URL (ixtiyoriy)</label>
                  <input type="url" value={form.baseUrl} onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))} placeholder="https://api.openai.com/v1" className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-3.5 rounded-lg cursor-pointer" style={inputStyle}>Bekor qilish</button>
                <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer" style={{ background: 'var(--accent-primary)' }}>
                  {saving && <Loader2 size={13} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

