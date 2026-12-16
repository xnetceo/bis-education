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
  Edit3,
  Trash2,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import LibraryUploadModal from '../lessons/LibraryUploadModal';
import Select from '../../shared/components/ui/Select';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';
import { stripRoleParentheses } from '../../shared/utils/validation';

const TABS = [
  { key: 'coursebook', label: 'Darsliklar (Ustozlar)' },
  { key: 'library', label: 'Kutubxona (Qo\'shimcha)' },
  { key: 'all', label: 'Barchasi' },
];

const CATEGORY_OPTIONS = [
  { value: 'coursebook', label: 'Darslik (Ustoz dars kitobi)' },
  { value: 'library', label: "Kutubxona (Qo'shimcha kitob)" },
];

const LEVEL_OPTIONS = [
  { value: 'Starter', label: 'Starter' },
  { value: 'Beginner', label: 'Beginner' },
  { value: 'Elementary', label: 'Elementary' },
  { value: 'Pre-Intermediate', label: 'Pre-Intermediate' },
  { value: 'Intermediate', label: 'Intermediate' },
  { value: 'Upper-Intermediate', label: 'Upper-Intermediate' },
  { value: 'IELTS', label: 'IELTS' },
];

const INPUT_CLS =
  'w-full h-10 px-3 rounded-lg text-[13.5px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)] transition';

