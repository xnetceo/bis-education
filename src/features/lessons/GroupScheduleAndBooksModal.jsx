import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  Calendar,
  BookOpen,
  Layers,
  Check,
  Upload,
  Link2,
} from 'lucide-react';
import {
  BOOK_TYPES,
  formatBytesCompact,
  getBookTypeMeta,
  normalizeEditableUnitPageRanges,
} from './lessonUploadUtils';
import { fetchTeacherReusableBooks } from '../../services/nvidiaAiService';

const PACING_MODE_OPTIONS = [
  { id: 'balanced', label: 'Muvozanatli (avto — 1 dars = 1 mavzu)' },
  { id: 'fast_merge', label: 'Tezkor (kuchli guruh — 2 mavzu birga)' },
  { id: 'detailed_split', label: 'Batafsil (5.1, 5.2 qismlarga bo‘lib)' },
];

export function readGroupPacingMode(groupId) {
  if (!groupId || typeof window === 'undefined') return 'balanced';
  try {
    return window.localStorage.getItem(`bis_group_pacing_${groupId}`) || 'balanced';
  } catch {
    return 'balanced';
  }
}

export function writeGroupPacingMode(groupId, mode) {
  if (!groupId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`bis_group_pacing_${groupId}`, mode || 'balanced');
  } catch {
    // ignore
  }
}

const LEVEL_OPTIONS = [
  'Beginner A1',
  'Elementary A2',
  'Pre-Intermediate B1',
  'Intermediate B1+',
  'Upper-Intermediate B2',
  'IELTS Academic',
  'CEFR Multilevel',
];

const SCHED_OPTIONS = [
  { id: 'odd', label: 'Toq kunlar (Du – Chor – Ju)' },
  { id: 'even', label: 'Juft kunlar (Se – Pay – Sha)' },
  { id: 'daily', label: 'Har kuni (Du – Sha)' },
];

function parseTimeRange(timeStr) {
  const raw = String(timeStr || '15:30 - 17:00');
  const parts = raw.split(/[-–]/).map((s) => s.trim());
  return {
    startTime: parts[0] || '15:30',
    endTime: parts[1] || '17:00',
  };
}

function createEmptyBookRow(defaultType = 'main_textbook', defaultStartUnit = 1) {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    file: null,
    title: '',
    bookType: defaultType,
    startingUnit: Math.max(1, Number(defaultStartUnit) || 1),
  };
}

