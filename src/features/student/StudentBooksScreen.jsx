import React, { useEffect, useState } from 'react';
import { BookOpen, Eye, Languages, Loader2, Volume2, X, AlertCircle } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import Select from '../../shared/components/ui/Select';
import DeviceBookStatusBadge from '../lessons/DeviceBookStatusBadge';
import FullscreenClassroomReader from '../lessons/FullscreenClassroomReader';

function speakWord(text, rate = 0.92) {
  if (typeof window === 'undefined' || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore on unsupported browsers
  }
}

export default function StudentBooksScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeBook, setActiveBook] = useState(null);

  // Per-book Unit Vocabulary convenience panel
  const [vocabBook, setVocabBook] = useState(null);
  const [unitNumber, setUnitNumber] = useState('1');
  const [vocabItems, setVocabItems] = useState([]);
  const [vocabLoading, setVocabLoading] = useState(false);
  const [vocabGenerating, setVocabGenerating] = useState(false);
  const [vocabError, setVocabError] = useState('');

  useEffect(() => {
    let alive = true;
    studentApi
      .getBooks()
      .then((res) => {
        if (alive) setBooks(Array.isArray(res.items) ? res.items : []);
      })
      .catch(() => {
        if (alive) setBooks([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadUnitVocab = async (book, uNum) => {
    if (!book) return;
    setVocabLoading(true);
    setVocabError('');
    try {
      const res = await studentApi.getVocabSession({ unitNumber: Number(uNum) || 1 });
      const cards = Array.isArray(res?.cards) ? res.cards : [];
      if (res?.bookId && String(res.bookId) === String(book.id)) {
        setVocabItems(cards);
      } else {
        setVocabItems([]);
      }
    } catch {
      setVocabItems([]);
    } finally {
      setVocabLoading(false);
    }
  };

  const handleOpenVocab = (book) => {
    if (vocabBook?.id === book.id) {
      setVocabBook(null);
      return;
    }
    setVocabBook(book);
    setUnitNumber('1');
    setVocabItems([]);
    setVocabError('');
    loadUnitVocab(book, 1);
  };

  const handleUnitChange = (nextUnit) => {
    const val = String(nextUnit || '1');
    setUnitNumber(val);
    if (vocabBook) {
      loadUnitVocab(vocabBook, Number(val) || 1);
    }
  };

  const handleGenerateUnitVocab = async () => {
    if (!vocabBook || vocabGenerating) return;
    const uNum = Math.max(1, Number(unitNumber) || 1);
    setVocabGenerating(true);
    setVocabError('');
    try {
      const token = localStorage.getItem('bis_access_token') || '';
      const r = await fetch(
        resolveApiUrl(`/api/books/${encodeURIComponent(vocabBook.id)}/units/${uNum}/vocab/generate`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            bookTitle: vocabBook.title,
            storagePath: vocabBook.storagePath || '',
            pageOffset: Number(vocabBook.pageOffset || 0),
          }),
        }
      );
      const data = await r.json().catch(() => null);
      if (!r.ok || !data?.ok) {
        throw new Error(data?.error || "Unit lug'atini tuzib bo'lmadi.");
      }
      const items = Array.isArray(data.items) ? data.items : [];
      setVocabItems(items);
      toast.success(`Unit ${uNum} uchun ${items.length} ta so'z tuzildi`, { force: true });
    } catch (err) {
      const msg = err?.message || "Unit lug'atini tuzishda xatolik.";
      setVocabError(msg);
      toast.error(msg);
    } finally {
      setVocabGenerating(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const softClass = isDark
    ? 'bg-[#0B1220] border-white/[0.08]'
    : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const openBook = (book) => {
    const resolvedSlug = book.catalogSlug || (book.source === 'catalog' ? book.id : '');
    setActiveBook({
      id: book.id,
      bookId: book.id,
      title: book.title,
      level: book.level,
      fileUrl: book.pdfUrl,
      storagePath: book.storagePath,
      r2Key: book.storagePath,
      catalogSlug: resolvedSlug,
      pairedCatalogSlug: book.pairedCatalogSlug || '',
      pageOffset: Number(book.pageOffset || 0),
      totalPages: book.totalPages || 1,
      totalUnits: book.totalUnits || 1,
      mimeType: 'application/pdf',
    });
  };

  const totalUnitsForBook = Math.max(1, Math.min(30, Number(vocabBook?.totalUnits || 12)));
  const unitOptions = Array.from({ length: totalUnitsForBook }, (_, i) => ({
    value: String(i + 1),
    label: `Unit ${i + 1}`,
  }));

  return (
    <div className="space-y-5" data-testid="student-books-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Darsliklar</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Guruhingizga biriktirilgan darsliklar — 1 marta yuklab qurilmada doimiy saqlang va unit lug&apos;atini tuzing
        </p>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : books.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${cardClass}`}>
          <BookOpen size={26} className={`mx-auto mb-2 ${muted}`} />
          <div className="text-sm font-semibold">Hozircha darsliklar biriktirilmagan</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {books.map((book) => {
            const isVocabOpen = vocabBook?.id === book.id;
            return (
              <article
                key={book.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardClass} ${
                  isVocabOpen ? 'border-[#2563EB]' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-500 shrink-0">
                      <BookOpen size={19} strokeWidth={1.7} />
                    </div>
                    <DeviceBookStatusBadge
                      bookId={book.source === 'library' ? book.id : ''}
                      slug={book.source === 'catalog' ? book.id : ''}
                      r2Key={book.storagePath || ''}
                      storagePath={book.storagePath || ''}
                      rawUrl={book.pdfUrl || ''}
                      title={book.title}
                      interactive
                      compact
                      darkSurface={isDark}
                    />
                  </div>
                  <h2 className="mt-4 text-[15px] font-semibold leading-snug">{book.title}</h2>
                  <div className={`text-xs mt-1 ${muted}`}>
                    {book.level}
                    {book.totalPages > 0 ? ` · ${book.totalPages} bet` : ''}
                    {book.totalUnits > 0 ? ` · ${book.totalUnits} unit` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openBook(book)}
                    className="flex-1 h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Eye size={14} strokeWidth={2} />
                    <span>O&apos;qish</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenVocab(book)}
                    data-testid={`book-vocab-btn-${book.id}`}
                    className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isVocabOpen
                        ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB]'
                        : softClass
                    }`}
                  >
                    <Languages size={14} strokeWidth={1.85} />
                    <span>Lug&apos;at</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Selected Book Unit Vocabulary Side-by-Side EN-UZ Table */}
      {vocabBook && (
        <section
          className={`rounded-2xl border overflow-hidden ${cardClass}`}
          data-testid="book-unit-vocab-panel"
        >
          <div className={`px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 ${isDark ? 'border-white/[0.08]' : 'border-slate-200'}`}>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">{vocabBook.title} — Unit lug&apos;ati</h3>
              <p className={`text-xs mt-0.5 ${muted}`}>EN-UZ yonma-yon jadval va talaffuz</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-32">
                <Select
                  value={unitNumber}
                  onChange={handleUnitChange}
                  options={unitOptions}
                  ariaLabel="Unit tanlash"
                  fullWidth
                />
              </div>
              <button
                type="button"
                onClick={() => setVocabBook(null)}
                aria-label="Yopish"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer ${softClass}`}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {vocabLoading ? (
            <div className={`p-8 text-center text-xs ${muted}`}>
              <Loader2 size={16} className="animate-spin inline mr-2" />
              Unit {unitNumber} lug&apos;ati tekshirilmoqda...
            </div>
          ) : vocabItems.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <Languages size={24} className={`mx-auto ${muted}`} />
              <div className="text-sm font-semibold">
                Unit {unitNumber} uchun lug&apos;at hali tuzilmagan
              </div>
              <p className={`text-xs max-w-md mx-auto ${muted}`}>
                Darslik sahifalaridan haqiqiy inglizcha-o&apos;zbekcha so&apos;zlarni 1 bosishda tuzing.
              </p>
              {vocabError && (
                <div className="inline-flex items-center gap-1.5 text-xs text-rose-500">
                  <AlertCircle size={13} />
                  <span>{vocabError}</span>
                </div>
              )}
              <div>
                <button
                  type="button"
                  disabled={vocabGenerating}
                  onClick={handleGenerateUnitVocab}
                  data-testid="generate-unit-vocab-btn"
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {vocabGenerating && <Loader2 size={14} className="animate-spin" />}
                  <span>{vocabGenerating ? 'Tuzilmoqda...' : "Unit lug'atini tuzish"}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className={`border-b ${isDark ? 'border-white/[0.08] bg-white/[0.02]' : 'border-slate-200 bg-slate-50'}`}>
                    <th className="text-left px-4 py-2.5 font-semibold">English</th>
                    <th className="text-left px-4 py-2.5 font-semibold">O&apos;zbekcha</th>
                    <th className="text-right px-4 py-2.5 font-semibold w-20">Audio</th>
                  </tr>
                </thead>
                <tbody>
                  {vocabItems.map((w, i) => (
                    <tr
                      key={w.id || `${w.word}-${i}`}
                      className={`border-b last:border-b-0 ${isDark ? 'border-white/[0.06]' : 'border-slate-100'}`}
                    >
                      <td className="px-4 py-2.5 font-semibold">
                        <span>{w.word}</span>
                        {w.phonetic && (
                          <span className={`ml-2 font-normal text-[11px] ${muted}`}>{w.phonetic}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">{w.translationUz}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => speakWord(w.word, 0.92)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-500/25 text-blue-500 hover:bg-blue-500/10 cursor-pointer"
                          aria-label={`${w.word} talaffuzi`}
                        >
                          <Volume2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeBook && (
        <FullscreenClassroomReader
          material={activeBook}
          groupBooks={books.map((b) => ({
            id: b.id,
            bookId: b.id,
            title: b.title,
            level: b.level,
            fileUrl: b.pdfUrl,
            storagePath: b.storagePath,
            r2Key: b.storagePath,
            catalogSlug: b.catalogSlug || (b.source === 'catalog' ? b.id : ''),
            pairedCatalogSlug: b.pairedCatalogSlug || '',
            pageOffset: Number(b.pageOffset || 0),
            totalPages: b.totalPages || 1,
            mimeType: 'application/pdf',
          }))}
          catalogSlug={activeBook.catalogSlug || ''}
          initialPageOffset={Number(activeBook.pageOffset || 0)}
          onClose={() => setActiveBook(null)}
        />
      )}
    </div>
  );
}
