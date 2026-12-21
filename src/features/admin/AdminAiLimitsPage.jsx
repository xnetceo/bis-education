import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Loader2, Plus, Save, Search, ShieldBan, ShieldCheck, Trash2, X } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

function fmtRole(r) {
  const low = String(r || '').toLowerCase();
  if (low === 'student') return "O'quvchilar";
  if (low === 'main_teacher') return 'Asosiy ustozlar';
  if (low === 'support_teacher') return 'Support ustozlar';
  if (low === 'reception') return 'Reception';
  if (low === 'director') return 'Direktor';
  return r;
}

function fmtNum(v) {
  return Number(v || 0).toLocaleString('uz-UZ');
}

export default function AdminAiLimitsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({ globalEnabled: true, disabledMessage: '', usdToUzsRate: 12800 });
  const [savingSettings, setSavingSettings] = useState(false);
  const [roleLimits, setRoleLimits] = useState([]);
  const [userOverrides, setUserOverrides] = useState([]);
  const [users, setUsers] = useState([]);
  const [savingRoleKey, setSavingRoleKey] = useState('');
  const [searchQ, setSearchQ] = useState('');

  // Modal for adding/editing user override
  const [overrideModal, setOverrideModal] = useState(null);
  const [savingOverride, setSavingOverride] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAiLimits();
      setSettings(res.settings || { globalEnabled: true, disabledMessage: '', usdToUzsRate: 12800 });
      setRoleLimits(Array.isArray(res.roleLimits) ? res.roleLimits : []);
      setUserOverrides(Array.isArray(res.userOverrides) ? res.userOverrides : []);
      setUsers(Array.isArray(res.users) ? res.users : []);
    } catch (err) {
      toast.error(err?.message || "Limitlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveSettings = async (e) => {
    e?.preventDefault();
    setSavingSettings(true);
    try {
      await adminApi.saveAiSettings(settings);
      toast.success('Global AI sozlamalari saqlandi', { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik.');
    } finally {
      setSavingSettings(false);
    }
  };

  const updateRoleField = (key, field, value) => {
    setRoleLimits((prev) => prev.map((r) => (r.scopeKey === key ? { ...r, [field]: value } : r)));
  };

  const handleSaveRole = async (r) => {
    setSavingRoleKey(r.scopeKey);
    try {
      await adminApi.saveAiLimit({
        scopeType: 'role',
        scopeKey: r.scopeKey,
        dailyTokenLimit: Number(r.dailyTokenLimit) || 0,
        monthlyTokenLimit: Number(r.monthlyTokenLimit) || 0,
        dailyVoiceTurnsLimit: Number(r.dailyVoiceTurnsLimit) || 0,
        monthlyVoiceTurnsLimit: Number(r.monthlyVoiceTurnsLimit) || 0,
        dailyRequestsLimit: Number(r.dailyRequestsLimit) || 0,
        isBlocked: Boolean(r.isBlocked),
        blockReason: r.blockReason || '',
      });
      toast.success(`${fmtRole(r.scopeKey)} limiti saqlandi`, { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik.');
    } finally {
      setSavingRoleKey('');
    }
  };

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    if (!overrideModal?.scopeKey) {
      toast.error('Foydalanuvchini tanlang.');
      return;
    }
    setSavingOverride(true);
    try {
      await adminApi.saveAiLimit({
        scopeType: 'user',
        scopeKey: overrideModal.scopeKey,
        dailyTokenLimit: Number(overrideModal.dailyTokenLimit) || 0,
        monthlyTokenLimit: Number(overrideModal.monthlyTokenLimit) || 0,
        dailyVoiceTurnsLimit: Number(overrideModal.dailyVoiceTurnsLimit) || 0,
        monthlyVoiceTurnsLimit: Number(overrideModal.monthlyVoiceTurnsLimit) || 0,
        dailyRequestsLimit: Number(overrideModal.dailyRequestsLimit) || 0,
        isBlocked: Boolean(overrideModal.isBlocked),
        blockReason: overrideModal.blockReason || '',
      });
      toast.success('Shaxsiy limit saqlandi', { force: true });
      setOverrideModal(null);
      await load();
    } catch (err) {
      toast.error(err?.message || 'Saqlashda xatolik.');
    } finally {
      setSavingOverride(false);
    }
  };

  const handleQuickBlock = async (u, nextBlocked) => {
    const existing = userOverrides.find((o) => o.scopeKey === u.userId);
    try {
      await adminApi.saveAiLimit({
        scopeType: 'user',
        scopeKey: u.userId,
        dailyTokenLimit: existing?.dailyTokenLimit || 0,
        monthlyTokenLimit: existing?.monthlyTokenLimit || 0,
        dailyVoiceTurnsLimit: existing?.dailyVoiceTurnsLimit || 0,
        monthlyVoiceTurnsLimit: existing?.monthlyVoiceTurnsLimit || 0,
        dailyRequestsLimit: existing?.dailyRequestsLimit || 0,
        isBlocked: nextBlocked,
        blockReason: nextBlocked ? "AI dan foydalanish administrator tomonidan to'xtatilgan." : '',
      });
      toast.success(nextBlocked ? `${u.fullName} uchun AI to'xtatildi` : `${u.fullName} uchun AI ochildi`, { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Amal bajarilmadi.');
    }
  };

  const handleDeleteOverride = async (id) => {
    try {
      await adminApi.deleteAiLimit(id);
      toast.success("Shaxsiy limit o'chirildi", { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || "O'chirishda xatolik.");
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return users
      .filter((u) => {
        if (!q) return true;
        return [u.fullName, u.displayCode, u.role].join(' ').toLowerCase().includes(q);
      })
      .slice(0, 50);
  }, [users, searchQ]);

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
  };
  const inputStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  if (loading && roleLimits.length === 0) {
    return <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Global Emergency Switch & Exchange Rate */}
      <form onSubmit={handleSaveSettings} className="rounded-xl p-4 space-y-4" style={cardStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Global AI boshqaruvi</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              O&apos;chirsangiz, barcha foydalanuvchilar (admin bundan mustasno) uchun AI darhol to&apos;xtaydi.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettings((p) => ({ ...p, globalEnabled: !p.globalEnabled }))}
            className="h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            style={{
              background: settings.globalEnabled ? 'rgba(39,166,68,0.14)' : 'rgba(220,38,38,0.14)',
              color: settings.globalEnabled ? '#27a644' : '#DC2626',
              border: '1px solid var(--border-primary)',
            }}
          >
            {settings.globalEnabled ? <ShieldCheck size={14} /> : <ShieldBan size={14} />}
            <span>{settings.globalEnabled ? 'AI Yoqilgan' : "AI To'xtatilgan"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium mb-1">To&apos;xtatilganda ko&apos;rsatiladigan xabar</label>
            <input
              type="text"
              value={settings.disabledMessage}
              onChange={(e) => setSettings((p) => ({ ...p, disabledMessage: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg text-xs"
              style={inputStyle}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">USD → so&apos;m kursi</label>
            <input
              type="number"
              value={settings.usdToUzsRate}
              onChange={(e) => setSettings((p) => ({ ...p, usdToUzsRate: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg text-xs tabular-nums"
              style={inputStyle}
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="h-9 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            {savingSettings ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            <span>Sozlamalarni saqlash</span>
          </button>
        </div>
      </form>

      {/* Role-based Default Limits */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Rollar bo&apos;yicha standart limitlar</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              <strong>0</strong> = cheksiz. O&apos;quvchilar uchun kunlik/oylik ovozli suhbat limiti ham shu yerda belgilanadi.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {roleLimits.map((r) => (
            <div key={r.scopeKey} className="rounded-xl p-4 space-y-3" style={cardStyle}>
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold">{fmtRole(r.scopeKey)}</div>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(r.isBlocked)}
                    onChange={(e) => updateRoleField(r.scopeKey, 'isBlocked', e.target.checked)}
                  />
                  <span style={{ color: r.isBlocked ? '#DC2626' : 'var(--text-secondary)' }}>Bloklangan</span>
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Kunlik token</label>
                  <input
                    type="number"
                    min={0}
                    value={r.dailyTokenLimit}
                    onChange={(e) => updateRoleField(r.scopeKey, 'dailyTokenLimit', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Oylik token</label>
                  <input
                    type="number"
                    min={0}
                    value={r.monthlyTokenLimit}
                    onChange={(e) => updateRoleField(r.scopeKey, 'monthlyTokenLimit', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Kunlik so&apos;rov</label>
                  <input
                    type="number"
                    min={0}
                    value={r.dailyRequestsLimit}
                    onChange={(e) => updateRoleField(r.scopeKey, 'dailyRequestsLimit', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Kunlik ovozli</label>
                  <input
                    type="number"
                    min={0}
                    value={r.dailyVoiceTurnsLimit}
                    onChange={(e) => updateRoleField(r.scopeKey, 'dailyVoiceTurnsLimit', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Oylik ovozli</label>
                  <input
                    type="number"
                    min={0}
                    value={r.monthlyVoiceTurnsLimit}
                    onChange={(e) => updateRoleField(r.scopeKey, 'monthlyVoiceTurnsLimit', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={savingRoleKey === r.scopeKey}
                    onClick={() => handleSaveRole(r)}
                    className="w-full h-9 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {savingRoleKey === r.scopeKey ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                    <span>Saqlash</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Per-user Custom Overrides & Quick Block */}
      <div className="rounded-xl p-4 space-y-4" style={cardStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Shaxsiy limitlar va tezkor bloklash</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Istalgan o&apos;quvchi yoki xodim uchun alohida limit qo&apos;yishingiz yoki darhol AI dan to&apos;xtatishingiz mumkin.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setOverrideModal({
                scopeKey: '',
                dailyTokenLimit: 30000,
                monthlyTokenLimit: 500000,
                dailyVoiceTurnsLimit: 15,
                monthlyVoiceTurnsLimit: 250,
                dailyRequestsLimit: 60,
                isBlocked: false,
                blockReason: '',
              })
            }
            className="h-9 px-3.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Plus size={14} />
            <span>Shaxsiy limit qo&apos;shish</span>
          </button>
        </div>

        {userOverrides.length > 0 && (
          <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--border-primary)' }}>
            <table className="w-full text-left border-collapse min-w-[740px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2 px-3 font-semibold">Foydalanuvchi</th>
                  <th className="py-2 px-3 font-semibold">Sarf (bugun / oy)</th>
                  <th className="py-2 px-3 font-semibold">Token limit</th>
                  <th className="py-2 px-3 font-semibold">Ovozli limit</th>
                  <th className="py-2 px-3 font-semibold">Holat</th>
                  <th className="py-2 px-3 font-semibold text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {userOverrides.map((o) => (
                  <tr key={o.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2 px-3">
                      <div className="font-semibold">{o.fullName}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{o.displayCode} · {fmtRole(o.role)}</div>
                    </td>
                    <td className="py-2 px-3 tabular-nums">
                      {fmtNum(o.todayTokens)} / {fmtNum(o.monthTokens)}
                      <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>Ovozli: {o.todayVoice} / {o.monthVoice}</div>
                    </td>
                    <td className="py-2 px-3 tabular-nums">{o.dailyTokenLimit || '∞'} / {o.monthlyTokenLimit || '∞'}</td>
                    <td className="py-2 px-3 tabular-nums">{o.dailyVoiceTurnsLimit || '∞'} / {o.monthlyVoiceTurnsLimit || '∞'}</td>
                    <td className="py-2 px-3">
                      <span
                        className="px-2 py-0.5 rounded text-[11px] font-semibold"
                        style={{
                          background: o.isBlocked ? 'rgba(220,38,38,0.12)' : 'rgba(39,166,68,0.14)',
                          color: o.isBlocked ? '#DC2626' : '#27a644',
                        }}
                      >
                        {o.isBlocked ? 'Bloklangan' : 'Faol'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setOverrideModal({ ...o })}
                          className="h-7 px-2.5 rounded text-[11px] font-medium cursor-pointer"
                          style={inputStyle}
                        >
                          Tahrir
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOverride(o.id)}
                          className="h-7 w-7 rounded inline-flex items-center justify-center cursor-pointer"
                          style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}
                          title="Limitni o'chirish"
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

        <div className="relative max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Foydalanuvchi qidirish..."
            className="w-full h-9 pl-9 pr-3 rounded-lg text-xs"
            style={inputStyle}
          />
        </div>

        <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--border-primary)' }}>
          <table className="w-full text-left border-collapse min-w-[680px] text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                <th className="py-2 px-3 font-semibold">Foydalanuvchi</th>
                <th className="py-2 px-3 font-semibold">Rol</th>
                <th className="py-2 px-3 font-semibold">Bugungi sarf</th>
                <th className="py-2 px-3 font-semibold">Ovozli (bugun / oy)</th>
                <th className="py-2 px-3 font-semibold text-right">Tezkor boshqaruv</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u) => {
                const ov = userOverrides.find((o) => o.scopeKey === u.userId);
                const blocked = Boolean(ov?.isBlocked);
                return (
                  <tr key={u.userId} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2 px-3">
                      <div className="font-semibold">{u.fullName}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{u.displayCode}</div>
                    </td>
                    <td className="py-2 px-3">{fmtRole(u.role)}</td>
                    <td className="py-2 px-3 tabular-nums">{fmtNum(u.todayTokens)} token</td>
                    <td className="py-2 px-3 tabular-nums">{u.todayVoice} / {u.monthVoice}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleQuickBlock(u, !blocked)}
                        className="h-7 px-2.5 rounded text-[11px] font-semibold cursor-pointer"
                        style={{
                          background: blocked ? 'rgba(39,166,68,0.14)' : 'rgba(220,38,38,0.12)',
                          color: blocked ? '#27a644' : '#DC2626',
                        }}
                      >
                        {blocked ? 'AI ni yoqish' : "AI ni to'xtatish"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom User Limit Modal */}
      {overrideModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setOverrideModal(null)}
        >
          <div className="w-full max-w-md rounded-2xl p-5 space-y-4" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Shaxsiy AI limit</h3>
              <button type="button" onClick={() => setOverrideModal(null)} className="cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveOverride} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Foydalanuvchi</label>
                <Select
                  value={overrideModal.scopeKey}
                  onChange={(v) => setOverrideModal((p) => ({ ...p, scopeKey: v }))}
                  options={users.map((u) => ({
                    value: u.userId,
                    label: `${u.fullName} · ${u.displayCode} (${fmtRole(u.role)})`,
                  }))}
                  placeholder="Tanlang..."
                  fullWidth
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Kunlik token (0=∞)</label>
                  <input type="number" min={0} value={overrideModal.dailyTokenLimit} onChange={(e) => setOverrideModal((p) => ({ ...p, dailyTokenLimit: e.target.value }))} className="w-full h-9 px-2.5 rounded-lg tabular-nums" style={inputStyle} />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Oylik token (0=∞)</label>
                  <input type="number" min={0} value={overrideModal.monthlyTokenLimit} onChange={(e) => setOverrideModal((p) => ({ ...p, monthlyTokenLimit: e.target.value }))} className="w-full h-9 px-2.5 rounded-lg tabular-nums" style={inputStyle} />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Kunlik ovozli</label>
                  <input type="number" min={0} value={overrideModal.dailyVoiceTurnsLimit} onChange={(e) => setOverrideModal((p) => ({ ...p, dailyVoiceTurnsLimit: e.target.value }))} className="w-full h-9 px-2.5 rounded-lg tabular-nums" style={inputStyle} />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Oylik ovozli</label>
                  <input type="number" min={0} value={overrideModal.monthlyVoiceTurnsLimit} onChange={(e) => setOverrideModal((p) => ({ ...p, monthlyVoiceTurnsLimit: e.target.value }))} className="w-full h-9 px-2.5 rounded-lg tabular-nums" style={inputStyle} />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(overrideModal.isBlocked)}
                  onChange={(e) => setOverrideModal((p) => ({ ...p, isBlocked: e.target.checked }))}
                />
                <span>AI dan foydalanishni butunlay to&apos;xtatish</span>
              </label>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Cheklash sababi (ixtiyoriy)</label>
                <input type="text" value={overrideModal.blockReason || ''} onChange={(e) => setOverrideModal((p) => ({ ...p, blockReason: e.target.value }))} className="w-full h-9 px-2.5 rounded-lg" style={inputStyle} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setOverrideModal(null)} className="h-9 px-3.5 rounded-lg font-medium cursor-pointer" style={inputStyle}>Bekor qilish</button>
                <button type="submit" disabled={savingOverride} className="h-9 px-4 rounded-lg text-white font-semibold cursor-pointer inline-flex items-center gap-1.5" style={{ background: 'var(--accent-primary)' }}>
                  {savingOverride && <Loader2 size={13} className="animate-spin" />}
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

