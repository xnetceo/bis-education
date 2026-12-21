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
  Eye,
  Play,
  FileCheck2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import LibraryUploadModal from '../lessons/LibraryUploadModal';
import LibraryMaterialViewer from '../lessons/LibraryMaterialViewer';
import { usePlatform } from '../platform/PlatformContext';
import Select from '../../shared/components/ui/Select';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';
import { stripRoleParentheses } from '../../shared/utils/validation';
import { getStoredAccessToken } from '../../shared/utils/avatar';
import { resolveApiUrl } from '../../shared/utils/apiBase';

const LEVEL_GRADIENTS = {
  Starter: 'linear-gradient(145deg, #0284C7 0%, #075985 100%)',
  Beginner: 'linear-gradient(145deg, #0369A1 0%, #0C4A6E 100%)',
  Elementary: 'linear-gradient(145deg, #0F766E 0%, #115E59 100%)',
  'Pre-Intermediate': 'linear-gradient(145deg, #1D4ED8 0%, #1E3A8A 100%)',
  Intermediate: 'linear-gradient(145deg, #312E81 0%, #1E1B4B 100%)',
  'Upper-Intermediate': 'linear-gradient(145deg, #334155 0%, #0F172A 100%)',
  IELTS: 'linear-gradient(145deg, #B45309 0%, #78350F 100%)',
};

const LEVEL_FILTER_PILLS = ['Barchasi', 'Beginner', 'Elementary', 'Pre-Intermediate', 'Intermediate', 'Upper-Intermediate', 'IELTS'];

