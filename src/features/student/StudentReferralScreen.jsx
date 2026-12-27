import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Share2, Coins, Users, CheckCircle2, Clock, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

export default function StudentReferralScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [data, setData] = useState({
    inviteCode: '',
    inviteUrl: '',
    bonusPerActiveFriend: 0,
    totalEarnedCoins: 0,
    friends: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await studentApi.getReferrals();
      if (!res) {
        setData({ inviteCode: '', inviteUrl: '', bonusPerActiveFriend: 0, totalEarnedCoins: 0, friends: [] });
        return;
      }
      const code = res.referralCode || res.inviteCode || '';
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setData({
        inviteCode: code,
        inviteUrl: res.inviteUrl || (code ? `${origin}/?ref=${encodeURIComponent(code)}` : ''),
        bonusPerActiveFriend: Number(res.bonusPerActiveFriendCoins ?? res.bonusPerActiveFriend ?? 0),
        totalEarnedCoins: Number(res.stats?.totalBonusCoinsEarned ?? res.totalEarnedCoins ?? 0),
        friends: Array.isArray(res.referrals)
          ? res.referrals
          : Array.isArray(res.friends)
            ? res.friends
            : [],
      });
    } catch (err) {
      setLoadError(err?.message || "Referal ma'lumotlarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  const handleCopy = async () => {
    if (!data.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(data.inviteUrl);
      toast.success('Taklif havolasi nusxalandi');
    } catch {
      toast.info(`Havola: ${data.inviteUrl}`);
    }
  };

  const handleShare = async () => {
    if (!data.inviteUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Blue English Learning',
          text: `Blue markazida ingliz tilini birga o'rganamiz! Kod: ${data.inviteCode}`,
          url: data.inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    handleCopy();
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-6" data-testid="student-referral-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Do&apos;stlarni taklif qilish</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          {data.bonusPerActiveFriend > 0
            ? `Har bir faol do'stingiz uchun +${data.bonusPerActiveFriend} ta bonus tanga oling`
            : "Do'stlaringizni taklif qiling va faol o'quvchilar uchun bonus tanga yig'ing"}
        </p>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg} ${muted}`}>
          <Loader2 size={18} className="animate-spin inline mr-2" />
          Referal ma&apos;lumotlari yuklanmoqda...
        </div>
      ) : loadError ? (
        <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
          <AlertCircle size={24} className="mx-auto text-rose-500" />
          <div className="text-sm font-semibold">{loadError}</div>
          <button
            type="button"
            onClick={loadReferrals}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Qayta yuklash</span>
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className={`lg:col-span-8 rounded-2xl border p-5 space-y-4 ${cardBg}`}>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-blue-500">
                  Shaxsiy taklif havolangiz
                </div>
                <h2 className="text-base font-semibold mt-1">
                  Do&apos;stingiz sinov darsidan o&apos;tib guruhga qo&apos;shilsa, bonus tanga hisobingizga tushadi
                </h2>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className={`flex-1 h-11 px-3.5 rounded-xl border flex items-center text-sm font-mono truncate ${softBg}`}>
                  {data.inviteUrl || 'Hozircha taklif kodi yaratilmagan'}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!data.inviteUrl}
                    onClick={handleCopy}
                    className="h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    <Copy size={14} />
                    <span>Nusxalash</span>
                  </button>
                  <button
                    type="button"
                    disabled={!data.inviteUrl}
                    onClick={handleShare}
                    className={`h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer ${softBg}`}
                  >
                    <Share2 size={14} />
                    <span>Ulashish</span>
                  </button>
                </div>
              </div>
            </section>

            <section className={`lg:col-span-4 rounded-2xl border p-5 flex flex-col justify-between ${cardBg}`}>
              <div className={`text-xs font-medium ${muted}`}>Jami topilgan bonus</div>
              <div className="my-2 flex items-center gap-2 text-2xl font-bold tabular-nums text-amber-500">
                <Coins size={22} />
                <span>{data.totalEarnedCoins > 0 ? `+${data.totalEarnedCoins}` : '0'} tanga</span>
              </div>
              <div className={`text-xs inline-flex items-center gap-1.5 ${muted}`}>
                <Users size={14} />
                <span>{data.friends.length} nafar do&apos;st taklif qilingan</span>
              </div>
            </section>
          </div>

          <section className={`rounded-2xl border overflow-hidden ${cardBg}`}>
            <div className="px-4 py-3 border-b border-current/10 text-xs font-semibold">
              Taklif qilingan do&apos;stlar
            </div>
            {data.friends.length === 0 ? (
              <div className={`p-8 text-center text-sm ${muted}`}>
                Hali hech kim taklif qilinmagan. Havolangizni ulashing!
              </div>
            ) : (
              <div className="divide-y divide-current/10">
                {data.friends.map((friend) => {
                  const isActive = friend.status === 'active';
                  return (
                    <div key={friend.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{friend.name || friend.friendName || "O'quvchi"}</div>
                        <div className={`text-xs mt-0.5 ${muted}`}>
                          Qo&apos;shilgan sana: {friend.joinedLabel || (friend.createdAt ? String(friend.createdAt).slice(0, 10) : '-')}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`text-xs font-semibold inline-flex items-center gap-1 ${
                            isActive ? 'text-emerald-500' : 'text-amber-500'
                          }`}
                        >
                          {isActive ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                          <span>{isActive ? 'Aktiv' : 'Kutilmoqda'}</span>
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-amber-500 min-w-[54px] text-right">
                          {Number(friend.earnedCoins || friend.bonusCoins || 0) > 0
                            ? `+${friend.earnedCoins || friend.bonusCoins}`
                            : '0'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
