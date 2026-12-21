import React, { useEffect, useState } from 'react';
import { Copy, Share2, Coins, Users, CheckCircle2, Clock } from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { DEMO_REFERRALS } from './studentLearningUtils';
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

  useEffect(() => {
    let active = true;
    studentApi
      .getReferrals()
      .then((res) => {
        if (!active || !res) return;
        const code = res.referralCode || res.inviteCode || '';
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        setData({
          inviteCode: code,
          inviteUrl: res.inviteUrl || (code ? `${origin}/?ref=${encodeURIComponent(code)}` : ''),
          bonusPerActiveFriend: res.bonusPerActiveFriendCoins ?? res.bonusPerActiveFriend ?? 0,
          totalEarnedCoins: res.stats?.totalBonusCoinsEarned ?? res.totalEarnedCoins ?? 0,
          friends: Array.isArray(res.referrals)
            ? res.referrals
            : Array.isArray(res.friends)
              ? res.friends
              : [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(data.inviteUrl);
      toast.success('Taklif havolasi nusxalandi');
    } catch {
      toast.info(`Havola: ${data.inviteUrl}`);
    }
  };

  const handleShare = async () => {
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
          Har bir faol do&apos;stingiz uchun +{data.bonusPerActiveFriend} ta bonus tanga oling
        </p>
      </div>

      {/* Invite Link & Total Bonus */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className={`lg:col-span-8 rounded-2xl border p-5 space-y-4 ${cardBg}`}>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-500">
              Shaxsiy taklif havolangiz
            </div>
            <h2 className="text-base font-semibold mt-1">
              Do&apos;stingiz sinov darsidan o&apos;tib guruhga qo&apos;shilsa, ikkingizga ham bonus beriladi
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className={`flex-1 h-11 px-3.5 rounded-xl border flex items-center text-sm font-mono truncate ${softBg}`}>
              {data.inviteUrl || 'Taklif havolasi tayyorlanmoqda...'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!data.inviteUrl}
                onClick={handleCopy}
                className="h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
              >
                <Copy size={14} />
                <span>Nusxalash</span>
              </button>
              <button
                type="button"
                disabled={!data.inviteUrl}
                onClick={handleShare}
                className={`h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 ${softBg}`}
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
            <span>+{data.totalEarnedCoins} tanga</span>
          </div>
          <div className={`text-xs inline-flex items-center gap-1.5 ${muted}`}>
            <Users size={14} />
            <span>{data.friends.length} nafar do&apos;st taklif qilingan</span>
          </div>
        </section>
      </div>

      {/* Invited Friends List */}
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
                    <div className="text-sm font-semibold truncate">{friend.name}</div>
                    <div className={`text-xs mt-0.5 ${muted}`}>Qo&apos;shilgan sana: {friend.joinedLabel}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-semibold inline-flex items-center gap-1 ${
                        isActive ? 'text-emerald-500' : 'text-amber-500'
                      }`}
                    >
                      {isActive ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                      <span>{isActive ? 'Aktiv' : 'Sinovda'}</span>
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-amber-500 min-w-[54px] text-right">
                      {friend.earnedCoins > 0 ? `+${friend.earnedCoins}` : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