const TABS = [
  { key: 'catalog', label: 'Markaz darsliklari' },
  { key: 'uploaded', label: 'Yuklangan darsliklar' },
  { key: 'library', label: 'Kutubxona' },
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
  const { openClassroomReader } = usePlatform();

  const [tab, setTab] = useState('catalog');
  const [levelFilter, setLevelFilter] = useState('Barchasi');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploadedBooks, setUploadedBooks] = useState([]);
  const [catalogBooks, setCatalogBooks] = useState([]);
  const [libraryItems, setLibraryItems] = useState([]);
  const [groups, setGroups] = useState([]);
  const [viewingItem, setViewingItem] = useState(null);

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
      setLibraryItems(libRes.libraryMaterials || []);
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

  const displayedBooks = useMemo(() => {
    const base =
      tab === 'catalog'
        ? catalogBooks.map((b) => ({ ...b, bookCategory: 'coursebook' }))
        : tab === 'library'
          ? libraryItems.map((b) => ({ ...b, bookCategory: 'library' }))
          : uploadedBooks.map((b) => ({ ...b, bookCategory: 'coursebook' }));
    const filteredByLevel =
      levelFilter === 'Barchasi'
        ? base
        : base.filter((b) => String(b.level || '').toLowerCase() === levelFilter.toLowerCase());
    const q = search.trim().toLowerCase();
    if (!q) return filteredByLevel;
    return filteredByLevel.filter((b) =>
      [b.title, b.level, b.authorName, ...(b.assignedGroups || []).map((g) => g.groupCode)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [tab, levelFilter, catalogBooks, uploadedBooks, libraryItems, search]);

  const handleCreateMaterial = useCallback(async (payload) => {
    try {
      const token = getStoredAccessToken();
      const resp = await fetch(resolveApiUrl('/api/library/materials'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok || d?.ok === false) {
        toast.error(d?.error || d?.message || "Material saqlanmadi, qayta urinib ko'ring");
        return null;
      }
      toast.success('Material kutubxonaga yuklandi', { force: true });
      await loadData();
      outlet.triggerRefresh?.();
      return d?.material || true;
    } catch (err) {
      toast.error(err?.message || "Material yuklashda xatolik");
      return null;
    }
  }, [loadData, outlet, toast]);

  const toViewerItem = (book) => ({
    ...book,
    kind: book.kind || (book.source === 'catalog' || book.source === 'uploaded' ? 'book' : (book.type || 'book')),
    author: book.authorName || book.author || 'Blue Markaz',
    storagePath: book.storagePath || book.storage_path || '',
    pdfUrl: book.pdfUrl || book.fileUrl || book.url || '',
    totalUnits: book.totalUnits || 12,
  });

  const tabCounts = useMemo(
    () => ({
      catalog: catalogBooks.length,
      uploaded: uploadedBooks.length,
      library: libraryItems.length,
    }),
    [catalogBooks, uploadedBooks, libraryItems]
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
        description: [g.level, stripRoleParentheses(g.mainTeacherName), g.currentUnitCode]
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
      await receptionApi.deleteLibraryBook(deleteBook.id, deleteBook.source || '');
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

      {/* CEFR Level Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {LEVEL_FILTER_PILLS.map((lvl) => {
          const active = levelFilter === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className="px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors shrink-0"
              style={{
                background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
                color: active ? '#ffffff' : 'var(--text-secondary)',
                border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
              }}
            >
              {lvl}
            </button>
          );
        })}
      </div>

      {/* Books Grid */}
      {loading && displayedBooks.length === 0 ? (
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
          {displayedBooks.map((book) => {
            const coverGrad = LEVEL_GRADIENTS[book.level] || LEVEL_GRADIENTS['Pre-Intermediate'];
            const isVideo = book.kind === 'video' || book.type === 'video';
            const isTest = book.kind === 'test' || book.type === 'test';
            const IconBadge = isVideo ? Play : isTest ? FileCheck2 : BookOpen;
            return (
            <div
              key={`${book.source}-${book.id}`}
              className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-[var(--accent-primary)]"
            >
              {/* Rich Teacher-Parity Cover Banner */}
              <button
                type="button"
                onClick={() => setViewingItem(toViewerItem(book))}
                className="relative w-full h-32 text-left p-4 flex flex-col justify-between cursor-pointer overflow-hidden"
                style={{ background: coverGrad }}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold uppercase tracking-wide bg-white/20 text-white">
                    {book.level || 'General'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-black/25 text-white">
                    <Layers size={11} />
                    {book.totalUnits || 12} unit
                  </span>
                </div>
                <div className="flex items-end justify-between gap-2 w-full">
                  <h3 className="text-[14.5px] font-bold text-white leading-snug line-clamp-2 drop-shadow-sm">
                    {book.title}
                  </h3>
                  <span className="w-8 h-8 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                    <IconBadge size={15} />
                  </span>
                </div>
              </button>

              <div className="p-4 flex flex-col justify-between gap-3 flex-1">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                      {book.source === 'catalog'
                        ? 'Markaz darsligi'
                        : book.bookCategory === 'library'
                          ? 'Kutubxona'
                          : 'Yuklangan darslik'}
                    </span>

                  {(book.source === 'uploaded' || book.source === 'library_material') && (() => {
                    const userRole = String(user?.dbRole || user?.role || '').toLowerCase();
                    const isElevated = ['admin', 'director', 'super_admin', 'owner'].includes(userRole);
                    const isOwner = Boolean(book.ownerUserId && user?.uuid && book.ownerUserId === user.uuid);
                    const canDeleteItem = isElevated || isOwner || !book.ownerUserId;
                    return (
                      <div className="flex items-center gap-1 shrink-0">
                        {book.source === 'uploaded' && (
                          <button
                            type="button"
                            onClick={() => openEditModal(book)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Nomini / turini o'zgartirish"
                            aria-label={`${book.title} tahrirlash`}
                          >
                            <Edit3 size={13} />
                          </button>
                        )}
                        {canDeleteItem && (
                          <button
                            type="button"
                            onClick={() => setDeleteBook(book)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
                            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                            title="O'chirish"
                            aria-label={`${book.title} o'chirish`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    );
                  })()}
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

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setViewingItem(toViewerItem(book))}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-[12.5px] font-semibold hover:opacity-95 transition cursor-pointer"
                >
                  <Eye size={14} strokeWidth={1.7} />
                  Ochish
                </button>
                <button
                  type="button"
                  onClick={() => openAssignModal(book)}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[12.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition cursor-pointer"
                >
                  <Link2 size={14} strokeWidth={1.65} />
                  Biriktirish
                </button>
              </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Rich Preview / Reader Modal (matches Teacher Library) */}
      {viewingItem && (
        <LibraryMaterialViewer
          item={viewingItem}
          currentTeacher={user}
          onClose={() => setViewingItem(null)}
          onOpenClassroomReader={(bookObj) => {
            setViewingItem(null);
            openClassroomReader?.(bookObj);
          }}
        />
      )}

      {/* Upload Modal */}
      <LibraryUploadModal
        key={`upload-${tab}`}
        open={uploadOpen}
        defaultBookCategory={tab === 'library' ? 'library' : 'coursebook'}
        teacherName={stripRoleParentheses(user?.name) || 'Qabulxona'}
        groups={uploadModalGroups}
        onCreateMaterial={handleCreateMaterial}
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
