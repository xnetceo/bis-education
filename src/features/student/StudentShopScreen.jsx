import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, ShoppingBag, Check, X, History, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const CATEGORIES = ['Barchasi', 'Noutbuklar', 'Smartfonlar', 'Kitoblar', 'Aksessuarlar'];

export default function StudentShopScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [shop, setShop] = useState({ coinBalance: 0, items: [], history: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [viewTab, setViewTab] = useState('catalog');
  const [category, setCategory] = useState('Barchasi');
  const [confirmItem, setConfirmItem] = useState(null);
  const [redeeming, setRedeeming] = useState(false);

  const loadShop = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await studentApi.getShop();
      const coins =
        typeof res?.wallet?.coins === 'number'
          ? res.wallet.coins
          : typeof res?.coinBalance === 'number'
            ? res.coinBalance
            : 0;
      const items = Array.isArray(res?.items)
        ? res.items.map((it) => ({
            ...it,
            stock: Number(it.stockQty ?? it.stock ?? 0),
            priceCoins: Number(it.priceCoins ?? 0),
            image: it.imageUrl || it.image || '',
          }))
        : [];
      const history = Array.isArray(res?.orders)
        ? res.orders.map((o) => ({
            id: o.id,
            title: o.itemTitle || o.title || 'Buyurtma',
            priceCoins: Number(o.priceCoins ?? o.coinsSpent ?? 0),
            status: o.status || 'pending',
            dateLabel: o.createdAt ? String(o.createdAt).slice(0, 10) : '',
          }))
        : Array.isArray(res?.history)
          ? res.history
          : [];
      setShop({ coinBalance: coins, items, history });
    } catch (err) {
      setShop({ coinBalance: 0, items: [], history: [] });
      setLoadError(err?.message || "Do'kon ma'lumotlarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShop();
  }, [loadShop]);

  const filteredItems = useMemo(() => {
    if (category === 'Barchasi') return shop.items;
    return shop.items.filter((item) => item.category === category);
  }, [shop.items, category]);

  const handleConfirmRedeem = async () => {
    if (!confirmItem || redeeming) return;
    if (shop.coinBalance < confirmItem.priceCoins) {
      toast.error('Hisobingizda tangalar yetarli emas.');
      setConfirmItem(null);
      return;
    }

    setRedeeming(true);
    try {
      await studentApi.redeemShopItem(confirmItem.id, {});
      toast.success(`"${confirmItem.title}" muvaffaqiyatli xarid qilindi!`, { force: true });
      setConfirmItem(null);
      await loadShop();
    } catch (err) {
      toast.error(err?.message || "Xaridni amalga oshirib bo'lmadi.");
    } finally {
      setRedeeming(false);
    }
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-6" data-testid="student-shop-screen">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Blue Do&apos;kon</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Darslarda yig&apos;gan tangalaringizni haqiqiy sovg&apos;alarga almashtiring
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className={`h-10 px-4 rounded-xl border inline-flex items-center gap-2 text-sm font-semibold tabular-nums ${cardBg}`}>
            <Coins size={16} className="text-amber-500" />
            <span>{shop.coinBalance} tanga</span>
          </div>

          <div className={`inline-flex rounded-xl border p-1 ${cardBg}`}>
            <button
              type="button"
              onClick={() => setViewTab('catalog')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                viewTab === 'catalog' ? 'bg-blue-600 text-white' : muted
              }`}
            >
              <ShoppingBag size={13} />
              <span>Mahsulotlar</span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('history')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                viewTab === 'history' ? 'bg-blue-600 text-white' : muted
              }`}
            >
              <History size={13} />
              <span>Xaridlar tarixi</span>
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg} ${muted}`}>
          <Loader2 size={18} className="animate-spin inline mr-2" />
          Do&apos;kon yuklanmoqda...
        </div>
      ) : loadError ? (
        <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
          <AlertCircle size={24} className="mx-auto text-rose-500" />
          <div className="text-sm font-semibold">{loadError}</div>
          <button
            type="button"
            onClick={loadShop}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Qayta yuklash</span>
          </button>
        </div>
      ) : viewTab === 'catalog' ? (
        <>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`h-9 px-3.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                  category === cat ? 'bg-blue-600 border-blue-600 text-white' : cardBg
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredItems.length === 0 ? (
            <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
              <ShoppingBag size={24} className={`mx-auto ${muted}`} />
              <div className="text-sm font-semibold">
                {shop.items.length === 0
                  ? "Do'konda hozircha mahsulotlar mavjud emas"
                  : `"${category}" toifasida mahsulot topilmadi`}
              </div>
              <p className={`text-xs ${muted}`}>
                {shop.items.length === 0
                  ? "Markaz ma'muriyati sovg'alarni qo'shganda bu yerda ko'rinadi."
                  : 'Boshqa toifani tanlab ko\'ring.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map((item) => {
                const canAfford = shop.coinBalance >= item.priceCoins && item.stock > 0;
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}
                  >
                    <div className="space-y-2.5">
                      {item.image && (
                        <div className={`aspect-[16/10] w-full rounded-xl overflow-hidden ${isDark ? 'bg-white/[0.06]' : 'bg-slate-100'}`}>
                          <img
                            src={item.image}
                            alt={item.title}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-blue-500">{item.category}</span>
                        <span className={`tabular-nums ${muted}`}>{item.stock} dona qoldi</span>
                      </div>
                      <h2 className="text-base font-semibold leading-snug">{item.title}</h2>
                      {item.description && <p className={`text-xs leading-relaxed ${muted}`}>{item.description}</p>}
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-current/10">
                      <div className="inline-flex items-center gap-1.5 text-sm font-bold tabular-nums text-amber-500">
                        <Coins size={15} />
                        <span>{item.priceCoins}</span>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => setConfirmItem(item)}
                        className={`h-9 px-4 rounded-lg text-xs font-semibold transition-colors ${
                          canAfford
                            ? 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer'
                            : isDark
                              ? 'bg-white/[0.06] text-slate-400 cursor-not-allowed'
                              : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {item.stock <= 0 ? 'Tugagan' : canAfford ? 'Sotib olish' : 'Tanga yetarli emas'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <section className={`rounded-2xl border overflow-hidden ${cardBg}`}>
          {shop.history.length === 0 ? (
            <div className={`p-8 text-center text-sm ${muted}`}>Hozircha xaridlar tarixi bo&apos;sh.</div>
          ) : (
            <div className="divide-y divide-current/10">
              {shop.history.map((ord) => (
                <div key={ord.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{ord.title}</div>
                    <div className={`text-xs mt-0.5 ${muted}`}>
                      {ord.dateLabel} · {ord.status}
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-amber-500 shrink-0">
                    <Coins size={13} /> -{ord.priceCoins}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Confirmation Modal */}
      {confirmItem && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xaridni tasdiqlash"
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Xaridni tasdiqlaysizmi?</h3>
                <p className={`text-xs mt-1 ${muted}`}>
                  &quot;{confirmItem.title}&quot; uchun hisobingizdan {confirmItem.priceCoins} ta tanga yechiladi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmItem(null)}
                aria-label="Yopish"
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${softBg}`}
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmItem(null)}
                className={`h-10 px-4 rounded-lg border text-xs font-semibold cursor-pointer ${softBg}`}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={redeeming}
                onClick={handleConfirmRedeem}
                className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Check size={14} />
                <span>{redeeming ? 'Rasmiylashtirilmoqda...' : 'Tasdiqlash'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