export default function ReceptionLibraryPage() {
  const outlet = useOutletContext() || {};
  const { user } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState('coursebook');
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

  // Rename / Edit book modal
  const [editBook, setEditBook] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    level: 'Elementary',
    totalUnits: '12',
    bookCategory: 'coursebook',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete book modal
  const [deleteBook, setDeleteBook] = useState(null);
  const [deleting, setDeleting] = useState(false);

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
      toast.error(err.message || "Kutubxonani yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const allBooks = useMemo(
    () =>
      [...uploadedBooks, ...catalogBooks].map((b) => ({
        ...b,
        bookCategory: b.bookCategory === 'library' ? 'library' : 'coursebook',
      })),
    [uploadedBooks, catalogBooks]
  );

  const displayedBooks = useMemo(() => {
    const base =
      tab === 'coursebook'
        ? allBooks.filter((b) => b.bookCategory === 'coursebook')
        : tab === 'library'
          ? allBooks.filter((b) => b.bookCategory === 'library')
          : allBooks;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((b) =>
      [b.title, b.level, ...(b.assignedGroups || []).map((g) => g.groupCode)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [tab, allBooks, search]);

  const tabCounts = useMemo(
    () => ({
      coursebook: allBooks.filter((b) => b.bookCategory === 'coursebook').length,
      library: allBooks.filter((b) => b.bookCategory === 'library').length,
      all: allBooks.length,
    }),
    [allBooks]
  );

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
        sublabel: [g.level, stripRoleParentheses(g.mainTeacherName), g.currentUnitCode]
          .filter(Boolean)
          .join(' · '),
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
      toast.error(err.message || "Biriktirib bo'lmadi.");
    } finally {
      setAssignSaving(false);
    }
  };

  const openEditModal = (book) => {
    setEditBook(book);
    setEditForm({
      title: book.title || '',
      level: book.level || 'Elementary',
      totalUnits: String(book.totalUnits || 12),
      bookCategory: book.bookCategory === 'library' ? 'library' : 'coursebook',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editBook || !editForm.title.trim()) {
      toast.error('Kitob nomini kiriting.');
      return;
    }
    setSavingEdit(true);
    try {
      await receptionApi.updateLibraryBook(editBook.id, {
        title: editForm.title.trim(),
        level: editForm.level,
        totalUnits: Math.max(1, Math.min(60, Number(editForm.totalUnits) || 12)),
        bookCategory: editForm.bookCategory,
      });
      toast.success('Kitob yangilandi (barcha ilovalarda darhol ko\'rinadi)', { force: true });
      setEditBook(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Kitobni yangilab bo'lmadi.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteBook?.id) return;
    setDeleting(true);
    try {
      await receptionApi.deleteLibraryBook(deleteBook.id);
      toast.success(`${deleteBook.title} o'chirildi`, { force: true });
      setDeleteBook(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Kitobni o'chirib bo'lmadi.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-8" data-testid="reception-library-page">
      {/* Tabs + Search + Upload */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              size={14}
              strokeWidth={1.65}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Kitob nomi, daraja..."
              className="w-full h-9 pl-9 pr-3 rounded-lg text-xs bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold hover:opacity-95 transition cursor-pointer shrink-0"
          >
            <Upload size={14} strokeWidth={1.8} />
            <span>Kitob yuklash</span>
          </button>
        </div>
      </div>

      {/* Books Grid */}
      {loading ? (
        <div className="py-16 flex items-center justify-center bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
          <div className="animate-spin rounded-full h-7 w-7 border-2 border-[var(--accent-primary)] border-t-transparent" />
        </div>
      ) : displayedBooks.length === 0 ? (
        <div className="py-16 px-4 text-center bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
          <FolderOpen size={30} strokeWidth={1.5} className="mx-auto text-[var(--text-muted)] mb-2" />
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">Kitoblar topilmadi</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayedBooks.map((book) => (
            <div
              key={`${book.source}-${book.id}`}
              className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-center shrink-0 text-[var(--accent-primary)]">
                      <BookOpen size={17} strokeWidth={1.65} />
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
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                          {book.bookCategory === 'library' ? 'Kutubxona' : 'Darslik'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {book.source === 'uploaded' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(book)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Nomini / turini o'zgartirish"
                        aria-label={`${book.title} tahrirlash`}
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteBook(book)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
                        style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                        title="Kitobni o'chirish"
                        aria-label={`${book.title} o'chirish`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Assigned Groups */}
                <div className="pt-2 border-t border-[var(--border-primary)]">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Biriktirilgan guruhlar
                  </div>
                  {book.assignedGroups && book.assignedGroups.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {book.assignedGroups.map((ag) => (
                        <span
                          key={ag.groupId}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]"
                        >
                          <CheckCircle2 size={11} className="text-[var(--accent-primary)]" strokeWidth={1.8} />
                          {ag.groupCode} · {ag.currentUnit}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[12px] text-[var(--text-muted)]">Biriktirilmagan</p>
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

      {/* Upload Modal */}
      <LibraryUploadModal
        open={uploadOpen}
        teacherName={stripRoleParentheses(user?.name) || 'Qabulxona'}
        groups={uploadModalGroups}
        onClose={() => setUploadOpen(false)}
        onBookSaved={() => {
          loadData();
          outlet.triggerRefresh?.();
        }}
      />

      {/* Rename / Edit Book Modal */}
      {editBook && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditBook(null);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                Kitobni tahrirlash
              </h2>
              <button
                type="button"
                onClick={() => setEditBook(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Kitob nomi *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Bo&apos;lim turi
                </label>
                <Select
                  value={editForm.bookCategory}
                  onChange={(v) => setEditForm((p) => ({ ...p, bookCategory: v }))}
                  options={CATEGORY_OPTIONS}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Daraja
                  </label>
                  <Select
                    value={editForm.level}
                    onChange={(v) => setEditForm((p) => ({ ...p, level: v }))}
                    options={LEVEL_OPTIONS}
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Unitlar soni
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={editForm.totalUnits}
                    onChange={(e) => setEditForm((p) => ({ ...p, totalUnits: e.target.value }))}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setEditBook(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingEdit && <Loader2 size={13} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteBook && (
        <div
          className="fixed inset-0 z-[325] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteBook(null);
          }}
        >
          <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Kitobni o&apos;chirish</h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              <strong>{deleteBook.title}</strong> kitobini kutubxonadan butunlay o&apos;chirishni tasdiqlaysizmi?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteBook(null)}
                className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={{ background: 'var(--danger)' }}
              >
                {deleting && <Loader2 size={13} className="animate-spin" />}
                <span>O&apos;chirish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Book to Group Modal */}
      {assignBook && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAssignBook(null);
          }}
        >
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
                  Boshlang&apos;ich Unit raqami (1–{assignBook.totalUnits || 20})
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
