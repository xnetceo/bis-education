import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  BookOpen,
  Upload,
  Search,
  Layers,
  Link2,
  X,
  CheckCircle2,
  FolderOpen,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import LibraryUploadModal from '../lessons/LibraryUploadModal';
import Select from '../../shared/components/ui/Select';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';

const TABS = [
  { key: 'all', label: 'Barcha kitoblar' },
  { key: 'uploaded', label: 'Yuklangan kitoblar' },
  { key: 'catalog', label: 'Katalog kitoblari' },
];

const INPUT_CLS =
  'w-full h-10 px-3 rounded-lg text-[13.5px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)] transition';

export default function ReceptionLibraryPage() {
  const outlet = useOutletContext() || {};
  const { user } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploadedBooks, setUploadedBooks] = useState([]);
  const [catalogBooks, setCatalogBooks] = useState([]);
  const [groups, setGroups] = useState([]);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [assignBook, setAssignBook] = useState(null);
  const [assignGroupId, setAssignGroupId] = useState('');
  const [assignUnit, setAssignUnit] = useState('1');
  const [assignSaving, setAssignSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [libRes, grpRes] = await Promise.all([
        receptionApi.getLibrary(),
        receptionApi.getGroups(),
      ]);
      setUploadedBooks(libRes.uploadedBooks || []);
      setCatalogBooks(libRes.catalogBooks || []);
      setGroups(grpRes.items || []);
    } catch (err) {
      toast.error(err.message || "Markaz kutubxonasini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const displayedBooks = useMemo(() => {
    const base =
      tab === 'uploaded'
        ? uploadedBooks
        : tab === 'catalog'
          ? catalogBooks
          : [...uploadedBooks, ...catalogBooks];
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((b) =>
      [b.title, b.level, ...(b.assignedGroups || []).map((g) => g.groupCode)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [tab, uploadedBooks, catalogBooks, search]);

  const uploadModalGroups = useMemo(
    () =>
      groups.map((g) => ({
        id: g.id,
        name: g.groupCode,
        level: g.level || 'Pre-Intermediate',
      })),
    [groups]
  );

  const groupSelectOptions = useMemo(
    () =>
      groups.map((g) => ({
        value: g.id,
        label: g.groupCode,
        sublabel: [g.level, g.mainTeacherName, g.currentUnitCode].filter(Boolean).join(' · '),
      })),
    [groups]
  );

  const openAssignModal = (book) => {
    setAssignBook(book);
    setAssignGroupId(groups[0]?.id || '');
    setAssignUnit('1');
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!assignBook || !assignGroupId) {
      toast.error('Guruhni tanlang.');
      return;
    }
    setAssignSaving(true);
    try {
      const res = await receptionApi.assignLibraryBook({
        bookId: assignBook.id,
        bookTitle: assignBook.title,
        groupId: assignGroupId,
        startingUnit: Number(assignUnit) || 1,
        totalUnits: assignBook.totalUnits || 12,
      });
      toast.success(res.message || 'Kitob guruhga biriktirildi.', { force: true });
      setAssignBook(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Kitobni guruhga biriktirib bo'lmadi.");
    } finally {
      setAssignSaving(false);
    }
  };

  const tabCounts = {
    all: uploadedBooks.length + catalogBooks.length,
    uploaded: uploadedBooks.length,
    catalog: catalogBooks.length,
  };

  return (
    <div className="w-full space-y-5 pb-8">
      {/* Sub-header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-[13.5px] text-[var(--text-secondary)]">
          O'quv markazi darsliklarini yuklang va har bir guruhning joriy kitobi hamda Unitini boshqaring.
        </p>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 transition cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <Upload size={15} strokeWidth={1.75} />
          Yangi kitob yuklash
        </button>
      </div>

      {/* Tabs & Search */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
                  }`}
                >
                  {tabCounts[t.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            size={15}
            strokeWidth={1.65}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Kitob nomi, daraja yoki guruh..."
            className={`${INPUT_CLS} pl-9`}
          />
        </div>
      </div>

      {/* Books Grid */}
      {loading ? (
        <div className="py-16 flex items-center justify-center bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
          <div className="animate-spin rounded-full h-7 w-7 border-2 border-[var(--accent-primary)] border-t-transparent" />
        </div>
      ) : displayedBooks.length === 0 ? (
        <div className="py-16 px-4 text-center bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
          <FolderOpen size={32} strokeWidth={1.5} className="mx-auto text-[var(--text-muted)] mb-2.5" />
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">Kitoblar topilmadi</p>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">
            Yangi PDF darslik yuklash uchun yuqoridagi tugmani bosing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayedBooks.map((book) => (
            <div
              key={`${book.source}-${book.id}`}
              className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-center shrink-0 text-[var(--accent-primary)]">
                      <BookOpen size={18} strokeWidth={1.65} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-bold text-[var(--text-primary)] leading-snug line-clamp-2">
                        {book.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                          {book.level}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                          <Layers size={11} strokeWidth={1.65} />
                          {book.totalUnits || 12} unit
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                            book.source === 'uploaded'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {book.source === 'uploaded' ? 'Yuklangan' : 'Katalog'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Assigned Groups */}
                <div className="pt-2 border-t border-[var(--border-primary)]">
                  <div className="text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Biriktirilgan guruhlar
                  </div>
                  {book.assignedGroups && book.assignedGroups.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {book.assignedGroups.map((ag) => (
                        <span
                          key={ag.groupId}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]"
                        >
                          <CheckCircle2 size={11} className="text-emerald-500" strokeWidth={1.8} />
                          {ag.groupCode} · {ag.currentUnit}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Hali hech bir guruhga biriktirilmagan
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => openAssignModal(book)}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[12.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition cursor-pointer"
              >
                <Link2 size={14} strokeWidth={1.65} />
                Guruhga biriktirish
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Teacher-grade LibraryUploadModal */}
      <LibraryUploadModal
        open={uploadOpen}
        teacherName={user?.name || 'Qabulxona'}
        groups={uploadModalGroups}
        onClose={() => setUploadOpen(false)}
        onBookSaved={() => {
          loadData();
          outlet.triggerRefresh?.();
        }}
      />

      {/* Assign Book to Group Modal */}
      {assignBook && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                  Kitobni guruhga biriktirish
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)] truncate max-w-[300px]">
                  {assignBook.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignBook(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Guruhni tanlang *
                </label>
                <Select
                  value={assignGroupId}
                  onChange={setAssignGroupId}
                  options={groupSelectOptions}
                  placeholder="Guruh tanlang"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Boshlang'ich Unit raqami (1–{assignBook.totalUnits || 20})
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={assignUnit}
                  onChange={(e) => setAssignUnit(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setAssignBook(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={assignSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {assignSaving ? 'Biriktirilmoqda...' : 'Biriktirish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
