import React, { useEffect, useState } from 'react';
import { BookOpen, Eye } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import DeviceBookStatusBadge from '../lessons/DeviceBookStatusBadge';
import FullscreenClassroomReader from '../lessons/FullscreenClassroomReader';

export default function StudentBooksScreen() {
  const { isDark } = useTheme();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeBook, setActiveBook] = useState(null);

  useEffect(() => {
    let alive = true;
    studentApi
      .getBooks()
      .then((res) => {
        if (alive) setBooks(Array.isArray(res.items) ? res.items : []);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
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

  return (
    <div className="space-y-5" data-testid="student-books-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Darsliklar</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Guruhingizga biriktirilgan darsliklar — 1 marta yuklab qurilmada doimiy saqlang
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
          {books.map((book) => (
            <article
              key={book.id}
              className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardClass}`}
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
                </div>
              </div>

              <button
                type="button"
                onClick={() => openBook(book)}
                className="w-full h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Eye size={14} strokeWidth={2} />
                <span>O&apos;qish</span>
              </button>
            </article>
          ))}
        </div>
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
