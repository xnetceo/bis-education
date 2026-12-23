import React, { useState, useEffect, useCallback } from 'react';
import {
  Instagram,
  Send,
  Globe,
  Copy,
  Check,
  Trash2,
  FlaskConical,
  Loader2,
  Plus,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';
import { useToast } from '../../shared/hooks/useToast';

const IG_TYPE_OPTIONS = [
  { value: 'instagram_ads', label: 'Instagram Target (Lead Ads)' },
  { value: 'instagram_dm', label: 'Instagram Direct' },
];

function formatLastEvent(iso) {
  if (!iso) return "Hali hodisa yo'q";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Hali hodisa yo'q";
  return d.toLocaleString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ReceptionChannelsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [branchName, setBranchName] = useState('Asosiy filial');
  const [metaWebhookUrl, setMetaWebhookUrl] = useState('');
  const [channels, setChannels] = useState([]);
  const [copiedKey, setCopiedKey] = useState('');
  const [testingId, setTestingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState('');

  // Instagram form
  const [igForm, setIgForm] = useState({
    channelType: 'instagram_ads',
    displayName: '',
    externalPageId: '',
    accessToken: '',
    webhookVerifyToken: '',
  });
  const [savingIg, setSavingIg] = useState(false);

  // Telegram bot form
  const [tgForm, setTgForm] = useState({
    displayName: '',
    accessToken: '',
    chatId: '',
  });
  const [savingTg, setSavingTg] = useState(false);
  const [syncingTgId, setSyncingTgId] = useState('');

  // Website form
  const [webName, setWebName] = useState('');
  const [savingWeb, setSavingWeb] = useState(false);

  const loadChannels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getChannels();
      setBranchName(res?.branchName || 'Asosiy filial');
      setMetaWebhookUrl(res?.metaWebhookUrl || '');
      setChannels(Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      toast.error(err?.message || "Kanallarni yuklab bo'lmadi");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadChannels();
  }, [loadChannels]);

  const copyText = async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1600);
    } catch {
      // ignore
    }
  };

  const handleConnectInstagram = async (e) => {
    e.preventDefault();
    if (!igForm.externalPageId.trim() || !igForm.accessToken.trim()) {
      toast.error('Facebook / Instagram Page ID va Meta Page Access Token majburiy');
      return;
    }
    setSavingIg(true);
    try {
      const res = await receptionApi.createChannel({
        channelType: igForm.channelType,
        displayName: igForm.displayName.trim(),
        externalPageId: igForm.externalPageId.trim(),
        accessToken: igForm.accessToken.trim(),
        webhookVerifyToken: igForm.webhookVerifyToken.trim(),
      });
      toast.success(res?.message || 'Instagram sahifasi ulandi', { force: true });
      setIgForm({
        channelType: 'instagram_ads',
        displayName: '',
        externalPageId: '',
        accessToken: '',
        webhookVerifyToken: '',
      });
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Instagram kanalini ulab bo'lmadi");
    } finally {
      setSavingIg(false);
    }
  };

  const handleConnectTelegram = async (e) => {
    e.preventDefault();
    if (!tgForm.accessToken.trim()) {
      toast.error('Telegram Bot tokenini kiriting');
      return;
    }
    setSavingTg(true);
    try {
      const res = await receptionApi.createChannel({
        channelType: 'telegram_bot',
        displayName: tgForm.displayName.trim(),
        accessToken: tgForm.accessToken.trim(),
        chatId: tgForm.chatId.trim(),
      });
      toast.success(res?.message || 'Telegram bot ulandi', { force: true });
      setTgForm({ displayName: '', accessToken: '', chatId: '' });
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Telegram botni ulab bo'lmadi");
    } finally {
      setSavingTg(false);
    }
  };

  const handleSyncTelegram = async (id) => {
    setSyncingTgId(id);
    try {
      const res = await receptionApi.syncTelegramChannel(id);
      toast.success(res?.message || 'Telegram xabarlari tekshirildi', { force: true });
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Telegramdan yangilab bo'lmadi");
    } finally {
      setSyncingTgId('');
    }
  };

  const handleCreateWebsite = async (e) => {
    e.preventDefault();
    setSavingWeb(true);
    try {
      const res = await receptionApi.createChannel({
        channelType: 'website',
        displayName: webName.trim() || 'Sayt formasi',
      });
      toast.success(res?.message || 'Sayt ulanishi yaratildi', { force: true });
      setWebName('');
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Sayt kanalini yaratib bo'lmadi");
    } finally {
      setSavingWeb(false);
    }
  };

  const handleTest = async (id) => {
    setTestingId(id);
    try {
      const res = await receptionApi.testChannel(id);
      toast.success(res?.message || 'Kanal ulanishi muvaffaqiyatli tekshirildi.', { force: true });
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Kanal ulanishini tekshirib bo'lmadi.");
    } finally {
      setTestingId('');
    }
  };

  const handleDelete = async (id) => {
    if (!id) return;
    setDeletingId(id);
    try {
      await receptionApi.deleteChannel(id);
      toast.success("Kanal o'chirildi");
      setDeleteTargetId('');
      await loadChannels();
    } catch (err) {
      toast.error(err?.message || "Kanalni o'chirib bo'lmadi");
    } finally {
      setDeletingId('');
    }
  };

  const igChannels = channels.filter(
    (c) => c.channelType === 'instagram_ads' || c.channelType === 'instagram_dm'
  );
  const tgChannels = channels.filter((c) => c.channelType === 'telegram_bot');
  const webChannels = channels.filter((c) => c.channelType === 'website');

  return (
    <div className="space-y-4 max-w-4xl" data-testid="reception-channels-page">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Filial: <strong>{branchName}</strong> — Instagram sahifa, Telegram bot va sayt formasini mustaqil ulang.
          </p>
        </div>
      </div>

      {loading ? (
        <div
          className="rounded-2xl p-10 flex items-center justify-center gap-2 text-xs"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-secondary)',
          }}
        >
          <Loader2 size={15} className="animate-spin" />
          <span>Kanallar yuklanmoqda...</span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Card 0: Ready-to-use 5-min Bio Link & Embed Widget */}
          {(() => {
            const origin =
              typeof window !== 'undefined' ? window.location.origin : 'https://bis-edu.duckdns.org';
            const applyUrl = `${origin}/apply`;
            const embedSnippet = `<iframe src="${applyUrl}?embed=1" width="100%" height="520" style="border:0;border-radius:16px;max-width:460px" loading="lazy" title="Blue Education ariza formasi"></iframe>`;
            return (
              <section
                className="rounded-2xl p-5 space-y-3.5"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      5 daqiqalik tayyor ariza havolasi (Bio Link va Sayt vidjeti)
                    </h2>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      Instagram bio&apos;siga havolani qo&apos;ying yoki veb-saytingizga vidjet kodini joylang — har bir murojaat avtomatik «Yangi lid» ustuniga tushadi.
                    </p>
                  </div>
                  <a
                    href={applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 text-white shrink-0"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    Formani ochish
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div
                    className="rounded-xl p-3 space-y-1.5"
                    style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                  >
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Instagram Bio / Telegram havolasi
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate text-xs" style={{ color: 'var(--text-primary)' }}>
                        {applyUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(applyUrl, 'apply-link')}
                        className="h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                      >
                        {copiedKey === 'apply-link' ? <Check size={12.5} style={{ color: 'var(--success)' }} /> : <Copy size={12.5} />}
                        <span>Nusxa</span>
                      </button>
                    </div>
                  </div>

                  <div
                    className="rounded-xl p-3 space-y-1.5"
                    style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                  >
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Veb-sayt HTML vidjet kodi (&lt;iframe&gt;)
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate text-[11px]" style={{ color: 'var(--text-primary)' }}>
                        {embedSnippet}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(embedSnippet, 'apply-embed')}
                        className="h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                      >
                        {copiedKey === 'apply-embed' ? <Check size={12.5} style={{ color: 'var(--success)' }} /> : <Copy size={12.5} />}
                        <span>Kod nusxa</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Card 1: Instagram (Target & Direct) */}
          <section
            className="rounded-2xl p-5 space-y-4"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Instagram size={17} strokeWidth={1.65} />
                </div>
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Instagram (Target &amp; Direct)
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Meta Webhook manzilini sahifangizga ulang va Page ID + Access Tokenni kiriting.
                  </p>
                </div>
              </div>
            </div>

            {metaWebhookUrl && (
              <div
                className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <div className="min-w-0">
                  <span className="block text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                    Yagona Meta Webhook URL
                  </span>
                  <code className="block truncate text-xs" style={{ color: 'var(--text-primary)' }}>
                    {metaWebhookUrl}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(metaWebhookUrl, 'meta-url')}
                  className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0"
                  style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {copiedKey === 'meta-url' ? (
                    <>
                      <Check size={13} style={{ color: 'var(--success)' }} />
                      <span>Nusxalandi</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      <span>Nusxalash</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {igChannels.length > 0 && (
              <div className="space-y-2">
                {igChannels.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <span>{ch.displayName}</span>
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: ch.isActive ? 'var(--success)' : 'var(--text-tertiary)' }}
                        />
                      </div>
                      <div className="text-[11px] tabular-nums flex flex-wrap items-center gap-x-3 gap-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                        <span>Page ID: {ch.externalPageId}</span>
                        {ch.maskedToken && <span>Token: {ch.maskedToken}</span>}
                        <span>Oxirgi hodisa: {formatLastEvent(ch.lastEventAt)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={testingId === ch.id}
                        onClick={() => handleTest(ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {testingId === ch.id ? <Loader2 size={12.5} className="animate-spin" /> : <FlaskConical size={12.5} />}
                        <span>Sinab ko&apos;rish</span>
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === ch.id}
                        onClick={() => setDeleteTargetId(ch.id)}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--danger)',
                        }}
                        aria-label="O'chirish"
                      >
                        <Trash2 size={13.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleConnectInstagram} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Select
                value={igForm.channelType}
                onChange={(val) => setIgForm((p) => ({ ...p, channelType: val }))}
                options={IG_TYPE_OPTIONS}
                size="sm"
              />
              <input
                type="text"
                value={igForm.displayName}
                onChange={(e) => setIgForm((p) => ({ ...p, displayName: e.target.value }))}
                placeholder="Sahifa nomi (masalan: Blue Chilonzor)"
                className="h-9 px-3 rounded-lg text-xs outline-none"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                value={igForm.externalPageId}
                onChange={(e) => setIgForm((p) => ({ ...p, externalPageId: e.target.value }))}
                placeholder="Facebook / Instagram Page ID"
                className="h-9 px-3 rounded-lg text-xs outline-none tabular-nums"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                value={igForm.webhookVerifyToken}
                onChange={(e) => setIgForm((p) => ({ ...p, webhookVerifyToken: e.target.value }))}
                placeholder="Webhook Verify Token (ixtiyoriy)"
                className="h-9 px-3 rounded-lg text-xs outline-none sm:col-span-2"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="password"
                  value={igForm.accessToken}
                  onChange={(e) => setIgForm((p) => ({ ...p, accessToken: e.target.value }))}
                  placeholder="Meta Page Access Token (majburiy)"
                  className="flex-1 h-9 px-3 rounded-lg text-xs outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  disabled={savingIg}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white shrink-0 disabled:opacity-60 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingIg ? 'Tekshirilmoqda...' : 'Ulash'}
                </button>
              </div>
            </form>
          </section>

          {/* Card 2: Telegram Bot */}
          <section
            className="rounded-2xl p-5 space-y-4"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <Send size={16} strokeWidth={1.65} />
              </div>
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Telegram Bot
                </h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  @BotFather tokenini kiriting — webhook avtomatik sozlanadi va barcha yozganlar Lidlar bo&apos;limiga tushadi.
                </p>
              </div>
            </div>

            {tgChannels.length > 0 && (
              <div className="space-y-2">
                {tgChannels.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {ch.displayName}
                      </div>
                      <div className="text-[11px] tabular-nums flex flex-wrap items-center gap-x-3 gap-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {ch.maskedToken && <span>Token: {ch.maskedToken}</span>}
                        {ch.chatId && <span>Chat ID: {ch.chatId}</span>}
                        <span>Oxirgi hodisa: {formatLastEvent(ch.lastEventAt)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={syncingTgId === ch.id}
                        onClick={() => handleSyncTelegram(ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {syncingTgId === ch.id ? <Loader2 size={12.5} className="animate-spin" /> : <Send size={12} />}
                        <span>Yangilash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(ch.webhookUrl, ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {copiedKey === ch.id ? <Check size={12.5} style={{ color: 'var(--success)' }} /> : <Copy size={12.5} />}
                        <span>URL</span>
                      </button>
                      <button
                        type="button"
                        disabled={testingId === ch.id}
                        onClick={() => handleTest(ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {testingId === ch.id ? <Loader2 size={12.5} className="animate-spin" /> : <FlaskConical size={12.5} />}
                        <span>Sinab ko&apos;rish</span>
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === ch.id}
                        onClick={() => setDeleteTargetId(ch.id)}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--danger)',
                        }}
                        aria-label="O'chirish"
                      >
                        <Trash2 size={13.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleConnectTelegram} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <input
                type="text"
                value={tgForm.displayName}
                onChange={(e) => setTgForm((p) => ({ ...p, displayName: e.target.value }))}
                placeholder="Bot nomi (ixtiyoriy)"
                className="h-9 px-3 rounded-lg text-xs outline-none"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                value={tgForm.chatId}
                onChange={(e) => setTgForm((p) => ({ ...p, chatId: e.target.value }))}
                placeholder="Admin / Guruh Chat ID (xabarnoma uchun)"
                className="h-9 px-3 rounded-lg text-xs outline-none tabular-nums"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="sm:col-span-2 flex items-center gap-2">
                <input
                  type="password"
                  value={tgForm.accessToken}
                  onChange={(e) => setTgForm((p) => ({ ...p, accessToken: e.target.value }))}
                  placeholder="@BotFather tokeni (123456:ABC...)"
                  className="flex-1 h-9 px-3 rounded-lg text-xs outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  disabled={savingTg}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white shrink-0 disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingTg ? 'Tekshirilmoqda...' : 'Ulash'}
                </button>
              </div>
            </form>
          </section>

          {/* Card 3: Website / External Form */}
          <section
            className="rounded-2xl p-5 space-y-4"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <Globe size={16} strokeWidth={1.65} />
              </div>
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Sayt / Tashqi forma
                </h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Tilda, Landing yoki shaxsiy saytingiz formasidan POST JSON yuborish uchun manzil yarating.
                </p>
              </div>
            </div>

            {webChannels.length > 0 && (
              <div className="space-y-2">
                {webChannels.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {ch.displayName}
                      </div>
                      <code className="block truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {ch.webhookUrl}
                      </code>
                      <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                        Oxirgi hodisa: {formatLastEvent(ch.lastEventAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyText(ch.webhookUrl, ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {copiedKey === ch.id ? <Check size={12.5} style={{ color: 'var(--success)' }} /> : <Copy size={12.5} />}
                        <span>Nusxalash</span>
                      </button>
                      <button
                        type="button"
                        disabled={testingId === ch.id}
                        onClick={() => handleTest(ch.id)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {testingId === ch.id ? <Loader2 size={12.5} className="animate-spin" /> : <FlaskConical size={12.5} />}
                        <span>Sinab ko&apos;rish</span>
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === ch.id}
                        onClick={() => setDeleteTargetId(ch.id)}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--danger)',
                        }}
                        aria-label="O'chirish"
                      >
                        <Trash2 size={13.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleCreateWebsite} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={webName}
                onChange={(e) => setWebName(e.target.value)}
                placeholder="Forma nomi (masalan: Asosiy sayt formasi)"
                className="flex-1 h-9 px-3 rounded-lg text-xs outline-none"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={savingWeb}
                className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                style={{ background: 'var(--accent-primary)' }}
              >
                <Plus size={14} />
                <span>{savingWeb ? 'Yaratilmoqda...' : 'URL yaratish'}</span>
              </button>
            </form>
          </section>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        variant="danger"
        title="Kanalni o'chirasizmi?"
        description="Bu kanalga ulangan webhook va bot aloqasi to'xtatiladi. Bu amalni ortga qaytarib bo'lmaydi."
        confirmLabel="Ha, o'chirish"
        loading={Boolean(deletingId)}
        onConfirm={() => handleDelete(deleteTargetId)}
        onCancel={() => setDeleteTargetId('')}
      />
    </div>
  );
}