export default function GroupScheduleAndBooksModal({
  open,
  initialTab = 'books', // 'books' | 'schedule' | 'unit_pages'
  onClose,
  activeGroup,
  currentUnit = 1,
  totalUnits = 1,
  groupBooks = [],
  unitKitsByBookId = {},
  onSaveScheduleAndQueueBooks,
  onAttachExistingBook,
  onSaveBookUnitKits,
  onDeleteBook,
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'books');

  const parsedTimes = parseTimeRange(activeGroup?.time);
  const [level, setLevel] = useState(activeGroup?.level || 'Pre-Intermediate B1');
  const [sched, setSched] = useState(activeGroup?.sched || 'odd');
  const [pacingMode, setPacingMode] = useState(() => readGroupPacingMode(activeGroup?.id));
  const [startTime, setStartTime] = useState(parsedTimes.startTime);
  const [endTime, setEndTime] = useState(parsedTimes.endTime);
  const [room, setRoom] = useState(activeGroup?.room || '1-xona');
  const [selectedUnitNum, setSelectedUnitNum] = useState(Number(currentUnit) || 1);

  const [bookRows, setBookRows] = useState([createEmptyBookRow('main_textbook')]);
  const [savingAction, setSavingAction] = useState(false);

  // Reusable books uploaded earlier by this teacher across other groups
  const [reusableBooks, setReusableBooks] = useState([]);
  const [reuseBookId, setReuseBookId] = useState('');
  const [reuseStartUnit, setReuseStartUnit] = useState(1);
  const [attachingReuse, setAttachingReuse] = useState(false);

  // Unit & Page Range editor state
  const [selectedBookIdForUnits, setSelectedBookIdForUnits] = useState('');
  const [editUnitCount, setEditUnitCount] = useState(12);
  const [editableUnits, setEditableUnits] = useState([]);
  const [savingUnits, setSavingUnits] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab || 'books');
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !activeGroup) return;
    const t = parseTimeRange(activeGroup.time);
    setLevel(activeGroup.level || 'Pre-Intermediate B1');
    setSched(activeGroup.sched || 'odd');
    setPacingMode(readGroupPacingMode(activeGroup.id));
    setStartTime(t.startTime);
    setEndTime(t.endTime);
    setRoom(activeGroup.room || '1-xona');
    setSelectedUnitNum(Number(currentUnit) || 1);
    setBookRows([createEmptyBookRow(groupBooks.length === 0 ? 'main_textbook' : 'vocabulary')]);
    setReuseBookId('');
    setReuseStartUnit(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeGroup?.id]);

  // Load previously uploaded teacher books across other groups for 1-click reuse
  useEffect(() => {
    if (!open || activeTab !== 'books') return;
    let active = true;
    fetchTeacherReusableBooks()
      .then((list) => {
        if (!active) return;
        const attachedKeys = new Set(
          groupBooks.map((b) => String(b.storagePath || b.file_path || b.title || '').toLowerCase())
        );
        const candidates = (Array.isArray(list) ? list : []).filter((item) => {
          const key = String(item.file_path || item.title || '').toLowerCase();
          return key && !attachedKeys.has(key);
        });
        setReusableBooks(candidates);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, activeTab, groupBooks]);

  useEffect(() => {
    if (!open) return;
    const firstBookId =
      selectedBookIdForUnits && groupBooks.some((b) => b.id === selectedBookIdForUnits)
        ? selectedBookIdForUnits
        : groupBooks[0]?.id || '';
    setSelectedBookIdForUnits(firstBookId);
  }, [open, groupBooks, selectedBookIdForUnits]);

  useEffect(() => {
    if (!selectedBookIdForUnits) {
      setEditableUnits([]);
      return;
    }
    const targetBook = groupBooks.find((b) => b.id === selectedBookIdForUnits);
    const existingKits = unitKitsByBookId[selectedBookIdForUnits] || targetBook?.units || [];
    const count =
      (Array.isArray(existingKits) && existingKits.length > 0
        ? existingKits.length
        : Number(targetBook?.totalUnits || targetBook?.total_units || totalUnits || 1)) || 1;
    setEditUnitCount(count);
    setEditableUnits(normalizeEditableUnitPageRanges(existingKits, count));
  }, [selectedBookIdForUnits, groupBooks, unitKitsByBookId, totalUnits]);

  if (!open) return null;

  const handleAddBookRow = () => {
    const nextTypes = ['main_textbook', 'vocabulary', 'reading', 'workbook'];
    const nextType = nextTypes[bookRows.length % nextTypes.length];
    setBookRows((prev) => [...prev, createEmptyBookRow(nextType)]);
  };

  const handleRemoveBookRow = (rowId) => {
    setBookRows((prev) => {
      const next = prev.filter((r) => r.id !== rowId);
      return next.length > 0 ? next : [createEmptyBookRow('main_textbook')];
    });
  };

  const handleRowFileChange = (rowId, file) => {
    if (!file) return;
    const cleanTitle = file.name.replace(/\.[a-zA-Z0-9]+$/, '');
    setBookRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              file,
              title: r.title.trim() ? r.title : cleanTitle,
            }
          : r
      )
    );
  };

  const handleRowFieldChange = (rowId, field, val) => {
    setBookRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, [field]: val } : r))
    );
  };

  const selectedFilesCount = bookRows.filter((r) => r.file instanceof File).length;

  const handleUploadBooksSubmit = async (e) => {
    e.preventDefault();
    if (savingAction) return;
    const validFilesToUpload = bookRows
      .filter((r) => r.file instanceof File)
      .map((r) => ({
        file: r.file,
        title: (r.title || r.file.name.replace(/\.[a-zA-Z0-9]+$/, '')).trim(),
        bookType: r.bookType || 'main_textbook',
        startingUnit: Math.max(1, Number(r.startingUnit) || 1),
      }));
    if (validFilesToUpload.length === 0) return;

    setSavingAction(true);
    try {
      await onSaveScheduleAndQueueBooks({
        schedulePayload: null,
        booksToUpload: validFilesToUpload,
      });
      onClose();
    } finally {
      setSavingAction(false);
    }
  };

  const handleAttachExistingSubmit = async () => {
    if (!reuseBookId || attachingReuse || typeof onAttachExistingBook !== 'function') return;
    setAttachingReuse(true);
    try {
      await onAttachExistingBook(reuseBookId, {
        bookType: groupBooks.length === 0 ? 'main_textbook' : 'vocabulary',
        startingUnit: Math.max(1, Number(reuseStartUnit) || 1),
      });
      setReuseBookId('');
      onClose();
    } finally {
      setAttachingReuse(false);
    }
  };

  const handleSaveScheduleSubmit = async (e) => {
    e.preventDefault();
    if (savingAction) return;
    setSavingAction(true);
    try {
      if (activeGroup?.id) {
        writeGroupPacingMode(activeGroup.id, pacingMode);
      }
      await onSaveScheduleAndQueueBooks({
        schedulePayload: {
          level,
          sched,
          pacingMode,
          startTime,
          endTime,
          room: room.trim() || '1-xona',
          currentUnit: Number(selectedUnitNum) || 1,
          unitCode: `Unit ${Number(selectedUnitNum) || 1}`,
        },
        booksToUpload: [],
      });
      onClose();
    } finally {
      setSavingAction(false);
    }
  };

  const handleApplyUnitCount = (nextCountRaw) => {
    const clamped = Math.max(1, Math.min(40, Number(nextCountRaw) || 1));
    setEditUnitCount(clamped);
    setEditableUnits((prev) => normalizeEditableUnitPageRanges(prev, clamped));
  };

  const handleUnitRowEdit = (unitNum, field, rawVal) => {
    setEditableUnits((prev) =>
      prev.map((u) => {
        if (u.unit_number !== unitNum) return u;
        if (field === 'unit_title') {
          return { ...u, unit_title: rawVal };
        }
        const num = Math.max(1, Number(rawVal) || 1);
        if (field === 'page_start') {
          return { ...u, page_start: num, page_end: Math.max(u.page_end, num) };
        }
        if (field === 'page_end') {
          return { ...u, page_end: Math.max(u.page_start, num) };
        }
        return u;
      })
    );
  };

  const handleSaveUnitKitsSubmit = async () => {
    if (!selectedBookIdForUnits || typeof onSaveBookUnitKits !== 'function') return;
    setSavingUnits(true);
    try {
      const normalized = normalizeEditableUnitPageRanges(editableUnits, editUnitCount);
      await onSaveBookUnitKits(selectedBookIdForUnits, normalized);
    } finally {
      setSavingUnits(false);
    }
  };

  const maxSelectableUnits = Math.max(
    1,
    Number(totalUnits) || 1,
    Number(selectedUnitNum) || 1
  );

  return (
    <div
      data-testid="group-schedule-books-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Dars jadvali va kitoblar — ${activeGroup?.name || ''}`}
      className="fixed inset-0 z-[9600] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[4px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[660px] max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.09] bg-white dark:bg-[#111622] shadow-[0_24px_64px_rgba(0,0,0,0.45)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.07]">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900 dark:text-white truncate">
              {activeGroup?.name || 'Guruh sozlamalari'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition cursor-pointer"
          >
            <X size={17} />
          </button>
        </div>

        {/* Focused 3-Tab Segmented Switcher */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.03] p-1">
            {[
              { id: 'books', label: 'Kitob yuklash', icon: Upload, testId: 'tab-upload-books' },
              { id: 'schedule', label: 'Dars jadvali', icon: Calendar, testId: 'tab-schedule-only' },
              { id: 'unit_pages', label: `Unitlar (${groupBooks.length})`, icon: Layers, testId: 'tab-unit-page-ranges' },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={tab.testId}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {activeTab === 'books' && (
            <form onSubmit={handleUploadBooksSubmit} className="space-y-4">
              {/* Attached books summary (only when books exist) */}
              {groupBooks.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                    Biriktirilgan kitoblar ({groupBooks.length} ta)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {groupBooks.map((b) => {
                      const meta = getBookTypeMeta(b.bookType || b.book_type);
                      return (
                        <div
                          key={b.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.09] bg-slate-50 dark:bg-white/[0.03]"
                        >
                          <BookOpen size={13} style={{ color: meta.color }} />
                          <span className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100 max-w-[180px] truncate">
                            {b.title}
                          </span>
                          <span
                            className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md"
                            style={{ color: meta.color, background: meta.bg }}
                          >
                            {meta.shortLabel}
                          </span>
                          {typeof onDeleteBook === 'function' && (
                            <button
                              type="button"
                              onClick={(ev) => onDeleteBook(b, ev)}
                              aria-label={`${b.title} kitobini o'chirish`}
                              className="text-slate-400 hover:text-rose-500 transition cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 1-Click Reuse of Already Uploaded Teacher Books (No Re-Upload Needed) */}
              {reusableBooks.length > 0 && typeof onAttachExistingBook === 'function' && (
                <div
                  data-testid="reuse-existing-book-box"
                  className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/45 dark:bg-indigo-500/[0.06] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-1.5 text-[12px] font-bold text-indigo-700 dark:text-indigo-300">
                    <Link2 size={13} />
                    <span>Oldin yuklangan kitobdan biriktirish</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px_auto] gap-2">
                    <select
                      data-testid="select-reusable-book"
                      value={reuseBookId}
                      onChange={(e) => setReuseBookId(e.target.value)}
                      className="h-9 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2.5 text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                    >
                      <option value="">Kitobni tanlang...</option>
                      {reusableBooks.map((rb) => (
                        <option key={rb.id} value={rb.id}>
                          {rb.title} ({Number(rb.total_units) || 1} Unit)
                        </option>
                      ))}
                    </select>
                    <select
                      value={reuseStartUnit}
                      onChange={(e) => setReuseStartUnit(Number(e.target.value) || 1)}
                      aria-label="Boshlang'ich Unit"
                      className="h-9 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2 text-[12px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                    >
                      {Array.from({ length: 24 }, (_, idx) => idx + 1).map((u) => (
                        <option key={u} value={u}>
                          Unit {u} dan
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="btn-attach-reusable-book"
                      disabled={!reuseBookId || attachingReuse}
                      onClick={handleAttachExistingSubmit}
                      className="inline-flex items-center justify-center gap-1 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      <span>{attachingReuse ? 'Biriktirilmoqda...' : 'Biriktirish'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Clean Book Upload Rows */}
              <div className="space-y-2.5">
                {bookRows.map((row, idx) => (
                  <div
                    key={row.id}
                    data-testid={`book-upload-row-${idx}`}
                    className="rounded-xl border border-slate-200 dark:border-white/[0.09] bg-slate-50/70 dark:bg-white/[0.025] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex-1 min-w-0 flex items-center gap-2.5 h-10 px-3 rounded-lg border border-dashed border-indigo-400/50 bg-indigo-50/50 dark:bg-indigo-500/[0.07] hover:bg-indigo-50 dark:hover:bg-indigo-500/[0.12] transition cursor-pointer">
                        <Upload size={14} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                        <span className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {row.file ? row.file.name : 'PDF, DOCX, EPUB yoki rasm tanlang'}
                        </span>
                        {row.file && (
                          <span className="ml-auto shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatBytesCompact(row.file.size)}
                          </span>
                        )}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.pptx,.epub,.txt,.md,.png,.jpg,.jpeg,.webp"
                          onChange={(e) => handleRowFileChange(row.id, e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>

                      {bookRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveBookRow(row.id)}
                          aria-label="Qatorni olib tashlash"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.1] text-slate-400 hover:text-rose-500 transition cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_1fr] gap-2.5">
                      <input
                        type="text"
                        value={row.title}
                        onChange={(e) => handleRowFieldChange(row.id, 'title', e.target.value)}
                        placeholder="Kitob nomi (masalan: Laser A2+)"
                        className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 transition"
                      />
                      <select
                        value={row.bookType}
                        onChange={(e) => handleRowFieldChange(row.id, 'bookType', e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition cursor-pointer"
                      >
                        {BOOK_TYPES.map((bt) => (
                          <option key={bt.id} value={bt.id}>
                            {bt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <label
                        htmlFor={`starting-unit-${row.id}`}
                        className="text-[12px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Bu kitobni qaysi Unitdan boshlaysiz?
                      </label>
                      <select
                        id={`starting-unit-${row.id}`}
                        data-testid={`book-starting-unit-${idx}`}
                        value={row.startingUnit || 1}
                        onChange={(e) =>
                          handleRowFieldChange(row.id, 'startingUnit', Number(e.target.value) || 1)
                        }
                        className="h-8 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2.5 text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        {Array.from({ length: 30 }, (_, n) => n + 1).map((u) => (
                          <option key={u} value={u}>
                            Unit {u} {u === 1 ? '(Boshidan)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-white/[0.07]">
                <button
                  type="button"
                  data-testid="add-another-book-row-btn"
                  onClick={handleAddBookRow}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-indigo-400/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[12.5px] font-semibold hover:bg-indigo-500/15 transition cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Yana kitob</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn btn-outline h-9 px-4 rounded-lg text-[13px]"
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    data-testid="save-schedule-and-books-btn"
                    disabled={savingAction || selectedFilesCount === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <Upload size={14} />
                    <span>
                      {selectedFilesCount > 1
                        ? `${selectedFilesCount} ta kitobni yuklash`
                        : 'Yuklash'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {activeTab === 'schedule' && (
            <form onSubmit={handleSaveScheduleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Daraja (Level)
                  </label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                  >
                    {LEVEL_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Dars kunlari
                  </label>
                  <select
                    value={sched}
                    onChange={(e) => setSched(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                  >
                    {SCHED_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Joriy Unit (Bugungi dars)
                  </label>
                  <select
                    data-testid="modal-current-unit-select"
                    value={selectedUnitNum}
                    onChange={(e) => setSelectedUnitNum(Number(e.target.value) || 1)}
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                  >
                    {Array.from({ length: maxSelectableUnits }, (_, idx) => idx + 1).map((uNum) => (
                      <option key={uNum} value={uNum}>
                        Unit {uNum}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Xona
                  </label>
                  <input
                    type="text"
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder="Masalan: 1-xona"
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 transition"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Boshlanish va tugash vaqti
                  </label>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="flex-1 h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                    />
                    <span className="text-slate-400 font-bold">–</span>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="flex-1 h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    Mavzu taqsimoti (guruh tempi)
                  </label>
                  <select
                    data-testid="modal-pacing-mode-select"
                    value={pacingMode}
                    onChange={(e) => setPacingMode(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                  >
                    {PACING_MODE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200/80 dark:border-white/[0.07]">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn btn-outline h-9 px-4 rounded-lg text-[13px]"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  data-testid="save-schedule-only-btn"
                  disabled={savingAction}
                  className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer"
                >
                  <Check size={14} />
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'unit_pages' && (
            <div className="space-y-4">
              {groupBooks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/[0.1] p-6 text-center text-[13px] text-slate-500 dark:text-slate-400 space-y-3">
                  <p>
                    Avval guruhga kitob yuklang, so&apos;ng har bir Unit sarlavhasi va betlar
                    oralig&apos;ini tahrirlashingiz mumkin.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('books')}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-indigo-600 text-white text-[12.5px] font-semibold cursor-pointer"
                  >
                    <Upload size={13} />
                    <span>Kitob yuklashga o&apos;tish</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_0.7fr] gap-3">
                    <div>
                      <label className="block text-[11.5px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Kitob
                      </label>
                      <select
                        value={selectedBookIdForUnits}
                        onChange={(e) => setSelectedBookIdForUnits(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                      >
                        {groupBooks.map((b) => {
                          const meta = getBookTypeMeta(b.bookType || b.book_type);
                          return (
                            <option key={b.id} value={b.id}>
                              {b.title} ({meta.shortLabel})
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11.5px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Jami Unitlar soni
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={40}
                        data-testid="book-total-units-input"
                        value={editUnitCount}
                        onChange={(e) => handleApplyUnitCount(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-3 py-0 text-[13px] font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                      />
                    </div>
                  </div>

                  <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                    {editableUnits.map((u) => (
                      <div
                        key={u.unit_number}
                        className="grid grid-cols-[64px_1fr_88px_88px] gap-2 items-center rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.025] px-3 py-2"
                      >
                        <span className="text-[12px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          Unit {u.unit_number}
                        </span>
                        <input
                          type="text"
                          value={u.unit_title}
                          onChange={(e) =>
                            handleUnitRowEdit(u.unit_number, 'unit_title', e.target.value)
                          }
                          placeholder={`Unit ${u.unit_number}`}
                          className="w-full h-9 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2.5 py-0 text-[12.5px] text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 transition"
                        />
                        <input
                          type="number"
                          min={1}
                          value={u.page_start}
                          aria-label={`Unit ${u.unit_number} boshlanish beti`}
                          onChange={(e) =>
                            handleUnitRowEdit(u.unit_number, 'page_start', e.target.value)
                          }
                          className="w-full h-9 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2 py-0 text-[12px] text-slate-900 dark:text-slate-100 tabular-nums outline-none focus:border-indigo-500 transition"
                        />
                        <input
                          type="number"
                          min={u.page_start}
                          value={u.page_end}
                          aria-label={`Unit ${u.unit_number} tugash beti`}
                          onChange={(e) =>
                            handleUnitRowEdit(u.unit_number, 'page_end', e.target.value)
                          }
                          className="w-full h-9 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D111C] px-2 py-0 text-[12px] text-slate-900 dark:text-slate-100 tabular-nums outline-none focus:border-indigo-500 transition"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200/80 dark:border-white/[0.07]">
                    <button
                      type="button"
                      onClick={onClose}
                      className="btn btn-outline h-9 px-4 rounded-lg text-[13px]"
                    >
                      Yopish
                    </button>
                    <button
                      type="button"
                      data-testid="save-unit-page-ranges-btn"
                      disabled={savingUnits}
                      onClick={handleSaveUnitKitsSubmit}
                      className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer"
                    >
                      <Check size={14} />
                      <span>{savingUnits ? 'Saqlanmoqda...' : 'Unitlarni saqlash'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
